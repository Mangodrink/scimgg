import type { NpcActor } from '../../core/actors/NpcActor';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot } from '../../core/encounters/snapshot';
import type { Encounter, EncounterContext, EnvironmentalDamage } from '../../core/encounters/types';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import { createCollisionMap, findContiguousRegion, getBoundsFromRegion } from '../../rs/collision/WalkabilityAnalyzer';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { LOBBY_BOSS_NPCS, LOBBY_CENTER, LOBBY_FLOOR_RADIUS, LOBBY_STATUE_SIZE } from './metadata';

/** Where the player arrives, and so where the walkable floor is measured from. */
const LOBBY_ARRIVAL_TILE: Readonly<Coordinate> = [31, 25];

export class LobbyEncounter implements Encounter {
  public readonly kind = 'lobby';

  getDefaultPlayerStart(): Coordinate {
    return [LOBBY_ARRIVAL_TILE[0], LOBBY_ARRIVAL_TILE[1]];
  }

  getIntroConfig(): { facingAngle: number; animationSeqId: number } | null {
    return { facingAngle: 1024, animationSeqId: 12152 };
  }

  createNpcs(_playerStart: Coordinate): NpcActor[] {
    return [];
  }

  reset(_seeds?: Record<string, unknown>): void {}

  getSeeds(): Record<string, unknown> {
    return {};
  }

  resolveHazards(_ctx: EncounterContext, _mechanicsEnabled: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    return [];
  }

  processPostTick(_ctx: EncounterContext, _mechanicsEnabled: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    return [];
  }

  /**
   * A fresh object per call. The lobby has no fight state, but callers may hold the payload
   * across ticks, so handing out one shared instance would let a mutation leak between them.
   * Pinned by `LobbyEncounter.test.ts`.
   */
  getSnapshot(): EncounterSnapshot {
    return { kind: 'lobby', state: {}, visuals: {} };
  }

  getOutcome(): EncounterOutcome {
    return ACTIVE_ENCOUNTER_OUTCOME;
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return { infiniteHealth: false };
  }

  getNpcDamageSourceLabel(): string {
    return 'NpcAttack';
  }

  getArenaConfig(): ArenaConfig {
    return buildLobbyArenaConfig();
  }
}

const ARENA_CENTER_X = LOBBY_CENTER.x;
const ARENA_CENTER_Y = LOBBY_CENTER.y;
const LOBBY_GRID_SIZE = 64;

/** Cached lobby config — computed once since it never changes. */
let _cachedLobbyArenaConfig: ArenaConfig | null = null;

function buildLobbyArenaConfig(): ArenaConfig {
  _cachedLobbyArenaConfig ??= createLobbyArenaConfig(LOBBY_BOSS_NPCS);
  return _cachedLobbyArenaConfig;
}

/**
 * The lobby floor with `statues` standing on it. The lobby itself uses `LOBBY_BOSS_NPCS`; layout tests pass
 * rosters it does not have yet. Only floor the arrival tile reaches past the statues is walkable: pockets the
 * statues wall off would otherwise be advertised to click targeting and pathing as reachable.
 */
export function createLobbyArenaConfig(statues: ReadonlyArray<{ position: readonly [number, number] }>): ArenaConfig {
  const floorTiles = new Set<string>();
  const collisionMap = createCollisionMap(LOBBY_GRID_SIZE, LOBBY_GRID_SIZE);

  for (let x = 0; x < LOBBY_GRID_SIZE; x++) {
    for (let y = 0; y < LOBBY_GRID_SIZE; y++) {
      const dx = x + 0.5 - ARENA_CENTER_X;
      const dy = y + 0.5 - ARENA_CENTER_Y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= LOBBY_FLOOR_RADIUS) {
        floorTiles.add(`${x},${y}`);
      }
    }
  }

  const blockCircle = (cx: number, cy: number, radius: number) => {
    const minX = Math.floor(cx - radius);
    const maxX = Math.floor(cx + radius);
    const minY = Math.floor(cy - radius);
    const maxY = Math.floor(cy + radius);
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const ddx = x + 0.5 - cx;
        const ddy = y + 0.5 - cy;
        if (ddx * ddx + ddy * ddy <= radius * radius) {
          collisionMap.flag(x, y, CollisionFlag.OBJECT);
          floorTiles.delete(`${x},${y}`);
        }
      }
    }
  };

  // The statues are the lobby's only obstacles: each blocks a circle around its footprint.
  for (const statue of statues) {
    const cx = statue.position[0] + LOBBY_STATUE_SIZE / 2;
    const cy = statue.position[1] + LOBBY_STATUE_SIZE / 2;
    blockCircle(cx, cy, 2.3);
  }

  const walkableTiles = findContiguousRegion(floorTiles, LOBBY_ARRIVAL_TILE[0], LOBBY_ARRIVAL_TILE[1], collisionMap);

  return {
    bounds: getBoundsFromRegion(walkableTiles),
    walkableTiles,
    collisionMap,
  };
}
