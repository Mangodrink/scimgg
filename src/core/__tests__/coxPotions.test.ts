import { describe, expect, it } from 'vitest';
import { selectInfoboxes } from '../../components/InfoBox/selectInfoboxes';
import { INFOBOX_ITEM_IDS } from '../../data/infoboxItemIds';
import { findInventoryItem } from '../../data/inventoryItemCatalog';
import { getPrepotEffects, ITEM_ACTIONS } from '../../data/itemEffects';
import { prayerEnhanceSchedule } from '../../data/prayerRestoration';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import { createStatsFromBaseLevels, type PlayerStats } from '../../types/playerState';
import type { Coordinate } from '../../types/simulation';
import { applyEffects, type ItemActionModifiers } from '../itemActions';
import { SimulationEngine } from '../SimulationEngine';

// The strong Chambers of Xeric potions besides the overload (`overloadPotion.test.ts`). Formulas:
// https://oldschool.runescape.wiki/w/Revitalisation_(%2B)?oldid=15188129,
// https://oldschool.runescape.wiki/w/Prayer_enhance_(%2B)?oldid=15267305 and
// https://oldschool.runescape.wiki/w/Xeric%27s_aid_(%2B)?oldid=15188135.

const PLAYER_START: Coordinate = [31, 37];
const REVITALISATION = [20960, 20959, 20958, 20957] as const;
const PRAYER_ENHANCE = [20972, 20971, 20970, 20969] as const;
const XERICS_AID = [20984, 20983, 20982, 20981] as const;
const HOLY_WRENCH = 6714;

function levels(overrides: Partial<Record<keyof PlayerStats, number>> = {}): PlayerStats {
  return createStatsFromBaseLevels({
    attack: 99,
    strength: 99,
    defence: 99,
    ranged: 99,
    magic: 99,
    prayer: 99,
    hitpoints: 99,
    agility: 99,
    ...overrides,
  });
}

function createEngine(itemId: number, stats: PlayerStats = levels()): SimulationEngine {
  const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: PLAYER_START });
  engine.setMechanicsConfig({
    yamaMageRange: false,
    waves: false,
    fireballs: false,
    voidFlares: false,
    infiniteHealth: true,
    // The gourd breaks on its own; keep the vial smasher out of the way so that is what is tested.
    vialSmasher: false,
  });
  engine.setPlayerStats(stats);
  engine.setInventory([{ id: itemId }]);
  return engine;
}

function drinkSlot(engine: SimulationEngine, slot = 0): void {
  engine.queueItemAction(slot);
  engine.advanceTick(engine.getState().playerPosition);
}

function advanceTicks(engine: SimulationEngine, count: number): void {
  for (let tick = 0; tick < count; tick++) engine.advanceTick(engine.getState().playerPosition);
}

/** One dose's effects on these levels, with prayer points at the current Prayer level. */
function drink(itemId: number, stats: PlayerStats, playerHP: number, modifiers?: ItemActionModifiers) {
  const engine = createEngine(itemId, stats);
  return applyEffects(
    ITEM_ACTIONS[itemId].effects,
    {
      playerHP,
      maxHP: stats.hitpoints.max,
      stats,
      poisonState: { poisonVarp: 0, poisonTickCounter: 30, startedTick: null },
      prayerState: { ...engine.prayerState, points: stats.prayer.current, maxPoints: stats.prayer.max },
      runEnergy: engine.runEnergy,
      specialAttack: engine.specialAttack,
      combatTimers: engine.combatTimers,
      cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
      activeEffects: [],
      currentTick: 0,
    },
    modifiers,
  );
}

