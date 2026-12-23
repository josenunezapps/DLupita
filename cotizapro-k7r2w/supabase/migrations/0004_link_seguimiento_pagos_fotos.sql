-- CotizaPro · 0004: link para el cliente, seguimiento, plantillas, pagos, fotos y precios en lote.
-- Solo agrega: no modifica ni borra datos existentes.

-- ---------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------

create table public.quote_shares (
  quote_id        uuid primary key references public.quotes (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  token           text not null unique default replace(gen_random_uuid()::text, '-', ''),
  views           integer not null default 0,
  first_viewed_at timestamptz,
  last_viewed_at  timestamptz,
  response        text check (response in ('aceptado', 'rechazado')),
  responder_name  text check (responder_name is null or char_length(responder_name) <= 120),
  response_note   text check (response_note is null or char_length(response_note) <= 1000),
  responded_at    timestamptz,
  last_followup_at timestamptz,
  created_at      timestamptz not null default now()
);
create index quote_shares_org_idx on public.quote_shares (organization_id);

create table public.quote_templates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 1 and 80),
  data            jsonb not null check (pg_column_size(data) <= 200000),
  updated_at      timestamptz not null default now()
);
create unique index quote_templates_name_idx on public.quote_templates (organization_id, lower(name));

create table public.quote_payments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quote_id        uuid not null references public.quotes (id) on delete cascade,
  amount_minor    bigint not null check (amount_minor between 1 and 99999999999999),
  method          text not null default 'efectivo'
                  check (method in ('efectivo', 'transferencia', 'tarjeta', 'mercado_pago', 'otro')),
  paid_on         date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  note            text check (note is null or char_length(note) <= 200),
  created_at      timestamptz not null default now()
);
create index quote_payments_quote_idx on public.quote_payments (quote_id);
create index quote_payments_org_idx on public.quote_payments (organization_id);

create table public.quote_photos (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quote_id        uuid not null references public.quotes (id) on delete cascade,
  data_url        text not null check (char_length(data_url) <= 260000 and data_url ~ '^data:image/jpeg;base64,'),
  caption         text check (caption is null or char_length(caption) <= 120),
  created_at      timestamptz not null default now()
);
create index quote_photos_quote_idx on public.quote_photos (quote_id, created_at);

create function public.quote_photos_limit()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform 1 from public.quotes where id = new.quote_id for update;
  if (select count(*) from public.quote_photos where quote_id = new.quote_id) >= 4 then
    raise exception 'Máximo 4 fotos por presupuesto' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger quote_photos_limit before insert on public.quote_photos
  for each row execute function public.quote_photos_limit();

-- ¿El presupuesto es de este negocio y del usuario de la sesión? (para pagos)
create function public.quote_accepts_payment(qid uuid, org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.quotes q
    where q.id = qid and q.organization_id = org and q.status = 'aceptado' and public.is_member(q.organization_id)
  )
$$;

-- ---------------------------------------------------------------
-- Permisos y RLS
-- ---------------------------------------------------------------

alter table public.quote_shares    enable row level security;
alter table public.quote_templates enable row level security;
alter table public.quote_payments  enable row level security;
alter table public.quote_photos    enable row level security;

revoke all on public.quote_shares, public.quote_templates, public.quote_payments, public.quote_photos from anon, authenticated;

-- El link se crea y se actualiza solo por funciones.
grant select on public.quote_shares to authenticated;
create policy shares_select on public.quote_shares
  for select to authenticated using (public.is_member(organization_id));

grant select, insert, update, delete on public.quote_templates to authenticated;
create policy templates_all on public.quote_templates
  for all to authenticated using (public.is_member(organization_id)) with check (public.is_member(organization_id));

grant select, insert, delete on public.quote_payments to authenticated;
create policy payments_select on public.quote_payments
  for select to authenticated using (public.is_member(organization_id));
create policy payments_insert on public.quote_payments
  for insert to authenticated with check (public.quote_accepts_payment(quote_id, organization_id));
create policy payments_delete on public.quote_payments
  for delete to authenticated using (public.is_member(organization_id));

-- Las fotos solo cambian mientras el presupuesto es borrador (lo emitido no se modifica).
grant select, insert, delete on public.quote_photos to authenticated;
create policy photos_select on public.quote_photos
  for select to authenticated using (public.is_member(organization_id));
create policy photos_insert on public.quote_photos
  for insert to authenticated with check (
    public.quote_is_editable(quote_id)
    and organization_id = (select q.organization_id from public.quotes q where q.id = quote_id)
  );
create policy photos_delete on public.quote_photos
  for delete to authenticated using (public.quote_is_editable(quote_id));

-- ---------------------------------------------------------------
-- Link del cliente
-- ---------------------------------------------------------------

