import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SolHereditEncounter } from '../../../encounters/solHeredit/SolHereditEncounter';
import { createColosseumActor } from '../../../npcs/colosseum/actors';
import { BEAM_CRYSTAL_ACTOR_PREFIX } from '../../../npcs/colosseum/constants';
import { CollisionFlag } from '../../../rs/collision/CollisionFlag';
import type { CollisionMap } from '../../../rs/collision/WalkabilityAnalyzer';
import { lobbySnapshot } from '../../../test/helpers/encounterSnapshot';
import { createZukWaveEncounter } from '../../../test/helpers/zukWave';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { type NpcActor, submergeNpc } from '../../actors/NpcActor';
import type { ArenaConfig } from '../../arena/ArenaConfig';
import type { CombatSystem } from '../../combat/CombatSystem';
import { hasNpcAttackReach } from '../../combat/npcAttackRequest';
import { createNpcRetaliation } from '../../combat/retaliation';
import { getArenaConfig, isWalkableTile, setArenaConfig } from '../../constants';
import { type DecisionRandom, generatorDecisionRandom } from '../../decisionRandom';
import type { EncounterOutcome } from '../../encounters/outcome';
import type {
  Encounter,
  EncounterContext,
  EncounterEngineRules,
  EncounterPlayerAttackStartedInfo,
  EnvironmentalDamage,
} from '../../encounters/types';
import { isEncounterVisualEvent } from '../../events/encounterVisual';
import { type GameEvent, isCoreEvent } from '../../events/types';
import { isNpcMovementSuppressed } from '../../npcCombatMovement';
import { recordNpcLethalTransition } from '../../npcDeath';
import { canNpcTakeStep } from '../../npcMovementCollision';
import { SimulationEngine } from '../../SimulationEngine';
import type { WorldState } from '../../WorldState';
import { type ThrallSystem, thrallAttackRange } from '../ThrallSystem';
import { createThrallActor, thrallAttackSeqId, thrallDefinition } from '../thrall';
import {
  getThrallVariant,
  THRALL_KIND_VISUALS,
  THRALL_WANDER_CHANCE,
  THRALL_WANDER_RADIUS,
  type ThrallKind,
} from '../thrallData';

/**
 * The thrall's turn, driven through the engine's real NPC band with a greater thrall placed directly by `createThrallActor` on tick 0 and the player attacking a dummy.
 */

const PLAYER_POS: Coordinate = [10, 10];
const DUMMY_POS: Coordinate = [10, 11];
const OPEN_ARENA: ArenaConfig = { bounds: null, walkableTiles: null, collisionMap: null };

let previousArena = getArenaConfig();
let previousUnboundedFallback = false;
beforeEach(() => {
  previousArena = getArenaConfig();
  previousUnboundedFallback = previousArena.walkableTiles === null && isWalkableTile(0, 0);
});
afterEach(() => {
  setArenaConfig(previousArena, previousUnboundedFallback);
});

function createDummy(id: string, position: Coordinate, hp = 1_000_000): NpcActor {
  return {
    id,
    kind: 'npc',
    role: 'npc',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size: 1,
    vitals: { hp, maxHp: hp },
    npcTypeId: 1,
    archetypeId: `test-${id}`,
    history: new Map(),
    combat: {
      attackSpeed: 4,
      attackRange: 1,
      attackStyle: 'melee',
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

/**
 * Inert dummies for the player and the thrall to hit; `playerHazards` deals damage to the player on a tick.
 */
class ThrallTestEncounter implements Encounter {
  readonly kind = 'thrall-test';
  readonly started: EncounterPlayerAttackStartedInfo[] = [];

  constructor(
    private readonly dummies: readonly NpcActor[],
    private readonly playerHazards: ReadonlyMap<number, number> = new Map(),
    private readonly validateAttack?: EncounterEngineRules['validateAttack'],
  ) {}

  getEngineRules(): EncounterEngineRules {
    return this.validateAttack ? { validateAttack: this.validateAttack } : {};
  }

  getDefaultPlayerStart(): Coordinate {
    return PLAYER_POS;
  }
  getIntroConfig(): null {
    return null;
  }
  createNpcs(): NpcActor[] {
    return [...this.dummies];
  }
  reset(): void {}
  getSeeds(): Record<string, unknown> {
    return {};
  }
  resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    const damage = this.playerHazards.get(ctx.tick);
    return damage === undefined ? [] : [{ baseDamage: damage, attackType: 'typeless', source: 'ThrallTestHazard' }];
  }
  processPostTick(): EnvironmentalDamage[] {
    return [];
  }
  getOutcome(): EncounterOutcome {
    return { phase: 'active' };
  }
  getSnapshot() {
    return lobbySnapshot();
  }
  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return {};
  }
  getArenaConfig(): ArenaConfig {
    return OPEN_ARENA;
  }
  getNpcDamageSourceLabel(): string {
    return 'ThrallTest';
  }
  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo): void {
    this.started.push(info);
  }
}

function greater(kind: ThrallKind) {
  const variant = getThrallVariant(`Resurrect Greater ${kind.charAt(0).toUpperCase()}${kind.slice(1)}`);
  if (!variant) throw new TypeError(`No greater ${kind} variant`);
  return variant;
}

interface FixtureOptions {
  readonly kind?: ThrallKind;
  readonly thrallPos?: Coordinate;
  readonly durationTicks?: number;
  readonly dummies?: readonly NpcActor[];
  readonly playerHazards?: ReadonlyMap<number, number>;
  readonly combatSeed?: number;
  readonly combatDecisions?: (next: () => number) => DecisionRandom;
  /** Registers the dummies after the thrall, so their turns come after its own. */
  readonly dummiesAfterThrall?: boolean;
  readonly validateAttack?: EncounterEngineRules['validateAttack'];
  /** Installed over the encounter's open arena once the engine is built. */
  readonly arena?: { readonly config: ArenaConfig; readonly allowUnbounded: boolean };
}

