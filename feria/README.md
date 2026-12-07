# Feria Abierta 0.2.0

Marketplace multivendedor. Proyecto independiente del sitio existente en DLupita; no reemplaza la portada ni las otras demos.

## Ejecutar localmente

Requiere Node.js 22.13+. Desde `feria/`:

    node server.js admin admin@tudominio.com "UnaContraseñaSegura"
    npm start

Abrir http://127.0.0.1:3000. Crear puestos desde el panel de administración. Cada feriante recibe su propia cuenta, catálogo, inventario y pedidos. No hay cuentas ni productos de demostración preinstalados.

## Despliegue

Configurar un servicio Node/Docker con directorio raíz `feria` y almacenamiento persistente. El Dockerfile incluido usa Node 22, escucha en 0.0.0.0:3000 y guarda SQLite en /app/data. Montar volumen persistente en /app/data. En el proveedor configurar:

- HOST=0.0.0.0
- DATA_DIR=/app/data
- PORT (inyectado por el proveedor o 3000)
- TRUST_PROXY=1 si el servicio está detrás de un proxy (Railway, Cloudflare): usa la IP real del cliente para los límites de intentos. Sin esto, todos los visitantes comparten el mismo límite.
- PUBLIC_ORIGIN=https://dominio-real-del-servicio (sin barra final)
- COOKIE_SECURE=1
- ADMIN_EMAIL y ADMIN_PASSWORD como variables privadas para el primer arranque. Retirar la contraseña de bootstrap tras crear la cuenta.

Health check: /api/health. Usar una sola instancia con volumen SQLite; no escalar a múltiples réplicas sin migrar la base. Configurar HTTPS, backups consistentes de SQLite, protección antispam y límites de proxy.

GitHub Pages y otros hostings exclusivamente estáticos no ejecutan el servidor Node. El código en GitHub no implica que la aplicación esté publicada.

## Funciones

- Directorio de puestos y catálogo público, búsqueda, categorías y carrito multivendedor.
- Pedidos por puesto con control transaccional de stock y restitución al cancelar.
- Seguimiento de pedido por código y teléfono (tolera formatos distintos: espacios, guiones, +54).
- Las fotos se sirven por /api/img/ID con caché, no dentro del catálogo, para que la lista de productos cargue rápido.
- Panel vendedor: productos, fotos, stock, movimientos, estados de pedidos, configuración de tienda, contraseña, exportación CSV de inventario y pedidos.
- Administración general: crear, editar, activar/desactivar puestos, restablecer credenciales y consultar estadísticas agregadas.
- Contraseñas scrypt, cookies HttpOnly, sesiones almacenadas como hash, controles de acceso por puesto, límites básicos de solicitudes y validación del origen.
- Compras con pago coordinado directamente con el puesto. No cobra tarjetas ni integra Mercado Pago en esta versión; no se simula ningún pago.

## Verificación

`npm test` ejecuta el flujo de integración en una base temporal y comprueba autorización, stock, pedidos, seguimiento, cambios de contraseña y estados. No altera la base real.

Antes de abrir a público: validar interfaz en navegador móvil y desktop, configurar backups, datos de contacto, condiciones y privacidad de la feria y evaluar pasarela de cobro por vendedor.
