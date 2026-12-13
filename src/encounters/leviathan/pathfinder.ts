import type { NpcActor } from '../../core/actors/NpcActor';
import { chebyshevDistance } from '../../core/coordinates';
import type { EncounterContext, EncounterEngineContext, NpcMovementRequest } from '../../core/encounters/types';
import type { WorldState } from '../../core/WorldState';
import { createLeviathanSceneryNpc } from '../../npcs/leviathan/leviathan';
import type { Coordinate } from '../../types/simulation';

/**
 * The enrage's abyssal pathfinder: it spawns with the enrage roar, walks a ring around the pool a tile a tick,
 * and outside its area the enraged orbs pierce protection prayers (`orbPiercesPrayer`). See
 * docs/encounters/leviathan-policy.md#enrage-and-pathfinder.
 */

/** NPC 12220 (RuneLite gameval `NpcID` LEVIATHAN_BUFF_NPC): size 3, no options, in pinned cache 2772. */
export const PATHFINDER_NPC_ID = 12220;
export const PATHFINDER_ID = 'leviathan-pathfinder';
export const PATHFINDER_SIZE = 3;
/** NPC 12220's stand and walk in pinned cache 2772 are both sequence 10295. */
export const PATHFINDER_SEQ = 10295;
/** Its spawn clip (RuneLite gameval; R1 relative tick 136). */
export const PATHFINDER_SPAWN_SEQ = 10296;
/** "Ranged attack range of 2 for Awakened" around the 3×3: a 7×7 area, Chebyshev 3 from its centre (S). */
export const PATHFINDER_RADIUS = 3;
/**
 * Ticks from the enrage roar's debris to the pathfinder's spawn with "The Leviathan focuses on you intensely...".
 * Recorded (`LEVIATHAN_PATHFINDER_SPAWNS`): 3 in all 77 recorded enrages, the 70 roars of normal-mode recordings
 * (2026-11-26 to 2026-12-01) and the 7 Awakened enrages brought by a wound, whose debris comes a tick after the wound
 * (P1 7130 → 7133, P2 2853 → 2856; R1's wound on relative 132, debris 133, spawn 136).
 */
export const PATHFINDER_SPAWN_DELAY_TICKS = 3;
/**
 * Recorded (`LEVIATHAN_PATHFINDER`): its server tile stood on R1 relative ticks 136–138 and moved from 139, so it
 * stands for 3 ticks counting its spawn tick and first moves 3 ticks after it.
 */
const PATHFINDER_STILL_TICKS = 3;
/**
 * The enrage's continual debris: the set after the enrage roar's comes `PATHFINDER_FIRST_DEBRIS_GAP_TICKS` later, then
 * one every `PATHFINDER_DEBRIS_INTERVAL_TICKS`. Recorded: the enrage sets on ticks 268, 276, then every 10 to 386
 * (normal mode, 2026-12-02); 270, 278, 288 (2026-12-01, 20261201-150346); R1's 490 and 498.
 */
export const PATHFINDER_FIRST_DEBRIS_GAP_TICKS = 8;
const PATHFINDER_DEBRIS_INTERVAL_TICKS = 10;

/** Whether the enrage drops a set of debris `ticksSinceEnrage` after its roar (the roar's own set excluded). */
export function isEnrageDebrisTick(ticksSinceEnrage: number): boolean {
  const sinceFirst = ticksSinceEnrage - PATHFINDER_FIRST_DEBRIS_GAP_TICKS;
  return sinceFirst >= 0 && sinceFirst % PATHFINDER_DEBRIS_INTERVAL_TICKS === 0;
}

/** The ring its centre walks, clockwise, a tile a tick without waiting at corners. Recorded (2026-12-02): 2.5 laps. */
const RING = { minX: 27, maxX: 39, minY: 30, maxY: 42 } as const;
/** The ring's corners clockwise from the north-west, where it spawns (S: "the next corner clockwise"). */
export const PATHFINDER_CORNERS: readonly Coordinate[] = [
  [RING.minX, RING.maxY],
  [RING.maxX, RING.maxY],
  [RING.maxX, RING.minY],
  [RING.minX, RING.minY],
];

/** The next tile clockwise on the ring: east along its north side, south along its east, and so on. */
export function pathfinderStep([x, y]: Coordinate): Coordinate {
  if (y === RING.maxY && x < RING.maxX) return [x + 1, y];
  if (x === RING.maxX && y > RING.minY) return [x, y - 1];
  if (y === RING.minY && x > RING.minX) return [x - 1, y];
  return [x, y + 1];
}

