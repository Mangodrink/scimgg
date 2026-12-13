import { beforeAll, describe, expect, it } from 'vitest';
import type { NpcProjectileCue } from '../../../core/events/encounterVisual';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { OLM_LEFT_CLAW_ACTOR_ID, OLM_SPOTANIMS } from '../../../npcs/olm/constants';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { OLM_ACID_SPLASH_EVENT, OLM_PHASE_ANIM_EVENT } from '../constants';
import { FACED_FLOOR_INDEX_RANGES } from './fixtures/olmSpecialsCapture';
import {
  type ChatLine,
  chatLinesOf,
  createOlmTestEngine,
  isInFloorIndexStrata,
  olmState,
  projectilesOf,
  restoreArenaGlobalsAfterEach,
  tileOf,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const DRIP_LINE = {
  text: 'The Great Olm has smothered you in acid. It starts to drip off slowly.',
  color: '#ff0000',
};
const ACID_RISE_LINE = [
  { text: 'The Great Olm rises with the power of ' },
  { text: 'acid', color: '#00ff00' },
  { text: '.' },
];
const LANCE_GEAR = { weapon: 22978, shield: 12954, amulet: 29804, body: 30779, legs: 30781, hands: 22981 };

function acidEngine(startPos: Coordinate, seed = 31, mechanics: Partial<MechanicsConfig> = {}) {
  return createOlmTestEngine(
    startPos,
    { olmAttacks: false, olmSpecials: true, olmElement: 'acid', ...mechanics },
    seed,
  );
}

const poolsOf = (engine: SimulationEngine) => olmState(engine).acidPools ?? [];
const poolTiles = (engine: SimulationEngine) =>
  poolsOf(engine)
    .map((pool) => `${pool.x},${pool.y}`)
    .sort();

const acidHitTicks = (engine: SimulationEngine) =>
  engine
    .getDamageHistory()
    .filter((hit) => hit.source === 'OlmAcidPool')
    .map((hit) => hit.tick);

function step(engine: SimulationEngine, walkTarget: Coordinate): number {
  engine.advanceTick([...walkTarget]);
  return engine.currentTick;
}

const sprayOf = (engine: SimulationEngine): NpcProjectileCue[] =>
  projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.acidSpit).filter((spit) => spit.target.kind === 'tile');

/** The first Acid Spray a standing player draws, with its cast tick. */
function firstSpray(
  stand: Coordinate,
  mechanics: Partial<MechanicsConfig> = {},
): { engine: SimulationEngine; tick: number; spits: NpcProjectileCue[] } {
  const engine = acidEngine(stand, 1, { olmAttacks: true, ...mechanics });
  for (let t = 0; t < 500; t++) {
    const tick = step(engine, stand);
    const spits = sprayOf(engine);
    if (spits.length > 0) return { engine, tick, spits };
  }
  throw new Error(`No Acid Spray for a player standing on ${stand.join(',')}`);
}

const chebyshev = (a: Readonly<Coordinate>, b: Readonly<Coordinate>) =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const mouthOf = (spit: NpcProjectileCue): Coordinate => [spit.sourcePosition[0] - 0.5, spit.sourcePosition[1] - 0.5];
const tileOfSpit = (spit: NpcProjectileCue): Coordinate => tileOf(spit.target);

