import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import { getWeaponCategory } from '../../../types/attackStyles';
import type { NpcActor } from '../../actors/NpcActor';
import type { PlayerActor } from '../../actors/PlayerActor';
import type { RicochetFlight, WeaponMotion } from '../../events/types';
import type { ResolvedAttackResources } from '../attackResources';
import type { AttackResolution, DamageAppliedInfo } from '../CombatSystem';
import { chebyshevDistanceToRect } from '../distance';
import type { CombatFormulaStyle } from '../formulas';
import { calculateProjectileEndTime } from '../hitDelay';
import { appliedPlayerHitDamage } from '../playerHitApplication';
import { notifyNpcOfPlayerAttack } from '../retaliation';
import { getProjectileTiming } from '../weaponCombatData';
import { accumulateXpDeltas, computeXpGains } from '../xp';
import type { PendingConflictionAttack } from './confliction';
import { updatePendingConflictionAttack } from './confliction';
import { captureEquipmentHitEffects } from './equipmentHitEffects';
import type { FirstPartyPlayerAttackResult } from './firstPartyPlayerAttack';
import { BLOOD_FURY_SPOTANIM, rollBloodFury, SANGUINESTI_HEAL_SPOTANIM, SANGUINESTI_STAFF } from './onHitPassives';
import type { PlayerAutoAttackDeps } from './PlayerAutoAttackSystem';
import { clearPlayerAttackIntent } from './playerAttackIntent';
import { applyOnFireSpecialAttackEffects } from './specialAttacks/postHitEffects';
import type { LaunchHeal, SpecialAttackDef, SpecialAttackEffect } from './specialAttacks/types';
import { resolveSpellHitEffects, resolveSpellLaunchHeal } from './spellHitEffects';
import { rollMeleeWeaponPoison } from './weaponPoison';

export interface ResolvedSupplementalPlayerTarget {
  readonly target: NpcActor;
  readonly hits: FirstPartyPlayerAttackResult['hits'];
  readonly expectedHit: number;
}

type PlayerAttackLaunchInput = {
  readonly player: PlayerActor;
  readonly target: NpcActor;
  readonly deps: PlayerAutoAttackDeps;
  readonly hits: FirstPartyPlayerAttackResult['hits'];
  readonly expectedHit: number;
  readonly supplementalTargets?: readonly ResolvedSupplementalPlayerTarget[];
  readonly formulaStyle: CombatFormulaStyle;
  readonly styleIndex: number;
  readonly finalStyle: FirstPartyPlayerAttackResult['hits'][number]['style'];
  readonly finalSpeed: number;
  readonly resources: ResolvedAttackResources;
  readonly conflictionAttack: PendingConflictionAttack | null;
  readonly spellId: string | undefined;
  /**
   * The spell-on-NPC op: the one attack that still starts on an NPC's kill tick (`canPlayerStartAttackOn`),
   * and one that ends the attack interaction once launched.
   */
  readonly manualCast: boolean;
  readonly isSpecialAttack: boolean;
  readonly specialAttackDef: SpecialAttackDef | undefined;
  readonly outgoingDamageMultiplier: number;
  readonly specialAttackDamageMultiplier: number;
  readonly selectedBranchIndex: number | null;
  readonly onLaunchEffects?: readonly SpecialAttackEffect[];
  /** Presentation of a ricocheting shot; its hops' hits are already in the targets above. */
  readonly ricochets?: readonly RicochetFlight[];
  readonly weaponMotion?: WeaponMotion;
};

/**
 * Rolls every branch-scaled chance ONCE PER HITSPLAT, here at launch, off the engine's seeded
 * stream. Deferring the roll to impact would put it on `Math.random` inside `CombatSystem`, which
 * a replay cannot reconstruct; hoisting it to one roll for the whole swing would make Burning
 * barrage's three burns all-or-nothing instead of independent.
 */
function rollBranchedEffects(
  effects: readonly SpecialAttackEffect[] | undefined,
  selectedBranchIndex: number | null,
  random: () => number,
): readonly SpecialAttackEffect[] | undefined {
  if (effects === undefined) return undefined;
  return effects.filter((effect) => {
    if (effect.effect === 'poison' && effect.chancePercent !== undefined) return random() * 100 < effect.chancePercent;
    if (effect.effect !== 'burn' || effect.chancePercentByBranch === undefined) return true;
    if (selectedBranchIndex === null) return false;
    const chancePercent = effect.chancePercentByBranch[selectedBranchIndex];
    return chancePercent !== undefined && random() * 100 < chancePercent;
  });
}

