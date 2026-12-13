import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NpcActor } from '../../../core/actors/NpcActor';
import type { PlayerActor } from '../../../core/actors/PlayerActor';
import { hasLineOfSightToNpc } from '../../../core/combat/distance';
import { ELYSIAN_SPIRIT_SHIELD_ID } from '../../../core/combat/elysian';
import { projectFirstPartyPlayerAttack } from '../../../core/combat/player/firstPartyPlayerAttack';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import type { EncounterEngineContext, EncounterPlayerAttackContext } from '../../../core/encounters/types';
import { ENCOUNTER_VISUAL_EVENT, type EncounterVisualEvent } from '../../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../../core/events/gameMessages';
import type { CoreGameEvent } from '../../../core/events/types';
import { canMoveInDirection } from '../../../core/pathfinder';
import { mulberry32 } from '../../../core/rng';
import { SimulationEngine, type SimulationEngineOptions } from '../../../core/SimulationEngine';
import type { ThrallSystem } from '../../../core/thralls/ThrallSystem';
import { createThrallActor } from '../../../core/thralls/thrall';
import { THRALL_VARIANTS } from '../../../core/thralls/thrallData';
import { LEVIATHAN_ID, LEVIATHAN_MAX_HP, LEVIATHAN_NPC_ID, LEVIATHAN_SIZE } from '../../../npcs/leviathan/leviathan';
import type { CacheInfo } from '../../../rs/cache/CacheInfo';
import { ObjType } from '../../../rs/config/objtype/ObjType';
import { DummyTypeLoader } from '../../../rs/config/TypeLoader';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyStats } from '../../../types/equipmentStats';
import { LEVIATHAN_AUDIO_EVENT } from '../../../types/leviathan';
import { createDefaultTimers } from '../../../types/playerState';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { LEVIATHAN_KIND } from '../../catalog';
import {
  buildArena,
  START_TILE as ENTRANCE_TILE,
  isBehind,
  isBiteTile,
  LEVIATHAN_CENTER,
  LEVIATHAN_TILE,
  platformTiles,
  woundSection,
} from '../arena';
import type { LeviathanAudioCue } from '../audioCues';
import {
  LEVIATHAN_AWAKENED_OPENING_STEP,
  LEVIATHAN_BITE_HIT_DELAY_TICKS,
  LEVIATHAN_BITE_RECOVERY_TICKS,
  LEVIATHAN_DEBRIS_FALL_TICKS,
  LEVIATHAN_FIRST_VOLLEY_DELAY_TICKS,
  LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS,
  LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES,
  LEVIATHAN_PLAYER_PUSH_SEQ,
  LEVIATHAN_RANGED_DAMAGE_ROLLS,
  LEVIATHAN_RESET_DAMAGE,
  LEVIATHAN_RESET_STEP,
  LEVIATHAN_SPOTANIMS,
  LEVIATHAN_STAY_ROCK_DELAY_CYCLES,
  LEVIATHAN_STUN_DELAY_TICKS,
  LEVIATHAN_STUN_TICKS,
  LEVIATHAN_STUNNED_HIT_CAP,
  LEVIATHAN_VOLLEY_STEPS,
  LEVIATHAN_WOUND_LATE_TICKS,
  LEVIATHAN_WOUND_RANGED_MINIMUM_PERCENT,
} from '../constants';
import { ENRAGE_HP, LEVIATHAN_START_PHASE_KEY } from '../controls';
import { ENRAGE_STEP, LeviathanEncounter, launchTile, scatterRocks, TELEGRAPH_SIDES } from '../LeviathanEncounter';
import {
  beamTiles,
  bearingTo,
  drawOrbBurst,
  firstBeamBearing,
  isBeamSpoke,
  LIGHTNING_BEAM_STEP_DEGREES,
  LIGHTNING_LAST_BEAM_OFFSET,
  LIGHTNING_ORB_TILES,
  ORB_BURST_SIZE_WEIGHTS,
  turnBeam,
} from '../lightningBarrage';
import {
  isEnrageDebrisTick,
  isInsidePathfinderArea,
  PATHFINDER_CORNERS,
  PATHFINDER_FIRST_DEBRIS_GAP_TICKS,
  PATHFINDER_ID,
  PATHFINDER_NPC_ID,
  PATHFINDER_OUTSIDE_PRAYER_SHARE,
  PATHFINDER_RANGED_MINIMUM_PERCENT,
  PATHFINDER_SPAWN_DELAY_TICKS,
  pathfinderSpawnCentre,
  pathfinderStep,
} from '../pathfinder';
import { blastIsBlocked, SMOKE_WAVE_GRAPHICS, smokeWaveGraphics, supercoverLine } from '../smokeBlast';
import type { LeviathanDebris } from '../snapshot';
import { LEVIATHAN_SPECIAL_DAMAGE_MULTIPLIER, type LeviathanSpecial, SPECIAL_MESSAGES } from '../specials';
import {
  ENRAGE_TORNADO_TILE,
  TORNADO_CONTACT_DAMAGE,
  TORNADO_DAMAGE_SOURCE,
  TORNADO_ID,
  TORNADO_NPC_ID,
  TORNADO_PAUSE_TICKS,
  TORNADO_SPAWN_HP,
  TORNADO_SPAWN_TILES,
  tornadoSpawnTile,
  tornadoStep,
} from '../tornado';
import {
  LEVIATHAN_BEAM_HITS,
  LEVIATHAN_BEAM_SHAPES,
  LEVIATHAN_CLIMBS,
  LEVIATHAN_FALLING_SKIPS,
  LEVIATHAN_LIGHTNING,
  LEVIATHAN_NORMAL_AREA_RANGED_HITS,
  LEVIATHAN_PATHFINDER,
  LEVIATHAN_PATHFINDER_SPAWNS,
  LEVIATHAN_RANDOM_ROCKS,
  LEVIATHAN_ROAR_CHIPS,
  LEVIATHAN_SMOKE,
  LEVIATHAN_SPECIAL_END_HITS,
  LEVIATHAN_STUN_CAST_SPLATS,
  LEVIATHAN_STUN_EDGE_HITS,
  LEVIATHAN_STUN_RESUMES,
  LEVIATHAN_STUNS,
  LEVIATHAN_TELEGRAPHS,
  LEVIATHAN_TORNADO,
  LEVIATHAN_TORNADO_EDGE_HOLD,
  LEVIATHAN_TORNADO_SPAWN_CONTACT,
  LEVIATHAN_TORNADO_SPAWNS,
  LEVIATHAN_WOUND_LAUNCHES,
  LEVIATHAN_WOUND_SHOTS,
} from './fixtures/leviathanCapture';

/** South of the pool, facing it: where these tests stand, on open platform with room on every side. */
const START_TILE: Coordinate = [33, 28];

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

function createRun(startPhase = 'opening', seed = 7, startPos: Coordinate = START_TILE) {
  return new SimulationEngine({
    encounter: new LeviathanEncounter(seed),
    mechanics: { [LEVIATHAN_START_PHASE_KEY]: startPhase, infiniteHealth: true },
    startPos,
    combatSeed: 42,
  });
}

/**
 * The encounter with a private member exposed, for the few tests that set up state no public flow reaches. It fails
 * when the member is gone, so a rename cannot leave such a test passing on a no-op.
 */
function withPrivate<T extends object>(encounter: LeviathanEncounter, key: keyof T & string): T {
  expect(Reflect.get(encounter, key), `LeviathanEncounter.${key}`).toBeDefined();
  return encounter as unknown as T;
}

function snapshot(engine: SimulationEngine) {
  const state = engine.getState().encounter;
  if (state.kind !== LEVIATHAN_KIND) throw new Error(`Unexpected encounter ${state.kind}`);
  return state;
}

function clips(engine: SimulationEngine): string[] {
  return engine
    .getLastTickEvents()
    .filter((event): event is EncounterVisualEvent => event.type === ENCOUNTER_VISUAL_EVENT)
    .flatMap((event) => event.animations.filter(({ actorId }) => actorId === LEVIATHAN_ID).map(({ clipId }) => clipId));
}

type Target = Coordinate | ((tick: number) => Coordinate);

/** One tick holding `target`; a stalled engine (a finished fight stops ticking) fails instead of looping forever. */
function advance(engine: SimulationEngine, target: Target = START_TILE): void {
  const before = engine.currentTick;
  engine.advanceTick(typeof target === 'function' ? target(before + 1) : target);
  if (engine.currentTick === before) throw new Error(`engine stopped advancing at tick ${before}`);
}

/** Advances to `endTick` holding `target`, returning the ticks each clip played on. */
function runTo(engine: SimulationEngine, endTick: number, target: Target = START_TILE): Map<string, number[]> {
  const played = new Map<string, number[]>();
  while (engine.currentTick < endTick) {
    advance(engine, target);
    for (const clip of clips(engine)) played.set(clip, [...(played.get(clip) ?? []), engine.currentTick]);
  }
  return played;
}

/** Like `runTo`, also returning the ticks the player took a hit on and the projectile cues launched. */
function runRecorded(engine: SimulationEngine, endTick: number, target: Target = START_TILE) {
  const hits: number[] = [];
  const cues: { tick: number; startDelayCycles: number; endDelayCycles: number }[] = [];
  const played = new Map<string, number[]>();
  while (engine.currentTick < endTick) {
    engine.advanceTick(typeof target === 'function' ? target(engine.currentTick + 1) : target);
    const tick = engine.currentTick;
    for (const event of engine.getLastTickEvents()) {
      if (event.type === 'hit_applied' && event.targetId === 'player') hits.push(tick);
      if (event.type !== ENCOUNTER_VISUAL_EVENT) continue;
      const visual = event as EncounterVisualEvent;
      for (const { actorId, clipId } of visual.animations) {
        if (actorId === LEVIATHAN_ID) played.set(clipId, [...(played.get(clipId) ?? []), tick]);
      }
      for (const { startDelayCycles, endDelayCycles } of visual.projectiles) {
        cues.push({ tick, startDelayCycles, endDelayCycles });
      }
    }
  }
  return { played, hits, cues };
}

/** The ticks the player took the roar's chip damage on, whatever the roll (a 0 is still recorded). */
function chipTicks(engine: SimulationEngine): number[] {
  return engine
    .getState()
    .damageHistory.filter(({ source }) => source === 'Leviathan roar')
    .map(({ tick }) => tick);
}

/** The ticks a volley's orbs launched on: every start or loop clip, in order. */
function orbTicks(played: Map<string, number[]>): number[] {
  return [...(played.get('projectileStart') ?? []), ...(played.get('projectileLoop') ?? [])].sort((a, b) => a - b);
}

/** A run whose live Leviathan is captured, with player attacks started on it from a given tile. */
function stunnableRun(seed = 7, objTypeLoader?: SimulationEngineOptions['objTypeLoader'], startPhase = 'opening') {
  const encounter = new LeviathanEncounter(seed);
  let boss: NpcActor | undefined;
  const processNpcTick = encounter.processNpcTick.bind(encounter);
  encounter.processNpcTick = (actor, ctx) => {
    if (actor.id === LEVIATHAN_ID) boss = actor;
    return processNpcTick(actor, ctx);
  };
  const engine = new SimulationEngine({
    encounter,
    mechanics: { [LEVIATHAN_START_PHASE_KEY]: startPhase, infiniteHealth: true },
    startPos: START_TILE,
    combatSeed: 42,
    ...(objTypeLoader === undefined ? {} : { objTypeLoader }),
  });
  const world = (from: Coordinate) => ({
    getNpc: (id: string) => (id === LEVIATHAN_ID ? boss : undefined),
    getPlayer: () => ({ position: from }),
  });
  const rules = encounter.getEngineRules();
  const delayResets: number[] = [];
  return {
    encounter,
    engine,
    /** The ticks the encounter reset the player's attack delay on. */
    delayResets,
    /** The Leviathan as its last turn left it. */
    boss: () => boss,
    /**
     * Starts an attack on the Leviathan from `from` on `tick`: a Shadow Barrage unless `style` says otherwise. A Shadow
     * Barrage is cast its flight earlier, so that its stun takes hold on `tick`.
     */
    attack(tick: number, from: Coordinate, style: 'shadow' | 'range' | 'magic' = 'shadow') {
      encounter.onPlayerAttackStarted(
        {
          tick: style === 'shadow' ? tick - LEVIATHAN_STUN_DELAY_TICKS : tick,
          sourceId: 'player',
          targetId: LEVIATHAN_ID,
          attackType: style === 'range' ? 'range' : 'magic',
          attackKind: style === 'shadow' ? 'magic_shadow' : style === 'range' ? 'range_arrow' : 'magic_fire',
          accurate: true,
          rolledDamage: 30,
          ...(style === 'shadow' ? { spellId: 'Shadow Barrage' } : {}),
        },
        {
          world: world(from),
          tickEvents: { emit: () => {} },
          resetPlayerAttackDelay: () => delayResets.push(tick),
        } as unknown as EncounterPlayerAttackContext,
      );
    },
    /** Resolves a player hit of `damage` on the Leviathan on `tick`, returning the damage dealt. */
    hit(tick: number, damage: number, style: 'range' | 'magic' | 'typeless' = 'range', launchTick = tick - 1) {
      if (!boss) throw new Error('No Leviathan yet');
      const resolution = rules.resolveTargetHitDamage?.(
        {
          target: boss,
          style,
          attackKind: style === 'range' ? 'range_arrow' : style === 'magic' ? 'magic_fire' : 'typeless',
          damage,
          accurate: true,
          launchTick,
        },
        { tick, world: world(START_TILE) } as unknown as EncounterEngineContext,
      );
      return resolution?.kind === 'damage' ? resolution.damage : undefined;
    },
  };
}

/**
 * The higher of two rolls from `minimum` to `maximum` that one draw of `roll` picks (`LEVIATHAN_RANGED_DAMAGE_ROLLS`):
 * the `k`th value from the minimum is the highest of two with chance `k² / n²` or less, so the draw lands on the first
 * `k` whose `k²` passes `roll × n²`.
 */
function higherOfTwoRolls(minimum: number, maximum: number, roll: number): number {
  const values = maximum - minimum + 1;
  let k = 1;
  while (k * k <= roll * values * values) k++;
  return minimum + k - 1;
}

/**
 * Stuns it on `stunTick` and hits the wound from behind on the tick after the next, returning that wound tick.
 * The player holds `target` meanwhile.
 */
function wound(run: ReturnType<typeof stunnableRun>, stunTick: number, target: Target = START_TILE): number {
  runTo(run.engine, stunTick, target);
  run.attack(stunTick, STUN_TILE);
  run.attack(stunTick + 1, WOUND_TILE, 'range');
  runTo(run.engine, stunTick + 1, target);
  expect(run.hit(stunTick + 2, 40)).toBe(40);
  return stunTick + 2;
}

/** The ticks the player took damage from `source` on, whatever the roll. */
function damageTicks(engine: SimulationEngine, source: string): number[] {
  return engine
    .getState()
    .damageHistory.filter((entry) => entry.source === source)
    .map(({ tick }) => tick);
}

/** The ticks from `from` up to, not including, `to`. */
function range(from: number, to: number): number[] {
  return Array.from({ length: to - from }, (_, index) => from + index);
}

/** The first tick of each run of consecutive ticks. */
function runStarts(ticks: readonly number[] = []): number[] {
  return ticks.filter((tick, index) => index === 0 || ticks[index - 1] !== tick - 1);
}

/** The visual batches of the last tick. */
function visuals(engine: SimulationEngine): EncounterVisualEvent[] {
  return engine
    .getLastTickEvents()
    .filter((event): event is EncounterVisualEvent => event.type === ENCOUNTER_VISUAL_EVENT);
}

/** R2's stun tiles, each with the tile of the wound hit that followed it. */
const R2_WOUNDS: readonly (readonly [Coordinate, Coordinate])[] = [
  [
    [26, 34],
    [36, 41],
  ],
  [
    [31, 44],
    [39, 29],
  ],
  [
    [40, 33],
    [28, 39],
  ],
  [
    [25, 34],
    [40, 44],
  ],
  [
    [41, 39],
    [31, 31],
  ],
  [
    [36, 28],
    [26, 44],
  ],
  [
    [30, 44],
    [36, 31],
  ],
  [
    [30, 29],
    [40, 42],
  ],
  [
    [33, 29],
    [29, 41],
  ],
];
const [STUN_TILE, WOUND_TILE] = R2_WOUNDS[0];
const TWISTED_BOW = 20997;
const WEBWEAVER_BOW = 27655;
const TEST_CACHE_INFO: CacheInfo = {
  name: 'test',
  game: 'oldschool',
  environment: 'live',
  revision: 232,
  timestamp: '2024-01-01T00:00:00.000Z',
  size: 0,
};
const DRAGON_ARROW = 11212;

/** The OSRS angle the Leviathan faces `tile` at. */
function facingTowards(tile: Coordinate): number {
  return Math.round(1024 + (bearingTo(tile) * 2048) / 360) % 2048;
}

