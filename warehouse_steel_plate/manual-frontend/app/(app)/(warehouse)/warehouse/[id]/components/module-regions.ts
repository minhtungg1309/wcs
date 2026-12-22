import type { ModuleRegionConfig } from './warehouse-types';

/** Preserve stored Tower_floor identities; only create a draft when none exists. */
export function resolveModuleRegion(
  module: { id: string; name: string },
  regions: ModuleRegionConfig[],
  physicalFloorId: string,
  draftId: string,
): ModuleRegionConfig {
  return regions.find(f => f.moduleId === module.id && f.mapScopeId === physicalFloorId) || {
    id: draftId,
    moduleId: module.id,
    mapScopeId: physicalFloorId,
    name: module.name,
    nodes: [],
    devices: [],
    isNew: true,
  };
}
