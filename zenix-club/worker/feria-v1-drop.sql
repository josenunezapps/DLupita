-- Se corre UNA sola vez, antes de feria.sql, para reemplazar las tablas v1 de Feria Abierta.
-- Solo es seguro si están vacías: SELECT (SELECT count(*) FROM feria_users)+(SELECT count(*) FROM feria_orders)+(SELECT count(*) FROM feria_products);
DROP TABLE IF EXISTS feria_movements;
DROP TABLE IF EXISTS feria_order_items;
DROP TABLE IF EXISTS feria_orders;
DROP TABLE IF EXISTS feria_products;
DROP TABLE IF EXISTS feria_sessions;
DROP TABLE IF EXISTS feria_users;
DROP TABLE IF EXISTS feria_stalls;
DROP TABLE IF EXISTS feria_attempts;
