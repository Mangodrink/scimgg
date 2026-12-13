import type { NpcActor } from '../../core/actors/NpcActor';
import { isNpcActionReady, scheduleNpcAction } from '../../core/combat/npcActionClock';
import { type AttackPlan, canNpcAttack, resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { createNpcRetaliation } from '../../core/combat/retaliation';
import { contextAttackDecisions, contextDecisions } from '../../core/decisionRandom';
import type { NpcAttackRequest } from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { canNpcActThisTurn, canReceiveNewAttack } from '../../core/npcDeath';
import { createNpcDefinition } from '../../core/npcs';
import { type Coordinate, PrayerType } from '../../types/simulation';
import { actorVisualTarget } from '../projectileCue';
import { createBandosActor, facingToward } from './actors';
import {
  BANDOS_IMPACT_GRAPHIC_HEIGHT,
  BANDOS_SPOTANIMS,
  GRAARDOR_ATTACK_SPEED,
  GRAARDOR_MELEE_MAX_HIT,
  GRAARDOR_MELEE_WEIGHT,
  GRAARDOR_NPC_ID,
  GRAARDOR_SIZE,
  GRAARDOR_SLAM_IMPACT_TICKS,
  GRAARDOR_SLAM_MAX_HIT,
  GRAARDOR_SLAM_MIN_HIT,
  GRAARDOR_SLAM_PROJECTILE,
  GRAARDOR_SLAM_SPOT_HEIGHT,
  GRAARDOR_SLAM_WEIGHT,
} from './constants';

export type GraardorAttackStyle = 'melee' | 'slam';

/** Emitted on the tick Graardor starts an attack: the cue a recovery is timed from. */
export const GRAARDOR_ATTACK_EVENT = 'bandos_graardor_attack';

export interface GraardorAttackEvent {
  readonly type: typeof GRAARDOR_ATTACK_EVENT;
  readonly actorId: string;
  readonly style: GraardorAttackStyle;
  readonly launchTick: number;
  readonly impactTick: number;
}

export type GraardorState = {
  /** Attacks he has started this life, for the fixtures' forced styles. */
  attacksStarted: number;
};

export type GraardorConfig = {
  readonly attacksEnabled: () => boolean;
  /**
   * The style of his `index`th attack (from 0) when a fixture pins it, so a seed cannot hide an error
   * in either style. Null leaves the seeded 2:1 draw.
   */
  readonly forcedStyle: (index: number) => GraardorAttackStyle | null;
  /** Receives each attack as it starts, for the encounter's snapshot and trace. */
  readonly onAttackStarted: (event: GraardorAttackEvent) => void;
};

// Wiki (General Graardor): a crush punch for up to 60. NPC melee is decided and applied on its tick.
const MELEE_PLAN = {
  formulaStyle: 'melee_crush',
  damageType: 'melee',
  attackKind: 'melee_crush',
  impactDelayTicks: 0,
  maxHit: GRAARDOR_MELEE_MAX_HIT,
  sourceDeathPolicy: 'cancel-before-impact',
} as const satisfies AttackPlan;

// Wiki: a ranged ground slam, used only from melee range of his target, 15 to 35 when it lands.
// It lands two ticks after its launch (A-3282, 22 of 22), which is what its projectile's end time
// gives. It rolls to hit: 10 of 24 captured slams failed, with a zero hitsplat. That a slam already
// in the air lands after his death is simulator policy (bandos-policy.md, policy 7).
const SLAM_PLAN = {
  formulaStyle: 'ranged',
  damageType: 'range',
  attackKind: 'range_arrow',
  impactDelayTicks: GRAARDOR_SLAM_IMPACT_TICKS,
  maxHit: GRAARDOR_SLAM_MAX_HIT,
  sourceDeathPolicy: 'persist',
} as const satisfies AttackPlan;

/**
 * World-space centre of the tile the slam's projectile leaves: the tile of his middle four nearest the
 * target. On each axis that is one tile in from his south-west tile where the target is on that side
 * of his centre and two where it is past it. Packet: from the south-west 28 times (A-3282's 26,
 * K12's 2) and from the north-west twice (K12); a target to his east is the same rule mirrored, which
 * no capture shows.
 */
export function graardorSlamSource(actor: Pick<NpcActor, 'position' | 'size'>, targetTile: Coordinate): Coordinate {
  const half = actor.size / 2;
  const inset = (axis: 0 | 1): number => (targetTile[axis] >= actor.position[axis] + half ? half : half - 1);
  return [actor.position[0] + inset(0) + 0.5, actor.position[1] + inset(1) + 0.5];
}

export const graardorDefinition = createNpcDefinition<GraardorState, GraardorConfig>({
  id: 'bandos-general-graardor',
  // The hit-queue rule: he keeps the turn he is killed on, and his death animation starts at the later
  // of the next tick and three ticks after his last step (capture K12, 12 of 12 deaths).
  deathPolicy: 'queued',
  // Movement is the shared default: one naive step a tick toward his target, held while the player
  // stands under him on a red-X interaction (docs/architecture/npc-combat-movement.md). His readiness
  // is the shared clock and his flinch the shared retaliation rule (docs/architecture/npc-retaliation.md):
  // nothing here knows about the altar-door lap.
  tick: ({ actor, config, context }) => {
    const none = { environmentalDamages: [] };
    const { state, combat } = actor;
    if (!config.attacksEnabled() || !canNpcActThisTurn(actor, context.tick)) return none;
    if (!isNpcActionReady(combat, context.tick)) return none;
    // Solo: his only target is the player.
    const player = context.world.getPlayer();
    const target = player && combat.targetId === player.id ? player : null;
    if (!target || !canReceiveNewAttack(target)) return none;
    // Both styles need melee reach: the slam is ranged but only used beside his target (wiki).
    if (!canNpcAttack(actor, target, MELEE_PLAN)) return none;

    const forced = config.forcedStyle(state.attacksStarted);
    const style: GraardorAttackStyle =
      forced ??
      contextDecisions(context).choose(
        { site: 'bandos.graardor.style', tick: context.tick, actorId: actor.id, targetId: target.id },
        [
          { value: 'melee' as const, weight: GRAARDOR_MELEE_WEIGHT },
          { value: 'slam' as const, weight: GRAARDOR_SLAM_WEIGHT },
        ],
      );
    const rolled = resolveAttackRequest({
      attacker: actor,
      target,
      plan: style === 'melee' ? MELEE_PLAN : SLAM_PLAN,
      random: context.random,
      labelled: contextAttackDecisions(context),
    });
    if (!rolled) throw new TypeError(`Missing formula stats for ${actor.id} or ${target.id}`);
    // The slam's damage is its own range, 15 to 35, drawn only for a slam that lands.
    const attack: NpcAttackRequest =
      style === 'slam' && rolled.accuracySucceeded
        ? {
            ...rolled,
            rolledDamage:
              GRAARDOR_SLAM_MIN_HIT +
              Math.floor(context.random() * (GRAARDOR_SLAM_MAX_HIT - GRAARDOR_SLAM_MIN_HIT + 1)),
          }
        : rolled;

    // The result graphic is chosen on the launch tick, as the hit is. A slam thrown into Protect from
    // Missiles is drawn as a failed one: that case is not captured (policy 9).
    const slamHits = attack.accuracySucceeded && target.activePrayer !== PrayerType.ProtectRange;

    const facing = facingToward(actor, target);
    if (facing !== null) actor.facing = facing;
    emitEncounterVisual(context.tickEvents, {
      animations: [{ actorId: actor.id, clipId: style, delayCycles: 0 }],
      projectiles:
        style === 'slam'
          ? [
              {
                spotAnimId: BANDOS_SPOTANIMS.slamProjectile,
                sourcePosition: graardorSlamSource(actor, target.position),
                target: actorVisualTarget(target),
                startDelayCycles: GRAARDOR_SLAM_PROJECTILE.startCycles,
                endDelayCycles: GRAARDOR_SLAM_PROJECTILE.endCycles,
                slope: GRAARDOR_SLAM_PROJECTILE.slope,
                startOffset: GRAARDOR_SLAM_PROJECTILE.startOffset,
                startHeight: GRAARDOR_SLAM_PROJECTILE.startHeight,
                endHeight: GRAARDOR_SLAM_PROJECTILE.endHeight,
              },
            ]
          : [],
      graphics:
        style === 'slam'
          ? [
              // As the game sends them on the launch tick (A-3282): his own graphic on him, turning
              // with him, and the result on the player, delayed to the projectile's end.
              {
                spotAnimId: BANDOS_SPOTANIMS.slamSpot,
                target: { kind: 'attached', actorId: actor.id },
                delayCycles: 0,
                height: GRAARDOR_SLAM_SPOT_HEIGHT,
              },
              {
                spotAnimId: slamHits ? BANDOS_SPOTANIMS.slamImpact : BANDOS_SPOTANIMS.splash,
                target: { kind: 'attached', actorId: target.id },
                delayCycles: GRAARDOR_SLAM_PROJECTILE.endCycles,
                height: BANDOS_IMPACT_GRAPHIC_HEIGHT,
              },
            ]
          : [],
    });
    state.attacksStarted += 1;
    combat.lastAttackTick = context.tick;
    scheduleNpcAction(combat, context.tick, GRAARDOR_ATTACK_SPEED);
    config.onAttackStarted({
      type: GRAARDOR_ATTACK_EVENT,
      actorId: actor.id,
      style,
      launchTick: context.tick,
      impactTick: context.tick + attack.impactDelayTicks,
    });
    return { environmentalDamages: [], npcAttacks: [attack] };
  },
});

export function createGraardor(options: {
  readonly id: string;
  readonly position: Coordinate;
  readonly spawnTick: number;
  /** He is aggressive (wiki): he targets the player from the tick he appears. */
  readonly targetId: string | null;
  /**
   * Whether his steps ignore other NPCs' tiles (docs/encounters/bandos-policy.md, policy 2). In the
   * game they do: he stepped onto Strongstack's tile while chasing the player (A-1461, tick 32).
   */
  readonly passThruNpcs: boolean;
}): NpcActor {
  const actor = createBandosActor({
    identity: { npcTypeId: GRAARDOR_NPC_ID, size: GRAARDOR_SIZE, archetypeId: 'bandos_graardor', role: 'boss' },
    id: options.id,
    position: options.position,
    spawnTick: options.spawnTick,
  });
  actor.combat.attackSpeed = GRAARDOR_ATTACK_SPEED;
  actor.combat.attackRange = 1;
  actor.combat.attackStyle = 'melee';
  actor.combat.targetId = options.targetId;
  actor.combat.retaliation = createNpcRetaliation();
  if (options.passThruNpcs) actor.passThruNpcs = true;
  return graardorDefinition.createActor(actor, { attacksStarted: 0 });
}