describe('Awakened Leviathan', () => {
  it('spawns the 7×7 cache NPC in the pool', () => {
    const [boss] = createRun().getState().npcs;
    expect(boss).toMatchObject({ npcTypeId: LEVIATHAN_NPC_ID, size: 7, position: LEVIATHAN_TILE });
    expect(boss).toMatchObject({ hp: LEVIATHAN_MAX_HP, maxHp: LEVIATHAN_MAX_HP });
  });

  it('never regenerates hitpoints', () => {
    // Recorded: P1's 71 HP updates from the spawn to the kill never rose.
    const run = stunnableRun();
    runTo(run.engine, 2);
    const boss = run.boss()!;
    boss.vitals.hp = 2000;
    // The default clock would heal 1 HP on 102 and again on 202.
    runTo(run.engine, 250);
    expect(boss.vitals.hp).toBe(2000);
  });

  it('walks on the platform slabs around the pool but not into it', () => {
    const { walkableTiles } = buildArena();
    expect(walkableTiles?.has(START_TILE.join(','))).toBe(true);
    // The footprint, and the slabless rim around it (its corners have slabs).
    for (let x = 30; x <= 36; x++) for (let y = 33; y <= 39; y++) expect(walkableTiles?.has(`${x},${y}`)).toBe(false);
    for (const tile of ['29,36', '37,36', '33,32', '33,40']) expect(walkableTiles?.has(tile)).toBe(false);
    expect(walkableTiles?.size).toBe(320);
  });

  it('bites only on the tiles beside the pool', () => {
    expect(isBiteTile([28, 36])).toBe(true);
    expect(isBiteTile([28, 31])).toBe(true);
    expect(isBiteTile([27, 36])).toBe(false);
    expect(isBiteTile(START_TILE)).toBe(false);
  });

  it('opens on the 2-tick step, then roars', () => {
    const engine = createRun();
    const firstStep = LEVIATHAN_VOLLEY_STEPS[LEVIATHAN_AWAKENED_OPENING_STEP];
    // R2's first volley is 2 ticks apart with 120-cycle flights, where R1's normal-mode fight opens 3 apart.
    expect(firstStep).toMatchObject({ intervalTicks: 2, hitDelayTicks: 5, flightCycles: 120 });
    const launches = Array.from(
      { length: firstStep.orbs },
      (_, index) => LEVIATHAN_FIRST_VOLLEY_DELAY_TICKS + index * firstStep.intervalTicks,
    );
    const roarTick = launches[launches.length - 1] + firstStep.intervalTicks;
    const played = runTo(engine, roarTick);
    // Recorded: each orb plays its start on the launch tick and the single form on the next.
    expect(played.get('projectileStart')).toEqual(launches);
    expect(played.get('projectileSingle')).toEqual(launches.map((tick) => tick + 1));
    expect(played.get('projectileLoop')).toBeUndefined();
    expect(played.get('roar')).toEqual([roarTick]);
    expect(launches).toEqual([5, 7, 9, 11, 13, 15, 17, 19]);
    expect(snapshot(engine).state.volleyStep).toBe(LEVIATHAN_AWAKENED_OPENING_STEP + 1);
  });

  it('fires the recorded orb count for steps 2–4', () => {
    const engine = createRun();
    const played = runTo(engine, 120);
    const roars = played.get('roar') ?? [];
    expect(roars.length).toBeGreaterThanOrEqual(3);
    const orbs = orbTicks(played);
    const counts = [0, 1, 2].map(
      (volley) => orbs.filter((tick) => tick < roars[volley] && (volley === 0 || tick > roars[volley - 1])).length,
    );
    expect(counts).toEqual([8, 8, 12]);
  });

  it('lands each orb the recorded ticks after launch', () => {
    const { played, hits, cues } = runRecorded(createRun(), 12);
    const [first] = played.get('projectileStart') ?? [];
    expect(first).toBe(LEVIATHAN_FIRST_VOLLEY_DELAY_TICKS);
    expect(hits[0]).toBe(first + LEVIATHAN_VOLLEY_STEPS[LEVIATHAN_AWAKENED_OPENING_STEP].hitDelayTicks);
    expect(hits.slice(0, 2)).toEqual([10, 12]);
    expect(cues[0]).toMatchObject({
      startDelayCycles: LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES,
      endDelayCycles: LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES + 120,
    });
  });

  it('roars one interval after the last orb, chips a tick later, and starts the next volley 5 ticks after', () => {
    const engine = createRun();
    // Step off the "+" before it lands, so tick 24 is only the last orb's hit.
    const { played, hits } = runRecorded(engine, 27, (tick) => (tick >= 20 ? [33, 26] : START_TILE));
    expect(played.get('projectileStart')?.slice(0, 9)).toEqual([5, 7, 9, 11, 13, 15, 17, 19, 26]);
    expect(played.get('roar')).toEqual([21]);
    // Each orb lands 5 ticks after launch.
    for (const tick of [10, 12, 14, 16, 18, 20, 22, 24]) expect(hits).toContain(tick);
    // The roar's chip lands the tick after the roar, whatever it rolls.
    expect(chipTicks(engine)).toEqual([22]);
    expect(LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS).toBe(5);
  });

  it('chips 4 to 7 with every roar, as all 449 recorded chips did', () => {
    expect(Object.keys(LEVIATHAN_ROAR_CHIPS).map(Number)).toEqual([4, 5, 6, 7]);
    expect(Object.values(LEVIATHAN_ROAR_CHIPS).reduce((sum, count) => sum + count, 0)).toBe(449);
    const chips = new Set<number>();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const engine = new SimulationEngine({
        encounter: new LeviathanEncounter(seed),
        mechanics: { [LEVIATHAN_START_PHASE_KEY]: 'opening', infiniteHealth: true },
        combatSeed: seed,
      });
      runTo(engine, 23, (tick) => (tick >= 20 ? [33, 26] : START_TILE));
      for (const { source, baseDamage } of engine.getState().damageHistory) {
        if (source === 'Leviathan roar') chips.add(baseDamage);
      }
    }
    expect(Math.min(...chips)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...chips)).toBeLessThanOrEqual(7);
    expect(chips.size).toBeGreaterThan(1);
  });

  it('after a 1-tick volley, roars on the tick after the loop ends and starts the next volley 6 ticks after the debris', () => {
    const [end] = runTo(createRun(), 130).get('projectileEnd') ?? [];
    expect(end).toBeGreaterThan(0);
    const played = runTo(createRun(), 130);
    const orbs = orbTicks(played);
    const lastOrb = end - 1;
    expect(orbs).toContain(lastOrb);
    // Debris and the loop's end on last orb + 1, the roar clip on + 2, the next orb 6 after the debris.
    expect(played.get('roar')).toContain(lastOrb + 2);
    expect(played.get('roar')).not.toContain(lastOrb + 1);
    expect(orbs).toContain(end + 6);
    expect(orbs.some((tick) => tick > end && tick < end + 6)).toBe(false);

    // The same run again, stopping at the debris tick: the rocks fall then, the chip a tick later with the roar clip.
    const engine = createRun();
    runTo(engine, end - 1);
    engine.advanceTick(START_TILE);
    const rocks = engine
      .getLastTickEvents()
      .filter((event): event is EncounterVisualEvent => event.type === ENCOUNTER_VISUAL_EVENT)
      .flatMap((event) => event.graphics);
    expect(rocks.some(({ target }) => target.kind === 'tile')).toBe(true);
    expect(chipTicks(engine)).not.toContain(end);
    expect(clips(engine)).not.toContain('roar');
    engine.advanceTick(START_TILE);
    expect(clips(engine)).toContain('roar');
    expect(chipTicks(engine)).toContain(end + 1);
  });

  it('bites rarely beside the pool, a tick before the hit lands, and pauses 4 ticks after', () => {
    const engine = createRun();
    const beside: Coordinate = [33, 31];
    const { played, hits } = runRecorded(engine, 1500, beside);
    const bites = played.get('bite') ?? [];
    const orbs = played.get('projectileStart') ?? [];
    // Rarely (R2 bit once; none of the 76 attacks beside the pool in LEVIATHAN_AWAKENED_BITE_EXPOSURES was a bite).
    expect(bites.length).toBeGreaterThan(0);
    expect(bites.length).toBeLessThan(orbs.length / 20);
    for (const bite of bites) {
      expect(hits).toContain(bite + LEVIATHAN_BITE_HIT_DELAY_TICKS);
      // Nothing more until 4 ticks after it (R3: 140 → 144, 204 → 208, 217 → 221, 312 → 316).
      expect(orbs.filter((tick) => tick > bite && tick < bite + LEVIATHAN_BITE_RECOVERY_TICKS)).toEqual([]);
    }
  });

  it('takes no action while a wound attack is in flight, past the end of the stun', () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    // The wound attack starts on the stun's last tick, its hit landing 3 ticks later, after the stun would end.
    const launch = 9 + LEVIATHAN_STUN_TICKS;
    runTo(run.engine, launch - 1);
    run.attack(launch, WOUND_TILE, 'range');
    const held = runTo(run.engine, launch + 2);
    expect(held.get('projectileStart') ?? []).toEqual([]);
    expect(held.get('bite') ?? []).toEqual([]);
    expect(run.hit(launch + 3, 40)).toBe(40);
  });

  it('drops a "+" of permanent blockers on the player, which close those tiles', () => {
    const engine = createRun();
    const roarTick = 21;
    runTo(engine, roarTick);
    // The plus and the two telegraph blockers.
    expect(snapshot(engine).visuals.debris.filter(({ permanent }) => permanent)).toHaveLength(7);
    const [x, y] = START_TILE;
    // Step off the centre before it lands: a boulder hits only the tile it falls on.
    runTo(engine, roarTick + LEVIATHAN_DEBRIS_FALL_TICKS, [x, y - 2]);
    const blockers = snapshot(engine).visuals.blockers.map((tile) => tile.join(','));
    expect(blockers).toEqual(
      expect.arrayContaining([`${x},${y}`, `${x + 1},${y}`, `${x - 1},${y}`, `${x},${y + 1}`, `${x},${y - 1}`]),
    );
    expect(blockers).toHaveLength(7);
    expect(getArenaConfig().walkableTiles?.has(`${x},${y}`)).toBe(false);
  });

  it('drops no rock on a tile where an earlier rock is still falling or lands that tick, as recorded', () => {
    const { skips, rocksOnFallingTiles } = LEVIATHAN_FALLING_SKIPS;
    expect(rocksOnFallingTiles).toBe(0);
    // Every recorded skip had a rock falling on it as the set was thrown, landing that tick or later.
    for (const { setTick, fallingThrown, fallingLands } of skips) {
      expect(fallingThrown).toBeLessThan(setTick);
      expect(fallingLands).toBeGreaterThanOrEqual(setTick);
    }
    const encounter = new LeviathanEncounter(7);
    const engine = new SimulationEngine({
      encounter,
      mechanics: { [LEVIATHAN_START_PHASE_KEY]: 'opening', infiniteHealth: true },
      combatSeed: 42,
    });
    const roarTick = 21;
    runTo(engine, roarTick - 1);
    const [x, y] = START_TILE;
    // An earlier rock landing on the roar's tick east of the player, and one landing later north of them.
    withPrivate<{ debris: LeviathanDebris[] }>(encounter, 'debris').debris.push(
      { tile: [x + 1, y], thrownTick: roarTick - 8, landTick: roarTick, permanent: false },
      { tile: [x, y + 1], thrownTick: roarTick - 4, landTick: roarTick + 3, permanent: false },
    );
    runTo(engine, roarTick);
    const thrown = snapshot(engine).visuals.debris.filter(({ thrownTick }) => thrownTick === roarTick);
    const tiles = thrown.map(({ tile }) => tile.join(','));
    expect(tiles).not.toContain(`${x + 1},${y}`);
    expect(tiles).not.toContain(`${x},${y + 1}`);
    // The rest of the "+" still falls.
    const stays = thrown.filter(({ permanent }) => permanent).map(({ tile }) => tile.join(','));
    expect(stays).toEqual(expect.arrayContaining([`${x},${y}`, `${x - 1},${y}`, `${x},${y - 1}`]));
  });

  it('rises from the pool, and drops a falling rock on each debris tile as it roars', () => {
    const engine = createRun();
    const roarTick = 21;
    const played = runTo(engine, roarTick - 1);
    expect(played.get('spawn')).toEqual([1]);
    engine.advanceTick(START_TILE);
    const rocks = engine
      .getLastTickEvents()
      .filter((event): event is EncounterVisualEvent => event.type === ENCOUNTER_VISUAL_EVENT)
      .flatMap((event) => event.graphics);
    const debris = snapshot(engine).visuals.debris;
    expect(rocks.map(({ target }) => (target.kind === 'tile' ? target.position.join(',') : null)).sort()).toEqual(
      debris.map(({ tile }) => tile.join(',')).sort(),
    );
    expect(new Set(rocks.map(({ spotAnimId }) => spotAnimId))).toEqual(new Set([2475, 2476, 2477, 2478, 2479, 2480]));
  });

  it('drops 9 to 36 random rocks and the plus at each roar', () => {
    const engine = createRun();
    runTo(engine, 20);
    engine.advanceTick(START_TILE);
    const rocks = engine
      .getLastTickEvents()
      .filter((event): event is EncounterVisualEvent => event.type === ENCOUNTER_VISUAL_EVENT)
      .flatMap((event) => event.graphics)
      .filter(({ target }) => target.kind === 'tile');
    const stays = rocks.filter(({ spotAnimId }) => spotAnimId >= 2477 && spotAnimId <= 2480);
    expect(stays).toHaveLength(7);
    expect(rocks.length - 7).toBeGreaterThanOrEqual(LEVIATHAN_RANDOM_ROCKS.patterns.close.fewest);
    expect(rocks.length - 7).toBeLessThanOrEqual(LEVIATHAN_RANDOM_ROCKS.patterns.spread.most);
    for (const { delayCycles } of stays) expect(delayCycles).toBe(LEVIATHAN_STAY_ROCK_DELAY_CYCLES);
  });

  it('fits every recorded telegraph pair to the 3×3 zones of its special', () => {
    // Offsets from the centre, [first side, second side] in `TELEGRAPH_SIDES` order.
    const recorded: [LeviathanSpecial, Coordinate, Coordinate][] = [
      ['lightning', [9, 1], [-9, 1]], // 2026-12-01 R4, tick 60
      ['lightning', [8, -1], [-8, -1]], // 2026-12-01 15:08, tick 479
      ['lightning', [7, 1], [-8, 1]], // 2026-12-02, tick 174
      ['lightning', [8, 1], [-7, 0]], // Awakened packet log, tick 7130
      ['smoke', [0, 8], [1, -7]], // R3, tick 156
      ['smoke', [-1, 6], [2, -6]], // R2, tick 1709
    ];
    const [cx, cy] = LEVIATHAN_CENTER;
    for (const [special, ...offsets] of recorded) {
      const tiles = offsets.map(([dx, dy]): Coordinate => [cx + dx, cy + dy]);
      for (const [side, tile] of tiles.entries()) {
        expect(TELEGRAPH_SIDES[special][side](tile), `${special} ${tile}`).toBe(true);
      }
    }
    // Every one of the 154 recorded telegraph blockers is in its zone, and each zone is the 3×3 they came from.
    const { zones } = LEVIATHAN_TELEGRAPHS;
    const sides: [readonly { tile: Coordinate; count: number }[], (tile: Coordinate) => boolean][] = [
      [zones.north, TELEGRAPH_SIDES.smoke[0]],
      [zones.south, TELEGRAPH_SIDES.smoke[1]],
      [zones.east, TELEGRAPH_SIDES.lightning[0]],
      [zones.west, TELEGRAPH_SIDES.lightning[1]],
    ];
    expect(sides.flatMap(([zone]) => zone).reduce((sum, { count }) => sum + count, 0)).toBe(154);
    for (const [zone, inZone] of sides) {
      const platform = [...platformTiles()].map((tile) => tile.split(',').map(Number) as unknown as Coordinate);
      expect(
        platform
          .filter(inZone)
          .map((tile) => tile.join(','))
          .sort(),
      ).toEqual(zone.map(({ tile }) => tile.join(',')).sort());
    }
  });

  it('scatters rocks close round the pool or spread to ring 10, as many and as far out as recorded', () => {
    const open = [...platformTiles()].map((tile) => tile.split(',').map(Number) as unknown as Coordinate);
    const ring = ([x, y]: Coordinate) => Math.max(Math.abs(x - LEVIATHAN_CENTER[0]), Math.abs(y - LEVIATHAN_CENTER[1]));
    const random = mulberry32(1);
    const draws = 6000;
    const sets = Array.from({ length: draws }, () => scatterRocks(open, random));
    for (const set of sets) expect(new Set(set.map(String)).size).toBe(set.length);
    const { patterns } = LEVIATHAN_RANDOM_ROCKS;
    const past8 = (set: Coordinate[]) => set.filter((tile) => ring(tile) >= 9).length;
    const close = sets.filter((set) => past8(set) === 0);
    const spread = sets.filter((set) => past8(set) > 0);
    // Recorded: no set had exactly one rock past ring 8; drawn, very few.
    expect(LEVIATHAN_RANDOM_ROCKS.setsWithOneRockPastRing8).toBe(0);
    expect(sets.filter((set) => past8(set) === 1).length / draws).toBeLessThan(0.005);
    // Seeded, so exact: each pattern within 2 percentage points of its recorded share.
    expect(Math.abs(close.length / draws - patterns.close.sets / LEVIATHAN_RANDOM_ROCKS.sets)).toBeLessThan(0.02);
    for (const [drawn, { fewest, most, ringMeans }] of [
      [close, patterns.close],
      [spread, patterns.spread],
    ] as const) {
      const counts = drawn.map((set) => set.length);
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(fewest);
      expect(Math.max(...counts)).toBeLessThanOrEqual(most);
      // Within a quarter of a rock of the recorded mean, ring by ring, and none past the recorded rings.
      for (let r = 4; r <= 11; r++) {
        const mean = drawn.flat().filter((tile) => ring(tile) === r).length / drawn.length;
        expect(Math.abs(mean - (ringMeans[r] ?? 0)), `ring ${r}`).toBeLessThan(0.25);
      }
    }
  });

  it("drops the telegraph only at the fight's first roar, as recorded", () => {
    expect(LEVIATHAN_TELEGRAPHS.firstRoarsWithPair).toBe(LEVIATHAN_TELEGRAPHS.firstRoars);
    expect(LEVIATHAN_TELEGRAPHS.firstRoarsAfterSpecialWithPair).toBe(0);
    const engine = createRun();
    const [x, y] = START_TILE;
    const away: Coordinate = [x, y - 2];
    const played = runTo(engine, 21);
    expect(played.get('roar')).toEqual([21]);
    let second: number | undefined;
    while (engine.currentTick < 120 && second === undefined) {
      engine.advanceTick(away);
      const clips = engine
        .getLastTickEvents()
        .filter((event): event is EncounterVisualEvent => event.type === ENCOUNTER_VISUAL_EVENT)
        .flatMap((event) => event.animations);
      if (clips.some(({ clipId }) => clipId === 'roar')) second = engine.currentTick;
    }
    expect(second).toBeDefined();
    const [px, py] = engine.getState().playerPosition;
    const plus = new Set([`${px},${py}`, `${px + 1},${py}`, `${px - 1},${py}`, `${px},${py + 1}`, `${px},${py - 1}`]);
    const others = snapshot(engine).visuals.debris.filter(
      ({ permanent, tile }) => permanent && !plus.has(tile.join(',')),
    );
    expect(others).toEqual([]);
  });

  it('drops no telegraph at the first roar after a special, the fight having roared before', () => {
    const run = stunnableRun();
    runTo(run.engine, 21);
    const w = wound(run, 30);
    let roarTick: number | undefined;
    while (run.engine.currentTick < w + 120 && roarTick === undefined) {
      advance(run.engine);
      if (clips(run.engine).includes('roar') && run.engine.currentTick > w) roarTick = run.engine.currentTick;
    }
    if (roarTick === undefined) throw new Error('No roar after the special');
    const [px, py] = run.engine.getState().playerPosition;
    const near = (tile: Coordinate) => Math.abs(tile[0] - px) + Math.abs(tile[1] - py) <= 1;
    const thrown = snapshot(run.engine).visuals.debris.filter(({ thrownTick }) => thrownTick === roarTick);
    expect(thrown.length).toBeGreaterThan(0);
    expect(thrown.filter(({ permanent, tile }) => permanent && !near(tile))).toEqual([]);
  });

  it('leaves two blockers at the first roar that show the next special: north and south for a Smoke Blast, east and west for a Lightning Barrage', () => {
    const shown = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const engine = createRun('opening', seed);
      runTo(engine, 21);
      const [x, y] = START_TILE;
      const plus = new Set([`${x},${y}`, `${x + 1},${y}`, `${x - 1},${y}`, `${x},${y + 1}`, `${x},${y - 1}`]);
      const telegraph = snapshot(engine)
        .visuals.debris.filter(({ permanent, tile }) => permanent && !plus.has(tile.join(',')))
        .map(({ tile }) => tile);
      expect(telegraph).toHaveLength(2);
      const [cx, cy] = LEVIATHAN_CENTER;
      const northSouth = telegraph.every(([tx]) => Math.abs(tx - cx) <= 2);
      const eastWest = telegraph.every(([, ty]) => Math.abs(ty - cy) <= 2);
      expect(northSouth !== eastWest).toBe(true);
      // The first wound's special matches, as its chat names it.
      const run = stunnableRun(seed);
      const woundTick = wound(run, 9);
      const chat: string[] = [];
      while (run.engine.currentTick < woundTick + 1) {
        advance(run.engine);
        for (const event of run.engine
          .getLastTickEvents()
          .filter(
            (event): event is Extract<CoreGameEvent, { type: 'game_message' }> => event.type === 'game_message',
          )) {
          chat.push(event.segments.map(({ text }) => text).join(''));
        }
      }
      expect(chat).toContain(northSouth ? SPECIAL_MESSAGES.smoke : SPECIAL_MESSAGES.lightning);
      shown.add(northSouth ? 'smoke' : 'lightning');
    }
    // The seed draws the first special: these seeds open with each.
    expect(shown).toEqual(new Set(['lightning', 'smoke']));
  });

  it('closes the plus 7 ticks after the roar, not before', () => {
    const engine = createRun();
    const roarTick = 21;
    const [x, y] = START_TILE;
    // Step off the centre on the tick before the rocks land, so only the blockers are in question.
    const target = (tick: number): Coordinate => (tick > roarTick + 5 ? [x, y - 2] : START_TILE);
    runTo(engine, roarTick + 6, target);
    expect(getArenaConfig().walkableTiles?.has(`${x},${y}`)).toBe(true);
    runTo(engine, roarTick + 7, target);
    expect(getArenaConfig().walkableTiles?.has(`${x},${y}`)).toBe(false);
  });

  it("hits a player still on a rock's tile when it lands", () => {
    const stood = createRun();
    runRecorded(stood, 21 + 7);
    const fell = stood.getState().damageHistory.filter(({ source }) => source === 'Falling debris');
    expect(fell.map(({ tick }) => tick)).toEqual([28]);
    // The rubble that lands pushes the player to the nearest open tile (Policy, user report).
    const pushed = stood.getState().playerPosition;
    expect(pushed).not.toEqual(START_TILE);
    expect(snapshot(stood).visuals.blockers.map((tile) => tile.join(','))).not.toContain(pushed.join(','));
    expect(Math.max(Math.abs(pushed[0] - START_TILE[0]), Math.abs(pushed[1] - START_TILE[1]))).toBeLessThanOrEqual(2);

    // One tile off the rock's tile on the tick before it lands (a tile no rock falls on), no rock hits.
    const probe = createRun();
    runTo(probe, 21);
    const falling = new Set(snapshot(probe).visuals.debris.map(({ tile }) => tile.join(',')));
    const [x, y] = START_TILE;
    const clear = (
      [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ] as const
    )
      .map(([dx, dy]): Coordinate => [x + dx, y + dy])
      .find((tile) => !falling.has(tile.join(',')) && platformTiles().has(tile.join(',')));
    if (!clear) throw new Error('No clear tile');
    const stepped = createRun();
    runRecorded(stepped, 21 + 7, (tick) => (tick >= 27 ? clear : START_TILE));
    expect(stepped.getState().playerPosition).toEqual(clear);
    expect(stepped.getState().damageHistory.filter(({ source }) => source === 'Falling debris')).toEqual([]);
  });

  it('pushes a player off a rock that stays, sliding from its tile with the stumble on the push tick', () => {
    const engine = createRun();
    runTo(engine, 21 + LEVIATHAN_DEBRIS_FALL_TICKS - 2);
    engine.advanceTick(START_TILE);
    expect(engine.getLastTickEvents().some(({ type }) => type === 'player_forced_move')).toBe(false);
    engine.advanceTick(START_TILE);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'player_forced_move',
        sequenceId: LEVIATHAN_PLAYER_PUSH_SEQ,
        stumble: true,
      }),
    );
    const { playerForcedMove, playerPosition } = engine.getState();
    expect(playerForcedMove).toEqual({ from: START_TILE, to: playerPosition, stumble: true });
    expect(playerPosition).not.toEqual(START_TILE);
  });

  it('leaves a pushed player free to walk on', () => {
    const engine = createRun();
    runTo(engine, 21 + 7);
    const pushed = engine.getState().playerPosition;
    expect(pushed).not.toEqual(START_TILE);
    runTo(engine, 21 + 10, [pushed[0], pushed[1] - 3]);
    expect(engine.getState().playerPosition).not.toEqual(pushed);
  });

  it('never steps diagonally between rubble and the platform edge, or between two rubble tiles', () => {
    const arena = buildArena(new Set(['30,28']));
    setArenaConfig(arena);
    // From (31, 28) north-west to (30, 29) passes (30, 28), the rubble, and (31, 29), open: the corner is closed.
    expect(canMoveInDirection(31, 28, 30, 29)).toBe(false);
    expect(canMoveInDirection(31, 28, 31, 29)).toBe(true);
    // At the platform's edge: from (24, 28) north-east to (25, 27) passes (24, 27), off the platform, so it is closed.
    expect(canMoveInDirection(24, 28, 25, 27)).toBe(false);
    expect(canMoveInDirection(25, 28, 25, 27)).toBe(true);
  });

  it('lets rubble, and not the pool, block line of sight to the Leviathan', () => {
    setArenaConfig(buildArena());
    // From (33, 28), south of the pool, straight north to the footprint's south edge (33, 33) over (33, 29)-(33, 32).
    expect(hasLineOfSightToNpc(33, 28, ...LEVIATHAN_TILE, LEVIATHAN_SIZE)).toBe(true);
    setArenaConfig(buildArena(new Set(['33,30'])));
    expect(hasLineOfSightToNpc(33, 28, ...LEVIATHAN_TILE, LEVIATHAN_SIZE)).toBe(false);
    // A tile beside the rubble sees past it.
    expect(hasLineOfSightToNpc(35, 28, ...LEVIATHAN_TILE, LEVIATHAN_SIZE)).toBe(true);
  });

  it('drops nothing more once the Leviathan dies', () => {
    const encounter = new LeviathanEncounter(7);
    const engine = new SimulationEngine({
      encounter,
      mechanics: { [LEVIATHAN_START_PHASE_KEY]: 'opening', infiniteHealth: true },
      startPos: START_TILE,
      combatSeed: 42,
    });
    runTo(engine, 21 + 1);
    expect(snapshot(engine).visuals.debris.length).toBeGreaterThan(0);
    encounter.onNpcDefeated(
      { npcId: LEVIATHAN_ID, tick: engine.currentTick },
      { tickEvents: { emit: () => {} } } as never,
      'encounter-owned',
    );
    expect(snapshot(engine).visuals.debris).toEqual([]);
    for (let i = 0; i < 11; i++) engine.advanceTick(START_TILE);
    const sources = engine
      .getState()
      .damageHistory.filter(({ tick }) => tick > 22)
      .map(({ source }) => source);
    expect(sources).not.toContain('Falling debris');
    expect(sources).not.toContain('Leviathan roar');
  });

  it('holds the stun idle for the length of a shadow-spell stun', () => {
    const encounter = new LeviathanEncounter(7);
    let boss: NpcActor | undefined;
    const processNpcTick = encounter.processNpcTick.bind(encounter);
    encounter.processNpcTick = (actor, ctx) => {
      if (actor.id === LEVIATHAN_ID) boss = actor;
      return processNpcTick(actor, ctx);
    };
    const engine = new SimulationEngine({
      encounter,
      mechanics: { infiniteHealth: true },
      startPos: START_TILE,
      combatSeed: 42,
    });
    runTo(engine, 3);
    const stunTick = engine.currentTick;
    encounter.onPlayerAttackStarted(
      {
        tick: stunTick,
        sourceId: 'player',
        targetId: LEVIATHAN_ID,
        attackType: 'magic',
        attackKind: 'magic_shadow',
        accurate: true,
        rolledDamage: 10,
        spellId: 'Shadow Rush',
      },
      {
        world: {
          getNpc: (id: string) => (id === LEVIATHAN_ID ? boss : undefined),
          getPlayer: () => ({ position: START_TILE }),
        },
        tickEvents: { emit: () => {} },
        resetPlayerAttackDelay: () => {},
      } as unknown as EncounterPlayerAttackContext,
    );
    // It takes hold as the spell lands; the four-tick idle shows from the next tick (as recorded) and replays once up to
    // the tick before it acts again, and no orb starts.
    const landTick = stunTick + LEVIATHAN_STUN_DELAY_TICKS;
    const played = runTo(engine, landTick + LEVIATHAN_STUN_TICKS);
    expect(played.get('stunIdle')).toEqual([landTick + 1, landTick + 5]);
    // The volley carries on while the spell flies, and stops once it lands.
    expect((played.get('projectileStart') ?? []).filter((tick) => tick >= landTick)).toEqual([]);
  });

  it('attacks every tick with ranged and magic only once enraged', () => {
    const engine = createRun('enrage');
    expect(engine.getState().npcs[0].hp).toBe(ENRAGE_HP);
    const played = runTo(engine, LEVIATHAN_FIRST_VOLLEY_DELAY_TICKS + 5);
    // Recorded: a 1-tick run opens with the single form's start, then holds the loop.
    expect(played.get('projectileStart')).toEqual([5]);
    expect(played.get('projectileLoop')).toEqual([6, 7, 8, 9, 10]);
    expect(played.get('projectileSingle')).toBeUndefined();
    expect(snapshot(engine).state.enraged).toBe(true);
  });

  it('switches to the enrage step mid-volley', () => {
    const engine = createRun();
    const before = runRecorded(engine, 9);
    expect(before.played.get('projectileStart')).toEqual([5, 7, 9]);
    engine.applyBossHpPreset(ENRAGE_HP);
    const after = runRecorded(engine, 20);
    const orbs = orbTicks(after.played);
    expect(orbs.slice(0, 5)).toEqual([10, 11, 12, 13, 14]);
    // The orb launched on 9 is still in flight (landing 14); the enraged ones land 5 ticks after launch.
    for (const tick of [10, 11, 12]) expect(after.hits).toContain(tick + ENRAGE_STEP.hitDelayTicks);
    // Recorded (leviathan-awakened-packet-data-1.txt): launched on 7136, landed on 7139, with 60-cycle flights.
    expect(ENRAGE_STEP).toMatchObject({ intervalTicks: 1, hitDelayTicks: 7139 - 7136, flightCycles: 90 - 30 });
  });

  it('refuses melee, and caps hits at 10 while a shadow spell has it stunned', () => {
    const encounter = new LeviathanEncounter(1);
    const [boss] = encounter.createNpcs();
    const rules = encounter.getEngineRules();
    const ctx = { tick: 20 } as EncounterEngineContext;
    expect(rules.validateAttack?.('melee_slash', LEVIATHAN_ID, ctx)).toBe(false);
    expect(rules.validateAttack?.('magic_shadow', LEVIATHAN_ID, ctx)).toBeNull();
    const hit = {
      target: boss,
      style: 'magic' as const,
      attackKind: 'magic_fire' as const,
      damage: 60,
      accurate: true,
      launchTick: 20,
    };
    expect(rules.resolveTargetHitDamage?.(hit, ctx)).toMatchObject({ damage: 60 });

    const attackCtx = {
      world: {
        getNpc: (id: string) => (id === LEVIATHAN_ID ? (boss as NpcActor) : undefined),
        getPlayer: () => ({ position: START_TILE }),
      },
      tickEvents: { emit: () => {} },
      resetPlayerAttackDelay: () => {},
    } as unknown as EncounterPlayerAttackContext;
    const shadow = {
      tick: 20,
      sourceId: 'player',
      targetId: LEVIATHAN_ID,
      attackType: 'magic' as const,
      attackKind: 'magic_shadow' as const,
      accurate: true,
      rolledDamage: 30,
    };
    encounter.onPlayerAttackStarted({ ...shadow, spellId: 'Ice Barrage' }, attackCtx);
    expect(rules.resolveTargetHitDamage?.(hit, ctx)).toMatchObject({ damage: 60 });
    // Cast its flight earlier, the Shadow Barrage's stun holds from tick 20, as it lands.
    encounter.onPlayerAttackStarted(
      { ...shadow, tick: 20 - LEVIATHAN_STUN_DELAY_TICKS, spellId: 'Shadow Barrage' },
      attackCtx,
    );
    expect(rules.resolveTargetHitDamage?.(hit, ctx)).toMatchObject({ damage: LEVIATHAN_STUNNED_HIT_CAP });
    // The cap goes by the attack's start: one started before the stun took hold lands in full during it.
    expect(
      rules.resolveTargetHitDamage?.({ ...hit, launchTick: 19 }, { tick: 22 } as EncounterEngineContext),
    ).toMatchObject({ damage: 60 });
    expect(
      rules.resolveTargetHitDamage?.({ ...hit, launchTick: 20 }, { tick: 22 } as EncounterEngineContext),
    ).toMatchObject({ damage: LEVIATHAN_STUNNED_HIT_CAP });
  });

  it('fits the recorded shots started the tick before a stun took hold: they landed during it uncapped', () => {
    const { castOffset, launchOffset, landOffset, hits } = LEVIATHAN_STUN_EDGE_HITS;
    expect(castOffset).toBe(-LEVIATHAN_STUN_DELAY_TICKS);
    expect(launchOffset).toBeLessThan(0);
    expect(landOffset).toBeLessThan(LEVIATHAN_STUN_TICKS);
    expect(hits).toHaveLength(60);
    expect(hits.filter((hit) => hit > LEVIATHAN_STUNNED_HIT_CAP)).toHaveLength(37);
  });

  it("treats the tile a stun was cast from as in front, for each of R2's stuns", () => {
    // R2_WOUNDS pairs each wound with the player's tile at the stun's chat, which is not the facing the wound is judged
    // from; the cast tiles and launch tiles of R2's wounds are in LEVIATHAN_WOUND_SHOTS, below.
    for (const [stun] of R2_WOUNDS) {
      const facing: Coordinate = [stun[0] - LEVIATHAN_CENTER[0], stun[1] - LEVIATHAN_CENTER[1]];
      expect(isBehind(facing, stun), `${stun}`).toBe(false);
    }
  });

  it('takes the wound from the three sections opposite the cast tile, for every recorded shot during a stun', () => {
    const angle = (cast: Coordinate, from: Coordinate) => {
      const [ax, ay] = [cast[0] - LEVIATHAN_CENTER[0], cast[1] - LEVIATHAN_CENTER[1]];
      const [bx, by] = [from[0] - LEVIATHAN_CENTER[0], from[1] - LEVIATHAN_CENTER[1]];
      return (Math.acos((ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by))) * 180) / Math.PI;
    };
    for (const { source, stunTick, kind, cast, from } of LEVIATHAN_WOUND_SHOTS) {
      const facing: Coordinate = [cast[0] - LEVIATHAN_CENTER[0], cast[1] - LEVIATHAN_CENTER[1]];
      expect(isBehind(facing, from), `${source} ${stunTick}: ${from} after a cast from ${cast}`).toBe(kind === 'wound');
      const apart = Math.abs(woundSection(from) - woundSection(cast));
      if (kind === 'wound') expect([3, 4]).toContain(Math.min(apart, 8 - apart));
    }
    const wounds = LEVIATHAN_WOUND_SHOTS.filter(({ kind }) => kind === 'wound');
    expect(wounds).toHaveLength(40);
    // No angle at its centre separates them: the least is 98°, which the old 120° rule turned away.
    expect(Math.min(...wounds.map(({ cast, from }) => angle(cast, from)))).toBeLessThan(100);
  });

  it('splits the platform into eight sections clockwise from the north, along the line markers', () => {
    const counts = Array.from({ length: 8 }, () => 0);
    for (const tile of platformTiles()) counts[woundSection(tile.split(',').map(Number) as unknown as Coordinate)]++;
    expect(counts).toEqual([41, 39, 47, 34, 36, 37, 47, 39]);
    // Beside the pool's corners the lines run diagonally: (36, 31) is south-east, (35, 31) south.
    expect(woundSection([36, 31])).toBe(3);
    expect(woundSection([35, 31])).toBe(4);
    expect(woundSection([33, 28])).toBe(4);
    expect(woundSection([28, 33])).toBe(5);
    expect(woundSection([26, 33])).toBe(6);
  });

  it('pauses the volley through a stun and keeps its orb count', () => {
    const run = stunnableRun();
    // The opening step fires on 5, 7 and 9, and the next orb is due on 11; stunned on 9, it resumes 8 ticks later.
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    const played = runTo(run.engine, 31);
    expect(orbTicks(played)).toEqual([5, 7, 9, 11 + LEVIATHAN_STUN_TICKS, 21, 23, 25, 27].filter((tick) => tick > 9));
    expect(played.get('roar')).toEqual([29]);
    expect(snapshot(run.engine).state.volleyStep).toBe(LEVIATHAN_AWAKENED_OPENING_STEP + 1);
  });

  it('throws nothing before the wound’s late tick is over, so a wound attack started on it meets no orb', () => {
    // Stunned on 10 or 11 with the orb due on 11 (a tick after, or on, the stun): the old rule threw it on the 9th tick.
    for (const stunTick of [10, 11]) {
      const run = stunnableRun();
      runTo(run.engine, 9);
      run.attack(stunTick, STUN_TILE);
      const lateTick = stunTick + 1 + LEVIATHAN_STUN_TICKS;
      const played = runTo(run.engine, lateTick + 1);
      expect(
        orbTicks(played).filter((tick) => tick > stunTick),
        `stun on ${stunTick}`,
      ).toEqual([lateTick + 1]);
    }
    // Every late wound attack recorded met no orb, and the unbroken stuns resumed where the rule puts them, but for R2's
    // stun on 447, which resumed a tick earlier.
    const resume = (due: number) =>
      Math.max(due + LEVIATHAN_STUN_TICKS, 1 + LEVIATHAN_STUN_TICKS + LEVIATHAN_WOUND_LATE_TICKS);
    const late = LEVIATHAN_STUN_RESUMES.filter(({ woundLaunch }) => woundLaunch !== null);
    expect(late).toHaveLength(7);
    for (const { source, stunTick, due, woundLaunch } of late) {
      expect(resume(due), `${source} ${stunTick}`).toBeGreaterThan(woundLaunch ?? 0);
    }
    const unbroken = LEVIATHAN_STUN_RESUMES.filter(({ nextOrb }) => nextOrb !== null);
    expect(unbroken.filter(({ due, nextOrb }) => resume(due) !== nextOrb).map(({ stunTick }) => stunTick)).toEqual([
      447,
    ]);
  });

  it('faces the player, holds the stun direction while stunned, and faces the player again after', () => {
    const run = stunnableRun();
    const boss = run.boss;
    // From the centre (33, 36): START_TILE is due south, the stun tile and the wound tile elsewhere.
    runTo(run.engine, 8);
    expect(boss()?.actionFacing).toBe(facingTowards(START_TILE));
    run.attack(9, STUN_TILE);
    runTo(run.engine, 10, WOUND_TILE);
    const stunFacing = facingTowards(STUN_TILE);
    expect(boss()?.actionFacing).toBe(stunFacing);
    runTo(run.engine, 9 + LEVIATHAN_STUN_TICKS - 1, WOUND_TILE);
    expect(boss()?.actionFacing).toBe(stunFacing);
    runTo(run.engine, 9 + LEVIATHAN_STUN_TICKS + 2, WOUND_TILE);
    expect(boss()?.actionFacing).toBe(facingTowards(WOUND_TILE));
  });

  it("faces the player again once a Lightning Barrage's beam is over", () => {
    const run = stunnableRun();
    const w = wound(run, 9, WOUND_TILE);
    runTo(run.engine, w + LIGHTNING_LAST_BEAM_OFFSET + 3, WOUND_TILE);
    expect(run.boss()?.facing).toBe(facingTowards(WOUND_TILE));
  });

  it('stuns as the spell lands, and takes a wound attack up to 9 ticks after, a tick past the stun', () => {
    // R2: cast on 1529 from (26, 34), stunned on 1531, the wound attack on 1539. Seven recorded wound attacks launched
    // 9 ticks after the stun (LEVIATHAN_WOUND_LAUNCHES), none later.
    expect(LEVIATHAN_WOUND_LATE_TICKS).toBe(1);
    for (const [after, wounds] of [
      [LEVIATHAN_STUN_TICKS, true],
      [LEVIATHAN_STUN_TICKS + 1, true],
      [LEVIATHAN_STUN_TICKS + 2, false],
    ] as const) {
      const run = stunnableRun();
      runTo(run.engine, 9);
      const landTick = 11;
      run.attack(landTick, STUN_TILE);
      expect(snapshot(run.engine).state.stunnedUntilTick).toBe(0);
      runTo(run.engine, landTick + after);
      run.attack(landTick + after, WOUND_TILE, 'magic');
      // A magic hit on the wound is doubled.
      expect(run.hit(landTick + after + 1, 30, 'magic', landTick + after), `${after} after`).toBe(wounds ? 60 : 30);
    }
  });

  it('takes every recorded wound attack for the wound, and no attack after the wound broke the stun', () => {
    const cases = new Map<string, { wound: number; others: readonly number[] }>();
    for (const { wound, others } of LEVIATHAN_WOUND_LAUNCHES) {
      // The one stun with no wound (2026-11-26 15:46, tick 51) is open question 6.
      if (wound !== null) cases.set(`${wound}:${others.join(',')}`, { wound, others });
    }
    expect(cases.size).toBeGreaterThan(5);
    for (const { wound, others } of cases.values()) {
      const run = stunnableRun();
      runTo(run.engine, 9);
      const landTick = 11;
      run.attack(landTick, STUN_TILE);
      runTo(run.engine, landTick + wound);
      run.attack(landTick + wound, WOUND_TILE, 'magic');
      expect(run.hit(landTick + wound + 1, 30, 'magic', landTick + wound), `wound at ${wound}`).toBe(60);
      for (const other of others) {
        runTo(run.engine, landTick + other);
        run.attack(landTick + other, WOUND_TILE, 'magic');
        expect(
          run.hit(landTick + other + 1, 30, 'magic', landTick + other),
          `${other} after a wound at ${wound}`,
        ).not.toBe(60);
      }
    }
  });

  it('ignores a second shadow spell during a stun', () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    runTo(run.engine, 10);
    const { stunnedUntilTick } = snapshot(run.engine).state;
    expect(stunnedUntilTick).toBe(9 + 1 + LEVIATHAN_STUN_TICKS);
    runTo(run.engine, 12);
    run.attack(12, STUN_TILE);
    runTo(run.engine, 13);
    expect(snapshot(run.engine).state).toMatchObject({ stunnedUntilTick, volleyStep: LEVIATHAN_AWAKENED_OPENING_STEP });
    expect(orbTicks(runTo(run.engine, 20))).toEqual([19]);
  });

  it('cannot be stunned once enraged', () => {
    const run = stunnableRun(7, undefined, 'enrage');
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    runTo(run.engine, 14);
    expect(snapshot(run.engine).state.stunnedUntilTick).toBeLessThan(9);
    expect(run.delayResets).toEqual([]);
  });

  it('drops a stun, its pending wound and a stun in flight at the enrage HP, and takes no new one', () => {
    const land = (run: ReturnType<typeof stunnableRun>) => {
      const boss = run.boss()!;
      boss.vitals.hp = 540;
      run.encounter.onPlayerAttackResolved(
        {
          tick: run.engine.currentTick,
          sourceId: 'player',
          targetId: LEVIATHAN_ID,
          attackType: 'magic',
          baseDamage: 5,
          effectiveDamage: 5,
          hpBefore: 545,
          hpAfter: 540,
        },
        { world: { getNpc: () => boss }, tickEvents: { emit: () => {} } } as unknown as EncounterPlayerAttackContext,
      );
    };
    const stunned = stunnableRun();
    runTo(stunned.engine, 9);
    stunned.attack(9, STUN_TILE);
    stunned.attack(10, WOUND_TILE, 'magic');
    runTo(stunned.engine, 10);
    expect(snapshot(stunned.engine).state.stunnedUntilTick).toBeGreaterThan(11);
    land(stunned);
    // The wound attack in flight is an ordinary hit now, neither doubled nor capped.
    expect(stunned.hit(11, 30, 'magic', 10)).toBe(30);
    const played = runTo(stunned.engine, 11);
    expect(played.get('roar')).toEqual([11]);
    expect(snapshot(stunned.engine).state).toMatchObject({ enraged: true });
    expect(snapshot(stunned.engine).state.stunnedUntilTick).toBeLessThanOrEqual(11);

    const inFlight = stunnableRun();
    runTo(inFlight.engine, 8);
    inFlight.attack(10, STUN_TILE);
    land(inFlight);
    inFlight.attack(11, STUN_TILE);
    runTo(inFlight.engine, 14);
    expect(snapshot(inFlight.engine).state.stunnedUntilTick).toBeLessThan(9);
  });

  it('lets a hit from behind through the cap and breaks the stun', () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    run.attack(10, WOUND_TILE, 'range');
    runTo(run.engine, 10);
    expect(run.hit(11, 40)).toBe(40);
    expect(runRecorded(run.engine, 11).played.get('roar')).toEqual([11]);
  });

  it('resets every wound to step 3, resuming after its special', () => {
    const run = stunnableRun();
    const first = wound(run, 9);
    // The Lightning Barrage's end clip, then the next volley 6 ticks later (LEVIATHAN_LIGHTNING).
    const lightningResume = first + LEVIATHAN_LIGHTNING.nextOrb - LEVIATHAN_LIGHTNING.wound;
    const afterLightning = runRecorded(run.engine, lightningResume + 2);
    // R2's post-wound volleys all fire 2 ticks apart, each landing 4 ticks after launch (90-cycle flights).
    expect(orbTicks(afterLightning.played)).toEqual([lightningResume, lightningResume + 2]);
    expect(
      afterLightning.cues
        .filter(({ startDelayCycles }) => startDelayCycles === LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES)
        .map(({ endDelayCycles }) => endDelayCycles - LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES),
    ).toEqual([90, 90]);
    expect(snapshot(run.engine).state.volleyStep).toBe(LEVIATHAN_RESET_STEP);

    // The second wound does not step on: it returns to step 3 again, after its Smoke Blast.
    const second = wound(run, lightningResume + 3);
    const smokeResume = second + LEVIATHAN_SMOKE.nextOrb.orb - LEVIATHAN_SMOKE.nextOrb.wound;
    const afterSmoke = runRecorded(run.engine, smokeResume + 2);
    expect(orbTicks(afterSmoke.played)).toEqual([smokeResume, smokeResume + 2]);
    expect(LEVIATHAN_VOLLEY_STEPS[LEVIATHAN_RESET_STEP]).toMatchObject({ intervalTicks: 2, hitDelayTicks: 4 });
    expect(snapshot(run.engine).state.volleyStep).toBe(LEVIATHAN_RESET_STEP);
  });

  it('keeps a hit from the front capped at 10', () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    run.attack(10, STUN_TILE, 'range');
    runTo(run.engine, 10);
    expect(run.hit(11, 40)).toBe(LEVIATHAN_STUNNED_HIT_CAP);
    expect(runTo(run.engine, 12).get('roar')).toBeUndefined();
  });

  it('resets the attack delay only when a shadow spell starts the stun', () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(8, STUN_TILE, 'magic');
    run.attack(8, STUN_TILE, 'range');
    expect(run.delayResets).toEqual([]);
    run.attack(9, STUN_TILE);
    expect(run.delayResets).toEqual([9]);
    // Ignored: the boss is already stunned.
    run.attack(10, STUN_TILE);
    run.attack(11, WOUND_TILE, 'range');
    expect(run.delayResets).toEqual([9]);
  });

  it('takes no damage from the shadow spell that stuns it, nor counts it toward the 25% reset', () => {
    // Recorded: no hitsplat from any of the 15 stunning casts in the packet logs nor the 151 in the recordings.
    expect(LEVIATHAN_STUN_CAST_SPLATS.reduce((sum, { stunningCasts }) => sum + stunningCasts, 0)).toBe(166);
    expect(LEVIATHAN_STUN_CAST_SPLATS.every(({ splats }) => splats === 0)).toBe(true);
    const run = stunnableRun();
    runTo(run.engine, 9);
    const castTick = 9 - LEVIATHAN_STUN_DELAY_TICKS;
    run.attack(9, STUN_TILE);
    // Its hit lands as the stun takes hold, launched before it, so no cap applies: it is the cast's own rule.
    expect(run.hit(9, 30, 'magic', castTick)).toBe(0);
    expect(Reflect.get(run.encounter, 'damageSinceReset')).toBe(0);
    // A ranged hit launched on the cast tick is a separate attack and lands in full.
    expect(run.hit(9, 30, 'range', castTick)).toBe(30);
  });

  it('lets a ranged attack launch on the tick after a Shadow Rush stun, through the engine', () => {
    const run = stunnableRun(7, new DummyTypeLoader(TEST_CACHE_INFO, ObjType));
    runTo(run.engine, 20, WOUND_TILE);
    run.engine.setEquipment({ weapon: TWISTED_BOW });
    run.engine.setCombatSupplies({ ...createEmptyCombatSupplies(), equippedAmmo: { id: DRAGON_ARROW } });
    const player = (run.engine as unknown as { worldState: { getPlayer(): PlayerActor } }).worldState.getPlayer();
    player.equipmentStats = { ...player.equipmentStats, attackRange: 10, attackSpeed: 5 };
    // The test cache has no staff stats to cast with, so the bow's first launch is presented to the encounter as a
    // Shadow Rush cast: the stun and its reset then run through the engine's own context.
    const started = run.encounter.onPlayerAttackStarted.bind(run.encounter);
    const launches: number[] = [];
    let castTick: number | null = null;
    run.encounter.onPlayerAttackStarted = (info, ctx) => {
      launches.push(info.tick);
      if (castTick === null) {
        castTick = info.tick;
        started({ ...info, attackType: 'magic', attackKind: 'magic_shadow', spellId: 'Shadow Rush' }, ctx);
      } else {
        started(info, ctx);
      }
    };
    run.engine.setAttackTarget(LEVIATHAN_ID);
    runTo(run.engine, 32, () => run.engine.getState().playerPosition);
    expect(castTick).not.toBeNull();
    // Without the reset, the bow's own delay (4 or more ticks) would put the second launch at cast + 4 or later,
    // and after it the weapon's delay applies again.
    expect(launches[0]).toBe(castTick);
    expect(launches[1]).toBe((castTick ?? 0) + 1);
    expect((launches[2] ?? 0) - (launches[1] ?? 0)).toBeGreaterThanOrEqual(4);
  });

  it('doubles a magic hit on the wound', () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    run.attack(10, WOUND_TILE, 'magic');
    runTo(run.engine, 10);
    expect(run.hit(11, 30, 'magic')).toBe(60);
  });

  it('takes only the hit launched by the wound attack for the wound, not an earlier shadow hit still in flight', () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    run.attack(10, WOUND_TILE, 'magic');
    runTo(run.engine, 10);
    // The stun cast's own shadow hit lands after the wound attack began: it deals nothing and leaves the stun.
    expect(run.hit(11, 30, 'magic', 9 - LEVIATHAN_STUN_DELAY_TICKS)).toBe(0);
    // Nor is another magic hit still in flight taken for the wound: it is capped as an ordinary hit.
    expect(run.hit(11, 30, 'magic', 9)).toBe(LEVIATHAN_STUNNED_HIT_CAP);
    expect(snapshot(run.engine).state.stunnedUntilTick).toBeGreaterThan(11);
    // The real wound hit (launched on 10) is doubled and breaks the stun.
    expect(run.hit(11, 30, 'magic', 10)).toBe(60);
  });

  it("does not take a recoil queued on the wound attack's tick for the wound", () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    run.attack(10, WOUND_TILE, 'magic');
    runTo(run.engine, 10);
    expect(run.hit(11, 30, 'typeless', 10)).toBe(LEVIATHAN_STUNNED_HIT_CAP);
    expect(snapshot(run.engine).state.stunnedUntilTick).toBeGreaterThan(11);
    expect(run.hit(11, 30, 'magic', 10)).toBe(60);
  });

  it("does not take a thrall hit launched on the wound attack's tick for the wound, and counts it toward the 25% reset", () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    const thrall = createThrallActor({
      variant: THRALL_VARIANTS.find(({ kind, tier }) => kind === 'ghost' && tier === 'greater')!,
      position: WOUND_TILE,
      tick: run.engine.currentTick,
      durationTicks: 200,
      ownerId: 'player',
    });
    (Reflect.get(run.engine, 'spawnEncounterNpc') as (actor: NpcActor) => void).call(run.engine, thrall);
    (Reflect.get(run.engine, 'thrallSystem') as ThrallSystem).onPlayerAttackStarted(
      LEVIATHAN_ID,
      run.engine.currentTick,
    );
    const launched = () =>
      run.engine.getLastTickEvents().some((event) => event.type === 'attack_started' && event.sourceId === thrall.id);
    do run.engine.advanceTick(START_TILE);
    while (!launched() && run.engine.currentTick < 14);
    expect(launched()).toBe(true);
    const launchTick = run.engine.currentTick;
    run.attack(launchTick, WOUND_TILE, 'magic');
    const thrallHits = () => run.engine.getDamageHistory().filter(({ via }) => via === 'thrall');
    while (thrallHits().length === 0 && run.engine.currentTick < launchTick + 4) run.engine.advanceTick(START_TILE);
    expect(thrallHits()).toHaveLength(1);
    expect(snapshot(run.engine).state.stunnedUntilTick).toBeGreaterThan(run.engine.currentTick);
    expect(thrallHits()[0]!.effectiveDamage).toBeGreaterThan(0);
    expect(Reflect.get(run.encounter, 'damageSinceReset')).toBe(thrallHits()[0]!.effectiveDamage);
    expect(run.hit(run.engine.currentTick, 30, 'magic', launchTick)).toBe(60);
  });

  describe("a thrall, whose hits lower its HP as the player's do", () => {
    /** Spawns a greater thrall that attacks from the current tick. */
    function thrallOn(run: ReturnType<typeof stunnableRun>) {
      const { engine } = run;
      const thrall = createThrallActor({
        variant: THRALL_VARIANTS.find(({ kind, tier }) => kind === 'ghost' && tier === 'greater')!,
        position: WOUND_TILE,
        tick: engine.currentTick,
        durationTicks: 400,
        ownerId: 'player',
      });
      (Reflect.get(engine, 'spawnEncounterNpc') as (actor: NpcActor) => void).call(engine, thrall);
      const system = Reflect.get(engine, 'thrallSystem') as ThrallSystem;
      return {
        hits: () => engine.getDamageHistory().filter(({ via }) => via === 'thrall'),
        /** Advances until the thrall has dealt damage, keeping it in combat. */
        untilDamage(limit = 40) {
          const before = this.hits().filter(({ effectiveDamage }) => effectiveDamage > 0).length;
          const end = engine.currentTick + limit;
          while (engine.currentTick < end) {
            system.onPlayerAttackStarted(LEVIATHAN_ID, engine.currentTick);
            engine.advanceTick(START_TILE);
            const dealt = this.hits().filter(({ effectiveDamage }) => effectiveDamage > 0);
            if (dealt.length > before) return dealt.at(-1)!;
          }
          throw new Error('The thrall dealt no damage');
        },
      };
    }

    it('takes each hit off in full, unstunned, stunned and during a special', () => {
      const run = stunnableRun();
      runTo(run.engine, 6);
      const thrall = thrallOn(run);
      const full = (hit: { hpBefore: number; hpAfter: number; baseDamage: number; effectiveDamage: number }) => {
        expect(hit.effectiveDamage).toBe(hit.baseDamage);
        expect(hit.hpBefore - hit.hpAfter).toBe(hit.baseDamage);
      };
      full(thrall.untilDamage());
      const stunTick = run.engine.currentTick + 3;
      runTo(run.engine, stunTick);
      run.attack(stunTick, STUN_TILE);
      const stunnedHit = thrall.untilDamage(15);
      expect(stunnedHit.tick).toBeLessThan(snapshot(run.engine).state.stunnedUntilTick);
      full(stunnedHit);
      const tick = run.engine.currentTick;
      run.attack(tick, WOUND_TILE, 'range');
      expect(run.hit(tick + 1, 40, 'range', tick)).toBe(40);
      full(thrall.untilDamage());
    });

    it('brings the tornado at 1,350', () => {
      const run = stunnableRun();
      runTo(run.engine, 6);
      run.engine.setBossHp(1351);
      const thrall = thrallOn(run);
      runTo(run.engine, 7);
      expect(run.engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId === TORNADO_NPC_ID)).toHaveLength(0);
      thrall.untilDamage();
      advance(run.engine);
      expect(run.engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId === TORNADO_NPC_ID)).toHaveLength(1);
    });

    it('brings the enrage at 540, unstunned or ending a stun', () => {
      for (const stun of [false, true]) {
        const run = stunnableRun();
        runTo(run.engine, 6);
        run.engine.setBossHp(541);
        const thrall = thrallOn(run);
        runTo(run.engine, 7);
        if (stun) {
          run.attack(run.engine.currentTick + 1, STUN_TILE);
          runTo(run.engine, run.engine.currentTick + 1);
          expect(snapshot(run.engine).state.stunnedUntilTick).toBeGreaterThan(run.engine.currentTick);
        }
        const hit = thrall.untilDamage();
        expect(hit.hpAfter).toBeLessThanOrEqual(ENRAGE_HP);
        expect(snapshot(run.engine).state.stunnedUntilTick).toBeLessThanOrEqual(hit.tick);
        runTo(run.engine, hit.tick + 12);
        expect(snapshot(run.engine).state.enraged).toBe(true);
      }
    });

    it('kills it', () => {
      const run = stunnableRun(7, undefined, 'enrage');
      runTo(run.engine, 6);
      run.engine.setBossHp(1);
      const thrall = thrallOn(run);
      expect(thrall.untilDamage().hpAfter).toBe(0);
      for (let i = 0; i < 12; i++) run.engine.advanceTick(START_TILE);
      expect(run.encounter.getOutcome().phase).toBe('victory');
    });

    it('crumbles every rock 7 ticks after the kill, as recorded, and only then completes the fight', () => {
      const run = stunnableRun(7, undefined, 'enrage');
      runTo(run.engine, 20);
      run.engine.setBossHp(1);
      const thrall = thrallOn(run);
      const kill = thrall.untilDamage().tick;
      runTo(run.engine, kill + 6);
      expect(run.encounter.getOutcome().phase).toBe('resolving');
      const rocks = snapshot(run.engine).visuals.blockers.length;
      expect(rocks).toBeGreaterThan(0);
      runTo(run.engine, kill + 7);
      expect(snapshot(run.engine).visuals.blockers).toEqual([]);
      const crumbles = visuals(run.engine)
        .flatMap(({ graphics }) => graphics)
        .filter(({ spotAnimId }) => spotAnimId === LEVIATHAN_SPOTANIMS.rubbleCrumble);
      expect(crumbles).toHaveLength(rocks);
      expect(run.encounter.getOutcome().phase).toBe('victory');
    });
  });

  it.each([
    [0, 'its lowest'],
    [0.5, 'halfway'],
  ])('rolls a real ranged wound hit twice from 65% of its max, at %s (%s), the plan judging the wound before the launch records it', (roll) => {
    const run = stunnableRun(7, new DummyTypeLoader(TEST_CACHE_INFO, ObjType));
    // Walk to the wound tile, then stun it as if from the stun tile.
    runTo(run.engine, 20, WOUND_TILE);
    expect(run.engine.getState().playerPosition).toEqual(WOUND_TILE);
    run.attack(20, STUN_TILE);
    run.engine.setEquipment({ weapon: TWISTED_BOW });
    run.engine.setCombatSupplies({ ...createEmptyCombatSupplies(), equippedAmmo: { id: DRAGON_ARROW } });
    // The test cache has no item stats: give the bow its range, as the Zuk tests do.
    const player = (run.engine as unknown as { worldState: { getPlayer(): PlayerActor } }).worldState.getPlayer();
    player.equipmentStats = { ...player.equipmentStats, attackRange: 10, attackSpeed: 5 };
    run.engine.setAttackTarget(LEVIATHAN_ID);
    const projection = run.engine.getAdjustedTheoreticalDps();
    // The projection reads the same launch-time rule: certain to land.
    expect(projection?.accuracy).toBeCloseTo(1, 12);
    const maxHit = projection?.maxHit ?? 0;
    expect(maxHit).toBeGreaterThan(0);
    const hpBefore = run.engine.getState().npcs.find(({ id }) => id === LEVIATHAN_ID)?.hp ?? 0;
    // Every combat roll the same: the damage rolls run from the minimum to the max (Recorded, LEVIATHAN_WOUND_HITS), so
    // halfway is above the minimum, where lifting a 0-to-max roll to it would leave it on the minimum.
    const rolls = vi
      .spyOn(run.engine as unknown as { combatRandom: () => number }, 'combatRandom')
      .mockReturnValue(roll);
    let played: Map<string, number[]>;
    try {
      // Standing still, whatever tile the debris has left it on.
      played = runTo(run.engine, 24, () => run.engine.getState().playerPosition);
    } finally {
      rolls.mockRestore();
    }
    const [woundHit] = run.engine
      .getDamageHistory()
      .filter(({ targetId, tick }) => targetId === LEVIATHAN_ID && tick > 20);
    const minimum = Math.floor((maxHit * LEVIATHAN_WOUND_RANGED_MINIMUM_PERCENT) / 100);
    expect(minimum).toBeGreaterThan(Math.floor(0.5 * (maxHit + 1)));
    expect(woundHit?.effectiveDamage).toBe(higherOfTwoRolls(minimum, maxHit, roll));
    // Halfway through the draw, above where one roll from the minimum would land.
    if (roll > 0)
      expect(woundHit?.effectiveDamage).toBeGreaterThan(minimum + Math.floor(roll * (maxHit - minimum + 1)));
    expect(hpBefore - (run.engine.getState().npcs.find(({ id }) => id === LEVIATHAN_ID)?.hp ?? 0)).toBe(
      woundHit?.effectiveDamage,
    );
    // It hit the wound: the stun broke with STUN_01 (`roar`).
    expect(played.get('roar')).toEqual([woundHit?.tick]);
  });

  it('lands a ranged attack started at the wound, rolled twice from 65% of the max hit (open question 6)', () => {
    const run = stunnableRun();
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    const rules = run.encounter.getEngineRules();
    const ctx = (from: Coordinate, tick = 10) =>
      ({ tick, player: { position: from }, world: { getNpc: () => undefined } }) as unknown as EncounterEngineContext;
    const ranged = { style: 'range', targetId: LEVIATHAN_ID } as const;
    const magic = { style: 'magic', targetId: LEVIATHAN_ID } as const;
    expect(rules.playerAttackAlwaysAccurate?.(ranged, ctx(WOUND_TILE))).toBe(true);
    expect(rules.playerDamageRoll?.(ranged, ctx(WOUND_TILE))).toEqual({ minimumPercent: 65, rolls: 2 });
    // From the front, magic (doubled instead), and once the stun is over: unchanged.
    expect(rules.playerAttackAlwaysAccurate?.(ranged, ctx(STUN_TILE))).toBe(false);
    expect(rules.playerDamageRoll?.(ranged, ctx(STUN_TILE))).toBeNull();
    expect(rules.playerAttackAlwaysAccurate?.(magic, ctx(WOUND_TILE))).toBe(false);
    expect(rules.playerDamageRoll?.(magic, ctx(WOUND_TILE))).toBeNull();
    // The wound takes an attack a tick past the stun's end (LEVIATHAN_WOUND_LATE_TICKS), and none after that.
    const stunEnd = 9 + 1 + LEVIATHAN_STUN_TICKS;
    expect(rules.playerAttackAlwaysAccurate?.(ranged, ctx(WOUND_TILE, stunEnd))).toBe(true);
    expect(rules.playerAttackAlwaysAccurate?.(ranged, ctx(WOUND_TILE, stunEnd + 1))).toBe(false);
    expect(rules.playerDamageRoll?.(ranged, ctx(WOUND_TILE, stunEnd + 1))).toBeNull();
    // Only the first attack from behind hits the wound.
    run.attack(10, WOUND_TILE, 'range');
    expect(rules.playerAttackAlwaysAccurate?.(ranged, ctx(WOUND_TILE, 11))).toBe(false);
    expect(rules.playerDamageRoll?.(ranged, ctx(WOUND_TILE, 11))).toBeNull();
  });

  it('resets the volley after 25% damage on the next stun', () => {
    const run = stunnableRun();
    runTo(run.engine, 6);
    expect(run.hit(6, LEVIATHAN_RESET_DAMAGE)).toBe(LEVIATHAN_RESET_DAMAGE);
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    runTo(run.engine, 10);
    const { stunnedUntilTick } = snapshot(run.engine).state;
    runTo(run.engine, stunnedUntilTick - 1);
    expect(snapshot(run.engine).state.volleyStep).toBe(LEVIATHAN_AWAKENED_OPENING_STEP);
    const played = runTo(run.engine, stunnedUntilTick + LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS + 2);
    expect(snapshot(run.engine).state.volleyStep).toBe(LEVIATHAN_RESET_STEP);
    const resume = stunnedUntilTick + LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS;
    expect(orbTicks(played)).toEqual([resume, resume + 2]);
  });

  it.each([
    1, 2,
  ])('keeps a wound attack started %i tick(s) before the stun ends through a 25%% reset there', (early) => {
    const run = stunnableRun();
    runTo(run.engine, 6);
    run.hit(6, LEVIATHAN_RESET_DAMAGE);
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    runTo(run.engine, 10);
    const { stunnedUntilTick } = snapshot(run.engine).state;
    const launch = stunnedUntilTick - early;
    runTo(run.engine, launch);
    run.attack(launch, WOUND_TILE, 'range');
    // The 25% reset comes on the stun's last tick, with the wound attack in flight.
    runTo(run.engine, stunnedUntilTick);
    expect(snapshot(run.engine).state.volleyStep).toBe(LEVIATHAN_RESET_STEP);
    // Its hit lands on the tick after the reset.
    const land = stunnedUntilTick + 1;
    // Uncapped and breaking the stun: the wound's roar on its tick, and the special starts.
    expect(run.hit(land, 40, 'range', launch)).toBe(40);
    expect(runTo(run.engine, land).get('roar')).toEqual([land]);
  });
});

