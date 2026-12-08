# Doña Lupita · Worker de Cloudflare

La web de Doña Lupita (carpeta `lupita/`), la API (`/api/*`) y el panel en un solo Worker, con la base D1 `lupita`.

- Web: https://zenix.com.ar/dlupita/ (la dirección vieja /dl-vista-7q4m redirige acá)
- Panel del dueño: https://zenix.com.ar/dlupita/admin/ (copia del panel de Brasero: pedidos, productos, configuración y club)
- Publicación: automática con GitHub Actions (`.github/workflows/deploy-lupita.yml`) en cada cambio de `lupita/`. Usa el secreto `CLOUDFLARE_API_TOKEN`.
- Esquema de la base: `schema.sql`. Prueba local de punta a punta: `node test/lupita.test.mjs`.
