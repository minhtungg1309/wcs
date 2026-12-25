import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSubMapCanvasNodes,
  serializeSubMapLayout,
} from './wcs-map-adapter';
import type { WcsMapSnapshot, WcsSubMap } from '@/types/wcs';

test('CONTINUOUS_MM: preserves off-grid x/y/z, heading, colliding cells, and multi access points on rename', () => {
  const subMap: WcsSubMap = {
    id: 'sm-amr-1',
    site_id: 'site-amr',
    area_id: 'area-amr',
    map_version_id: 'mv-1',
    code: 'AMR-F1',
    floor_no: 1,
    coordinate_system: 'CONTINUOUS_MM',
    width_mm: 20000,
    height_mm: 15000,
    origin_x_mm: 0,
    origin_y_mm: 0,
    attributes: { cell_mm: 1200 },
    is_active: true,
  };

  // Two stations close enough that both round to the exact same grid cell (r=2, c=1)
  const snapshot: WcsMapSnapshot = {
    site: {
      id: 'site-amr',
      site_code: 'SITE-AMR',
      name: 'AMR Site',
      environment: 'SIMULATION',
      mode: 'SIMULATION',
      status: 'ACTIVE',
    },
    version: {
      id: 'mv-1',
      site_id: 'site-amr',
      revision: 1,
      catalog_revision: 1,
      status: 'DRAFT',
    },
    areas: [],
    sub_maps: [subMap],
    nodes: [
      {
        id: 'n-front',
        sub_map_id: subMap.id,
        code: 'N-A01-FRONT',
        x: 1350,
        y: 2475,
        z: 320,
        heading_deg: 90,
        point_type: 'HANDOFF',
        is_enabled: true,
      },
      {
        id: 'n-back',
        sub_map_id: subMap.id,
        code: 'N-A01-BACK',
        x: 1580,
        y: 2510,
        z: 320,
        heading_deg: 270,
        point_type: 'HANDOFF',
        is_enabled: true,
      },
    ],
    edges: [],
    stations: [
      {
        id: 'st-front',
        site_id: 'site-amr',
        area_id: 'area-amr',
        map_version_id: 'mv-1',
        sub_map_id: subMap.id,
        node_id: 'n-front',
        code: 'ST-A01-FRONT',
        station_type: 'WORKSTATION',
        carry_mode: 'CARRY_LOAD',
        capacity: 1,
        status: 'ACTIVE',
      },
      {
        id: 'st-back',
        site_id: 'site-amr',
        area_id: 'area-amr',
        map_version_id: 'mv-1',
        sub_map_id: subMap.id,
        node_id: 'n-back',
        code: 'ST-A01-BACK',
        station_type: 'WORKSTATION',
        carry_mode: 'CARRY_LOAD',
        capacity: 1,
        status: 'ACTIVE',
      },
    ],
    topology_links: [],
    traffic_zones: [],
    bindings: [
      {
        id: 'b-a01',
        site_id: 'site-amr',
        map_version_id: 'mv-1',
        location_code: 'A01',
        location_type: 'STORAGE',
        binding_type: 'STATION',
        physical_slot_ref: 'AMR:A01',
        area_id: 'area-amr',
        depth_index: 1,
        is_enabled: true,
      },
    ],
    access_points: [
      {
        id: 'ap-pick',
        binding_id: 'b-a01',
        sub_map_id: subMap.id,
        access_node_id: 'n-front',
        station_id: 'st-front',
        operation: 'PICK',
        approach_dir: 90,
        device_class: 'CARRIER',
        required_capabilities: ['JACK_UP'],
        priority: 1,
        is_enabled: true,
      },
      {
        id: 'ap-place',
        binding_id: 'b-a01',
        sub_map_id: subMap.id,
        access_node_id: 'n-back',
        station_id: 'st-back',
        operation: 'PLACE',
        approach_dir: 270,
        device_class: 'CARRIER',
        required_capabilities: ['JACK_UP'],
        priority: 2,
        is_enabled: true,
      },
    ],
  };

  const built = buildSubMapCanvasNodes(snapshot, subMap);
  const canvasEntries = Object.values(built.nodes);
  assert.equal(canvasEntries.length, 2, 'colliding CONTINUOUS_MM nodes must not overwrite each other');

  // Rename station ST-A01-FRONT -> ST-A01-FRONT-NEW without moving the node
  for (const cfg of canvasEntries) {
    if (cfg.code === 'N-A01-FRONT' && cfg.wcs?.station) {
      cfg.wcs.station.code = 'ST-A01-FRONT-NEW';
      if (cfg.wcs.binding) {
        cfg.wcs.binding.station_code = 'ST-A01-FRONT-NEW';
      }
    }
  }

  const saved = serializeSubMapLayout(subMap, built.nodes, snapshot.edges, snapshot.nodes);
  const frontNode = saved.nodes.find((n) => n.code === 'N-A01-FRONT');
  const backNode = saved.nodes.find((n) => n.code === 'N-A01-BACK');
  assert.ok(frontNode && backNode);
  assert.deepEqual(
    { x: frontNode.x, y: frontNode.y, z: frontNode.z, heading_deg: frontNode.heading_deg },
    { x: 1350, y: 2475, z: 320, heading_deg: 90 },
  );
  assert.deepEqual(
    { x: backNode.x, y: backNode.y, z: backNode.z, heading_deg: backNode.heading_deg },
    { x: 1580, y: 2510, z: 320, heading_deg: 270 },
  );

  assert.equal(saved.bindings.length, 1);
  const aps = saved.bindings[0].access_points || [];
  assert.equal(aps.length, 2);
  assert.equal(aps[0].station_code, 'ST-A01-FRONT-NEW');
  assert.equal(aps[0].operation, 'PICK');
  assert.equal(aps[0].approach_dir, 90);
  assert.equal(aps[0].device_class, 'CARRIER');
  assert.deepEqual(aps[0].required_capabilities, ['JACK_UP']);
  assert.equal(aps[1].operation, 'PLACE');
  assert.equal(aps[1].approach_dir, 270);
});

