import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lobbySnapshot } from '../../../test/helpers/encounterSnapshot';
import { DEATH_CHARGE_SPEC_RESTORE } from '../../../types/playerState';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import type { NpcActor } from '../../actors/NpcActor';
import type { ArenaConfig } from '../../arena/ArenaConfig';
import { getArenaConfig, isWalkableTile, setArenaConfig } from '../../constants';
import type { EncounterOutcome } from '../../encounters/outcome';
import type {
  Encounter,
  EncounterContext,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackInfo,
  EncounterPlayerAttackStartedInfo,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcAttackRequest,
} from '../../encounters/types';
import { recordNpcLethalTransition } from '../../npcDeath';
import { SimulationEngine } from '../../SimulationEngine';
import type { WorldState } from '../../WorldState';
import { type DamageAppliedInfo, isPlayerCredited } from '../CombatSystem';
import { createNpcRetaliation } from '../retaliation';

/**
 * A thrall's hits count as the player's (/w/Thrall: "Damage dealt by the thrall counts as damage dealt by the player that summoned it"). Driven through the engine's real NPC turn: the owned NPC's action returns the request, the engine commits it, and the hit lands through the victim's hit queue.
 */

const PLAYER_POS: Coordinate = [10, 13];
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

function createNpc(id: string, position: Coordinate, hp: number): NpcActor {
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

/** A hostile victim that never acts, and a player-owned NPC shooting it on `attackTicks`. */
class CreditedHitEncounter implements Encounter {
  readonly kind = 'credited-hit-test';
  readonly resolved: EncounterPlayerAttackInfo[] = [];
  readonly started: { info: EncounterPlayerAttackStartedInfo; contextKeys: string[] }[] = [];

  constructor(
    readonly victim: NpcActor,
    readonly thrall: NpcActor,
    private readonly attack: { readonly ticks: readonly number[]; readonly damage: number; readonly credited: boolean },
  ) {}

  getDefaultPlayerStart(): Coordinate {
    return PLAYER_POS;
  }
  getIntroConfig(): null {
    return null;
  }
  createNpcs(): NpcActor[] {
    return [this.victim, this.thrall];
  }
  reset(): void {}
  getSeeds(): Record<string, unknown> {
    return {};
  }
  resolveHazards(): EnvironmentalDamage[] {
    return [];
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
    return 'CreditedHitTest';
  }

  processNpcTick(actor: NpcActor, ctx: EncounterContext): EncounterTickResult {
    if (actor !== this.thrall || !this.attack.ticks.includes(ctx.tick)) return { environmentalDamages: [] };
    const request: NpcAttackRequest = {
      attackerId: this.thrall.id,
      targetId: this.victim.id,
      style: 'magic',
      attackKind: 'magic_fire',
      rolledDamage: this.attack.damage,
      accuracySucceeded: true,
      impactDelayTicks: 1,
      sourceDeathPolicy: 'persist',
      ...(this.attack.credited ? { creditedToId: 'player' } : {}),
    };
    return { environmentalDamages: [], npcAttacks: [request] };
  }

  onPlayerAttackResolved(info: EncounterPlayerAttackInfo): void {
    this.resolved.push(info);
  }

  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo, ctx: EncounterPlayerAttackContext): void {
    this.started.push({ info, contextKeys: Object.keys(ctx).sort() });
  }
}

function fixture(options: { victimHp?: number; damage?: number; credited?: boolean; attackTicks?: number[] } = {}) {
  const victim = createNpc('victim', [10, 10], options.victimHp ?? 100);
  const thrall = { ...createNpc('thrall', [14, 10], 10), ownerId: 'player' };
  const encounter = new CreditedHitEncounter(victim, thrall, {
    ticks: options.attackTicks ?? [2],
    damage: options.damage ?? 7,
    credited: options.credited ?? true,
  });
  const engine = new SimulationEngine({ encounter, startPos: PLAYER_POS });
  const world = Reflect.get(engine, 'worldState') as WorldState;
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) engine.advanceTick(PLAYER_POS);
  };
  return { victim, thrall, encounter, engine, world, player: world.getPlayer()!, run };
}