describe('Great Olm Acid phase', () => {
  it('pools the tile under the dripping player from the tick after the cast, a run’s middle tile too, through cast + 24', () => {
    const engine = acidEngine([32, 44]);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    expect(poolTiles(engine)).toEqual([]);
    step(engine, [32, 44]);
    expect(poolTiles(engine)).toEqual(['32,44']);
    // Running two tiles: both are pooled on the next tick, not as the player steps.
    step(engine, [32, 46]);
    expect(poolTiles(engine)).toEqual(['32,44']);
    step(engine, [32, 46]);
    expect(poolTiles(engine)).toEqual(['32,44', '32,45', '32,46']);

    while (engine.currentTick < 22) step(engine, [32, 46]);
    // A step on cast + 23 is pooled on cast + 24, the drip's last tick; one on cast + 24 is not.
    step(engine, [33, 46]);
    expect(step(engine, [34, 46])).toBe(24);
    expect(poolTiles(engine)).toContain('33,46');
    expect(olmState(engine).acidDripTicks).toBe(0);
    step(engine, [34, 46]);
    expect(poolTiles(engine)).not.toContain('34,46');
  });

  it('keeps pooling a player standing still, who is hit every tick until the last pool goes', () => {
    const engine = acidEngine([32, 44]);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    for (let t = 0; t < 40; t++) step(engine, [32, 44]);
    // The first pool (ticks 1–15) is re-added as it goes on 16 (to 31): hits from 2 through 31.
    expect(acidHitTicks(engine)).toEqual(Array.from({ length: 30 }, (_, i) => i + 2));
    for (const hit of engine.getDamageHistory().filter((h) => h.source === 'OlmAcidPool')) {
      expect(hit.baseDamage).toBeGreaterThanOrEqual(3);
      expect(hit.baseDamage).toBeLessThanOrEqual(6);
    }
    const damages = new Set(
      engine.getDamageHistory().flatMap((h) => (h.source === 'OlmAcidPool' ? [h.baseDamage] : [])),
    );
    expect([...damages].sort()).toEqual([3, 4, 5, 6]);
  });

  it('hits on the poison splat and poisons at severity 10 (2 damage a hit)', () => {
    const engine = acidEngine([32, 44]);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    step(engine, [32, 44]);
    expect(engine.getState().poisonVarp).toBe(0);
    step(engine, [32, 44]);
    expect(acidHitTicks(engine)).toEqual([2]);
    expect(engine.getState().poisonVarp).toBe(10);
    const [hit] = engine.getDamageHistory().filter((h) => h.source === 'OlmAcidPool');
    expect(
      engine.getLastTickEvents().filter((event) => event.type === 'hitsplat_spawned' && event.targetId === 'player'),
    ).toContainEqual(expect.objectContaining({ amount: hit.effectiveDamage, hitsplatType: 'poison' }));
  });

  it('judges a pool on the tile the player started the tick on', () => {
    const engine = acidEngine([30, 40]);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    step(engine, [30, 40]);
    // Stepping off the pool on 2 still hits.
    step(engine, [31, 40]);
    expect(acidHitTicks(engine)).toEqual([2]);
    // Back onto it on 3: no hit as the player arrives, one on the next tick.
    step(engine, [30, 40]);
    expect(engine.getState().playerPosition).toEqual([30, 40]);
    expect(acidHitTicks(engine)).toEqual([2]);
    step(engine, [30, 40]);
    expect(acidHitTicks(engine)).toEqual([2, 4]);
  });

  it('lets a drip pool stand 15 ticks', () => {
    const engine = acidEngine([30, 40]);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    step(engine, [30, 40]);
    expect(olmState(engine).acidPools).toEqual([{ x: 30, y: 40, ticksRemaining: 15 }]);
    // Walking away, so the drip never pools [30, 40] again.
    const route: Coordinate[] = [
      [31, 40],
      [32, 40],
      [33, 40],
      [34, 40],
      [35, 40],
      [36, 40],
      [36, 41],
      [36, 42],
      [36, 43],
      [36, 44],
      [36, 45],
      [36, 46],
      [36, 47],
      [36, 48],
    ];
    for (const target of route) step(engine, target);
    expect(engine.currentTick).toBe(15);
    expect(poolTiles(engine)).toContain('30,40');
    step(engine, [36, 49]);
    expect(poolTiles(engine)).not.toContain('30,40');
  });

  it('casts Acid Drip with its red chat line and an auto-like spit at the player, the first pool a tick later', () => {
    // The Head Phase has no Left Claw, so no Portal moves the player off the stand.
    const stand: Coordinate = [33, 44];
    const engine = acidEngine(stand, 1, { olmAttacks: true, olmStartPhase: 'head', infiniteHealth: true });
    for (let t = 0; t < 400; t++) {
      step(engine, stand);
      const events = engine.getLastTickEvents();
      if (!chatLinesOf(events).some((line) => line.text === DRIP_LINE.text)) continue;
      expect(chatLinesOf(events)).toContainEqual(DRIP_LINE);
      const [spit] = projectilesOf(events, OLM_SPOTANIMS.acidSpit);
      expect(spit).toMatchObject({ target: { kind: 'actor', actorId: 'player' }, endHeight: 160, slope: 0 });
      expect(spit.endDelayCycles).toBe(46 + 5 * chebyshev(mouthOf(spit), stand));
      expect(poolTiles(engine)).not.toContain('33,44');
      expect(olmState(engine).acidDripTicks).toBe(24);
      step(engine, stand);
      expect(poolTiles(engine)).toContain('33,44');
      return;
    }
    throw new Error('No Acid Drip cast');
  });

  describe('Acid Spray, over one sample of sprays', () => {
    interface SampledSpray {
      readonly mouthRow: 42 | 44 | 46;
      readonly spits: readonly NpcProjectileCue[];
      readonly chat: readonly ChatLine[];
    }
    const sprays: SampledSpray[] = [];
    beforeAll(() => {
      for (const stand of [
        [33, 37],
        [33, 44],
        [33, 51],
        [30, 40],
        [35, 48],
      ] as Coordinate[]) {
        for (let seed = 1; seed <= 4; seed++) {
          const engine = acidEngine(stand, seed, { olmAttacks: true });
          for (let t = 0; t < 400; t++) {
            step(engine, stand);
            const spits = sprayOf(engine);
            if (spits.length === 0) continue;
            const mouthRow = mouthOf(spits[0])[1] as SampledSpray['mouthRow'];
            sprays.push({ mouthRow, spits, chat: chatLinesOf(engine.getLastTickEvents()) });
          }
        }
      }
    });

    it.each([
      ['facing south', 42],
      ['facing the middle', 44],
      ['facing north', 46],
    ] as const)('sprays stratified tiles over the floor the head faces (%s), in index order, with no chat line', (_, mouthRow) => {
      const faced = sprays.filter((spray) => spray.mouthRow === mouthRow);
      expect(faced.length).toBeGreaterThan(5);
      const [lo, hi] = FACED_FLOOR_INDEX_RANGES[mouthRow];
      for (const { spits, chat } of faced) {
        expect(spits.every((spit) => mouthOf(spit)[1] === mouthRow)).toBe(true);
        expect(isInFloorIndexStrata(spits.map(tileOfSpit), lo, hi)).toBe(true);
        for (const spit of spits) {
          expect(spit.endDelayCycles).toBe(46 + 10 * chebyshev(mouthOf(spit), tileOfSpit(spit)));
          expect(spit).toMatchObject({ startDelayCycles: 32, endHeight: 0, slope: 5 });
        }
        expect(chat.filter((line) => /acid/i.test(line.text))).toEqual([]);
      }
    });

    it('puts at most 2 spits in a row and only x = 28 past the faced rows, as live kills do', () => {
      for (const { mouthRow, spits } of sprays) {
        const tiles = spits.map(tileOfSpit);
        const perRow = new Map<number, number>();
        for (const [, y] of tiles) perRow.set(y, (perRow.get(y) ?? 0) + 1);
        expect(Math.max(...perRow.values())).toBeLessThanOrEqual(2);
        const lastFacedRow = 35 + Math.floor(FACED_FLOOR_INDEX_RANGES[mouthRow][1] / 10) - 1;
        expect(tiles.filter(([x, y]) => y > lastFacedRow && x !== 28)).toEqual([]);
      }
    });

    it('draws the spit count from the scale-1 range, 7–10', () => {
      const counts = new Set(sprays.map((spray) => spray.spits.length));
      expect([...counts].sort((a, b) => a - b)).toEqual([7, 8, 9, 10]);
    });
  });

  it('lands each spray pool a tick after its spit’s hit delay, with its splash, for 14 ticks', () => {
    const stand: Coordinate = [33, 44];
    const { engine, tick: castTick, spits } = firstSpray(stand);
    const landTicks = new Map(
      spits.map((spit) => [tileOfSpit(spit).join(','), castTick + Math.floor((spit.endDelayCycles - 1) / 30) + 1]),
    );
    const lastLand = Math.max(...landTicks.values());
    const seen = new Map<string, number>();
    const splashes = new Map<string, number>();
    while (engine.currentTick < lastLand) {
      const tick = step(engine, stand);
      for (const event of engine.getLastTickEvents()) {
        if (event.type === OLM_ACID_SPLASH_EVENT) {
          splashes.set(String((event as { readonly position?: unknown }).position), tick);
        }
      }
      for (const pool of poolsOf(engine)) {
        const key = `${pool.x},${pool.y}`;
        if (landTicks.has(key) && !seen.has(key)) seen.set(key, tick);
      }
    }
    expect(Object.fromEntries(splashes)).toEqual(Object.fromEntries(landTicks));
    for (const [key, land] of landTicks) {
      expect(seen.get(key), key).toBe(land);
    }
    // The last pool to land is shown for 14 ticks.
    const lastKey = [...landTicks].find(([, land]) => land === lastLand)![0];
    const lastPool = () => poolsOf(engine).find((p) => `${p.x},${p.y}` === lastKey);
    expect(lastPool()?.ticksRemaining).toBe(14);
    while (engine.currentTick < lastLand + 13) step(engine, stand);
    expect(lastPool()?.ticksRemaining).toBe(1);
    step(engine, stand);
    expect(lastPool()).toBeUndefined();
  });

  it('keeps a drip running through a head fall and opens the next phase with its element line', () => {
    const engine = acidEngine([37, 40], 86, { olmMageHandDead: true });
    const world = Reflect.get(engine, 'worldState') as WorldState;
    world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)!.vitals.hp = 5;
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    let fallTick = -1;
    while (fallTick < 0 && engine.currentTick < 14) {
      const tick = step(engine, [37, 40]);
      if (
        engine
          .getLastTickEvents()
          .some((ev) => ev.type === OLM_PHASE_ANIM_EVENT && (ev as { kind?: string }).kind === 'fall')
      )
        fallTick = tick;
    }
    expect(fallTick).toBeGreaterThan(0);
    expect(fallTick).toBeLessThan(16);
    // The first pool goes on 16 and the drip, still running, puts another under the player.
    while (engine.currentTick < 16) step(engine, [37, 40]);
    expect(olmState(engine).acidPools).toEqual([{ x: 37, y: 40, ticksRemaining: 15 }]);

    let riseLines = 0;
    for (let t = 0; t < 60 && olmState(engine).phase === 1; t++) {
      step(engine, [37, 40]);
      if (chatLinesOf(engine.getLastTickEvents()).some((line) => line.text === ACID_RISE_LINE[0].text)) riseLines++;
    }
    expect(olmState(engine).phase).toBe(2);
    expect(riseLines).toBe(1);
  });

  describe('lifecycle', () => {
    const splashedIn = (engine: SimulationEngine) =>
      engine.getLastTickEvents().filter((event) => event.type === OLM_ACID_SPLASH_EVENT);
    const landTickOf = (castTick: number, spit: NpcProjectileCue) =>
      castTick + Math.floor((spit.endDelayCycles - 1) / 30) + 1;

    /** A Head Phase Acid Spray in flight, with a drip running and its first pool down, a tick after the cast. */
    function sprayInFlightWithDrip() {
      const stand: Coordinate = [33, 44];
      const { engine, tick, spits } = firstSpray(stand, { olmStartPhase: 'head', infiniteHealth: true });
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
      step(engine, stand);
      expect(olmState(engine).acidDripTicks).toBeGreaterThan(0);
      expect(poolTiles(engine)).toContain('33,44');
      return { engine, stand, lastLand: Math.max(...spits.map((spit) => landTickOf(tick, spit))) };
    }

    it('clears the drip, its pools and a spray in flight on victory, and lands nothing after', () => {
      const { engine, stand, lastLand } = sprayInFlightWithDrip();
      engine.setBossHp(0);
      step(engine, stand);
      expect(olmState(engine).isComplete).toBe(true);
      expect(engine.currentTick).toBeLessThan(lastLand);
      // Decided: the closeout runs on for a few ticks, then the engine stops.
      for (let t = 0; t < 6; t++) {
        expect(olmState(engine)).toMatchObject({ acidPools: [], acidDripTicks: 0 });
        step(engine, stand);
        expect(splashedIn(engine)).toEqual([]);
      }
    });

    it('clears the drip, its pools and a spray in flight on a phase jump, and lands nothing after', () => {
      const { engine, stand, lastLand } = sprayInFlightWithDrip();
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'jump-phase', phase: 1 });
      while (engine.currentTick <= lastLand + 2) {
        step(engine, stand);
        expect(olmState(engine)).toMatchObject({ acidPools: [], acidDripTicks: 0 });
        expect(splashedIn(engine)).toEqual([]);
      }
    });

    it('drops a spray still in flight at a head fall but keeps the pools down and the drip running', () => {
      const stand: Coordinate = [37, 40];
      const engineFor = (seed: number) => {
        const engine = acidEngine(stand, seed, { olmAttacks: true, olmMageHandDead: true });
        engine.setEquipment(LANCE_GEAR);
        engine.setSelectedAttackStyleIndex(0);
        return engine;
      };
      for (let seed = 1; seed <= 10; seed++) {
        // The seed's first spray, then the same fight with the last claw killed just before it, so the
        // head falls while the spits fly.
        const probe = engineFor(seed);
        let sprayTick = -1;
        for (let t = 0; t < 300 && sprayTick < 0; t++) {
          step(probe, stand);
          if (sprayOf(probe).length > 0) sprayTick = probe.currentTick;
        }
        for (let lead = 2; lead <= 8 && sprayTick > lead; lead++) {
          const engine = engineFor(seed);
          while (engine.currentTick < sprayTick - lead) step(engine, stand);
          (Reflect.get(engine, 'worldState') as WorldState).getNpc(OLM_LEFT_CLAW_ACTOR_ID)!.vitals.hp = 1;
          engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
          engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
          let spray: { tick: number; spits: NpcProjectileCue[] } | null = null;
          let fallTick = -1;
          for (let t = 0; t < 20 && fallTick < 0; t++) {
            const tick = step(engine, stand);
            const spits = sprayOf(engine);
            if (spits.length > 0) spray = { tick, spits };
            const fell = engine
              .getLastTickEvents()
              .some((ev) => ev.type === OLM_PHASE_ANIM_EVENT && (ev as { kind?: string }).kind === 'fall');
            if (fell) fallTick = tick;
          }
          const late = spray ? spray.spits.filter((spit) => landTickOf(spray.tick, spit) > fallTick) : [];
          if (!spray || fallTick < 0 || late.length === 0) continue;

          expect(poolTiles(engine)).toContain('37,40');
          expect(olmState(engine).acidDripTicks).toBeGreaterThan(0);
          const lateTiles = new Set(late.map((spit) => tileOfSpit(spit).join(',')));
          const lastLand = Math.max(...late.map((spit) => landTickOf(spray.tick, spit)));
          for (let t = fallTick; t <= lastLand; t++) {
            step(engine, stand);
            expect(splashedIn(engine)).toEqual([]);
            expect(poolTiles(engine).filter((tile) => lateTiles.has(tile) && tile !== '37,40')).toEqual([]);
          }
          expect(poolTiles(engine)).toContain('37,40');
          return;
        }
      }
      throw new Error('No seed in 1..10 has a spray in flight at a head fall');
    });
  });

  it('sends the element line as an elemental phase opens, and none for Phase 3', () => {
    const p1 = acidEngine([33, 44]);
    step(p1, [33, 44]);
    expect(chatLinesOf(p1.getLastTickEvents())).toEqual(ACID_RISE_LINE);
    step(p1, [33, 44]);
    expect(chatLinesOf(p1.getLastTickEvents())).toEqual([]);

    p1.executeEncounterCommand({ encounter: 'great_olm', type: 'jump-phase', phase: 3 });
    step(p1, [33, 44]);
    expect(chatLinesOf(p1.getLastTickEvents())).toEqual([]);
    p1.executeEncounterCommand({ encounter: 'great_olm', type: 'jump-phase', phase: 2 });
    step(p1, [33, 44]);
    expect(chatLinesOf(p1.getLastTickEvents())).toEqual(ACID_RISE_LINE);
  });

  it('fires no acid attacks with Specials & Elements off', () => {
    const engine = acidEngine([33, 44], 77, { olmAttacks: true, olmSpecials: false });
    for (let t = 0; t < 400; t++) {
      step(engine, [33, 44]);
      expect(projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.acidSpit)).toEqual([]);
    }
    expect(olmState(engine).acidPools).toEqual([]);
  });
});
