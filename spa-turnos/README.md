# Demo de turnos para spa (Zenix AR)

Reservas con varias terapeutas y varios box. Un horario se ofrece solo si hay terapeuta **y** box libres a la vez. Sauna e hidrocircuito ocupan solo el espacio. Armada como propuesta para OM Spa (Nordelta), con sus servicios y promos publicados; equipo, box y turnos son de ejemplo. Fotos en `public/img`: pulido, piedras y tatami son del spa (no reutilizarlas para otros clientes); el resto se generó con IA.

- **Clienta:** elige servicio, terapeuta (o cualquiera), día y hora. Puede cancelar desde su enlace.
- **Administradora:** agenda por terapeuta, por box o en lista; equipo y cuentas, servicios, box, días cerrados.
- **Profesional:** entra con su cuenta y ve solo su agenda; maneja sus horarios, bloqueos y contraseña.
- Hecho desde cero (Cloudflare Worker + D1, sin dependencias). No incluye código de plantillas.

## Archivos
`src/core.js` reglas, permisos y API · `src/demo.js` datos de ejemplo · `src/index.js` Worker · `public/` pantallas · `schema.sql` base

## Uso
- Pruebas: `npm test` · Local: `npm run local` → http://localhost:8788
- Publicada en https://spa.agendamiturno.com.ar. Cada push a `main` que toque esta carpeta corre las pruebas y publica (`.github/workflows/deploy-spa.yml`).
- Base: comparte la D1 `brasero` con las otras demos (la cuenta tiene el tope de 10 bases). Todas sus tablas empiezan con `spa_`. El esquema se aplica con `wrangler d1 execute brasero --remote --file schema.sql`.
- Vista previa en un solo HTML: `npm i --no-save esbuild sql.js && npm run preview`

## Para un spa real
Usar una base propia (no la compartida). `DEMO` en `"0"` (saca los datos de ejemplo y el ingreso sin contraseña) y crear la primera cuenta con `node tools/crear-admin.mjs correo "Nombre"`.

Todavía no tiene: pagos o señas, club, mails ni recordatorios automáticos. El recordatorio abre WhatsApp con el texto listo.
