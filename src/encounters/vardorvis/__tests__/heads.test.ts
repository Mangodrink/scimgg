import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isNpcTargetable } from '../../../core/actors/NpcActor';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../../core/events/gameMessages';
import { mulberry32 } from '../../../core/rng';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  HEAD_FLIGHT_CYCLES,
  HEAD_FLIGHT_TICKS,
  HEAD_GAZE_MESSAGE,
  HEAD_IMPACT_HEIGHT,
  HEAD_LAUNCH_DELAY_CYCLES,
  HEAD_LOCKOUT_TICKS,
  HEAD_MAX_HIT,
  HEAD_MIN_HIT,
  HEAD_PAIR_HP,
  HEAD_PRAYER_DRAIN,
  HEAD_SPOTANIMS,
  HEAD_START_HP,
  type HeadStyle,
  MELEE_RESUME_AFTER_HEAD_TICKS,
  SECOND_HEAD_LINGER_TICKS,
  VARDORVIS_HEAD_NPC_ID,
} from '../../../npcs/vardorvis/head';
import { getVardorvisState, VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { BESIDE_BOSS_TILE, HEAD_AREA } from '../arena';
import { toLocal, VARDORVIS_NPC_IDS, VARDORVIS_SPOTANIMS } from '../constants';
import {
  attackEnrage,
  ENRAGE_BELOW_HP,
  ENRAGE_PAIR_CHANCE,
  enragedSwingCarriesPair,
  HEAD_MIN_PLAYER_DISTANCE,
  HEAD_PAIR_GAP_TICKS,
  HEAD_SINGLE_GAP_TICKS,
  HEAD_WAVE_CHANCE,
  headGapTicks,
  headVolley,
  LATE_HEAD_WAVE_BELOW_HP,
  LATE_HEAD_WAVE_CHANCE,
  pickHeadTile,
  waveCarriesVolley,
} from '../specials';
import { DASH_CLIP, dashCount, SPIKE_DAMAGE_SOURCE } from '../spikes';
import { STRANGLE_CLIPS } from '../strangle';
import { AXE_DAMAGE_SOURCE, HEAD_DAMAGE_SOURCE, VardorvisEncounter } from '../VardorvisEncounter';
import {
  VARDORVIS_AXE_WAVES,
  VARDORVIS_HEADS,
  VARDORVIS_HEALS,
  VARDORVIS_MELEE_SWINGS,
  VARDORVIS_PACKET_FIGHTS,
  VARDORVIS_PACKET_HEAD_HITS,
  VARDORVIS_PLAYER_HITS,
  VARDORVIS_PRAYER_LOCKOUT,
} from './fixtures/vardorvisCapture';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

const ATTEMPTS = ['A1', 'A2'] as const;
const PROTECTS: Record<HeadStyle, PrayerType> = { magic: PrayerType.ProtectMagic, ranged: PrayerType.ProtectRange };

function createRun(seed: number): SimulationEngine {
  const engine = new SimulationEngine({
    encounter: new VardorvisEncounter(seed),
    mechanics: { infiniteHealth: true },
    combatSeed: 42,
    startPos: BESIDE_BOSS_TILE,
  });
  engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
  return engine;
}

function world(engine: SimulationEngine) {
  return engine['worldState'];
}

/** His health per run, set again before each watched tick: his heals off the player's hits would otherwise lift him back over the thresholds. */
const pinnedHp = new WeakMap<SimulationEngine, number>();

/** Attacks until he wakes, then stops attacking, and pins his health. Returns the tick of his first swing. */
function wakeAt(engine: SimulationEngine, hp: number): number {
  engine.setAttackTarget(VARDORVIS_ID);
  for (let guard = 0; guard < 30; guard++) {
    engine.advanceTick(BESIDE_BOSS_TILE);
    const boss = world(engine).getNpc(VARDORVIS_ID);
    const first = boss ? getVardorvisState(boss)?.firstActionTick : null;
    if (first !== null && first !== undefined) {
      engine.setAttackTarget(null);
      engine.setBossHp(hp);
      pinnedHp.set(engine, hp);
      return first;
    }
  }
  throw new Error('Vardorvis never woke');
}

interface Launch {
  tick: number;
  style: HeadStyle;
  startDelayCycles: number;
  endDelayCycles: number;
}

interface Watched {
  launches: Launch[];
  /** Head NPC id to its spawn and removal ticks. */
  heads: Map<string, { spawn: number; removed: number | null }>;
  swings: number[];
  /** Ticks of his dash clip. */
  dashes: number[];
  /** Ticks of his Strangle's entangle clip. */
  entangles: number[];
  waves: number[];
}

/** Advances to `endTick` on `tile`, recording head launches (from their projectile cues), head NPCs, his swings and the tendril waves. `onTick` runs before each tick with the record so far, `afterTick` after it. */
function watch(
  engine: SimulationEngine,
  endTick: number,
  tile: Coordinate = BESIDE_BOSS_TILE,
  onTick?: (next: number, seen: Watched) => void,
  afterTick?: (tick: number) => void,
): Watched {
  const seen: Watched = { launches: [], heads: new Map(), swings: [], dashes: [], entangles: [], waves: [] };
  while (engine.currentTick < endTick && engine.canAdvance()) {
    const hp = pinnedHp.get(engine);
    if (hp !== undefined) engine.setBossHp(hp);
    onTick?.(engine.currentTick + 1, seen);
    engine.advanceTick(tile);
    const tick = engine.currentTick;
    afterTick?.(tick);
    for (const event of engine.getLastTickEvents()) {
      if (!isEncounterVisualEvent(event)) continue;
      if (event.animations.some((cue) => cue.actorId === VARDORVIS_ID && cue.clipId === 'attack'))
        seen.swings.push(tick);
      if (event.animations.some((cue) => cue.actorId === VARDORVIS_ID && cue.clipId === DASH_CLIP))
        seen.dashes.push(tick);
      if (event.animations.some((cue) => cue.actorId === VARDORVIS_ID && cue.clipId === STRANGLE_CLIPS.start))
        seen.entangles.push(tick);
      for (const cue of event.projectiles) {
        const style = (Object.keys(HEAD_SPOTANIMS) as HeadStyle[]).find(
          (key) => HEAD_SPOTANIMS[key].projectile === cue.spotAnimId,
        );
        if (style) {
          seen.launches.push({
            tick,
            style,
            startDelayCycles: cue.startDelayCycles,
            endDelayCycles: cue.endDelayCycles,
          });
        }
      }
    }
    const present = new Set<string>();
    for (const npc of world(engine).getNpcs()) {
      if (npc.npcTypeId === VARDORVIS_NPC_IDS.tendril && npc.spawnTick === tick && !seen.waves.includes(tick)) {
        seen.waves.push(tick);
      }
      if (npc.npcTypeId !== VARDORVIS_HEAD_NPC_ID) continue;
      present.add(npc.id);
      if (!seen.heads.has(npc.id)) seen.heads.set(npc.id, { spawn: tick, removed: null });
    }
    for (const [id, head] of seen.heads) if (head.removed === null && !present.has(id)) head.removed = tick;
  }
  return seen;
}

const headHits = (engine: SimulationEngine) =>
  engine.getState().damageHistory.filter((hit) => hit.targetId === 'player' && hit.source === HEAD_DAMAGE_SOURCE);

/** The first head of a seeded run at `hp`, with the prayer the player switches to as it launches, and the player's prayer state after each tick. */
function firstHead(seed: number, hp: number, prayer: (style: HeadStyle) => PrayerType | null) {
  const engine = createRun(seed);
  const swing = wakeAt(engine, hp);
  let launch: Launch | undefined;
  const after = new Map<number, { points: number; prayer: PrayerType | null }>();
  watch(
    engine,
    swing + 60,
    BESIDE_BOSS_TILE,
    (_next, seen) => {
      if (!launch && seen.launches.length > 0) {
        launch = seen.launches[0];
        engine.applyAction({ type: 'protectionPrayer', prayer: prayer(launch.style) });
      }
    },
    (tick) => {
      const player = world(engine).getPlayer();
      after.set(tick, { points: player?.prayerState.points ?? -1, prayer: player?.activePrayer ?? null });
    },
  );
  if (!launch) throw new Error(`seed ${seed}: no head`);
  return { engine, launch, landTick: launch.tick + HEAD_FLIGHT_TICKS, after };
}

describe("Vardorvis' Head: recorded facts", () => {
  it('flies 15 + 75 cycles in every recorded head, which the engine lands 3 ticks after launch', () => {
    for (const attempt of ATTEMPTS) {
      for (const head of VARDORVIS_HEADS[attempt]) {
        expect([head.launchCycleDelay, head.flightCycles]).toEqual([HEAD_LAUNCH_DELAY_CYCLES, HEAD_FLIGHT_CYCLES]);
        // The projectile_end record and the hitsplat come one client tick after the server's impact tick.
        expect(head.landTick - head.spawnTick).toBe(HEAD_FLIGHT_TICKS + 1);
      }
    }
    expect(HEAD_FLIGHT_TICKS).toBe(3);
  });

  it('launches each volley with a melee swing, the pair second a tick later in the opposite style', () => {
    for (const attempt of ATTEMPTS) {
      const heads = VARDORVIS_HEADS[attempt];
      const swings: readonly number[] = VARDORVIS_MELEE_SWINGS[attempt];
      heads.forEach((head, i) => {
        const previous = heads[i - 1];
        if (previous && head.spawnTick === previous.spawnTick + 1) {
          expect(head.projectile).not.toBe(previous.projectile);
          expect(head.hpRatio).toBeLessThan(50);
        } else {
          expect(swings).toContain(head.spawnTick);
        }
      });
    }
  });

  it('rides each later volley on the first swing in its wave 14 ticks after the last volley, 10 for a pair, in the recordings and the packet logs', () => {
    interface Fight {
      label: string;
      waves: number[];
      swings: number[];
      /** Volley tick to whether it was a pair. */
      volleys: [number, boolean][];
      /** The gap a swing would need, by the health he had then. */
      gapAt: (swing: number, pair: boolean) => number;
    }
    const fights: Fight[] = [
      ...ATTEMPTS.map((attempt): Fight => {
        const heads = VARDORVIS_HEADS[attempt];
        return {
          label: attempt,
          waves: VARDORVIS_AXE_WAVES[attempt].map((wave) => wave.tendrilTick),
          swings: [...VARDORVIS_MELEE_SWINGS[attempt]],
          volleys: heads
            .filter((head, i) => i === 0 || head.spawnTick !== heads[i - 1].spawnTick + 1)
            .map((head) => [head.spawnTick, head.hpRatio < 50]),
          // The recordings carry his health only on the heads, so by the volley's own size.
          gapAt: (_swing, pair) => (pair ? HEAD_PAIR_GAP_TICKS : HEAD_SINGLE_GAP_TICKS),
        };
      }),
      ...(['P1', 'P2'] as const).map((log): Fight => {
        const fight = VARDORVIS_PACKET_FIGHTS[log];
        const hp = new Map(fight.attacks.map(([tick, , health]) => [tick, health]));
        const enrage = fight.attacks.find(([, , health]) => health < ENRAGE_BELOW_HP)?.[0] ?? Infinity;
        return {
          label: log,
          waves: fight.waves.map(([tick]) => tick),
          swings: fight.attacks.filter(([, kind]) => kind === 'swing').map(([tick]) => tick),
          // His enrage pairs ride swings, not waves.
          volleys: fight.volleys.filter(([tick]) => tick <= enrage).map(([tick, heads]) => [tick, heads === 2]),
          gapAt: (swing) => headGapTicks(hp.get(swing) ?? Infinity),
        };
      }),
    ];
    let checked = 0;
    for (const { label, waves, swings, volleys, gapAt } of fights) {
      volleys.forEach(([tick, pair], i) => {
        expect(swings, `${label} ${tick}`).toContain(tick);
        if (i === 0) return;
        const last = volleys[i - 1][0];
        expect(tick - last, `${label} ${tick}`).toBeGreaterThanOrEqual(gapAt(tick, pair));
        const wave = waves.filter((w) => w <= tick).pop() as number;
        const next = waves.find((w) => w > wave) ?? Infinity;
        expect(tick, `${label} ${tick}`).toBeLessThan(next);
        // No earlier swing in its wave was far enough out.
        const passed = swings.filter((swing) => swing >= wave && swing < tick && swing - last >= gapAt(swing, pair));
        expect(passed, `${label} ${tick}`).toEqual([]);
        checked++;
      });
    }
    // A1 8, A2 7, and before his enrage P1 12 and P2 11.
    expect(checked).toBe(38);
  });

  it('starts the volleys on his first swing below 1,134 health in both packet logs, with or without a wave', () => {
    for (const log of ['P1', 'P2'] as const) {
      const { attacks, volleys, waves } = VARDORVIS_PACKET_FIGHTS[log];
      const first = attacks.find(([, kind, hp]) => kind === 'swing' && hp < HEAD_START_HP)?.[0];
      expect(volleys[0][0], log).toBe(first);
      // Not the first swing at or after a wave below 1,134 health, which comes later.
      const wave = waves.find(([, hp]) => hp < HEAD_START_HP)?.[0] as number;
      expect(attacks.find(([tick, kind]) => kind === 'swing' && tick >= wave)?.[0], log).toBeGreaterThan(
        first as number,
      );
    }
  });

  it('puts a volley on the wave after every Strangle in the recordings and the packet logs', () => {
    let strangles = 0;
    for (const log of ['P1', 'P2'] as const) {
      const { attacks, volleys, waves } = VARDORVIS_PACKET_FIGHTS[log];
      for (const [entangle] of attacks.filter(([, kind]) => kind === 'entangle')) {
        const wave = waves.find(([tick]) => tick > entangle)?.[0] as number;
        const next = waves.find(([tick]) => tick > wave)?.[0] ?? Infinity;
        expect(
          volleys.some(([tick]) => tick >= wave && tick < next),
          `${log} ${entangle}`,
        ).toBe(true);
        strangles++;
      }
    }
    for (const attempt of ATTEMPTS) {
      const waves = VARDORVIS_AXE_WAVES[attempt].map((wave) => wave.tendrilTick);
      const heads = VARDORVIS_HEADS[attempt].map((head) => head.spawnTick);
      // A Strangle leaves 17 or more ticks between two waves.
      waves.forEach((wave, i) => {
        if (i === 0 || wave - waves[i - 1] < 17) return;
        const next = waves[i + 1] ?? Infinity;
        expect(
          heads.some((tick) => tick >= wave && tick < next),
          `${attempt} ${wave}`,
        ).toBe(true);
        strangles++;
      });
    }
    expect(strangles).toBe(11);
  });

  it('enrages after his first attack below 280 health: 3 darts a dash and a pair on nearly every swing from the next', () => {
    const skipped: string[] = [];
    for (const log of ['P1', 'P2'] as const) {
      const { attacks, volleys } = VARDORVIS_PACKET_FIGHTS[log];
      const pairs = new Set(volleys.filter(([, heads]) => heads === 2).map(([tick]) => tick));
      let enraged = false;
      let hiddenSwing = -1;
      for (const attack of attacks) {
        const [tick, kind, hp] = attack;
        const { now, after } = attackEnrage(enraged, hp);
        enraged = after;
        if (attack[1] === 'dash') expect(attack[3], `${log} ${tick}`).toBe(dashCount(hp, now));
        if (kind === 'entangle') hiddenSwing = tick + 3;
        if (kind !== 'swing' || !now || tick === hiddenSwing) continue;
        // P1 ends with the player's death on 339: its 341 volley has a first head only.
        if (!pairs.has(tick) && !(log === 'P1' && tick === 341)) skipped.push(`${log} ${tick}`);
      }
    }
    expect(skipped).toEqual(['P2 299', 'P2 335']);
    expect(ENRAGE_BELOW_HP).toBe(280);
    expect(attackEnrage(false, 280)).toEqual({ now: false, after: false });
    expect(attackEnrage(false, 279)).toEqual({ now: false, after: true });
    expect(attackEnrage(true, 300)).toEqual({ now: true, after: true });
  });

  it('hits for 4 to 6 when unblocked, and never heals him', () => {
    const hits = ATTEMPTS.flatMap((attempt) =>
      VARDORVIS_PLAYER_HITS[attempt].filter((hit) => hit.cause === 'head').map((hit) => ({ attempt, ...hit })),
    );
    expect(hits.map((hit) => hit.amount)).toEqual([6, 5]);
    for (const hit of hits) {
      const heals = VARDORVIS_HEALS[hit.attempt].filter((heal) => heal.tick === hit.tick || heal.tick === hit.tick + 1);
      expect(heals).toEqual([]);
    }
    const amounts = [...hits, ...VARDORVIS_PACKET_HEAD_HITS].map((hit) => hit.amount);
    expect(Math.min(...amounts)).toBe(HEAD_MIN_HIT);
    expect(Math.max(...amounts)).toBe(HEAD_MAX_HIT);
    expect([HEAD_MIN_HIT, HEAD_MAX_HIT]).toEqual([4, 6]);
  });

  it('locks overheads for the three ticks from the impact, as A2 shows', () => {
    const head = VARDORVIS_HEADS.A2.find((h) => h.landTick === 247);
    const impact = (head?.spawnTick ?? 0) + HEAD_FLIGHT_TICKS;
    expect(VARDORVIS_PRAYER_LOCKOUT.messageTicks).toEqual(
      Array.from({ length: HEAD_LOCKOUT_TICKS }, (_, i) => impact + i),
    );
  });
});

const chebyshev = (a: readonly number[], b: readonly number[]) =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const tileKey = ([x, y]: readonly number[]) => `${x},${y}`;

describe("Vardorvis' Head: tiles", () => {
  const heads = ATTEMPTS.flatMap((attempt) => VARDORVIS_HEADS[attempt]);

  it('rose 2 to 7 tiles from the player in every recording, never beside or under them', () => {
    const distances = heads.map((head) => chebyshev(head.tile, head.playerTile));
    expect(Math.min(...distances)).toBe(HEAD_MIN_PLAYER_DISTANCE);
    expect(Math.max(...distances)).toBe(7);
  });

  it('rises within the central 5 by 5 that held all 72 packet-log heads and 17 of the 20 recorded ones', () => {
    const area = new Set(HEAD_AREA.map(tileKey));
    expect(area.size).toBe(25);
    for (let x = 1127; x <= 1131; x++)
      for (let y = 3416; y <= 3420; y++) expect(area.has(tileKey(toLocal([x, y])))).toBe(true);
    const outside = heads.filter((head) => !area.has(tileKey(toLocal(head.tile)))).map((head) => head.tile);
    expect(outside).toEqual([
      [1130, 3421],
      [1134, 3418],
      [1132, 3418],
    ]);
  });

  it('picks uniformly among the central tiles 2 or more from the player and off the boss, else the farthest', () => {
    const player: Coordinate = toLocal([1129, 3418]);
    const boss: Coordinate[] = [
      toLocal([1131, 3420]),
      toLocal([1132, 3420]),
      toLocal([1131, 3421]),
      toLocal([1132, 3421]),
    ];
    const random = mulberry32(5);
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const tile = pickHeadTile(HEAD_AREA, player, boss, random);
      expect(chebyshev(tile, player)).toBeGreaterThanOrEqual(HEAD_MIN_PLAYER_DISTANCE);
      expect(boss.map(tileKey)).not.toContain(tileKey(tile));
      seen.add(tileKey(tile));
    }
    const allowed = HEAD_AREA.filter(
      (tile) => chebyshev(tile, player) >= HEAD_MIN_PLAYER_DISTANCE && !boss.some((b) => tileKey(b) === tileKey(tile)),
    );
    expect(seen.size).toBe(allowed.length);
    // With nothing 2 away the head takes the farthest tile.
    const near: Coordinate[] = [player, [player[0] + 1, player[1]], [player[0] + 1, player[1] + 1]];
    expect(pickHeadTile(near, player, [], random)).toEqual([player[0] + 1, player[1]]);
  });

  it('rises in the central area, 2 or more from the player, in the fight', () => {
    const area = new Set(HEAD_AREA.map(tileKey));
    let checked = 0;
    for (const seed of [71, 72, 73]) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, 650);
      let before: Coordinate = [...BESIDE_BOSS_TILE];
      while (engine.currentTick < swing + 120) {
        engine.setBossHp(650);
        before = [...(world(engine).getPlayer()?.position ?? BESIDE_BOSS_TILE)] as Coordinate;
        engine.advanceTick(BESIDE_BOSS_TILE);
        for (const npc of world(engine).getNpcs()) {
          if (npc.npcTypeId !== VARDORVIS_HEAD_NPC_ID || npc.spawnTick !== engine.currentTick) continue;
          expect(area.has(tileKey(npc.position))).toBe(true);
          expect(chebyshev(npc.position, before)).toBeGreaterThanOrEqual(HEAD_MIN_PLAYER_DISTANCE);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(6);
  });

  it('lets the two heads of a pair share a tile, as P2 250 and P1 336 did', () => {
    let pairs = 0;
    let shared = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, HEAD_PAIR_HP - 50);
      while (engine.currentTick < swing + 120) {
        engine.setBossHp(HEAD_PAIR_HP - 50);
        engine.advanceTick(BESIDE_BOSS_TILE);
        const heads = world(engine)
          .getNpcs()
          .filter((npc) => npc.npcTypeId === VARDORVIS_HEAD_NPC_ID);
        if (heads.length < 2) continue;
        pairs++;
        if (new Set(heads.map((npc) => tileKey(npc.position))).size < heads.length) shared++;
      }
    }
    expect(pairs).toBeGreaterThan(20);
    expect(shared).toBeGreaterThan(0);
  });
});

