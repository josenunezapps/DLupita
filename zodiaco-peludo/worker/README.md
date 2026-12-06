# Zodíaco Peludo (web)

App web + Worker de Cloudflare con D1 y cobro por Mercado Pago (Checkout Pro).

## Carpetas
- `index.html` — la app completa (sin librerías; el PDF se arma en el navegador).
- `worker/` — API `/api/*` y servidor de la app.

## Puesta en marcha
1. `cd worker && npm install`
2. `npx wrangler d1 create zodiaco-peludo` → copiá el `database_id` en `wrangler.jsonc`.
3. `npm run db:init` (crea la tabla `ordenes`).
4. `npx wrangler secret put MP_ACCESS_TOKEN` → Access Token de producción de Mercado Pago.
5. (Opcional) En Mercado Pago > Tus integraciones > Webhooks, activá el evento **Pagos** y
   `npx wrangler secret put MP_WEBHOOK_SECRET` con la clave secreta que te da.
   La URL de notificación la manda el Worker solo (`/api/webhook`).
6. `npm run deploy`

## Precio
- Worker: `PRECIO` en `wrangler.jsonc`.
- Página: `PRECIO_WEB` al principio del script de `index.html`. Tienen que coincidir.

## Cómo se desbloquea
1. La página pide `/api/checkout` y redirige a Mercado Pago.
2. Mercado Pago vuelve a `/?orden=ID`.
3. La página consulta `/api/orden/ID`. Si el webhook todavía no llegó, el Worker busca el pago
   directo en Mercado Pago. Al quedar `pagado`, se desbloquea esa mascota en ese dispositivo.

La app tiene que estar en la raíz del dominio (ej. `zodiaco.zenix.com.ar`) porque las URLs de
vuelta y la API usan `/`.

Para probar sin cobrar, usá el Access Token y usuarios de prueba de Mercado Pago.
