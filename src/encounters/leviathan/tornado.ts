import type { NpcActor } from '../../core/actors/NpcActor';
import { chebyshevDistance, coordToStr } from '../../core/coordinates';
import type { EncounterContext, EnvironmentalDamage, NpcMovementRequest } from '../../core/encounters/types';
import { mulberry32 } from '../../core/rng';
import { createLeviathanSceneryNpc, LEVIATHAN_MAX_HP } from '../../npcs/leviathan/leviathan';
import type { Coordinate } from '../../types/simulation';
import { directionTowards, isPoolOrRim, LEVIATHAN_CENTER, platformTiles } from './arena';

/**
 * The Awakened tornado: it spawns once at half HP, walks at the player a tile a tick and hits on contact.
 * See docs/encounters/leviathan-policy.md#tornado.
 */

/** NPC 12222 (RuneLite gameval `NpcID` LEVIATHAN_TORNADO): size 1, not interactable, in pinned cache 2772. */
export const TORNADO_NPC_ID = 12222;
export const TORNADO_ID = 'leviathan-tornado';
/** NPC 12222's stand and walk in pinned cache 2772 are both sequence 8100. */
export const TORNADO_SEQ = 8100;
/** At 50%, "a tornado will spawn in the arena and move towards the player" (Strategies, Awakened mode). */
export const TORNADO_SPAWN_HP = LEVIATHAN_MAX_HP / 2;
/**
 * Recorded (`LEVIATHAN_TORNADO_SPAWNS`): the eight spawn tiles seen, one a fight. R2's (34, 41) with the player at
 * (25, 40) (`LEVIATHAN_TORNADO`), R7's (42, 35) with the player at (42, 41) (2026-12-01, tick 389), the Awakened
 * packet log's (36, 42) with the player at (29, 41) (leviathan-awakened-packet-data-1.txt, tick 6897), and five in
 * third-party recordings: 2026-11-25 13:07 (28, 30), 15:21 (30, 44), 16:32 (36, 46), 2026-11-26 15:16 (25, 35) and
 * 15:46 (34, 44). No two match, and the player stood 2 to 9 tiles (Chebyshev) away the tick before.
 */
export const TORNADO_SPAWN_TILES: readonly Coordinate[] = [
  [34, 41],
  [42, 35],
  [36, 42],
  [28, 30],
  [30, 44],
  [36, 46],
  [25, 35],
  [34, 44],
];
const SPAWN_TILE_SALT = 0x544f_524e;

/** Policy (a guess, open question 12): one of the recorded spawn tiles, drawn evenly from the run's seed. */
export function tornadoSpawnTile(seed: number): Coordinate {
  return TORNADO_SPAWN_TILES[Math.floor(mulberry32(seed ^ SPAWN_TILE_SALT)() * TORNADO_SPAWN_TILES.length)];
}
/**
 * Where the tornado stands when a run starts at the enrage, or an "Enrage" pick mid-fight finds none up. Policy (open
 * question 12), from the recorded enrages: at the enrage roar it stood 3 to 7 tiles from the player in all seven
 * Awakened ones, and with the pathfinder spawning on the north-west corner, where an enraged start opens, it stood on
 * (29, 36) (leviathan-awakened-packet-data-1.txt tick 7133) and (29, 35)
 * (leviathan-awakened-packet-data-(incomplete-death)-2.txt tick 2856). On or beside the player's tile, it takes the
 * tile across the pool, (37, 36), instead.
 */
export const ENRAGE_TORNADO_TILE: Coordinate = [29, 36];

export function enrageTornadoTile(player: Coordinate): Coordinate {
  const [x, y] = ENRAGE_TORNADO_TILE;
  if (chebyshevDistance(player, ENRAGE_TORNADO_TILE) > 1) return [x, y];
  return [2 * LEVIATHAN_CENTER[0] - x, y];
}

/** Policy: S's "40+ damage" on contact, R2's one contact hit 44 (open question 12). */
export const TORNADO_CONTACT_DAMAGE: readonly [number, number] = [40, 50];
/** Recorded (`LEVIATHAN_TORNADO`): contact on 371, the hit on 372, on the same tile through 378. */
export const TORNADO_PAUSE_TICKS = 7;
export const TORNADO_DAMAGE_SOURCE = 'Tornado';

const PLATFORM: ReadonlySet<string> = platformTiles();
/** The platform, the pool and its rim: the tornado never leaves them for the lake. */
const inTornadoArea = (tile: Coordinate): boolean => PLATFORM.has(coordToStr(tile)) || isPoolOrRim(tile);

/**
 * One step from `from` towards `to` (`directionTowards`), ignoring every blocker (Recorded: it crossed the pool, its rim
 * and rubble), or none when that step would leave the platform and pool for the lake. Recorded: all 238 of its moves in
 * R2 (2026-11-30) and R7 (2026-12-01), all 263 in leviathan-awakened-packet-data-1.txt, all 114 in
 * leviathan-awakened-packet-data-(incomplete-death)-2.txt and all 1,498 in five Awakened recordings (2026-11-25 and
 * 2026-11-26), each towards the player's tile as the tick began (`LEVIATHAN_TORNADO`), and none onto the lake. The one
 * step the rule aimed at the lake, P1 tick 6967 from (23, 38) to (22, 37), it held instead (`LEVIATHAN_TORNADO_EDGE_HOLD`).
 * That only the step's own tile counts, not the two tiles beside a diagonal step (both off the platform at 6967), is
 * Policy (open question 12).
 */