describe("Vardorvis' Head: enrage", () => {
  it('sends a pair with nearly every swing from his second attack below 280, which keeps its 5-tick cadence', () => {
    let swingsSeen = 0;
    let carried = 0;
    for (const seed of [71, 72, 73]) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, ENRAGE_BELOW_HP - 1);
      const seen = watch(engine, swing + 100);
      // His first swing at 279 carries the first volley and is the ordinary one; every swing after it is enraged.
      expect(seen.launches.slice(0, 2).map((launch) => launch.tick)).toEqual([swing, swing + 1]);
      const swings = seen.swings.filter((tick) => tick > swing);
      const gaps = swings.slice(1).map((tick, i) => tick - swings[i]);
      expect(gaps.every((gap) => gap >= 5)).toBe(true);
      expect(gaps.filter((gap) => gap === 5).length).toBeGreaterThan(gaps.length / 2);
      for (const tick of swings.slice(0, -1)) {
        const volley = seen.launches.filter((launch) => launch.tick === tick || launch.tick === tick + 1);
        if (volley.length === 0) continue;
        expect(volley.map((launch) => launch.tick)).toEqual([tick, tick + 1]);
        expect(volley[0].style).not.toBe(volley[1].style);
        carried++;
      }
      swingsSeen += swings.length - 1;
      // Every head belongs to a swing's pair.
      const pairTicks = new Set([swing, ...swings].flatMap((tick) => [tick, tick + 1]));
      const inRange = seen.launches.filter((l) => l.tick <= swings[swings.length - 1]);
      expect(inRange.filter((launch) => !pairTicks.has(launch.tick)).map((l) => l.tick)).toEqual([]);
    }
    // Strangles' hidden swings carry none, so a little under 8/9 of the swings.
    expect(carried / swingsSeen).toBeGreaterThan(0.6);
    expect(carried).toBeLessThanOrEqual(swingsSeen);
  });

  it('keeps the wave volleys, rarer, from 462 down to the enrage, and gives no pair to his first swing below 280', () => {
    for (const seed of [71, 72]) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, ENRAGE_BELOW_HP);
      const seen = watch(engine, swing + 200);
      const firsts = seen.launches.filter((launch, i, all) => i === 0 || launch.tick !== all[i - 1].tick + 1);
      expect(firsts.length).toBeLessThan(seen.swings.filter((tick) => tick > swing + 8).length / 3);
    }
    // At 300 his first swing carries the first volley; pinned at 279 after it, his second swing crosses and carries none, and the third is enraged (P2 282 and 284).
    let pairsOnThird = 0;
    let thirdSwings = 0;
    // A dash or an entangle may take his third slot instead.
    for (const seed of [71, 72, 73, 74, 75, 76]) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, 300);
      const opening = watch(engine, swing + 1);
      expect(opening.launches.map((launch) => launch.tick)).toEqual([swing, swing + 1]);
      pinnedHp.set(engine, ENRAGE_BELOW_HP - 1);
      const later = watch(engine, swing + 11);
      expect(later.swings[0], `seed ${seed}`).toBe(swing + 5);
      expect(later.launches.filter((launch) => launch.tick <= swing + 6)).toEqual([]);
      if (later.swings.includes(swing + 10)) {
        thirdSwings++;
        if (later.launches.some((launch) => launch.tick === swing + 10)) pairsOnThird++;
      }
    }
    expect(thirdSwings).toBeGreaterThanOrEqual(3);
    expect(pairsOnThird).toBeGreaterThanOrEqual(thirdSwings - 1);
  });
});

