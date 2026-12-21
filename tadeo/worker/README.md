# Tadeo Minimarket · Worker de Cloudflare

Tienda (carpeta `tadeo/`), API (`/api/*`) y panel del dueño en un solo Worker, con la base D1 `tadeo`.

- Dominio: https://tadeo.zenix.com.ar
- Panel del dueño: https://tadeo.zenix.com.ar/#admin (la contraseña se cambia desde Configuración)
- Publicación: automática con GitHub Actions (`.github/workflows/deploy-tadeo.yml`) en cada cambio de `tadeo/`. Usa el secreto `CLOUDFLARE_API_TOKEN`.
- Las tablas y los datos iniciales (productos, horario, promociones) se crean solos en la primera consulta. Esquema documentado en `schema.sql`.
- La tienda también funciona sola (sin servidor) con los datos de ejemplo embebidos, por ejemplo desde GitHub Pages; en ese caso lee el catálogo en vivo del Worker si está disponible.