/**
 * How far (Chebyshev) from a corner's centre a blocker makes the corner blocked: the 5×5 around it. Recorded
 * (`LEVIATHAN_PATHFINDER_SPAWNS`): this picks the spawn corner in all 77 recorded enrages, five of the seven Awakened
 * ones on the north-east (39, 42) with rubble on (25, 40)–(25, 43), two tiles west of the north-west centre and
 * nothing nearer; a blocker on the centre tile alone picks 72, the 3×3 72 and the 7×7 37. S agrees: boulders north or
 * south "in the centre" make it spawn north-east.
 */
const PATHFINDER_SPAWN_CLEARANCE = 2;

/**
 * Its spawn centre: the first corner clockwise from the north-west with no blocker within
 * `PATHFINDER_SPAWN_CLEARANCE` of it, or the north-west if all four are blocked (Policy: no recording has all four
 * blocked; open question 11).
 */
export function pathfinderSpawnCentre(blockers: ReadonlySet<string>): Coordinate {
  const clear = ([cx, cy]: Coordinate) => {
    for (let dx = -PATHFINDER_SPAWN_CLEARANCE; dx <= PATHFINDER_SPAWN_CLEARANCE; dx++)
      for (let dy = -PATHFINDER_SPAWN_CLEARANCE; dy <= PATHFINDER_SPAWN_CLEARANCE; dy++)
        if (blockers.has(`${cx + dx},${cy + dy}`)) return false;
    return true;
  };
  return [...(PATHFINDER_CORNERS.find(clear) ?? PATHFINDER_CORNERS[0])];
}

/**
 * Its arrival before it spawns: graphic `LEVIATHAN_SPOTANIMS.pathfinderArrival` on its spawn centre and the four tiles
 * beside it, each in four waves 30 cycles apart from the enrage roar. Recorded in three enrages (2026-11-30 R1,
 * 2026-12-01, 2026-12-02): 20 of graphic 2298 on (27, 42) and its neighbours at 0, 30, 60 and 90 cycles, on the enrage
 * roar's debris set and no other; the pathfinder spawned on (27, 42) each time. Its centre is the spawn corner:
 * Recorded in all 77 recorded enrages (`LEVIATHAN_PATHFINDER_SPAWNS`), the five on (39, 42) included.
 */
export const PATHFINDER_ARRIVAL_DELAYS_CYCLES = [0, 30, 60, 90] as const;

export function pathfinderArrivalTiles([x, y]: Coordinate): Coordinate[] {
  return [
    [x, y],
    [x, y + 1],
    [x, y - 1],
    [x + 1, y],
    [x - 1, y],
  ];
}

/**
 * Inside its area, ranged has "perfect accuracy and an increased minimum hit" (S), 20% of the max hit (W, from Mod
 * Ash), and magic "doubled damage instead of perfect accuracy" (S). Judged at launch: Policy (open question 11). The
 * damage rolls twice from the minimum to the max hit, keeping the higher, as at the wound (`LEVIATHAN_RANGED_DAMAGE_ROLLS`,
 * Fitted, open question 14), never lifted to it: none of the recorded hits started inside the area sat on the minimum,
 * where lifting a 0-to-max roll to it would put about a fifth of them there.
 */
export const PATHFINDER_RANGED_MINIMUM_PERCENT = 20;

export function isInsidePathfinderArea(centre: Coordinate, tile: Coordinate): boolean {
  return chebyshevDistance(centre, tile) <= PATHFINDER_RADIUS;
}

/** The centre of the pathfinder whose south-west tile is `southWestTile`. */
export function pathfinderCentre(southWestTile: Coordinate): Coordinate {
  const offset = (PATHFINDER_SIZE - 1) / 2;
  return [southWestTile[0] + offset, southWestTile[1] + offset];
}

/** Whether `position` is inside the area of the pathfinder now up; false when none is. */
export function isInLivePathfinderArea(world: Pick<WorldState, 'getNpc'>, position: Coordinate): boolean {
  const actor = world.getNpc(PATHFINDER_ID);
  return actor?.alive === true && isInsidePathfinderArea(pathfinderCentre(actor.position), position);
}

/**
 * The share of a pierced orb that gets through the correct protection prayer: half its roll, floored. Fitted to P2
 * (Awakened): prayed orbs outside the area dealt magic 17, 15, 27, 24 and 16 of a 55 max and ranged 10 of 41 (its ranged
 * 0 on 2868 was inside the area, below), and testing in game put it at about 50% (Crecket, 2026-12-02). One normal-mode
 * enrage fits nearer a quarter (13 hits of 1–7, of 24 ranged and 32 magic); the Wiki gives no amount (open question 11).
 */
