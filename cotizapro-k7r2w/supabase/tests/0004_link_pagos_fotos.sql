-- CotizaPro · Test de 0004 (link del cliente, plantillas, pagos, fotos, precios en lote).
-- Corre en una transacción y termina con un error controlado que la revierte.
-- Resultado esperado: el mensaje empieza con "FALLAS: 0".
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('a0000000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-a@cotizapro.test', '', now(), now(), now(), '{}', '{}'),
  ('b0000000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test-b@cotizapro.test', '', now(), now(), now(), '{}', '{}');

create temp table t_r (n serial, name text, ok boolean) on commit drop;
create temp table t_k (k text primary key, v text) on commit drop;
grant all on t_r, t_k to authenticated, anon;
grant usage on sequence t_r_n_seq to authenticated, anon;

create function pg_temp.fails(p_sql text) returns boolean language plpgsql as $f$
begin execute p_sql; return false; exception when others then return true; end $f$;

-- Usuario A: negocio, presupuesto emitido, borrador con foto
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
insert into t_k select 'org', public.create_organization('Negocio A')::text;
insert into public.customers (organization_id, name) select v::uuid, 'Cliente A' from t_k where k = 'org';
insert into public.catalog_items (organization_id, description, kind, price_minor, cost_minor)
  select v::uuid, x.d, x.k, x.p, x.c from t_k, (values ('Vidrio', 'material', 100000, 50000), ('Colocar', 'mano_de_obra', 33333, null)) x(d, k, p, c) where t_k.k = 'org';
do $$ declare q uuid; d uuid; j jsonb; begin
  j := jsonb_build_object('title', 'Ventana', 'customer_id', (select id from public.customers limit 1),
    'items', '[{"description":"Vidrio","qty_milli":1000,"unit_price_minor":100000}]'::jsonb);
  q := public.save_draft(null, j);
  insert into public.quote_photos (quote_id, organization_id, data_url) select q, v::uuid, 'data:image/jpeg;base64,AAAA' from t_k where k = 'org';
  perform public.issue_quote(q);
  d := public.save_draft(null, j);
  insert into t_k values ('q', q::text), ('d', d::text);
end $$;

insert into t_r (name, ok) select 'foto no se agrega a emitido', pg_temp.fails(format(
  'insert into public.quote_photos (quote_id, organization_id, data_url) values (%L, %L, %L)',
  (select v from t_k where k='q'), (select v from t_k where k='org'), 'data:image/jpeg;base64,AAAA'));
do $$ begin
  for i in 1..4 loop
    insert into public.quote_photos (quote_id, organization_id, data_url)
    select (select v::uuid from t_k where k='d'), (select v::uuid from t_k where k='org'), 'data:image/jpeg;base64,AAAA';
  end loop;
end $$;
insert into t_r (name, ok) select 'máximo 4 fotos', pg_temp.fails(format(
  'insert into public.quote_photos (quote_id, organization_id, data_url) values (%L, %L, %L)',
  (select v from t_k where k='d'), (select v from t_k where k='org'), 'data:image/jpeg;base64,AAAA'));
do $$ declare n uuid; begin
  n := public.duplicate_quote((select v::uuid from t_k where k='q'));
  insert into t_r (name, ok) select 'duplicar copia fotos', count(*) = 1 from public.quote_photos where quote_id = n;
end $$;
insert into t_r (name, ok) select 'no se comparte un borrador', pg_temp.fails(format('select public.create_share(%L)', (select v from t_k where k='d')));
insert into t_k select 'token', public.create_share((select v::uuid from t_k where k='q'));
insert into t_r (name, ok) select 'token estable', public.create_share((select v::uuid from t_k where k='q')) = (select v from t_k where k='token');
insert into t_r (name, ok) select 'pago antes de aceptar rechazado', pg_temp.fails(format(
  'insert into public.quote_payments (organization_id, quote_id, amount_minor) values (%L, %L, 100)',
  (select v from t_k where k='org'), (select v from t_k where k='q')));
insert into public.quote_templates (organization_id, name, data) select v::uuid, 'Base', '{}'::jsonb from t_k where k='org';
insert into t_r (name, ok) select 'link no editable a mano', pg_temp.fails('update public.quote_shares set views = 99');

-- precios: +10 % material, redondeo a $1
insert into t_r (name, ok) select 'precios: 1 material actualizado', public.bulk_update_prices(1000, 'material', 100, true) = 1;
insert into t_r (name, ok) select 'precios: valores', (select price_minor = 110000 and cost_minor = 55000 from public.catalog_items where description='Vidrio')
  and (select price_minor = 33333 from public.catalog_items where description='Colocar');

-- Usuario B: no ve ni toca nada de A
reset role;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
set local role authenticated;
select public.create_organization('Negocio B');
insert into t_r (name, ok) select 'B no ve link/plantillas/fotos',
  (select count(*) from public.quote_shares) = 0 and (select count(*) from public.quote_templates) = 0 and (select count(*) from public.quote_photos) = 0;
insert into t_r (name, ok) select 'B no comparte lo de A', pg_temp.fails(format('select public.create_share(%L)', (select v from t_k where k='q')));
insert into t_r (name, ok) select 'B no crea plantilla en A', pg_temp.fails(format(
  'insert into public.quote_templates (organization_id, name, data) values (%L, %L, %L)', (select v from t_k where k='org'), 'x', '{}'));
insert into t_r (name, ok) select 'precios de B no tocan a A', public.bulk_update_prices(5000) = 0;

-- Anónimo: solo por token
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
insert into t_r (name, ok) select 'anon sin acceso a tablas', pg_temp.fails('select * from public.quote_shares') and pg_temp.fails('select * from public.quotes');
insert into t_r (name, ok) select 'anon no crea links', pg_temp.fails(format('select public.create_share(%L)', (select v from t_k where k='q')));
insert into t_r (name, ok) select 'token falso = nada', public.public_quote('noexiste') is null;
insert into t_r (name, ok) select 'vista pública',
  (j->'snapshot'->>'title') = 'Ventana' and j->>'status' = 'emitido' and jsonb_array_length(j->'photos') = 1
  from (select public.public_quote((select v from t_k where k='token')) j) x;
insert into t_r (name, ok) select 'sin nombre no responde', pg_temp.fails(format('select public.respond_quote(%L, %L, %L)', (select v from t_k where k='token'), 'aceptado', ''));
insert into t_r (name, ok) select 'acepta', public.respond_quote((select v from t_k where k='token'), 'aceptado', 'Juan Pérez', 'Dale') = 'aceptado';
insert into t_r (name, ok) select 'no responde dos veces', pg_temp.fails(format('select public.respond_quote(%L, %L, %L)', (select v from t_k where k='token'), 'rechazado', 'Juan Pérez'));

reset role;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
insert into t_r (name, ok) select 'A ve aceptado y vista contada',
  (select status from public.quotes where id = (select v::uuid from t_k where k='q')) = 'aceptado'
  and (select views = 1 and response = 'aceptado' and responder_name = 'Juan Pérez' from public.quote_shares);
insert into public.quote_payments (organization_id, quote_id, amount_minor) select (select v::uuid from t_k where k='org'), (select v::uuid from t_k where k='q'), 40000;
insert into t_r (name, ok) select 'seña registrada', (select sum(amount_minor) from public.quote_payments) = 40000;

reset role;
do $$ declare f int; t int; d text; begin
  select count(*) filter (where not coalesce(ok, false)), count(*), coalesce(string_agg(name, '; ') filter (where not coalesce(ok, false)), '') into f, t, d from t_r;
  raise exception 'FALLAS: % de %. %', f, t, d;
end $$;
rollback;