create function public.create_share(p_quote uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare q public.quotes; v text;
begin
  select * into q from public.quotes where id = p_quote;
  if not found or not public.is_member(q.organization_id) then
    raise exception 'No se encontró el presupuesto' using errcode = 'P0002';
  end if;
  if q.status = 'borrador' then
    raise exception 'Emití el presupuesto antes de compartirlo' using errcode = 'P0001';
  end if;
  insert into public.quote_shares (quote_id, organization_id) values (q.id, q.organization_id)
  on conflict (quote_id) do nothing;
  select token into v from public.quote_shares where quote_id = q.id;
  return v;
end $$;

create function public.mark_followup(p_quote uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.quote_shares set last_followup_at = now()
  where quote_id = p_quote and public.is_member(organization_id);
end $$;

-- Lo que ve el cliente. Sin sesión: solo quien tiene el token.
create function public.public_quote(p_token text, p_track boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.quote_shares; q public.quotes; v_today date;
begin
  select * into s from public.quote_shares where token = p_token;
  if not found then return null; end if;
  select * into q from public.quotes where id = s.quote_id;
  if p_track then
    update public.quote_shares
    set views = views + 1, first_viewed_at = coalesce(first_viewed_at, now()), last_viewed_at = now()
    where quote_id = s.quote_id;
  end if;
  v_today := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  return jsonb_build_object(
    'snapshot', (select v.snapshot from public.quote_versions v where v.quote_id = q.id order by v.version desc limit 1),
    'status', case when q.status in ('emitido', 'enviado') and q.valid_until < v_today then 'vencido' else q.status end,
    'responded_at', s.responded_at,
    'responder_name', s.responder_name,
    'photos', coalesce((select jsonb_agg(jsonb_build_object('data_url', p.data_url, 'caption', p.caption) order by p.created_at)
                        from public.quote_photos p where p.quote_id = q.id), '[]'::jsonb)
  );
end $$;

create function public.respond_quote(p_token text, p_response text, p_name text, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare s public.quote_shares; q public.quotes;
begin
  if p_response is null or p_response not in ('aceptado', 'rechazado') then
    raise exception 'Respuesta no válida' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'Escribí tu nombre' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'El comentario es demasiado largo' using errcode = 'P0001';
  end if;
  select * into s from public.quote_shares where token = p_token;
  if not found then raise exception 'Este enlace no existe' using errcode = 'P0002'; end if;
  select * into q from public.quotes where id = s.quote_id for update;
  if q.status not in ('emitido', 'enviado') then
    raise exception 'Este presupuesto ya fue respondido o cerrado' using errcode = 'P0001';
  end if;
  if q.valid_until < (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'Este presupuesto venció. Pedí uno actualizado.' using errcode = 'P0001';
  end if;
  update public.quotes set status = p_response where id = q.id;
  update public.quote_shares
  set response = p_response, responder_name = btrim(p_name), response_note = nullif(btrim(p_note), ''), responded_at = now()
  where quote_id = q.id;
  insert into public.quote_events (quote_id, organization_id, actor_id, from_status, to_status)
  values (q.id, q.organization_id, null, q.status, p_response);
  return p_response;
end $$;

-- ---------------------------------------------------------------
-- Actualizar precios del catálogo por porcentaje (corre con RLS del usuario)
-- ---------------------------------------------------------------

create function public.bulk_update_prices(p_bp integer, p_kind text default null, p_round_minor bigint default 100, p_cost boolean default false)
returns integer language plpgsql set search_path = '' as $$
declare n integer;
begin
  if p_bp is null or p_bp = 0 or p_bp < -9000 or p_bp > 100000 then
    raise exception 'El porcentaje debe estar entre -90 y 1000' using errcode = 'P0001';
  end if;
  if p_round_minor is null or p_round_minor not in (1, 100, 1000, 10000) then
    raise exception 'Redondeo no válido' using errcode = 'P0001';
  end if;
  update public.catalog_items c set
    price_minor = public.round_div(public.round_div(c.price_minor::numeric * (10000 + p_bp), 10000), p_round_minor) * p_round_minor,
    cost_minor = case when p_cost and c.cost_minor is not null
      then public.round_div(c.cost_minor::numeric * (10000 + p_bp), 10000) else c.cost_minor end
  where not c.archived and public.is_member(c.organization_id) and (p_kind is null or c.kind = p_kind);
  get diagnostics n = row_count;
  return n;
end $$;

-- Duplicar ahora copia también las fotos.
create or replace function public.duplicate_quote(p_id uuid)
returns uuid language plpgsql set search_path = '' as $$
declare q public.quotes; v_id uuid;
begin
  select * into q from public.quotes where id = p_id;
  if not found then raise exception 'No se encontró el presupuesto' using errcode = 'P0002'; end if;
  insert into public.quotes (organization_id, customer_id, title, notes, discount_type, discount_value)
  values (q.organization_id, q.customer_id, left(coalesce(q.title, 'Presupuesto') || ' (copia)', 160),
          q.notes, q.discount_type, q.discount_value)
  returning id into v_id;
  insert into public.quote_items (quote_id, organization_id, position, description, unit, qty_milli, unit_price_minor, discount_bp)
  select v_id, organization_id, position, description, unit, qty_milli, unit_price_minor, discount_bp
  from public.quote_items where quote_id = p_id;
  insert into public.quote_photos (quote_id, organization_id, data_url, caption)
  select v_id, organization_id, data_url, caption from public.quote_photos where quote_id = p_id order by created_at;
  return v_id;
end $$;

revoke execute on function public.quote_photos_limit(), public.quote_accepts_payment(uuid, uuid), public.create_share(uuid),
  public.mark_followup(uuid), public.public_quote(text, boolean), public.respond_quote(text, text, text, text),
  public.bulk_update_prices(integer, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.quote_accepts_payment(uuid, uuid), public.create_share(uuid), public.mark_followup(uuid),
  public.bulk_update_prices(integer, text, bigint, boolean) to authenticated;
grant execute on function public.public_quote(text, boolean), public.respond_quote(text, text, text, text) to anon, authenticated;
