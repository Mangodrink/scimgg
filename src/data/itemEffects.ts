import type { CombatSkill, PlayerStats, RestorableStat, TimedEffectType } from '../types/playerState';
import { DIVINE_POTION_DURATION_TICKS } from '../types/playerState';
import { HALIBUT_ITEM_ID } from './itemIds';
import type { PrayerRestoreFormula } from './prayerRestoration';

export { EMPTY_VIAL_ID } from './itemIds';

import { ZUK_CONSUMABLE_ACTIONS } from './zukConsumables';

/**
 * Cooldown tracks for item consumption.
 * Each track has its own cooldown timer.
 */
export type CooldownTrack = 'food' | 'potion' | 'combo_food';

/**
 * Attack-delay ticks added to the player's next attack when an item on each
 * track is consumed.
 *
 * Values follow the wiki's fast-food table (https://oldschool.runescape.wiki/w/Food/Fast_foods);
 * karambwan, halibut and the gnome foods are the combo-food track.
 *
 * These values are universal per track — a new food item just picks a track
 * and inherits the correct attack delay automatically, with no per-item tagging.
 *
 * Attack delay stacks additively when combo-eating (e.g. shark + karambwan
 * = 3 + 2 = 5 tick delay) and only applies while a weapon cooldown is currently
 * active; eating with a ready weapon adds no delay.
 */
export const ATTACK_DELAY_BY_TRACK: Readonly<Record<CooldownTrack, number>> = {
  food: 3,
  combo_food: 2,
  potion: 0,
};

export function getAttackDelayForTrack(track: CooldownTrack): number {
  return ATTACK_DELAY_BY_TRACK[track];
}

export type ConsumePolicy =
  | { type: 'remove' }
  | { type: 'replace'; withId: number }
  | { type: 'none' }
  | { type: 'decrement' };

export type EffectOp =
  | { op: 'heal'; amount: number }
  | { op: 'heal_formula'; baseAmount: number; scaleStat?: keyof PlayerStats }
  | { op: 'overheal'; amount: number }
  | { op: 'overheal_formula'; scaleStat: keyof PlayerStats; percent: number; flat: number }
  | { op: 'delayed_heal'; amount: number; delayTicks: number; group?: string }
  | { op: 'boost_formula'; stat: keyof PlayerStats; scaleStat: keyof PlayerStats; percent: number; flat: number }
  /** Lowers a skill level from its current value, never below 1 (`drainStat`). */
  | { op: 'drain_formula'; stat: RestorableStat; percent: number; flat: number }
  | { readonly op: 'restore_prayer_formula'; readonly formula: PrayerRestoreFormula }
  | { readonly op: 'restore_all_stats'; readonly formula: StatRestoreFormula }
  | { op: 'restore_run'; amount: number }
  /** Restores special attack energy and starts the surge potion's own cooldown. */
  | { readonly op: 'surge'; readonly percent: number }
  /**
   * An antipoison: converts venom to poison, otherwise cures poison. Immunity is in poison-counter
   * steps, each 30 ticks (`core/poison.ts`).
   */
  | { readonly op: 'cure_poison'; readonly immunitySteps: number }
  /** An anti-venom: cures venom and poison. Immunity steps beyond 38 also block venom. */
  | { readonly op: 'cure_venom'; readonly immunitySteps: number }
  | { op: 'reduce_poison'; amount: number }
  | { op: 'saturated_heart' }
  /** Suspends natural decay of these skills' boosts; see `expireStatDecayLocks`. */
  | { readonly op: 'divine_decay_lock'; readonly stats: readonly CombatSkill[]; readonly durationTicks: number }
  | { op: 'apply_timed_effect'; effectType: TimedEffectType; durationTicks: number }
  /** Prayer enhance (+): timed prayer restoration scheduled from base Prayer (`prayerEnhanceSchedule`). */
  | { readonly op: 'prayer_enhance' }
  | {
      readonly op: 'overload';
      readonly percent: number;
      readonly flat: number;
      readonly durationTicks: number;
      readonly pulseIntervalTicks: number;
      readonly selfDamageHits: number;
      readonly selfDamagePerHit: number;
      readonly selfDamageIntervalTicks: number;
      readonly expiryHeal: number;
    }
  | { op: 'self_damage'; amount: number }
  | { readonly op: 'self_damage_formula'; readonly percent: number; readonly flat: number };

export type ItemActionOption = 'default' | 'guzzle';

