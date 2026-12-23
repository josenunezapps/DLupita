# Demo de turnos para spa (Zenix AR)

Reservas con varias terapeutas y varios box. Un horario se ofrece solo si hay terapeuta **y** box libres a la vez.

- **Clienta:** elige servicio, terapeuta (o cualquiera), día y hora. Puede cancelar desde su enlace.
- **Administradora:** agenda por terapeuta, por box o en lista; equipo y cuentas, servicios, box, días cerrados.
- **Profesional:** entra con su cuenta y ve solo su agenda; maneja sus horarios, bloqueos y contraseña.
- Hecho desde cero (Cloudflare Worker + D1, sin dependencias). No incluye código de plantillas.

## Archivos
`src/core.js` reglas, permisos y API · `src/demo.js` datos de ejemplo · `src/index.js` Worker · `public/` pantallas · `schema.sql` base

## Uso
- Pruebas: `npm test` · Local: `npm run local` → http://localhost:8788
- Publicar: crear la D1, poner su id en `wrangler.jsonc`, `wrangler d1 execute spa-demo --remote --file schema.sql`, `wrangler deploy`.
- Vista previa en un solo HTML: `npm i --no-save esbuild sql.js && npm run preview`

## Para un spa real
`DEMO` en `"0"` (saca los datos de ejemplo y el ingreso sin contraseña) y crear la primera cuenta con `node tools/crear-admin.mjs correo "Nombre"`.

Todavía no tiene: pagos o señas, club, mails ni recordatorios automáticos. El recordatorio abre WhatsApp con el texto listo.
