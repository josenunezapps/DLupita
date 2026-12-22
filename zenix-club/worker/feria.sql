-- Feria Abierta v2 · esquema D1 (base "zenix-club"; todas las tablas llevan el prefijo feria_)
-- Precios en pesos enteros. Cantidades enteras: unidades, o GRAMOS cuando unit='kg' (el precio es por kilo).
-- Fechas en milisegundos (Date.now()). Todo el stock vive en feria_variants: un producto sin talles tiene una variante sin nombre.
CREATE TABLE IF NOT EXISTS feria_config(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS feria_stalls(id INTEGER PRIMARY KEY,number INTEGER UNIQUE,name TEXT NOT NULL,owner TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',mode TEXT NOT NULL DEFAULT 'reserve' CHECK(mode IN('show','reserve','transfer')),alias TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('pending','active','paused')),created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_users(id INTEGER PRIMARY KEY,login TEXT UNIQUE NOT NULL,password TEXT NOT NULL DEFAULT '',role TEXT NOT NULL CHECK(role IN('admin','vendor')),stall_id INTEGER UNIQUE REFERENCES feria_stalls(id));
CREATE TABLE IF NOT EXISTS feria_invites(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL UNIQUE REFERENCES feria_users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES feria_users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_attempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL,reset INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_products(id INTEGER PRIMARY KEY,stall_id INTEGER NOT NULL REFERENCES feria_stalls(id),name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',price INTEGER NOT NULL CHECK(price>=0),cost INTEGER NOT NULL DEFAULT 0,unit TEXT NOT NULL DEFAULT 'u' CHECK(unit IN('u','kg')),single INTEGER NOT NULL DEFAULT 0,low INTEGER NOT NULL DEFAULT 3,promo INTEGER NOT NULL DEFAULT 0 CHECK(promo BETWEEN 0 AND 90),visible INTEGER NOT NULL DEFAULT 1,blocked INTEGER NOT NULL DEFAULT 0,deleted INTEGER NOT NULL DEFAULT 0,img INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_images(product_id INTEGER PRIMARY KEY REFERENCES feria_products(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS feria_variants(id INTEGER PRIMARY KEY,product_id INTEGER NOT NULL REFERENCES feria_products(id),name TEXT NOT NULL DEFAULT '',stock INTEGER NOT NULL DEFAULT 0 CHECK(stock>=0),active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS feria_orders(id INTEGER PRIMARY KEY,code TEXT UNIQUE NOT NULL,token TEXT UNIQUE NOT NULL,key TEXT UNIQUE NOT NULL,stall_id INTEGER NOT NULL REFERENCES feria_stalls(id),customer TEXT NOT NULL,phone TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',total INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'new' CHECK(status IN('new','ready','done','cancelled')),transfer INTEGER NOT NULL DEFAULT 0,paid INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_order_items(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES feria_orders(id),product_id INTEGER NOT NULL,variant_id INTEGER NOT NULL,name TEXT NOT NULL,variant TEXT NOT NULL DEFAULT '',unit TEXT NOT NULL,price INTEGER NOT NULL,cost INTEGER NOT NULL,qty INTEGER NOT NULL,total INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_closings(id INTEGER PRIMARY KEY,stall_id INTEGER NOT NULL REFERENCES feria_stalls(id),total INTEGER NOT NULL,profit INTEGER NOT NULL,count INTEGER NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_sales(id INTEGER PRIMARY KEY,key TEXT UNIQUE NOT NULL,stall_id INTEGER NOT NULL REFERENCES feria_stalls(id),order_id INTEGER UNIQUE REFERENCES feria_orders(id),total INTEGER NOT NULL,discount INTEGER NOT NULL DEFAULT 0,pay TEXT NOT NULL CHECK(pay IN('Efectivo','Transferencia','QR')),voided INTEGER NOT NULL DEFAULT 0,closing_id INTEGER REFERENCES feria_closings(id),created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_sale_items(id INTEGER PRIMARY KEY,sale_id INTEGER NOT NULL REFERENCES feria_sales(id),product_id INTEGER,variant_id INTEGER,name TEXT NOT NULL,variant TEXT NOT NULL DEFAULT '',unit TEXT NOT NULL,price INTEGER NOT NULL,cost INTEGER NOT NULL,qty INTEGER NOT NULL,total INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_movements(id INTEGER PRIMARY KEY,stall_id INTEGER NOT NULL,variant_id INTEGER NOT NULL,name TEXT NOT NULL,unit TEXT NOT NULL,delta INTEGER NOT NULL,reason TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_fees(stall_id INTEGER NOT NULL REFERENCES feria_stalls(id),month TEXT NOT NULL,amount INTEGER NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(stall_id,month));
CREATE TABLE IF NOT EXISTS feria_notices(id INTEGER PRIMARY KEY,text TEXT NOT NULL,public INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feria_reads(notice_id INTEGER NOT NULL,stall_id INTEGER NOT NULL,PRIMARY KEY(notice_id,stall_id));
CREATE INDEX IF NOT EXISTS feria_products_stall ON feria_products(stall_id,deleted);
CREATE INDEX IF NOT EXISTS feria_variants_product ON feria_variants(product_id);
CREATE INDEX IF NOT EXISTS feria_orders_stall ON feria_orders(stall_id,status);
CREATE INDEX IF NOT EXISTS feria_items_order ON feria_order_items(order_id);
CREATE INDEX IF NOT EXISTS feria_sales_stall ON feria_sales(stall_id,closing_id);
CREATE INDEX IF NOT EXISTS feria_sale_items_sale ON feria_sale_items(sale_id);
CREATE INDEX IF NOT EXISTS feria_movements_stall ON feria_movements(stall_id,id);
CREATE INDEX IF NOT EXISTS feria_closings_stall ON feria_closings(stall_id,id);
CREATE INDEX IF NOT EXISTS feria_sale_items_product ON feria_sale_items(product_id,sale_id);