/**
 * A tracked item shares that track's cooldown AND inherits its attack delay; a TRACKLESS item has
 * neither, and is an inventory option rather than a consume — the locator orb and dwarven rock
 * cake are "Feel" and "Guzzle", not food. Letting the two fields vary independently would admit a
 * def carrying a delay that nothing reads. A trackless item is still limited to ONE use per tick,
 * in `applyItemOp`.
 */
export type ItemActionDef = ItemActionEffectDef &
  ({ track: CooldownTrack; delayTicks: number } | { track?: undefined; delayTicks?: undefined });

interface ItemActionEffectDef {
  consume: ConsumePolicy;
  effects: EffectOp[];
  /** SpotAnim (graphic) ID to play on the player when this item is used. */
  playerGraphic?: number;
  minHpToUse?: number;
}

/**
 * Per-dose restore of each drained combat skill: `floor(B * percent) + flat`, capped at base.
 */
export const STAT_RESTORE_FORMULAS = {
  // https://oldschool.runescape.wiki/w/Super_restore?oldid=15183989
  super_restore: { percent: 0.25, flat: 8 },
  // https://oldschool.runescape.wiki/w/Sanfew_serum?oldid=15236706
  sanfew: { percent: 0.3, flat: 4 },
  // https://oldschool.runescape.wiki/w/Revitalisation_(%2B)?oldid=15188129
  revitalisation_plus: { percent: 0.3, flat: 11 },
} as const;

export type StatRestoreFormula = keyof typeof STAT_RESTORE_FORMULAS;

function rangingEffects(): EffectOp[] {
  return [{ op: 'boost_formula', stat: 'ranged', scaleStat: 'ranged', percent: 0.1, flat: 4 }];
}

/** Every amount is computed from the drinker's own levels when the dose is drunk. */
function superCombatEffects(): EffectOp[] {
  return (['attack', 'strength', 'defence'] as const).map((stat) => ({
    op: 'boost_formula',
    stat,
    scaleStat: stat,
    percent: 0.15,
    flat: 5,
  }));
}

/**
 * Creates 4 registry entries where each dose replaces itself with the next dose ID.
 *
 * @param ids - Array of [dose4Id, dose3Id, dose2Id, dose1Id]
 */
export function doseChain(
  ids: [number, number, number, number],
  emptyId: number,
  track: CooldownTrack,
  delayTicks: number,
  effectsFn: () => EffectOp[],
): Record<number, ItemActionDef> {
  const [dose4Id, dose3Id, dose2Id, dose1Id] = ids;

  return {
    [dose4Id]: {
      track,
      delayTicks,
      consume: { type: 'replace', withId: dose3Id },
      effects: effectsFn(),
    },
    [dose3Id]: {
      track,
      delayTicks,
      consume: { type: 'replace', withId: dose2Id },
      effects: effectsFn(),
    },
    [dose2Id]: {
      track,
      delayTicks,
      consume: { type: 'replace', withId: dose1Id },
      effects: effectsFn(),
    },
    [dose1Id]: {
      track,
      delayTicks,
      consume: { type: 'replace', withId: emptyId },
      effects: effectsFn(),
    },
  };
}

/**
 * Helper for noteable 4-dose potions where unnoted doses are separated by a fixed step.
 */
export function doseChainByStep(
  dose4Id: number,
  step: number,
  emptyId: number,
  track: CooldownTrack,
  delayTicks: number,
  effectsFn: () => EffectOp[],
): Record<number, ItemActionDef> {
  return doseChain(
    [dose4Id, dose4Id + step, dose4Id + step * 2, dose4Id + step * 3],
    emptyId,
    track,
    delayTicks,
    effectsFn,
  );
}

/**
 * A Chambers of Xeric potion's doses, 4 down to 1. Raid potions are mixed in gourd vials, which
 * "automatically break upon drinking the last dose"
 * (https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies?oldid=15410559, "Herblore"), so
 * the last dose leaves nothing behind.
 */
function gourdDoseChain(
  ids: readonly [number, number, number, number],
  effectsFn: () => EffectOp[],
): Record<number, ItemActionDef> {
  return Object.fromEntries(
    ids.map((id, index): [number, ItemActionDef] => [
      id,
      {
        track: 'potion',
        delayTicks: 3,
        consume: index === ids.length - 1 ? { type: 'remove' } : { type: 'replace', withId: ids[index + 1] },
        effects: effectsFn(),
      },
    ]),
  );
}