describe('Chambers of Xeric potions', () => {
  it.each([
    ['Revitalisation (+)', REVITALISATION],
    ['Prayer enhance (+)', PRAYER_ENHANCE],
    ["Xeric's aid (+)", XERICS_AID],
  ] as const)('names every %s dose and breaks the gourd on the last one', (name, ids) => {
    ids.forEach((id, index) => {
      expect(findInventoryItem(id)).toMatchObject({ name: `${name}(${4 - index})`, category: 'potions' });
    });

    const engine = createEngine(ids[0]);
    for (const [dose, id] of ids.entries()) {
      expect(engine.inventory[0]).toEqual({ id });
      drinkSlot(engine);
      if (dose < ids.length - 1) advanceTicks(engine, 2);
    }
    expect(engine.inventory[0]).toBeNull();
  });

  describe('Revitalisation (+)', () => {
    it('restores each drained stat by 11 + 30% of its base, capped at base, and not Hitpoints', () => {
      const stats = levels({ attack: 80, ranged: 60 });
      stats.attack.current = 40; // 80 base: +35 -> 75
      stats.strength.current = 90; // 99 base: +40, capped at 99
      stats.ranged.current = 10; // 60 base: +29 -> 39
      stats.magic.current = 105; // boosted: left alone
      stats.prayer.current = 20;

      const result = drink(REVITALISATION[0], stats, 50);

      expect(result.stats.attack.current).toBe(75);
      expect(result.stats.strength.current).toBe(99);
      expect(result.stats.ranged.current).toBe(39);
      expect(result.stats.magic.current).toBe(105);
      expect(result.playerHP).toBe(50);
      expect(result.prayerState.points).toBe(60); // 20 + floor(99 * 0.3) + 11
    });

    it('restores Prayer by the same amount with or without a holy wrench', () => {
      const stats = levels({ prayer: 70 });
      stats.prayer.current = 0;
      expect(drink(REVITALISATION[0], stats, 99).prayerState.points).toBe(32);
      expect(drink(REVITALISATION[0], stats, 99, { enhancedPrayerRestoration: true }).prayerState.points).toBe(32);

      const engine = createEngine(REVITALISATION[0], levels({ prayer: 70 }));
      engine.setInventory([{ id: REVITALISATION[0] }, { id: HOLY_WRENCH }]);
      engine.prayerState.points = 0;
      engine.stats.prayer.current = 0;
      drinkSlot(engine);
      expect(engine.prayerState.points).toBe(32);
    });
  });

  describe("Xeric's aid (+)", () => {
    it('heals 15% + 5 above max and boosts Defence 20% + 5, both from base levels', () => {
      const stats = levels({ hitpoints: 90 });
      const first = drink(XERICS_AID[0], stats, 90);
      expect(first.playerHP).toBe(108); // floor(13.5) + 5 = 18 over 90
      expect(first.stats.defence.current).toBe(123); // floor(19.8) + 5 = 24

      // A second dose heals to the same cap and boosts from base, not from the boosted level.
      const second = drink(XERICS_AID[1], first.stats, first.playerHP);
      expect(second.playerHP).toBe(108);
      expect(second.stats.defence.current).toBe(123);
    });

    it('lowers Attack, Strength, Magic and Ranged by 10% + 4 of each current level', () => {
      const stats = levels({ magic: 80 });
      stats.attack.current = 118; // boosted: floor(11.8) + 4 = 15
      stats.strength.current = 50; // drained: floor(5) + 4 = 9
      stats.magic.current = 80; // floor(8) + 4 = 12

      const result = drink(XERICS_AID[0], stats, 99);

      expect(result.stats.attack.current).toBe(103);
      expect(result.stats.strength.current).toBe(41);
      expect(result.stats.magic.current).toBe(68);
      expect(result.stats.ranged.current).toBe(86); // 99 - (9 + 4)
      expect(result.stats.prayer.current).toBe(99);
    });

    it.each([1, 2, 3, 4])('never lowers a skill at %i below 1', (current) => {
      const stats = levels();
      stats.attack.current = current; // floor(10%) + 4 = 4 levels

      expect(drink(XERICS_AID[0], stats, 99).stats.attack.current).toBe(1);
    });

    it('prepots like a Saradomin brew: the Defence boost alone', () => {
      expect(getPrepotEffects(ITEM_ACTIONS[XERICS_AID[0]].effects)).toEqual([
        { op: 'boost_formula', stat: 'defence', scaleStat: 'defence', percent: 0.2, flat: 5 },
      ]);
    });
  });

  describe('Prayer enhance (+)', () => {
    // The page's "Restoration rate per level" and "Total restoration per level" tables.
    it.each([
      [1, 31, 16],
      [5, 33, 15],
      [9, 35, 14],
      [15, 38, 13],
      [21, 41, 12],
      [29, 45, 11],
      [39, 50, 10],
      [49, 55, 9],
      [50, 56, 8],
      [63, 62, 8],
      [64, 63, 7],
      [81, 71, 7],
      [82, 72, 6],
      [99, 80, 6],
    ])('at %i Prayer restores %i points, one every %i ticks', (level, restores, intervalTicks) => {
      expect(prayerEnhanceSchedule(level)).toEqual({ restores, intervalTicks });
    });

    it('restores one point every 6 ticks at 99 Prayer, 80 in all, and then ends', () => {
      const engine = createEngine(PRAYER_ENHANCE[0]);
      engine.prayerState.points = 0;
      engine.stats.prayer.current = 0;

      drinkSlot(engine);
      expect(engine.getState().prayerEnhanceTicksRemaining).toBe(480);
      expect(selectInfoboxes(engine.getState()).find((box) => box.id === 'prayer-enhance-plus')).toMatchObject({
        itemId: INFOBOX_ITEM_IDS.prayerEnhancePlus,
        ticksRemaining: 480,
      });

      advanceTicks(engine, 5);
      expect(engine.prayerState.points).toBe(0);
      advanceTicks(engine, 1);
      expect(engine.prayerState.points).toBe(1);

      advanceTicks(engine, 473);
      expect(engine.prayerState.points).toBe(79);
      expect(engine.getState().prayerEnhanceTicksRemaining).toBe(1);
      advanceTicks(engine, 1);
      expect(engine.prayerState.points).toBe(80);
      expect(engine.getState().prayerEnhanceTicksRemaining).toBeUndefined();
      expect(selectInfoboxes(engine.getState()).some((box) => box.id === 'prayer-enhance-plus')).toBe(false);

      advanceTicks(engine, 60);
      expect(engine.prayerState.points).toBe(80);
    });

    it('scales from base Prayer and stops at the Prayer level', () => {
      const engine = createEngine(PRAYER_ENHANCE[0], levels({ prayer: 70 }));
      engine.prayerState.points = 0;
      engine.stats.prayer.current = 0;

      drinkSlot(engine);
      expect(engine.getState().prayerEnhanceTicksRemaining).toBe(66 * 7);
      advanceTicks(engine, 66 * 7);
      expect(engine.prayerState.points).toBe(66);

      engine.prayerState.points = 69;
      engine.stats.prayer.current = 69;
      engine.setInventory([{ id: PRAYER_ENHANCE[1] }]);
      drinkSlot(engine);
      advanceTicks(engine, 14);
      expect(engine.prayerState.points).toBe(70);
    });

    it('restarts from a dose drunk while one is running instead of stacking', () => {
      const engine = createEngine(PRAYER_ENHANCE[0]);
      engine.setInventory([{ id: PRAYER_ENHANCE[0] }, { id: PRAYER_ENHANCE[0] }]);
      engine.prayerState.points = 0;
      engine.stats.prayer.current = 0;

      drinkSlot(engine, 0);
      advanceTicks(engine, 4);
      drinkSlot(engine, 1);
      expect(engine.getState().prayerEnhanceTicksRemaining).toBe(480);

      // The first dose's restore would have landed one tick later; the restarted one lands 6 ticks on.
      advanceTicks(engine, 5);
      expect(engine.prayerState.points).toBe(0);
      advanceTicks(engine, 1);
      expect(engine.prayerState.points).toBe(1);
    });

    it('prepots the timed effect', () => {
      expect(getPrepotEffects(ITEM_ACTIONS[PRAYER_ENHANCE[0]].effects)).toEqual([{ op: 'prayer_enhance' }]);
    });
  });
});
