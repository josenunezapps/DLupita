# Usmcshoes (demo de zapatería · Zenix AR)

Tienda + panel + API en un solo Worker de Cloudflare. Se publica solo con GitHub Actions al cambiar `usmcshoes/**` en `main`.

- URL: `zenix.com.ar/usmcshoes/` (panel: `/usmcshoes/#admin` o `/usmcshoes/panel`).
- Datos: base D1 `bodegon10` (la cuenta llegó al límite de 10 bases), con tablas propias `usmc_*` (ver `schema.sql`).
- La contraseña del panel está en `usmc_auth` (hash PBKDF2), no en el repositorio. Se cambia desde Ajustes.
- Stock: se descuenta al confirmar un pedido y se devuelve si se cancela un pedido confirmado.
- Fotos del catálogo: carpeta `usmcshoes/img/`; las que se suben desde el panel van a `usmc_images`.
- Reserva: un pedido nuevo aparta sus pares 3 horas (`RESERVE_MS`); se liberan al cancelar o al vencer. El panel muestra siempre el stock real.
- Enlaces: `?m=<id>` abre un modelo con vista previa propia; `?pedido=<código>` muestra el estado de un pedido.
- Avisos al celular: `worker/src/push.js` (Web Push). Las claves se generan solas en `usmc_kv`; los dispositivos están en `usmc_push` y dejan de recibir al cerrar sesión.
- Vistas previas: si se agrega una foto fija en `img/`, sumar su versión cuadrada en `img/og/<nombre>.jpg`.
