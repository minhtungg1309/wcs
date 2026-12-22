# Device Simulator

Independent local SEER wire-protocol simulator for development and tests.

    go run ./cmd/seer

Listens on 127.0.0.1:19204 and 127.0.0.1:19206 by default. It models station
navigation, task status, cancellation and the simulated container operations
SIM_PICK and SIM_PLACE. The simulated item is LU-TEST.

Use device_gateway/configs/simulator.json to connect the real SEER protocol
driver to this simulator. See ../device_gateway/README.md for the WCS setup.


Virtual Tower and AMR physical models are in `virtual/`. The external Device
Gateway hosts these models in SIM mode and persists their snapshots. Start
`device_gateway/configs/virtual.json` (port 9096) for regular WCS simulations.
