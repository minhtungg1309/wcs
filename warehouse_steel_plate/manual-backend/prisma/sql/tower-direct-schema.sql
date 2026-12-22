-- Expand only: legacy tables/columns remain available during transition.
ALTER TABLE zones ADD COLUMN IF NOT EXISTS tower_id VARCHAR(255) REFERENCES towers(id);
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS tower_id VARCHAR(255) REFERENCES towers(id);
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS side_code VARCHAR(32);
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS level_number INTEGER;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS tower_id VARCHAR(255) REFERENCES towers(id);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS side_code VARCHAR(32);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS level_number INTEGER;
CREATE INDEX IF NOT EXISTS zones_tower_id_idx ON zones(tower_id);
CREATE INDEX IF NOT EXISTS nodes_tower_id_idx ON nodes(tower_id);
CREATE INDEX IF NOT EXISTS locations_tower_id_idx ON locations(tower_id);
-- Retain original links solely for a controlled rollback of migrated records.
CREATE TABLE IF NOT EXISTS tower_map_legacy_links (
  entity_kind VARCHAR(16) NOT NULL,
  entity_id TEXT NOT NULL,
  tower_floor_id TEXT NOT NULL,
  PRIMARY KEY(entity_kind, entity_id)
);
