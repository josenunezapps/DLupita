# Tong’s Burger Shop · Demo comercial de Zenix AR

Es la misma app y el mismo panel que **Brasero Burgers** (pedidos, carta, promos, club de clientes, avisos, transferencia, seguimiento), con la marca y la carta de Tong’s Burger Shop.

- Tienda: https://tongs.zenix.com.ar
- Panel: https://tongs.zenix.com.ar/panel/ (o `/#admin`), con contraseña. La sesión queda guardada 180 días: solo se pide una vez por dispositivo.
- Publicación: automática con GitHub Actions (`.github/workflows/deploy-tongs.yml`) en cada cambio de `tongs-demo/`. Usa el secreto `CLOUDFLARE_API_TOKEN`.

## Base de datos
La cuenta de Cloudflare está en el tope de 10 bases D1, así que TONG’S comparte la base `brasero`. Todas sus tablas llevan el prefijo `tongs_` (variable `TABLE_PREFIX` en `wrangler.jsonc`): el Worker lo agrega solo a cada consulta, así que el código es idéntico al de Brasero.

- `schema.sql`: esquema sin prefijo (lo usan las pruebas). En la base compartida se aplicó la misma estructura con `tongs_` delante de cada tabla e índice.
- `seed.sql`: carta y ajustes iniciales, ya con prefijo. Usa `INSERT OR IGNORE`, no pisa lo que el local cambie desde el panel.
- Contraseña del panel: `node tools/set-password.mjs "clave-de-8-o-más"` genera el SQL (tabla `tongs_auth`).

El token de GitHub Actions no puede importar archivos SQL a D1, por eso el esquema y la carta se aplican una vez a mano. El workflow prueba y publica el Worker.

## Es una demo
- TEMPORAL: panel sin contraseña (`OPEN_PANEL=1`), aprobado por José el 30/12/2026.
- WhatsApp: el de su historia "Info". «Que el pedido llegue por WhatsApp» está apagado.
- Sin horarios, dirección exacta ni costo de envío: no figuraban en el material.
