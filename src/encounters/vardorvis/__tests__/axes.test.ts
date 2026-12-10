import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isNpcTargetable } from '../../../core/actors/NpcActor';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../../core/events/gameMessages';
import type { GameEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  AXE_BLEED_DAMAGE,
  AXE_BLEED_LAST_OFFSET_TICKS,
  AXE_DELAY_AFTER_TENDRIL_TICKS,
  AXE_MAX_HIT,
  AXE_MIN_HIT,
  AXE_PRAYER_MULTIPLIER,
  AXE_TRAVEL_TICKS,
  AXE_WAVE_INTERVAL_TICKS,
  type AxeRoute,
  axeHits,
  axeTileAt,
  axeTrueTileAt,
  bleedRunHitTick,
  bleedTicks,
  TENDRIL_THROW_CLIP,
  tendrilHits,
} from '../../../npcs/vardorvis/axe';
import { getVardorvisState, VARDORVIS_AWAKENED_MAX_HP, VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import { RUN_ENERGY_MAX } from '../../../types/playerState';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { AXE_ROUTES, BESIDE_BOSS_TILE, isInnerFloorTile } from '../arena';
import { toLocal, VARDORVIS_NPC_IDS } from '../constants';
import { VARDORVIS_RENDER_CONFIG } from '../renderConfig';
import { axeCountFor, FOURTH_AXE_MAX_CHANCE, FOURTH_AXE_RAMP_END_HP, pickAxeRoutes } from '../specials';
import { SPIKE_DAMAGE_SOURCE } from '../spikes';
import { AXE_BLEED_SOURCE, AXE_DAMAGE_SOURCE, HEAD_DAMAGE_SOURCE, VardorvisEncounter } from '../VardorvisEncounter';
import {
  VARDORVIS_AXE_WAVES,
  VARDORVIS_MELEE_SWINGS,
  VARDORVIS_PACKET_AXE_CONTACTS,
  VARDORVIS_PACKET_AXE_HITS,
  VARDORVIS_PACKET_BLEEDS,
  VARDORVIS_PACKET_FIGHTS,
  VARDORVIS_PACKET_MELEE_THEN_AXE,
  VARDORVIS_PLAYER_HITS,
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

const SEED = 71;
const same = (a: readonly number[], b: readonly number[]) => a[0] === b[0] && a[1] === b[1];
const centreOf = ([x, y]: Coordinate): Coordinate => [x + 1, y + 1];

function createRun(seed = SEED): SimulationEngine {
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

/** Attacks until he wakes, then stops attacking. Returns the tick of his first swing. */
function wake(engine: SimulationEngine): number {
  engine.setAttackTarget(VARDORVIS_ID);
  for (let guard = 0; guard < 30; guard++) {
    engine.advanceTick(BESIDE_BOSS_TILE);
    const boss = world(engine).getNpc(VARDORVIS_ID);
    const first = boss ? getVardorvisState(boss)?.firstActionTick : null;
    if (first !== null && first !== undefined) {
      engine.setAttackTarget(null);
      return first;
    }
  }
  throw new Error('Vardorvis never woke');
}

interface SeenNpc {
  id: string;
  type: number;
  spawn: number;
  removed: number | null;
  centres: Map<number, Coordinate>;
  /** The centre its model slides from on each tick. */
  from: Map<number, Coordinate>;
}

/** Advances to `endTick`, walking to `target`, and records every axe NPC's life and centre per tick. */
function watch(
  engine: SimulationEngine,
  endTick: number,
  target: Coordinate = BESIDE_BOSS_TILE,
  seen = new Map<string, SeenNpc>(),
) {
  const types = new Set<number>([
    VARDORVIS_NPC_IDS.tendril,
    VARDORVIS_NPC_IDS.travellingAxe,
    VARDORVIS_NPC_IDS.staticAxe,
  ]);
  while (engine.currentTick < endTick && engine.canAdvance()) {
    engine.advanceTick(target);
    const tick = engine.currentTick;
    const present = new Set<string>();
    for (const npc of world(engine).getNpcs()) {
      if (!types.has(npc.npcTypeId)) continue;
      present.add(npc.id);
      const entry = seen.get(npc.id) ?? {
        id: npc.id,
        type: npc.npcTypeId,
        spawn: tick,
        removed: null,
        centres: new Map(),
        from: new Map(),
      };
      entry.centres.set(tick, centreOf(npc.position));
      entry.from.set(tick, centreOf(npc.previousPosition));
      seen.set(npc.id, entry);
    }
    for (const entry of seen.values()) if (entry.removed === null && !present.has(entry.id)) entry.removed = tick;
  }
  return seen;
}

const ofType = (seen: Map<string, SeenNpc>, type: number) => [...seen.values()].filter((npc) => npc.type === type);
const routeFrom = (tendrilCentre: Coordinate): AxeRoute => {
  const route = AXE_ROUTES.find(({ tendril }) => same(tendril, tendrilCentre));
  if (!route) throw new Error(`No route from ${tendrilCentre}`);
  return route;
};

/** The first wave of a run that wakes him and then stands on BESIDE_BOSS_TILE. */
function firstWave(seed = SEED) {
  const engine = createRun(seed);
  const swing = wake(engine);
  const waveTick = swing + 8;
  const seen = watch(engine, waveTick);
  const routes = ofType(seen, VARDORVIS_NPC_IDS.tendril)
    .filter((npc) => npc.spawn === waveTick)
    .map((npc) => routeFrom(npc.centres.get(waveTick) as Coordinate));
  return { swing, waveTick, routes };
}

/** Wakes him as `firstWave` does, then walks to `tile` and stays until `endTick`. */
function standOn(tile: Coordinate, endTick: number, prayer: PrayerType | null = null) {
  const engine = createRun();
  if (prayer) engine.applyAction({ type: 'protectionPrayer', prayer });
  wake(engine);
  watch(engine, endTick, tile);
  return engine;
}

const hitsOn = (engine: SimulationEngine, source: string) =>
  engine.getState().damageHistory.filter((hit) => hit.targetId === 'player' && hit.source === source);

describe('Swinging Axes: recorded routes', () => {
  it('holds every recorded axe path as the route from its tendril', () => {
    let checked = 0;
    for (const waves of Object.values(VARDORVIS_AXE_WAVES)) {
      for (const wave of waves) {
        expect(wave.axeTick - wave.tendrilTick).toBe(AXE_DELAY_AFTER_TENDRIL_TICKS);
        for (const axe of wave.axes) {
          const route = routeFrom(toLocal(axe.tendril));
          expect(route.ori).toBe(axe.ori);
          axe.path.forEach((tile, i) => {
            expect(axeTileAt(route, i)).toEqual(toLocal(tile));
          });
          checked++;
        }
      }
    }
    expect(checked).toBe(163);
    expect(AXE_ROUTES).toHaveLength(8);
  });

  it('steps 1, 1, 2, 2, 2 and 1 tiles from the tendril, ending one step past the last snapshot tile', () => {
    for (const route of AXE_ROUTES) {
      const steps = route.path
        .slice(1)
        .map((tile, i) => Math.max(Math.abs(tile[0] - route.path[i][0]), Math.abs(tile[1] - route.path[i][1])));
      const fromTendril = Math.max(
        Math.abs(route.path[0][0] - route.tendril[0]),
        Math.abs(route.path[0][1] - route.tendril[1]),
      );
      expect([fromTendril, ...steps]).toEqual([1, 1, 2, 2, 2, 1]);
      expect(axeTileAt(route, route.path.length)).toBeNull();
    }
  });
});

describe('Swinging Axes: wave clock', () => {
  it('starts 8 ticks after his first swing, as in both recordings', () => {
    expect(VARDORVIS_AXE_WAVES.A1[0].tendrilTick - VARDORVIS_MELEE_SWINGS.A1[0]).toBe(8);
    expect(VARDORVIS_AXE_WAVES.A2[0].tendrilTick - VARDORVIS_MELEE_SWINGS.A2[0]).toBe(8);
  });

  it('spawns tendrils every 8 ticks from first swing + 8, and each axe 3 ticks after its tendril', () => {
    const engine = createRun();
    const swing = wake(engine);
    const seen = watch(engine, swing + 8 + AXE_WAVE_INTERVAL_TICKS * 6);
    const tendrils = ofType(seen, VARDORVIS_NPC_IDS.tendril);
    const waveTicks = [...new Set(tendrils.map((npc) => npc.spawn))].sort((a, b) => a - b);
    expect(waveTicks[0]).toBe(swing + 8);
    expect(waveTicks.slice(1).map((tick, i) => tick - waveTicks[i])).toEqual(Array(6).fill(AXE_WAVE_INTERVAL_TICKS));
    for (const tendril of tendrils.filter((npc) => npc.spawn < waveTicks[waveTicks.length - 1])) {
      expect(tendril.removed).toBe(tendril.spawn + AXE_DELAY_AFTER_TENDRIL_TICKS);
    }
    const axes = ofType(seen, VARDORVIS_NPC_IDS.travellingAxe);
    expect(axes.length).toBeGreaterThan(0);
    for (const axe of axes) expect(waveTicks).toContain(axe.spawn - AXE_DELAY_AFTER_TENDRIL_TICKS);
  });

  it('draws every axe a route step ahead of the tile checked, sliding from path[0] onto path[1] as it spawns, and removes it a tick after it reaches the last tile', () => {
    const engine = createRun();
    const swing = wake(engine);
    const seen = watch(engine, swing + 8 + AXE_WAVE_INTERVAL_TICKS * 4);
    const axes = ofType(seen, VARDORVIS_NPC_IDS.travellingAxe).filter((axe) => axe.removed !== null);
    expect(axes.length).toBeGreaterThan(5);
    for (const axe of axes) {
      const route = AXE_ROUTES.find(({ path }) => same(path[1], axe.centres.get(axe.spawn) as Coordinate)) as AxeRoute;
      expect(route).toBeDefined();
      // Recorded: every npc_spawn reads path[1] while that tick's record draws path[0], so the true tile runs a step ahead of the recorded one.
      for (const [tick, centre] of axe.centres) {
        expect(centre).toEqual(axeTrueTileAt(route, tick - axe.spawn));
        expect(centre).toEqual(axeTileAt(route, tick - axe.spawn + 1));
        expect(axe.from.get(tick)).toEqual(axeTileAt(route, tick - axe.spawn));
      }
      // Recorded: every travelling axe appears 3 ticks after its tendril and is gone 5 ticks later, still sliding onto the last route tile (8 or 9 units short of it).
      expect(axe.removed).toBe(axe.spawn + AXE_TRAVEL_TICKS);
      expect(AXE_TRAVEL_TICKS).toBe(route.path.length - 1);
      expect(axe.centres.get(axe.spawn + AXE_TRAVEL_TICKS - 1)).toEqual(route.path[AXE_TRAVEL_TICKS]);
      expect(axe.centres.has(axe.spawn + AXE_TRAVEL_TICKS)).toBe(false);
    }
    const statics = ofType(seen, VARDORVIS_NPC_IDS.staticAxe);
    expect(statics.length).toBe(
      axes.length + ofType(seen, VARDORVIS_NPC_IDS.travellingAxe).filter((axe) => axe.removed === null).length,
    );
    for (const axe of statics) expect(axe.removed).toBe(axe.spawn + 1);
  });

  it("leaves no NPC of a wave alive when the next wave's tendrils spawn, as recorded", () => {
    for (const waves of Object.values(VARDORVIS_AXE_WAVES)) {
      for (const [i, wave] of waves.entries()) {
        const next = waves[i + 1];
        if (next) expect(wave.axeTick + AXE_TRAVEL_TICKS).toBeLessThanOrEqual(next.tendrilTick);
      }
    }
    const engine = createRun();
    const swing = wake(engine);
    const seen = watch(engine, swing + 8 + AXE_WAVE_INTERVAL_TICKS * 6);
    const tendrils = ofType(seen, VARDORVIS_NPC_IDS.tendril);
    const waveTicks = [...new Set(tendrils.map((npc) => npc.spawn))].sort((a, b) => a - b);
    expect(waveTicks.length).toBeGreaterThan(5);
    for (const [i, waveTick] of waveTicks.entries()) {
      const next = waveTicks[i + 1];
      if (next === undefined) continue;
      // Every NPC of this wave: its tendrils, and the axes spawned 3 ticks after them.
      const ofWave = [...seen.values()].filter(
        (npc) =>
          npc.spawn === waveTick ||
          (npc.type !== VARDORVIS_NPC_IDS.tendril && npc.spawn === waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS),
      );
      for (const npc of ofWave) {
        expect(npc.removed, `${npc.id} at the wave ${next}`).not.toBeNull();
        expect(npc.removed as number).toBeLessThanOrEqual(next);
      }
    }
  });

  it('plays the tendril throw (10365) once, a tick after it spawns, over its spawn clip (10364)', () => {
    const tendril = VARDORVIS_RENDER_CONFIG.preloadNpcTypes?.find((npc) => npc.npcTypeId === VARDORVIS_NPC_IDS.tendril);
    expect(tendril?.spawnSeqId).toBe(10364);
    expect(tendril?.attackClips).toEqual({ [TENDRIL_THROW_CLIP]: 10365 });
    // No idle: 10365 must not loop after the throw, nor the cache idle (10363) show before it goes.
    expect(tendril?.idleSeqId).toBe(-1);
    const engine = createRun();
    const swing = wake(engine);
    const throws = new Map<string, number[]>();
    const spawns = new Map<string, number>();
    while (engine.currentTick < swing + 8 + AXE_WAVE_INTERVAL_TICKS * 3) {
      engine.advanceTick(BESIDE_BOSS_TILE);
      for (const npc of world(engine).getNpcs()) {
        if (npc.npcTypeId === VARDORVIS_NPC_IDS.tendril && !spawns.has(npc.id)) spawns.set(npc.id, engine.currentTick);
      }
      for (const event of engine.getLastTickEvents()) {
        if (!isEncounterVisualEvent(event)) continue;
        for (const cue of event.animations) {
          if (cue.clipId !== TENDRIL_THROW_CLIP) continue;
          expect(cue.delayCycles).toBe(0);
          throws.set(cue.actorId, [...(throws.get(cue.actorId) ?? []), engine.currentTick]);
        }
      }
    }
    const thrown = [...spawns].filter(([, spawn]) => spawn + 1 <= engine.currentTick);
    expect(thrown.length).toBeGreaterThan(5);
    for (const [id, spawn] of thrown) expect(throws.get(id), id).toEqual([spawn + 1]);
    expect([...throws.keys()].every((id) => spawns.has(id))).toBe(true);
  });

  it('makes tendrils and axes unclickable and lets the boss walk through them', () => {
    const engine = createRun();
    const swing = wake(engine);
    let checked = 0;
    while (engine.currentTick < swing + 8 + AXE_WAVE_INTERVAL_TICKS * 2) {
      engine.advanceTick(BESIDE_BOSS_TILE);
      for (const npc of world(engine).getNpcs()) {
        if (npc.id === VARDORVIS_ID) continue;
        expect(isNpcTargetable(npc, engine.currentTick)).toBe(false);
        expect(npc.blocksNpcMovement).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('Swinging Axes: contact', () => {
  it('fits the recorded spawn hits to the tendril footprint and travelling hits to newly covered tiles', () => {
    const tileAt = (attempt: 'A1' | 'A2', tick: number) =>
      VARDORVIS_PLAYER_HITS[attempt].find((hit) => hit.tick === tick)?.tile as Coordinate;
    // Spawn hits A1 29 and A2 22: the player's tile is in a tendril's footprint on the tendril tick.
    for (const [attempt, tick] of [
      ['A1', 29],
      ['A2', 22],
    ] as const) {
      const wave = VARDORVIS_AXE_WAVES[attempt].find((w) => w.tendrilTick === tick);
      const player = toLocal(tileAt(attempt, tick));
      expect(wave?.axes.some((axe) => tendrilHits(routeFrom(toLocal(axe.tendril)), player))).toBe(true);
    }
    // A2 42: the second tile of the 1134,3423 route newly covers the player's tile.
    const route = routeFrom(toLocal([1134, 3423]));
    expect(axeHits(route, 1, toLocal([1133, 3420]))).toBe(true);
    // A tick later the footprint has moved past it.
    expect(axeHits(route, 2, toLocal([1133, 3420]))).toBe(false);
    // Stepping into the wake: a tile the footprint covered last tick is not hit again.
    expect(axeHits(route, 2, toLocal([1131, 3420]))).toBe(false);
    // The spawn step has no wake (policy): the server axe spawns on path[1], so all of its footprint is new, its overlap with path[0] too.
    expect(axeHits(route, 1, toLocal([1132, 3421]))).toBe(true);
  });

  it('hits a player standing on a tendril tile on its spawn tick, without a bleed', () => {
    const { waveTick, routes } = firstWave();
    const route = routes[0];
    const engine = standOn(route.tendril, waveTick);
    const spawnHits = hitsOn(engine, AXE_DAMAGE_SOURCE).filter((hit) => hit.tick === waveTick);
    expect(spawnHits).toHaveLength(1);
    expect(spawnHits[0].effectiveDamage).toBeGreaterThan(0);
    const snapshot = engine.getEncounterSnapshot();
    expect(snapshot.kind === 'vardorvis' && snapshot.state.bleedHitsLeft).toBe(0);
    const messages = engine
      .getLastTickEvents()
      .filter((event) => event.type === 'game_message' && JSON.stringify(event).includes('started bleeding'));
    expect(messages).toHaveLength(0);
  });

  it('hits a player on a travelling axe tile for 28 to 96, then starts the bleed', () => {
    const { waveTick, routes } = firstWave();
    const route = routes[0];
    const axeTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
    const engine = standOn(axeTileAt(route, 2) as Coordinate, axeTick + 2 + 6);
    const hits = hitsOn(engine, AXE_DAMAGE_SOURCE).filter((hit) => hit.tick >= axeTick);
    expect(hits.map((hit) => hit.tick)).toContain(axeTick + 2);
    for (const hit of hits) {
      expect(hit.effectiveDamage).toBeLessThanOrEqual(AXE_MAX_HIT);
      expect(hit.effectiveDamage).toBeGreaterThanOrEqual(AXE_MIN_HIT);
    }
    const firstHit = Math.min(...hits.map((hit) => hit.tick));
    const bleeds = hitsOn(engine, AXE_BLEED_SOURCE);
    expect(bleeds[0]?.tick).toBe(firstHit + 6);
    expect(bleeds.every((hit) => hit.effectiveDamage === AXE_BLEED_DAMAGE)).toBe(true);
  });

  it('says "You have started bleeding!" in red as the bleed starts, as all 4 in the packet logs', () => {
    const { waveTick, routes } = firstWave();
    const axeTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
    const engine = standOn(axeTileAt(routes[0], 2) as Coordinate, axeTick + 2);
    expect(hitsOn(engine, AXE_DAMAGE_SOURCE).map((hit) => hit.tick)).toContain(axeTick + 2);
    const messages = engine.getLastTickEvents().filter((event) => event.type === 'game_message');
    expect(messages).toContainEqual(
      expect.objectContaining({
        kind: 'game',
        segments: [{ text: 'You have started bleeding!', color: CHAT_HIGHLIGHT_COLORS.red }],
      }),
    );
  });

  it('still hits on the tick it reaches its last tile and is removed, as A2 275', () => {
    // A2 275: the wave at 267 sent its axe at 270, and the hit came 5 ticks later from the last tile's footprint.
    const wave = VARDORVIS_AXE_WAVES.A2.find((w) => w.tendrilTick === 267);
    expect(wave && 275 - wave.axeTick).toBe(AXE_TRAVEL_TICKS);
    const { waveTick, routes } = firstWave();
    const route = routes[0];
    const axeTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
    const [last, before] = [route.path[AXE_TRAVEL_TICKS], route.path[AXE_TRAVEL_TICKS - 1]];
    // The row the last step newly covers.
    const tile: Coordinate = [last[0] + Math.sign(last[0] - before[0]), last[1] + Math.sign(last[1] - before[1])];
    expect(axeHits(route, AXE_TRAVEL_TICKS, tile)).toBe(true);
    const engine = standOn(tile, axeTick + AXE_TRAVEL_TICKS);
    const hits = hitsOn(engine, AXE_DAMAGE_SOURCE).filter((hit) => hit.tick > axeTick);
    expect(hits.map((hit) => hit.tick)).toContain(axeTick + AXE_TRAVEL_TICKS);
  });

  it('hits at most 48 through Protect from Melee', () => {
    const { waveTick, routes } = firstWave();
    const axeTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
    const engine = standOn(axeTileAt(routes[0], 2) as Coordinate, axeTick + 6, PrayerType.ProtectMelee);
    const hits = hitsOn(engine, AXE_DAMAGE_SOURCE).filter((hit) => hit.tick >= axeTick);
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      expect(hit.prayedCorrectly).toBe(true);
      expect(hit.effectiveDamage).toBeLessThanOrEqual(AXE_MAX_HIT * AXE_PRAYER_MULTIPLIER);
    }
  });

  it('rolls 28 to 96, the narrowest range that holds every recorded axe hit, and lets half through Protect from Melee', () => {
    const rolls = (amount: number, protectedHit: boolean) =>
      Array.from({ length: AXE_MAX_HIT + 1 }, (_, roll) => roll).filter(
        (roll) => (protectedHit ? Math.floor(roll * AXE_PRAYER_MULTIPLIER) : roll) === amount,
      );
    const lowest: number[] = [];
    // The recordings: every axe hit came under Protect from Melee except A2 275's 78.
    const recorded = [...VARDORVIS_PLAYER_HITS.A1, ...VARDORVIS_PLAYER_HITS.A2].filter(
      (hit) => hit.cause === 'axe' || hit.cause === 'axe-spawn',
    );
    expect(recorded).toHaveLength(9);
    for (const hit of recorded) {
      const options = rolls(hit.amount, hit.prayers.includes('PROTECT_FROM_MELEE'));
      expect(
        options.some((roll) => roll >= AXE_MIN_HIT),
        `${hit.tick}`,
      ).toBe(true);
      lowest.push(Math.min(...options));
    }
    // The packet logs: P1 250's 45 with no overhead, P2 196's 36 through it, P2 320's 35 with it clicked that tick (35 or 70 to 71), and P1 339's lethal 68 (a roll of at least 68).
    for (const hit of VARDORVIS_PACKET_AXE_HITS) {
      const options = hit.lethal
        ? rolls(AXE_MAX_HIT, false).filter((roll) => roll >= hit.amount)
        : [
            ...(hit.overhead === 'off' ? [] : rolls(hit.amount, true)),
            ...(hit.overhead === 'on' ? [] : rolls(hit.amount, false)),
          ];
      expect(
        options.some((roll) => roll >= AXE_MIN_HIT && roll <= AXE_MAX_HIT),
        `${hit.log} ${hit.tick}`,
      ).toBe(true);
      lowest.push(Math.min(...options));
    }
    // A1 32's 14 through Protect from Melee is a roll of 28 or 29, the lowest recorded.
    expect(Math.min(...lowest)).toBe(AXE_MIN_HIT);
  });
});

describe('Swinging Axes: a reported dodge', () => {
  // A play report from the contributor who recorded the attempts: one tile out from a pillar, "2 right, 2 down" steps over the axe on the tick it swings, and "1 down, 2 right" steps into it. Seed 34's first wave holds the north route and its other axe never reaches these tiles.
  const DODGE_SEED = 34;
  const NORTH = routeFrom(toLocal([1129, 3413]));
  // One tile south of the pillar at 1127,3423.
  const BELOW_PILLAR = toLocal([1127, 3422]);
  const SWING_FROM = toLocal([1129, 3419]);
  const SWING_TO = toLocal([1129, 3421]);

  const northAxe = (engine: SimulationEngine) =>
    world(engine)
      .getNpcs()
      .find(
        (npc) =>
          npc.npcTypeId === VARDORVIS_NPC_IDS.travellingAxe &&
          npc.id.endsWith(`_${NORTH.tendril[0]}_${NORTH.tendril[1]}`),
      );
  /** Whether the north axe is drawn swinging from 1129,3419 to 1129,3421 on the tick just run: its true tile, and the slide's start. */
  const drawnSwinging = (engine: SimulationEngine) => {
    const axe = northAxe(engine);
    return !!axe && same(centreOf(axe.previousPosition), SWING_FROM) && same(centreOf(axe.position), SWING_TO);
  };
  const playerTile = (engine: SimulationEngine) => world(engine).getPlayer()?.position as Coordinate;

  /** Stands below the pillar and returns the tick the north axe is drawn swinging. */
  function swingTick(): number {
    const engine = createRun(DODGE_SEED);
    wake(engine);
    for (let guard = 0; guard < 60; guard++) {
      engine.advanceTick(BELOW_PILLAR);
      if (drawnSwinging(engine)) return engine.currentTick;
    }
    throw new Error('The north axe never swung');
  }

  /** Stands below the pillar, clicks `step` so the player runs there on the swing tick, and returns the axe hits that follow. */
  function dodge(step: Coordinate) {
    const swing = swingTick();
    const engine = createRun(DODGE_SEED);
    wake(engine);
    while (engine.currentTick < swing - 1) engine.advanceTick(BELOW_PILLAR);
    expect(playerTile(engine)).toEqual(BELOW_PILLAR);
    engine.advanceTick(step);
    // The player sees the axe swing as they run the 2 tiles.
    expect(engine.currentTick).toBe(swing);
    expect(drawnSwinging(engine)).toBe(true);
    expect(playerTile(engine)).toEqual(step);
    engine.advanceTick(step);
    return { swing, hits: hitsOn(engine, AXE_DAMAGE_SOURCE).map((hit) => hit.tick) };
  }

  it('is safe 2 right and 2 down, in the wake of the swing', () => {
    const { hits } = dodge(toLocal([1129, 3420]));
    expect(hits).toEqual([]);
  });

  it('is hit 1 down and 2 right, on the swing’s new centre, with the splat on the next tick', () => {
    const { swing, hits } = dodge(toLocal([1129, 3421]));
    expect(hits).toEqual([swing + 1]);
  });
});

describe('Swinging Axes: the spawn step has no wake (policy)', () => {
  // A traced play report (seed 1028927673): one tile out from the pillar at 1131,3413, the axe from 1134,3413 spawns on path[1] 1132,3415, drawn sliding in from path[0] 1133,3414, and its first check reads path[1]. Seed 8's first wave holds that route and the north one, which never reaches these tiles; seed 6's holds the route from 1124,3423 and the west one.
  const START = toLocal([1131, 3415]);
  const SOUTH_EAST = routeFrom(toLocal([1134, 3413]));
  const NORTH_EAST = routeFrom(toLocal([1124, 3423]));
  const playerTile = (engine: SimulationEngine) => world(engine).getPlayer()?.position as Coordinate;

  /** Stands on `start` until the tick `moveTick`, on which it clicks `step`, then stands there to the axe's end; returns the axe tick and the axe hits. */
  function stepOnto(seed: number, route: AxeRoute, start: Coordinate, step: Coordinate, ticksAfterAxe: number) {
    const { waveTick, routes } = firstWave(seed);
    expect(routes).toContainEqual(route);
    const axeTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
    const moveTick = axeTick + ticksAfterAxe;
    const engine = createRun(seed);
    wake(engine);
    while (engine.currentTick < moveTick - 1) engine.advanceTick(start);
    expect(playerTile(engine)).toEqual(start);
    engine.advanceTick(step);
    expect(engine.currentTick).toBe(moveTick);
    expect(playerTile(engine)).toEqual(step);
    while (engine.currentTick < axeTick + AXE_TRAVEL_TICKS) engine.advanceTick(step);
    return {
      axeTick,
      hits: hitsOn(engine, AXE_DAMAGE_SOURCE)
        .map((hit) => hit.tick)
        .filter((tick) => tick >= axeTick),
    };
  }

  it('hits "1 down, 2 to the side" onto path[0] on the spawn tick, inside path[1], with the splat on the next tick', () => {
    const { axeTick, hits } = stepOnto(8, SOUTH_EAST, START, toLocal([1133, 3414]), 0);
    expect(hits).toEqual([axeTick + 1]);
  });

  it('keeps "2 to the side, 2 down" on the spawn tick safe: the step ends outside path[1]', () => {
    const { hits } = stepOnto(8, SOUTH_EAST, START, toLocal([1133, 3413]), 0);
    expect(hits).toEqual([]);
  });

  it('still hits a step a tick late, from a tile path[1] newly covers', () => {
    const { axeTick, hits } = stepOnto(8, SOUTH_EAST, START, toLocal([1133, 3414]), 1);
    expect(hits).toEqual([axeTick + 1]);
  });

  it("keeps running through a diagonal axe on its last step safe: the step ends outside path[5]'s footprint", () => {
    // The trace's t26 to 27: 1133,3413 to 1131,3415 as the axe steps 1132,3415 to 1133,3414.
    const { hits } = stepOnto(6, NORTH_EAST, toLocal([1133, 3413]), START, AXE_TRAVEL_TICKS - 1);
    expect(hits).toEqual([]);
  });
});

describe('Swinging Axes: count and selection', () => {
  it('throws two while he has taken under 20 damage, then three with a chance of a fourth rising from 1,140 toward 462 and stopping at 6/7', () => {
    expect(axeCountFor(1400, 0, () => 0)).toBe(2);
    expect(axeCountFor(1390, 19, () => 0)).toBe(2);
    expect(axeCountFor(1390, 20, () => 0)).toBe(3);
    expect(axeCountFor(1140, 400, () => 0)).toBe(3);
    // At 1,000 health the chance of a fourth is (1140 - 1000) / 678, about 0.21.
    expect(axeCountFor(1000, 400, () => 0.99)).toBe(3);
    expect(axeCountFor(1000, 400, () => 0.2)).toBe(4);
    expect(axeCountFor(1000, 400, () => 0.21)).toBe(3);
    expect(FOURTH_AXE_MAX_CHANCE).toBe(6 / 7);
    expect(axeCountFor(463, 1000, () => 6 / 7 - 1e-9)).toBe(4);
    expect(axeCountFor(463, 1000, () => 6 / 7)).toBe(3);
    // Below 462, even in his enrage, four is never certain: P1's waves at 333 and 169 threw three.
    expect(axeCountFor(333, 1000, () => 0.9)).toBe(3);
    expect(axeCountFor(169, 1000, () => 0.85)).toBe(4);
    let fours = 0;
    let below = 0;
    for (const log of ['P1', 'P2'] as const) {
      for (const [, hp, axes] of VARDORVIS_PACKET_FIGHTS[log].waves) {
        if (hp >= FOURTH_AXE_RAMP_END_HP) continue;
        below++;
        if (axes === 4) fours++;
      }
    }
    expect([fours, below]).toEqual([13, 15]);
  });

  it('draws one roll per wave, whatever decides the count', () => {
    let draws = 0;
    const roll = () => {
      draws++;
      return 0.5;
    };
    axeCountFor(1400, 0, roll);
    axeCountFor(400, 1000, roll);
    axeCountFor(1000, 400, roll);
    expect(draws).toBe(3);
  });

  it('picks distinct routes', () => {
    let state = 1;
    const random = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    const counts = new Map<AxeRoute, number>();
    for (let i = 0; i < 4000; i++) {
      const routes = pickAxeRoutes(3, random);
      expect(new Set(routes).size).toBe(3);
      for (const route of routes) counts.set(route, (counts.get(route) ?? 0) + 1);
    }
    expect(counts.size).toBe(8);
    for (const count of counts.values()) expect(count).toBeGreaterThan(1300);
    expect(pickAxeRoutes(4, random)).toHaveLength(4);
  });
});

describe('Swinging Axes: bleed order', () => {
  it('lands a bleed after his melee on a tick with both, as in all 10 recorded cases', () => {
    const shared: string[][] = [];
    for (let seed = 1; seed <= 10 && shared.length === 0; seed++) {
      const engine = createRun(seed);
      wake(engine);
      const tile = toLocal([1127, 3420]);
      while (engine.currentTick < 150) {
        engine.advanceTick(tile);
        const tick = engine.currentTick;
        const history = engine.getState().damageHistory.filter((hit) => hit.targetId === 'player' && hit.tick === tick);
        const melee = history.some((hit) => hit.sourceNpcTypeId === 12223);
        const bled = history.some((hit) => hit.source === AXE_BLEED_SOURCE);
        if (!melee || !bled || history.some((hit) => hit.source === AXE_DAMAGE_SOURCE)) continue;
        shared.push(
          engine
            .getLastTickEvents()
            .filter((event) => event.type === 'hitsplat_spawned' && event.targetId === 'player')
            .map((event) => (event as Extract<GameEvent, { type: 'hitsplat_spawned' }>).hitsplatType),
        );
      }
    }
    expect(shared.length).toBeGreaterThan(0);
    for (const splats of shared) {
      expect(splats).toHaveLength(2);
      expect(splats[0]).not.toBe('bleed');
      expect(splats[1]).toBe('bleed');
    }
  });
});

describe('Swinging Axes: a bleed restarted on a due tick', () => {
  it('still lands the bleed hit due on the tick a new axe hit restarts it, then restarts from that hit', () => {
    // Standing still off the middle, where routes cover the tile on different steps, a later axe hits on a tick the last hit's bleed is due (hits 6, 11 or 16 ticks apart).
    const tiles = [toLocal([1127, 3420]), toLocal([1131, 3416]), toLocal([1127, 3416]), toLocal([1131, 3420])];
    for (const tile of tiles) {
      for (let seed = 1; seed <= 30; seed++) {
        const engine = createRun(seed);
        wake(engine);
        const restarts: number[] = [];
        while (engine.currentTick < 150) {
          engine.advanceTick(tile);
          const started = engine
            .getLastTickEvents()
            .some((event) => event.type === 'game_message' && JSON.stringify(event).includes('started bleeding'));
          if (started) restarts.push(engine.currentTick);
          const [first, second] = restarts.slice(-2);
          if (second === undefined || !bleedTicks(first).includes(second)) continue;
          const bleeds = hitsOn(engine, AXE_BLEED_SOURCE).map((hit) => hit.tick);
          expect(bleeds.filter((tick) => tick > first)).toEqual(bleedTicks(first).filter((tick) => tick <= second));
          while (engine.currentTick < second + 6) engine.advanceTick(tile);
          expect(hitsOn(engine, AXE_BLEED_SOURCE).map((hit) => hit.tick)).toContain(second + 6);
          return;
        }
      }
    }
    throw new Error('No seed restarted a bleed on a due tick');
  });
});

describe('Swinging Axes: healing', () => {
  it('heals him for half his melee and nothing for axes or bleed, as recorded', () => {
    // 9 recorded axe hits with no heal splat; every melee hit heals floor(x / 2) (VARDORVIS_HEALS). A spike heals floor(x / 2) a tick after it lands (A2 279 → 280).
    const engine = createRun();
    wake(engine);
    const boss = () => world(engine).getNpc(VARDORVIS_ID);
    const actor = boss();
    if (!actor) throw new Error('Vardorvis is missing');
    actor.vitals.hp = 1000;
    const start = engine.currentTick;
    let healSplats = 0;
    for (let tick = start + 1; tick < start + 200; tick++) {
      const before = actor.vitals.hp;
      const naturalHeal = actor.hitpointRegenNextTick === tick && before < VARDORVIS_AWAKENED_MAX_HP ? 1 : 0;
      engine.advanceTick(BESIDE_BOSS_TILE);
      const history = engine.getState().damageHistory.filter((hit) => hit.targetId === 'player');
      const melee = history
        .filter((hit) => hit.tick === tick && hit.sourceNpcTypeId === 12223)
        .reduce((sum, hit) => sum + hit.effectiveDamage, 0);
      const spiked = history
        .filter((hit) => hit.tick === tick - 1 && hit.source === SPIKE_DAMAGE_SOURCE)
        .reduce((sum, hit) => sum + hit.effectiveDamage, 0);
      // The melee heal is applied first, then the spike's, each capped and each with its own splat.
      const room = VARDORVIS_AWAKENED_MAX_HP - before - naturalHeal;
      const meleeHeal = Math.min(Math.floor(melee / 2), room);
      const spikeHeal = Math.min(Math.floor(spiked / 2), room - meleeHeal);
      const expected = naturalHeal + meleeHeal + spikeHeal;
      expect((boss()?.vitals.hp ?? 0) - before, `tick ${tick}`).toBe(expected);
      const heals = engine
        .getLastTickEvents()
        .filter(
          (event) =>
            event.type === 'hitsplat_spawned' && event.targetId === VARDORVIS_ID && event.hitsplatType === 'heal',
        );
      expect(heals, `tick ${tick}`).toHaveLength((meleeHeal > 0 ? 1 : 0) + (spikeHeal > 0 ? 1 : 0));
      healSplats += heals.length;
    }
    expect(hitsOn(engine, AXE_DAMAGE_SOURCE).length).toBeGreaterThan(0);
    expect(healSplats).toBeGreaterThan(0);
  });
});

describe('Swinging Axes: his death', () => {
  const axeTypes = new Set<number>([
    VARDORVIS_NPC_IDS.tendril,
    VARDORVIS_NPC_IDS.travellingAxe,
    VARDORVIS_NPC_IDS.staticAxe,
  ]);
  const axeNpcs = (engine: SimulationEngine) =>
    world(engine)
      .getNpcs()
      .filter((npc) => axeTypes.has(npc.npcTypeId));

  it('removes the tendrils, static and travelling axes when he dies, and a removed axe never hits', () => {
    const { waveTick, routes } = firstWave();
    const axeTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
    // Alive through the tendrils' tick, or the axes' spawn tick; he dies on the next.
    for (const alive of [waveTick, axeTick]) {
      const engine = createRun();
      wake(engine);
      const tile = axeTileAt(routes[0], 2) as Coordinate;
      watch(engine, alive, tile);
      expect(axeNpcs(engine).length).toBeGreaterThan(0);
      engine.setBossHp(0);
      const killTick = alive + 1;
      watch(engine, killTick, tile);
      expect(axeNpcs(engine), `kill on ${killTick}`).toEqual([]);
      watch(engine, axeTick + AXE_TRAVEL_TICKS + 2, tile);
      expect(axeNpcs(engine)).toEqual([]);
      expect(hitsOn(engine, AXE_DAMAGE_SOURCE).filter((hit) => hit.tick > killTick)).toEqual([]);
    }
  });

  it('ends the bleed when he dies, as N2 (no bleed hit after his death on 194)', () => {
    // N2's second bleed (hit 179) had its + 6 and + 11 hits, he died on + 15 and the + 16 hit never came.
    const recorded = VARDORVIS_PACKET_BLEEDS.find((bleed) => bleed.bossDeath !== undefined);
    const death = recorded?.bossDeath;
    if (!recorded || death === undefined) throw new Error('No bleed cut short by his death');
    const killOffset = death - recorded.hit;
    expect(recorded.bleeds.every((tick) => tick <= death)).toBe(true);
    expect(recorded.bleeds).not.toContain(recorded.hit + AXE_BLEED_LAST_OFFSET_TICKS);
    const run = bleedRun({ killOffset });
    expect(run.bleeds.map((hit) => hit.tick - run.hitTick)).toEqual([6, 11]);
    const snapshot = run.engine.getEncounterSnapshot();
    expect(snapshot.kind === 'vardorvis' && snapshot.state.bleedHitsLeft).toBe(0);
  });

  it('draws each bleed hit as a bleed splat of 5 and the axe hit as a damage splat, as recorded (hitsplat type 67)', () => {
    // Every A2 bleed hit before the one that killed reads 5 (VARDORVIS_PLAYER_HITS, cause 'bleed' is hitsplat type 67), as does every P2 bleed hit.
    const recorded = VARDORVIS_PLAYER_HITS.A2.filter((hit) => hit.cause === 'bleed').map((hit) => hit.amount);
    expect(recorded).toEqual([5, 5, 5, 5, 5, 5, 5, 5]);
    expect(VARDORVIS_PACKET_BLEEDS.filter((bleed) => bleed.log === 'P2').map((bleed) => bleed.amount)).toEqual([5]);

    const run = bleedRun({});
    const splats = run.splats.filter((splat) => splat.tick >= run.hitTick);
    expect(splats.filter((splat) => splat.tick === run.hitTick)).toContainEqual({
      tick: run.hitTick,
      amount: run.axeHit.effectiveDamage,
      type: 'damage',
    });
    expect(splats.filter((splat) => splat.type === 'bleed')).toEqual(
      bleedTicks(run.hitTick).map((tick) => ({ tick, amount: AXE_BLEED_DAMAGE, type: 'bleed' })),
    );
  });
});

interface BleedRun {
  engine: SimulationEngine;
  hitTick: number;
  axeHit: { tick: number; effectiveDamage: number };
  bleeds: { tick: number; effectiveDamage: number }[];
  splats: { tick: number; amount: number; type: string }[];
}

// Straight moves, the ones along the edge first.
const DIRECTIONS: readonly Coordinate[] = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** A tile `steps` tiles away in a straight line on the inner floor, with neither it nor the tile between a pillar or under him. */
function stepTarget(engine: SimulationEngine, from: Coordinate, steps: number): Coordinate | null {
  if (steps === 0) return from;
  const boss = world(engine).getNpc(VARDORVIS_ID);
  const underHim = ([x, y]: Coordinate) =>
    !!boss &&
    x >= boss.position[0] &&
    x < boss.position[0] + boss.size &&
    y >= boss.position[1] &&
    y < boss.position[1] + boss.size;
  for (const [dx, dy] of DIRECTIONS) {
    const tiles = Array.from({ length: steps }, (_, i): Coordinate => [from[0] + dx * (i + 1), from[1] + dy * (i + 1)]);
    if (tiles.every((tile) => isInnerFloorTile(tile) && !underHim(tile))) return tiles[tiles.length - 1];
  }
  return null;
}

/** The edge tile behind a route's last tile, which its last step newly covers (A2 275's hit). Only the route from the opposite tendril, on its throw, also reaches it. */
const lastStepTile = (route: AxeRoute): Coordinate => {
  const [last, before] = [route.path[AXE_TRAVEL_TICKS], route.path[AXE_TRAVEL_TICKS - 1]];
  return [last[0] + Math.sign(last[0] - before[0]), last[1] + Math.sign(last[1] - before[1])];
};

/**
 * Takes the first wave's last-step hit from its first route on `axeTick + 5`, then moves on each tick from that hit on: 2 tiles on the offsets in `runs`, 1 on those in `walks`, none otherwise, in a straight line on the inner floor clear of him, along the edge where it can; `killOffset` kills him to die on that offset. Searches seeds for one where every move is as planned and no other travelling hit restarts the bleed before it is over.
 */
function bleedRun({
  runs = [],
  walks = [],
  killOffset,
}: {
  runs?: readonly number[];
  walks?: readonly number[];
  killOffset?: number;
}): BleedRun {
  const lastOffset = AXE_BLEED_LAST_OFFSET_TICKS + 3;
  seeds: for (let seed = 1; seed <= 400; seed++) {
    const { waveTick, routes } = firstWave(seed);
    const hitTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS + AXE_TRAVEL_TICKS;
    const engine = createRun(seed);
    wake(engine);
    let tile = lastStepTile(routes[0]);
    const splats: BleedRun['splats'] = [];
    const bleedStarts: number[] = [];
    const advance = (target: Coordinate) => {
      // Full run energy, so every planned run takes its 2 tiles.
      const player = world(engine).getPlayer();
      if (player) player.runEnergy = { ...player.runEnergy, energy: RUN_ENERGY_MAX };
      engine.advanceTick(target);
      for (const event of engine.getLastTickEvents()) {
        if (event.type === 'game_message' && JSON.stringify(event).includes('started bleeding')) {
          bleedStarts.push(engine.currentTick);
        }
        if (event.type !== 'hitsplat_spawned') continue;
        const splat = event as Extract<GameEvent, { type: 'hitsplat_spawned' }>;
        if (splat.targetId === 'player')
          splats.push({ tick: engine.currentTick, amount: splat.amount, type: splat.hitsplatType });
      }
    };
    while (engine.currentTick < hitTick - 1) advance(tile);
    if (!same(world(engine).getPlayer()?.position ?? [0, 0], tile)) continue;
    for (let offset = 0; offset <= lastOffset; offset++) {
      if (killOffset !== undefined && offset === killOffset) engine.setBossHp(0);
      const steps = runs.includes(offset) ? 2 : walks.includes(offset) ? 1 : 0;
      const target = stepTarget(engine, tile, steps);
      if (!target) continue seeds;
      advance(target);
      const player = world(engine).getPlayer();
      if (!player || !same(player.position, target) || player.movementPath.length !== steps) continue seeds;
      tile = target;
    }
    const started = bleedStarts.filter((tick) => tick >= hitTick - 6 && tick <= hitTick + AXE_BLEED_LAST_OFFSET_TICKS);
    if (started.length !== 1 || started[0] !== hitTick) continue;
    const axeHit = hitsOn(engine, AXE_DAMAGE_SOURCE).find((hit) => hit.tick === hitTick);
    if (!axeHit) continue;
    const bleeds = hitsOn(engine, AXE_BLEED_SOURCE).filter(
      (hit) => hit.tick > hitTick && hit.tick <= hitTick + AXE_BLEED_LAST_OFFSET_TICKS + 2,
    );
    return { engine, hitTick, axeHit, bleeds, splats };
  }
  throw new Error('No seed gave a lone axe hit with the planned moves');
}

/** The bleed rule applied to recorded moves: the core plus a hit 2 ticks after each run from the hit's tick on, up to hit + 16. */
const predictedBleed = (hit: number, runs: readonly number[]) =>
  [
    ...new Set([
      ...bleedTicks(hit),
      ...runs.map((tick) => bleedRunHitTick(hit, tick)).filter((tick): tick is number => tick !== null),
    ]),
  ].sort((a, b) => a - b);

describe('Swinging Axes: bleed schedule', () => {
  it('fits every recorded bleed: hits on + 6, + 11 and + 16, and one 2 ticks after each run step, merged on shared ticks', () => {
    for (const bleed of VARDORVIS_PACKET_BLEEDS) {
      const predicted = predictedBleed(bleed.hit, bleed.runs);
      // N2's second bleed lost its + 16 hit to his death on + 15.
      const due = predicted.filter((tick) => bleed.bossDeath === undefined || tick <= bleed.bossDeath);
      expect(bleed.bleeds, `${bleed.log} ${bleed.hit}`).toEqual(due);
    }
    // The recordings, with their one-tick movement lag, keep the core: A1 32 and A2 42 bled on + 6, + 11 and + 16 and never past it.
    for (const [attempt, hitTick] of [
      ['A1', 32],
      ['A2', 42],
    ] as const) {
      const ticks = VARDORVIS_PLAYER_HITS[attempt]
        .filter((hit) => hit.cause === 'bleed' && hit.tick > hitTick && hit.tick <= hitTick + 20)
        .map((hit) => hit.tick);
      for (const tick of bleedTicks(hitTick)) expect(ticks, attempt).toContain(tick);
      expect(Math.max(...ticks)).toBe(hitTick + AXE_BLEED_LAST_OFFSET_TICKS);
    }
  });

  it('bleeds 3 times for 15 for a player who stands still, on + 6, + 11 and + 16', () => {
    expect(bleedTicks(42)).toEqual([48, 53, 58]);
    const run = bleedRun({});
    expect(run.bleeds.map((hit) => hit.tick - run.hitTick)).toEqual([6, 11, 16]);
    expect(run.bleeds.reduce((sum, hit) => sum + hit.effectiveDamage, 0)).toBe(15);
  });

  it('adds a hit 2 ticks after each run step and none for a walk, as P2 196 and N2 42 and 179', () => {
    for (const bleed of VARDORVIS_PACKET_BLEEDS) {
      const runs = bleed.runs.filter((tick) => tick >= bleed.hit).map((tick) => tick - bleed.hit);
      const walks = bleed.walks.filter((tick) => tick >= bleed.hit).map((tick) => tick - bleed.hit);
      const run = bleedRun({ runs, walks });
      const expected = predictedBleed(0, runs);
      expect(
        run.bleeds.map((hit) => hit.tick - run.hitTick),
        `${bleed.log} ${bleed.hit}`,
      ).toEqual(expected);
      // 15 for the core and 5 for each extra hit that does not merge into it.
      expect(run.bleeds.reduce((sum, hit) => sum + hit.effectiveDamage, 0)).toBe(AXE_BLEED_DAMAGE * expected.length);
    }
  });

  it('adds nothing for a run on + 15 or later, so the bleed ends on + 16', () => {
    // P2 212: the run on + 16 brought no hit on + 18.
    const run = bleedRun({ runs: [15, 16] });
    expect(run.bleeds.map((hit) => hit.tick - run.hitTick)).toEqual([6, 11, 16]);
    expect(bleedRunHitTick(0, 14)).toBe(16);
    expect(bleedRunHitTick(0, 15)).toBeNull();
  });
});

describe('Swinging Axes: hit order', () => {
  it('lands an axe hit after his melee on a tick with both, as P2 196 (melee 4, then the axe 36)', () => {
    expect(VARDORVIS_PACKET_MELEE_THEN_AXE.splats).toEqual([4, 36]);
    const middle = toLocal([1129, 3418]);
    let shared = 0;
    for (let seed = 1; seed <= 20 && shared < 3; seed++) {
      const engine = createRun(seed);
      wake(engine);
      while (engine.currentTick < 120) {
        engine.advanceTick(middle);
        const tick = engine.currentTick;
        const history = engine.getState().damageHistory.filter((hit) => hit.targetId === 'player' && hit.tick === tick);
        const melee = history.findIndex((hit) => hit.sourceNpcTypeId === 12223);
        const axe = history.findIndex((hit) => hit.source === AXE_DAMAGE_SOURCE);
        if (melee < 0 || axe < 0) continue;
        expect(melee, `seed ${seed} tick ${tick}`).toBeLessThan(axe);
        shared++;
      }
    }
    expect(shared).toBeGreaterThan(0);
  });

  it('checks an axe hit against the overhead the player had before a head that lands unblocked on the same tick', () => {
    const middle = toLocal([1129, 3418]);
    for (let seed = 1; seed <= 60; seed++) {
      const engine = createRun(seed);
      wake(engine);
      engine.setBossHp(1000);
      while (engine.currentTick < 200) {
        engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
        engine.advanceTick(middle);
        const tick = engine.currentTick;
        const history = engine.getState().damageHistory.filter((hit) => hit.targetId === 'player' && hit.tick === tick);
        const head = history.find((hit) => hit.source === HEAD_DAMAGE_SOURCE);
        const axe = history.find((hit) => hit.source === AXE_DAMAGE_SOURCE);
        if (!head || !axe || axe.activePrayer !== PrayerType.ProtectMelee) continue;
        expect(axe.prayedCorrectly).toBe(true);
        expect(axe.effectiveDamage).toBeLessThanOrEqual(AXE_MAX_HIT * AXE_PRAYER_MULTIPLIER);
        return;
      }
    }
    throw new Error('No seed landed a head and a protected axe hit on one tick');
  });
});

describe('Swinging Axes: recorded contacts on server tiles', () => {
  for (const contact of VARDORVIS_PACKET_AXE_CONTACTS) {
    it(`${contact.hit === null ? 'misses' : 'hits'} as ${contact.log} ${contact.axeTick}`, () => {
      const route = routeFrom(toLocal(contact.tendril));
      // The sim reads, on tick axeTick + i, the tile the player ended the last tick on against path[i].
      const hits: number[] = [];
      for (const [tick, , to] of contact.moves) {
        const i = tick + 1 - contact.axeTick;
        if (axeHits(route, i, toLocal(to))) hits.push(tick + 1);
      }
      expect(hits).toEqual(contact.hit === null ? [] : [contact.hit]);
    });
  }

  it('hits on the spawn step onto path[0] (N2 179), which the wake on every step would miss', () => {
    const contact = VARDORVIS_PACKET_AXE_CONTACTS.find((c) => c.log === 'N2');
    if (!contact) throw new Error('missing N2 contact');
    const route = routeFrom(toLocal(contact.tendril));
    const end = toLocal(contact.moves[0][2]);
    expect(end).toEqual(axeTileAt(route, 0));
    expect(axeHits(route, 1, end)).toBe(true);
  });

  it('checks only the end tile of a run (N1 63): the start and middle tiles the axe newly covers are not hit', () => {
    const contact = VARDORVIS_PACKET_AXE_CONTACTS.find((c) => c.log === 'N1');
    if (!contact) throw new Error('missing N1 contact');
    const route = routeFrom(toLocal(contact.tendril));
    const [tick, from, to] = contact.moves[0];
    const i = tick + 1 - contact.axeTick;
    const middle: Coordinate = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    expect(axeHits(route, i, toLocal(from))).toBe(true);
    expect(axeHits(route, i, toLocal(middle))).toBe(true);
    expect(axeHits(route, i, toLocal(to))).toBe(false);

    // Through the engine: the same runs on the route's own ticks, with no hit from that axe.
    for (let seed = 1; seed <= 200; seed++) {
      const { waveTick, routes } = firstWave(seed);
      if (!routes.some((r) => r === route)) continue;
      const axeTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
      const plan = new Map(contact.moves.map(([t, , dest]) => [t - contact.axeTick + axeTick, toLocal(dest)]));
      const start = toLocal(from);
      // Only runs where no other axe of the wave touches these tiles.
      const others = routes.filter((r) => r !== route);
      const tiles = [start, ...plan.values()];
      if (others.some((r) => tiles.some((t) => tendrilHits(r, t) || [0, 1, 2, 3, 4, 5].some((k) => axeHits(r, k, t)))))
        continue;
      const engine = createRun(seed);
      wake(engine);
      while (engine.currentTick < Math.min(...plan.keys()) - 1) engine.advanceTick(start);
      if (!same(world(engine).getPlayer()?.position ?? [0, 0], start)) continue;
      const bleedStarts: number[] = [];
      let asPlanned = true;
      let tile = start;
      while (engine.currentTick < axeTick + AXE_TRAVEL_TICKS) {
        const next = engine.currentTick + 1;
        tile = plan.get(next) ?? tile;
        engine.advanceTick(tile);
        if (plan.has(next) && world(engine).getPlayer()?.movementPath.length !== 2) asPlanned = false;
        const started = engine
          .getLastTickEvents()
          .some((event) => event.type === 'game_message' && JSON.stringify(event).includes('started bleeding'));
        if (started) bleedStarts.push(next);
      }
      if (!asPlanned) continue;
      expect(bleedStarts).toEqual([]);
      return;
    }
    throw new Error('No seed sent that route alone');
  });
});
