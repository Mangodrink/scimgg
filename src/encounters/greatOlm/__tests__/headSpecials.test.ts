import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../../core/events/types';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { OLM_HEAD_ACTOR_ID, OLM_SPOTANIMS } from '../../../npcs/olm/constants';
import type { OlmElement, OlmPhase } from '../constants';
import type { GreatOlmEncounter } from '../GreatOlmEncounter';
import {
  chooseHeadAttack,
  type HeadAttackReadyAt,
  type HeadAttackState,
  initialHeadAttackReadyAt,
  startHeadAttackCooldowns,
} from '../headAttacks';
import {
  createOlmTestEngine,
  headAttackedThisTick,
  projectilesOf,
  restoreArenaGlobalsAfterEach,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

/**
 * The elemental phase attacks, with their own cooldown in head attacks and how to see a cast. Each
 * element's attacks are added here; every pair of elemental attacks is also at least the shared 3
 * head attacks apart.
 */
const ELEMENTAL_ATTACKS: readonly {
  readonly name: string;
  readonly element: OlmElement;
  readonly cooldownAttacks: number;
  readonly castIn: (events: readonly GameEvent[]) => boolean;
}[] = [
  {
    name: 'Acid Spray',
    element: 'acid',
    cooldownAttacks: 6,
    castIn: (events) => projectilesOf(events, OLM_SPOTANIMS.acidSpit).some((spit) => spit.target.kind === 'tile'),
  },
  {
    name: 'Acid Drip',
    element: 'acid',
    cooldownAttacks: 10,
    castIn: (events) => projectilesOf(events, OLM_SPOTANIMS.acidSpit).some((spit) => spit.target.kind === 'actor'),
  },
];
const SHARED_COOLDOWN_ATTACKS = 3;
const LIFE_SIPHON_COOLDOWN_ATTACKS = 10;
const OPENING_LOCKOUT_ATTACKS = 3;
/** A player standing in view is attacked every 8 ticks, so these gaps are 8 ticks an attack. */
const TICKS_PER_ATTACK = 8;

const STAND: [number, number] = [33, 44];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

interface HeadAttackLog {
  /** Head attack indices of each elemental attack's casts, by name. */
  readonly casts: Map<string, number[]>;
  /** Ticks of each elemental attack's casts, by name. */
  readonly castTicks: Map<string, number[]>;
  /** Head attack indices of any elemental attack. */
  readonly elementals: number[];
  readonly lifeSiphons: number[];
  /** Head attacks logged. */
  readonly attacks: number;
  /** The index among the head's attacks of the first elemental attack, or -1. */
  readonly firstElementalAttack: number;
}

function logHeadAttacks(engine: SimulationEngine, ticks: number): HeadAttackLog {
  const casts = new Map<string, number[]>(ELEMENTAL_ATTACKS.map((attack) => [attack.name, []]));
  const castTicks = new Map<string, number[]>(ELEMENTAL_ATTACKS.map((attack) => [attack.name, []]));
  const elementals: number[] = [];
  const lifeSiphons: number[] = [];
  let attacks = 0;
  let firstElementalAttack = -1;
  for (let t = 0; t < ticks; t++) {
    engine.advanceTick([...STAND]);
    const events = engine.getLastTickEvents();
    const cast = ELEMENTAL_ATTACKS.filter((attack) => attack.castIn(events));
    for (const attack of cast) {
      casts.get(attack.name)!.push(attacks);
      castTicks.get(attack.name)!.push(engine.currentTick);
    }
    if (cast.length > 0) {
      elementals.push(attacks);
      if (firstElementalAttack < 0) firstElementalAttack = attacks;
    }
    if (projectilesOf(events, OLM_SPOTANIMS.healSpit).length > 0) lifeSiphons.push(attacks);
    if (headAttackedThisTick(engine)) attacks++;
  }
  return { casts, castTicks, elementals, lifeSiphons, attacks, firstElementalAttack };
}

const gaps = (values: readonly number[]) => values.slice(1).map((value, i) => value - values[i]);
const minGap = (values: readonly number[]) => Math.min(...gaps(values));

function runs(element: OlmElement, phase: '1' | 'head'): HeadAttackLog[] {
  return SEEDS.map((seed) =>
    logHeadAttacks(
      createOlmTestEngine(STAND, { olmSpecials: true, olmElement: element, olmStartPhase: phase }, seed),
      1200,
    ),
  );
}

describe('Great Olm head specials', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.each([...new Set(ELEMENTAL_ATTACKS.map((attack) => attack.element))])('in %s phases', (element) => {
    let logs: HeadAttackLog[] = [];
    beforeAll(() => {
      logs = runs(element, '1');
    });

    it.each(
      ELEMENTAL_ATTACKS.filter((attack) => attack.element === element),
    )('keeps $name at least $cooldownAttacks head attacks from its last cast', ({ name, cooldownAttacks }) => {
      const casts = logs.flatMap((log) => gaps(log.casts.get(name)!));
      expect(casts.length).toBeGreaterThan(5);
      expect(Math.min(...casts)).toBe(cooldownAttacks);
      const ticks = logs.flatMap((log) => gaps(log.castTicks.get(name)!));
      expect(Math.min(...ticks)).toBe(cooldownAttacks * TICKS_PER_ATTACK);
    });

    it('keeps any two elemental attacks the shared cooldown apart', () => {
      expect(Math.min(...logs.map((log) => minGap(log.elementals)))).toBe(SHARED_COOLDOWN_ATTACKS);
    });

    it('locks elemental attacks out of the first 3 head attacks of the phase', () => {
      const firsts = logs.map((log) => log.firstElementalAttack);
      expect(firsts.every((first) => first >= OPENING_LOCKOUT_ATTACKS)).toBe(true);
      expect(Math.min(...firsts)).toBe(OPENING_LOCKOUT_ATTACKS);
    });
  });

  describe('in the Head Phase', () => {
    let logs: HeadAttackLog[] = [];
    beforeAll(() => {
      logs = runs('acid', 'head');
    });

    it('has no opening lockout', () => {
      expect(
        logs.some((log) => log.firstElementalAttack >= 0 && log.firstElementalAttack < OPENING_LOCKOUT_ATTACKS),
      ).toBe(true);
    });

    it('lets Life Siphon ignore the shared elemental cooldown but start it', () => {
      const afterSiphon: number[] = [];
      const beforeSiphon: number[] = [];
      for (const { elementals, lifeSiphons } of logs) {
        for (const siphon of lifeSiphons) {
          const next = elementals.find((attack) => attack > siphon);
          if (next !== undefined) afterSiphon.push(next - siphon);
          const last = elementals.filter((attack) => attack < siphon).at(-1);
          if (last !== undefined) beforeSiphon.push(siphon - last);
        }
      }
      expect(afterSiphon.length).toBeGreaterThan(20);
      expect(Math.min(...afterSiphon)).toBe(SHARED_COOLDOWN_ATTACKS);
      expect(Math.min(...beforeSiphon)).toBe(1);
    });

    it('keeps Life Siphons its own 10 head attacks apart', () => {
      expect(Math.min(...logs.map((log) => minGap(log.lifeSiphons)))).toBe(LIFE_SIPHON_COOLDOWN_ATTACKS);
    });

    it('fires Life Siphon about as often as live Head Phases (4.9 per 100 head attacks)', () => {
      const siphons = logs.reduce((sum, log) => sum + log.lifeSiphons.length, 0);
      const attacks = logs.reduce((sum, log) => sum + log.attacks, 0);
      expect((100 * siphons) / attacks).toBeGreaterThan(3.5);
      expect((100 * siphons) / attacks).toBeLessThan(6.5);
    });
  });

  describe('with Specials & Elements off', () => {
    it.each([
      ['an elemental attack', 1, [0.5, 0.05, 0], 'fireAcidDrip', { sharedElemental: 6, acidDrip: 13 }],
      ['Life Siphon', 'head', [0.5, 0.9, 0.05], 'fireLifeSiphon', { sharedElemental: 6, lifeSiphon: 13 }],
    ] as const)('still chooses %s, starting its cooldowns, and fires a standard auto instead', (_, phase, rolls, fire, readyAt) => {
      // Style roll, then the choice's draws; nothing more is drawn.
      for (const specials of [true, false]) {
        const { fired, draws, internals } = encounterHeadAttack(specials, phase, rolls);
        expect(fired).toEqual([specials ? fire : 'fireStandardAutoAttack']);
        expect(draws).toBe(rolls.length);
        expect(internals.headAttackReadyAt).toMatchObject(readyAt);
      }
    });

    it('rolls for a Prayer Sphere only when the special roll fails, as with it on', () => {
      for (const specials of [true, false]) {
        expect(encounterHeadAttack(specials, 1, [0.5, 0.5, 0.01, 0])).toMatchObject({
          fired: ['firePrayerSphere'],
          draws: 4,
        });
      }
    });
  });

  describe('chooseHeadAttack', () => {
    const READY = initialHeadAttackReadyAt();

    function choose(state: Partial<HeadAttackState>, rolls: readonly number[]) {
      let draws = 0;
      const choice = chooseHeadAttack(
        {
          phase: 1,
          element: 'acid',
          attackIndex: OPENING_LOCKOUT_ATTACKS,
          readyAt: READY,
          prayerSphereReady: true,
          ...state,
        },
        () => rolls[draws++] ?? 0.99,
      );
      return { choice, draws };
    }

    it('rolls 1/3 in P1/P2 and 1/2 in P3 and the Head Phase, then picks among the eligible in order', () => {
      expect(choose({}, [0.33, 0])).toEqual({ choice: { kind: 'elemental', id: 'acidDrip' }, draws: 2 });
      expect(choose({}, [0.34, 0.99, 0.99])).toEqual({ choice: { kind: 'auto' }, draws: 2 });
      expect(choose({ phase: 3, element: 'empowered' }, [0.49, 0.5])).toEqual({
        choice: { kind: 'elemental', id: 'acidSpray' },
        draws: 2,
      });
    });

    it('draws the pick even with one elemental attack eligible', () => {
      expect(choose({ readyAt: { ...READY, acidDrip: 4 } }, [0, 0])).toEqual({
        choice: { kind: 'elemental', id: 'acidSpray' },
        draws: 2,
      });
    });

    it('makes an attack ready on the attack index its cooldown names', () => {
      expect(choose({ readyAt: { ...READY, sharedElemental: 4 } }, [0, 0]).choice).toEqual({
        kind: 'prayerSphere',
        sphere: 'magic',
      });
      expect(choose({ attackIndex: 4, readyAt: { ...READY, sharedElemental: 4 } }, [0, 0]).choice.kind).toBe(
        'elemental',
      );
    });

    it('locks elemental attacks out of the first 3 attacks of a phase, but not of the Head Phase', () => {
      expect(choose({ attackIndex: 2 }, [0, 0])).toEqual({
        choice: { kind: 'prayerSphere', sphere: 'magic' },
        draws: 2,
      });
      expect(choose({ phase: 'head', element: 'empowered', attackIndex: 0 }, [0, 0]).choice.kind).toBe('elemental');
    });

    it('rolls 1/10 for Life Siphon in the Head Phase when the special roll fails, before the Prayer Sphere roll', () => {
      const head = { phase: 'head', element: 'empowered' } as const;
      expect(choose(head, [0.9, 0.09])).toEqual({ choice: { kind: 'lifeSiphon' }, draws: 2 });
      expect(choose(head, [0.9, 0.1, 0.01, 2 / 3])).toEqual({
        choice: { kind: 'prayerSphere', sphere: 'melee' },
        draws: 4,
      });
    });

    it('rolls Life Siphon with no special roll while no elemental attack is eligible', () => {
      const state = { phase: 'head', element: 'empowered', readyAt: { ...READY, sharedElemental: 4 } } as const;
      expect(choose(state, [0.05])).toEqual({ choice: { kind: 'lifeSiphon' }, draws: 1 });
    });

    it('never rolls Life Siphon outside the Head Phase or before it is ready', () => {
      expect(choose({}, [0.9, 0.01, 0])).toEqual({ choice: { kind: 'prayerSphere', sphere: 'magic' }, draws: 3 });
      const waiting = { phase: 'head', element: 'empowered', readyAt: { ...READY, lifeSiphon: 4 } } as const;
      expect(choose(waiting, [0.9, 0.01, 0])).toEqual({ choice: { kind: 'prayerSphere', sphere: 'magic' }, draws: 3 });
    });

    it('fires a standard auto, with no sphere roll, while the Prayer Sphere is on cooldown', () => {
      expect(choose({ prayerSphereReady: false }, [0.9])).toEqual({ choice: { kind: 'auto' }, draws: 1 });
    });

    it('starts the shared cooldown and the chosen attack’s own, counted from its attack index', () => {
      const readyAt = initialHeadAttackReadyAt();
      startHeadAttackCooldowns(readyAt, { kind: 'elemental', id: 'acidSpray' }, 5);
      expect(readyAt).toEqual({ ...READY, sharedElemental: 8, acidSpray: 11 });
      startHeadAttackCooldowns(readyAt, { kind: 'lifeSiphon' }, 7);
      expect(readyAt).toEqual({ ...READY, sharedElemental: 10, acidSpray: 11, lifeSiphon: 17 });
    });
  });

  describe('cooldown clock', () => {
    it('only moves on head attacks: ticks without one leave it where it is', () => {
      const engine = createOlmTestEngine(STAND, { olmSpecials: true, olmElement: 'acid', olmAttacks: false }, 1);
      const internals = Reflect.get(engine, 'encounter') as unknown as HeadAttackInternals;
      for (let t = 0; t < 120; t++) engine.advanceTick([...STAND]);
      expect(internals.phaseHeadAttackCount).toBe(0);
    });

    it('carries over from Phase 3 into the Head Phase', () => {
      const engine = createOlmTestEngine(STAND, { olmSpecials: true, olmStartPhase: '3' }, 1);
      const internals = Reflect.get(engine, 'encounter') as unknown as HeadAttackInternals;
      const readyAt = { ...initialHeadAttackReadyAt(), sharedElemental: 9, acidDrip: 15, lifeSiphon: 12 };
      internals.phaseHeadAttackCount = 7;
      internals.headAttackReadyAt = { ...readyAt };
      internals.enterHeadPhase({ tick: engine.currentTick, tickEvents: { emit: () => {} } });
      expect(internals.phaseHeadAttackCount).toBe(7);
      expect(internals.headAttackReadyAt).toEqual(readyAt);
    });
  });
});

