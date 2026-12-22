# Device contract

Versioned Protocol Buffers contract shared by the WCS and Device Gateway modules.

Regenerate Go bindings from the repository root (protoc, protoc-gen-go and
protoc-gen-go-grpc must be available on PATH):

    protoc -Icontracts --go_out=contracts --go_opt=paths=source_relative --go-grpc_out=contracts --go-grpc_opt=paths=source_relative contracts/device/v1/device.proto

Execute streams ACK, RUNNING and terminal events. QueryState and Cancel are
independent unary RPCs. Device-specific address data travels in target_address_json.
The Gateway enforces device mode and resolves each SN against its local registry.

ValidateCommand preflights device-specific targets; RegisterSimulation is enabled only on explicitly configured SIM Gateways.