describe('Awakened Leviathan launch tile and beam reach', () => {
  it('lights the recorded tiles in each of its 20 directions, the same on every tick', () => {
    const { directions, checks } = LEVIATHAN_BEAM_SHAPES;
    expect(directions.map(({ bearing }) => bearing)).toEqual(Array.from({ length: 20 }, (_, i) => 9 + 18 * i));
    expect(directions.reduce((sum, { beamTicks }) => sum + beamTicks, 0)).toBe(LEVIATHAN_BEAM_SHAPES.beamTicks);
    const ring = ([x, y]: Coordinate) => Math.max(Math.abs(x - LEVIATHAN_CENTER[0]), Math.abs(y - LEVIATHAN_CENTER[1]));
    for (const { bearing, tiles, reach } of directions) {
      const lit = beamTiles(bearing);
      expect(lit, `${bearing}°`).toHaveLength(tiles);
      expect(new Set(lit.map((tile) => tile.join(','))).size, `${bearing}°`).toBe(tiles);
      expect(Math.max(...lit.map(ring)), `${bearing}°`).toBe(reach);
      // Nearest first, for the graphics' ring delays.
      expect(lit.map(ring), `${bearing}°`).toEqual([...lit.map(ring)].sort((a, b) => a - b));
    }
    for (const { bearing, lit, dark } of checks) {
      for (const tile of lit) expect(beamTiles(bearing), `${bearing}° ${tile}`).toContainEqual(tile);
      for (const tile of dark) expect(beamTiles(bearing), `${bearing}° ${tile}`).not.toContainEqual(tile);
    }
    // Only recorded directions exist.
    expect(() => beamTiles(0)).toThrow(RangeError);
  });

  it('lights the walkable corner tiles, 12.04 tiles out, as every recorded beam towards a corner did', () => {
    const at = (dx: number, dy: number) => (tile: Coordinate) =>
      tile[0] === LEVIATHAN_CENTER[0] + dx && tile[1] === LEVIATHAN_CENTER[1] + dy;
    expect(beamTiles(225).some(at(-9, -8))).toBe(true);
    expect(beamTiles(225).some(at(-8, -9))).toBe(true);
  });

  it('launches from two tiles out towards the player, a 2:1 line breaking as the tornado steps (recorded)', () => {
    const centre: Coordinate = [32, 35];
    // Player offsets from the centre and the recorded launch offsets (2026-12-01 R3, 2026-12-02).
    const cases: [Coordinate, Coordinate][] = [
      [
        [-9, -8],
        [-2, -2],
      ],
      [
        [-3, -7],
        [0, -2],
      ],
      [
        [-7, -3],
        [-2, 0],
      ],
      [
        [-7, 3],
        [-2, 0],
      ],
      [
        [3, 7],
        [0, 2],
      ],
      [
        [-4, 8],
        [0, 2],
      ],
      [
        [-6, -3],
        [-2, 0],
      ],
      [
        [-3, -2],
        [-2, -2],
      ],
    ];
    // R2's spits all came from one tile, the rule's for their targets.
    for (const { from, target } of LEVIATHAN_SMOKE.spits) expect(launchTile(LEVIATHAN_CENTER, target)).toEqual(from);
    // A spit and an orb on a 2:1 line break the tie the same way, as the tornado's step does: the spit at (37, 28) in
    // leviathan-awakened-packet-data-(incomplete-death)-2.txt tick 2754 came from (33, 34), straight south, and the
    // orbs at (28, 26) from (31, 34), diagonally (2026-11-26 21:05 recording).
    expect(launchTile(LEVIATHAN_CENTER, [37, 28])).toEqual([33, 34]);
    expect(launchTile(LEVIATHAN_CENTER, [28, 26])).toEqual([31, 34]);
    for (const target of [
      [37, 28],
      [28, 26],
      [29, 44],
      [41, 32],
    ] as Coordinate[]) {
      const [sx, sy] = tornadoStep(LEVIATHAN_CENTER, target);
      expect(launchTile(LEVIATHAN_CENTER, target)).toEqual([
        LEVIATHAN_CENTER[0] + (sx - LEVIATHAN_CENTER[0]) * 2,
        LEVIATHAN_CENTER[1] + (sy - LEVIATHAN_CENTER[1]) * 2,
      ]);
    }
    for (const [[dx, dy], [ox, oy]] of cases) {
      expect(launchTile(centre, [centre[0] + dx, centre[1] + dy]), `${dx},${dy}`).toEqual([
        centre[0] + ox,
        centre[1] + oy,
      ]);
    }
  });
});