describe("Vardorvis' Head: spacing", () => {
  it('waits 14 ticks after a volley above 700 and 10 below it, and carries one on 3 waves in 4, 1 in 6 below 462, always after a Strangle', () => {
    expect([HEAD_SINGLE_GAP_TICKS, HEAD_PAIR_GAP_TICKS]).toEqual([14, 10]);
    expect(headGapTicks(HEAD_PAIR_HP)).toBe(14);
    expect(headGapTicks(HEAD_PAIR_HP - 1)).toBe(10);
    expect([HEAD_WAVE_CHANCE, LATE_HEAD_WAVE_CHANCE, LATE_HEAD_WAVE_BELOW_HP]).toEqual([3 / 4, 1 / 6, 462]);
    expect(waveCarriesVolley(1000, false, () => 0.74)).toBe(true);
    expect(waveCarriesVolley(1000, false, () => 0.75)).toBe(false);
    expect(waveCarriesVolley(462, false, () => 0.74)).toBe(true);
    expect(waveCarriesVolley(461, false, () => 0.17)).toBe(false);
    expect(waveCarriesVolley(461, false, () => 0.16)).toBe(true);
    expect(waveCarriesVolley(1000, true, () => 0.99)).toBe(true);
    let draws = 0;
    waveCarriesVolley(1000, true, () => {
      draws++;
      return 0;
    });
    expect(draws).toBe(1);
    expect(ENRAGE_PAIR_CHANCE).toBe(8 / 9);
    expect(enragedSwingCarriesPair(() => 0.88)).toBe(true);
    expect(enragedSwingCarriesPair(() => 0.89)).toBe(false);
  });

  it('gives one head above 700 health and a pair in opposite styles below it', () => {
    expect(headVolley(HEAD_PAIR_HP, () => 0.1)).toEqual(['magic']);
    expect(headVolley(HEAD_PAIR_HP, () => 0.3)).toEqual(['ranged']);
    expect(headVolley(HEAD_PAIR_HP - 1, () => 0.1)).toEqual(['magic', 'ranged']);
    expect(headVolley(HEAD_PAIR_HP - 1, () => 0.9)).toEqual(['ranged', 'magic']);
  });

  it('sends a single ranged head 11 times in 13, as the recorded singles', () => {
    // Above half health; A1 210 starts a pair whose second head the teleport cut off.
    const singles = ATTEMPTS.flatMap((attempt) => VARDORVIS_HEADS[attempt].filter((head) => head.hpRatio >= 50));
    expect(singles.filter((head) => head.projectile === HEAD_SPOTANIMS.ranged.projectile)).toHaveLength(11);
    expect(singles.filter((head) => head.projectile === HEAD_SPOTANIMS.magic.projectile)).toHaveLength(2);
    expect(headVolley(HEAD_PAIR_HP, () => 2 / 13 - 1e-9)).toEqual(['magic']);
    expect(headVolley(HEAD_PAIR_HP, () => 2 / 13)).toEqual(['ranged']);
    const random = mulberry32(5);
    const draws = 13000;
    let ranged = 0;
    for (let i = 0; i < draws; i++) if (headVolley(HEAD_PAIR_HP, random)[0] === 'ranged') ranged++;
    expect(ranged / draws).toBeCloseTo(11 / 13, 1);
  });

  it('orders a pair either way, as the recordings show both', () => {
    const random = mulberry32(6);
    const firsts = new Set(Array.from({ length: 100 }, () => headVolley(HEAD_PAIR_HP - 1, random)[0]));
    expect(firsts.size).toBe(2);
  });
});

