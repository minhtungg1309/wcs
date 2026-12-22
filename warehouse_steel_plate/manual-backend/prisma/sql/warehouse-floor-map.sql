CREATE TABLE IF NOT EXISTS warehouse_floor_maps (
  warehouse_id TEXT PRIMARY KEY REFERENCES warehouses(id) ON DELETE CASCADE,
  layout JSONB NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0)
);