describe('Awakened Leviathan start phase picked mid-fight', () => {
  it('ends a stun, its pending wound and a pending 25% reset, and keeps the special order (Policy)', () => {
    const run = stunnableRun();
    runTo(run.engine, 6);
    expect(run.hit(6, LEVIATHAN_RESET_DAMAGE)).toBe(LEVIATHAN_RESET_DAMAGE);
    runTo(run.engine, 9);
    run.attack(9, STUN_TILE);
    run.attack(10, WOUND_TILE, 'magic');
    runTo(run.engine, 10);
    run.engine.applyBossHpPreset(LEVIATHAN_MAX_HP);
    expect(snapshot(run.engine).state.stunnedUntilTick).toBe(0);
    // No wound: the magic hit is not doubled, and no special starts.
    expect(run.hit(11, 30, 'magic')).toBe(30);
    const played = runTo(run.engine, 14);
    expect(played.get('roar')).toBeUndefined();
    expect(played.get('stunIdle')).toBeUndefined();
    // No 25% reset either: the volley resumes on its own step on the next tick.
    expect(orbTicks(played)[0]).toBe(11);
    expect(snapshot(run.engine).state.volleyStep).toBe(LEVIATHAN_AWAKENED_OPENING_STEP);
  });

  it('keeps the Lightning Barrage and Smoke Blast alternating across a pick (Policy)', () => {
    const run = stunnableRun();
    const first = wound(run, 9);
    runTo(run.engine, first + 5);
    run.engine.applyBossHpPreset(LEVIATHAN_MAX_HP);
    const second = wound(run, first + 8);
    const played = runTo(run.engine, second + 3);
    expect(played.get('spitStart')).toEqual([second + 3]);
    expect(played.get('spinStart')).toBeUndefined();
  });
});

describe('Awakened Leviathan specials', () => {
  /** The fixture's Smoke Blast ticks, relative to its wound. */
  const smoke = (tick: number) => tick - LEVIATHAN_SMOKE.wound;
  const lightning = (tick: number) => tick - LEVIATHAN_LIGHTNING.wound;
  const SEQ_CLIPS: Record<number, string> = {
    10285: 'spinStart',
    10286: 'spinLoop',
    10287: 'spinEnd',
    10288: 'spitStart',
    10289: 'spitLoop',
    10290: 'explosionStart',
  };
  /**
   * The first wound on 11, the volley after it, and the second. `stunnableRun`'s seed 7 draws a Lightning Barrage first,
   * as R2 opened (pinned by the alternation test below), so the first is a Lightning Barrage and the second a Smoke Blast.
   */
  const FIRST_WOUND_STUN = 9;
  const SECOND_WOUND_STUN = 11 + lightning(LEVIATHAN_LIGHTNING.nextOrb) + 3;

  it("alternates Lightning Barrage and Smoke Blast from the seed's first special, as R2 did", () => {
    const run = stunnableRun();
    const specials: string[] = [];
    let stunTick = FIRST_WOUND_STUN;
    for (let i = 0; i < 3; i++) {
      const tick = wound(run, stunTick);
      const played = runTo(run.engine, tick + 3);
      specials.push(
        played.get('spinStart')?.includes(tick + 3) ? 'Lightning' : played.get('spitStart') ? 'Smoke' : '?',
      );
      const resume =
        specials[i] === 'Lightning'
          ? tick + lightning(LEVIATHAN_LIGHTNING.nextOrb)
          : tick + LEVIATHAN_SMOKE.nextOrb.orb - LEVIATHAN_SMOKE.nextOrb.wound;
      stunTick = resume + 1;
    }
    const other = specials[0] === 'Lightning' ? 'Smoke' : 'Lightning';
    expect(specials).toEqual([specials[0], other, specials[0]]);
    // The run's seed draws the first; this describe's tests take seed 7's as R2's Lightning Barrage.
    expect(specials[0], "seed 7's first special").toBe('Lightning');
    expect(specials).toEqual(LEVIATHAN_STUNS.specials.slice(0, 3));
  });

  it('plays the Lightning Barrage clips on the recorded ticks and holds the volleys until 6 ticks after its end', () => {
    const run = stunnableRun();
    const w = wound(run, FIRST_WOUND_STUN);
    const resume = w + lightning(LEVIATHAN_LIGHTNING.nextOrb);
    const played = runTo(run.engine, resume);
    for (const [seq, tick] of Object.entries(LEVIATHAN_LIGHTNING.clips)) {
      // A loop is played again every tick it holds; the recording logs only where each run starts.
      expect(runStarts(played.get(SEQ_CLIPS[Number(seq)])), `clip ${seq}`).toEqual([w + lightning(tick)]);
    }
    // The spin loop holds every tick from its start to the end clip.
    const spin = w + lightning(LEVIATHAN_LIGHTNING.clips[10286]);
    expect(played.get('spinLoop')).toEqual(range(spin, w + lightning(LEVIATHAN_LIGHTNING.clips[10287])));
    expect(resume - (w + lightning(LEVIATHAN_LIGHTNING.clips[10287]))).toBe(6);
    expect(orbTicks(played)).toEqual([resume]);
  });

  it('plays the Smoke Blast clips and graphics on the recorded ticks, and the next volley 8 ticks after its end', () => {
    const run = stunnableRun();
    wound(run, FIRST_WOUND_STUN);
    const w = wound(run, SECOND_WOUND_STUN);
    const resume = w + LEVIATHAN_SMOKE.nextOrb.orb - LEVIATHAN_SMOKE.nextOrb.wound;
    const played = new Map<string, number[]>();
    const graphics: { tick: number; spotAnimId: number }[] = [];
    while (run.engine.currentTick < resume) {
      run.engine.advanceTick(START_TILE);
      const tick = run.engine.currentTick;
      for (const event of visuals(run.engine)) {
        for (const { actorId, clipId } of event.animations) {
          if (actorId === LEVIATHAN_ID) played.set(clipId, [...(played.get(clipId) ?? []), tick]);
        }
        for (const { spotAnimId, target } of event.graphics) {
          // The flash on it during the special, not the next volley's launch.
          if (target.kind === 'attached' && target.actorId === LEVIATHAN_ID && tick < resume) {
            graphics.push({ tick, spotAnimId });
          }
        }
      }
    }
    for (const [seq, tick] of Object.entries(LEVIATHAN_SMOKE.clips)) {
      // A loop is played again every tick it holds; the recording logs only where each run starts.
      expect(runStarts(played.get(SEQ_CLIPS[Number(seq)])), `clip ${seq}`).toEqual([w + smoke(tick)]);
    }
    // The spit loop holds every tick from its start to the explosion clip, as the client's loop repeats.
    const spit = w + smoke(LEVIATHAN_SMOKE.clips[10289]);
    expect(played.get('spitLoop')).toEqual(range(spit, w + smoke(LEVIATHAN_SMOKE.clips[10290])));
    expect(graphics).toEqual([
      { tick: w + smoke(LEVIATHAN_SMOKE.clips[10290]), spotAnimId: 2494 },
      { tick: w + smoke(LEVIATHAN_SMOKE.clips[10287]), spotAnimId: 2505 },
    ]);
    const end = w + smoke(LEVIATHAN_SMOKE.clips[10287]);
    expect(LEVIATHAN_SMOKE.nextOrb.orb - LEVIATHAN_SMOKE.nextOrb.clip10287).toBe(resume - end);
    expect(resume - end).toBe(8);
    expect(orbTicks(played)).toEqual([resume]);
  });

  it("spits ten times from (35, 34) at the player's tile, each landing 2 ticks later", () => {
    const run = stunnableRun();
    wound(run, FIRST_WOUND_STUN);
    const w = wound(run, SECOND_WOUND_STUN);
    // Walk east along y 28, a tile a tick, so each spit has its own tile.
    const walk = (tick: number): Coordinate => [Math.min(26 + (tick - w), 42), 28];
    const spits: { tick: number; from: Coordinate; target: Coordinate; start: number; end: number }[] = [];
    const before = new Map<number, Coordinate>();
    while (run.engine.currentTick < w + 20) {
      before.set(run.engine.currentTick + 1, [...run.engine.getState().playerPosition] as Coordinate);
      run.engine.advanceTick(walk(run.engine.currentTick + 1));
      const tick = run.engine.currentTick;
      for (const event of visuals(run.engine)) {
        for (const cue of event.projectiles.filter(({ spotAnimId }) => spotAnimId === 2472)) {
          if (cue.target.kind !== 'tile') throw new Error('A spit aims at a tile');
          spits.push({
            tick,
            from: [Math.floor(cue.sourcePosition[0]), Math.floor(cue.sourcePosition[1])],
            target: cue.target.position,
            start: cue.startDelayCycles,
            end: cue.endDelayCycles,
          });
        }
      }
    }
    expect(spits.map(({ tick }) => tick)).toEqual(LEVIATHAN_SMOKE.spits.map(({ tick }) => w + smoke(tick)));
    for (const spit of spits) {
      expect(spit).toMatchObject({ from: launchTile(LEVIATHAN_CENTER, spit.target), start: 0, end: 60 });
      // The player's tile as the tick began: the server tile of the tick before.
      expect(spit.target).toEqual(before.get(spit.tick));
    }
    // Each lands 2 ticks later as rubble, once the player has walked on.
    const blockers = snapshot(run.engine).visuals.blockers.map((tile) => tile.join(','));
    for (const { target } of spits) expect(blockers).toContain(target.join(','));
    expect(damageTicks(run.engine, 'Smoke Blast debris')).toEqual([]);
  });

  it('replays the recorded Smoke Blast: rubble on each first landing, and no blast behind it', () => {
    const run = stunnableRun();
    const spitTarget = new Map(LEVIATHAN_SMOKE.spits.map(({ tick, target }) => [smoke(tick), target]));
    let w = Number.POSITIVE_INFINITY;
    // Stand where R2's player stood at the end of each tick: the tile the next tick's spit aims at.
    const path = (tick: number): Coordinate =>
      spitTarget.get(tick + 1 - w) ?? (tick - w >= smoke(91) ? LEVIATHAN_SMOKE.blast.player : [41, 27]);
    wound(run, FIRST_WOUND_STUN, path);
    w = wound(run, SECOND_WOUND_STUN, path);
    const rubble: { tick: number; tile: Coordinate }[] = [];
    const landings: Coordinate[] = [];
    let known = new Set(snapshot(run.engine).visuals.blockers.map((tile) => tile.join(',')));
    const blast = w + smoke(LEVIATHAN_SMOKE.blast.tick);
    while (run.engine.currentTick < blast + 1) {
      // The player reaches each recorded spit tile in time (2 tiles a tick where R2's ran).
      const spit = spitTarget.get(run.engine.currentTick + 1 - w);
      if (spit) expect(run.engine.getState().playerPosition, `before tick ${run.engine.currentTick + 1}`).toEqual(spit);
      run.engine.advanceTick(path(run.engine.currentTick + 1));
      const tick = run.engine.currentTick;
      for (const tile of snapshot(run.engine).visuals.blockers) {
        if (!known.has(tile.join(','))) rubble.push({ tick: tick - w, tile });
      }
      known = new Set(snapshot(run.engine).visuals.blockers.map((tile) => tile.join(',')));
      for (const event of visuals(run.engine)) {
        for (const { spotAnimId, target } of event.graphics) {
          if (spotAnimId === 2473 && target.kind === 'tile') landings.push(target.position);
        }
      }
    }
    expect(rubble).toEqual(LEVIATHAN_SMOKE.rubble.map(({ tick, tile }) => ({ tick: smoke(tick), tile })));
    // The landing graphic shows on the first spit at each tile only.
    expect(landings).toEqual(LEVIATHAN_SMOKE.rubble.map(({ tile }) => tile));
    expect(run.engine.getState().playerPosition).toEqual(LEVIATHAN_SMOKE.blast.player);
    expect(damageTicks(run.engine, 'Smoke Blast')).toEqual([]);
    expect(damageTicks(run.engine, 'Smoke Blast debris')).toEqual([]);
  });

  it('blasts a player in the open, and a spit that lands on the player pushes them off its rubble', () => {
    const run = stunnableRun();
    wound(run, FIRST_WOUND_STUN);
    const w = wound(run, SECOND_WOUND_STUN);
    runTo(run.engine, w + 20);
    const firstSpit = w + smoke(LEVIATHAN_SMOKE.spits[0].tick) + 2;
    expect(damageTicks(run.engine, 'Smoke Blast debris')[0]).toBe(firstSpit);
    expect(damageTicks(run.engine, 'Smoke Blast')).toEqual([w + smoke(LEVIATHAN_SMOKE.blast.tick)]);
    expect(snapshot(run.engine).visuals.blockers).toContainEqual(START_TILE);
    expect(run.engine.getState().playerPosition).not.toEqual(START_TILE);
  });

  it("rolls the blast's wave over the floor as recorded, leaving the tiles rubble shields", () => {
    const open = smokeWaveGraphics(new Set());
    const at = (graphics: typeof open, x: number, y: number) =>
      graphics.find(({ tile }) => tile[0] === x && tile[1] === y);
    // Every platform and rim tile the five recorded blasts drew on, and no others.
    expect(open).toHaveLength(309);
    // Recorded: north of the pool points north (2501), 6 cycles after the blast; the far north-west corner 48.
    expect(at(open, 33, 40)).toMatchObject({ spotAnimId: SMOKE_WAVE_GRAPHICS[6], delayCycles: 6 });
    expect(at(open, 24, 45)).toMatchObject({ spotAnimId: SMOKE_WAVE_GRAPHICS[5], delayCycles: 48 });
    expect(at(open, 42, 36)).toMatchObject({ spotAnimId: SMOKE_WAVE_GRAPHICS[0], delayCycles: 21 });
    expect(at(open, 33, 36)).toBeUndefined();
    // Rubble south of the pool keeps its own graphic and shields the tiles behind it.
    const shielded = smokeWaveGraphics(new Set(['33,30']));
    expect(at(shielded, 33, 30)).toBeDefined();
    expect(at(shielded, 33, 29)).toBeUndefined();
    expect(at(shielded, 33, 31)).toBeDefined();
  });

  it('shields the blast with rubble on the tile line from its centre, not on the player', () => {
    const recorded = new Set(LEVIATHAN_SMOKE.rubble.map(({ tile }) => tile.join(',')));
    expect(blastIsBlocked(LEVIATHAN_SMOKE.blast.player, recorded)).toBe(true);
    expect(blastIsBlocked(LEVIATHAN_SMOKE.blast.player, new Set())).toBe(false);
    expect(blastIsBlocked([41, 31], new Set(['41,31']))).toBe(false);
    // The supercover takes both tiles where the line passes a corner.
    expect(supercoverLine([33, 36], [35, 38])).toEqual([
      [33, 36],
      [34, 36],
      [33, 37],
      [34, 37],
      [35, 37],
      [34, 38],
      [35, 38],
    ]);
    expect(supercoverLine(LEVIATHAN_CENTER, LEVIATHAN_SMOKE.blast.player)).toEqual(
      expect.arrayContaining([
        [41, 31],
        [41, 32],
      ]),
    );
  });

  it('reduces by a third the damage of attacks started from the wound tick through the end clip, wherever they land', () => {
    const run = stunnableRun();
    const w = wound(run, FIRST_WOUND_STUN);
    const end = w + lightning(LEVIATHAN_LIGHTNING.clips[10287]);
    expect(LEVIATHAN_SPECIAL_DAMAGE_MULTIPLIER).toBe(0.67);
    expect(run.hit(w + 2, 100, 'range', w)).toBe(67);
    expect(run.hit(w + 1, 10, 'range', w)).toBe(6);
    // Started by the end clip and landing after it: reduced (Recorded, LEVIATHAN_SPECIAL_END_HITS).
    expect(run.hit(end + 2, 100, 'range', end)).toBe(67);
    expect(run.hit(end + 3, 100, 'range', end + 1)).toBe(100);
  });

  it("fits the recorded hits around a special's end: at most 0.67 of the max hit for shots started by the end clip", () => {
    // Each shot's reduced max is floor(max * 0.67) for the setup it was shot in: 51, 55 or 58 (LEVIATHAN_WOUND_HITS).
    const reducedMax = (maxHit: number) => Math.floor(maxHit * LEVIATHAN_SPECIAL_DAMAGE_MULTIPLIER);
    const started = (by: boolean) =>
      LEVIATHAN_SPECIAL_END_HITS.filter(
        ({ launchOffset, landOffset }) => landOffset > 0 && launchOffset <= 0 === by,
      ).flatMap(({ hits, maxHits }) => hits.map((hit, i) => ({ hit, maxHit: maxHits[i] ?? Number.NaN })));
    for (const { hits, maxHits } of LEVIATHAN_SPECIAL_END_HITS) expect(maxHits).toHaveLength(hits.length);
    const reduced = started(true);
    expect(reduced).toHaveLength(43);
    // Each landed after the end clip, where judging by the landing tick would not reduce it.
    for (const { hit, maxHit } of reduced) expect(hit).toBeLessThanOrEqual(reducedMax(maxHit));
    expect(started(false).filter(({ hit, maxHit }) => hit > reducedMax(maxHit))).toEqual([
      { hit: 68, maxHit: 77 },
      { hit: 74, maxHit: 88 },
    ]);
  });

  it('ignores a stun during a special', () => {
    const run = stunnableRun();
    const w = wound(run, FIRST_WOUND_STUN);
    runTo(run.engine, w + 5);
    const { stunnedUntilTick } = snapshot(run.engine).state;
    run.attack(w + 5, STUN_TILE);
    expect(snapshot(run.engine).state.stunnedUntilTick).toBe(stunnedUntilTick);
    // An attack from behind is no wound: the hit is only reduced.
    run.attack(w + 6, WOUND_TILE, 'range');
    const resume = w + lightning(LEVIATHAN_LIGHTNING.nextOrb);
    const played = runTo(run.engine, resume);
    expect(run.hit(w + 7, 40)).toBe(26);
    expect(played.get('stunIdle')).toBeUndefined();
    expect(played.get('roar')).toBeUndefined();
    expect(played.get('spinEnd')).toEqual([w + lightning(LEVIATHAN_LIGHTNING.clips[10287])]);
    expect(orbTicks(played)).toEqual([resume]);
  });

  it('leaves the attack delay alone for a shadow spell cast during a special', () => {
    const run = stunnableRun();
    const w = wound(run, FIRST_WOUND_STUN);
    runTo(run.engine, w + 5);
    const resets = [...run.delayResets];
    run.attack(w + 5, STUN_TILE);
    expect(run.delayResets).toEqual(resets);
  });

  it('lands no spit and no blast once it dies', () => {
    const run = stunnableRun();
    wound(run, FIRST_WOUND_STUN);
    const w = wound(run, SECOND_WOUND_STUN);
    runTo(run.engine, w + 6);
    expect(damageTicks(run.engine, 'Smoke Blast debris')).toEqual([w + 6]);
    const blockers = snapshot(run.engine).visuals.blockers;
    run.encounter.onNpcDefeated(
      { npcId: LEVIATHAN_ID, tick: run.engine.currentTick },
      { tickEvents: { emit: () => {} } } as never,
      'external-owned',
    );
    // Until the rubble crumbles, 7 ticks after the kill, no spit adds to it.
    runTo(run.engine, w + 12);
    expect(snapshot(run.engine).visuals.blockers).toEqual(blockers);
    runTo(run.engine, w + 20);
    expect(damageTicks(run.engine, 'Smoke Blast debris')).toEqual([w + 6]);
    expect(damageTicks(run.engine, 'Smoke Blast')).toEqual([]);
    expect(snapshot(run.engine).visuals.blockers).toEqual([]);
  });
});

