import type { Coordinate } from '../../types/simulation';
import type { NpcActor } from '../actors/NpcActor';
import type { ActorId, DamageType } from '../actors/types';
import { createNpcDefinition } from '../npcs/NpcDefinition';
import {
  getThrallVariant,
  THRALL_ATTACK_SPEED,
  THRALL_KIND_VISUALS,
  THRALL_SPAWN_SEQ_TICKS,
  type ThrallKind,
  type ThrallVariant,
} from './thrallData';

/** A thrall's own turn state. The engine's `ThrallSystem` runs the turn; the definition only gives it an identity. */
export interface ThrallState {
  readonly spellName: string;
  /** The tick the thrall is removed on (OSRS `del`, no death). */
  readonly expiresTick: number;
  /** The first tick it may attack: its spawn seq holds it until then. */
  readonly firstAttackTick: number;
  /** The tick of the player's latest attack since the thrall spawned, or null before the first. */
  lastPlayerAttackTick: number | null;
  /** That attack's target. */
  playerTargetId: ActorId | null;
  /** The tile it rose on: out of combat it wanders within `THRALL_WANDER_RADIUS` of it. */
  readonly homeTile: Coordinate;
  /** The tile it is wandering to, or null while it stands still. */
  wanderTo: Coordinate | null;
  /** The rest of a route around an obstacle to a tile it can attack its current target (`combat.targetId`) from, once the direct step was blocked. */
  detour: readonly Coordinate[] | null;
}

/** Movement and actions belong to `ThrallSystem`, so the definition takes no move or tick of its own. */
export const thrallDefinition = createNpcDefinition<ThrallState, void>({ id: 'arceuus_thrall', move: false });

const DAMAGE_TYPE: Readonly<Record<ThrallVariant['style'], DamageType>> = {
  magic: 'magic',
  ranged: 'range',
  melee: 'melee',
};

/** /w/Thrall: ghosts and skeletons attack from up to 6 tiles away; the zombie is melee. */
const ATTACK_RANGE: Readonly<Record<ThrallKind, number>> = { ghost: 6, skeleton: 6, zombie: 1 };

/** The chat name of each kind: "Your greater ghostly/skeletal/zombified thrall returns to the grave." */
const KIND_ADJECTIVE: Readonly<Record<ThrallKind, string>> = {
  ghost: 'ghostly',
  skeleton: 'skeletal',
  zombie: 'zombified',
};

export function thrallVariantOf(state: Pick<ThrallState, 'spellName'>): ThrallVariant {
  const variant = getThrallVariant(state.spellName);
  if (!variant) throw new TypeError(`Unknown thrall spell '${state.spellName}'`);
  return variant;
}

export function thrallBaseAttackRange(kind: ThrallKind): number {
  return ATTACK_RANGE[kind];
}

/**
 * The seq a thrall attack on `tick` plays: none when it attacks the tick its spawn seq ends.
 */
export function thrallAttackSeqId(
  state: Pick<ThrallState, 'spellName' | 'firstAttackTick'>,
  tick: number,
): number | null {
  return tick === state.firstAttackTick ? null : THRALL_KIND_VISUALS[thrallVariantOf(state).kind].attackSeqId;
}

/**
 * Sent on a recast (the cast tick) and a tick after a timeout.
 */
export function thrallGraveMessage(variant: ThrallVariant): string {
  return `Your ${variant.tier} ${KIND_ADJECTIVE[variant.kind]} thrall returns to the grave.`;
}

export function createThrallActor(input: {
  readonly variant: ThrallVariant;
  readonly position: Coordinate;
  readonly tick: number;
  readonly durationTicks: number;
  readonly ownerId: ActorId;
}): NpcActor<ThrallState> {
  const { variant, position, tick } = input;
  const visuals = THRALL_KIND_VISUALS[variant.kind];
  return thrallDefinition.createActor(
    {
      id: `thrall-${tick}`,
      kind: 'npc',
      role: 'npc',
      alive: true,
      position: [...position] as Coordinate,
      previousPosition: [...position] as Coordinate,
      facing: 0,
      size: 1,
      vitals: { hp: 1, maxHp: 1 },
      hitpointRegenIntervalTicks: false,
      npcTypeId: variant.npcTypeId,
      archetypeId: `thrall_${variant.kind}`,
      history: new Map(),
      ownerId: input.ownerId,
      // /w/Thrall: a thrall cannot be attacked or interacted with, and other NPCs walk through it (docs/encounters/inferno-open-questions.md A11).
      untargetable: true,
      blocksNpcMovement: false,
      passThruNpcs: true,
      spawnTick: tick,
      combat: {
        attackSpeed: THRALL_ATTACK_SPEED,
        attackRange: ATTACK_RANGE[variant.kind],
        attackStyle: DAMAGE_TYPE[variant.style],
        nextActionTick: tick + THRALL_SPAWN_SEQ_TICKS,
        lastAttackTick: null,
        targetId: null,
        animations: { idle: null, walk: null, run: null, attack: visuals.attackSeqId, death: null },
      },
    },
    {
      spellName: variant.spellName,
      expiresTick: tick + input.durationTicks,
      firstAttackTick: tick + THRALL_SPAWN_SEQ_TICKS,
      lastPlayerAttackTick: null,
      playerTargetId: null,
      homeTile: [...position] as Coordinate,
      wanderTo: null,
      detour: null,
    },
  );
}

export function thrallDamageType(variant: ThrallVariant): DamageType {
  return DAMAGE_TYPE[variant.style];
}
