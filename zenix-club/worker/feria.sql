-- Feria Abierta · esquema D1 (se agrega a la base "zenix-club"; todas las tablas llevan el prefijo feria_)
CREATE TABLE IF NOT EXISTS feria_stalls(id INTEGER PRIMARY KEY,name TEXT NOT NULL,slug TEXT NOT NULL UNIQUE,description TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',location TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS feria_users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','vendor')),stall_id INTEGER REFERENCES feria_stalls(id));
CREATE TABLE IF NOT EXISTS feria_sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES feria_users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_products(id INTEGER PRIMARY KEY,stall_id INTEGER NOT NULL REFERENCES feria_stalls(id),name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',price INTEGER NOT NULL CHECK(price>=0),stock INTEGER NOT NULL CHECK(stock>=0),image TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS feria_orders(id INTEGER PRIMARY KEY,code TEXT UNIQUE NOT NULL,stall_id INTEGER NOT NULL REFERENCES feria_stalls(id),customer TEXT NOT NULL,phone TEXT NOT NULL,delivery TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',total INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS feria_order_items(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES feria_orders(id),product_id INTEGER NOT NULL REFERENCES feria_products(id),name TEXT NOT NULL,price INTEGER NOT NULL,quantity INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_movements(id INTEGER PRIMARY KEY,product_id INTEGER NOT NULL REFERENCES feria_products(id),delta INTEGER NOT NULL,reason TEXT NOT NULL,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS feria_attempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL,reset INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS feria_products_stall ON feria_products(stall_id);
CREATE INDEX IF NOT EXISTS feria_orders_stall ON feria_orders(stall_id);
CREATE INDEX IF NOT EXISTS feria_items_order ON feria_order_items(order_id);
CREATE INDEX IF NOT EXISTS feria_movements_product ON feria_movements(product_id);
