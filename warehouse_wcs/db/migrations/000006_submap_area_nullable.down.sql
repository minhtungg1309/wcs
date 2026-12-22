-- Revert: only safe when all sub_maps have non-null area_id
ALTER TABLE wcs.sub_maps
    ALTER COLUMN area_id SET NOT NULL;
