import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { BANDOS_ROOM } from './constants';

let placeholder: ArenaConfig | null = null;

/**
 * The room before the cache bake replaces it, and the arena every cache-free test runs on: the
 * floor rectangle with no interior collision. That is what the bake of 44_83 on plane 2 yields for
 * the room's interior (`bandosArena.cache.test.ts` compares the two when the pinned cache is
 * present); the bake adds the walls' flags on the boundary tiles, which no route inside the room
 * crosses.
 */
export function bandosPlaceholderArena(): ArenaConfig {
  if (placeholder) return placeholder;
  const { minX, maxX, minY, maxY } = BANDOS_ROOM;
  const walkableTiles = new Set<string>();
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) walkableTiles.add(`${x},${y}`);
  }
  placeholder = {
    bounds: { minX, maxX, minY, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
    walkableTiles,
    collisionMap: null,
  };
  return placeholder;
}
