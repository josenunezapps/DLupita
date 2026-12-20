# La Marmita · Demo comercial de Zenix AR

Tienda (carpeta `marmita/`) y API (`/api/*`) en un solo Worker de Cloudflare, con una base D1.
Es la misma app y el mismo panel que Brasero Burgers (pedidos, carta, club de clientes, avisos, transferencia, seguimiento), con la carta y el diseño de La Marmita.

- Tienda: https://marmita.zenix.com.ar
- Panel: https://marmita.zenix.com.ar/#admin (o `/panel/` para instalarlo como app)
- Publicación: automática con GitHub Actions (`.github/workflows/deploy-marmita.yml`) en cada cambio de `marmita/`. Usa el secreto `CLOUDFLARE_API_TOKEN`.
- Esquema: `schema.sql`. Carta y ajustes iniciales: `seed.sql` (no pisa lo que el local cambie desde el panel).

## De dónde sale
Reemplaza al demo de Bodegón del 10 (el local no volvió a responder): reutiliza su Worker (`bodegon10`) y su base D1. La primera vez que se publica, `reset.sql` borra todo lo anterior y se carga la carta de La Marmita. Después no se vuelve a reiniciar (lo marca `kv.marmita_seed`).

## Es una demo
- El panel está abierto, sin contraseña (`OPEN_PANEL=1` en `wrangler.jsonc`). Para pedirla: `node tools/set-password.mjs "clave"` y seguir los pasos del archivo.
- El WhatsApp cargado es el de Zenix AR y "que el pedido llegue por WhatsApp" viene apagado: los pedidos quedan solo en el panel y se borran a los 90 días.
- Fotos ilustrativas generadas con IA; precios de la carta de La Marmita.
- La versión estática anterior sigue en `la-marmita-demo/` (GitHub Pages).


## Base de datos

El token de GitHub Actions no puede importar archivos SQL a D1 (`d1 execute --file` falla con error 10000), así que `reset.sql`, `schema.sql` y `seed.sql` se aplicaron una vez a mano sobre la base `bodegon10`. El workflow solo prueba y publica el Worker. Si cambia el esquema, aplicá el cambio con `d1 execute --command` o desde el panel de Cloudflare.
