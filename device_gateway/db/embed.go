package db

import "embed"

// Migrations holds the embedded SQL migration files for the gateway and telemetry schemas.
//
//go:embed migrations/*.sql
var Migrations embed.FS
