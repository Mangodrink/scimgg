import { describe, expect, it } from 'vitest';
import { getSpecialAttackDef } from '../../core/combat/player/specialAttacks/registry';
import { canCastSpell } from '../../core/combat/runeAvailability';
import { getDefaultLoadout } from '../../hooks/encounterLoadoutStorage';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { describeWeaponVerificationGaps } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { exportInventorySetup, importInventorySetup } from '../inventorySetupIO';
import { HALIBUT_ITEM_ID } from '../itemIds';
import { EQUIPMENT_PRESETS } from '../playerPresets';
import { RUNE } from '../spellRunes';

const TWISTED_BOW = 20997;
const WEBWEAVER_BOW = 27655;
const ASCENSION_CROSSBOWS = 34681;
const ANGLERFISH = 13441;
const KARAMBWAN = 3144;
const SUPER_RESTORE = 3024;
const RING_OF_SHADOWS = 28327;
const DIVINE_RUNE_POUCH = 27281;

const presets = EQUIPMENT_PRESETS.leviathan;
const REAL_KEYS = ['max_tbow', 'max_tbow_ascension'] as const;

function loadoutOf(key: (typeof REAL_KEYS)[number]) {
  const { equipment, inventory, supplies } = presets[key];
  if (!supplies) throw new Error(`${key} has no supplies`);
  return { equipment, inventory, supplies };
}

describe('Leviathan loadouts', () => {
  it('offers the Wiki set first, so it is the default, then the contributed set, then the fallback', () => {
    expect(Object.keys(presets)).toEqual([...REAL_KEYS, 'naked']);
    expect(presets.naked.isFallback).toBe(true);
    expect(getDefaultLoadout('leviathan').equipment).toEqual(presets.max_tbow.equipment);
    expect(getDefaultLoadout('leviathan').inventory).toEqual(presets.max_tbow.inventory);
  });

  it.each(REAL_KEYS)('%s has cataloged items, verified weapons, fits 28 slots and is usable at 99', (key) => {
    const preset = presets[key];
    expect(preset.inventory).toHaveLength(28);
    expect(preset.equipment.weapon).toBe(TWISTED_BOW);
    expect(preset.equipment.shield).toBeUndefined();
    for (const [slot, id] of Object.entries(preset.equipment)) {
      expect(findEquipmentCatalogItem(id as number), `equipment ${slot} (${id})`).toBeDefined();
    }
    for (const item of preset.inventory) {
      if (item) expect(findInventoryItem(item.id) ?? findEquipmentCatalogItem(item.id), `${item.id}`).toBeDefined();
    }
    for (const supply of [preset.supplies?.equippedAmmo, preset.supplies?.quiverAmmo]) {
      if (supply) expect(findEquipmentCatalogItem(supply.id), `ammo ${supply.id}`).toBeDefined();
    }
    const weapons = [preset.equipment.weapon, ...preset.inventory.map((item) => item?.id)].filter(
      (id): id is number => id !== undefined && findEquipmentCatalogItem(id)?.slot === 'weapon',
    );
    for (const weapon of weapons) {
      expect(describeWeaponVerificationGaps(weapon), `weapon ${weapon}`).not.toContain('Attacks as if unarmed.');
    }
    for (const [stat, required] of Object.entries(preset.requirements ?? {})) {
      expect(required, `requires ${required} ${stat}`).toBeLessThanOrEqual(99);
    }
  });

  it.each(REAL_KEYS)('%s casts Shadow Rush, carries two Swarms for the enrage, and can teleport out', (key) => {
    const preset = presets[key];
    expect(preset.supplies?.spellbook).toBe('ancient');
    expect(preset.supplies?.selectedSpell).toBeNull();
    expect(preset.inventory[27]).toEqual({ id: DIVINE_RUNE_POUCH });
    expect(
      canCastSpell('Shadow Rush', {
        equipment: preset.equipment,
        inventory: preset.inventory,
        runePouch: preset.supplies?.runePouch ?? null,
        magicLevel: 99,
      }),
    ).toBe(true);
    expect(preset.inventory).toContainEqual({ id: WEBWEAVER_BOW });
    expect(getSpecialAttackDef(WEBWEAVER_BOW)?.energyCost).toBe(50);
    expect(preset.inventory).toContainEqual({ id: RING_OF_SHADOWS });
  });
});