test('GRID_MM: rename preserves coordinates, moving cell updates grid coordinates', () => {
  const subMap: WcsSubMap = {
    id: 'sm-shuttle-1',
    site_id: 'site-shuttle',
    area_id: 'area-shuttle',
    map_version_id: 'mv-s1',
    code: 'L01',
    floor_no: 1,
    coordinate_system: 'GRID_MM',
    width_mm: 10800,
    height_mm: 6000,
    origin_x_mm: 0,
    origin_y_mm: 0,
    attributes: { cell_mm: 1200 },
    is_active: true,
  };

  const snapshot: WcsMapSnapshot = {
    site: {
      id: 'site-shuttle',
      site_code: 'SITE-SHUTTLE',
      name: 'Shuttle Site',
      environment: 'SIMULATION',
      mode: 'SIMULATION',
      status: 'ACTIVE',
    },
    version: {
      id: 'mv-s1',
      site_id: 'site-shuttle',
      revision: 1,
      catalog_revision: 1,
      status: 'DRAFT',
    },
    areas: [],
    sub_maps: [subMap],
    nodes: [
      {
        id: 'n-s1',
        sub_map_id: subMap.id,
        code: 'N01',
        x: 1200,
        y: 2400,
        z: 500,
        heading_deg: 0,
        point_type: 'STORAGE',
        is_enabled: true,
      },
    ],
    edges: [],
    stations: [],
    topology_links: [],
    traffic_zones: [],
    bindings: [],
    access_points: [],
  };

  // Case 1: Rename only -> preserves exact x, y, z
  const built1 = buildSubMapCanvasNodes(snapshot, subMap);
  const oldKey = `map_${subMap.id}:2,1`;
  assert.ok(built1.nodes[oldKey]);
  built1.nodes[oldKey].code = 'N01-RENAMED';
  const savedRename = serializeSubMapLayout(subMap, built1.nodes, [], snapshot.nodes);
  assert.equal(savedRename.nodes[0].code, 'N01-RENAMED');
  assert.deepEqual(
    { x: savedRename.nodes[0].x, y: savedRename.nodes[0].y, z: savedRename.nodes[0].z },
    { x: 1200, y: 2400, z: 500 },
  );

  // Case 2: Actively move node to another cell (r=3, c=4) -> updates x, y to new grid cell
  const built2 = buildSubMapCanvasNodes(snapshot, subMap);
  const movedCfg = built2.nodes[oldKey];
  delete built2.nodes[oldKey];
  const newKey = `map_${subMap.id}:3,4`;
  built2.nodes[newKey] = { ...movedCfg, key: newKey, cellKeys: ['3,4'] };
  const savedMoved = serializeSubMapLayout(subMap, built2.nodes, [], snapshot.nodes);
  assert.deepEqual(
    { x: savedMoved.nodes[0].x, y: savedMoved.nodes[0].y, z: savedMoved.nodes[0].z },
    { x: 4800, y: 3600, z: 500 },
  );
});