describe('isPlayerCredited', () => {
  it("counts the player's own hits and hits credited to the player", () => {
    expect(isPlayerCredited({ sourceId: 'player' })).toBe(true);
    expect(isPlayerCredited({ sourceId: 'thrall', creditedToId: 'player' })).toBe(true);
    expect(isPlayerCredited({ sourceId: 'thrall' })).toBe(false);
  });
});

describe('player-credited NPC hits', () => {
  it("report the landing hit to the encounter as the player's, via the thrall", () => {
    const { encounter, victim, run } = fixture();
    run(4);
    expect(encounter.resolved).toEqual([
      expect.objectContaining({ sourceId: 'thrall', targetId: victim.id, via: 'thrall', effectiveDamage: 7 }),
    ]);
  });

  it('leave an uncredited NPC hit out of the player-attack hook', () => {
    const { encounter, victim, run } = fixture({ credited: false });
    run(4);
    expect(victim.vitals.hp).toBe(93);
    expect(encounter.resolved).toEqual([]);
  });

  it('record the player as the damage source and last attacker', () => {
    const { engine, victim, run } = fixture();
    run(4);
    expect(victim.lastDamagedBy).toBe('player');
    expect(engine.getDamageHistory().filter((entry) => entry.targetId === victim.id)).toEqual([
      expect.objectContaining({ source: 'PlayerAttack', effectiveDamage: 7 }),
    ]);
  });

  it('spend an active Death Charge on a credited killing blow', () => {
    const { player, victim, run } = fixture({ victimHp: 5 });
    player.specialAttack = { ...player.specialAttack, energy: 40 };
    player.combatTimers = { ...player.combatTimers, deathChargeActiveTicks: 50, deathChargeProcsRemaining: 1 };
    run(4);
    expect(victim.vitals.hp).toBe(0);
    expect(player.combatTimers.deathChargeProcsRemaining).toBe(0);
    expect(player.specialAttack.energy).toBe(40 + DEATH_CHARGE_SPEC_RESTORE);
  });

  it("do not apply the player's weapon on-kill effect", () => {
    const { engine, world, player, victim } = fixture({ victimHp: 5 });
    player.specialAttack = { ...player.specialAttack, energy: 40 };
    const info: DamageAppliedInfo = {
      tick: world.tick,
      sourceId: 'thrall',
      creditedToId: 'player',
      targetId: victim.id,
      attackType: 'magic',
      baseDamage: 5,
      effectiveDamage: 5,
      activePrayer: null,
      prayedCorrectly: null,
      hpBefore: 5,
      hpAfter: 0,
      onKillEffect: { refundSpecEnergy: 10 },
    };
    victim.vitals.hp = 0;
    recordNpcLethalTransition(victim, info.tick, 'hit-queue');
    (Reflect.get(engine, 'onCombatDamageApplied') as (i: DamageAppliedInfo) => void).call(engine, info);
    expect(player.specialAttack.energy).toBe(40);
  });

  it('start an idle NPC retaliating against the player', () => {
    const credited = fixture();
    credited.victim.combat.retaliation = createNpcRetaliation();
    credited.run(5);
    expect(credited.victim.combat.targetId).toBe('player');

    const uncredited = fixture({ credited: false });
    uncredited.victim.combat.retaliation = createNpcRetaliation();
    uncredited.run(5);
    expect(uncredited.victim.combat.targetId).toBeNull();
  });
});

describe('notifyCreditedAttackStarted', () => {
  it("tells the encounter of the launch with the player's launch context", () => {
    const { engine, encounter, world, victim } = fixture({ attackTicks: [] });
    const info: EncounterPlayerAttackStartedInfo = {
      tick: world.tick,
      sourceId: 'thrall',
      targetId: victim.id,
      attackType: 'magic',
      attackKind: 'magic_fire',
      accurate: true,
      rolledDamage: 3,
      via: 'thrall',
    };
    engine.notifyCreditedAttackStarted(info);
    expect(encounter.started).toEqual([
      { info, contextKeys: ['despawnNpc', 'resetPlayerAttackDelay', 'spawnNpc', 'tickEvents', 'world'] },
    ]);
  });
});