export function launchPlayerAttack(input: PlayerAttackLaunchInput): void {
  const random = input.deps.random ?? Math.random;
  const [firstHit, ...remainingHits] = input.hits;
  const specialPostHitEffects = input.isSpecialAttack ? input.specialAttackDef?.postHitEffects : undefined;
  // A special attack overrides the cast it was fired from, so the two never contribute effects to
  // the same swing: a spec thrown with an autocast set still resolves as the spec.
  const rollOwnPostHitEffects = (): readonly SpecialAttackEffect[] | undefined =>
    input.isSpecialAttack
      ? rollBranchedEffects(specialPostHitEffects, input.selectedBranchIndex, random)
      : resolveSpellHitEffects(input.spellId, random, input.player.equipment);
  // A poisoned weapon's own roll rides every melee hitsplat, a special's included (/w/Dragon_dagger:
  // Puncture "can occasionally stack with the poison damage").
  const meleeWeaponId = input.formulaStyle.startsWith('melee_') ? input.player.equipment.weapon : undefined;
  const rollPostHitEffects = (): readonly SpecialAttackEffect[] | undefined => {
    const own = rollOwnPostHitEffects();
    const poison = rollMeleeWeaponPoison(meleeWeaponId, random);
    return poison === undefined ? own : [...(own ?? []), poison];
  };
  const forcedMiss = isForcedMiss(input, input.target, firstHit);
  const supplementalLaunches = (input.supplementalTargets ?? []).map((supplemental) => ({
    ...supplemental,
    hpAtLaunch: supplemental.target.vitals.hp,
    forcedMisses: supplemental.hits.map((hit) => isForcedMiss(input, supplemental.target, hit)),
  }));
  const onKillEffect = input.isSpecialAttack ? input.specialAttackDef?.onKillEffect : undefined;
  const targetHpAtLaunch = input.target.vitals.hp;
  const equipmentHitEffects = captureEquipmentHitEffects(input.player.equipment, input.formulaStyle);
  const accuracySucceeded = !forcedMiss && firstHit.accurate;
  const playerAttackBridge = {
    events: input.deps.tickEvents,
    infiniteHealth: input.deps.infiniteHealth,
    enablePendingHits: firstHit.impactDelayTicks > 0,
    outgoingDamageMultiplier: input.outgoingDamageMultiplier,
    specDamageMultiplier: input.specialAttackDamageMultiplier,
    resolveTargetHitDamage: input.deps.resolveTargetHitDamage,
    getAttackSpeed: () => input.finalSpeed,
    resolveAttack: (): Partial<AttackResolution> => ({
      style: firstHit.style,
      attackKind: firstHit.attackKind,
      rolledDamage: firstHit.damage,
      accuracySucceeded,
      impactDelayTicks: firstHit.impactDelayTicks,
      spellId: input.spellId,
      usingSpecialAttack: input.isSpecialAttack,
      onKillEffect,
      postHitEffects: rollPostHitEffects(),
      equipmentHitEffects,
      weaponId: input.player.equipment.weapon,
      ammoId: input.resources.kind === 'ammo' ? input.resources.ammoId : undefined,
      ammoSource: input.resources.source,
      expectedHit: input.expectedHit,
      sourceSelfDamageRatio: accuracySucceeded ? firstHit.procSelfDamageRatio : undefined,
      ...(input.ricochets === undefined ? {} : { ricochets: input.ricochets }),
      ...(input.weaponMotion === undefined ? {} : { weaponMotion: input.weaponMotion }),
    }),
    onDamageApplied: (info: DamageAppliedInfo): void => input.deps.onDamageApplied(info),
    onAttackStarted: (): void => {
      // Healing resolves HERE, on the fire tick, not on the hitsplat — see {@link LaunchHeal}. For
      // a Blood Burst/Barrage that means one heal per target the cast rolled against, all of them
      // before any of the damage lands.
      const launchHeal = input.isSpecialAttack
        ? input.specialAttackDef?.launchHeal
        : resolveSpellLaunchHeal(input.spellId);
      if (launchHeal !== undefined) {
        if (accuracySucceeded) restoreAtLaunch(input, launchHeal, firstHit);
        for (const supplemental of supplementalLaunches) {
          for (const [hitIndex, hit] of supplemental.hits.entries()) {
            if (supplemental.forcedMisses[hitIndex] !== true && hit.accurate) {
              restoreAtLaunch(input, launchHeal, hit);
            }
          }
        }
      }
      rollBloodFuryAtLaunch(input, [
        {
          target: input.target,
          hits: [
            { hit: firstHit, landed: accuracySucceeded },
            ...remainingHits.map((hit) => ({ hit, landed: !forcedMiss && hit.accurate })),
          ],
        },
        ...supplementalLaunches.map((supplemental) => ({
          target: supplemental.target,
          hits: supplemental.hits.map((hit, hitIndex) => ({
            hit,
            landed: supplemental.forcedMisses[hitIndex] !== true && hit.accurate,
          })),
        })),
      ]);
      if (accuracySucceeded && firstHit.procActivated === true && isSanguinestiStaff(input.player.equipment.weapon)) {
        healSanguinestiLeechAtLaunch(input, firstHit);
      }
      if (input.onLaunchEffects && input.onLaunchEffects.length > 0) {
        applyOnFireSpecialAttackEffects(
          input.player,
          input.target,
          rollBranchedEffects(input.onLaunchEffects, input.selectedBranchIndex, random) ?? [],
          input.deps.world.tick,
        );
      }
      input.deps.onPlayerAttackStarted?.({
        tick: input.deps.world.tick,
        sourceId: input.player.id,
        targetId: input.target.id,
        attackType: firstHit.style,
        attackKind: firstHit.attackKind,
        accurate: accuracySucceeded,
        rolledDamage: firstHit.damage,
        ...(input.spellId === undefined ? {} : { spellId: input.spellId }),
      });
    },
  };

  if (
    !input.deps.combatSystem.processAttack(input.deps.world, input.player, input.target, playerAttackBridge, {
      acceptKillTickTarget: input.manualCast,
    })
  )
    return;

  for (const supplemental of supplementalLaunches) {
    for (const [hitIndex, hit] of supplemental.hits.entries()) {
      input.deps.combatSystem.processSupplementalHitRequest(
        input.deps.world,
        {
          attacker: input.player,
          target: supplemental.target,
          attack: {
            style: hit.style,
            attackKind: hit.attackKind,
            rolledDamage: hit.damage,
            accuracySucceeded: supplemental.forcedMisses[hitIndex] !== true && hit.accurate,
            impactDelayTicks: hit.impactDelayTicks,
            spellId: input.spellId,
            usingSpecialAttack: input.isSpecialAttack,
            onKillEffect,
            // Rolled per hitsplat, as on the primary: each square of a Burst/Barrage gets its own
            // independent Smoke chance and its own freeze (judged at launch) and drain eligibility.
            postHitEffects: rollPostHitEffects(),
            equipmentHitEffects,
            weaponId: input.player.equipment.weapon,
            ammoId: input.resources.kind === 'ammo' ? input.resources.ammoId : undefined,
            ammoSource: input.resources.source,
            // The target's whole expected damage, booked on its first splat only, as on the primary.
            ...(hitIndex === 0 ? { expectedHit: supplemental.expectedHit } : {}),
          },
        },
        {
          events: input.deps.tickEvents,
          infiniteHealth: input.deps.infiniteHealth,
          enablePendingHits: hit.impactDelayTicks > 0,
          outgoingDamageMultiplier: input.outgoingDamageMultiplier,
          specDamageMultiplier: input.specialAttackDamageMultiplier,
          resolveTargetHitDamage: input.deps.resolveTargetHitDamage,
          onDamageApplied: (info): void => input.deps.onDamageApplied(info),
        },
      );
    }
  }

  input.player.pendingConflictionAttack = updatePendingConflictionAttack(
    input.player.pendingConflictionAttack,
    input.conflictionAttack,
    accuracySucceeded,
  );
  // A manual cast is a single action: the attack interaction ends with it, with or without an
  // autocast set (confirmed in game), so the player neither attacks again nor walks to the target.
  // The cooldown, `lastAttackTarget` and this cast's hits are untouched.
  if (input.manualCast) clearPlayerAttackIntent(input.player);

  // One queue entry per splat, enqueued in landing order: the victim applies them in that order.
  for (const hit of remainingHits) {
    const pendingHit = input.deps.combatSystem.queuePendingHit(
      input.deps.world,
      {
        sourceId: input.player.id,
        targetId: input.target.id,
        style: hit.style,
        attackKind: hit.attackKind,
        launchTick: input.deps.world.tick,
        impactTick: input.deps.world.tick + hit.impactDelayTicks,
        rolledDamage: hit.damage,
        accuracySucceeded: !forcedMiss && hit.accurate,
        usingSpecialAttack: input.isSpecialAttack,
        onKillEffect,
        postHitEffects: rollPostHitEffects(),
        equipmentHitEffects,
        sourceSelfDamageRatio: !forcedMiss && hit.accurate ? hit.procSelfDamageRatio : undefined,
        // Damage already dealt (the Twinflame staff's second spell) is not scaled again.
        launchDamageMultipliers: {
          incomingDamageMultiplier: undefined,
          outgoingDamageMultiplier: hit.appliedDamage === true ? undefined : input.outgoingDamageMultiplier,
          specDamageMultiplier: hit.appliedDamage === true ? undefined : input.specialAttackDamageMultiplier,
        },
        sourceDeathPolicy: 'persist',
      },
      {
        source: input.player,
        target: input.target,
      },
    );
    notifyNpcOfPlayerAttack(input.target, 'player', pendingHit);
  }

  emitPlayerAttackXp(input, [
    { hits: input.hits, forcedMiss, hpAtLaunch: targetHpAtLaunch },
    ...supplementalLaunches.map((supplemental) => ({
      hits: supplemental.hits,
      forcedMiss: supplemental.forcedMisses.every(Boolean),
      hpAtLaunch: supplemental.hpAtLaunch,
    })),
  ]);
}