function withPlayerGraphic(chain: Record<number, ItemActionDef>, playerGraphic: number): Record<number, ItemActionDef> {
  return Object.fromEntries(Object.entries(chain).map(([id, def]) => [id, { ...def, playerGraphic }]));
}

function withMinHpToUse(chain: Record<number, ItemActionDef>, minHpToUse: number): Record<number, ItemActionDef> {
  return Object.fromEntries(Object.entries(chain).map(([id, def]) => [id, { ...def, minHpToUse }]));
}

// Overload (+) parameters, used by its dose chain in ITEM_ACTIONS below.
/** 5-minute active duration (https://oldschool.runescape.wiki/w/Overload_(+)?oldid=15188137). */
const OVERLOAD_DURATION_TICKS = 500;
/**
 * Re-applies boosts every 15s (25 ticks) (https://oldschool.runescape.wiki/w/Overload_(+)?oldid=15188137,
 * corroborated by RuneLite BSD-2 `TimersAndBuffsPlugin.java` `OVERLOAD_TICK_LENGTH = 25`, commit `ba34df51`).
 */
const OVERLOAD_REBOOST_INTERVAL_TICKS = 25;
/** Deals 50 Hitpoints total in 5 hits of 10 (https://oldschool.runescape.wiki/w/Overload_(+)?oldid=15188137). */
const OVERLOAD_SELF_DAMAGE_HITS = 5;
const OVERLOAD_SELF_DAMAGE_PER_HIT = 10;
/**
 * 2-tick interval between self-damage hits: corroborated by sibling variant
 * https://oldschool.runescape.wiki/w/Blighted_overload?oldid=15288134 ("every 2 ticks") and
 * user-verified in-game for Overload (+).
 */
const OVERLOAD_SELF_DAMAGE_INTERVAL_TICKS = 2;
/** Restores 50 Hitpoints on natural expiry (https://oldschool.runescape.wiki/w/Overload_(+)?oldid=15188137). */
const OVERLOAD_EXPIRY_HEAL = 50;