export function tornadoStep(from: Coordinate, to: Coordinate): Coordinate {
  const [sx, sy] = directionTowards(from, to);
  const next: Coordinate = [from[0] + sx, from[1] + sy];
  return inTornadoArea(next) ? next : [from[0], from[1]];
}

function createTornado(spawnTick: number, tile: Coordinate): NpcActor {
  return createLeviathanSceneryNpc({
    id: TORNADO_ID,
    npcTypeId: TORNADO_NPC_ID,
    archetypeId: TORNADO_ID,
    tile,
    size: 1,
    spawnTick,
    idleSeqId: TORNADO_SEQ,
  });
}

type SpawnContext = Pick<EncounterContext, 'tick' | 'spawnNpc'>;
type DespawnContext = Pick<EncounterContext, 'world' | 'despawnNpc'>;

/** The tornado's run state: whether it has spawned, when it next moves, and its pending contact hit. */
export class LeviathanTornado {
  private spawned = false;
  /** It does not move on or before this tick: its spawn tick, then the pause after a contact. */
  private stillUntilTick = Number.NEGATIVE_INFINITY;
  private hitTick = Number.NEGATIVE_INFINITY;
  /** The last tick it took a turn (stepped or held its tile unpaused), when a contact can happen. */
  private activeTick = Number.NEGATIVE_INFINITY;

  /** A new run or phase: none is up, and the next one may spawn. The caller removes any actor first. */
  clear(): void {
    this.spawned = false;
    this.stillUntilTick = Number.NEGATIVE_INFINITY;
    this.hitTick = Number.NEGATIVE_INFINITY;
    this.activeTick = Number.NEGATIVE_INFINITY;
  }

  /** Spawns it on `tile`, once per run, the first time the boss's HP is at or below `TORNADO_SPAWN_HP`. */
  spawnIfDue(hp: number, ctx: SpawnContext, tile: Coordinate): void {
    if (this.spawned || hp > TORNADO_SPAWN_HP) return;
    this.spawned = true;
    // Spawned during the boss's turn, it first moves on the next tick, but its spawn tick counts as a turn: a player who
    // ends that tick on its tile is caught. Recorded (`LEVIATHAN_TORNADO_SPAWN_CONTACT`): 2026-11-25 16:32, spawned on
    // (36, 46) on 390 with the player ending the tick there, hit for 47 on 391 with graphic 2507, still through 397.
    this.stillUntilTick = ctx.tick;
    this.activeTick = ctx.tick;
    ctx.spawnNpc(createTornado(ctx.tick, tile));
  }

  /** Removes it, dropping its pending hit. It does not spawn again this run unless `clear` runs. */
  despawn(ctx: DespawnContext): void {
    this.hitTick = Number.NEGATIVE_INFINITY;
    if (this.spawned && ctx.world.getNpc(TORNADO_ID)) ctx.despawnNpc(TORNADO_ID);
  }

  /**
   * Its step this tick towards the player's tile as the tick begins, before the player moves (Recorded,
   * `LEVIATHAN_TORNADO`: it walks onto the tile the player stood on).
   */
  move(actor: NpcActor, ctx: Pick<EncounterContext, 'tick' | 'playerPos'>): NpcMovementRequest[] {
    if (ctx.tick <= this.stillUntilTick) return [];
    // Out of its pause it shows again, chasing from the tile where it caught the player.
    actor.hidden = false;
    this.activeTick = ctx.tick;
    const next = tornadoStep(actor.position, ctx.playerPos);
    const moved = next[0] !== actor.position[0] || next[1] !== actor.position[1];
    return moved ? [{ npcId: actor.id, path: [next] }] : [];
  }

  /**
   * Contact, once the player has moved this tick: it took its turn and the player ends the tick on its tile. The hit
   * lands next tick and it stands still for `TORNADO_PAUSE_TICKS`. Recorded (R2, `LEVIATHAN_TORNADO`): it came within
   * a tile of a player who kept moving six times without a hit, stepping onto the tile they had just left, and hit
   * only when it stepped onto a player standing still; so a player who keeps moving is never caught.
   */
  checkContact(actor: NpcActor | null | undefined, ctx: Pick<EncounterContext, 'tick' | 'playerPos'>): void {
    if (!actor || this.activeTick !== ctx.tick) return;
    if (actor.position[0] !== ctx.playerPos[0] || actor.position[1] !== ctx.playerPos[1]) return;
    this.hitTick = ctx.tick + 1;
    this.stillUntilTick = ctx.tick + TORNADO_PAUSE_TICKS;
  }

  /**
   * Its contact hit, if it lands on `tick`: typeless, so no prayer blocks it (Policy, open question 12). It vanishes
   * with the hit until its pause ends, its model riding on the player as graphic 2507 (model 35398, its own animation
   * 8100, 210 cycles: the pause). Recorded: 2507 on the player from the hit through the pause's last tick in R2 and R7,
   * and the player saw the tornado gone meanwhile, back where it caught them once it moved on.
   */
  resolveHit(tick: number, actor?: NpcActor | null): EnvironmentalDamage[] {
    if (tick !== this.hitTick) return [];
    if (actor) actor.hidden = true;
    return [{ source: TORNADO_DAMAGE_SOURCE, attackType: 'typeless', baseDamage: [...TORNADO_CONTACT_DAMAGE] }];
  }
}
