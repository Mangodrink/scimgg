import { describe, expect, it } from 'vitest';
import { canCastSpell } from '../../core/combat/runeAvailability';
import { getDefaultLoadout } from '../../hooks/encounterLoadoutStorage';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { describeWeaponVerificationGaps } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { EQUIPMENT_PRESETS } from '../playerPresets';

// The General Graardor sets follow the Solo tabs of
// https://oldschool.runescape.wiki/w/General_Graardor/Strategies?oldid=15402176 (see playerPresets.ts).
const presets = EQUIPMENT_PRESETS.bandos;
const REAL_KEYS = ['bowfa', 'fang', 'shadow'] as const;

const KODAI_WAND = 21006;
const SUPER_RESTORE = 3024;
const SARADOMIN_BREW = 6685;
const ANGLERFISH = 13441;
const KARAMBWAN = 3144;
const RUNE_POUCH = 12791;
const DIVINE_RUNE_POUCH = 27281;

const idsOf = (key: (typeof REAL_KEYS)[number]) => presets[key].inventory.map((item) => item?.id ?? null);
const count = (ids: readonly (number | null)[], id: number | null) => ids.filter((x) => x === id).length;

describe('General Graardor loadouts', () => {
  it('offers the Solo Ranged set first, so it is the default, then melee and magic, then the fallback', () => {
    expect(Object.keys(presets)).toEqual([...REAL_KEYS, 'naked']);
    expect(presets.naked.isFallback).toBe(true);
    expect(getDefaultLoadout('bandos').equipment).toEqual(presets.bowfa.equipment);
    expect(getDefaultLoadout('bandos').inventory).toEqual(presets.bowfa.inventory);
  });

  it.each(REAL_KEYS)('%s has cataloged items, verified weapons, fits 28 slots and is usable at 99', (key) => {
    const preset = presets[key];
    expect(preset.inventory).toHaveLength(28);
    for (const [slot, id] of Object.entries(preset.equipment)) {
      expect(findEquipmentCatalogItem(id as number), `equipment ${slot} (${id})`).toBeDefined();
    }
    for (const item of preset.inventory) {
      if (item) expect(findInventoryItem(item.id) ?? findEquipmentCatalogItem(item.id), `${item.id}`).toBeDefined();
    }
    const ammo = preset.supplies?.equippedAmmo;
    if (ammo) expect(findEquipmentCatalogItem(ammo.id), `ammo ${ammo.id}`).toBeDefined();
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

  it.each(REAL_KEYS)('%s carries the Kodai wand top-left and the runes to Blood Barrage the sergeants', (key) => {
    const preset = presets[key];
    expect(preset.inventory[0]).toEqual({ id: KODAI_WAND });
    expect(preset.supplies?.spellbook).toBe('ancient');
    const context = {
      equipment: { ...preset.equipment, weapon: KODAI_WAND },
      inventory: preset.inventory,
      runePouch: preset.supplies?.runePouch ?? null,
      magicLevel: 99,
    };
    expect(canCastSpell('Blood Barrage', context)).toBe(true);
    expect(preset.inventory[27]?.id).toBe(key === 'fang' ? RUNE_POUCH : DIVINE_RUNE_POUCH);
  });
});

describe('Solo Ranged, Max (Bow of Faerdhinen)', () => {
  const preset = presets.bowfa;
  const ids = idsOf('bowfa');

  it('wears the bow in full crystal armour and autocasts Blood Barrage from the Kodai wand', () => {
    expect(preset.equipment.weapon).toBe(25865);
    expect(preset.equipment.shield).toBeUndefined();
    expect(preset.supplies?.equippedAmmo).toEqual({ id: 20232 }); // War blessing
    expect(preset.supplies?.blowpipe).toEqual({ id: 11230 });
    expect(preset.supplies?.selectedSpell).toBe('Blood Barrage');
  });

  it('zig-zags the magic switch through slots 1 and 5, keeps the blowpipe in column 4 and fills every slot', () => {
    expect([ids[0], ids[4]]).toEqual([KODAI_WAND, 12002]); // Kodai wand, Occult necklace
    expect(ids[3]).toBe(12926); // Toxic blowpipe
    expect([ids[1], ids[2], ids[5]]).toEqual([23733, 23733, 12625]); // Divine ranging x2, Stamina
    expect(ids).not.toContain(null);
    expect(ids.flatMap((id, slot) => (id === SUPER_RESTORE ? [slot] : []))).toEqual([
      6, 7, 10, 11, 14, 15, 18, 19, 22, 23,
    ]);
    expect(ids.flatMap((id, slot) => (id === SARADOMIN_BREW ? [slot] : []))).toEqual([8, 9, 12, 13]);
    expect(count(ids, KARAMBWAN)).toBe(7);
  });
});

describe("Solo Melee, Max (Osmumten's fang)", () => {
  const preset = presets.fang;
  const ids = idsOf('fang');

  it('wears the fang with an Elysian spirit shield and a ranged body', () => {
    expect(preset.equipment.weapon).toBe(26219);
    expect(preset.equipment.shield).toBe(12817);
    expect(preset.equipment.body).toBe(27238); // Masori body (f), the choice when not flicking
    expect(preset.equipment.amulet).toBe(24780); // Amulet of blood fury
    expect(preset.supplies?.runePouch?.kind).toBe('standard');
  });

  it('keeps one free slot at the zig-zag stop after the magic switch, where the godsword drops the shield', () => {
    expect([ids[0], ids[4]]).toEqual([KODAI_WAND, 26243]); // Kodai wand, Virtus robe top
    expect(ids.indexOf(null)).toBe(1);
    expect(count(ids, null)).toBe(1);
    expect(ids[5]).toBe(11806); // Saradomin godsword, two-handed
    expect(ids.flatMap((id, slot) => (id === 12695 ? [slot] : []))).toEqual([2, 3, 6]); // Super combat x3
    expect(ids.flatMap((id, slot) => (id === SUPER_RESTORE ? [slot] : []))).toEqual([7, 10, 11, 14, 15]);
    expect(ids.flatMap((id, slot) => (id === SARADOMIN_BREW ? [slot] : []))).toEqual([8, 9, 12, 13, 16, 17, 20, 21]);
    expect(count(ids, ANGLERFISH)).toBe(7);
  });
});

describe("Solo Magic, Max (Tumeken's shadow)", () => {
  const preset = presets.shadow;
  const ids = idsOf('shadow');

  it('wears the Shadow in Ancestral and autocasts Ice Barrage from the Kodai wand', () => {
    expect(preset.equipment.weapon).toBe(27275);
    expect(preset.equipment.shield).toBeUndefined();
    expect(preset.supplies?.selectedSpell).toBe('Ice Barrage');
    const context = {
      equipment: { ...preset.equipment, weapon: KODAI_WAND },
      inventory: preset.inventory,
      runePouch: preset.supplies?.runePouch ?? null,
      magicLevel: 99,
    };
    expect(canCastSpell('Ice Barrage', context)).toBe(true);
  });

  it('puts the restores in columns 3-4, the food in columns 1-2 and the heart and pouch bottom-right', () => {
    expect(ids[1]).toBe(12625); // Stamina potion(4)
    expect(ids.slice(26)).toEqual([27641, DIVINE_RUNE_POUCH]); // Saturated heart, Divine rune pouch
    expect(ids).not.toContain(null);
    expect(count(ids, SUPER_RESTORE)).toBe(14);
    expect(ids.flatMap((id, slot) => (id === SARADOMIN_BREW ? [slot] : []))).toEqual([4, 5]);
    expect(ids.flatMap((id, slot) => (id === ANGLERFISH ? [slot] : []))).toEqual([8, 9, 12, 13, 16, 17, 20, 21]);
  });
});
