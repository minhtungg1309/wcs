# Historical upgrade instructions

This document describes an earlier migration phase. After tower-direct-contract,
do not rerun the old schema/backfill scripts: they recreate retired structures.
Use `docs/TOWER_MAP_ARCHITECTURE.md` at the repository root for the current model.

Existing databases: run from `manual-backend` before starting the updated backend:

```powershell
npx prisma db execute --file prisma/sql/warehouse-map-view.sql --schema prisma/schema.prisma
npx prisma generate
```

The script adds `warehouses.map_view` with a `PLAN` default and can be run again.
It preserves existing node, location, tray and job data. Fresh databases created
from `schema.prisma` already include the field.

Configure a warehouse through the existing create/edit dialog:

- Select **Mặt cắt dọc (kho tháp)** for a vertical tower map.
- `row` is the maximum number of tray levels, counted from the bottom.
- `column` is the total width of the shared grid, including visual gaps.
- `number_floor` remains the number of physical building floors.
- `number_tower` is the number of modules initially created for a new warehouse.

For four double towers with 30 levels, use 4 modules, 30 levels, 11 columns
and 1 physical floor. In the existing configuration screen, assign each module
its own region: columns A/B, D/E, G/H, J/K. Configure the two storage sides using
the existing zone controls. Gaps are unassigned cells and not storage locations.

Vertical configuration uses **Module kho → Khu vực → Vị trí**. Open a module,
choose **Chọn vùng trên bản đồ**, select its cells and save. The internal
Tower_floor link is created automatically for an unconfigured module; existing
regions retain their IDs. The separate **Tầng** step is only shown for PLAN maps.
In vertical views, the physical floor selector and copy control are hidden when
the warehouse has only one physical floor.

Stored coordinates remain one-based: `x` = global column, `y` = level,
`z` = physical building floor. Only the display projection reverses the rows.
Changing the view does not relocate trays or rewrite existing position codes.
For existing maps, verify that their row numbering matches actual tray levels
before selecting the vertical view; existing coordinates are not migrated.

Coordinates describe the configuration grid, not PLC motion coordinates.
