import type { LeviathanAdditionsOptions } from '../../types/leviathanAdditions';
import type { SceneNpcHighlight } from '../../types/npcHighlight';
import { PATHFINDER_NPC_ID, PATHFINDER_RADIUS, PATHFINDER_SIZE } from './pathfinder';
import { TORNADO_NPC_ID } from './tornado';

/** How far the pathfinder's area reaches past its 3×3: the square `isInsidePathfinderArea` tests. */
const PATHFINDER_AREA_MARGIN = PATHFINDER_RADIUS - (PATHFINDER_SIZE - 1) / 2;

/** The outlines Leviathan Additions draws, none while the plugin is off (`null`). */
export function leviathanMarkers(options: LeviathanAdditionsOptions | null): readonly SceneNpcHighlight[] {
  if (!options) return [];
  const { tornadoMarker, tornadoColor, pathfinderArea, pathfinderColor } = options;
  const markers: SceneNpcHighlight[] = [];
  if (tornadoMarker !== 'off') {
    // Not while it is gone after a hit, its model riding on the player.
    markers.push({
      npcName: 'Tornado',
      npcTypeId: TORNADO_NPC_ID,
      color: tornadoColor,
      mode: tornadoMarker,
      drawWhileHidden: false,
    });
  }
  if (pathfinderArea !== 'off') {
    markers.push({
      npcName: 'Abyssal pathfinder',
      npcTypeId: PATHFINDER_NPC_ID,
      color: pathfinderColor,
      mode: pathfinderArea,
      margin: PATHFINDER_AREA_MARGIN,
    });
  }
  return markers;
}