function fixture(options: FixtureOptions = {}) {
  const kind = options.kind ?? 'ghost';
  const variant = greater(kind);
  const dummies = options.dummies ?? [createDummy('dummy', DUMMY_POS)];
  const encounter = new ThrallTestEncounter(
    options.dummiesAfterThrall ? [] : dummies,
    options.playerHazards,
    options.validateAttack,
  );
  const engine = new SimulationEngine({
    encounter,
    startPos: PLAYER_POS,
    ...(options.combatSeed === undefined ? {} : { combatSeed: options.combatSeed }),
    ...(options.combatDecisions === undefined ? {} : { combatDecisions: options.combatDecisions }),
  });
  if (options.arena) setArenaConfig(options.arena.config, options.arena.allowUnbounded);
  const world = Reflect.get(engine, 'worldState') as WorldState;
  const thrall = createThrallActor({
    variant,
    position: options.thrallPos ?? [10, 13],
    tick: engine.currentTick,
    durationTicks: options.durationTicks ?? 200,
    ownerId: 'player',
  });
  const spawn = Reflect.get(engine, 'spawnEncounterNpc') as (actor: NpcActor) => void;
  spawn.call(engine, thrall);
  if (options.dummiesAfterThrall) for (const dummy of dummies) spawn.call(engine, dummy);
  const thrallSystem = Reflect.get(engine, 'thrallSystem') as ThrallSystem;
  const events: GameEvent[] = [];
  const positions = new Map<number, Coordinate>();
  const step = (): void => {
    engine.advanceTick(world.getPlayer()!.position);
    events.push(...engine.getLastTickEvents());
    positions.set(engine.currentTick, [...thrall.position] as Coordinate);
  };
  const runTo = (tick: number): void => {
    while (engine.currentTick < tick) step();
  };
  /** The player's attack on `targetId` starts on `tick` (queued on the tick before). */
  const playerAttacksAt = (tick: number, targetId: string): void => {
    runTo(tick - 1);
    engine.setAttackTarget(targetId);
    step();
  };
  const thrallAttackTicks = (): number[] =>
    events
      .filter((event) => isCoreEvent(event, 'attack_started') && event.sourceId === thrall.id)
      .map((event) => event.tick);
  const thrallAttacks = () =>
    events.flatMap((event) => (isCoreEvent(event, 'attack_started') && event.sourceId === thrall.id ? [event] : []));
  const playerAttackTicks = (): number[] =>
    events
      .filter((event) => isCoreEvent(event, 'attack_started') && event.sourceId === 'player')
      .map((event) => event.tick);
  const thrallHits = () => engine.getDamageHistory().filter((entry) => entry.sourceNpcTypeId === variant.npcTypeId);
  /** Hands the thrall `targetId` as the player's latest attack on the current tick, with no attack of the player's own. */
  const ownerAttacks = (targetId: string): void => thrallSystem.onPlayerAttackStarted(targetId, engine.currentTick);
  return {
    engine,
    encounter,
    world,
    thrall,
    thrallSystem,
    ownerAttacks,
    variant,
    dummies,
    events,
    positions,
    step,
    runTo,
    playerAttacksAt,
    thrallAttackTicks,
    thrallAttacks,
    playerAttackTicks,
    thrallHits,
  };
}

describe('the thrall definition', () => {
  it('builds an untargetable, non-blocking, player-owned actor from the variant', () => {
    const variant = greater('skeleton');
    const thrall = createThrallActor({ variant, position: [3, 4], tick: 7, durationTicks: 50, ownerId: 'player' });
    expect(thrall).toMatchObject({
      id: 'thrall-7',
      kind: 'npc',
      npcTypeId: variant.npcTypeId,
      ownerId: 'player',
      untargetable: true,
      blocksNpcMovement: false,
      passThruNpcs: true,
      spawnTick: 7,
      position: [3, 4],
      combat: {
        attackSpeed: 4,
        attackStyle: 'range',
        animations: { attack: THRALL_KIND_VISUALS.skeleton.attackSeqId },
      },
    });
    expect(thrallDefinition.getState(thrall)).toEqual({
      spellName: 'Resurrect Greater Skeleton',
      expiresTick: 57,
      firstAttackTick: 11,
      lastPlayerAttackTick: null,
      playerTargetId: null,
      homeTile: [3, 4],
      wanderTo: null,
      detour: null,
    });
  });
});

