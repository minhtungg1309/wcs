# Device Gateway

Independent Go process providing the shared gRPC DeviceGateway API and drivers
for physical devices. The first driver is SEER AMR.

## Communication

- WCS -> Gateway: gRPC with streamed ACK, RUNNING and terminal command events.
- Gateway -> SEER: binary TCP request/response, ports 19204 (status) and 19206 (navigation).
- QueryState and Cancel are separate RPCs. The caller provides device SN and mode.
- The Gateway owns robot IP/ports and driver operation configuration. WCS holds only the Gateway endpoint.
- The protobuf contract lives in ../contracts/device/v1/device.proto.

SEER commands implemented from the supplied golang_AMR reference:

| Command | Request / response IDs | Purpose |
| --- | --- | --- |
| Location | 1004 / 11004 | Coordinates and station |
| Navigation status | 1020 / 11020 | Operating and container state |
| Designated navigation | 3066 / 13066 | Station-based task |
| Task status | 1110 / 11110 | Completion by the original task ID |
| Cancel navigation | 3003 / 13003 | Cancel the active task |

The driver maintains separate persistent status and navigation TCP sessions, reconnects after failed exchanges and never automatically repeats a navigation command.

The driver checks the robot station, task ID, task result and container state.
PICK and PLACE additionally require model-specific operation strings and observed
load identity. The SIM_PICK and SIM_PLACE strings are only supported by the local
simulator. No real robot operation string is assumed.

## Run the local simulator

From the repository root, use three separate terminals.

Terminal 1:

    cd device_simulator
    go run ./cmd/seer

Terminal 2:

    cd device_gateway
    go run ./cmd/server -config configs/simulator.yaml

Terminal 3:

    cd warehouse_wcs
    go run ./cmd/server -config configs/local.yaml

The WCS PostgreSQL instance and migrations must already be available.

Create a simulation site and floor operational area, then register a device
using the SEER Simulator preset in the Devices page, or use:

    POST /api/v1/wcs/sites/{site_id}/devices

    {
      "area_id": "<floor-area-uuid>",
      "sn": "AMR-01",
      "name": "SEER AMR Simulator",
      "device_class": "CARRIER",
      "mode": "SIM",
      "transport": "TCP",
      "driver": "gateway_grpc",
      "endpoint": "127.0.0.1:9095",
      "capabilities": ["FLOOR_AMR", "PICK", "PLACE"],
      "config": {"exec_timeout_ms": 60000},
      "is_enabled": true
    }

In the floor map, configure the source and destination bindings with robot
station IDs via the existing SaveSubMapLayout API
(PUT /api/v1/wcs/sub-maps/{sub_map_id}/layout). Each binding should contain:

    "device_address": {"station_id": "LM02"}

Use LM02 for source and LM03 for destination. Publish the map. Seed workflows
using POST /api/v1/wcs/sites/{site_id}/workflows/seed-defaults and select
seer_pick_place_v1 in the execution request. The local robot simulator starts
at LM01 and produces load identity LU-TEST after pickup; use LU-TEST for this
demonstration. Use a dedicated floor area or disable other carriers in that area
so the existing WCS selector selects AMR-01.

Read live state with:

    GET /api/v1/wcs/sites/{site_id}/devices/{device_id}/state

## Real equipment configuration

configs/local.yaml starts in REAL mode with an empty device allowlist. Add an
entry with driver=seer, sn, host (robot IP), status_port and navigation_port;
the ports default to 19204 and 19206. Set the actual pick_operation and
place_operation only after checking the installed controller's API and
container sensing. Register the corresponding WCS device as CARRIER, REAL,
TCP, gateway_grpc. Its endpoint is the Gateway host:port, its SN must match the
Gateway configuration, and location bindings must contain real station IDs.

The gRPC listener binds loopback by default and currently uses plaintext.
Deployment across machines requires a protected industrial network and
authentication/TLS configuration. The SIM Gateway accepts only SIM commands
and only loopback robot addresses; the REAL Gateway accepts only REAL commands.

## Journal and recovery

The Gateway writes a durable per-device active marker before dispatch and
stores final receipts by idempotency key. Identical requests replay the receipt.
An uncertain result leaves the device blocked after a Gateway restart. A
cancel RPC requests robot cancellation; it does not constitute physical
reconciliation. Inspect robot state and reconcile WCS and physical load
position before clearing an active marker or restarting job processing.
There is currently no automated reconciliation/unlock API.

## Verification

    cd device_gateway
    go test ./...

This integration test starts an isolated TCP robot simulator and gRPC listener,
verifies PICK/PLACE, idempotency, receipt replay after restart, and blocking
after an uncertain result.

For the standalone process test, start the simulator and gateway as above,
then in warehouse_wcs:

    $env:WCS_SEER_SIM_ENDPOINT = "127.0.0.1:9095"
    go test ./internal/gateway -run TestSEERLiveSimulator -v

This test exercises the WCS adapter through the independent Gateway and wire
protocol simulator. It does not require PostgreSQL.

## Virtual Tower and AMR

Start an independent SIM Gateway for existing Tower/AMR scenarios:

    cd device_gateway
    go run ./cmd/server -config configs/virtual.yaml

Default port: 9096. WCS automatically provisions virtual devices on this SIM
Gateway. Register new devices with driver=gateway_grpc, mode=SIM and
config.simulation_profile=virtual_tower or virtual_amr. Omit the endpoint to use
the configured simulation endpoint, or set it explicitly. Existing virtual_tower
and virtual_amr records remain supported as compatibility aliases. Existing
seer_amr and seer_sim records are also supported as aliases for gateway_grpc.

Virtual device snapshots and journal are stored in the Gateway's journal
directory. The legacy HTTP Hub command in warehouse_wcs is a proxy to this
Gateway; it contains no physical model. Its old HTTP endpoint remains :8095.

ValidateCommand checks the target and expected device class before dispatch.
A SIM Gateway must explicitly set allow_virtual_devices=true to accept virtual
registration. Registering an existing SN with a different profile or settings
is rejected while that Gateway is running.

To run the live WCS adapter test:

    $env:WCS_VIRTUAL_GATEWAY_ENDPOINT = "127.0.0.1:9096"
    go test ./internal/gateway -run TestVirtualGatewayLive -v

The test uses isolated virtual SNs and exercises Tower and AMR over the same
Gateway endpoint.
