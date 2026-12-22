-- Additive upgrade for existing databases managed using prisma db push.
ALTER TABLE "warehouses" ADD COLUMN IF NOT EXISTS "map_view" VARCHAR(16) NOT NULL DEFAULT 'PLAN';