describe('the thrall turn', () => {
  it('attacks on a 4-tick cadence from the tick after the player attacks, the first with no attack seq', () => {
    const f = fixture();
    f.playerAttacksAt(3, 'dummy');
    f.runTo(13);
    expect(f.playerAttackTicks()[0]).toBe(3);
    expect(f.thrallAttackTicks()).toEqual([4, 8, 12]);
    const state = thrallDefinition.getState(f.thrall)!;
    expect(f.thrallAttackTicks().map((tick) => thrallAttackSeqId(state, tick))).toEqual([null, 11101, 11101]);
  });

  it('waits for the player to attack, even after its spawn', () => {
    const f = fixture();
    f.runTo(12);
    expect(f.thrallAttackTicks()).toEqual([]);
    f.playerAttacksAt(13, 'dummy');
    f.runTo(16);
    expect(f.thrallAttackTicks()).toEqual([14]);
  });

  // THRALL_COMBAT_WINDOW_TICKS: it still attacks 16 ticks after the player's last attack, not 17.
  it.each([
    { playerAttacks: [3], thrallAttacks: [4, 8, 12, 16], note: 'the t20 slot is 17 after' },
    { playerAttacks: [3, 7], thrallAttacks: [4, 8, 12, 16, 20], note: 'the t24 slot is 17 after' },
    { playerAttacks: [3, 8], thrallAttacks: [4, 8, 12, 16, 20, 24], note: 't24 is 16 after' },
    { playerAttacks: [3, 9], thrallAttacks: [4, 8, 12, 16, 20, 24], note: 'the t28 slot is 19 after' },
  ])('keeps attacking for the combat window after player attacks at $playerAttacks ($note)', ({
    playerAttacks,
    thrallAttacks,
  }) => {
    const f = fixture({ durationTicks: 400 });
    for (const tick of playerAttacks) {
      f.playerAttacksAt(tick, 'dummy');
      f.engine.setAttackTarget(null);
    }
    f.runTo(40);
    expect(f.playerAttackTicks()).toEqual(playerAttacks);
    expect(f.thrallAttackTicks()).toEqual(thrallAttacks);
  });

  // The shape of `duke-awakened-packet-data-2.txt` t5452-5477: the player's last attack at T (then only eating), thrall launches at T+4 to T+16, none at T+20, and the thrall resumes the tick after the player's next attack at T+24.
  it('stops 16 ticks after the last player attack and resumes the tick after the next one', () => {
    const f = fixture({ thrallPos: [10, 14], durationTicks: 400 });
    for (const tick of [3, 8, 32]) {
      f.playerAttacksAt(tick, 'dummy');
      f.engine.setAttackTarget(null);
    }
    f.runTo(40);
    expect(f.playerAttackTicks()).toEqual([3, 8, 32]);
    expect(f.thrallAttackTicks()).toEqual([4, 8, 12, 16, 20, 24, 33, 37]);
  });

  it.each([
    { kind: 'ghost', thrallPos: [10, 13], delay: 1 },
    { kind: 'skeleton', thrallPos: [10, 13], delay: 2 },
    { kind: 'zombie', thrallPos: [11, 11], delay: 1 },
  ] as const)('lands a $kind hit $delay tick(s) after its attack', ({ kind, thrallPos, delay }) => {
    const f = fixture({ kind, thrallPos: [...thrallPos] });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(10);
    expect(f.thrallAttackTicks()[0]).toBe(4);
    expect(f.thrallHits()[0]).toMatchObject({ tick: 4 + delay, targetId: 'dummy', source: 'PlayerAttack' });
  });

  // Ghost end time 25 + 5·d to the target's south-west tile, landing floor(endtime / 30) ticks later (THRALL_KIND_VISUALS.ghost).
  it.each([
    { d: 1, thrallPos: [10, 12], size: 1, endtime: 30, delay: 1 },
    { d: 3, thrallPos: [10, 14], size: 1, endtime: 40, delay: 1 },
    { d: 6, thrallPos: [10, 17], size: 1, endtime: 55, delay: 1 },
    // A 3x3 target 5 tiles away whose south-west tile is 7 away.
    { d: 7, thrallPos: [10, 18], size: 3, endtime: 60, delay: 2 },
  ] as const)('times a ghost projectile at distance $d to end at $endtime and land $delay tick(s) later', ({
    thrallPos,
    size,
    endtime,
    delay,
  }) => {
    const f = fixture({ thrallPos: [...thrallPos], dummies: [{ ...createDummy('dummy', DUMMY_POS), size }] });
    f.runTo(3);
    f.ownerAttacks('dummy');
    f.runTo(8);
    expect(f.thrallAttackTicks()[0]).toBe(4);
    const [launch] = f.events.flatMap((event) => (isCoreEvent(event, 'thrall_attack') ? [event] : []));
    expect(launch).toMatchObject({ tick: 4, projectileArrivalCycles: endtime });
    const [visual] = f.events.filter(isEncounterVisualEvent);
    expect(visual?.projectiles).toEqual([expect.objectContaining({ startDelayCycles: 15, endDelayCycles: endtime })]);
    expect(f.thrallHits()[0]).toMatchObject({ tick: 4 + delay, targetId: 'dummy' });
  });

  it('rolls 0 to its max hit on every attack, always accurate, credited to the player', () => {
    const f = fixture({ combatSeed: 12345, durationTicks: 5000 });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(3 + 4 * 1000);
    const credited = f.encounter.started.filter((info) => info.via === 'thrall');
    expect(credited).toHaveLength(1000);
    expect(credited.every((info) => info.accurate && info.sourceId === f.thrall.id)).toBe(true);
    expect(new Set(credited.map((info) => info.rolledDamage))).toEqual(new Set([0, 1, 2, 3]));
    expect(new Set(f.thrallHits().map((entry) => entry.baseDamage))).toEqual(new Set([0, 1, 2, 3]));
  });

  // /w/Thrall: a uniform, always-accurate 0..max roll, so its expected hit is maxHit / 2 and the HUD's expected rate rises with its actual damage.
  it('logs each hit as a credited thrall hit expecting half its max, so actual and expected rise together', () => {
    const f = fixture({ combatSeed: 12345, durationTicks: 5000 });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(3 + 4 * 1000);
    const hits = f.thrallHits();
    expect(hits).toHaveLength(1000);
    expect(
      hits.every(
        (entry) =>
          entry.source === 'PlayerAttack' &&
          entry.creditedToId === 'player' &&
          entry.via === 'thrall' &&
          entry.expectedHit === f.variant.maxHit / 2,
      ),
    ).toBe(true);
    // The sums the HUD's actual-vs-expected readout takes over the player's credited hits on its target (`hudModel.ts`).
    const credited = f.engine.getDamageHistory().filter((entry) => entry.source === 'PlayerAttack');
    const own = credited.filter((entry) => entry.via === undefined);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((entry) => entry.expectedHit !== undefined && entry.creditedToId === undefined)).toBe(true);
    const actual = hits.reduce((sum, entry) => sum + entry.effectiveDamage, 0);
    const expected = hits.reduce((sum, entry) => sum + (entry.expectedHit ?? 0), 0);
    expect(expected).toBe(1000 * (f.variant.maxHit / 2));
    expect(Math.abs(actual - expected) / expected).toBeLessThan(0.05);
  });

  it('tells the encounter of a credited attack only when the engine commits it', () => {
    const f = fixture();
    const combat = Reflect.get(f.engine, 'combatSystem') as CombatSystem;
    const commit = combat.processAttackRequest.bind(combat);
    const spy = vi
      .spyOn(combat, 'processAttackRequest')
      .mockImplementation((world, request, bridge) =>
        request.attacker.id === f.thrall.id ? false : commit(world, request, bridge),
      );
    try {
      f.playerAttacksAt(3, 'dummy');
      f.runTo(10);
      expect(spy.mock.calls.some(([, request]) => request.attacker.id === f.thrall.id)).toBe(true);
      expect(f.encounter.started.filter((info) => info.via === 'thrall')).toEqual([]);
      expect(f.thrallAttackTicks()).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it('steps a zombie into melee range before it attacks', () => {
    const f = fixture({ kind: 'zombie', thrallPos: [12, 11] });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(5);
    expect(f.thrallAttackTicks()).toEqual([4]);
    expect(f.positions.get(4)).toEqual([11, 11]);
  });

  // /w/Thrall: attack range 6, or 5 from the target's south or west side.
  it.each([
    { side: 'east', from: [18, 11], attackTick: 5, at: [16, 11] },
    { side: 'north', from: [10, 19], attackTick: 5, at: [10, 17] },
    { side: 'west', from: [2, 11], attackTick: 6, at: [5, 11] },
    { side: 'south', from: [10, 3], attackTick: 6, at: [10, 6] },
  ] as const)('walks a skeleton from the $side until it is in range', ({ from, attackTick, at }) => {
    const f = fixture({ kind: 'skeleton', thrallPos: [...from] });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(attackTick + 1);
    expect(f.thrallAttackTicks()[0]).toBe(attackTick);
    expect(f.positions.get(attackTick)).toEqual(at);
  });

  // The player's own gate (`canInitiateAttackOnNpc`): a submerged target (a burrowed Jal-ImKot, Zulrah below the water) and an attack-locked one (Zulrah's dive) take no new thrall attack; the thrall resumes inside its combat window.
  it.each([
    { gate: 'submerged', close: (npc: NpcActor) => submergeNpc(npc, 10) },
    {
      gate: 'attack-locked',
      close: (npc: NpcActor) => {
        npc.attackBlockedUntilTick = 10;
      },
    },
  ])('holds its attack on a $gate target and resumes when the gate opens', ({ close }) => {
    const f = fixture();
    f.playerAttacksAt(3, 'dummy');
    f.engine.setAttackTarget(null);
    f.runTo(5);
    close(f.dummies[0]);
    f.runTo(20);
    expect(f.thrallAttackTicks()).toEqual([4, 10, 14, 18]);
    expect(f.thrallHits().map((entry) => entry.tick)).toEqual([5, 11, 15, 19]);
  });

  it('follows the player onto a new target', () => {
    const second = createDummy('second', [11, 10]);
    const f = fixture({ dummies: [createDummy('dummy', DUMMY_POS), second] });
    f.playerAttacksAt(3, 'dummy');
    f.engine.setAttackTarget('second');
    f.runTo(9);
    expect(f.playerAttackTicks()).toEqual([3, 7]);
    expect(f.thrallAttacks().map((event) => [event.tick, event.targetId])).toEqual([
      [4, 'dummy'],
      [8, 'second'],
    ]);
  });

  // docs/encounters/bandos-policy.md §2: the red-X hold an object click puts on an NPC counts only
  // an attack the player launched.
  it("provokes its target but does not extend the object-click hold past the player's own shot", () => {
    const dummy = createDummy('dummy', DUMMY_POS);
    dummy.combat.retaliation = createNpcRetaliation();
    const f = fixture({ dummies: [dummy] });
    f.playerAttacksAt(3, 'dummy');
    f.engine.setAttackTarget(null);
    const player = f.world.getPlayer()!;
    // Asked with the player standing under the dummy and walking to use an object, as at Graardor.
    const holds = (): boolean => {
      const at = player.position;
      player.position = [...dummy.position] as Coordinate;
      player.pendingLocInteraction = 'altar';
      try {
        return isNpcMovementSuppressed(dummy, player, f.engine.currentTick);
      } finally {
        player.position = at;
        player.pendingLocInteraction = undefined;
      }
    };

    f.runTo(11);
    expect(f.playerAttackTicks()).toEqual([3]);
    expect(dummy.combat.targetId).toBe('player');
    expect(holds()).toBe(true);
    f.runTo(12);
    // The thrall swung this tick; the player's only shot is now nine ticks old.
    expect(f.thrallAttackTicks()).toEqual([4, 8, 12]);
    expect(dummy.combat.retaliation?.lastIncomingLaunchTick).toBe(3);
    expect(holds()).toBe(false);
  });
});

// Real geometry, distance 1 and 2: end time 30 or 35, a tick of flight whichever of the two takes its turn first.
describe('a ghost hit next to its target', () => {
  it.each([
    { d: 1, thrallPos: [10, 12], order: 'before', dummiesAfterThrall: false },
    { d: 1, thrallPos: [10, 12], order: 'after', dummiesAfterThrall: true },
    { d: 2, thrallPos: [10, 13], order: 'before', dummiesAfterThrall: false },
    { d: 2, thrallPos: [10, 13], order: 'after', dummiesAfterThrall: true },
  ] as const)('lands on t5 from distance $d when the target is registered $order the thrall', ({
    dummiesAfterThrall,
    thrallPos,
  }) => {
    const f = fixture({ thrallPos: [...thrallPos], dummiesAfterThrall });
    f.runTo(3);
    f.ownerAttacks('dummy');
    f.runTo(7);
    expect(f.thrallAttackTicks()[0]).toBe(4);
    expect(f.thrallHits()[0]).toMatchObject({ tick: 5, targetId: 'dummy', via: 'thrall' });
  });
});

describe("the encounter's attack veto", () => {
  const vetoKinds =
    (vetoed: (kind: string) => boolean): EncounterEngineRules['validateAttack'] =>
    (kind, targetId) =>
      targetId === 'dummy' && vetoed(kind) ? false : null;
  const melee = (kind: string) => kind.startsWith('melee');
  const magic = (kind: string) => kind.startsWith('magic');

  it("keeps a thrall off Sol Heredit's beam crystal that the player's attack named", () => {
    const crystalId = `${BEAM_CRYSTAL_ACTOR_PREFIX}_0`;
    const crystal = createColosseumActor('beam_crystal', crystalId, DUMMY_POS);
    const f = fixture({
      dummies: [crystal],
      validateAttack: new SolHereditEncounter(1).getEngineRules().validateAttack,
    });
    f.playerAttacksAt(3, crystalId);
    f.runTo(20);
    expect(f.playerAttackTicks().length).toBeGreaterThan(0);
    expect(f.thrallAttackTicks()).toEqual([]);
    expect(f.encounter.started.filter((info) => info.via === 'thrall')).toEqual([]);
    expect(crystal).toMatchObject({ alive: true, vitals: { hp: 1 } });
  });

  // The player punches (melee) in both cases, so the thrall's own kind, not the player's, decides.
  it.each([
    { rule: 'melee', vetoed: melee, kind: 'ghost', attacks: true },
    { rule: 'melee', vetoed: melee, kind: 'zombie', attacks: false },
    { rule: 'magic', vetoed: magic, kind: 'ghost', attacks: false },
    { rule: 'magic', vetoed: magic, kind: 'zombie', attacks: true },
  ] as const)('with $rule refused, a $kind thrall attacks: $attacks', ({ vetoed, kind, attacks }) => {
    const thrallPos: Coordinate = kind === 'zombie' ? [11, 11] : [10, 13];
    const f = fixture({ kind, thrallPos, validateAttack: vetoKinds(vetoed) });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(10);
    expect(f.playerAttackTicks()[0]).toBe(3);
    expect(f.thrallAttackTicks()).toEqual(attacks ? [4, 8] : []);
    if (!attacks) expect(f.positions.get(10)).toEqual(thrallPos);
  });

  it("still follows the player's ordinary accuracy miss", () => {
    const dummy = createDummy('dummy', DUMMY_POS);
    dummy.formulaStats = {
      levels: { attack: 1, strength: 1, defence: 5000, ranged: 1, magic: 1 },
      offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
      defensive: {
        stab: 5000,
        slash: 5000,
        crush: 5000,
        rangedLight: 5000,
        rangedStandard: 5000,
        rangedHeavy: 5000,
        magic: 5000,
      },
      attributes: [],
    };
    const f = fixture({ dummies: [dummy] });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(5);
    const own = f.encounter.started.filter((info) => info.via === undefined);
    expect(own).toEqual([expect.objectContaining({ tick: 3, accurate: false })]);
    expect(f.thrallAttackTicks()).toEqual([4]);
  });
});

/** A collision map whose `blocked` tiles stop both walking and line of sight. */
function blockedArena(blocked: readonly Coordinate[]) {
  const keys = new Set(blocked.map(([x, y]) => `${x},${y}`));
  const flag = CollisionFlag.OBJECT | CollisionFlag.OBJECT_PROJECTILE_BLOCKER;
  const collisionMap: CollisionMap = {
    sizeX: 64,
    sizeY: 64,
    flags: new Int32Array(64 * 64),
    getFlag: (x, y) => (keys.has(`${x},${y}`) ? flag : 0),
    hasFlag: (x, y, mask) => keys.has(`${x},${y}`) && (flag & mask) !== 0,
    flag: () => undefined,
    unflag: () => undefined,
  };
  return { config: { bounds: null, walkableTiles: null, collisionMap }, allowUnbounded: true };
}

describe('the thrall routing to its target', () => {
  /** Runs the fight, keeping the player's attack on `targetId` fresh every tick, and returns each tick's thrall tile. */
  function pursue(f: ReturnType<typeof fixture>, targetId: string, until: number): void {
    f.runTo(3);
    while (f.engine.currentTick < until) {
      f.ownerAttacks(targetId);
      f.step();
    }
  }
  function expectLegalWalk(f: ReturnType<typeof fixture>, from: Coordinate, blocked: readonly Coordinate[]): void {
    let previous = from;
    for (const tick of [...f.positions.keys()].sort((a, b) => a - b)) {
      const position = f.positions.get(tick)!;
      expect(blocked).not.toContainEqual(position);
      if (position[0] !== previous[0] || position[1] !== previous[1]) {
        expect(canNpcTakeStep(previous, position, { width: 1, height: 1 }), `t${tick} ${previous} -> ${position}`).toBe(
          true,
        );
      }
      previous = position;
    }
  }

  it('walks a zombie around a blocked tile straight between it and a stationary target', () => {
    const blocked: Coordinate[] = [[11, 20]];
    const f = fixture({
      kind: 'zombie',
      thrallPos: [10, 20],
      dummies: [createDummy('dummy', [13, 20])],
      arena: blockedArena(blocked),
    });
    pursue(f, 'dummy', 14);
    expect(f.thrallAttackTicks().length).toBeGreaterThan(0);
    expectLegalWalk(f, [10, 20], blocked);
  });

  // Off the wall the direct step heads back toward the target's row, into the wall: the detour has to be kept.
  it('follows its detour around a long wall instead of stepping back into it', () => {
    const wall: Coordinate[] = [];
    for (let y = 16; y <= 24; y++) wall.push([12, y]);
    const f = fixture({
      kind: 'zombie',
      thrallPos: [10, 20],
      dummies: [createDummy('dummy', [16, 20])],
      arena: blockedArena(wall),
    });
    pursue(f, 'dummy', 25);
    expect(f.thrallAttackTicks().length).toBeGreaterThan(0);
    expectLegalWalk(f, [10, 20], wall);
  });

  it('moves a ghost off a tile in range but out of sight to one it can see the target from', () => {
    const blocked: Coordinate[] = [[13, 23]];
    const target = createDummy('dummy', [13, 20]);
    const f = fixture({ thrallPos: [13, 26], dummies: [target], arena: blockedArena(blocked) });
    pursue(f, 'dummy', 14);
    const [first] = f.thrallAttackTicks();
    expect(first).toBeDefined();
    const at = f.positions.get(first!)!;
    expect(
      hasNpcAttackReach(
        { position: at, size: 1, combat: f.thrall.combat },
        target,
        thrallAttackRange('ghost', at, target),
      ),
    ).toBe(true);
    expectLegalWalk(f, [13, 26], blocked);
  });

  it('never walks through a wall to a target it cannot reach', () => {
    const ring: Coordinate[] = [];
    for (let x = 12; x <= 14; x++) for (let y = 19; y <= 21; y++) if (x !== 13 || y !== 20) ring.push([x, y]);
    const f = fixture({
      kind: 'zombie',
      thrallPos: [10, 20],
      dummies: [createDummy('dummy', [13, 20])],
      arena: blockedArena(ring),
    });
    pursue(f, 'dummy', 20);
    expect(f.thrallAttackTicks()).toEqual([]);
    expectLegalWalk(f, [10, 20], ring);
  });
});

/** Answers each wander-start draw with `start(tick)` and records it; every other draw comes from the seeded stream. */
function wanderDecisions(start: (tick: number) => boolean) {
  const draws: { tick: number; probability: number }[] = [];
  const combatDecisions = (next: () => number): DecisionRandom => {
    const decisions = generatorDecisionRandom(next);
    return {
      ...decisions,
      chance: (key, probability) => {
        if (key.site !== 'thrall.wander.start') return decisions.chance(key, probability);
        draws.push({ tick: key.tick, probability });
        return start(key.tick);
      },
    };
  };
  return { draws, combatDecisions };
}

describe('idle wandering', () => {
  it('refuses a diagonal step past an unwalkable tile on a walkable-only map', () => {
    const walkable = new Set<string>();
    for (let x = 0; x <= 30; x++) for (let y = 0; y <= 30; y++) if (x !== 11 || y !== 13) walkable.add(`${x},${y}`);
    const f = fixture({
      thrallPos: [10, 13],
      arena: { config: { bounds: null, walkableTiles: walkable, collisionMap: null }, allowUnbounded: false },
    });
    f.runTo(3);
    thrallDefinition.getState(f.thrall)!.wanderTo = [11, 14];
    f.step();
    expect(f.positions.get(4)).toEqual([10, 14]);
  });

  it('draws to set off with THRALL_WANDER_CHANCE on each standing idle tick near where it rose', () => {
    const wander = wanderDecisions(() => false);
    const f = fixture({ thrallPos: [10, 13], combatDecisions: wander.combatDecisions });
    f.runTo(20);
    expect(wander.draws).toEqual(
      Array.from({ length: 17 }, (_, index) => ({ tick: 4 + index, probability: THRALL_WANDER_CHANCE })),
    );
    expect(f.thrall.position).toEqual([10, 13]);
  });

  it('walks each wander a tile a tick, staying within 2 tiles of where it rose', () => {
    const wander = wanderDecisions(() => true);
    const f = fixture({ thrallPos: [10, 13], combatDecisions: wander.combatDecisions });
    f.runTo(100);
    let previous: Coordinate = [10, 13];
    for (const tick of [...f.positions.keys()].sort((a, b) => a - b)) {
      const position = f.positions.get(tick)!;
      expect(Math.max(Math.abs(position[0] - previous[0]), Math.abs(position[1] - previous[1]))).toBeLessThanOrEqual(1);
      expect(Math.max(Math.abs(position[0] - 10), Math.abs(position[1] - 13))).toBeLessThanOrEqual(
        THRALL_WANDER_RADIUS,
      );
      previous = position;
    }
    expect(new Set([...f.positions.values()].map(String)).size, 'it walked').toBeGreaterThan(3);
  });

  // Left 3 or more tiles from where it rose (after a chase), it neither wanders nor walks back.
  it('stands 3 tiles or more from where it rose without drawing to set off', () => {
    const wander = wanderDecisions(() => true);
    const f = fixture({ thrallPos: [10, 13], combatDecisions: wander.combatDecisions });
    f.runTo(3);
    f.thrall.position = [13, 13];
    f.thrall.previousPosition = [13, 13];
    f.runTo(100);
    expect(wander.draws).toEqual([]);
    expect(f.thrall.position).toEqual([13, 13]);
  });

  it('walks the same path for the same seed', () => {
    const path = (): Coordinate[] => {
      const f = fixture({ durationTicks: 200, combatSeed: 7 });
      f.runTo(120);
      return [...f.positions.values()];
    };
    expect(path()).toEqual(path());
  });

  it('stops wandering while the player fights and stands its ground on a target it cannot reach yet', () => {
    const f = fixture({ durationTicks: 400, combatSeed: 1 });
    f.playerAttacksAt(3, 'dummy');
    const dummy = f.dummies[0]!;
    submergeNpc(dummy, 40);
    const before = [...f.thrall.position];
    f.runTo(12);
    expect(f.thrall.position).toEqual(before);
  });
});

// `duke-awakened-packet-data-2.txt` t5469-5476: once it stops attacking, nothing is sent for it; it stays facing its last target until its first wander step turns it.
describe('facing after the fight', () => {
  it('keeps facing its last target, in the engine and the snapshot, until its first wander step', () => {
    const wander = wanderDecisions((tick) => tick >= 30);
    const f = fixture({ thrallPos: [12, 13], combatDecisions: wander.combatDecisions });
    f.runTo(3);
    f.ownerAttacks('dummy');
    const southWest = 256;
    const seen: { tick: number; facing: number; snapshotFacing: number | undefined; target: unknown }[] = [];
    let moved = false;
    while (!moved && f.engine.currentTick < 40) {
      const before = [...f.thrall.position];
      f.step();
      moved = f.thrall.position[0] !== before[0] || f.thrall.position[1] !== before[1];
      if (moved) break;
      const snapshot = f.engine.getState().npcs.find((npc) => npc.id === f.thrall.id);
      seen.push({
        tick: f.engine.currentTick,
        facing: f.thrall.facing,
        snapshotFacing: snapshot?.facingAngle,
        target: snapshot?.combatTargetId ?? null,
      });
    }
    expect(f.thrallAttackTicks()).toEqual([4, 8, 12, 16]);
    expect(moved, 'it set off on a wander').toBe(true);
    expect(f.engine.currentTick).toBe(30);
    const idle = seen.filter((entry) => entry.tick > 19);
    expect(idle).toHaveLength(10);
    expect(seen.filter((entry) => entry.tick >= 4).every((entry) => entry.facing === southWest)).toBe(true);
    expect(idle.every((entry) => entry.snapshotFacing === southWest && entry.target === null)).toBe(true);
  });
});

describe('the thrall attack cues', () => {
  const visualsOf = (events: readonly GameEvent[]) => events.filter(isEncounterVisualEvent);
  const soundsOf = (events: readonly GameEvent[]) =>
    events.flatMap((event) => (isCoreEvent(event, 'thrall_attack') ? [event] : []));

  it('plays the ghost attack clip after the first attack, with its projectile and impact graphic', () => {
    const f = fixture();
    f.playerAttacksAt(3, 'dummy');
    f.runTo(13);
    const target = { kind: 'actor', actorId: 'dummy', size: 1, position: DUMMY_POS };
    const batch = (animations: unknown[]) => ({
      tick: expect.any(Number),
      animations,
      projectiles: [
        {
          spotAnimId: 1907,
          sourcePosition: [10.5, 13.5],
          target,
          startDelayCycles: 15,
          endDelayCycles: 35,
          slope: 15,
          startOffset: 32,
          startHeight: 110,
          endHeight: 124,
        },
      ],
      graphics: [{ spotAnimId: 1908, target, delayCycles: 35, height: 96 }],
    });
    const clip = { actorId: f.thrall.id, clipId: 'attack', delayCycles: 0 };
    expect(visualsOf(f.events)).toEqual([
      expect.objectContaining({ ...batch([]), tick: 4 }),
      expect.objectContaining({ ...batch([clip]), tick: 8 }),
      expect.objectContaining({ ...batch([clip]), tick: 12 }),
    ]);
    expect(soundsOf(f.events)).toEqual(
      [4, 8, 12].map((tick) =>
        expect.objectContaining({
          tick,
          sourceId: f.thrall.id,
          targetId: 'dummy',
          kind: 'ghost',
          sourcePosition: [10, 13],
          targetPosition: DUMMY_POS,
          projectileArrivalCycles: 35,
        }),
      ),
    );
  });

  it('launches the skeleton projectile with no impact graphic', () => {
    const f = fixture({ kind: 'skeleton' });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(9);
    const [, second] = visualsOf(f.events);
    expect(second).toMatchObject({
      animations: [{ actorId: f.thrall.id, clipId: 'attack', delayCycles: 0 }],
      projectiles: [
        { spotAnimId: 1906, startDelayCycles: 57, endDelayCycles: 77, slope: 15, startHeight: 100, endHeight: 124 },
      ],
      graphics: [],
    });
    expect(soundsOf(f.events)[1]).toMatchObject({ kind: 'skeleton', projectileArrivalCycles: 77 });
  });

  // A first attack straight after the spawn seq plays no seq, so it has no batch at all.
  it('swings the zombie from the tile it stepped to, with no projectile', () => {
    const f = fixture({ kind: 'zombie', thrallPos: [12, 11] });
    f.playerAttacksAt(3, 'dummy');
    f.runTo(9);
    expect(f.thrallAttackTicks()).toEqual([4, 8]);
    expect(
      visualsOf(f.events).map(({ tick, animations, projectiles, graphics }) => ({
        tick,
        animations,
        projectiles,
        graphics,
      })),
    ).toEqual([
      {
        tick: 8,
        animations: [{ actorId: f.thrall.id, clipId: 'attack', delayCycles: 0 }],
        projectiles: [],
        graphics: [],
      },
    ]);
    const [first] = soundsOf(f.events);
    expect(first).toMatchObject({ kind: 'zombie', sourcePosition: [11, 11] });
    expect(first).not.toHaveProperty('projectileArrivalCycles');
  });
});

describe('thrall removal', () => {
  it('lands a hit launched the tick before the thrall times out', () => {
    const f = fixture({ kind: 'skeleton', durationTicks: 5 });
    f.playerAttacksAt(3, 'dummy');
    f.engine.setAttackTarget(null);
    f.runTo(8);
    expect(f.thrallAttackTicks()).toEqual([4]);
    expect(f.world.getNpc(f.thrall.id)).toBeNull();
    expect(f.thrallHits()).toEqual([expect.objectContaining({ tick: 6, targetId: 'dummy' })]);
  });

  it('lands a late hit on a target that died first as a 0-HP impact with no reward', () => {
    const f = fixture({ kind: 'skeleton', durationTicks: 5 });
    const dummy = f.dummies[0];
    const player = f.world.getPlayer()!;
    f.playerAttacksAt(3, 'dummy');
    f.engine.setAttackTarget(null);
    f.runTo(4);
    expect(f.thrallAttackTicks()).toEqual([4]);
    player.combatTimers = { ...player.combatTimers, deathChargeActiveTicks: 50, deathChargeProcsRemaining: 1 };
    dummy.vitals.hp = 0;
    recordNpcLethalTransition(dummy, 4, 'hit-queue');
    f.runTo(8);
    expect(f.thrallHits()).toEqual([expect.objectContaining({ tick: 6, hpBefore: 0, hpAfter: 0, effectiveDamage: 0 })]);
    expect(player.combatTimers.deathChargeProcsRemaining).toBe(1);
    expect(f.events.filter((event) => isCoreEvent(event, 'death_charge_proc'))).toEqual([]);
    expect(f.events.filter((event) => isCoreEvent(event, 'actor_died'))).toEqual([]);
  });

  it('times out at its expiry tick without dying, then returns to the grave a tick later', () => {
    const f = fixture({ kind: 'skeleton', durationTicks: 20 });
    f.runTo(19);
    expect(f.world.getNpc(f.thrall.id)).toBe(f.thrall);
    f.runTo(21);
    expect(f.world.getNpc(f.thrall.id)).toBeNull();
    expect(f.thrall.alive).toBe(true);
    expect(f.thrall.death).toBeUndefined();
    const about = f.events.filter(
      (event) =>
        (isCoreEvent(event, 'actor_died') || isCoreEvent(event, 'actor_despawned')) && event.actorId === f.thrall.id,
    );
    expect(about).toEqual([expect.objectContaining({ type: 'actor_despawned', tick: 20 })]);
    const messages = f.events.filter((event) => isCoreEvent(event, 'game_message'));
    expect(messages).toEqual([
      expect.objectContaining({
        tick: 21,
        kind: 'game',
        segments: [{ text: 'Your greater skeletal thrall returns to the grave.' }],
      }),
    ]);
    // Sound 5054 is to play from this event; its audio rule is not wired yet (it needs the id in the trimmed cache).
    const expired = f.events.filter((event) => isCoreEvent(event, 'status_effect_expired'));
    expect(expired).toEqual([expect.objectContaining({ tick: 21, effect: 'thrall' })]);
  });

  it('is removed when the player dies', () => {
    const f = fixture({ playerHazards: new Map([[6, 500]]) });
    f.runTo(6);
    expect(f.world.getPlayer()!.alive).toBe(false);
    expect(f.world.getNpc(f.thrall.id)).toBeNull();
    expect(f.events.filter((event) => isCoreEvent(event, 'actor_died') && event.actorId === f.thrall.id)).toEqual([]);
  });

  it.each([
    // A live thrall goes with the old run.
    { label: 'while the thrall is out', resetAfter: 3, durationTicks: 200 },
    // Reset on the expiry tick: the thrall is gone and its grave notice is due next tick.
    { label: 'on the tick the thrall times out', resetAfter: 20, durationTicks: 20 },
  ])('leaves nothing of the thrall in the new run when the encounter resets $label', ({
    resetAfter,
    durationTicks,
  }) => {
    const f = fixture({ durationTicks });
    f.runTo(resetAfter);
    if (durationTicks === resetAfter) {
      expect(f.world.getNpc(f.thrall.id)).toBeNull();
      expect(
        f.events.filter((event) => isCoreEvent(event, 'actor_despawned') && event.actorId === f.thrall.id),
      ).toEqual([expect.objectContaining({ tick: resetAfter })]);
    }
    f.engine.reset();
    // The new run's opening events, flushed by the reset itself.
    const before = f.events.length;
    f.events.push(...f.engine.getLastTickEvents());
    expect(f.world.getOwnedNpcs()).toEqual([]);
    f.runTo(40);
    const newRun = f.events.slice(before);
    expect(newRun.filter((event) => isCoreEvent(event, 'actor_despawned'))).toEqual([]);
    expect(newRun.filter((event) => isCoreEvent(event, 'game_message'))).toEqual([]);
    expect(newRun.filter((event) => isCoreEvent(event, 'status_effect_expired'))).toEqual([]);
  });
});

describe('a thrall in the Zuk wave', () => {
  afterEach(() => {
    setArenaConfig(OPEN_ARENA, true);
  });

  it("does not hold up the wave's defeat", () => {
    const encounter = createZukWaveEncounter(7);
    const engine = new SimulationEngine({ encounter, combatRandom: () => 0.5 });
    engine.setMechanicsConfig({ infiniteHealth: true, zukAttacks: false });
    const world = Reflect.get(engine, 'worldState') as WorldState;
    const player = world.getPlayer()!;
    const thrall = createThrallActor({
      variant: greater('ghost'),
      position: [player.position[0], player.position[1] - 1],
      tick: engine.currentTick,
      durationTicks: 200,
      ownerId: 'player',
    });
    (Reflect.get(engine, 'spawnEncounterNpc') as (actor: NpcActor) => void).call(engine, thrall);
    const events: GameEvent[] = [];
    const advance = (until: number): void => {
      while (engine.currentTick < until) {
        engine.advanceTick(engine.getState().playerPosition);
        events.push(...engine.getLastTickEvents());
      }
    };
    advance(2);
    engine.setBossHp(1);
    const zuk = world.getNpc('zuk')!;
    engine['combatSystem'].processAttackRequest(
      world,
      {
        attacker: player,
        target: zuk,
        attack: {
          style: 'range',
          attackKind: 'range_arrow',
          rolledDamage: 1,
          accuracySucceeded: true,
          impactDelayTicks: 1,
        },
      },
      engine['buildCombatBridge']({ enablePendingHits: true }),
    );
    advance(9);
    expect(engine.getEncounterOutcome()).toMatchObject({ phase: 'victory', completionActorIds: ['zuk'] });
    expect(world.getNpc(thrall.id)).toBe(thrall);
    expect(events.filter((event) => isCoreEvent(event, 'actor_died') && event.actorId === thrall.id)).toEqual([]);
  });
});