describe("Vardorvis' Head: in the fight", () => {
  it('sends no head while he has 1,134 health or more, as A2 at 1,135 to 1,139', () => {
    for (const hp of [1139, 1135, HEAD_START_HP]) {
      const engine = createRun(71);
      const swing = wakeAt(engine, hp);
      const seen = watch(engine, swing + 150);
      expect(seen.launches, `at ${hp}`).toEqual([]);
      expect(seen.heads.size).toBe(0);
    }
    const engine = createRun(71);
    const swing = wakeAt(engine, HEAD_START_HP - 1);
    expect(watch(engine, swing + 150).launches.length).toBeGreaterThan(0);
    expect(HEAD_START_HP).toBe(1134);
  });

  it('launches the first volley on his first swing below 1,134 and later ones on the first swing in a wave far enough out, each landing 15 + 75 cycles later', () => {
    let consecutive = 0;
    for (const [seed, hp] of [
      [71, 1100],
      [72, 1100],
      [71, 650],
      [72, 650],
      [73, 650],
    ] as const) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, hp);
      const seen = watch(engine, swing + 200);
      const volleys = seen.launches.filter((launch, i, all) => i === 0 || launch.tick !== all[i - 1].tick + 1);
      // His first swing is his first below 1,134, before the first wave.
      expect(volleys[0].tick, `seed ${seed}`).toBe(swing);
      expect(seen.waves[0]).toBeGreaterThan(swing);
      expect(volleys.length, `seed ${seed}`).toBeGreaterThanOrEqual(4);
      const gap = headGapTicks(hp);
      for (const launch of seen.launches) {
        expect(launch.startDelayCycles).toBe(HEAD_LAUNCH_DELAY_CYCLES);
        expect(launch.endDelayCycles).toBe(HEAD_LAUNCH_DELAY_CYCLES + HEAD_FLIGHT_CYCLES);
      }
      volleys.forEach((volley, i) => {
        expect(seen.swings).toContain(volley.tick);
        if (i === 0) return;
        const last = volleys[i - 1].tick;
        expect(volley.tick - last, `seed ${seed} ${volley.tick}`).toBeGreaterThanOrEqual(gap);
        const wave = seen.waves.filter((tick) => tick <= volley.tick).pop() as number;
        const passed = seen.swings.filter((tick) => tick >= wave && tick < volley.tick && tick - last >= gap);
        expect(passed, `seed ${seed} ${volley.tick}`).toEqual([]);
        if (hp < HEAD_PAIR_HP && volley.tick - last < 16) consecutive++;
      });
      const launchTicks = new Set(seen.launches.map((launch) => launch.tick));
      for (const head of seen.heads.values()) {
        if (head.removed === null) continue;
        // The second of a pair, launched the tick after the first, goes a tick after it lands.
        const second = launchTicks.has(head.spawn - 1);
        expect(head.removed).toBe(head.spawn + HEAD_FLIGHT_TICKS + (second ? SECOND_HEAD_LINGER_TICKS : 0));
      }
    }
    // Below 700, volleys ride consecutive 8-tick waves, as 10 of 14 packet-log waves from 700 to 462 did.
    expect(consecutive).toBeGreaterThan(3);
  });

  it('says "Vardorvis\' head gazes upon you..." in its colour once per volley, on the first head\'s tick', () => {
    expect(HEAD_GAZE_MESSAGE).toEqual([{ text: "Vardorvis' head gazes upon you...", color: '#ff289d' }]);
    const engine = createRun(71);
    const swing = wakeAt(engine, 650);
    const gazes: number[] = [];
    const seen = watch(engine, swing + 100, BESIDE_BOSS_TILE, undefined, (tick) => {
      for (const event of engine.getLastTickEvents()) {
        if (event.type !== 'game_message') continue;
        const message = event as unknown as { kind: string; segments: { text: string; color?: string }[] };
        if (message.segments.map(({ text }) => text).join('') !== HEAD_GAZE_MESSAGE[0].text) continue;
        expect(message.kind).toBe('game');
        expect(message.segments).toEqual(HEAD_GAZE_MESSAGE);
        gazes.push(tick);
      }
    });
    const firsts = seen.launches.filter((launch, i, all) => i === 0 || launch.tick !== all[i - 1].tick + 1);
    expect(firsts.length).toBeGreaterThan(2);
    expect(gazes).toEqual(firsts.map((launch) => launch.tick));
  });

  it('is blocked by the matching protection prayer: no damage, no drain, the prayer stays', () => {
    for (const seed of [71, 72, 73]) {
      const { engine, landTick, launch, after } = firstHead(seed, 1100, (style) => PROTECTS[style]);
      expect(headHits(engine).filter((hit) => hit.tick === landTick)).toEqual([]);
      const before = after.get(landTick - 1);
      const landed = after.get(landTick);
      expect(landed?.prayer).toBe(PROTECTS[launch.style]);
      expect((before?.points ?? 0) - (landed?.points ?? 0)).toBeLessThanOrEqual(1);
    }
  });

  it('drains 10 prayer, hits for 4 to 6 and locks overheads for exactly 3 ticks when unblocked', () => {
    const engine = createRun(71);
    const swing = wakeAt(engine, 1100);
    let launch: Launch | undefined;
    const points = new Map<number, number>();
    const prayers = new Map<number, PrayerType | null>();
    const messages = new Map<number, string[]>();
    const segments = new Map<number, unknown[]>();
    watch(
      engine,
      swing + 120,
      BESIDE_BOSS_TILE,
      (next, seen) => {
        if (!launch && seen.launches.length > 0) {
          launch = seen.launches[0];
          // The wrong overhead for either style.
          engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
        }
        const land = launch ? launch.tick + HEAD_FLIGHT_TICKS : null;
        // Try Protect from Melee on each tick after the impact until it sticks.
        if (land !== null && next > land && next <= land + HEAD_LOCKOUT_TICKS) {
          engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
        }
      },
      (tick) => {
        const player = world(engine).getPlayer();
        points.set(tick, player?.prayerState.points ?? -1);
        prayers.set(tick, player?.activePrayer ?? null);
        messages.set(
          tick,
          engine
            .getLastTickEvents()
            .flatMap((event) =>
              event.type === 'game_message'
                ? [(event as unknown as { segments: { text: string }[] }).segments.map(({ text }) => text).join('')]
                : [],
            ),
        );
        segments.set(
          tick,
          engine.getLastTickEvents().flatMap((event) => (event.type === 'game_message' ? [event.segments] : [])),
        );
      },
    );
    if (!launch) throw new Error('no head');
    const land = launch.tick + HEAD_FLIGHT_TICKS;
    expect(prayers.get(land - 1)).toBe(PrayerType.ProtectMelee);

    const hits = headHits(engine);
    expect(hits.map((hit) => hit.tick)).toContain(land);
    const hit = hits.find((h) => h.tick === land);
    expect(hit?.effectiveDamage).toBeGreaterThanOrEqual(HEAD_MIN_HIT);
    expect(hit?.effectiveDamage).toBeLessThanOrEqual(HEAD_MAX_HIT);
    expect(hits.filter((h) => h.tick < land)).toEqual([]);

    // The drain, net of at most one point of ordinary drain on the impact tick.
    const drained = (points.get(land - 1) as number) - (points.get(land) as number);
    expect(drained).toBeGreaterThanOrEqual(HEAD_PRAYER_DRAIN);
    expect(drained).toBeLessThanOrEqual(HEAD_PRAYER_DRAIN + 1);
    expect(messages.get(land)).toContain("You've been injured and can't use protection prayers!");
    // In red, as all 3 in the packet logs (P1 334, 335 and 339).
    expect(segments.get(land)).toContainEqual([
      { text: "You've been injured and can't use protection prayers!", color: CHAT_HIGHLIGHT_COLORS.red },
    ]);

    // Locked on the impact tick and the two after it, allowed on the third (A2 246 to 248). The red message comes once, on the impact; each refused click on the two ticks after it gets the white one, as in the packet logs (P1 335 and 336).
    for (let tick = land; tick < land + HEAD_LOCKOUT_TICKS; tick++) expect(prayers.get(tick)).toBeNull();
    for (const tick of [land + 1, land + 2]) {
      expect(messages.get(tick)).toContain("You've been injured and can't use that prayer!");
      expect(messages.get(tick)).not.toContain("You've been injured and can't use protection prayers!");
    }
    expect(prayers.get(land + HEAD_LOCKOUT_TICKS)).toBe(PrayerType.ProtectMelee);
  });

  it("is not blocked by the other style's protection", () => {
    for (const seed of [71, 72, 73]) {
      const { engine, landTick, launch } = firstHead(seed, 1100, (style) =>
        style === 'magic' ? PrayerType.ProtectRange : PrayerType.ProtectMagic,
      );
      expect(headHits(engine).filter((hit) => hit.tick === landTick)).toHaveLength(1);
      expect(launch.style).toBeDefined();
    }
  });

  it('comes in opposite-style pairs one tick apart below 700, in a seeded random order', () => {
    const orders = new Set<string>();
    for (const seed of [71, 72, 73, 74, 75, 76]) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, 650);
      const seen = watch(engine, swing + 60);
      expect(seen.launches.length).toBeGreaterThanOrEqual(2);
      const [first, second] = seen.launches;
      expect(second.tick).toBe(first.tick + 1);
      expect(second.style).not.toBe(first.style);
      expect(seen.swings).toContain(first.tick);
      orders.add(`${first.style}-${second.style}`);
    }
    expect(orders).toEqual(new Set(['magic-ranged', 'ranged-magic']));
  });

  it("removes a pair's second head a tick after it lands, the first on its landing, and each lands once (P1 and P2: all 21 complete pairs)", () => {
    let pairs = 0;
    for (const seed of [71, 72, 73]) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, 650);
      const seen = watch(engine, swing + 60);
      const [first, second] = seen.launches;
      expect(second.tick).toBe(first.tick + 1);
      const removed = (launch: Launch) =>
        [...seen.heads.values()].find((head) => head.spawn === launch.tick)?.removed ?? null;
      expect(removed(first), `seed ${seed}`).toBe(first.tick + HEAD_FLIGHT_TICKS);
      expect(removed(second), `seed ${seed}`).toBe(second.tick + HEAD_FLIGHT_TICKS + SECOND_HEAD_LINGER_TICKS);
      expect(SECOND_HEAD_LINGER_TICKS).toBe(1);
      // Unprayed, each head hits once, on its own landing, and the lingering tick adds nothing.
      const hits = headHits(engine).filter((hit) => hit.tick >= first.tick && hit.tick <= second.tick + 5);
      expect(hits.map((hit) => hit.tick)).toEqual([first.tick + HEAD_FLIGHT_TICKS, second.tick + HEAD_FLIGHT_TICKS]);
      pairs++;
    }
    expect(pairs).toBe(3);
  });

  it('draws the impact on the player at the recorded height 124 (all 71 packet-log impacts)', () => {
    const engine = createRun(71);
    const swing = wakeAt(engine, 650);
    const impacts: number[] = [];
    const impactIds = new Set(Object.values(HEAD_SPOTANIMS).map(({ impact }) => impact));
    watch(engine, swing + 60, BESIDE_BOSS_TILE, undefined, () => {
      for (const event of engine.getLastTickEvents()) {
        if (!isEncounterVisualEvent(event)) continue;
        for (const graphic of event.graphics) if (impactIds.has(graphic.spotAnimId)) impacts.push(graphic.height);
      }
    });
    expect(impacts.length).toBeGreaterThanOrEqual(2);
    expect(new Set(impacts)).toEqual(new Set([HEAD_IMPACT_HEIGHT]));
    expect(HEAD_IMPACT_HEIGHT).toBe(124);
  });

  it('holds his melee while a head flies and swings again 2 ticks after it lands', () => {
    const engine = createRun(71);
    const swing = wakeAt(engine, 1100);
    const seen = watch(engine, swing + 150);
    expect(seen.launches.length).toBeGreaterThan(0);
    for (const launch of seen.launches) {
      const land = launch.tick + HEAD_FLIGHT_TICKS;
      expect(seen.swings.filter((tick) => tick > launch.tick && tick <= land)).toEqual([]);
      const next = seen.swings.find((tick) => tick > land);
      // His slot 2 ticks after the landing, a tick later for each dash that takes it.
      const resume = land + MELEE_RESUME_AFTER_HEAD_TICKS;
      let slot = resume;
      while (seen.dashes.includes(slot)) slot++;
      // An entangle may take the slot; its hidden swing has no clip.
      if (seen.entangles.includes(slot)) continue;
      if (next !== undefined) expect(next).toBe(slot);
    }
  });

  it('holds a pair until 2 ticks after the first lands, as both recorded pairs (swing 186 after 181, 265 after 260)', () => {
    const engine = createRun(71);
    const swing = wakeAt(engine, 650);
    const seen = watch(engine, swing + 60);
    const [first, second] = seen.launches;
    expect(second.tick).toBe(first.tick + 1);
    const next = seen.swings.find((tick) => tick > first.tick);
    expect(next).toBe(first.tick + HEAD_FLIGHT_TICKS + MELEE_RESUME_AFTER_HEAD_TICKS);
    expect(VARDORVIS_MELEE_SWINGS.A1).toContain(186);
    expect(VARDORVIS_MELEE_SWINGS.A2).toContain(265);
  });

  it('makes heads unclickable', () => {
    const engine = createRun(71);
    const swing = wakeAt(engine, 1100);
    let checked = 0;
    while (engine.currentTick < swing + 80) {
      engine.setBossHp(1100);
      engine.advanceTick(BESIDE_BOSS_TILE);
      for (const npc of world(engine).getNpcs()) {
        if (npc.npcTypeId !== VARDORVIS_HEAD_NPC_ID) continue;
        expect(isNpcTargetable(npc, engine.currentTick)).toBe(false);
        expect(npc.blocksNpcMovement).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("launches each projectile from the centre of its head's tile, as every recorded source_at is (tile × 128 + 64)", () => {
    const engine = createRun(71);
    const swing = wakeAt(engine, 1100);
    let checked = 0;
    while (engine.currentTick < swing + 120) {
      engine.setBossHp(1100);
      engine.advanceTick(BESIDE_BOSS_TILE);
      for (const event of engine.getLastTickEvents()) {
        if (!isEncounterVisualEvent(event)) continue;
        for (const cue of event.projectiles) {
          const head = world(engine)
            .getNpcs()
            .find((npc) => npc.npcTypeId === VARDORVIS_HEAD_NPC_ID && npc.spawnTick === engine.currentTick);
          if (!head) throw new Error(`no head spawned with the projectile on tick ${engine.currentTick}`);
          expect(cue.sourcePosition).toEqual([head.position[0] + 0.5, head.position[1] + 0.5]);
          expect([cue.startOffset, cue.startHeight, cue.endHeight, cue.slope]).toEqual([0, 124, 96, 8]);
          expect(cue.target).toMatchObject({ kind: 'actor', actorId: 'player', size: 1 });
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('uses the cache head spotanims', () => {
    expect(HEAD_SPOTANIMS.magic.projectile).toBe(VARDORVIS_SPOTANIMS.headMagic);
    expect(HEAD_SPOTANIMS.ranged.projectile).toBe(VARDORVIS_SPOTANIMS.headRanged);
  });

  it('applies an axe hit and a head landing on one tick, and heals him only for his melee and spikes', () => {
    // A head lands 3 ticks after the swing it rides and he swings again 5 ticks after it, so his melee never lands with a head; axes do.
    let shared = 0;
    for (const seed of [1, 2, 3, 4]) {
      const engine = createRun(seed);
      wakeAt(engine, 1000);
      const start = engine.currentTick;
      while (engine.currentTick < start + 200) {
        engine.setBossHp(1000);
        const naturalHeal =
          world(engine).getNpc(VARDORVIS_ID)?.hitpointRegenNextTick === engine.currentTick + 1 ? 1 : 0;
        engine.advanceTick(BESIDE_BOSS_TILE);
        const tick = engine.currentTick;
        const history = engine.getState().damageHistory.filter((hit) => hit.targetId === 'player');
        const melee = history
          .filter((hit) => hit.tick === tick && hit.sourceNpcTypeId === 12223)
          .reduce((sum, hit) => sum + hit.effectiveDamage, 0);
        // A spike heals him a tick after it lands (A2 279 → 280).
        const spiked = history
          .filter((hit) => hit.tick === tick - 1 && hit.source === SPIKE_DAMAGE_SOURCE)
          .reduce((sum, hit) => sum + hit.effectiveDamage, 0);
        expect((world(engine).getNpc(VARDORVIS_ID)?.vitals.hp ?? 0) - 1000, `tick ${tick}`).toBe(
          naturalHeal + Math.floor(melee / 2) + Math.floor(spiked / 2),
        );
      }
      const history = engine.getState().damageHistory.filter((hit) => hit.targetId === 'player');
      const axeTicks = new Set(history.filter((hit) => hit.source === AXE_DAMAGE_SOURCE).map((hit) => hit.tick));
      const both = headHits(engine).filter((hit) => axeTicks.has(hit.tick));
      for (const hit of both) expect(hit.effectiveDamage).toBeGreaterThanOrEqual(HEAD_MIN_HIT);
      shared += both.length;
    }
    expect(shared).toBeGreaterThan(0);
  });
});

describe("Vardorvis' Head: his death", () => {
  it('removes the heads in flight and the queued second head when he dies, and none of them hits', () => {
    let checked = 0;
    for (const seed of [71, 72, 73]) {
      const engine = createRun(seed);
      const swing = wakeAt(engine, HEAD_PAIR_HP - 50);
      const seen = watch(engine, swing + 60, BESIDE_BOSS_TILE, (_next, watched) => {
        if (watched.launches.length === 0 || !pinnedHp.has(engine)) return;
        // Killed on the tick after the first launch, with the pair's second head still to come.
        pinnedHp.delete(engine);
        engine.setBossHp(0);
      });
      const launch = seen.launches[0];
      if (!launch) throw new Error(`seed ${seed}: no head`);
      expect(seen.launches).toHaveLength(1);
      for (const head of seen.heads.values()) expect(head.removed, `seed ${seed}`).toBe(launch.tick + 1);
      expect(headHits(engine)).toEqual([]);
      checked++;
    }
    expect(checked).toBe(3);
  });
});
