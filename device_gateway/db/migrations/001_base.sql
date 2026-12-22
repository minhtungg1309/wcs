CREATE SCHEMA IF NOT EXISTS gateway;
CREATE SCHEMA IF NOT EXISTS telemetry;

CREATE TABLE gateway.gateways (
 gateway_id text PRIMARY KEY,
 mode text NOT NULL CHECK (mode IN ('SIM','REAL')),
 created_at timestamptz NOT NULL DEFAULT now(),
 legacy_imported boolean NOT NULL DEFAULT false
);
CREATE TABLE gateway.devices (
 gateway_id text NOT NULL REFERENCES gateway.gateways(gateway_id),
 sn text NOT NULL,
 mode text NOT NULL CHECK (mode IN ('SIM','REAL')),
 driver text NOT NULL,
 config jsonb NOT NULL DEFAULT '{}',
 physical_identity text,
 enabled boolean NOT NULL DEFAULT true,
 legacy_active_imported boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (gateway_id,sn),
 UNIQUE (mode,sn),
 UNIQUE (mode,physical_identity)
);
CREATE TABLE gateway.commands (
 gateway_id text NOT NULL,
 sn text NOT NULL,
 idempotency_key text NOT NULL,
 command_id text NOT NULL,
 fingerprint text NOT NULL,
 request jsonb NOT NULL,
 receipt jsonb,
 ack jsonb,
 acknowledged_at timestamptz,
 uncertain boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 PRIMARY KEY (gateway_id,sn,idempotency_key),
 UNIQUE (gateway_id,sn,command_id),
 FOREIGN KEY (gateway_id,sn) REFERENCES gateway.devices(gateway_id,sn)
);
CREATE TABLE gateway.active_commands (
 gateway_id text NOT NULL,
 sn text NOT NULL,
 command_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (gateway_id,sn),
 FOREIGN KEY (gateway_id,sn) REFERENCES gateway.devices(gateway_id,sn)
);
CREATE TABLE gateway.legacy_receipts (
 gateway_id text NOT NULL REFERENCES gateway.gateways(gateway_id),
 receipt_hash text NOT NULL,
 record jsonb NOT NULL,
 PRIMARY KEY(gateway_id,receipt_hash)
);
CREATE TABLE gateway.simulation_snapshots (
 gateway_id text NOT NULL,
 sn text NOT NULL,
 snapshot jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (gateway_id,sn),
 FOREIGN KEY (gateway_id,sn) REFERENCES gateway.devices(gateway_id,sn)
);
CREATE TABLE telemetry.device_samples (
 observed_at timestamptz NOT NULL,
 gateway_id text NOT NULL,
 mode text NOT NULL,
 sn text NOT NULL,
 online boolean NOT NULL,
 op_state text NOT NULL,
 x_mm integer NOT NULL,
 y_mm integer NOT NULL,
 z_mm integer NOT NULL,
 current_level integer NOT NULL,
 station text NOT NULL,
 has_load boolean NOT NULL,
 load_known boolean NOT NULL,
 battery_pct double precision,
 state jsonb NOT NULL
);
CREATE INDEX device_samples_lookup ON telemetry.device_samples (mode,sn,observed_at DESC);
