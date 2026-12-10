import { CacheManager } from '../../../../cache/CacheManager';
import { OpenRS2Client } from '../../../../cache/OpenRS2Client';
import type { ArenaConfig } from '../../../../core/arena/ArenaConfig';
import { setResolvedArenaConfig } from '../../../../core/constants';
import { ENCOUNTER_CORE_MODULES } from '../../../../encounters/modules';
import { ArchiveLocTypeLoader } from '../../../../rs/config/loctype/LocTypeLoader';
import { MapLoader } from '../../../../rs/map/MapLoader';
import { openRealCache, skipWithoutRealCache } from '../../../../test/helpers/real-cache';

const CONFIG_INDEX = 2;
const LOC_ARCHIVE = 6;
const MAP_INDEX = 5;

/** Whether the pinned cache is here to bake Yama's arena from. */
export function yamaArenaAvailable(): boolean {
  return !skipWithoutRealCache('pinned');
}

let baked: Promise<ArenaConfig> | null = null;

/**
 * Yama's arena as the app bakes it (`useEncounterManager` -> `CacheManager.buildArenaConfig`) from the
 * pinned cache: real collision, walls and all. Install it with {@link installYamaArena} before building
 * an engine, inside a test whose `saveArena` restores the arena afterward.
 */
export function bakeYamaArena(): Promise<ArenaConfig> {
  baked ??= (async () => {
    const descriptor = ENCOUNTER_CORE_MODULES.find((module) => module.kind === 'yama_p3')!.descriptor;
    const { cache, info } = await openRealCache([CONFIG_INDEX, MAP_INDEX], 'pinned');
    const manager = new CacheManager(undefined, new OpenRS2Client());
    Reflect.set(manager, 'mapLoader', new MapLoader(cache.getIndex(MAP_INDEX)));
    Reflect.set(
      manager,
      'locTypeLoader',
      new ArchiveLocTypeLoader(info, cache.getIndex(CONFIG_INDEX).getArchive(LOC_ARCHIVE)),
    );
    const seed = descriptor.collision?.seed ?? descriptor.playerStart;
    const config = await manager.buildArenaConfig({
      mapX: descriptor.mapSquare.x,
      mapY: descriptor.mapSquare.y,
      seedX: seed[0],
      seedY: seed[1],
    });
    if (config.walkableTiles === null || config.collisionMap === null)
      throw new Error('The pinned cache baked no Yama arena');
    return config;
  })();
  return baked;
}

/** Installs the baked arena as the app does once the cache has loaded: every Yama engine built after takes it. */
export async function installYamaArena(): Promise<ArenaConfig> {
  const arena = await bakeYamaArena();
  setResolvedArenaConfig('yama_p3', arena);
  return arena;
}