export const ITEM_ACTIONS: Readonly<Record<number, ItemActionDef>> = {
  ...ZUK_CONSUMABLE_ACTIONS,
  // Anglerfish - variable healing, can overheal above max HP
  13441: {
    track: 'food',
    delayTicks: 3,
    consume: { type: 'remove' },
    effects: [{ op: 'heal_formula', baseAmount: 3, scaleStat: 'hitpoints' }],
  },

  // Cooked moonlight antelope
  29143: {
    track: 'food',
    delayTicks: 3,
    consume: { type: 'remove' },
    effects: [
      { op: 'heal', amount: 14 },
      { op: 'delayed_heal', amount: 12, delayTicks: 7, group: 'hunter_meat' },
    ],
  },

  // Cooked karambwan - combo food (independent track from regular food)
  3144: {
    track: 'combo_food',
    delayTicks: 3,
    consume: { type: 'remove' },
    effects: [{ op: 'heal', amount: 18 }],
  },

  // https://oldschool.runescape.wiki/w/Halibut
  [HALIBUT_ITEM_ID]: {
    track: 'combo_food',
    delayTicks: 3,
    consume: { type: 'remove' },
    effects: [{ op: 'heal', amount: 20 }],
  },

  // Saturated heart - Invigorate (magic boost, not consumed)
  // Has its own 500-tick cooldown via saturatedHeartCooldownTicks; bypasses potion track.
  27641: {
    track: 'potion',
    delayTicks: 0,
    consume: { type: 'none' },
    effects: [{ op: 'saturated_heart' }],
    playerGraphic: 2287,
  },

  // Sanfew serum dose chain (UNNOTED doses)
  // Noted IDs are +1 (10926/10928/10930/10932) and should never be used for consume replacement.
  // Immunity steps: see the antipoison and anti-venom chains below.
  ...doseChainByStep(10925, 2, 229, 'potion', 3, () => [
    { op: 'restore_all_stats', formula: 'sanfew' },
    { op: 'restore_prayer_formula', formula: 'sanfew' },
    { op: 'cure_poison', immunitySteps: 20 },
  ]),

  ...doseChainByStep(3024, 2, 229, 'potion', 3, () => [
    { op: 'restore_all_stats', formula: 'super_restore' },
    { op: 'restore_prayer_formula', formula: 'super_restore' },
  ]),

  // https://oldschool.runescape.wiki/w/Saradomin_brew?oldid=15322175: heals and boosts Defence from
  // BASE levels; drains the other four from each one's CURRENT level.
  ...doseChainByStep(6685, 2, 229, 'potion', 3, () => [
    { op: 'overheal_formula', scaleStat: 'hitpoints', percent: 0.15, flat: 2 },
    { op: 'boost_formula', stat: 'defence', scaleStat: 'defence', percent: 0.2, flat: 2 },
    { op: 'drain_formula', stat: 'attack', percent: 0.1, flat: 2 },
    { op: 'drain_formula', stat: 'strength', percent: 0.1, flat: 2 },
    { op: 'drain_formula', stat: 'magic', percent: 0.1, flat: 2 },
    { op: 'drain_formula', stat: 'ranged', percent: 0.1, flat: 2 },
  ]),

  ...doseChainByStep(12695, 2, 229, 'potion', 3, superCombatEffects),

  // Divine super combat: the super combat boost, 10 Hitpoints, and no decay of the three boosted
  // skills for five minutes (https://oldschool.runescape.wiki/w/Divine_potion?oldid=15203520).
  ...withMinHpToUse(
    doseChain([23685, 23688, 23691, 23694], 229, 'potion', 3, () => [
      ...superCombatEffects(),
      { op: 'self_damage', amount: 10 },
      {
        op: 'divine_decay_lock',
        stats: ['attack', 'strength', 'defence'],
        durationTicks: DIVINE_POTION_DURATION_TICKS,
      },
    ]),
    11,
  ),

  // Ranging potion: floor(Ranged * 0.1) + 4 (https://oldschool.runescape.wiki/w/Ranging_potion).
  ...doseChain([2444, 169, 171, 173], 229, 'potion', 3, rangingEffects),

  // Divine ranging potion: the ranging boost, 10 Hitpoints, and no Ranged decay for five minutes;
  // needs more than 10 Hitpoints to drink (https://oldschool.runescape.wiki/w/Divine_ranging_potion).
  ...withMinHpToUse(
    doseChain([23733, 23736, 23739, 23742], 229, 'potion', 3, () => [
      ...rangingEffects(),
      { op: 'self_damage', amount: 10 },
      { op: 'divine_decay_lock', stats: ['ranged'], durationTicks: DIVINE_POTION_DURATION_TICKS },
    ]),
    11,
  ),

  // Overload (+): Chambers of Xeric potion (cache IDs 20996..20993 for 4..1 doses).
  // - Boost formula floor(base * 0.16) + 6, 5-minute duration (500 ticks), 15s (25 ticks) reboost,
  //   5×10 HP self-damage, and 50 HP expiry heal: https://oldschool.runescape.wiki/w/Overload_(+)?oldid=15188137
  // - 51 HP minimum to drink: https://oldschool.runescape.wiki/w/Overload_(Nightmare_Zone)?oldid=15184317
  // - 2-tick hit spacing: corroborated by https://oldschool.runescape.wiki/w/Blighted_overload?oldid=15288134
  //   ("every 2 ticks") and user-verified in-game for Overload (+).
  ...withMinHpToUse(
    doseChain([20996, 20995, 20994, 20993], 229, 'potion', 3, () => [
      {
        op: 'overload',
        percent: 0.16,
        flat: 6,
        durationTicks: OVERLOAD_DURATION_TICKS,
        pulseIntervalTicks: OVERLOAD_REBOOST_INTERVAL_TICKS,
        selfDamageHits: OVERLOAD_SELF_DAMAGE_HITS,
        selfDamagePerHit: OVERLOAD_SELF_DAMAGE_PER_HIT,
        selfDamageIntervalTicks: OVERLOAD_SELF_DAMAGE_INTERVAL_TICKS,
        expiryHeal: OVERLOAD_EXPIRY_HEAL,
      },
    ]),
    51,
  ),

  // The other strong Chambers of Xeric potions. Ids (4..1 doses) are each page's infobox, matching
  // RuneLite gameval `ItemID.RAIDS_VIAL_*_STRONG_4.._1` at e521e5a965e291ccaffd8be0439ed25dea3cf0d9.
  //
  // Revitalisation (+) (20960..20957): restores each drained stat and Prayer by 11 + 30% of its base
  // level, not Hitpoints (https://oldschool.runescape.wiki/w/Revitalisation_(%2B)?oldid=15188129;
  // https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Potions?oldid=15366366 "except for hitpoints").
  ...gourdDoseChain([20960, 20959, 20958, 20957], () => [
    { op: 'restore_all_stats', formula: 'revitalisation_plus' },
    { op: 'restore_prayer_formula', formula: 'revitalisation_plus' },
  ]),

  // Prayer enhance (+) (20972..20969): see `prayerEnhanceSchedule` for the restore formula and the
  // 290 s / 275 s duration notes. A dose drunk while one is running restarts it from the new dose
  // (RuneLite `TimersAndBuffsPlugin` restarts its timer on every drink); the page does not say.
  ...gourdDoseChain([20972, 20971, 20970, 20969], () => [{ op: 'prayer_enhance' }]),

  // Xeric's aid (+) (20984..20981): heals floor(15% HP) + 5 above max, boosts Defence floor(20%) + 5,
  // and lowers Attack, Strength, Magic and Ranged by floor(10%) + 4
  // (https://oldschool.runescape.wiki/w/Xeric%27s_aid_(%2B)?oldid=15188135). The page does not say
  // which level the drains scale from; like the Saradomin brew above they use the CURRENT level,
  // as RuneLite's `SaradominBrew(0.15, 0.2, 0.1, 5, 4)` for these ids does (`BoostedStatBoost`).
  ...gourdDoseChain([20984, 20983, 20982, 20981], () => [
    { op: 'overheal_formula', scaleStat: 'hitpoints', percent: 0.15, flat: 5 },
    { op: 'boost_formula', stat: 'defence', scaleStat: 'defence', percent: 0.2, flat: 5 },
    { op: 'drain_formula', stat: 'attack', percent: 0.1, flat: 4 },
    { op: 'drain_formula', stat: 'strength', percent: 0.1, flat: 4 },
    { op: 'drain_formula', stat: 'magic', percent: 0.1, flat: 4 },
    { op: 'drain_formula', stat: 'ranged', percent: 0.1, flat: 4 },
  ]),

  // https://oldschool.runescape.wiki/w/Forgotten_brew?oldid=15191164: Magic and Prayer from BASE
  // levels; Attack, Strength and Defence drained from each one's CURRENT level.
  ...doseChainByStep(27629, 3, 229, 'potion', 3, () => [
    { op: 'boost_formula', stat: 'magic', scaleStat: 'magic', percent: 0.08, flat: 3 },
    { op: 'restore_prayer_formula', formula: 'forgotten_brew' },
    { op: 'drain_formula', stat: 'attack', percent: 0.1, flat: 2 },
    { op: 'drain_formula', stat: 'strength', percent: 0.1, flat: 2 },
    { op: 'drain_formula', stat: 'defence', percent: 0.1, flat: 2 },
  ]),

  ...doseChainByStep(4417, 2, 1980, 'potion', 3, () => [
    { op: 'overheal', amount: 5 },
    { op: 'restore_run', amount: 500 },
    { op: 'reduce_poison', amount: 1 },
  ]),

  // Poison and venom immunity share one counter, one step per 18 s, that blocks venom only below -38
  // (RuneLite TimersAndBuffsPlugin `VENOM_VALUE_CUTOFF`; see `core/poison.ts`). So `immunitySteps`
  // = poison immunity / 18 s, and venom immunity = (steps - 38) * 18 s, from each item's wiki page:
  // - Sanfew serum (/w/Sanfew_serum): 6 min poison -> 20.
  // - Antidote++ (/w/Antidote%2B%2B): 12 min poison, venom 18-36 s -> 40.
  // - Anti-venom (/w/Anti-venom): 12 min poison, venom 36-54 s -> 41 (three venom steps; 12.3 min).
  // - Anti-venom+ (/w/Anti-venom%2B): 15 min poison, venom ~3.6 min -> 50.
  // - Extended anti-venom+ (/w/Extended_anti-venom%2B): 17.7 min poison, venom ~6.3 min -> 59.
  // Antipoisons only convert venom to poison; anti-venoms cure it (https://oldschool.runescape.wiki/w/Venom).
  ...doseChainByStep(5952, 2, 229, 'potion', 3, () => [{ op: 'cure_poison', immunitySteps: 40 }]),
  ...doseChainByStep(12905, 2, 229, 'potion', 3, () => [{ op: 'cure_venom', immunitySteps: 41 }]),
  ...doseChainByStep(12913, 2, 229, 'potion', 3, () => [{ op: 'cure_venom', immunitySteps: 50 }]),
  ...doseChainByStep(29824, 3, 229, 'potion', 3, () => [{ op: 'cure_venom', immunitySteps: 59 }]),

  // https://oldschool.runescape.wiki/w/Extended_stamina_potion: 40% energy and four minutes per dose.
  ...doseChainByStep(31638, 3, 229, 'potion', 3, () => [
    { op: 'restore_run', amount: 4000 },
    { op: 'apply_timed_effect', effectType: 'stamina', durationTicks: 400 },
  ]),

  ...doseChainByStep(31614, 3, 229, 'potion', 3, () => [{ op: 'restore_run', amount: 3900 }]),

  // Surge potion: 25% special attack energy per dose (/w/Surge_potion). RuneLite gameval ItemID
  // _4DOSESURGE..._1DOSESURGE; the noted doses sit one id above each.
  // Every drink shows vfx_surge_potion_01 on the player (weapon sweep capture, ticks 541 and 1036).
  ...withPlayerGraphic(
    doseChainByStep(30875, 3, 229, 'potion', 3, () => [{ op: 'surge', percent: 25 }]),
    3232,
  ),

  // Prayer potion: RuneLite gameval ItemID _4DOSEPRAYERRESTORE (2434) then _3.._1DOSEPRAYERRESTORE.
  ...doseChain([2434, 139, 141, 143], 229, 'potion', 3, () => [
    { op: 'restore_prayer_formula', formula: 'prayer_potion' },
  ]),

  // Snowy knight mix — a hunter's mix, which shares the potion cooldown and adds no eating or
  // attack delay (wiki, Hunter's mix). 8 hitpoints per dose, hotfixed down from 15 on
  // 21 March 2024; two doses, (2) 29183 -> (1) 29201.
  29183: {
    track: 'potion',
    delayTicks: 3,
    consume: { type: 'replace', withId: 29201 },
    effects: [{ op: 'heal', amount: 8 }],
  },
  29201: {
    track: 'potion',
    delayTicks: 3,
    consume: { type: 'remove' },
    effects: [{ op: 'heal', amount: 8 }],
  },

  229: {
    track: 'potion',
    delayTicks: 0,
    consume: { type: 'none' },
    effects: [],
  },

  // "Each use of this orb will reduce a player's health by 10 hitpoints down to a minimum of 1
  // hitpoint and cannot kill the player, similar to a dwarven rock cake" (wiki, Locator orb).
  //
  // NO track and NO delay, which is the whole point of both items: they are inventory options
  // ("Feel" / "Guzzle"), not food, so they take no consume cooldown and add no attack delay, and
  // a player drops to 1 HP by clicking once EVERY tick. Putting them on the food track let one
  // use per 3 ticks through and silently delayed the next attack by 3. The one-per-tick limit
  // is enforced in `applyItemOp`, not here.
  // Neither plays an animation or a spotanim.
  22081: {
    consume: { type: 'none' },
    effects: [{ op: 'self_damage', amount: 10 }],
  },

  7510: {
    consume: { type: 'none' },
    effects: [{ op: 'self_damage', amount: 1 }],
    minHpToUse: 3,
  },
} as const;

