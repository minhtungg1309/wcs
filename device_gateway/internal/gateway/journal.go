package gateway

import "device_gateway/internal/ports"

// Journal is the persistence port used by the Gateway service to serialize
// commands and replay terminal receipts.
type Journal = ports.Journal