describe('Awakened Leviathan Lightning Barrage', () => {
  const lightning = (tick: number) => tick - LEVIATHAN_LIGHTNING.wound;
  const FIRST_WOUND_STUN = 9;
  const ring = ([x, y]: Coordinate) => Math.max(Math.abs(x - LEVIATHAN_CENTER[0]), Math.abs(y - LEVIATHAN_CENTER[1]));
  const angle = (from: number, to: number) => Math.abs(((to - from + 540) % 360) - 180);
  const recordedPlayer = new Map(LEVIATHAN_LIGHTNING.player.map(({ tick, tile }) => [tick, tile]));
  const burstTicks = LEVIATHAN_LIGHTNING.bursts.map(({ tick }) => tick);

  /** R2's beam bearings, ticks 25-59: each turns towards the player's tile two ticks before. */
  function recordedBearings(): Map<number, number> {
    const bearings = new Map<number, number>();
    let bearing = firstBeamBearing(bearingTo(LEVIATHAN_LIGHTNING.spinFacingTile));
    for (const { tick } of LEVIATHAN_LIGHTNING.beamEnds) {
      if (tick > 25) bearing = turnBeam(bearing, recordedPlayer.get(tick - 2) as Coordinate);
      bearings.set(tick, bearing);
    }
    return bearings;
  }

  it('turns the beam one 18° step a tick towards the player, and holds within half a step', () => {
    expect(LIGHTNING_BEAM_STEP_DEGREES).toBeLessThanOrEqual(22.5);
    const target: Coordinate = [40, 29];
    let bearing = firstBeamBearing(bearingTo([33, 45]));
    expect(bearing).toBe(351);
    const steps: number[] = [];
    for (let i = 0; i < 12; i++) {
      const next = turnBeam(bearing, target);
      steps.push(angle(bearing, next));
      bearing = next;
    }
    for (const step of steps) expect([0, LIGHTNING_BEAM_STEP_DEGREES]).toContain(step);
    // It converges on a player who stands still, then holds there.
    expect(angle(bearing, bearingTo(target))).toBeLessThan(LIGHTNING_BEAM_STEP_DEGREES / 2);
    expect(steps.slice(-4)).toEqual([0, 0, 0, 0]);
  });

  it('starts the beam from where it faced at its spin start, as every recorded barrage did', () => {
    for (const { facingTile, firstBearing } of LEVIATHAN_LIGHTNING.firstBeams) {
      expect(firstBeamBearing(bearingTo(facingTile)), `facing ${facingTile}`).toBe(firstBearing);
    }
  });

  it('throws 1 to 14 orbs a burst, as often as the 709 recorded bursts did, each on a different tile', () => {
    // Recorded sizes 1-14 (`ORB_BURST_SIZE_WEIGHTS`): 26, 49, 87, 98, 106, 89, 62, 52, 57, 37, 22, 13, 6, 5.
    expect(ORB_BURST_SIZE_WEIGHTS.reduce((sum, weight) => sum + weight, 0)).toBe(709);
    const random = mulberry32(3);
    const draws = 20000;
    const sizes = new Array<number>(ORB_BURST_SIZE_WEIGHTS.length).fill(0);
    for (let i = 0; i < draws; i++) {
      const burst = drawOrbBurst(random);
      expect(new Set(burst.map(({ tile }) => tile.join(','))).size).toBe(burst.length);
      sizes[burst.length - 1] += 1;
    }
    // Seeded, so exact; within a percentage point of the recorded share for every size.
    ORB_BURST_SIZE_WEIGHTS.forEach((weight, i) => {
      expect(Math.abs(sizes[i] / draws - weight / 709), `${i + 1} orbs`).toBeLessThan(0.01);
    });
  });

  it("follows R2's first barrage: the far end on every tick, and an orb burst on every beam tick on a spoke", () => {
    const bearings = recordedBearings();
    let previous: number | null = null;
    const bursts: number[] = [];
    for (const { tick, tile } of LEVIATHAN_LIGHTNING.beamEnds) {
      const bearing = bearings.get(tick) as number;
      if (previous !== null) expect(angle(previous, bearing)).toBeLessThanOrEqual(LIGHTNING_BEAM_STEP_DEGREES);
      if (isBeamSpoke(bearing)) bursts.push(tick);
      previous = bearing;
      const tiles = beamTiles(bearing);
      // The recorded far end is one of its tiles.
      expect(tiles, `tick ${tick}`).toContainEqual(tile);
      // The recorded beam reaches as far on every tick, burst ticks included.
      const reach = Math.max(...tiles.map(ring));
      expect(reach, `tick ${tick}`).toBe(ring(tile));
    }
    expect(bursts).toEqual(burstTicks);
  });

  /**
   * The tile pack's lightning route on each side (Crecket's pack and every recorded barrage, 2026-11-30 and
   * 2026-12-01): stun from the "p" tile, hit the wound from the yellow tile two along, step to the black corner
   * beside the "p", then run the side between its two black corners, standing `hold` ticks at each to attack.
   */
  const LIGHTNING_ROUTES: Record<string, { p: Coordinate; yellow: Coordinate; near: Coordinate; far: Coordinate }> = {
    north: { p: [36, 41], yellow: [34, 41], near: [37, 41], far: [29, 41] },
    west: { p: [28, 39], yellow: [28, 37], near: [28, 40], far: [28, 32] },
    south: { p: [30, 31], yellow: [32, 31], near: [29, 31], far: [37, 31] },
    east: { p: [38, 33], yellow: [38, 35], near: [38, 32], far: [38, 40] },
  };

  function runLightningRoute(side: keyof typeof LIGHTNING_ROUTES, hold: number, seed = 7): number[] {
    const { p, yellow, near, far } = LIGHTNING_ROUTES[side];
    const run = stunnableRun(seed);
    let w = Number.POSITIVE_INFINITY;
    const legTicks = Math.ceil(Math.max(Math.abs(near[0] - far[0]), Math.abs(near[1] - far[1])) / 2);
    const path = (tick: number): Coordinate => {
      if (tick < FIRST_WOUND_STUN) return p;
      const offset = tick - w;
      if (offset <= 4) return yellow;
      // Recorded: on W + 5 the player steps to the near corner and leaves it on W + 9, then shuttles: a leg of
      // running and `hold` more ticks standing at each corner.
      if (offset <= 8) return near;
      const phase = (offset - 9) % (2 * (legTicks + hold));
      return phase < legTicks + hold ? far : near;
    };
    w = wound(run, FIRST_WOUND_STUN, path);
    runTo(run.engine, w + LIGHTNING_LAST_BEAM_OFFSET + 8, path);
    return [...damageTicks(run.engine, 'Lightning Barrage'), ...damageTicks(run.engine, 'Lightning Barrage orb')].map(
      (tick) => tick - w,
    );
  }

  for (const side of Object.keys(LIGHTNING_ROUTES) as (keyof typeof LIGHTNING_ROUTES)[]) {
    it(`never hits a player running the ${side} side's corner route in the recorded rhythm`, () => {
      // Recorded: one tick standing at each corner, room for one attack.
      for (const seed of [1, 7, 42, 99]) expect(runLightningRoute(side, 1, seed), `seed ${seed}`).toEqual([]);
      // Standing a tick longer lets the beam catch up.
      expect(runLightningRoute(side, 2)).not.toEqual([]);
    });
  }

  /** Runs R2's first barrage in the engine: the player stands where R2's faced the spin, then holds R2's tiles. */
  function replayFirstBarrage(seed = 7) {
    const run = stunnableRun(seed);
    let w = Number.POSITIVE_INFINITY;
    const path = (tick: number): Coordinate =>
      recordedPlayer.get(tick - w + LEVIATHAN_LIGHTNING.wound) ?? LEVIATHAN_LIGHTNING.spinFacingTile;
    w = wound(run, FIRST_WOUND_STUN, path);
    const beams = new Map<number, { tile: Coordinate; delayCycles: number }[]>();
    const charges: number[] = [];
    const orbs: { tick: number; tile: Coordinate; start: number; end: number }[] = [];
    const markers: { tick: number; tile: Coordinate; delayCycles: number }[] = [];
    const landings: { tick: number; tile: Coordinate }[] = [];
    const before = new Map<number, Coordinate>();
    while (run.engine.currentTick < w + lightning(LEVIATHAN_LIGHTNING.nextOrb)) {
      before.set(run.engine.currentTick + 1, [...run.engine.getState().playerPosition] as Coordinate);
      run.engine.advanceTick(path(run.engine.currentTick + 1));
      const tick = run.engine.currentTick;
      for (const event of visuals(run.engine)) {
        for (const graphic of event.graphics) {
          if (graphic.spotAnimId === 2493 && graphic.target.kind === 'attached') charges.push(tick);
          if (graphic.target.kind !== 'tile') continue;
          const tile = graphic.target.position;
          if (graphic.spotAnimId === 2503)
            beams.set(tick, [...(beams.get(tick) ?? []), { tile, delayCycles: graphic.delayCycles }]);
          if (graphic.spotAnimId === 1446) markers.push({ tick, tile, delayCycles: graphic.delayCycles });
          if (graphic.spotAnimId === 2504) landings.push({ tick, tile });
        }
        for (const cue of event.projectiles.filter(({ spotAnimId }) => spotAnimId === 2506)) {
          if (cue.target.kind !== 'tile') throw new Error('An orb aims at a tile');
          const { source, ...shape } = LEVIATHAN_LIGHTNING.orbProjectile;
          expect(cue).toMatchObject(shape);
          expect([Math.floor(cue.sourcePosition[0]), Math.floor(cue.sourcePosition[1])]).toEqual(source);
          orbs.push({ tick, tile: cue.target.position, start: cue.startDelayCycles, end: cue.endDelayCycles });
        }
      }
    }
    return { run, w, beams, charges, orbs, markers, landings, before };
  }

  it("replays R2's first barrage in the engine: beam, charge graphic and orb bursts on the recorded ticks", () => {
    const { run, w, beams, charges, orbs, markers, landings, before } = replayFirstBarrage();
    const rel = (tick: number) => tick - w + LEVIATHAN_LIGHTNING.wound;
    // The player stood where R2's did.
    for (const [tick, tile] of before) {
      const recorded = recordedPlayer.get(rel(tick) - 1);
      if (recorded) expect(tile, `before tick ${rel(tick)}`).toEqual(recorded);
    }
    const [firstBeam, lastBeam] = LEVIATHAN_LIGHTNING.beamSpotanimTicks;
    expect([...beams.keys()].map(rel)).toEqual(LEVIATHAN_LIGHTNING.beamEnds.map(({ tick }) => tick));
    expect(charges.map(rel)).toEqual(Array.from({ length: lastBeam - firstBeam + 1 }, (_, i) => firstBeam + i));
    const bearings = recordedBearings();
    for (const [tick, tiles] of beams) {
      expect(tiles.map(({ tile }) => tile.join(',')).sort()).toEqual(
        beamTiles(bearings.get(rel(tick)) as number)
          .map((tile) => tile.join(','))
          .sort(),
      );
      // Recorded: 2 cycles per ring out from the centre.
      for (const { tile, delayCycles } of tiles) expect(delayCycles).toBe(2 * ring(tile));
    }
    // R2's player ran clear of it all along.
    expect(damageTicks(run.engine, 'Lightning Barrage')).toEqual([]);
    expect([...new Set(orbs.map(({ tick }) => rel(tick)))]).toEqual(burstTicks);
    const orbTiles = new Set(LEVIATHAN_LIGHTNING.orbTiles.map((tile) => tile.join(',')));
    for (const burst of burstTicks) {
      const fired = orbs.filter(({ tick }) => rel(tick) === burst);
      expect(fired.length).toBeGreaterThanOrEqual(1);
      expect(fired.length).toBeLessThanOrEqual(ORB_BURST_SIZE_WEIGHTS.length);
      expect(new Set(fired.map(({ tile }) => tile.join(','))).size).toBe(fired.length);
    }
    for (const orb of orbs) {
      expect(orbTiles).toContain(orb.tile.join(','));
      expect(isBiteTile(orb.tile)).toBe(false);
      const flight = LEVIATHAN_LIGHTNING.orbFlights.find(({ endCycles }) => endCycles === orb.end);
      expect(flight, `orb ${orb.tile}`).toBeDefined();
      if (!flight) continue;
      expect(orb.start).toBe(flight.startCycles);
      expect(markers).toContainEqual({ tick: orb.tick, tile: orb.tile, delayCycles: flight.markerDelayCycles });
      expect(landings).toContainEqual({ tick: orb.tick + flight.ticks, tile: orb.tile });
    }
    expect(markers).toHaveLength(orbs.length);
    expect(landings).toHaveLength(orbs.length);
    expect(LIGHTNING_ORB_TILES).toEqual(LEVIATHAN_LIGHTNING.orbTiles);
  });

  it('hits a player on a beam tile as the tick begins, and not one off it', () => {
    const run = stunnableRun();
    const w = wound(run, FIRST_WOUND_STUN);
    // Stand still south of the pool, then run back and forth along y 28, so the beam both catches and misses.
    const path = (tick: number): Coordinate =>
      tick - w < 20 ? START_TILE : (tick - w - 20) % 10 < 5 ? [41, 28] : [25, 28];
    const results: boolean[] = [];
    while (run.engine.currentTick < w + 42) {
      const start = [...run.engine.getState().playerPosition].join(',');
      run.engine.advanceTick(path(run.engine.currentTick + 1));
      const tick = run.engine.currentTick;
      const tiles = visuals(run.engine).flatMap(({ graphics }) =>
        graphics.flatMap(({ spotAnimId, target }) =>
          spotAnimId === 2503 && target.kind === 'tile' ? [target.position.join(',')] : [],
        ),
      );
      const hit = damageTicks(run.engine, 'Lightning Barrage').includes(tick);
      if (tick < w + 7 || tick > w + 41) expect(hit).toBe(false);
      else {
        expect(hit, `tick ${tick - w}`).toBe(tiles.includes(start));
        results.push(hit);
      }
    }
    expect(results).toHaveLength(35);
    // A player standing still is hit on every tick until they run.
    expect(results.slice(0, 13).every(Boolean)).toBe(true);
    expect(results).toContain(false);
    // Each hit 18 to 22, as every recorded beam hit was (LEVIATHAN_BEAM_HITS).
    expect(Math.min(...LEVIATHAN_BEAM_HITS)).toBe(18);
    expect(Math.max(...LEVIATHAN_BEAM_HITS)).toBe(22);
    const beamHits = run.engine
      .getState()
      .damageHistory.filter(({ source }) => source === 'Lightning Barrage')
      .map(({ baseDamage }) => baseDamage);
    expect(beamHits.length).toBeGreaterThan(10);
    for (const damage of beamHits) expect(damage).toBeGreaterThanOrEqual(18);
    for (const damage of beamHits) expect(damage).toBeLessThanOrEqual(22);
  });

  it('throws an orb burst on every beam tick on a spoke, a hold on one included, and on no other', () => {
    // South-east, where the beam turns onto the 153° spoke and holds there.
    const tile: Coordinate = [37, 30];
    const run = stunnableRun();
    const w = wound(run, FIRST_WOUND_STUN, tile);
    const bearingOf = (tiles: string[]) =>
      Array.from({ length: 20 }, (_, step) => 9 + step * LIGHTNING_BEAM_STEP_DEGREES).find(
        (bearing) =>
          beamTiles(bearing).length === tiles.length && beamTiles(bearing).every((t) => tiles.includes(t.join(','))),
      );
    const ticks: { bearing: number | undefined; burst: boolean }[] = [];
    while (run.engine.currentTick < w + 41) {
      run.engine.advanceTick(tile);
      const events = visuals(run.engine);
      const tiles = events.flatMap(({ graphics }) =>
        graphics.flatMap(({ spotAnimId, target }) =>
          spotAnimId === 2503 && target.kind === 'tile' ? [target.position.join(',')] : [],
        ),
      );
      if (tiles.length === 0) continue;
      const burst = events.some(({ projectiles }) => projectiles.some(({ spotAnimId }) => spotAnimId === 2506));
      ticks.push({ bearing: bearingOf(tiles), burst });
    }
    expect(ticks).toHaveLength(35);
    for (const { bearing, burst } of ticks) expect(burst).toBe(isBeamSpoke(bearing as number));
    const holds = ticks.filter(
      ({ bearing }, i) => i > 0 && bearing === ticks[i - 1].bearing && isBeamSpoke(bearing as number),
    );
    expect(holds.length).toBeGreaterThan(0);
  });

  it('hits a player on the tile an orb lands on, 4 to 6 ticks after it launched', () => {
    // South-east, where the beam turns onto a spoke on W + 8 and holds there, a burst on each of those ticks.
    const tile: Coordinate = [37, 30];
    let checked = 0;
    for (let seed = 1; seed <= 60 && checked === 0; seed++) {
      const run = stunnableRun(seed);
      const w = wound(run, FIRST_WOUND_STUN, tile);
      const launches: { tick: number; end: number }[] = [];
      while (run.engine.currentTick < w + 20) {
        run.engine.advanceTick(tile);
        for (const event of visuals(run.engine)) {
          for (const cue of event.projectiles) {
            if (
              cue.spotAnimId === 2506 &&
              cue.target.kind === 'tile' &&
              cue.target.position.join(',') === tile.join(',')
            ) {
              launches.push({ tick: run.engine.currentTick, end: cue.endDelayCycles });
            }
          }
        }
      }
      const lands = [...new Set(launches.map(({ tick, end }) => tick + end / 30))]
        .filter((land) => land <= run.engine.currentTick)
        .sort((a, b) => a - b);
      expect(damageTicks(run.engine, 'Lightning Barrage orb')).toEqual(lands);
      for (const { tick } of launches) expect(tick).toBeGreaterThanOrEqual(w + 8);
      checked = lands.length;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('stops the beam and drops the orbs in flight once it dies', () => {
    // South-east, where the beam turns onto a spoke on W + 8 and orbs launch.
    const tile: Coordinate = [37, 30];
    const run = stunnableRun();
    const w = wound(run, FIRST_WOUND_STUN, tile);
    let launched = 0;
    while (run.engine.currentTick < w + 9) {
      run.engine.advanceTick(tile);
      for (const event of visuals(run.engine))
        launched += event.projectiles.filter(({ spotAnimId }) => spotAnimId === 2506).length;
    }
    expect(launched).toBeGreaterThan(0);
    const hits = damageTicks(run.engine, 'Lightning Barrage');
    run.encounter.onNpcDefeated(
      { npcId: LEVIATHAN_ID, tick: run.engine.currentTick },
      { tickEvents: { emit: () => {} } } as never,
      'external-owned',
    );
    const lightningIds = [2493, 2503, 2504, 1446, 2506];
    const after: number[] = [];
    while (run.engine.currentTick < w + 48) {
      run.engine.advanceTick(tile);
      for (const event of visuals(run.engine)) {
        if ([...event.graphics, ...event.projectiles].some(({ spotAnimId }) => lightningIds.includes(spotAnimId))) {
          after.push(run.engine.currentTick);
        }
      }
    }
    expect(after).toEqual([]);
    expect(damageTicks(run.engine, 'Lightning Barrage')).toEqual(hits);
    expect(damageTicks(run.engine, 'Lightning Barrage orb')).toEqual([]);
  });
});

describe('Awakened Leviathan tornado', () => {
  /** Where it rises under the default run's seed, and its steps from there to them. */
  const SPAWN = tornadoSpawnTile(7);
  const REACH = Math.max(Math.abs(SPAWN[0] - START_TILE[0]), Math.abs(SPAWN[1] - START_TILE[1]));

  it('rises on each recorded spawn tile for some seed, and on no other', () => {
    const recorded = LEVIATHAN_TORNADO_SPAWNS.map(({ tile }) => tile.join(',')).sort();
    // No recorded spawn tile came twice.
    expect(new Set(recorded).size).toBe(recorded.length);
    expect(TORNADO_SPAWN_TILES.map((tile) => tile.join(',')).sort()).toEqual(recorded);
    const tiles = new Set(Array.from({ length: 200 }, (_, seed) => tornadoSpawnTile(seed).join(',')));
    expect([...tiles].sort()).toEqual(recorded);
  });

  const tornadoes = (engine: SimulationEngine) =>
    engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId === TORNADO_NPC_ID);
  const tornadoTile = (engine: SimulationEngine) => tornadoes(engine)[0]?.position;

  /** Advances one tick at a time to `endTick`, the player holding `target`, until the tornado is up. */
  function runToSpawn(engine: SimulationEngine, endTick: number, target: Coordinate = START_TILE): number {
    while (engine.currentTick < endTick) {
      advance(engine, target);
      if (tornadoes(engine).length > 0) return engine.currentTick;
    }
    throw new Error('No tornado');
  }

  it("steps one tile towards the player on every recorded move of R2's tornado", () => {
    expect(tornadoStep([34, 41], [25, 40])).toEqual([33, 41]);
    expect(tornadoStep([35, 40], [38, 34])).toEqual([35, 39]);
    expect(tornadoStep([28, 41], [24, 43])).toEqual([27, 42]);
    expect(tornadoStep([42, 39], [42, 39])).toEqual([42, 39]);
    const { path, player, spawnTick, contact } = LEVIATHAN_TORNADO;
    expect(path[0]).toEqual(TORNADO_SPAWN_TILES[0]);
    for (let i = 1; i < path.length; i++) {
      const tick = spawnTick + i;
      // It holds its tile through the pause after the contact.
      if (tick > contact.tick && tick <= contact.stationaryUntil) continue;
      expect(tornadoStep(path[i - 1], player[i]), `tick ${tick}`).toEqual(path[i]);
    }
  });

  it('holds its tile where its step would leave the platform and pool for the lake, as recorded', () => {
    const { tornado, player } = LEVIATHAN_TORNADO_EDGE_HOLD;
    // P1 6967: the step's diagonal (22, 37) is lake; it held on (23, 38) rather than step straight to (23, 37).
    expect(tornadoStep(tornado, player)).toEqual(tornado);
    // It still crosses the pool, its rim and the boss.
    expect(tornadoStep([28, 36], [38, 36])).toEqual([29, 36]);
    expect(tornadoStep([29, 36], [38, 36])).toEqual([30, 36]);
    // Through the engine: a tornado on (23, 38) holds there while the player stands on (22, 36).
    const engine = createRun('opening', 7, [22, 36]);
    engine.applyBossHpPreset(TORNADO_SPAWN_HP);
    advance(engine, [22, 36]);
    const actor = (engine as unknown as { worldState: { getNpc(id: string): NpcActor | undefined } }).worldState.getNpc(
      TORNADO_ID,
    )!;
    actor.position = [...tornado];
    for (let i = 0; i < 3; i++) {
      advance(engine, [22, 36]);
      expect(tornadoTile(engine)).toEqual(tornado);
    }
  });

  /**
   * The tile pack's side-tile dodge, as R2 ran it on the west side (ticks 1555-1590): down the outer column through the
   * two black side tiles, two forward and two to the side of each corner, and back up the inner column, a tick standing
   * at each corner. Rotated to the other sides.
   */
  const WEST_LOOP: readonly Coordinate[] = [
    [28, 40],
    [28, 40],
    [26, 38],
    [26, 36],
    [26, 34],
    [28, 32],
    [28, 32],
    [28, 34],
    [28, 36],
    [28, 38],
  ];
  const SIDE_LOOPS: Record<string, readonly Coordinate[]> = {
    west: WEST_LOOP,
    // Turned about the pool's centre (33, 36): each side's corners and side tiles as in the pack.
    east: WEST_LOOP.map(([x, y]) => [66 - x, 72 - y] as Coordinate),
    north: WEST_LOOP.map(([x, y]) => [33 + (y - 36), 36 + (33 - x)] as Coordinate),
    south: WEST_LOOP.map(([x, y]) => [33 - (y - 36), 36 - (33 - x)] as Coordinate),
  };

  for (const [side, loop] of Object.entries(SIDE_LOOPS)) {
    it(`never catches a player running the ${side} side-tile loop`, () => {
      const blocked = (tile: Coordinate) => !platformTiles().has(tile.join(','));
      expect(loop.filter(blocked), 'every loop tile is on the platform').toEqual([]);
      // The roars' rubble would wall the loop off: this checks the chase alone, so no debris falls.
      // From R2's spawn tile, where R2 ran it. The loop starts as the tornado rises, at a fixed point, so from some other
      // recorded spawn tiles the tornado meets it on its way in: a player would time their start.
      const seed = Array.from({ length: 50 }, (_, candidate) => candidate).find(
        (candidate) => tornadoSpawnTile(candidate).join(',') === LEVIATHAN_TORNADO.path[0].join(','),
      );
      if (seed === undefined) throw new Error("No seed with R2's spawn");
      const encounter = new LeviathanEncounter(seed);
      withPrivate<{ dropDebris: () => [] }>(encounter, 'dropDebris').dropDebris = () => [];
      const engine = new SimulationEngine({
        encounter,
        mechanics: { [LEVIATHAN_START_PHASE_KEY]: 'opening', infiniteHealth: true },
        startPos: START_TILE,
        combatSeed: 42,
      });
      runTo(engine, 5, loop[0]);
      engine.setBossHp(TORNADO_SPAWN_HP);
      const spawn = runToSpawn(engine, 10, loop[0]);
      const at = (tick: number) => loop[(tick - spawn) % loop.length];
      runTo(engine, spawn + 120, at);
      expect(engine.getState().playerPosition).toEqual(at(engine.currentTick));
      expect(damageTicks(engine, TORNADO_DAMAGE_SOURCE).map((t) => t - spawn)).toEqual([]);
    });
  }

  it('spawns once, the first tick its HP is at or below 1,350', () => {
    const engine = createRun();
    runTo(engine, 5);
    engine.setBossHp(TORNADO_SPAWN_HP + 1);
    runTo(engine, 7);
    expect(tornadoes(engine)).toEqual([]);
    engine.setBossHp(TORNADO_SPAWN_HP);
    engine.advanceTick(START_TILE);
    const [tornado] = tornadoes(engine);
    expect(tornado).toMatchObject({ position: SPAWN, spawnTick: 8, untargetable: true, size: 1 });
    expect(TORNADO_NPC_ID).toBe(12222);
    engine.setBossHp(TORNADO_SPAWN_HP - 100);
    runTo(engine, 20);
    expect(tornadoes(engine)).toHaveLength(1);
  });

  it('spawns before the enrage when one hit takes it from above 1,350 to below 540', () => {
    const engine = createRun();
    runTo(engine, 5);
    engine.setBossHp(ENRAGE_HP - 40);
    const spawnTick = runToSpawn(engine, 10);
    const enragedOn = (() => {
      while (engine.currentTick < 20) {
        if (snapshot(engine).state.enraged) return engine.currentTick;
        engine.advanceTick(START_TILE);
      }
      return Number.POSITIVE_INFINITY;
    })();
    expect(spawnTick).toBeLessThanOrEqual(enragedOn);
    expect(tornadoes(engine)).toHaveLength(1);
  });

  it('is up from the first tick of a run started at the enrage (Policy: 540 is below 1,350)', () => {
    const engine = createRun('enrage');
    expect(runToSpawn(engine, 1)).toBe(1);
  });

  it('moves one tile per tick towards a stationary player, ignoring the pool and the debris', () => {
    const engine = createRun();
    runTo(engine, 2);
    engine.setBossHp(TORNADO_SPAWN_HP);
    const spawnTick = runToSpawn(engine, 4);
    let expected: Coordinate = [...SPAWN];
    // Its path to the start tile crosses the pool.
    for (let tick = spawnTick + 1; tick <= spawnTick + REACH; tick++) {
      engine.advanceTick(START_TILE);
      expected = tornadoStep(expected, START_TILE);
      expect(tornadoTile(engine), `tick ${tick}`).toEqual(expected);
    }
    expect(expected).toEqual(START_TILE);
  });

  it('hits for 40-50 the tick after it reaches the player, then stands still for 7 ticks', () => {
    const engine = createRun();
    runTo(engine, 2);
    engine.setBossHp(TORNADO_SPAWN_HP);
    const spawnTick = runToSpawn(engine, 4);
    // Contact on its REACH-th move.
    const contactTick = spawnTick + REACH;
    runTo(engine, contactTick);
    expect(tornadoTile(engine)).toEqual(START_TILE);
    expect(damageTicks(engine, TORNADO_DAMAGE_SOURCE)).toEqual([]);
    // The player walks off at once; the hit still lands, and the tornado holds its tile.
    const away: Coordinate = [START_TILE[0] + 4, START_TILE[1]];
    runTo(engine, contactTick + 1, away);
    const [hit] = engine.getState().damageHistory.filter(({ source }) => source === TORNADO_DAMAGE_SOURCE);
    expect(hit?.tick).toBe(contactTick + 1);
    expect(hit?.attackType).toBe('typeless');
    expect(hit?.baseDamage).toBeGreaterThanOrEqual(TORNADO_CONTACT_DAMAGE[0]);
    expect(hit?.baseDamage).toBeLessThanOrEqual(TORNADO_CONTACT_DAMAGE[1]);
    // Recorded: contact on 371, the hit on 372, still through 378 (`LEVIATHAN_TORNADO`).
    const { contact } = LEVIATHAN_TORNADO;
    expect(contact.stationaryUntil - contact.tick).toBe(TORNADO_PAUSE_TICKS);
    expect(contact.damage).toBeGreaterThanOrEqual(TORNADO_CONTACT_DAMAGE[0]);
    expect(contact.damage).toBeLessThanOrEqual(TORNADO_CONTACT_DAMAGE[1]);
    // It vanishes with its hit, riding on the player as graphic 2507, until it moves on.
    expect(tornadoes(engine)[0]?.hidden).toBe(true);
    for (let tick = contactTick + 2; tick <= contactTick + TORNADO_PAUSE_TICKS; tick++) {
      engine.advanceTick(away);
      expect(tornadoTile(engine), `tick ${tick}`).toEqual(START_TILE);
      expect(tornadoes(engine)[0]?.hidden, `tick ${tick}`).toBe(true);
    }
    engine.advanceTick(away);
    expect(tornadoes(engine)[0]?.hidden).toBeFalsy();
    expect(tornadoTile(engine)).toEqual([START_TILE[0] + 1, START_TILE[1]]);
    expect(damageTicks(engine, TORNADO_DAMAGE_SOURCE)).toEqual([contactTick + 1]);
  });

  it('catches a player who ends its spawn tick on its tile, as recorded', () => {
    const { spawnTick, hitTick, hit, stillThrough, tile, playerFrom } = LEVIATHAN_TORNADO_SPAWN_CONTACT;
    expect(tile).not.toEqual(playerFrom);
    expect(hitTick).toBe(spawnTick + 1);
    expect(stillThrough - spawnTick).toBe(TORNADO_PAUSE_TICKS);
    expect(hit).toBeGreaterThanOrEqual(TORNADO_CONTACT_DAMAGE[0]);
    expect(hit).toBeLessThanOrEqual(TORNADO_CONTACT_DAMAGE[1]);
    const engine = createRun('opening', 7, SPAWN);
    runTo(engine, 2, SPAWN);
    engine.setBossHp(TORNADO_SPAWN_HP);
    const spawned = runToSpawn(engine, 4, SPAWN);
    expect(tornadoTile(engine)).toEqual(SPAWN);
    const away: Coordinate = [SPAWN[0], SPAWN[1] - 3];
    runTo(engine, spawned + TORNADO_PAUSE_TICKS, away);
    expect(damageTicks(engine, TORNADO_DAMAGE_SOURCE)).toEqual([spawned + 1]);
    expect(tornadoTile(engine)).toEqual(SPAWN);
    runTo(engine, spawned + TORNADO_PAUSE_TICKS + 1, away);
    expect(tornadoTile(engine)).not.toEqual(SPAWN);
  });

  it('never catches a player who keeps moving, though it steps onto the tile they just left, as in R2', () => {
    const engine = createRun();
    runTo(engine, 2);
    engine.setBossHp(TORNADO_SPAWN_HP);
    const spawnTick = runToSpawn(engine, 4);
    // A tile short of contact, then the player keeps running back and forth along the platform's south row.
    runTo(engine, spawnTick + REACH - 1);
    expect(Math.max(...tornadoTile(engine).map((v, i) => Math.abs(v - START_TILE[i])))).toBe(1);
    const shuttle = (tick: number): Coordinate => [START_TILE[0] + (tick % 2 === 0 ? 4 : -4), START_TILE[1]];
    runTo(engine, spawnTick + REACH, shuttle);
    expect(tornadoTile(engine)).toEqual(START_TILE);
    expect(engine.getState().playerPosition).not.toEqual(START_TILE);
    runTo(engine, spawnTick + 30, shuttle);
    expect(damageTicks(engine, TORNADO_DAMAGE_SOURCE)).toEqual([]);
  });

  it('hits again after the pause a player who stays on its tile (Policy)', () => {
    const engine = createRun();
    runTo(engine, 2);
    engine.setBossHp(TORNADO_SPAWN_HP);
    const contactTick = runToSpawn(engine, 4) + REACH;
    runTo(engine, contactTick + TORNADO_PAUSE_TICKS + 2);
    expect(damageTicks(engine, TORNADO_DAMAGE_SOURCE)).toEqual([
      contactTick + 1,
      contactTick + TORNADO_PAUSE_TICKS + 2,
    ]);
  });

  it('despawns when it dies and when the run resets', () => {
    const engine = createRun();
    runTo(engine, 2);
    engine.setBossHp(TORNADO_SPAWN_HP);
    runToSpawn(engine, 4);
    engine.setBossHp(0);
    runTo(engine, engine.currentTick + 1);
    expect(tornadoes(engine)).toEqual([]);

    const again = createRun();
    runTo(again, 2);
    again.setBossHp(TORNADO_SPAWN_HP);
    runToSpawn(again, 4);
    again.reset(START_TILE);
    expect(tornadoes(again)).toEqual([]);
    runTo(again, 5);
    expect(tornadoes(again)).toEqual([]);
  });

  it('follows a start phase picked mid-fight: none at the opening, the enraged start’s at the enrage (Policy)', () => {
    const engine = createRun();
    runTo(engine, 2);
    engine.setBossHp(TORNADO_SPAWN_HP);
    runToSpawn(engine, 4);
    runTo(engine, 8);
    engine.applyBossHpPreset(LEVIATHAN_MAX_HP);
    expect(tornadoes(engine)).toEqual([]);
    runTo(engine, 10);
    expect(tornadoes(engine)).toEqual([]);
    // With none up, a fresh one on the tile an enraged start opens with, not its seeded spawn tile.
    engine.applyBossHpPreset(ENRAGE_HP);
    expect(SPAWN).not.toEqual(ENRAGE_TORNADO_TILE);
    expect(tornadoTile(engine)).toEqual(ENRAGE_TORNADO_TILE);

    // One already up carries on from where it stands.
    const carried = createRun();
    runTo(carried, 2);
    carried.setBossHp(TORNADO_SPAWN_HP);
    runToSpawn(carried, 4);
    runTo(carried, 6);
    const before = tornadoTile(carried);
    carried.applyBossHpPreset(ENRAGE_HP);
    expect(tornadoTile(carried)).toEqual(before);
    expect(tornadoes(carried)).toHaveLength(1);

    // Never on or beside the player: across the pool instead.
    const beside = createRun('opening', 7, [28, 37]);
    runTo(beside, 2, [28, 37]);
    beside.applyBossHpPreset(ENRAGE_HP);
    expect(tornadoTile(beside)).toEqual([37, 36]);
  });
});

describe('Awakened Leviathan enrage pathfinder', () => {
  const pathfinders = (engine: SimulationEngine) =>
    engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId === PATHFINDER_NPC_ID);
  /** Its centre, one tile north-east of its south-west tile. */
  const centre = (engine: SimulationEngine): Coordinate | undefined => {
    const [pathfinder] = pathfinders(engine);
    return pathfinder && [pathfinder.position[0] + 1, pathfinder.position[1] + 1];
  };
  /** Enrages it with a hit to 540 HP after the opening orb on 5; the roar comes on its next action, 7. */
  function enrage(engine: SimulationEngine, target: Target = START_TILE): number {
    runTo(engine, 5, target);
    engine.setBossHp(ENRAGE_HP);
    while (engine.currentTick < 12) {
      advance(engine, target);
      if (snapshot(engine).state.enraged) return engine.currentTick;
    }
    throw new Error('No enrage');
  }
  /** Enrages it as `enrage` does and runs on to the pathfinder's spawn, returning the spawn tick. */
  function spawnPathfinder(engine: SimulationEngine, target: Target = START_TILE): number {
    return spawnPathfinderFrom(engine, enrage(engine, target), target);
  }
  /** Runs on from the enrage roar on `roarTick` to the pathfinder's spawn, returning the spawn tick. */
  function spawnPathfinderFrom(engine: SimulationEngine, roarTick: number, target: Target = START_TILE): number {
    while (engine.currentTick < roarTick + 10) {
      if (pathfinders(engine).length > 0) return engine.currentTick;
      advance(engine, target);
    }
    throw new Error('No pathfinder');
  }
  /** The orb hits on or after `from` that the player prayed against. */
  const prayedOrbHits = (engine: SimulationEngine, from: number) =>
    engine
      .getState()
      .damageHistory.filter(
        ({ source, tick, prayedCorrectly }) => source === 'Leviathan orb' && tick >= from && prayedCorrectly,
      );

  it('walks the ring clockwise: east along y 42, south along x 39, west along y 30, north along x 27', () => {
    expect(pathfinderStep([27, 42])).toEqual([28, 42]);
    expect(pathfinderStep([38, 42])).toEqual([39, 42]);
    expect(pathfinderStep([39, 42])).toEqual([39, 41]);
    expect(pathfinderStep([39, 31])).toEqual([39, 30]);
    expect(pathfinderStep([39, 30])).toEqual([38, 30]);
    expect(pathfinderStep([27, 30])).toEqual([27, 31]);
    expect(pathfinderStep([27, 41])).toEqual([27, 42]);
    let tile: Coordinate = [...PATHFINDER_CORNERS[0]];
    for (let step = 0; step < 48; step++) tile = pathfinderStep(tile);
    expect(tile).toEqual(PATHFINDER_CORNERS[0]);
  });

  it('walks two and a half laps of the ring a tile a tick, never waiting at a corner, as recorded', () => {
    // Recorded (normal mode, 2026-12-02): its centre on (27, 42) from tick 271, first step on 274, then one tile every
    // tick through 387, reaching these tiles on these ticks.
    const recorded: readonly (readonly [number, Coordinate])[] = [
      [274, [28, 42]],
      [285, [39, 42]],
      [297, [39, 30]],
      [309, [27, 30]],
      [321, [27, 42]],
      [333, [39, 42]],
      [345, [39, 30]],
      [357, [27, 30]],
      [369, [27, 42]],
      [387, [39, 36]],
    ];
    let tile: Coordinate = [27, 42];
    const byTick = new Map<number, Coordinate>();
    for (let tick = 274; tick <= 387; tick++) {
      tile = pathfinderStep(tile);
      byTick.set(tick, tile);
    }
    for (const [tick, expected] of recorded) expect(byTick.get(tick), `tick ${tick}`).toEqual(expected);
  });

  it('spawns at the north-west corner, or the next corner clockwise with no debris within 2 tiles of it', () => {
    expect(PATHFINDER_CORNERS).toEqual([
      [27, 42],
      [39, 42],
      [39, 30],
      [27, 30],
    ]);
    expect(LEVIATHAN_PATHFINDER.spawn).toEqual(PATHFINDER_CORNERS[0]);
    expect(pathfinderSpawnCentre(new Set())).toEqual([27, 42]);
    // Debris 2 tiles from the centre blocks it, 3 tiles out does not.
    expect(pathfinderSpawnCentre(new Set(['25,40']))).toEqual([39, 42]);
    expect(pathfinderSpawnCentre(new Set(['29,44']))).toEqual([39, 42]);
    expect(pathfinderSpawnCentre(new Set(['24,42', '30,39', '27,45']))).toEqual([27, 42]);
    expect(pathfinderSpawnCentre(new Set(['27,42']))).toEqual([39, 42]);
    expect(pathfinderSpawnCentre(new Set(['27,42', '38,41']))).toEqual([39, 30]);
    expect(pathfinderSpawnCentre(new Set(['27,42', '39,42', '41,32']))).toEqual([27, 30]);
    // All four blocked: the north-west (Policy).
    expect(pathfinderSpawnCentre(new Set(['27,42', '39,42', '39,30', '27,30']))).toEqual([27, 42]);
  });

  it('picks the corner of every fully recorded Awakened enrage from the rubble standing then', () => {
    const { awakened } = LEVIATHAN_PATHFINDER_SPAWNS;
    expect(awakened).toHaveLength(6);
    for (const { source, corner, rubble } of awakened) {
      expect(pathfinderSpawnCentre(new Set(rubble.map(([x, y]) => `${x},${y}`))), source).toEqual(corner);
    }
    // Five came up north-east with the north-west's centre free: rubble on (25, 40)-(25, 43), 2 tiles west of it.
    const northEast = awakened.filter(({ corner }) => corner[0] === 39);
    expect(northEast).toHaveLength(5);
    for (const { rubble } of northEast) {
      expect(rubble).not.toContainEqual([27, 42]);
      expect(rubble).toEqual(
        expect.arrayContaining([
          [25, 40],
          [25, 41],
          [25, 42],
          [25, 43],
        ]),
      );
    }
  });

  it('spawns on the corner clear at the enrage roar, with its arrival there, whatever lands after', () => {
    const encounter = new LeviathanEncounter(7);
    const engine = new SimulationEngine({
      encounter,
      mechanics: { [LEVIATHAN_START_PHASE_KEY]: 'opening', infiniteHealth: true },
      combatSeed: 42,
    });
    // The first recorded Awakened layout: rubble on (25, 40)-(25, 43), 2 tiles west of the north-west corner.
    const internals = withPrivate<{ blockers: Set<string> }>(encounter, 'blockers');
    internals.blockers = new Set(LEVIATHAN_PATHFINDER_SPAWNS.awakened[0].rubble.map(([x, y]) => `${x},${y}`));
    const roarTick = enrage(engine);
    const arrival = visuals(engine)
      .flatMap(({ graphics }) => graphics)
      .filter(({ spotAnimId }) => spotAnimId === LEVIATHAN_SPOTANIMS.pathfinderArrival);
    expect(new Set(arrival.map(({ target }) => (target.kind === 'tile' ? target.position.join(',') : '')))).toEqual(
      new Set(['39,42', '39,43', '39,41', '40,42', '38,42']),
    );
    // Rubble near the north-east corner after the roar does not move it.
    internals.blockers.add('38,41');
    const spawnTick = spawnPathfinderFrom(engine, roarTick);
    expect(spawnTick).toBe(roarTick + PATHFINDER_SPAWN_DELAY_TICKS);
    expect(centre(engine)).toEqual([39, 42]);
  });

  it('covers the 7×7 square around its centre, the edge included', () => {
    expect(isInsidePathfinderArea([27, 42], [27, 42])).toBe(true);
    expect(isInsidePathfinderArea([27, 42], [30, 42])).toBe(true);
    expect(isInsidePathfinderArea([27, 42], [24, 39])).toBe(true);
    expect(isInsidePathfinderArea([27, 42], [30, 45])).toBe(true);
    expect(isInsidePathfinderArea([27, 42], [31, 42])).toBe(false);
    expect(isInsidePathfinderArea([27, 42], [27, 38])).toBe(false);
  });

  it('spawns 3 ticks after the enrage roar and its debris at (27, 42), as recorded, a size-3 NPC nothing targets', () => {
    const engine = createRun();
    const roarTick = enrage(engine);
    expect(roarTick).toBe(7);
    // Recorded in all 77 enrages (`LEVIATHAN_PATHFINDER_SPAWNS`); R1's debris came a tick after its wound on 132.
    expect(PATHFINDER_SPAWN_DELAY_TICKS).toBe(LEVIATHAN_PATHFINDER_SPAWNS.debrisToSpawnTicks);
    expect(LEVIATHAN_PATHFINDER.spawnTick - (LEVIATHAN_PATHFINDER.enrageRoar + 1)).toBe(PATHFINDER_SPAWN_DELAY_TICKS);
    expect(snapshot(engine).visuals.debris.some(({ thrownTick }) => thrownTick === roarTick)).toBe(true);
    for (let tick = roarTick; tick < roarTick + PATHFINDER_SPAWN_DELAY_TICKS; tick++) {
      expect(pathfinders(engine), `tick ${tick}`).toEqual([]);
      advance(engine);
    }
    const [pathfinder] = pathfinders(engine);
    expect(pathfinder).toMatchObject({
      spawnTick: roarTick + PATHFINDER_SPAWN_DELAY_TICKS,
      size: 3,
      untargetable: true,
    });
    expect(centre(engine)).toEqual([27, 42]);
    expect(PATHFINDER_NPC_ID).toBe(12220);
  });

  it('stands still for 3 ticks, then steps 1 tile a tick east and turns south at (39, 42), as R1 recorded', () => {
    const engine = createRun();
    const spawnTick = spawnPathfinder(engine);
    const tiles = new Map<number, Coordinate | undefined>([[spawnTick, centre(engine)]]);
    while (engine.currentTick < spawnTick + 16) {
      advance(engine);
      tiles.set(engine.currentTick, centre(engine));
    }
    for (let tick = spawnTick; tick <= spawnTick + 2; tick++) expect(tiles.get(tick), `tick ${tick}`).toEqual([27, 42]);
    for (let x = 28; x <= 39; x++) expect(tiles.get(spawnTick + x - 25), `x ${x}`).toEqual([x, 42]);
    expect(tiles.get(spawnTick + 15)).toEqual([39, 41]);
    expect(tiles.get(spawnTick + 16)).toEqual([39, 40]);
    // Recorded (`LEVIATHAN_PATHFINDER`): the client tile, one tick behind the server's, which our tiles are.
    const recorded = LEVIATHAN_PATHFINDER;
    for (const { tick, tile } of recorded.path.slice(1)) {
      expect(tiles.get(spawnTick + tick - recorded.spawnTick - 1), `recorded tick ${tick}`).toEqual(tile);
    }
  });

  it("lets half of the orbs launched once it is up through an outside player's protection prayer, as NPC hits", () => {
    const engine = createRun();
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    const spawnTick = spawnPathfinder(engine);
    // Its area reaches the start tile once it walks west along y 30, from spawn + 30.
    runTo(engine, spawnTick + 29);
    // From spawn + 28 its area meets the player, whom the rubble has pushed a tile north-east of the start tile.
    const hits = prayedOrbHits(engine, spawnTick + 1).filter(({ tick }) => tick < spawnTick + 28);
    expect(hits.length).toBeGreaterThan(3);
    for (const hit of hits) {
      expect(hit.effectiveDamage, `tick ${hit.tick}`).toBe(
        Math.floor(hit.baseDamage * PATHFINDER_OUTSIDE_PRAYER_SHARE),
      );
      // A combat hit from the Leviathan, not environmental damage.
      expect(hit.sourceNpcTypeId, `tick ${hit.tick}`).toBe(LEVIATHAN_NPC_ID);
    }
    expect(hits.some(({ effectiveDamage }) => effectiveDamage > 0)).toBe(true);
  });

  it('lets through enough of a prayed orb for every pierced hit recorded in Awakened (P2)', () => {
    // P2's ranged 0 on 2868 was inside the area, so it is not among them.
    const recorded = { magic: [17, 15, 27, 24, 16], range: [10] };
    const most = (max: number) => Math.floor(max * PATHFINDER_OUTSIDE_PRAYER_SHARE);
    // Awakened max hits: 55 magic, 41 ranged. The 27 is the most half of 55 gives; a quarter would give 13.
    expect(Math.max(...recorded.magic)).toBe(most(55));
    expect(Math.max(...recorded.range)).toBeLessThanOrEqual(most(41));
  });

  it('applies the Elysian spirit shield to a pierced orb, as to any NPC hit', () => {
    const engine = createRun();
    engine.setEquipment({ shield: ELYSIAN_SPIRIT_SHIELD_ID });
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    const spawnTick = spawnPathfinder(engine);
    runTo(engine, spawnTick + 29);
    const hits = prayedOrbHits(engine, spawnTick + 1).filter(
      ({ baseDamage, tick }) => baseDamage > 0 && tick < spawnTick + 28,
    );
    expect(hits.length).toBeGreaterThan(3);
    const reduced = hits.filter(({ baseDamage }) => Math.floor(baseDamage * PATHFINDER_OUTSIDE_PRAYER_SHARE) >= 4);
    for (const hit of hits) {
      const chip = Math.floor(hit.baseDamage * PATHFINDER_OUTSIDE_PRAYER_SHARE);
      expect([chip, Math.floor(chip * 0.75)], `tick ${hit.tick}`).toContain(hit.effectiveDamage);
    }
    expect(
      reduced.some(
        ({ baseDamage, effectiveDamage }) => effectiveDamage < Math.floor(baseDamage * PATHFINDER_OUTSIDE_PRAYER_SHARE),
      ),
    ).toBe(true);
  });

  it('pierces only an orb from the Leviathan launched once it was up, at a player outside its area', () => {
    const rules = new LeviathanEncounter(7).getEngineRules();
    const spawnTick = 11;
    const pathfinder = { alive: true, position: [26, 41], previousPosition: [26, 41], spawnTick };
    const pierces = (
      hit: Partial<{ attackerId: string; style: 'range' | 'magic' | 'melee'; launchTick: number }>,
      playerPos: Coordinate = START_TILE,
      present = true,
    ) =>
      rules.npcHitProtectionOverride?.({ attackerId: LEVIATHAN_ID, style: 'magic', launchTick: spawnTick, ...hit }, {
        tick: spawnTick + 5,
        player: { position: playerPos },
        world: { getNpc: (id: string) => (present && id === PATHFINDER_ID ? pathfinder : undefined) },
      } as unknown as EncounterEngineContext) !== null;
    expect(pierces({})).toBe(true);
    expect(pierces({ style: 'range' })).toBe(true);
    // Launched before it spawned (W Changes, 16 August 2023), a bite, another attacker, none up.
    expect(pierces({ launchTick: spawnTick - 1 })).toBe(false);
    expect(pierces({ style: 'melee' })).toBe(false);
    expect(pierces({ attackerId: PATHFINDER_ID })).toBe(false);
    expect(pierces({}, START_TILE, false)).toBe(false);
    // Inside its 7×7 area, the edge included.
    expect(pierces({}, [30, 45])).toBe(false);
    expect(pierces({}, [31, 42])).toBe(true);
    // Judged from where it stood as the tick began, before this tick's step (P2 2868).
    pathfinder.position = [25, 41];
    expect(pierces({}, [30, 42])).toBe(false);
    pathfinder.previousPosition = [25, 41];
    expect(pierces({}, [30, 42])).toBe(true);
  });

  it('lets the right protection prayer block the orbs for a player inside its area (Policy), and no other', () => {
    const engine = createRun();
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    // North of its spawn corner, then on its centre.
    const follow = (): Coordinate => centre(engine) ?? [27, 43];
    const spawnTick = spawnPathfinder(engine, follow);
    runTo(engine, spawnTick + 30, follow);
    const hits = prayedOrbHits(engine, spawnTick + 1);
    expect(hits.length).toBeGreaterThan(3);
    expect(hits.some(({ baseDamage }) => baseDamage > 0)).toBe(true);
    for (const hit of hits) expect(hit.effectiveDamage, `tick ${hit.tick}`).toBe(0);
    // The ranged orbs, which Protect from Magic does not block, still hit.
    const unprayed = engine
      .getState()
      .damageHistory.filter(
        ({ source, tick, prayedCorrectly }) =>
          source === 'Leviathan orb' && tick > spawnTick && prayedCorrectly === false,
      );
    expect(unprayed.length).toBeGreaterThan(0);
    for (const hit of unprayed) expect(hit.effectiveDamage, `tick ${hit.tick}`).toBe(hit.baseDamage);
    expect(unprayed.some(({ effectiveDamage }) => effectiveDamage > 0)).toBe(true);
  });

  it('does not pierce with an orb launched before it spawned (W Changes, 16 August 2023)', () => {
    const engine = createRun();
    runTo(engine, 5);
    // The opening orb on 5 lands on 10, after the enrage roar on 7.
    const [orb] = visuals(engine).flatMap(({ projectiles }) => projectiles);
    expect(orb).toBeDefined();
    const style = orb.spotAnimId === LEVIATHAN_SPOTANIMS.magicOrb ? PrayerType.ProtectMagic : PrayerType.ProtectRange;
    engine.queueProtectionPrayer(style);
    // Launched before the pathfinder spawned, which the 16 August 2023 change keeps unpierced, even though it is up
    // by the landing on 10.
    const roarTick = enrage(engine);
    expect(roarTick).toBeLessThan(10);
    expect(roarTick + PATHFINDER_SPAWN_DELAY_TICKS).toBe(10);
    runTo(engine, 10);
    expect(pathfinders(engine)).toHaveLength(1);
    const [hit] = engine
      .getState()
      .damageHistory.filter(({ source, tick }) => source === 'Leviathan orb' && tick === 10);
    expect(hit).toMatchObject({ prayedCorrectly: true, effectiveDamage: 0 });
  });

  /** A pathfinder up since tick 11 with its centre on its spawn corner, (27, 42). */
  const upPathfinder = { alive: true, position: [26, 41], spawnTick: 11 } as unknown as NpcActor;
  const INSIDE: Coordinate = [30, 45];
  const OUTSIDE: Coordinate = [31, 42];

  it('gives ranged started inside its area perfect accuracy and two rolls from 20% of the max, and nothing outside it', () => {
    const rules = new LeviathanEncounter(7).getEngineRules();
    const ctx = (from: Coordinate, present = true) =>
      ({
        tick: 20,
        player: { position: from },
        world: { getNpc: (id: string) => (present && id === PATHFINDER_ID ? upPathfinder : undefined) },
      }) as unknown as EncounterEngineContext;
    const attack = (style: 'range' | 'magic' | 'melee', targetId: string = LEVIATHAN_ID) => ({ style, targetId });
    expect(rules.playerAttackAlwaysAccurate?.(attack('range'), ctx(INSIDE))).toBe(true);
    expect(rules.playerDamageRoll?.(attack('range'), ctx(INSIDE))).toEqual({ minimumPercent: 20, rolls: 2 });
    // Outside it, with none up, for magic (doubled instead), and on another target: unchanged.
    for (const [label, style, from, present, target] of [
      ['outside', 'range', OUTSIDE, true, LEVIATHAN_ID],
      ['none up', 'range', INSIDE, false, LEVIATHAN_ID],
      ['magic', 'magic', INSIDE, true, LEVIATHAN_ID],
      ['another target', 'range', INSIDE, true, PATHFINDER_ID],
    ] as const) {
      expect(rules.playerAttackAlwaysAccurate?.(attack(style, target), ctx(from, present)), label).toBe(false);
      expect(rules.playerDamageRoll?.(attack(style, target), ctx(from, present)), label).toBeNull();
    }
  });

  it.each([
    [0, 'its lowest'],
    [0.5, 'halfway'],
  ])('rolls a real ranged hit started inside its area twice from 20% of its max, at %s (%s)', (roll) => {
    const run = stunnableRun(7, new DummyTypeLoader(TEST_CACHE_INFO, ObjType), 'enrage');
    const { engine } = run;
    // Catch up with the pathfinder's centre, then shoot from there: a tile a tick behind it, it stays inside its area.
    const follow = () => centre(engine) ?? START_TILE;
    const beside = () => {
      const tile = centre(engine);
      const [x, y] = engine.getState().playerPosition;
      return tile !== undefined && Math.max(Math.abs(tile[0] - x), Math.abs(tile[1] - y)) <= 1;
    };
    while (!beside()) {
      if (engine.currentTick > 40) throw new Error('Never reached the area');
      advance(engine, follow);
    }
    engine.setEquipment({ weapon: TWISTED_BOW });
    engine.setCombatSupplies({ ...createEmptyCombatSupplies(), equippedAmmo: { id: DRAGON_ARROW } });
    const player = (engine as unknown as { worldState: { getPlayer(): PlayerActor } }).worldState.getPlayer();
    player.equipmentStats = { ...player.equipmentStats, attackRange: 10, attackSpeed: 5 };
    engine.setAttackTarget(LEVIATHAN_ID);
    const projection = engine.getAdjustedTheoreticalDps();
    expect(projection?.accuracy).toBeCloseTo(1, 12);
    const maxHit = projection?.maxHit ?? 0;
    const from = engine.currentTick;
    const rolls = vi.spyOn(engine as unknown as { combatRandom: () => number }, 'combatRandom').mockReturnValue(roll);
    try {
      runTo(engine, from + 4, () => engine.getState().playerPosition);
    } finally {
      rolls.mockRestore();
    }
    const [hit] = engine.getDamageHistory().filter(({ targetId, tick }) => targetId === LEVIATHAN_ID && tick > from);
    // Recorded (LEVIATHAN_AREA_RANGED_HITS): no hit on the minimum, so the roll runs from it, not lifted to it.
    const minimum = Math.floor((maxHit * PATHFINDER_RANGED_MINIMUM_PERCENT) / 100);
    expect(minimum).toBeGreaterThan(0);
    expect(hit?.effectiveDamage).toBe(higherOfTwoRolls(minimum, maxHit, roll));
    if (roll > 0) expect(hit?.effectiveDamage).toBeGreaterThan(minimum + Math.floor(roll * (maxHit - minimum + 1)));
  });

  it('fits two rolls from 20% to the recorded hits started inside its area better than one or three (Fitted)', () => {
    const { maxHit, counts } = LEVIATHAN_NORMAL_AREA_RANGED_HITS;
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(434);
    const minimum = Math.floor((maxHit * PATHFINDER_RANGED_MINIMUM_PERCENT) / 100);
    // No hit below the minimum, so none was lifted to it from a roll from 0.
    expect(counts.slice(0, minimum + 1).every((count) => count === 0)).toBe(true);
    const logLikelihood = (rolls: number) => {
      const values = maxHit - minimum + 1;
      return counts.reduce((sum, count, damage) => {
        if (count === 0) return sum;
        const index = damage - minimum;
        return sum + count * Math.log(((index + 1) ** rolls - index ** rolls) / values ** rolls);
      }, 0);
    };
    expect(logLikelihood(LEVIATHAN_RANGED_DAMAGE_ROLLS)).toBeCloseTo(-1266.6, 1);
    expect(logLikelihood(1)).toBeCloseTo(-1360.8, 1);
    expect(logLikelihood(LEVIATHAN_RANGED_DAMAGE_ROLLS)).toBeGreaterThan(logLikelihood(1) + 90);
    expect(logLikelihood(LEVIATHAN_RANGED_DAMAGE_ROLLS)).toBeGreaterThan(logLikelihood(3));
  });

  it("rolls each Swarm hit to the full max hit by the area's roll inside it, and to 40% of it outside", () => {
    const encounter = new LeviathanEncounter(7);
    const [boss] = encounter.createNpcs();
    const rules = encounter.getEngineRules();
    const swarm = (from: Coordinate) => {
      const input = {
        player: {
          stats: {
            attack: { current: 99, max: 99 },
            strength: { current: 99, max: 99 },
            defence: { current: 99, max: 99 },
            ranged: { current: 112, max: 99 },
            magic: { current: 99, max: 99 },
            prayer: { current: 99, max: 99 },
            hitpoints: { current: 99, max: 99 },
            agility: { current: 99, max: 99 },
          },
          equipment: { weapon: WEBWEAVER_BOW },
          equipmentStats: { ...createEmptyStats(), rangedAttack: 200, rangedStrength: 91 },
          activePrayer: null,
          boostPrayers: [],
          selectedAttackStyleIndex: 1,
          combatTimers: createDefaultTimers(),
        },
        target: boss,
        formulaStyle: 'ranged',
        resources: { kind: 'none', source: 'none' },
        attackSpeedTicks: 3,
        delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        manualCast: false,
        isSpecialAttack: true,
        standardAccuracyMode: 'single_roll',
        encounterRules: rules,
        encounterContext: {
          tick: 20,
          player: { position: from },
          world: { getNpc: (id: string) => (id === PATHFINDER_ID ? upPathfinder : undefined) },
        } as unknown as EncounterEngineContext,
      } as Parameters<typeof projectFirstPartyPlayerAttack>[0];
      const projection = projectFirstPartyPlayerAttack(input);
      return { maxHit: projection?.profileMaxHit ?? 0, hits: projection?.hits ?? [] };
    };
    const inside = swarm(INSIDE);
    expect(inside.maxHit).toBeGreaterThan(20);
    expect(inside.hits.map((hit) => hit.maximumRolledDamage)).toEqual(Array(4).fill(inside.maxHit));
    expect(inside.hits.every((hit) => hit.accuracyProbability === 1)).toBe(true);
    // Two rolls from 20%: each hit's mean is well above one roll's.
    const minimum = Math.floor((inside.maxHit * PATHFINDER_RANGED_MINIMUM_PERCENT) / 100);
    expect(inside.hits[0]?.expectedRolledDamage).toBeGreaterThan((minimum + inside.maxHit) / 2 + 3);
    const outside = swarm(OUTSIDE);
    expect(outside.hits.map((hit) => hit.maximumRolledDamage)).toEqual(
      Array(4).fill(Math.ceil((outside.maxHit * 2) / 5)),
    );
  });

  it("takes the larger minimum, the wound's, for a ranged attack at the wound from inside its area", () => {
    const encounter = new LeviathanEncounter(7);
    const [boss] = encounter.createNpcs();
    const rules = encounter.getEngineRules();
    // R2's third wound: stunned from (40, 33), hit from (28, 39), inside the area of a pathfinder at (27, 42).
    const [stunFrom, behind] = R2_WOUNDS[2];
    expect(isBehind([stunFrom[0] - LEVIATHAN_CENTER[0], stunFrom[1] - LEVIATHAN_CENTER[1]], behind)).toBe(true);
    expect(isInsidePathfinderArea([27, 42], behind)).toBe(true);
    const world = (from: Coordinate) => ({
      getNpc: (id: string) => (id === LEVIATHAN_ID ? boss : id === PATHFINDER_ID ? upPathfinder : undefined),
      getPlayer: () => ({ position: from }),
    });
    encounter.onPlayerAttackStarted(
      {
        // Cast its flight earlier, so the stun holds from tick 20.
        tick: 20 - LEVIATHAN_STUN_DELAY_TICKS,
        sourceId: 'player',
        targetId: LEVIATHAN_ID,
        attackType: 'magic',
        attackKind: 'magic_shadow',
        accurate: true,
        rolledDamage: 30,
        spellId: 'Shadow Barrage',
      },
      {
        world: world(stunFrom),
        tickEvents: { emit: () => {} },
        resetPlayerAttackDelay: () => {},
      } as unknown as EncounterPlayerAttackContext,
    );
    const ctx = { tick: 21, player: { position: behind }, world: world(behind) } as unknown as EncounterEngineContext;
    const ranged = { style: 'range', targetId: LEVIATHAN_ID } as const;
    expect(rules.playerAttackAlwaysAccurate?.(ranged, ctx)).toBe(true);
    expect(rules.playerDamageRoll?.(ranged, ctx)).toEqual({ minimumPercent: 65, rolls: 2 });
  });

  it('doubles a magic hit started inside its area, a miss staying 0, and not one started outside it', () => {
    const encounter = new LeviathanEncounter(7);
    const [boss] = encounter.createNpcs();
    const rules = encounter.getEngineRules();
    const world = (from: Coordinate) => ({
      getNpc: (id: string) => (id === LEVIATHAN_ID ? boss : id === PATHFINDER_ID ? upPathfinder : undefined),
      getPlayer: () => ({ position: from }),
    });
    const cast = (tick: number, from: Coordinate) =>
      encounter.onPlayerAttackStarted(
        {
          tick,
          sourceId: 'player',
          targetId: LEVIATHAN_ID,
          attackType: 'magic',
          attackKind: 'magic_fire',
          accurate: true,
          rolledDamage: 30,
        },
        {
          world: world(from),
          tickEvents: { emit: () => {} },
          resetPlayerAttackDelay: () => {},
        } as unknown as EncounterPlayerAttackContext,
      );
    const land = (launchTick: number, tick: number, damage: number) =>
      rules.resolveTargetHitDamage?.(
        { target: boss, style: 'magic', attackKind: 'magic_fire', damage, accurate: damage > 0, launchTick },
        { tick, world: world(OUTSIDE) } as unknown as EncounterEngineContext,
      );
    // It is not perfect accuracy: magic can still miss.
    expect(
      rules.playerAttackAlwaysAccurate?.({ style: 'magic', targetId: LEVIATHAN_ID }, {
        tick: 20,
        player: { position: INSIDE },
        world: world(INSIDE),
      } as unknown as EncounterEngineContext),
    ).toBe(false);
    cast(20, INSIDE);
    // Judged at launch: the player has left the area by the hit.
    expect(land(20, 23, 30)).toMatchObject({ damage: 60 });
    cast(25, INSIDE);
    expect(land(25, 28, 0)).toMatchObject({ damage: 0 });
    cast(30, OUTSIDE);
    expect(land(30, 33, 30)).toMatchObject({ damage: 30 });
    // Two in flight, each judged from its own launch tile, whichever lands first.
    cast(35, INSIDE);
    cast(36, OUTSIDE);
    expect(land(36, 38, 30)).toMatchObject({ damage: 30 });
    expect(land(35, 39, 30)).toMatchObject({ damage: 60 });
  });

  it('doubles both splats of a two-spell launch from inside its area, and not a later cast from outside', () => {
    const encounter = new LeviathanEncounter(7);
    const [boss] = encounter.createNpcs();
    const rules = encounter.getEngineRules();
    const world = (from: Coordinate) => ({
      getNpc: (id: string) => (id === LEVIATHAN_ID ? boss : id === PATHFINDER_ID ? upPathfinder : undefined),
      getPlayer: () => ({ position: from }),
    });
    const cast = (tick: number, from: Coordinate) =>
      encounter.onPlayerAttackStarted(
        {
          tick,
          sourceId: 'player',
          targetId: LEVIATHAN_ID,
          attackType: 'magic',
          attackKind: 'magic_fire',
          accurate: true,
          rolledDamage: 30,
        },
        {
          world: world(from),
          tickEvents: { emit: () => {} },
          resetPlayerAttackDelay: () => {},
        } as unknown as EncounterPlayerAttackContext,
      );
    const land = (launchTick: number, tick: number, damage: number) =>
      rules.resolveTargetHitDamage?.(
        { target: boss, style: 'magic', attackKind: 'magic_fire', damage, accurate: true, launchTick },
        { tick, world: world(OUTSIDE) } as unknown as EncounterEngineContext,
      );
    // The Twinflame staff's two spells: one launch, two splats a tick apart.
    cast(20, INSIDE);
    expect(land(20, 23, 30)).toMatchObject({ damage: 60 });
    expect(land(20, 24, 12)).toMatchObject({ damage: 24 });
    cast(25, OUTSIDE);
    expect(land(25, 28, 30)).toMatchObject({ damage: 30 });
    expect(land(25, 29, 12)).toMatchObject({ damage: 12 });
    // Long after, the old launch is forgotten.
    cast(200, OUTSIDE);
    expect(land(20, 203, 30)).toMatchObject({ damage: 30 });
  });

  it('starts where the climb up the west handholds lands, or on the pathfinder corner for an enraged start', () => {
    // Recorded: every recorded climb landed on the same tile.
    expect(LEVIATHAN_CLIMBS).toHaveLength(10);
    for (const { source, to } of LEVIATHAN_CLIMBS) expect(to, source).toEqual(ENTRANCE_TILE);
    const start = (phase: string) => {
      const engine = new SimulationEngine({
        encounter: new LeviathanEncounter(7),
        mechanics: { [LEVIATHAN_START_PHASE_KEY]: phase, infiniteHealth: true },
        combatSeed: 42,
      });
      return { engine, tile: engine.getState().playerPosition };
    };
    expect(start('opening').tile).toEqual(ENTRANCE_TILE);
    expect(platformTiles().has(ENTRANCE_TILE.join(','))).toBe(true);

    // The enrage roar drops its "+" on the player there, which must not send the pathfinder to another corner.
    const { engine, tile } = start('enrage');
    expect(tile).toEqual(PATHFINDER_CORNERS[0]);
    const pathfinder = () => engine.getState().npcs.find(({ id }) => id === PATHFINDER_ID);
    for (let i = 0; i < 20 && !pathfinder(); i++) engine.advanceTick(PATHFINDER_CORNERS[0]);
    expect(pathfinder()?.position).toEqual([PATHFINDER_CORNERS[0][0] - 1, PATHFINDER_CORNERS[0][1] - 1]);
  });

  it('opens an enraged start with the tornado where the recorded enrages had it, trailing a player who follows the pathfinder', () => {
    const engine = createRun('enrage', 7, PATHFINDER_CORNERS[0]);
    const at = (id: string) => engine.getState().npcs.find((npc) => npc.id === id)?.position;
    engine.advanceTick(PATHFINDER_CORNERS[0]);
    // Policy: P1's tornado stood on (29, 36) as the pathfinder spawned on this corner, P2's on (29, 35).
    expect(at(TORNADO_ID)).toEqual(ENRAGE_TORNADO_TILE);
    const [tx, ty] = ENRAGE_TORNADO_TILE;
    expect(Math.max(Math.abs(tx - PATHFINDER_CORNERS[0][0]), Math.abs(ty - PATHFINDER_CORNERS[0][1]))).toBeGreaterThan(
      2,
    );
    // Round to the south-west corner: never on the player's tile.
    for (let i = 0; i < 38; i++) {
      const [x, y] = at(PATHFINDER_ID) as Coordinate;
      engine.advanceTick([x + 1, y + 1]);
      expect(at(TORNADO_ID), `tick ${engine.currentTick}`).not.toEqual(engine.getState().playerPosition);
    }
  });

  it('moves the player to the enraged start when "Start at" is set to Enrage before the fight, clear of the tornado', () => {
    const edited = new SimulationEngine({
      encounter: new LeviathanEncounter(7),
      mechanics: { [LEVIATHAN_START_PHASE_KEY]: 'opening' },
      combatSeed: 42,
    });
    expect(edited.getState().playerPosition).toEqual(ENTRANCE_TILE);
    edited.setMechanicsConfig({ [LEVIATHAN_START_PHASE_KEY]: 'enrage' });
    // As a fresh enraged run opens.
    expect(edited.getState().playerPosition).toEqual(PATHFINDER_CORNERS[0]);
    expect(edited.getRunConfig().bootstrap?.startPosition).toEqual(PATHFINDER_CORNERS[0]);
    const start = edited.getState().playerPosition;
    edited.advanceTick(start);
    expect(edited.getState().npcs.find(({ id }) => id === TORNADO_ID)?.position).toEqual(ENRAGE_TORNADO_TILE);
    for (let i = 0; i < 5; i++) edited.advanceTick(start);
    expect(damageTicks(edited, TORNADO_DAMAGE_SOURCE)).toEqual([]);
    // And back to the entrance.
    const back = new SimulationEngine({
      encounter: new LeviathanEncounter(7),
      mechanics: { [LEVIATHAN_START_PHASE_KEY]: 'enrage' },
      combatSeed: 42,
    });
    back.setMechanicsConfig({ [LEVIATHAN_START_PHASE_KEY]: 'opening' });
    expect(back.getState().playerPosition).toEqual(ENTRANCE_TILE);
  });

  it('drops its arrival "+" on its spawn corner with the enrage roar, in four waves, as recorded', () => {
    const engine = createRun();
    enrage(engine);
    const arrival = visuals(engine)
      .flatMap(({ graphics }) => graphics)
      .filter(({ spotAnimId }) => spotAnimId === LEVIATHAN_SPOTANIMS.pathfinderArrival);
    // Recorded (three enrages): 20 of graphic 2298 on (27, 42) and its four neighbours, at 0, 30, 60 and 90 cycles.
    expect(arrival).toHaveLength(20);
    const tiles = new Set(arrival.map(({ target }) => (target.kind === 'tile' ? target.position.join(',') : '')));
    expect(tiles).toEqual(new Set(['27,42', '27,43', '27,41', '28,42', '26,42']));
    expect(new Set(arrival.map(({ delayCycles }) => delayCycles))).toEqual(new Set([0, 30, 60, 90]));
    // No arrival on the next sets.
    for (let i = 0; i < 10; i++) {
      advance(engine, START_TILE);
      const later = visuals(engine).flatMap(({ graphics }) => graphics);
      expect(later.some(({ spotAnimId }) => spotAnimId === LEVIATHAN_SPOTANIMS.pathfinderArrival)).toBe(false);
    }
  });

  it('drops a set of debris, with no chip, 8 ticks after the enrage roar and every 10 after that', () => {
    const engine = createRun();
    const roarTick = enrage(engine);
    const thrown = new Set<number>(snapshot(engine).visuals.debris.map(({ thrownTick }) => thrownTick));
    // Off the start tile, whose "+" is already rubble, before the set on roar + 28.
    const away: Coordinate = [START_TILE[0] + 4, START_TILE[1]];
    while (engine.currentTick < roarTick + 30) {
      advance(engine, engine.currentTick >= roarTick + 20 ? away : START_TILE);
      for (const { thrownTick } of snapshot(engine).visuals.debris) thrown.add(thrownTick);
    }
    expect([...thrown].filter((tick) => tick >= roarTick)).toEqual([
      roarTick,
      roarTick + 8,
      roarTick + 18,
      roarTick + 28,
    ]);
    // Recorded (normal mode, 2026-12-02): the enrage sets on 268, 276, 286, ... 386.
    const recorded = [268, 276, 286, 296, 306, 316, 326, 336, 346, 356, 366, 376, 386];
    expect(recorded.slice(1).every((tick) => isEnrageDebrisTick(tick - 268))).toBe(true);
    expect([270, 280, 284].some((tick) => isEnrageDebrisTick(tick - 268))).toBe(false);
    // The "+" on the player comes with each set.
    const last = snapshot(engine).visuals.debris.filter(({ thrownTick }) => thrownTick === roarTick + 28);
    expect(last.filter(({ permanent }) => !permanent).length).toBeGreaterThanOrEqual(
      LEVIATHAN_RANDOM_ROCKS.patterns.close.fewest,
    );
    expect(last.filter(({ permanent }) => permanent).map(({ tile }) => tile)).toContainEqual(away);
    expect(chipTicks(engine).filter((tick) => tick > roarTick)).toEqual([roarTick + 1]);
  });

  it('despawns when it dies, and the debris stops', () => {
    const engine = createRun();
    const spawnTick = spawnPathfinder(engine);
    runTo(engine, spawnTick + 4);
    engine.setBossHp(0);
    runTo(engine, spawnTick + 5);
    expect(pathfinders(engine)).toEqual([]);
    // To the fight's completion, 3 ticks after the death, when the engine stops ticking.
    runTo(engine, spawnTick + 7);
    expect(snapshot(engine).visuals.debris).toEqual([]);
  });

  it('is up from the first tick of a run started at the enrage, and rebuilds with a start phase (Policy)', () => {
    const enraged = createRun('enrage');
    runTo(enraged, 1);
    expect(pathfinders(enraged)[0]).toMatchObject({ spawnTick: 1 });
    expect(centre(enraged)).toEqual([27, 42]);

    const engine = createRun();
    const spawnTick = spawnPathfinder(engine);
    runTo(engine, spawnTick + 6);
    expect(centre(engine)).toEqual([31, 42]);
    engine.applyBossHpPreset(LEVIATHAN_MAX_HP);
    expect(pathfinders(engine)).toEqual([]);
    runTo(engine, spawnTick + 8);
    expect(pathfinders(engine)).toEqual([]);
    engine.applyBossHpPreset(ENRAGE_HP);
    expect(centre(engine)).toEqual([27, 42]);
  });

  it('announces it at an enraged start and at an Enrage pick, once each (Policy)', () => {
    const announced = (engine: SimulationEngine, endTick: number) => {
      const ticks: number[] = [];
      while (engine.currentTick < endTick) {
        advance(engine);
        const chat = engine
          .getLastTickEvents()
          .filter((event): event is Extract<CoreGameEvent, { type: 'game_message' }> => event.type === 'game_message')
          .map(({ segments }) => segments.map(({ text }) => text).join(''));
        if (chat.includes('The Leviathan focuses on you intensely...')) ticks.push(engine.currentTick);
      }
      return ticks;
    };
    expect(announced(createRun('enrage'), 12)).toEqual([1]);

    const engine = createRun();
    runTo(engine, 8);
    engine.applyBossHpPreset(ENRAGE_HP);
    expect(pathfinders(engine)).toHaveLength(1);
    // The pick comes between ticks: the chat comes with the boss's next turn.
    expect(announced(engine, 20)).toEqual([9]);
  });
});

describe('Awakened Leviathan enrage during a special', () => {
  const pathfinders = (engine: SimulationEngine) =>
    engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId === PATHFINDER_NPC_ID);
  const smoke = (tick: number) => tick - LEVIATHAN_SMOKE.wound;
  const lightning = (tick: number) => tick - LEVIATHAN_LIGHTNING.wound;
  /** R1 (`LEVIATHAN_PATHFINDER`): the pathfinder's spawn and the first enraged orb, from its wound. */
  const SPAWN_AFTER_ROAR = LEVIATHAN_PATHFINDER.spawnTick - LEVIATHAN_PATHFINDER.enrageRoar;
  const ORB_AFTER_ROAR = LEVIATHAN_PATHFINDER.firstEnragedOrb - LEVIATHAN_PATHFINDER.enrageRoar;
  const SPECIAL_CLIPS = ['spinStart', 'spinLoop', 'spinEnd', 'spitStart', 'spitLoop', 'explosionStart'];

  /** Advances to `endTick`, returning per tick the clips, the chat, the debris thrown and the attached graphics. */
  interface TickWatch {
    readonly clips: string[];
    readonly chat: string[];
    /** Each chat line's colour, in order. */
    readonly chatColors: (string | undefined)[];
    readonly thrown: boolean;
    readonly graphics: number[];
  }
  function watch(engine: SimulationEngine, endTick: number): Map<number, TickWatch> {
    const ticks = new Map<number, TickWatch>();
    while (engine.currentTick < endTick) {
      advance(engine);
      const tick = engine.currentTick;
      const events = engine.getLastTickEvents();
      const messages = events.filter(
        (event): event is Extract<CoreGameEvent, { type: 'game_message' }> => event.type === 'game_message',
      );
      ticks.set(tick, {
        clips: clips(engine),
        chat: messages.map(({ segments }) => segments.map(({ text }) => text).join('')),
        chatColors: messages.flatMap(({ segments }) => segments.map(({ color }) => color)),
        thrown: snapshot(engine).visuals.debris.some(({ thrownTick }) => thrownTick === tick),
        graphics: visuals(engine).flatMap(({ graphics }) =>
          graphics.filter(({ target }) => target.kind === 'attached').map(({ spotAnimId }) => spotAnimId),
        ),
      });
    }
    return ticks;
  }
  const launched = ({ clips }: TickWatch) => clips.includes('projectileStart') || clips.includes('projectileLoop');
  const ticksWhere = (ticks: Map<number, TickWatch>, test: (tick: TickWatch) => boolean) =>
    [...ticks].filter(([, value]) => test(value)).map(([tick]) => tick);

  it('says nothing as the fight opens', () => {
    const ticks = watch(createRun(), 6);
    expect([...ticks.values()].flatMap(({ chat }) => chat)).toEqual([]);
  });

  it('says which special a wound starts, as R1 and R2 recorded, coloured as the packet logs sent them', () => {
    const stunned = stunnableRun();
    runTo(stunned.engine, 9);
    stunned.attack(9, STUN_TILE);
    const stunChat = [...watch(stunned.engine, 13).values()].filter(({ chat }) => chat.length > 0);
    // `<col=229628>` (leviathan-awakened-packet-data-1.txt 6617).
    expect(stunChat).toMatchObject([
      { chat: ['Your spell stuns the Leviathan!'], chatColors: [CHAT_HIGHLIGHT_COLORS.green] },
    ]);
    const run = stunnableRun();
    const w = wound(run, 9);
    const ticks = watch(run.engine, w + 1);
    expect(ticks.get(w)?.chat).toEqual([
      'You hit the Leviathan right in its weak spot!',
      'The Leviathan charges up a lightning attack...',
    ]);
    // `<col=229628>` and `<col=a53fff>` (leviathan-awakened-packet-data-1.txt 6623).
    expect(ticks.get(w)?.chatColors).toEqual([CHAT_HIGHLIGHT_COLORS.green, '#a53fff']);
    const resume = w + lightning(LEVIATHAN_LIGHTNING.nextOrb);
    runTo(run.engine, resume);
    const second = wound(run, resume + 1);
    expect(watch(run.engine, second).get(second)?.chat).toEqual([
      'You hit the Leviathan right in its weak spot!',
      'The Leviathan begins to spit out debris...',
    ]);
  });

  it('enrages at once when a wound takes it to 540: the debris a tick after the wound (R1, P1 and P2)', () => {
    const run = stunnableRun();
    const w = wound(run, 9);
    run.engine.setBossHp(ENRAGE_HP);
    const ticks = watch(run.engine, w + 10);
    expect(snapshot(run.engine).state.enraged).toBe(true);
    // Recorded (P1 and P2): the wound's clip, the throw end a tick later, the roar's the tick after.
    expect(ticksWhere(ticks, ({ clips }) => clips.includes('roar'))).toEqual([w, w + 2]);
    expect(ticks.get(w + 1)?.clips).toContain('projectileEnd');
    expect(ticks.get(w)?.clips.filter((clip) => clip === 'roar')).toHaveLength(1);
    // Its debris set, then the continual debris 8 ticks after it.
    expect(ticksWhere(ticks, ({ thrown }) => thrown)).toEqual([w + 1, w + 1 + PATHFINDER_FIRST_DEBRIS_GAP_TICKS]);
    expect(chipTicks(run.engine)).toContain(w + 2);
    // The special ends at once: none of its clips play.
    expect(ticksWhere(ticks, ({ clips }) => clips.some((clip) => SPECIAL_CLIPS.includes(clip)))).toEqual([]);
    expect(damageTicks(run.engine, 'Lightning Barrage')).toEqual([]);
    // The pathfinder 4 ticks after it, with the recorded chat, and the first enraged orb 7 after it (P1 and P2).
    expect(pathfinders(run.engine)[0]).toMatchObject({ spawnTick: w + SPAWN_AFTER_ROAR });
    expect(ticksWhere(ticks, ({ chat }) => chat.includes('The Leviathan focuses on you intensely...'))).toEqual([
      w + SPAWN_AFTER_ROAR,
    ]);
    // `<col=ff289d>` (leviathan-awakened-packet-data-1.txt 7133).
    expect(ticks.get(w + SPAWN_AFTER_ROAR)?.chatColors).toEqual(['#ff289d']);
    expect(ticksWhere(ticks, launched)[0]).toBe(w + 7);
    expect(SPAWN_AFTER_ROAR).toBe(4);
    expect([...ticks.values()].flatMap(({ chat }) => chat)).not.toContain('The Leviathan becomes enraged!');
  });

  it('ends a Smoke Blast at once when its HP falls to 540 during it, so the blast never comes', () => {
    const run = stunnableRun();
    const first = wound(run, 9);
    runTo(run.engine, first + lightning(LEVIATHAN_LIGHTNING.nextOrb));
    const w = wound(run, first + lightning(LEVIATHAN_LIGHTNING.nextOrb) + 1);
    runTo(run.engine, w + 5);
    run.engine.setBossHp(ENRAGE_HP);
    const enrage = w + 6;
    const ticks = watch(run.engine, w + 20);
    expect(ticksWhere(ticks, ({ clips }) => clips.includes('roar'))).toEqual([enrage]);
    expect(ticksWhere(ticks, ({ thrown }) => thrown)).toEqual([enrage, enrage + PATHFINDER_FIRST_DEBRIS_GAP_TICKS]);
    // The spit loop held up to the enrage tick, where the roar replaces it; none after.
    const specialTicks = ticksWhere(ticks, ({ clips }) => clips.some((clip) => SPECIAL_CLIPS.includes(clip)));
    expect(specialTicks.filter((tick) => tick > enrage)).toEqual([]);
    // Neither the explosion's 2494 nor the blast's 2505, and no blast hit.
    expect(ticksWhere(ticks, ({ graphics }) => graphics.includes(2494) || graphics.includes(2505))).toEqual([]);
    expect(damageTicks(run.engine, 'Smoke Blast')).toEqual([]);
    expect(w + smoke(LEVIATHAN_SMOKE.blast.tick)).toBeLessThan(w + 20);
    // The spits already landed or in flight stop with it: the one launched on w + 5 lands no later than the roar.
    expect(damageTicks(run.engine, 'Smoke Blast debris').every((tick) => tick <= enrage)).toBe(true);
    // Its debris on the enrage tick, so the pathfinder 3 ticks later (`LEVIATHAN_PATHFINDER_SPAWNS`).
    expect(pathfinders(run.engine)[0]).toMatchObject({ spawnTick: enrage + PATHFINDER_SPAWN_DELAY_TICKS });
    expect(ticksWhere(ticks, launched)[0]).toBe(enrage + ORB_AFTER_ROAR);
  });

  it('fires the first enraged orb 6 ticks after an enrage roar between volleys (R1 relative 132 → 138)', () => {
    const engine = createRun();
    runTo(engine, 5);
    engine.setBossHp(ENRAGE_HP);
    const ticks = watch(engine, 20);
    const [roar] = ticksWhere(ticks, ({ clips }) => clips.includes('roar'));
    expect(roar).toBe(7);
    const orbs = ticksWhere(ticks, launched);
    expect(orbs.filter((tick) => tick > roar)[0]).toBe(roar + ORB_AFTER_ROAR);
    // The roar's debris on its tick, the pathfinder 3 ticks later (`LEVIATHAN_PATHFINDER_SPAWNS`).
    expect(ticksWhere(ticks, ({ chat }) => chat.includes('The Leviathan focuses on you intensely...'))).toEqual([
      roar + PATHFINDER_SPAWN_DELAY_TICKS,
    ]);
    expect([...ticks.values()].flatMap(({ chat }) => chat)).not.toContain('The Leviathan becomes enraged!');
  });
});

