# Tamos Fritos · Demo comercial de Zenix AR

Misma app y mismo panel que Brasero / OWEN, con la carta de Tamos Fritos.

- Tienda: https://tamos.zenix.com.ar
- Panel: https://tamos.zenix.com.ar/panel/ (o `/#admin`)
- Publicación: GitHub Actions (`.github/workflows/deploy-tamos.yml`) en cada cambio de `tamos/`.
- Base: D1 `brasero` compartida, tablas con prefijo `tamos_` (`schema.sql` + `seed.sql`, aplicados a mano).
- Demo con panel abierto (`OPEN_PANEL=1`). Para pedir contraseña: `node tools/set-password.mjs "clave"`, aplicar el SQL y quitar `OPEN_PANEL`.
