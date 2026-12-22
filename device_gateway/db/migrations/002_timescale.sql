CREATE EXTENSION IF NOT EXISTS timescaledb;
SELECT create_hypertable('telemetry.device_samples','observed_at',chunk_time_interval => INTERVAL '1 day',if_not_exists => TRUE);
ALTER TABLE telemetry.device_samples SET (
 timescaledb.compress,
 timescaledb.compress_segmentby = 'gateway_id,mode,sn',
 timescaledb.compress_orderby = 'observed_at DESC'
);
SELECT add_compression_policy('telemetry.device_samples', INTERVAL '7 days', if_not_exists => TRUE);
SELECT add_retention_policy('telemetry.device_samples', INTERVAL '90 days', if_not_exists => TRUE);
