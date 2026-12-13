import type { OlmElement, OlmElementState, OlmPhase, PrayerSphereType } from './constants';

/**
 * How the Great Olm's head picks each attack (great-olm-facts-spec.md, head attack roll). Cooldowns
 * count the head's attacks: `readyAt[id]` is the first phase attack index (`phaseHeadAttackCount`) at
 * which `id` may fire again, so the clock and every cooldown reset together and carry over from P3 into
 * the Head Phase.
 */

/** Elemental attack ids. A new element adds its ids here, rules below and a case to the encounter's dispatch. */
export type ElementalAttackId = 'acidDrip' | 'acidSpray';

export interface ElementalAttackRule {
  readonly id: ElementalAttackId;
  readonly element: OlmElement;
  /** Own cooldown, in head attacks. */
  readonly cooldownAttacks: number;
}

/** Shared between all elemental attacks: no two within 3 head attacks. Life Siphon ignores it but starts it. */
export const OLM_SHARED_ELEMENTAL_COOLDOWN_ATTACKS = 3;
/** Short tier (Acid Spray, Crystal Bomb). */
export const OLM_SHORT_ELEMENTAL_COOLDOWN_ATTACKS = 6;
/** Long tier (Acid Drip, Flame Wall, Deep Burn, Targeted Crystals). */
export const OLM_LONG_ELEMENTAL_COOLDOWN_ATTACKS = 10;
/** Head Phase Life Siphon's own cooldown (11 is not ruled out; open question 30). */
export const OLM_LIFE_SIPHON_COOLDOWN_ATTACKS = 10;
/** The first 3 head attacks of a phase other than the Head Phase cannot be elemental attacks. */
export const OLM_PHASE_SPECIAL_START_LOCKOUT_ATTACKS = 3;
/** Life Siphon's chance when the elemental roll fails or no elemental attack is eligible. */
export const OLM_LIFE_SIPHON_FALLBACK_CHANCE = 1 / 10;
/** The Prayer Sphere's chance on the standard-attack branch, off its own cooldown. */
export const OLM_PRAYER_SPHERE_FALLBACK_CHANCE = 1 / 12;

/** In candidate order, which the replayed pick depends on. */
export const OLM_ELEMENTAL_ATTACKS: readonly ElementalAttackRule[] = [
  { id: 'acidDrip', element: 'acid', cooldownAttacks: OLM_LONG_ELEMENTAL_COOLDOWN_ATTACKS },
  { id: 'acidSpray', element: 'acid', cooldownAttacks: OLM_SHORT_ELEMENTAL_COOLDOWN_ATTACKS },
];

const PRAYER_SPHERES: readonly PrayerSphereType[] = ['magic', 'range', 'melee'];

export type HeadAttackReadyAt = Record<ElementalAttackId | 'sharedElemental' | 'lifeSiphon', number>;

export function initialHeadAttackReadyAt(): HeadAttackReadyAt {
  return { sharedElemental: 0, lifeSiphon: 0, acidDrip: 0, acidSpray: 0 };
}

export type HeadAttackChoice =
  | { readonly kind: 'elemental'; readonly id: ElementalAttackId }
  | { readonly kind: 'lifeSiphon' }
  | { readonly kind: 'prayerSphere'; readonly sphere: PrayerSphereType }
  | { readonly kind: 'auto' };

export interface HeadAttackState {
  readonly phase: OlmPhase;
  readonly element: OlmElementState;
  /** This attack's index in the phase. */
  readonly attackIndex: number;
  readonly readyAt: Readonly<HeadAttackReadyAt>;
  readonly prayerSphereReady: boolean;
}

/**
 * The attack after the style roll, drawing from `random` in the replayed order:
 * 1. With any elemental attack eligible, roll 1/3 (P1/P2) or 1/2 (P3/Head), then pick one uniformly
 *    (drawn even when only one is eligible).
 * 2. Otherwise, in the Head Phase with Life Siphon ready, roll its fallback chance.
 * 3. Otherwise, with the Prayer Sphere ready, roll its chance, then its style.
 * 4. Otherwise a standard auto.
 */
export function chooseHeadAttack(state: HeadAttackState, random: () => number): HeadAttackChoice {
  const { phase, element, attackIndex, readyAt } = state;
  const elementalReady =
    (phase === 'head' || attackIndex >= OLM_PHASE_SPECIAL_START_LOCKOUT_ATTACKS) &&
    attackIndex >= readyAt.sharedElemental;
  const candidates = elementalReady
    ? OLM_ELEMENTAL_ATTACKS.filter(
        (rule) => (element === rule.element || element === 'empowered') && attackIndex >= readyAt[rule.id],
      )
    : [];
  const specialChance = phase === 3 || phase === 'head' ? 1 / 2 : 1 / 3;
  if (candidates.length > 0 && random() < specialChance) {
    return { kind: 'elemental', id: candidates[Math.floor(random() * candidates.length)].id };
  }
  if (phase === 'head' && attackIndex >= readyAt.lifeSiphon && random() < OLM_LIFE_SIPHON_FALLBACK_CHANCE) {
    return { kind: 'lifeSiphon' };
  }
  if (state.prayerSphereReady && random() < OLM_PRAYER_SPHERE_FALLBACK_CHANCE) {
    return { kind: 'prayerSphere', sphere: PRAYER_SPHERES[Math.floor(random() * PRAYER_SPHERES.length)] };
  }
  return { kind: 'auto' };
}

/** Starts the chosen special's own cooldown and the shared elemental one, as of attack `attackIndex`. */
export function startHeadAttackCooldowns(
  readyAt: HeadAttackReadyAt,
  choice: Extract<HeadAttackChoice, { kind: 'elemental' | 'lifeSiphon' }>,
  attackIndex: number,
): void {
  readyAt.sharedElemental = attackIndex + OLM_SHARED_ELEMENTAL_COOLDOWN_ATTACKS;
  if (choice.kind === 'lifeSiphon') {
    readyAt.lifeSiphon = attackIndex + OLM_LIFE_SIPHON_COOLDOWN_ATTACKS;
    return;
  }
  const rule = OLM_ELEMENTAL_ATTACKS.find((candidate) => candidate.id === choice.id);
  if (!rule) throw new Error(`Unknown elemental attack ${choice.id}`);
  readyAt[rule.id] = attackIndex + rule.cooldownAttacks;
}