/**
 * Amulet of blood fury, resolved on the swing tick like {@link LaunchHeal}: every captured proc heals
 * and shows its graphic on the swing, a tick before the hitsplats land (e.g. N 7572 heal, 7573
 * splats). One roll per landed hitsplat off the seeded stream, the primary's first, then each other
 * target's (a Sweep or pierce), and one graphic on each target with a hitsplat that procced.
 */
function rollBloodFuryAtLaunch(
  input: PlayerAttackLaunchInput,
  targets: readonly {
    readonly target: NpcActor;
    readonly hits: readonly { readonly hit: FirstPartyPlayerAttackResult['hits'][number]; readonly landed: boolean }[];
  }[],
): void {
  const random = input.deps.random ?? Math.random;
  let healed = 0;
  for (const { target, hits } of targets) {
    let procced = false;
    for (const { hit, landed } of hits) {
      if (!landed) continue;
      const heal = rollBloodFury({
        amuletId: input.player.equipment.amulet,
        attackType: hit.style,
        damage: appliedPlayerHitDamage(hit, true, hit.damage, input),
        roll: random,
      });
      if (heal === null) continue;
      procced = true;
      healed += heal;
    }
    if (procced)
      input.deps.tickEvents.emit({ type: 'npc_graphic_applied', targetId: target.id, ...BLOOD_FURY_SPOTANIM });
  }
  // Like `restoreAtLaunch`: no heal ever lowers Hitpoints boosted above the maximum.
  if (healed === 0 || input.player.vitals.hp >= input.player.vitals.maxHp) return;
  input.player.vitals.hp = Math.min(input.player.vitals.maxHp, input.player.vitals.hp + healed);
  input.player.stats.hitpoints.current = input.player.vitals.hp;
}

