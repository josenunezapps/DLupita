-- Tablas de Usmcshoes (comparten la base D1 "bodegon10"; todas con prefijo usmc_).
CREATE TABLE IF NOT EXISTS usmc_products (id TEXT PRIMARY KEY, data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS usmc_settings (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usmc_auth (id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usmc_sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usmc_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usmc_images (key TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usmc_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'nuevo', name TEXT NOT NULL, phone TEXT NOT NULL, mode TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', pay TEXT NOT NULL DEFAULT 'Efectivo', items TEXT NOT NULL, shipping INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usmc_wait (id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL, prod_id TEXT NOT NULL, size INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
-- La contraseña del panel (usmc_auth) y los datos iniciales se cargaron una sola vez; la contraseña no está en el repositorio.