// https://oldschool.runescape.wiki/w/Dwarven_rock_cake?oldid=15341177#Hitpoint_depletion
const ROCK_CAKE_GUZZLE: ItemActionDef = {
  consume: { type: 'none' },
  effects: [{ op: 'self_damage_formula', percent: 0.1, flat: 1 }],
};

export function getItemAction(itemId: number, option: ItemActionOption = 'default'): ItemActionDef | undefined {
  switch (option) {
    case 'default':
      return ITEM_ACTIONS[itemId];
    case 'guzzle':
      return itemId === 7510 ? ROCK_CAKE_GUZZLE : undefined;
    default: {
      const exhaustive: never = option;
      return exhaustive;
    }
  }
}

/**
 * Effect ops that represent a persistent buff (stat boost, timed effect).
 * New effect ops with lasting benefits should be added here.
 */
const PREPOT_EFFECT_OPS: ReadonlySet<EffectOp['op']> = new Set([
  'boost_formula',
  'divine_decay_lock',
  'saturated_heart',
  'apply_timed_effect',
  'prayer_enhance',
  'overload',
  'cure_poison',
  'cure_venom',
]);

export function getPrepotEffects(effects: readonly EffectOp[]): EffectOp[] {
  return effects.flatMap((effect) => {
    if (!PREPOT_EFFECT_OPS.has(effect.op)) return [];
    return [effect.op === 'overload' ? { ...effect, selfDamageHits: 0 } : effect];
  });
}

export function isPrepottable(def: ItemActionDef): boolean {
  return def.effects.some((effect) => PREPOT_EFFECT_OPS.has(effect.op));
}