function isSanguinestiStaff(weaponId: number | undefined): boolean {
  return weaponId !== undefined && getEquipmentCombatBaseId(weaponId) === SANGUINESTI_STAFF;
}

/**
 * The Sanguinesti staff's leech (its `accurateHitBonus`, the +8 already in `hit`'s damage) heals
 * half the boosted hit on the cast tick, like {@link LaunchHeal}: observed in game (community
 * encounter recordings), the player's Hitpoints rise on the cast tick of every proc below full
 * health (12/12) and on no other cast. The graphic plays even at full health, timed to the
 * projectile's arrival.
 */
function healSanguinestiLeechAtLaunch(
  input: PlayerAttackLaunchInput,
  hit: FirstPartyPlayerAttackResult['hits'][number],
): void {
  // Like `restoreAtLaunch`: no heal ever lowers Hitpoints boosted above the maximum.
  if (input.player.vitals.hp < input.player.vitals.maxHp) {
    const healed = Math.floor(appliedPlayerHitDamage(hit, true, hit.damage, input) / 2);
    input.player.vitals.hp = Math.min(input.player.vitals.maxHp, input.player.vitals.hp + healed);
    input.player.stats.hitpoints.current = input.player.vitals.hp;
  }
  const timing = getProjectileTiming(input.player.equipment.weapon);
  const distance = chebyshevDistanceToRect(
    input.player.position[0],
    input.player.position[1],
    input.target.position[0],
    input.target.position[1],
    input.target.size,
  );
  input.deps.tickEvents.emit({
    type: 'npc_graphic_applied',
    targetId: input.target.id,
    ...SANGUINESTI_HEAL_SPOTANIM,
    ...(timing === undefined ? {} : { delayCycles: calculateProjectileEndTime(timing, distance) }),
  });
}

