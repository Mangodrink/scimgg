import { beforeAll, describe, expect, it } from 'vitest';
import {
  BANDOS_SPOTANIMS,
  GRAARDOR_NPC_ID,
  GRAARDOR_SEQS,
  GRAARDOR_SIZE,
  SERGEANT_NPC_IDS,
  SERGEANT_SEQS,
} from '../../../npcs/bandos/constants';
import { CollisionFlag } from '../../../rs/collision/CollisionFlag';
import { analyzeWalkability, type CollisionMap, findContiguousRegion } from '../../../rs/collision/WalkabilityAnalyzer';
import type { LocType } from '../../../rs/config/loctype/LocType';
import { ArchiveLocTypeLoader } from '../../../rs/config/loctype/LocTypeLoader';
import type { NpcType } from '../../../rs/config/npctype/NpcType';
import { ArchiveNpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { ArchiveSpotAnimTypeLoader } from '../../../rs/config/spotanimtype/SpotAnimTypeLoader';
import { MapLoader, type MapSquareData, type MapSquareLocations } from '../../../rs/map/MapLoader';
import { IndexModelLoader } from '../../../rs/model/ModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { bandosPlaceholderArena } from '../arena';
import {
  BANDOS_COLLISION_SEED,
  BANDOS_LOC_INTERACTIONS,
  BANDOS_MAP_LEVEL,
  BANDOS_MAP_SQUARE,
  BANDOS_MIDDLE_ROW,
  BANDOS_ROOM,
  GRAARDOR_SPAWN,
  SERGEANT_SPAWNS,
} from '../constants';
import { BANDOS_RENDER_CONFIG } from '../renderConfig';
import { ROOM, SLAM_SPOT_MODEL } from './fixtures/bandosReference';

const CONFIG_INDEX = 2;
const MAP_INDEX = 5;
const LOC_ARCHIVE = 6;
const NPC_ARCHIVE = 9;
const SPOTANIM_ARCHIVE = 13;
const MODEL_INDEX = 7;

/**
 * The room facts the encounter is built on, read from the pinned cache (`npm run setup`). Skipped
 * without it, so the cache-free suites rest on the placeholder arena this file checks.
 */
describe.skipIf(skipWithoutRealCache('pinned'))("General Graardor's room on the pinned cache", () => {
  let placed: MapSquareLocations;
  let terrain: MapSquareData;
  let locType: (id: number) => LocType;
  let npcType: (id: number) => NpcType;
  let slamSpotDepth: { modelId: number; nearestZ: number; farthestZ: number };
  let collisionMap: CollisionMap;
  let floor: Set<string>;
  let walkableByLevel: number[];

  beforeAll(async () => {
    const { cache, info } = await openRealCache([CONFIG_INDEX, MAP_INDEX, MODEL_INDEX], 'pinned');
    const maps = new MapLoader(cache.getIndex(MAP_INDEX));
    const mapData = await maps.loadMapSquare(BANDOS_MAP_SQUARE.x, BANDOS_MAP_SQUARE.y);
    const locs = await maps.loadLocations(BANDOS_MAP_SQUARE.x, BANDOS_MAP_SQUARE.y);
    if (!mapData || !locs) throw new Error("No map data for General Graardor's map square");
    placed = locs;
    terrain = mapData;
    const config = cache.getIndex(CONFIG_INDEX);
    const locTypes = new ArchiveLocTypeLoader(info, config.getArchive(LOC_ARCHIVE));
    locType = (id) => locTypes.load(id);
    const npcTypes = new ArchiveNpcTypeLoader(info, config.getArchive(NPC_ARCHIVE));
    npcType = (id) => npcTypes.load(id);
    const slamSpot = new ArchiveSpotAnimTypeLoader(info, config.getArchive(SPOTANIM_ARCHIVE)).load(
      BANDOS_SPOTANIMS.slamSpot,
    );
    const slamSpotModel = new IndexModelLoader(cache.getIndex(MODEL_INDEX)).getModel(slamSpot.modelId);
    if (!slamSpotModel) throw new Error("No model for the slam's graphic");
    const depths = Array.from(slamSpotModel.verticesZ);
    slamSpotDepth = { modelId: slamSpot.modelId, nearestZ: Math.max(...depths), farthestZ: Math.min(...depths) };
    const collisionInfo = (id: number) => {
      const type = locTypes.load(id);
      return { clipType: type.clipType, sizeX: type.sizeX, sizeY: type.sizeY, blocksProjectile: type.blocksProjectile };
    };
    // The production bake's inputs: this square, this level, flooded from the collision seed.
    const baked = analyzeWalkability(mapData, locs, collisionInfo, BANDOS_MAP_LEVEL);
    collisionMap = baked.collisionMap;
    floor = findContiguousRegion(baked.walkableTiles, BANDOS_COLLISION_SEED[0], BANDOS_COLLISION_SEED[1], collisionMap);
    walkableByLevel = [0, 1, 2, 3].map(
      (level) =>
        findContiguousRegion(
          analyzeWalkability(mapData, locs, collisionInfo, level).walkableTiles,
          BANDOS_COLLISION_SEED[0],
          BANDOS_COLLISION_SEED[1],
        ).size,
    );
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  it('has its floor two storeys above level 0, with no bridge column to shift it', () => {
    // Why the renderer needs the level: an effect drawn against level 0 would sit 480 units
    // (3.75 tiles) under this floor. A bridge column would also move the surface a level up.
    for (let x = BANDOS_ROOM.minX; x <= BANDOS_ROOM.maxX; x++) {
      for (let y = BANDOS_ROOM.minY; y <= BANDOS_ROOM.maxY; y++) {
        expect(terrain.tileHeights[0][x][y] - terrain.tileHeights[BANDOS_MAP_LEVEL][x][y], `${x},${y}`).toBe(480);
        expect(terrain.tileRenderFlags[1][x][y] & 2, `${x},${y}`).toBe(0);
      }
    }
  });

  it('is on plane 2 only, in region 11347', () => {
    expect((BANDOS_MAP_SQUARE.x << 8) | BANDOS_MAP_SQUARE.y).toBe(ROOM.regionId);
    expect(BANDOS_MAP_LEVEL).toBe(ROOM.plane);
    expect(walkableByLevel).toEqual([0, 0, ROOM.walkableTiles, 0]);
  });

  it('bakes to exactly the placeholder floor, with no collision inside it', () => {
    const placeholder = bandosPlaceholderArena();
    expect([...floor].sort()).toEqual([...(placeholder.walkableTiles ?? [])].sort());
    expect(floor.size).toBe(ROOM.walkableTiles);
    expect(BANDOS_ROOM).toEqual(ROOM.floor);
    // No object or floor block on any room tile, and no wall flag away from the boundary.
    for (let x = BANDOS_ROOM.minX + 1; x < BANDOS_ROOM.maxX; x++) {
      for (let y = BANDOS_ROOM.minY + 1; y < BANDOS_ROOM.maxY; y++) {
        expect(collisionMap.getFlag(x, y), `${x},${y}`).toBe(0);
      }
    }
    // Every marker, spawn and approach tile is on the floor.
    const tiles = [
      ...BANDOS_MIDDLE_ROW.map((marker) => marker.tile),
      ...Object.values(SERGEANT_SPAWNS),
      ...BANDOS_LOC_INTERACTIONS.flatMap((target) => target.approachTiles),
    ];
    for (const [x, y] of tiles) expect(floor.has(`${x},${y}`), `${x},${y}`).toBe(true);
    for (let dx = 0; dx < GRAARDOR_SIZE; dx++) {
      for (let dy = 0; dy < GRAARDOR_SIZE; dy++) {
        expect(floor.has(`${GRAARDOR_SPAWN[0] + dx},${GRAARDOR_SPAWN[1] + dy}`)).toBe(true);
      }
    }
  });

  it('places the altar north of the row and opens it to the three tiles south of it', () => {
    const [altar] = BANDOS_LOC_INTERACTIONS;
    const loc = placed.locations.find((entry) => entry.level === BANDOS_MAP_LEVEL && entry.id === altar.locId);
    expect(loc).toMatchObject({ localX: altar.position[0], localY: altar.position[1], type: 10, rotation: 0 });
    const type = locType(altar.locId);
    expect(type.name).toBe(altar.name);
    expect(type.actions[0]).toBe(altar.option);
    expect([type.sizeX, type.sizeY]).toEqual([altar.sizeX, altar.sizeY]);
    // The approach tiles are the floor tiles directly south of its three columns: no wall between,
    // and the tile north of each is the altar's own blocked tile.
    expect(altar.approachTiles).toEqual([0, 1, 2].map((dx) => [altar.position[0] + dx, altar.position[1] - 1]));
    for (const [x, y] of altar.approachTiles) {
      expect(collisionMap.hasFlag(x, y, CollisionFlag.WALL_NORTH), `${x},${y}`).toBe(false);
      expect(collisionMap.hasFlag(x, y + 1, CollisionFlag.OBJECT), `${x},${y + 1}`).toBe(true);
    }
    // The alcove's mouth is five tiles wide (x 52 to 56); the rest of the north row is walled.
    const open: number[] = [];
    for (let x = BANDOS_ROOM.minX; x <= BANDOS_ROOM.maxX; x++) {
      if (!collisionMap.hasFlag(x, BANDOS_ROOM.maxY, CollisionFlag.WALL_NORTH)) open.push(x);
    }
    expect(open).toEqual([52, 53, 54, 55, 56]);
  });

  it('places the door in the west wall as a multiloc whose first child opens, beside one floor tile', () => {
    const [, door] = BANDOS_LOC_INTERACTIONS;
    const loc = placed.locations.find((entry) => entry.level === BANDOS_MAP_LEVEL && entry.id === door.locId);
    expect(loc).toMatchObject({ localX: door.position[0], localY: door.position[1], type: 10, rotation: 0 });
    const base = locType(door.locId);
    expect([base.sizeX, base.sizeY]).toEqual([door.sizeX, door.sizeY]);
    expect(base.transforms?.[0]).toBe(ROOM.door.childLocId);
    const child = locType(ROOM.door.childLocId);
    expect(child.name).toBe(door.name);
    expect(child.actions[0]).toBe(door.option);
    // The render config draws that child where the map places the multiloc.
    expect(BANDOS_RENDER_CONFIG.locRender?.replacements).toEqual([
      {
        localX: door.position[0],
        localY: door.position[1],
        sourceLocId: door.locId,
        targetLocId: child.id,
        targetRotation: 0,
      },
    ]);
    // Column 48: only the tile beside the door has no wall to the west.
    const open: number[] = [];
    for (let y = BANDOS_ROOM.minY; y <= BANDOS_ROOM.maxY; y++) {
      if (!collisionMap.hasFlag(BANDOS_ROOM.minX, y, CollisionFlag.WALL_WEST)) open.push(y);
    }
    expect(open.map((y) => [BANDOS_ROOM.minX, y])).toEqual(door.approachTiles);
  });

  it('has the four NPC types with their sizes, Attack option and base sequences', () => {
    const graardor = npcType(GRAARDOR_NPC_ID);
    expect(graardor).toMatchObject({
      name: 'General Graardor',
      size: GRAARDOR_SIZE,
      idleSeqId: GRAARDOR_SEQS.idle,
      walkSeqId: GRAARDOR_SEQS.walk,
    });
    expect(graardor.actions).toContain('Attack');
    const names = {
      strongstack: 'Sergeant Strongstack',
      steelwill: 'Sergeant Steelwill',
      grimspike: 'Sergeant Grimspike',
    };
    for (const [sergeant, id] of Object.entries(SERGEANT_NPC_IDS)) {
      const type = npcType(id);
      expect(type).toMatchObject({
        name: names[sergeant as keyof typeof names],
        size: 1,
        idleSeqId: SERGEANT_SEQS.idle,
        walkSeqId: SERGEANT_SEQS.walk,
      });
      expect(type.actions).toContain('Attack');
    }
  });

  it("draws the slam's graphic at the front edge of a size-4 NPC, not on its anchor", () => {
    expect({ spotAnimId: BANDOS_SPOTANIMS.slamSpot, ...slamSpotDepth }).toEqual(SLAM_SPOT_MODEL);
    // Models face -z. The whole graphic is clear of a size-1 actor's own tile (64 units) and
    // straddles the front edge of Graardor's four tiles, which is why it is attached to him.
    const frontEdge = (GRAARDOR_SIZE * 128) / 2;
    expect(-slamSpotDepth.nearestZ).toBeGreaterThan(64);
    expect(-slamSpotDepth.nearestZ).toBeLessThan(frontEdge);
    expect(-slamSpotDepth.farthestZ).toBeGreaterThan(frontEdge);
  });
});