describe('Awakened Leviathan sounds', () => {
  const lightning = (tick: number) => tick - LEVIATHAN_LIGHTNING.wound;

  interface Heard {
    readonly tick: number;
    readonly cue: LeviathanAudioCue;
    readonly position?: Coordinate;
  }
  function listen(engine: SimulationEngine, endTick: number, target: Target = START_TILE): Heard[] {
    const heard: Heard[] = [];
    while (engine.currentTick < endTick) {
      advance(engine, target);
      for (const event of engine.getLastTickEvents()) {
        if (event.type !== LEVIATHAN_AUDIO_EVENT) continue;
        const { cue, position } = event as unknown as { cue: LeviathanAudioCue; position?: Coordinate };
        heard.push({ tick: engine.currentTick, cue, ...(position ? { position } : {}) });
      }
    }
    return heard;
  }
  const ticksOf = (heard: readonly Heard[], cue: LeviathanAudioCue) =>
    heard.filter((entry) => entry.cue === cue).map(({ tick }) => tick);

  it('sounds its spawn, and each orb launch by its style, on the launch tick', () => {
    const engine = createRun();
    const cue: Record<number, string> = {
      [LEVIATHAN_SPOTANIMS.rangedOrb]: 'rangedLaunch',
      [LEVIATHAN_SPOTANIMS.magicOrb]: 'magicLaunch',
      [LEVIATHAN_SPOTANIMS.meleeOrb]: 'meleeLaunch',
    };
    const launches: string[] = [];
    const heard: Heard[] = [];
    while (engine.currentTick < 20) {
      heard.push(...listen(engine, engine.currentTick + 1));
      for (const { spotAnimId } of visuals(engine).flatMap(({ projectiles }) => projectiles)) {
        launches.push(`${engine.currentTick} ${cue[spotAnimId]}`);
      }
    }
    expect(ticksOf(heard, 'spawn')).toEqual([1]);
    expect(launches.length).toBeGreaterThan(3);
    expect(heard.filter(({ cue: c }) => c.endsWith('Launch')).map(({ tick, cue: c }) => `${tick} ${c}`)).toEqual(
      launches,
    );
  });

  it('lands each rock 6, 7 or 8 ticks after the roar for its 20, 50 or 80 cycle graphic, sounding on its tile (P1)', () => {
    const engine = createRun();
    const roarTick = 21;
    runTo(engine, roarTick - 1);
    engine.advanceTick(START_TILE);
    const graphics = visuals(engine).flatMap((event) => event.graphics);
    const debris = snapshot(engine).visuals.debris;
    const delayOf = new Map(
      graphics.map(({ target, delayCycles }) => [target.kind === 'tile' ? target.position.join(',') : '', delayCycles]),
    );
    expect(new Set(debris.map(({ tile }) => delayOf.get(tile.join(','))))).toEqual(new Set([20, 50, 80]));
    for (const { tile, thrownTick, landTick, permanent } of debris) {
      const delay = delayOf.get(tile.join(','));
      expect(landTick - thrownTick, tile.join(',')).toBe({ 20: 6, 50: 7, 80: 8 }[delay ?? 0]);
      if (permanent) expect(landTick - thrownTick).toBe(LEVIATHAN_DEBRIS_FALL_TICKS);
    }
    // Step well clear of the plus so no push moves the player into a later landing.
    const heard = listen(engine, roarTick + 8);
    const landings = heard.filter(({ cue }) => cue === 'rockLanding');
    expect(landings.map(({ tick, position }) => `${tick} ${position?.join(',')}`).sort()).toEqual(
      debris.map(({ tile, landTick }) => `${landTick} ${tile.join(',')}`).sort(),
    );
  });

  it('cries and sounds the Lightning Barrage: start on the wound, spin, every beam tick and each orb landing', () => {
    // South-east, where the beam turns onto a spoke: an orb burst.
    const tile: Coordinate = [37, 30];
    const run = stunnableRun();
    const w = wound(run, 9, tile);
    const beams: number[] = [];
    const orbs: string[] = [];
    const heard: Heard[] = [];
    while (run.engine.currentTick < w + lightning(LEVIATHAN_LIGHTNING.nextOrb)) {
      heard.push(...listen(run.engine, run.engine.currentTick + 1, tile));
      for (const { spotAnimId, target } of visuals(run.engine).flatMap(({ graphics }) => graphics)) {
        if (spotAnimId === LEVIATHAN_SPOTANIMS.lightningCharge) beams.push(run.engine.currentTick);
        if (spotAnimId === LEVIATHAN_SPOTANIMS.lightningOrbLanding && target.kind === 'tile') {
          orbs.push(`${run.engine.currentTick} ${target.position.join(',')}`);
        }
      }
    }
    expect(ticksOf(heard, 'stunCry')).toEqual([w]);
    expect(ticksOf(heard, 'lightningStart')).toEqual([w]);
    expect(ticksOf(heard, 'spinStart')).toEqual([w + 3]);
    expect(beams.length).toBeGreaterThan(20);
    expect(ticksOf(heard, 'beam')).toEqual(beams);
    expect(orbs.length).toBeGreaterThan(0);
    expect(
      heard.filter(({ cue }) => cue === 'orbLanding').map(({ tick, position }) => `${tick} ${position?.join(',')}`),
    ).toEqual(orbs);
    expect(ticksOf(heard, 'spitStart')).toEqual([]);
  });

  it('sounds the Smoke Blast: start, each spit, the first landing on a tile, the explosion start and the blast', () => {
    const run = stunnableRun();
    const first = wound(run, 9);
    const resume = first + lightning(LEVIATHAN_LIGHTNING.nextOrb);
    runTo(run.engine, resume);
    const w = wound(run, resume + 1);
    const firstLandings: string[] = [];
    const heard: Heard[] = [];
    while (run.engine.currentTick < w + 20) {
      heard.push(...listen(run.engine, run.engine.currentTick + 1));
      for (const { spotAnimId, target, delayCycles } of visuals(run.engine).flatMap(({ graphics }) => graphics)) {
        // The landing graphic shows only for the first spit at a tile, the flight's 2 ticks after its launch.
        if (spotAnimId === LEVIATHAN_SPOTANIMS.smokeSpitLanding && target.kind === 'tile') {
          firstLandings.push(`${run.engine.currentTick + delayCycles / 30} ${target.position.join(',')}`);
        }
      }
    }
    expect(ticksOf(heard, 'lightningStart')).toEqual([]);
    expect(ticksOf(heard, 'spitStart')).toEqual([w + 3]);
    expect(ticksOf(heard, 'spit')).toHaveLength(10);
    expect(ticksOf(heard, 'explosionStart')).toEqual([w + 13]);
    expect(ticksOf(heard, 'explosion')).toEqual([w + 16]);
    const spitLandings = heard.filter(({ cue, tick }) => cue === 'rockLanding' && tick > w + 3 && tick <= w + 16);
    expect(spitLandings.length).toBeGreaterThan(0);
    expect(spitLandings.map(({ tick, position }) => `${tick} ${position?.join(',')}`)).toEqual(firstLandings);
  });

  it('cries twice on a wound that brings the enrage, rumbles with the enrage debris, and cries with the enrage roar (P1, P2)', () => {
    const run = stunnableRun();
    const w = wound(run, 9);
    run.engine.setBossHp(ENRAGE_HP);
    const heard = listen(run.engine, w + 5);
    expect(ticksOf(heard, 'stunCry')).toEqual([w, w, w + 2]);
    expect(ticksOf(heard, 'roarRumble')).toEqual([w + 1]);
    expect(ticksOf(heard, 'lightningStart')).toEqual([]);
  });

  it('shows and sounds each orb that hurts the player by its style, on them at height 100, and none it blocks', () => {
    const engine = createRun();
    const heard: Heard[] = [];
    const shown: string[] = [];
    while (engine.currentTick < 60) {
      heard.push(...listen(engine, engine.currentTick + 1));
      for (const { spotAnimId, target, delayCycles, height } of visuals(engine).flatMap(({ graphics }) => graphics)) {
        if (target.kind !== 'attached' || target.actorId !== 'player') continue;
        expect({ delayCycles, height }).toEqual({ delayCycles: 0, height: 100 });
        shown.push(`${engine.currentTick} ${spotAnimId}`);
      }
    }
    const hurt = engine
      .getState()
      .damageHistory.filter(
        ({ sourceNpcTypeId, effectiveDamage }) => sourceNpcTypeId === LEVIATHAN_NPC_ID && effectiveDamage > 0,
      );
    const style = { magic: 'magic', range: 'ranged', melee: 'melee' } as const;
    expect(new Set(hurt.map(({ attackType }) => attackType))).toEqual(new Set(['magic', 'range', 'melee']));
    expect(heard.filter(({ cue }) => cue.endsWith('Impact')).map(({ tick, cue }) => `${tick} ${cue}`)).toEqual(
      hurt.map(({ tick, attackType }) => `${tick} ${style[attackType as keyof typeof style]}Impact`),
    );
    const graphic = { magic: 2492, range: 2490, melee: 2491 } as const;
    expect(shown).toEqual(hurt.map(({ tick, attackType }) => `${tick} ${graphic[attackType as keyof typeof graphic]}`));
  });

  it('shows and sounds no impact for a bite (N: 3 bites)', () => {
    const engine = createRun();
    // Beside the pool, where it bites rarely (`LEVIATHAN_BITE_CHANCE`), so long enough for a few.
    const BITE_TILE: Coordinate = [33, 31];
    const bites: number[] = [];
    const heard: Heard[] = [];
    const shown: number[] = [];
    while (engine.currentTick < 1500) {
      heard.push(...listen(engine, engine.currentTick + 1, BITE_TILE));
      if (clips(engine).includes('bite')) bites.push(engine.currentTick);
      for (const { target } of visuals(engine).flatMap(({ graphics }) => graphics)) {
        if (target.kind === 'attached' && target.actorId === 'player') shown.push(engine.currentTick);
      }
    }
    const biteHits = bites.map((tick) => tick + LEVIATHAN_BITE_HIT_DELAY_TICKS);
    const hurtByBite = engine
      .getState()
      .damageHistory.filter(
        ({ tick, effectiveDamage, attackType }) =>
          biteHits.includes(tick) && attackType === 'melee' && effectiveDamage > 0,
      );
    expect(hurtByBite.length).toBeGreaterThan(0);
    for (const { tick } of hurtByBite) {
      expect(shown, `bite hit ${tick}`).not.toContain(tick);
      expect(ticksOf(heard, 'meleeImpact'), `bite hit ${tick}`).not.toContain(tick);
    }
  });

  it('sounds its hit on its centre once a tick, zeros included, and its death', () => {
    const encounter = new LeviathanEncounter(7);
    const emitted: { cue: string; position?: Coordinate }[] = [];
    const ctx = {
      world: { getNpc: () => undefined, getPlayer: () => undefined },
      tickEvents: { emit: (event: { cue: string; position?: Coordinate }) => emitted.push(event) },
    } as unknown as EncounterPlayerAttackContext;
    const hit = (tick: number, effectiveDamage: number) =>
      encounter.onPlayerAttackResolved(
        {
          tick,
          sourceId: 'player',
          targetId: LEVIATHAN_ID,
          attackType: 'range',
          baseDamage: effectiveDamage,
          effectiveDamage,
          hpBefore: 100,
          hpAfter: 100 - effectiveDamage,
        },
        ctx,
      );
    hit(5, 0);
    hit(5, 12);
    hit(6, 3);
    expect(emitted).toEqual([
      { type: LEVIATHAN_AUDIO_EVENT, cue: 'bossHit', position: LEVIATHAN_CENTER },
      { type: LEVIATHAN_AUDIO_EVENT, cue: 'bossHit', position: LEVIATHAN_CENTER },
    ]);
    emitted.length = 0;
    encounter.onNpcDefeated({ npcId: LEVIATHAN_ID, tick: 7 }, ctx as never, 'external-owned');
    expect(emitted).toEqual([{ type: LEVIATHAN_AUDIO_EVENT, cue: 'death', position: LEVIATHAN_CENTER }]);
  });
});

