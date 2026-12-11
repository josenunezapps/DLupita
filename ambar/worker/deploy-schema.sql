-- Estudio Ámbar (app de turnos) · base D1 "ambar". Tablas de la app.
CREATE TABLE IF NOT EXISTS bookings (id TEXT PRIMARY KEY, date TEXT NOT NULL, time TEXT NOT NULL, duration INTEGER NOT NULL, barber_id TEXT NOT NULL, service_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed', phone TEXT NOT NULL DEFAULT '', data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), ip TEXT NOT NULL DEFAULT '', club_cid TEXT, reward INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date);
CREATE INDEX IF NOT EXISTS idx_bookings_phone ON bookings(phone);
CREATE INDEX IF NOT EXISTS idx_bookings_ip ON bookings(ip, created_at);
CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY, date TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, barber_id TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);

-- Club de clientes (Zenix Club integrado). Se aplica después de schema.sql en la D1 "ambar".
CREATE TABLE IF NOT EXISTS club_customers (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL, last INTEGER NOT NULL, stamps INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, visits INTEGER NOT NULL DEFAULT 0, redeemed INTEGER NOT NULL DEFAULT 0, referred_by TEXT, ref_paid INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS club_events (id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, ts INTEGER NOT NULL, type TEXT NOT NULL, n INTEGER NOT NULL, ref TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS club_events_ref ON club_events (type, ref);
CREATE INDEX IF NOT EXISTS club_events_cid ON club_events (cid, ts);
