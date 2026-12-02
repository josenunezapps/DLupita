# El Carrito y Bodegón del 10 · Demo comercial de Zenix AR

Tienda (carpeta `bodegon10/`) y API (`/api/*`) en un solo Worker de Cloudflare, con la base D1 **`bodegon10`** (propia: no comparte productos, pedidos, imágenes ni contraseñas con Flama ni con ninguna otra app).

- Tienda: https://zenix.com.ar/bodegon10/ (también https://bodegon10.zenix.com.ar)
- Panel: https://zenix.com.ar/bodegon10/#admin (o `/bodegon10/panel/` para instalarlo como app)
- Publicación: automática con GitHub Actions (`.github/workflows/deploy-bodegon10.yml`) en cada cambio de `bodegon10/`. Usa el secreto `CLOUDFLARE_API_TOKEN`.
- Esquema: `schema.sql`. Los productos, ajustes y contraseña iniciales se cargan en la D1 una sola vez (la contraseña no está en el repositorio; se cambia desde Configuración).

## Es una demo
- Precios demostrativos (marcados como tales) o "A consultar". Fotos de referencia.
- Los pedidos **no se envían a ningún lado** (sin WhatsApp, sin mail): quedan solo en el panel de prueba y se borran a los 7 días.
- Datos de contacto, dirección y horarios: "A confirmar con el local".
