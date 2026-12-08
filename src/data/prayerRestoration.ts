import type { PlayerEquipment } from '../rs/model/PlayerModelLoader';
import type { InventorySlot } from '../types/inventory';

const HOLY_WRENCH_ID = 6714;
const IMBUED_RING_OF_THE_GODS_IDS = [13202, 25252, 26764] as const;
const PRAYER_AND_MAX_CAPE_IDS = [9759, 9760, 13280, 13342] as const;

export const PRAYER_RESTORE_FORMULAS = {
  super_restore: { basePercent: 0.25, enhancedPercent: 0.27, flat: 8 },
  sanfew: { basePercent: 0.3, enhancedPercent: 0.32, flat: 4 },
  // /w/Prayer_potion: 7 + 25% of the Prayer level, or 27% with a holy wrench, prayer cape or ring of the gods (i).
  prayer_potion: { basePercent: 0.25, enhancedPercent: 0.27, flat: 7 },
  // https://oldschool.runescape.wiki/w/Forgotten_brew?oldid=15191164: 10% of base Prayer + 2. The
  // holy wrench family is not known to enhance it, so it keeps the unenhanced amount it always had.
  forgotten_brew: { basePercent: 0.1, enhancedPercent: 0.1, flat: 2 },
  // https://oldschool.runescape.wiki/w/Revitalisation_(%2B)?oldid=15188129: 11 + 30% of base Prayer,
  // corroborated by RuneLite (BSD-2) `itemstats/ItemStatChanges.java` `SuperRestore(.30, 11)` at
  // e521e5a965e291ccaffd8be0439ed25dea3cf0d9. The holy wrench page (?oldid=15370490) does not list it
  // among the potions it enhances, so it keeps the unenhanced amount.
  revitalisation_plus: { basePercent: 0.3, enhancedPercent: 0.3, flat: 11 },
} as const;

export type PrayerRestoreFormula = keyof typeof PRAYER_RESTORE_FORMULAS;

export type PrayerRestorationSourceContext = {
  readonly equipment: Readonly<PlayerEquipment>;
  readonly inventory: readonly InventorySlot[];
};

function isEligibleCape(itemId: number | undefined): boolean {
  return itemId !== undefined && PRAYER_AND_MAX_CAPE_IDS.some((capeId) => capeId === itemId);
}

export function hasPrayerRestorationEnhancement({ equipment, inventory }: PrayerRestorationSourceContext): boolean {
  if (IMBUED_RING_OF_THE_GODS_IDS.some((ringId) => ringId === equipment.ring) || isEligibleCape(equipment.cape)) {
    return true;
  }

  return inventory.some((item) => item !== null && (item.id === HOLY_WRENCH_ID || isEligibleCape(item.id)));
}

export function prayerRestoreAmount(formula: PrayerRestoreFormula, prayerLevel: number, enhanced: boolean): number {
  const policy = PRAYER_RESTORE_FORMULAS[formula];
  const percent = enhanced ? policy.enhancedPercent : policy.basePercent;
  return Math.floor(prayerLevel * percent) + policy.flat;
}

export interface PrayerEnhanceSchedule {
  /** Prayer points restored, one at a time. */
  readonly restores: number;
  /** Ticks between restores, and from the drink to the first. */
  readonly intervalTicks: number;
}

/**
 * Prayer enhance (+), https://oldschool.runescape.wiki/w/Prayer_enhance_(%2B)?oldid=15267305 ("Effects",
 * citing Mod Ash, 5 February 2023): `floor(Prayer / 2 + 31)` restores, `floor(500 / restores)` ticks
 * apart, so one every 6 ticks from 82 Prayer. Mod Ash also caps the interval at 63 ticks, which the
 * strong potion never reaches (at most 16). The level is the base Prayer level: neither source says
 * base or current, and the current Prayer level here is the remaining points.
 *
 * The page's headline duration, 290 seconds (483 ticks; RuneLite's `GameTimer.PRAYER_ENHANCE` is
 * also 290 s), is the restores times the interval at 99 Prayer (480 ticks, 288 s) to the nearest ten
 * seconds; at lower levels the formula gives fewer ticks (432 at 82). The 275-second report is on the
 * standard Prayer enhance page (?oldid=15267306), not this one.
 */
export function prayerEnhanceSchedule(prayerLevel: number): PrayerEnhanceSchedule {
  const restores = Math.floor(prayerLevel / 2 + 31);
  return { restores, intervalTicks: Math.floor(500 / restores) };
}
