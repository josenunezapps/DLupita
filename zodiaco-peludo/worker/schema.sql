CREATE TABLE IF NOT EXISTS ordenes (
  id        TEXT PRIMARY KEY,           -- external_reference en Mercado Pago
  pet_id    TEXT NOT NULL,
  pet_name  TEXT NOT NULL,
  monto     INTEGER NOT NULL,
  estado    TEXT NOT NULL DEFAULT 'pendiente',  -- pendiente | pagado | rechazado
  pago_id   TEXT,
  creado    INTEGER NOT NULL,
  pagado    INTEGER
);
CREATE INDEX IF NOT EXISTS ordenes_estado ON ordenes (estado, creado);
