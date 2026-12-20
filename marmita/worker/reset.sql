-- Se corre UNA sola vez, al convertir la base que era de "Bodegón del 10" en la de La Marmita:
-- borra todo lo anterior (productos, pedidos, fotos, sesiones, clientes del club, avisos).
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS settings;
DROP TABLE IF EXISTS auth;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS images;
DROP TABLE IF EXISTS attempts;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS visits;
DROP TABLE IF EXISTS club_customers;
DROP TABLE IF EXISTS club_events;
DROP TABLE IF EXISTS kv;
DROP TABLE IF EXISTS push_subs;
