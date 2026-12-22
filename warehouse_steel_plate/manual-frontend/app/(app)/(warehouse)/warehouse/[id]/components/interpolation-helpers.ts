export interface GridPos {
  r: number;
  c: number;
}

export interface SLAMPoint {
  instanceName: string; // e.g., "LM17"
  x: number;            // physical coordinate x in meters
  y: number;            // physical coordinate y in meters
}

/**
 * Calculates the pixel position of the AMR robot on the grid map.
 * 
 * @param robotX Physical x coordinate of the robot
 * @param robotY Physical y coordinate of the robot
 * @param lastStation Code/value of the station the robot is coming from (e.g., "LM16")
 * @param currentStation Code/value of the station the robot is heading to (e.g., "LM17")
 * @param advancedPointList List of physical SLAM points (kept for compatibility)
 * @param valueToGridMap Mapping from station name (node value/name) to grid position { r, c }
 * @param cellSize Grid cell size in pixels (default: 30)
 */
export const getInterpolatedRobotPixel = (
  robotX: number,
  robotY: number,
  lastStation: string | null,
  currentStation: string | null,
  advancedPointList: SLAMPoint[],
  valueToGridMap: Map<string, GridPos>,
  cellSize: number = 30
): { x: number; y: number } | null => {
  void advancedPointList;

  const findStationGrid = (station: string | null): GridPos | undefined => {
    const normalized = station?.trim();
    if (!normalized) return undefined;

    return (
      valueToGridMap.get(normalized) ||
      valueToGridMap.get(normalized.toUpperCase()) ||
      valueToGridMap.get(normalized.toLowerCase()) ||
      Array.from(valueToGridMap.entries()).find(([key]) => key.trim().toLowerCase() === normalized.toLowerCase())?.[1]
    );
  };

  const toPixel = (grid: GridPos) => ({
    x: grid.c * cellSize + cellSize / 2,
    y: grid.r * cellSize + cellSize / 2,
  });

  // Helper to convert physical coordinate in meters to grid col/row via linear regression
  const getFallbackPixel = () => {
    const col = (robotX + 21.8) / 0.7;
    const row = (robotY + 11.0) / 0.7;
    return {
      x: col * cellSize + cellSize / 2,
      y: row * cellSize + cellSize / 2,
    };
  };

  const currentGrid = findStationGrid(currentStation);
  if (currentGrid) return toPixel(currentGrid);

  const lastGrid = findStationGrid(lastStation);
  if (lastGrid) return toPixel(lastGrid);

  return getFallbackPixel();
};
