CREATE TABLE wcs.resource_leases (
 resource_key text PRIMARY KEY,
 owner_id text NOT NULL,
 status text NOT NULL DEFAULT 'HELD' CHECK(status IN ('HELD','RECONCILIATION')),
 reason text,
 acquired_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_resource_leases_owner ON wcs.resource_leases(owner_id);