/** Restore from a landed roll after outgoing modifiers and before target damage caps. */
function restoreAtLaunch(
  input: PlayerAttackLaunchInput,
  heal: LaunchHeal,
  hit: FirstPartyPlayerAttackResult['hits'][number],
): void {
  // A successful zero roll earns Healing Blade's minimums. Blood and Toxic Siphon need damage.
  if (hit.damage === 0 && heal.minimumHeal === 0 && heal.prayer === undefined) return;
  const scaledDamage = appliedPlayerHitDamage(hit, true, hit.damage, input);
  const { player } = input;
  if (player.vitals.hp < player.vitals.maxHp) {
    const healed = Math.max(heal.minimumHeal, Math.floor((scaledDamage * heal.percentOfDamage) / 100));
    player.vitals.hp = Math.min(player.vitals.maxHp, player.vitals.hp + healed);
    player.stats.hitpoints.current = player.vitals.hp;
  }
  if (heal.prayer && player.prayerState.points < player.prayerState.maxPoints) {
    const restored = Math.max(
      heal.prayer.minimumRestore,
      Math.floor((scaledDamage * heal.prayer.percentOfDamage) / 100),
    );
    player.prayerState.points = Math.min(player.prayerState.maxPoints, player.prayerState.points + restored);
    player.stats.prayer.current = player.prayerState.points;
  }
}

function isForcedMiss(
  input: PlayerAttackLaunchInput,
  target: NpcActor,
  hit: FirstPartyPlayerAttackResult['hits'][number],
): boolean {
  return (
    input.deps.encounterRules?.validateAttack?.(hit.attackKind, target.id, {
      tick: input.deps.world.tick,
      player: input.player,
      world: input.deps.world,
    }) === false
  );
}

interface XpTargetProjection {
  readonly hits: FirstPartyPlayerAttackResult['hits'];
  readonly forcedMiss: boolean;
  readonly hpAtLaunch: number;
}

function emitPlayerAttackXp(input: PlayerAttackLaunchInput, targets: readonly XpTargetProjection[]): void {
  const xpDamage = targets.reduce((castTotal, target) => {
    let projectedHpLost = 0;
    const targetDamage = target.hits.reduce((targetTotal, hit) => {
      if (target.forcedMiss || !hit.accurate || hit.grantsExperience === false) return targetTotal;
      const scaledDamage = appliedPlayerHitDamage(hit, true, Math.floor(hit.damage), input);
      const remainingHp = Math.max(0, target.hpAtLaunch - projectedHpLost);
      const appliedDamage = Math.min(scaledDamage, remainingHp);
      projectedHpLost += appliedDamage;
      return targetTotal + appliedDamage;
    }, 0);
    return castTotal + targetDamage;
  }, 0);
  if (xpDamage === 0) return;

  const styles = getWeaponCategory(input.player.equipment.weapon).styles;
  const combatStyle =
    (input.isSpecialAttack ? input.specialAttackDef?.experienceCombatStyle : undefined) ??
    (styles[input.styleIndex] ?? styles[0]).combatStyle;
  const deltas = accumulateXpDeltas(input.player.xpCounters, computeXpGains(input.finalStyle, combatStyle, xpDamage));
  if (deltas.length > 0) {
    input.deps.tickEvents.emit({ type: 'xp_drop', skills: deltas, predictedHit: xpDamage });
  }
}
