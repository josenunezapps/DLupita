-- Club de clientes (Zenix Club integrado). Se aplica después de schema.sql en la D1 "aurora".
CREATE TABLE IF NOT EXISTS club_customers (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL, last INTEGER NOT NULL, stamps INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, visits INTEGER NOT NULL DEFAULT 0, redeemed INTEGER NOT NULL DEFAULT 0, referred_by TEXT, ref_paid INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS club_events (id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, ts INTEGER NOT NULL, type TEXT NOT NULL, n INTEGER NOT NULL, ref TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS club_events_ref ON club_events (type, ref);
CREATE INDEX IF NOT EXISTS club_events_cid ON club_events (cid, ts);
ALTER TABLE bookings ADD COLUMN club_cid TEXT;
ALTER TABLE bookings ADD COLUMN reward INTEGER NOT NULL DEFAULT 0;
