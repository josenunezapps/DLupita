# El Carrito de Charlie · Demo comercial de Zenix AR

Es la misma app y el mismo panel que **Brasero Burgers** (pedidos, carta, promos, club de clientes, avisos, transferencia, seguimiento), con la marca y la carta de El Carrito de Charlie.

- Tienda: https://charlie.zenix.com.ar
- Panel: https://charlie.zenix.com.ar/panel/ (o `/#admin`), con contraseña. La sesión queda guardada 180 días: solo se pide una vez por dispositivo.
- Publicación: automática con GitHub Actions (`.github/workflows/deploy-charlie.yml`) en cada cambio de `charlie-demo/`. Usa el secreto `CLOUDFLARE_API_TOKEN`.

## Base de datos
La cuenta de Cloudflare está en el tope de 10 bases D1, así que CHARLIE comparte la base `brasero`. Todas sus tablas llevan el prefijo `charlie_` (variable `TABLE_PREFIX` en `wrangler.jsonc`): el Worker lo agrega solo a cada consulta, así que el código es idéntico al de Brasero.

- `schema.sql`: esquema sin prefijo (lo usan las pruebas). En la base compartida se aplicó la misma estructura con `charlie_` delante de cada tabla e índice.
- `seed.sql`: carta y ajustes iniciales, ya con prefijo. Usa `INSERT OR IGNORE`, no pisa lo que el local cambie desde el panel.
- Contraseña del panel: `node tools/set-password.mjs "clave-de-8-o-más"` genera el SQL (tabla `charlie_auth`).

El token de GitHub Actions no puede importar archivos SQL a D1, por eso el esquema y la carta se aplican una vez a mano. El workflow prueba y publica el Worker.

## Es una demo
- Todos los precios son DE MUESTRA (`demo: true`).
- WhatsApp cargado: el de Zenix AR, hasta tener el del local. «Que el pedido llegue por WhatsApp» viene apagado: los pedidos quedan en el panel y se borran a los 90 días.
- Horario: abre a las 20:00 todos los días (su WhatsApp); el cierre a la 01:00 es de muestra.
