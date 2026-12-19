# Usmcshoes (demo de zapatería · Zenix AR)

Tienda + panel + API en un solo Worker de Cloudflare. Se publica solo con GitHub Actions al cambiar `usmcshoes/**` en `main`.

- URL: `zenix.com.ar/usmcshoes/` (panel: `/usmcshoes/#admin` o `/usmcshoes/panel`).
- Datos: base D1 `bodegon10` (la cuenta llegó al límite de 10 bases), con tablas propias `usmc_*` (ver `schema.sql`).
- La contraseña del panel está en `usmc_auth` (hash PBKDF2), no en el repositorio. Se cambia desde Ajustes.
- Stock: se descuenta al confirmar un pedido y se devuelve si se cancela un pedido confirmado.
- Fotos del catálogo: carpeta `usmcshoes/img/`; las que se suben desde el panel van a `usmc_images`.