type HeadAttackInternals = {
  random: () => number;
  phase: OlmPhase;
  phaseHeadAttackCount: number;
  headAttackReadyAt: HeadAttackReadyAt;
  performHeadAttack: (...args: unknown[]) => void;
  enterHeadPhase: (ctx: unknown) => void;
};

/**
 * One head attack through the encounter on scripted rolls (the style roll first): P1 past the opening
 * lockout, or the Head Phase, with every cooldown off. The fire methods are stubbed to record what fires.
 */
function encounterHeadAttack(specials: boolean, phase: OlmPhase, rolls: readonly number[]) {
  const engine = createOlmTestEngine(STAND, { olmSpecials: specials, olmElement: 'acid' }, 1);
  const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
  const internals = encounter as unknown as HeadAttackInternals;
  const fired: string[] = [];
  for (const method of [
    'fireAcidDrip',
    'fireAcidSpray',
    'fireLifeSiphon',
    'firePrayerSphere',
    'fireStandardAutoAttack',
  ]) {
    vi.spyOn(encounter as unknown as Record<string, () => void>, method).mockImplementation(() => {
      fired.push(method);
    });
  }
  let draws = 0;
  internals.random = () => rolls[draws++] ?? 0.99;
  internals.phase = phase;
  internals.phaseHeadAttackCount = OPENING_LOCKOUT_ATTACKS;
  const world = Reflect.get(engine, 'worldState') as WorldState;
  internals.performHeadAttack(world.getNpc(OLM_HEAD_ACTOR_ID), world.getPlayer(), {}, { olmSpecials: specials }, {});
  return { fired, draws, internals };
}