export const PATHFINDER_OUTSIDE_PRAYER_SHARE = 0.5;

/**
 * Whether an orb launched on `launchTick` pierces the protection prayer at its prayer check: the pathfinder was up
 * by the launch (W Changes, 16 August 2023: not between the enrage and its spawn) and the player stood outside its
 * area as the tick began (S, Enrage phase). The check runs after the pathfinder's step and before the player's, so
 * its tile then is `previousPosition`. Recorded (P2 2868): a ranged orb on Protect from Missiles dealt 0 with the player
 * 3 tiles from its centre as the tick began and 4 after its step; P2 2867, 4 tiles out as the tick began, pierced.
 */
export function orbPiercesPrayer(launchTick: number, ctx: Pick<EncounterEngineContext, 'world' | 'player'>): boolean {
  const actor = ctx.world.getNpc(PATHFINDER_ID);
  if (!actor?.alive || actor.spawnTick === undefined || actor.spawnTick > launchTick) return false;
  return !isInsidePathfinderArea(pathfinderCentre(actor.previousPosition), ctx.player.position);
}

const southWest = ([x, y]: Coordinate): Coordinate => [x - 1, y - 1];

function createPathfinder(centre: Coordinate, spawnTick: number): NpcActor {
  return createLeviathanSceneryNpc({
    id: PATHFINDER_ID,
    npcTypeId: PATHFINDER_NPC_ID,
    archetypeId: PATHFINDER_ID,
    tile: southWest(centre),
    size: PATHFINDER_SIZE,
    spawnTick,
    idleSeqId: PATHFINDER_SEQ,
  });
}

type SpawnContext = Pick<EncounterContext, 'tick' | 'spawnNpc'>;
type WorldContext = Pick<EncounterContext, 'world'>;

/** The pathfinder's run state: whether it is up, when it first moves, and whether its spawn's chat is still due. */
export class LeviathanPathfinder {
  private spawned = false;
  private stillUntilTick = Number.NEGATIVE_INFINITY;
  private announcementDue = false;

  /** The tick it spawns on, once the enrage has begun. */
  private spawnTick: number | null = null;
  /** The corner it spawns on, chosen as the enrage begins. */
  private centre: Coordinate | null = null;

  /** A new run or phase: none is up or due. The caller removes any actor first. */
  clear(): void {
    this.spawned = false;
    this.spawnTick = null;
    this.centre = null;
    this.stillUntilTick = Number.NEGATIVE_INFINITY;
    this.announcementDue = false;
  }

  /**
   * Sets the tick it spawns on and its corner, the one clear of `blockers` as the enrage begins; `spawnIfDue` spawns
   * it then. Recorded: the arrival graphics on the enrage roar's tick fell on the corner it spawned on in all 77
   * recorded enrages, so the corner is settled by then.
   */
  schedule(spawnTick: number, blockers: ReadonlySet<string>): void {
    if (this.spawnTick !== null) return;
    this.spawnTick = spawnTick;
    this.centre = pathfinderSpawnCentre(blockers);
  }

  /** The corner it is due on, once scheduled. */
  dueCentre(): Coordinate | null {
    return this.centre && [...this.centre];
  }

  /** Spawns it once its tick has come, on its scheduled corner; its chat is then due (`takeAnnouncement`). */
  spawnIfDue(ctx: SpawnContext): void {
    if (this.spawned || this.spawnTick === null || this.centre === null || ctx.tick < this.spawnTick) return;
    this.spawned = true;
    this.announcementDue = true;
    this.stillUntilTick = ctx.tick + PATHFINDER_STILL_TICKS - 1;
    ctx.spawnNpc(createPathfinder(this.centre, ctx.tick));
  }

  /**
   * Whether its spawn's chat is due, which it then is no longer: on the turn it spawned, or on the boss's next turn
   * when an Enrage pick spawned it between ticks.
   */
  takeAnnouncement(): boolean {
    const due = this.announcementDue;
    this.announcementDue = false;
    return due;
  }

  despawn(ctx: WorldContext & Pick<EncounterContext, 'despawnNpc'>): void {
    if (this.spawned && ctx.world.getNpc(PATHFINDER_ID)) ctx.despawnNpc(PATHFINDER_ID);
  }

  /** Its step this tick, one tile clockwise on the ring once its still ticks are over. */
  move(actor: NpcActor, ctx: Pick<EncounterContext, 'tick'>): NpcMovementRequest[] {
    if (ctx.tick <= this.stillUntilTick) return [];
    const next = pathfinderStep(pathfinderCentre(actor.position));
    return [{ npcId: actor.id, path: [southWest(next)] }];
  }
}