describe('Awakened Leviathan presentation', () => {
  interface Heard {
    readonly tick: number;
    readonly cue: LeviathanAudioCue;
  }
  function cues(engine: SimulationEngine): LeviathanAudioCue[] {
    return engine
      .getLastTickEvents()
      .filter((event) => event.type === LEVIATHAN_AUDIO_EVENT)
      .map((event) => (event as unknown as { cue: LeviathanAudioCue }).cue);
  }
  const ROCK_GRAPHICS = new Set<number>([
    LEVIATHAN_SPOTANIMS.rockBreak,
    LEVIATHAN_SPOTANIMS.rockBreakAlt,
    LEVIATHAN_SPOTANIMS.rockStay,
    LEVIATHAN_SPOTANIMS.rockStay2,
    LEVIATHAN_SPOTANIMS.rockStay3,
    LEVIATHAN_SPOTANIMS.rockStay4,
  ]);
  /** The ticks debris was thrown on, each roar clip played on, and the sounds heard, up to `endTick`. */
  function watchRoars(engine: SimulationEngine, endTick: number) {
    const debris: number[] = [];
    const roars: number[] = [];
    const heard: Heard[] = [];
    while (engine.currentTick < endTick) {
      advance(engine);
      const tick = engine.currentTick;
      if (visuals(engine).some(({ graphics }) => graphics.some(({ spotAnimId }) => ROCK_GRAPHICS.has(spotAnimId)))) {
        debris.push(tick);
      }
      if (clips(engine).includes('roar')) roars.push(tick);
      heard.push(...cues(engine).map((cue) => ({ tick, cue })));
    }
    const ticksOf = (cue: LeviathanAudioCue) => heard.filter((entry) => entry.cue === cue).map(({ tick }) => tick);
    return { debris, roars, ticksOf };
  }

  it("rumbles on every volley roar's debris tick and cries with its roar clip, there or a tick later (N, recordings)", () => {
    const { debris, roars, ticksOf } = watchRoars(createRun(), 62);
    // A 2-tick volley's roar comes with its debris; a 1-tick volley's ends its loop with the debris and roars next tick.
    expect(roars.filter((tick) => debris.includes(tick)).length).toBeGreaterThan(0);
    expect(roars.filter((tick) => debris.includes(tick - 1)).length).toBeGreaterThan(0);
    expect(ticksOf('roarRumble')).toEqual(debris);
    expect(ticksOf('stunCry')).toEqual(roars);
  });

  it("neither rumbles nor cries on the enrage's continuing debris (P1 7138, 7148 and 7158)", () => {
    const { debris, roars, ticksOf } = watchRoars(createRun('enrage'), 30);
    expect(debris.length).toBeGreaterThan(1);
    expect(roars).toEqual([]);
    expect(ticksOf('roarRumble')).toEqual([]);
    expect(ticksOf('stunCry')).toEqual([]);
  });

  it("shows the stun's pose and graphic 2379 (30 cycles on) the tick after its chat, the throw's clip due first (P1, P2, N)", () => {
    const encounter = new LeviathanEncounter(7);
    let boss: NpcActor | undefined;
    const processNpcTick = encounter.processNpcTick.bind(encounter);
    encounter.processNpcTick = (actor, ctx) => {
      if (actor.id === LEVIATHAN_ID) boss = actor;
      return processNpcTick(actor, ctx);
    };
    const engine = new SimulationEngine({ encounter, mechanics: { infiniteHealth: true }, combatSeed: 42 });
    // An orb on 7 plays its single clip on 8, the tick the stun takes hold.
    runTo(engine, 6);
    encounter.onPlayerAttackStarted(
      {
        tick: 6,
        sourceId: 'player',
        targetId: LEVIATHAN_ID,
        attackType: 'magic',
        attackKind: 'magic_shadow',
        accurate: true,
        rolledDamage: 10,
        spellId: 'Shadow Barrage',
      },
      {
        world: {
          getNpc: (id: string) => (id === LEVIATHAN_ID ? boss : undefined),
          getPlayer: () => ({ position: START_TILE }),
        },
        tickEvents: { emit: () => {} },
        resetPlayerAttackDelay: () => {},
      } as unknown as EncounterPlayerAttackContext,
    );
    const landTick = 6 + LEVIATHAN_STUN_DELAY_TICKS;
    const stunGraphics = () =>
      visuals(engine)
        .flatMap(({ graphics }) => graphics)
        .filter(({ spotAnimId }) => spotAnimId === LEVIATHAN_SPOTANIMS.stunImpact);
    runTo(engine, landTick);
    const chat = engine
      .getLastTickEvents()
      .filter((event): event is Extract<CoreGameEvent, { type: 'game_message' }> => event.type === 'game_message')
      .flatMap(({ segments }) => segments.map(({ text }) => text));
    expect(chat).toContain('Your spell stuns the Leviathan!');
    expect(clips(engine)).toEqual(['projectileSingle']);
    expect(stunGraphics()).toEqual([]);
    // The stun itself holds from the landing tick, as before.
    expect(snapshot(engine).state.stunnedUntilTick).toBe(landTick + 1 + LEVIATHAN_STUN_TICKS);
    advance(engine);
    expect(clips(engine)).toEqual(['stunIdle']);
    expect(stunGraphics()).toEqual([
      {
        spotAnimId: LEVIATHAN_SPOTANIMS.stunImpact,
        target: { kind: 'attached', actorId: LEVIATHAN_ID },
        delayCycles: 30,
        height: 0,
      },
    ]);
  });

  it('starts the Lightning Barrage spin 30 cycles into its tick (P1 6 of 6, P2 1 of 1)', () => {
    const run = stunnableRun();
    const w = wound(run, 9);
    runTo(run.engine, w + 3);
    const spin = visuals(run.engine)
      .flatMap(({ animations }) => animations)
      .filter(({ actorId, clipId }) => actorId === LEVIATHAN_ID && clipId === 'spinStart');
    expect(spin.map(({ delayCycles }) => delayCycles)).toEqual([30]);
  });

  it("raises the pathfinder's arrival 124 above the ground (P1 7130, P2 2853)", () => {
    const engine = createRun();
    runTo(engine, 5);
    engine.setBossHp(ENRAGE_HP);
    const arrival: number[] = [];
    while (engine.currentTick < 12) {
      advance(engine);
      for (const { spotAnimId, height } of visuals(engine).flatMap(({ graphics }) => graphics)) {
        if (spotAnimId === LEVIATHAN_SPOTANIMS.pathfinderArrival) arrival.push(height);
      }
    }
    expect(arrival).toHaveLength(20);
    expect(new Set(arrival)).toEqual(new Set([124]));
  });

  it("marks the blockers a spit left in the snapshot, apart from a roar's rubble", () => {
    const roared = createRun();
    runTo(roared, 30);
    expect(snapshot(roared).visuals.blockers.length).toBeGreaterThan(0);
    expect(snapshot(roared).visuals.spitBlockers).toEqual([]);

    const run = stunnableRun();
    wound(run, 9);
    const resume = 11 + (LEVIATHAN_LIGHTNING.nextOrb - LEVIATHAN_LIGHTNING.wound);
    runTo(run.engine, resume);
    const before = new Set(snapshot(run.engine).visuals.blockers.map((tile) => tile.join(',')));
    const w = wound(run, resume + 1);
    runTo(run.engine, w + 20);
    const { blockers, spitBlockers } = snapshot(run.engine).visuals;
    const left = blockers.map((tile) => tile.join(',')).filter((tile) => !before.has(tile));
    expect(left.length).toBeGreaterThan(0);
    expect(spitBlockers.map((tile) => tile.join(',')).sort()).toEqual(left.sort());
  });
});
