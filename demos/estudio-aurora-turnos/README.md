# Estudio Aurora — app de turnos (demo genérica) con Club de clientes

Clon de la app de Sebastián González con datos ficticios (Estudio Aurora, Valentina Ríos, Palermo), usado para promocionar Zenix AR.

- **Dónde está:** https://aurora.zenix.com.ar (página) · https://aurora.zenix.com.ar/admin/ (panel). `zenix.com.ar/aurora` redirige acá.
- **Cómo funciona:** un solo Worker de Cloudflare (`worker/`) sirve la página y la API (`/api/*`) con la base D1 `aurora` (binding `SG_DB`).
- **Publicación:** automática con GitHub Actions (`.github/workflows/deploy-aurora.yml`) en cada cambio de esta carpeta. Usa el secreto `CLOUDFLARE_API_TOKEN`.
- **Modo demo:** `DEMO = "1"` en `worker/wrangler.jsonc` abre el panel sin contraseña. Para un salón real: `DEMO = "0"`, cargar `owner_email` y `must_change = 1` en la tabla `kv`, y el secreto `RESEND_API_KEY` para los mails.
- **Base:** `worker/schema.sql` (turnos) + `worker/club.sql` (club). Ya aplicadas en la D1 `aurora`.
- **Pruebas:** `node worker/test/club.test.mjs` (D1 simulada). Para probar en el navegador sin Cloudflare: `node worker/test/dev-server.mjs` → http://localhost:8787/

## Club de clientes (Zenix Club integrado)

- La clienta entra sola con su primera reserva (se la identifica por el teléfono, 10 dígitos).
- Suma 1 sello cuando el salón marca el turno como **💲 Cobrado** en el panel y carga el monto y la forma de pago (una sola vez; el monto mínimo se compara con lo cobrado; deshacer o cancelar lo descuenta). "No vino" no suma y devuelve el premio.
- Pestaña **💲 Caja**: lo cobrado del día y del mes, por forma de pago.
- Con la meta (8 por defecto) gana el premio, que usa al reservar con la casilla "Usar mi premio del club" (solo desde su link y con su teléfono). Cancelar el turno se lo devuelve.
- Tarjeta: `/?club=<token>` · invitación: `/?ref=<token>` · botón flotante "⭐ Club X/8".
- Panel: pestaña **⭐ Club** (resumen, listas, +1 sello, canjear con deshacer, WhatsApp, carga manual y ajustes) e insignias en cada turno. El botón **WhatsApp** de cada turno manda la confirmación con el sello y el link de la tarjeta.
- Código: `worker/src/club.js` (reglas, copiado de `flama/worker/src/club.js`) y `club.js` (pantallas).
- `_media/`: reel y portada del video promocional (no se publican).