describe('Leviathan Wiki set, Max (Twisted bow)', () => {
  const preset = presets.max_tbow;
  const ids = preset.inventory.map((item) => item?.id ?? null);

  it('wears the Range tab’s first choices with Seeking dragon arrows, and carries the Wiki rune pouch', () => {
    expect(preset.name).toBe('Max (Twisted bow)');
    expect(preset.equipment).toEqual({
      head: 27235, // Masori mask (f)
      cape: 28951, // Dizana's quiver
      amulet: 33639, // Necklace of rupture
      weapon: TWISTED_BOW,
      body: 27238, // Masori body (f)
      legs: 27241, // Masori chaps (f)
      hands: 26235, // Zaryte vambraces
      boots: 31097, // Avernic treads (max)
      ring: 28310, // Venator ring
    });
    expect(preset.supplies).toEqual({
      equippedAmmo: { id: 33595 },
      quiverAmmo: null,
      runePouch: {
        kind: 'divine',
        slots: [{ id: RUNE.death }, { id: RUNE.chaos }, { id: RUNE.soul }, { id: RUNE.air }],
      },
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'ancient',
    });
  });

  it('zig-zags the elite Void switch through slots 1, 5, 2 and 6, with the special in the next row', () => {
    // Void ranger helm, Elite void top, Elite void robe, Void knight gloves, in click order.
    expect([ids[0], ids[4], ids[1], ids[5]]).toEqual([11664, 13072, 13073, 8842]);
    expect(ids[8]).toBe(WEBWEAVER_BOW);
  });

  it('puts boosts first, restores in column 4, each karambwan under an Anglerfish, and utilities bottom-right', () => {
    expect([ids[2], ids[3], ids[6]]).toEqual([22461, 22461, 31638]); // Bastion ×2, Extended stamina
    expect(ids.flatMap((id, slot) => (id === SUPER_RESTORE ? [slot] : []))).toEqual([7, 10, 11]);
    expect(ids.filter((id) => id === ANGLERFISH)).toHaveLength(10);
    expect(ids.filter((id) => id === KARAMBWAN)).toHaveLength(4);
    ids.forEach((id, slot) => {
      if (id === KARAMBWAN) expect(ids[slot - 4], `karambwan at ${slot}`).toBe(ANGLERFISH);
    });
    // The free slot is the Awakener's orb's, which the catalog lacks.
    expect(ids.slice(25)).toEqual([null, RING_OF_SHADOWS, DIVINE_RUNE_POUCH]);
    expect(ids.filter((id) => id === null)).toHaveLength(1);
  });

  it('round-trips through an Inventory Setups export unchanged', () => {
    const imported = importInventorySetup(exportInventorySetup(preset.name, loadoutOf('max_tbow')));
    if (imported.kind !== 'success') throw new Error(imported.message);
    expect(imported.verificationIssues).toEqual([]);
    expect(imported.unsupportedEquipmentIds).toEqual([]);
    expect(imported.loadout).toEqual(loadoutOf('max_tbow'));
  });
});

/**
 * The contributed set as an Inventory Setups export. The contributor's original string was not kept,
 * so this is the shipped set's own export (`exportInventorySetup`), reformatted; the set is pinned
 * to it so any change to the set is a deliberate change to this export.
 */
const CONTRIBUTED_LEVIATHAN_EXPORT = JSON.stringify({
  setup: {
    inv: [
      { id: 3024 },
      { id: 3024 },
      { id: 3024 },
      { id: 12625 },
      { id: 23733 },
      { id: 27655 },
      { id: 34681 },
      { id: 13441 },
      { id: 13441 },
      { id: 13441 },
      { id: 13441 },
      { id: 13441 },
      { id: 32336 },
      { id: 32336 },
      { id: 32336 },
      { id: 32336 },
      { id: 13441 },
      { id: 13441 },
      { id: 13441 },
      { id: 13441 },
      { id: 32336 },
      { id: 32336 },
      { id: 32336 },
      { id: 32336 },
      null,
      { id: 28327 },
      { id: 13441 },
      { id: 27281 },
    ],
    eq: [
      { id: 27235 },
      { id: 28906 },
      { id: 33639 },
      { id: 20997 },
      { id: 27238 },
      null,
      null,
      { id: 27241 },
      null,
      { id: 26235 },
      { id: 31097 },
      null,
      { id: 28310 },
      { id: 34696, q: 100000 },
    ],
    rp: [
      { id: 562, q: 100000 },
      { id: 560, q: 100000 },
      { id: 566, q: 100000 },
      { id: 556, q: 100000 },
    ],
    qv: [{ id: 33595, q: 100000 }],
    name: 'Max (Twisted bow / Ascension crossbows)',
    hc: '#FFFF0000',
    sb: 1,
  },
  layout: [],
});

describe('Leviathan contributed set, Max (Twisted bow / Ascension crossbows)', () => {
  const preset = presets.max_tbow_ascension;

  it('is its Inventory Setups export slot for slot, and exports back to it', () => {
    const imported = importInventorySetup(CONTRIBUTED_LEVIATHAN_EXPORT);
    if (imported.kind !== 'success') throw new Error(imported.message);
    expect(imported.verificationIssues).toEqual([]);
    expect(imported.unsupportedEquipmentIds).toEqual([]);
    expect(imported.name).toBe(preset.name);
    expect(imported.loadout).toEqual(loadoutOf('max_tbow_ascension'));
    expect(exportInventorySetup(preset.name, loadoutOf('max_tbow_ascension'))).toBe(CONTRIBUTED_LEVIATHAN_EXPORT);
  });

  it('keeps the listed layout: potions and both special weapons first, the orb slot empty, utilities last', () => {
    const ids = preset.inventory.map((item) => item?.id ?? null);
    expect(ids.slice(0, 7)).toEqual([3024, 3024, 3024, 12625, 23733, WEBWEAVER_BOW, ASCENSION_CROSSBOWS]);
    expect(ids.slice(24)).toEqual([null, RING_OF_SHADOWS, ANGLERFISH, DIVINE_RUNE_POUCH]);
    expect(ids.filter((id) => id === ANGLERFISH)).toHaveLength(10);
    expect(ids.filter((id) => id === HALIBUT_ITEM_ID)).toHaveLength(8);
    // Seeking dragon arrows in the max cape's quiver for the bow, diamond bolts worn for the crossbows.
    expect(preset.supplies?.quiverAmmo).toEqual({ id: 33595 });
    expect(preset.supplies?.equippedAmmo).toEqual({ id: 34696 });
  });
});
