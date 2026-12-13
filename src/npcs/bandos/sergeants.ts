import type { NpcActor } from '../../core/actors/NpcActor';
import { calculateProjectileEndTime, npcHitDelayFromEndTime } from '../../core/combat/hitDelay';
import { isNpcActionReady, scheduleNpcAction } from '../../core/combat/npcActionClock';
import { type AttackPlan, canNpcAttack, resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { createNpcRetaliation } from '../../core/combat/retaliation';
import { contextAttackDecisions } from '../../core/decisionRandom';
import type { NpcAttackRequest } from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { canNpcActThisTurn, canReceiveNewAttack } from '../../core/npcDeath';
import { createNpcDefinition } from '../../core/npcs';
import { type Coordinate, PrayerType } from '../../types/simulation';
import { actorVisualTarget, npcProjectileSource } from '../projectileCue';
import { createBandosActor, facingToward } from './actors';
import {
  BANDOS_IMPACT_GRAPHIC_HEIGHT,
  BANDOS_SPOTANIMS,
  GRIMSPIKE_AXE_PROJECTILE,
  SERGEANT_ATTACK_SPEED,
  SERGEANT_PROFILES,
  type SergeantName,
  type SergeantProjectile,
  STEELWILL_CAST_GRAPHIC_HEIGHT,
  STEELWILL_SPELL_PROJECTILE,
} from './constants';

/** Emitted on the tick a sergeant starts an attack, with the tick its result is due. */
export const SERGEANT_ATTACK_EVENT = 'bandos_sergeant_attack';

export interface SergeantAttackEvent {
  readonly type: typeof SERGEANT_ATTACK_EVENT;
  readonly actorId: string;
  readonly sergeant: SergeantName;
  readonly style: 'melee' | 'magic' | 'ranged';
  readonly launchTick: number;
  readonly impactTick: number;
  /** Tiles between the sergeant and his target at launch (Chebyshev). 1 for a melee swing. */
  readonly distance: number;
  readonly accuracySucceeded: boolean;
  readonly rolledDamage: number;
}

export type SergeantState = {
  readonly sergeant: SergeantName;
};

export type SergeantConfig = {
  readonly attacksEnabled: () => boolean;
  readonly onAttackStarted: (event: SergeantAttackEvent) => void;
};

/**
 * Tiles between a sergeant and his target for projectile flight: Chebyshev, tile to tile. Both are
 * one tile wide, so no footprint convention applies. The captured end times fit this measure at
 * the distances seen: 2 and 4 for the spell, 2 for the axe.
 */
export function sergeantProjectileDistance(source: Coordinate, target: Coordinate): number {
  return Math.max(Math.abs(source[0] - target[0]), Math.abs(source[1] - target[1]));
}

const PROJECTILE: Readonly<Record<'magic' | 'ranged', SergeantProjectile>> = {
  magic: STEELWILL_SPELL_PROJECTILE,
  ranged: GRIMSPIKE_AXE_PROJECTILE,
};

/** Client cycles from launch to the projectile's arrival, from its captured flight timing. */
export function sergeantProjectileEndCycles(style: 'magic' | 'ranged', distance: number): number {
  return calculateProjectileEndTime(PROJECTILE[style].timing, distance);
}

/**
 * Ticks from launch to impact: the whole ticks in the projectile's end time, with no extra tick
 * because the player is processed after the sergeant (`npcHitDelayFromEndTime`). The captured axes
 * land one tick after launch from distance 2; the spell's end times give 2 ticks at distances 2 to 4.
 * Over distances 1 to 10 that is 1 to 4 ticks for the spell and 1 to 3 for the axe
 * (docs/encounters/bandos-policy.md, policy 5).
 */
export function sergeantImpactDelay(style: 'magic' | 'ranged', distance: number): number {
  return npcHitDelayFromEndTime(sergeantProjectileEndCycles(style, distance));
}

function planFor(sergeant: SergeantName, distance: number): AttackPlan {
  const { maxHit } = SERGEANT_PROFILES[sergeant];
  switch (sergeant) {
    case 'strongstack':
      // A-3282, tick 3490: he steps into cardinal reach, swings, and the result shows that tick.
      return {
        formulaStyle: 'melee_crush',
        damageType: 'melee',
        attackKind: 'melee_crush',
        impactDelayTicks: 0,
        maxHit,
        sourceDeathPolicy: 'cancel-before-impact',
      };
    case 'steelwill':
      return {
        formulaStyle: 'magic',
        damageType: 'magic',
        attackKind: 'magic_air',
        impactDelayTicks: sergeantImpactDelay('magic', distance),
        maxHit,
        // A released projectile lands after its thrower dies: simulator policy, as the Inferno's.
        sourceDeathPolicy: 'persist',
      };
    case 'grimspike':
      return {
        formulaStyle: 'ranged',
        damageType: 'range',
        attackKind: 'range_arrow',
        impactDelayTicks: sergeantImpactDelay('ranged', distance),
        maxHit,
        sourceDeathPolicy: 'persist',
      };
  }
}

const STYLE: Readonly<Record<SergeantName, SergeantAttackEvent['style']>> = {
  strongstack: 'melee',
  steelwill: 'magic',
  grimspike: 'ranged',
};

export const sergeantDefinition = createNpcDefinition<SergeantState, SergeantConfig>({
  id: 'bandos-sergeant',
  // The hit-queue rule, as Graardor's: death animation at the later of the next tick and three ticks
  // after the last step (capture K12: 34 of 36 deaths, the other two with a later zero hitsplat).
  deathPolicy: 'queued',
  // Movement is the shared default: one naive step a tick until the sergeant has reach, which for
  // Steelwill and Grimspike is 10 tiles with line of sight and for Strongstack is cardinal contact.
  // A step that gains reach may be followed by the attack in the same turn.
  tick: ({ actor, config, context }) => {
    const none = { environmentalDamages: [] };
    const { sergeant } = actor.state;
    if (!config.attacksEnabled() || !canNpcActThisTurn(actor, context.tick)) return none;
    if (!isNpcActionReady(actor.combat, context.tick)) return none;
    // Solo: the only target is the player.
    const player = context.world.getPlayer();
    const target = player && actor.combat.targetId === player.id ? player : null;
    if (!target || !canReceiveNewAttack(target)) return none;

    const style = STYLE[sergeant];
    const distance = style === 'melee' ? 1 : sergeantProjectileDistance(actor.position, target.position);
    const plan = planFor(sergeant, distance);
    if (!canNpcAttack(actor, target, plan)) return none;
    const rolled = resolveAttackRequest({
      attacker: actor,
      target,
      plan,
      random: context.random,
      labelled: contextAttackDecisions(context),
    });
    if (!rolled) throw new TypeError(`Missing formula stats for ${actor.id} or ${target.id}`);
    // A failed spell shows the splash graphic and no hitsplat, where a missed or prayed axe or punch
    // shows a zero. A spell cast into Protect from Magic fails: all 12 captured casts were, and each
    // sent the splash on the cast tick, eight of them landing after the prayer had been switched.
    const prayedSpell = style === 'magic' && target.activePrayer === PrayerType.ProtectMagic;
    const attack: NpcAttackRequest =
      style === 'magic'
        ? {
            ...rolled,
            ...(prayedSpell ? { accuracySucceeded: false, rolledDamage: 0 } : {}),
            splashesOnMiss: true,
          }
        : rolled;

    const facing = facingToward(actor, target);
    if (facing !== null) actor.facing = facing;
    // Drawn as the game sends them: the projectile's own start and end times, and the caster's
    // graphic on the launch tick. The spell's result graphic is sent with the cast, delayed to the
    // projectile's arrival. A graphic on an actor rides it, turning with it.
    const flight = style === 'melee' ? null : PROJECTILE[style];
    const endCycles = style === 'melee' ? 0 : sergeantProjectileEndCycles(style, distance);
    emitEncounterVisual(context.tickEvents, {
      animations: [{ actorId: actor.id, clipId: style, delayCycles: 0 }],
      projectiles: flight
        ? [
            {
              spotAnimId: style === 'magic' ? BANDOS_SPOTANIMS.magicProjectile : BANDOS_SPOTANIMS.axeProjectile,
              sourcePosition: npcProjectileSource(actor),
              target: actorVisualTarget(target),
              startDelayCycles: flight.timing.delay,
              endDelayCycles: endCycles,
              slope: flight.slope,
              startOffset: flight.timing.progress,
              startHeight: flight.startHeight,
              endHeight: flight.endHeight,
            },
          ]
        : [],
      graphics:
        style === 'magic'
          ? [
              {
                spotAnimId: BANDOS_SPOTANIMS.steelwillCast,
                target: { kind: 'attached', actorId: actor.id },
                delayCycles: 0,
                height: STEELWILL_CAST_GRAPHIC_HEIGHT,
              },
              {
                spotAnimId: attack.accuracySucceeded ? BANDOS_SPOTANIMS.magicImpact : BANDOS_SPOTANIMS.splash,
                target: { kind: 'attached', actorId: target.id },
                delayCycles: endCycles,
                height: BANDOS_IMPACT_GRAPHIC_HEIGHT,
              },
            ]
          : style === 'ranged'
            ? [
                {
                  spotAnimId: BANDOS_SPOTANIMS.grimspikeThrow,
                  target: { kind: 'attached', actorId: actor.id },
                  delayCycles: 0,
                  height: 0,
                },
              ]
            : [],
    });
    actor.combat.lastAttackTick = context.tick;
    scheduleNpcAction(actor.combat, context.tick, SERGEANT_ATTACK_SPEED);
    config.onAttackStarted({
      type: SERGEANT_ATTACK_EVENT,
      actorId: actor.id,
      sergeant,
      style,
      launchTick: context.tick,
      impactTick: context.tick + attack.impactDelayTicks,
      distance,
      accuracySucceeded: attack.accuracySucceeded,
      rolledDamage: typeof attack.rolledDamage === 'number' ? attack.rolledDamage : attack.rolledDamage[0],
    });
    return { environmentalDamages: [], npcAttacks: [attack] };
  },
});

export function createSergeant(options: {
  readonly sergeant: SergeantName;
  readonly id: string;
  readonly position: Coordinate;
  readonly spawnTick: number;
  /** Sergeants attack whoever last damaged Graardor (wiki); solo, that is the player. */
  readonly targetId: string | null;
}): NpcActor {
  const profile = SERGEANT_PROFILES[options.sergeant];
  const actor = createBandosActor({
    identity: {
      npcTypeId: profile.npcTypeId,
      size: 1,
      archetypeId: `bandos_${options.sergeant}`,
      role: 'minion',
    },
    id: options.id,
    position: options.position,
    spawnTick: options.spawnTick,
  });
  actor.combat.attackSpeed = SERGEANT_ATTACK_SPEED;
  actor.combat.attackRange = profile.attackRange;
  actor.combat.attackStyle =
    STYLE[options.sergeant] === 'ranged' ? 'range' : STYLE[options.sergeant] === 'magic' ? 'magic' : 'melee';
  actor.combat.targetId = options.targetId;
  actor.combat.retaliation = createNpcRetaliation();
  // The room's NPCs do not block one another: sergeants stepped onto Graardor's tiles 18 times and
  // shared a tile with each other on 11 ticks (A-3282), and he stepped onto Strongstack's (A-1461).
  actor.passThruNpcs = true;
  return sergeantDefinition.createActor(actor, { sergeant: options.sergeant });
}
