import { describe, expect, it } from 'vitest';
import { buildOlmArenaConfig, GREAT_OLM_KIND } from '../../encounters/greatOlm/constants';
import { tileMarkerKey } from '../../types/tileMarkers';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { isVerifiedEquipmentPiece } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { EQUIPMENT_PRESETS } from '../playerPresets';
import { getPresetsForEncounter } from '../tilePackPresets';

const OLM_KEYS = ['max_sang_tbow', 'max_shadow_tbow', 'bowfa_ayak', 'minimum_trident'] as const;
type OlmKey = (typeof OLM_KEYS)[number];

const preset = (key: OlmKey) => EQUIPMENT_PRESETS[GREAT_OLM_KIND][key];

function itemName(id: number): string | undefined {
  return findInventoryItem(id)?.name ?? findEquipmentCatalogItem(id)?.name;
}

function inventoryNames(key: OlmKey, slots: readonly number[]): (string | undefined)[] {
  return slots.map((slot) => {
    const item = preset(key).inventory[slot];
    return item ? itemName(item.id) : undefined;
  });
}

/** Zig-zag click order for a two-row switch: down column 1, across to row 1 of column 2, down again. */
const ZIG_ZAG = [0, 4, 1, 5, 2, 6, 3, 7] as const;
const ROWS_3_4 = ZIG_ZAG.map((slot) => slot + 8);

const SARADOMIN_BREW = 6685;
const SUPER_RESTORE = 3024;
const XERICS_AID = 20984;
const REVITALISATION = 20960;
const PRAYER_ENHANCE = 20972;
const SANFEW = 10925;
const OVERLOAD = 20996;
const STAMINA = 12625;
const BOOST_POTIONS = [OVERLOAD, STAMINA, PRAYER_ENHANCE];

describe('Great Olm loadout presets', () => {
  it('offers the four sets, Max (Sanguinesti) first, then the fallback', () => {
    expect(Object.keys(EQUIPMENT_PRESETS[GREAT_OLM_KIND])).toEqual([...OLM_KEYS, 'naked']);
    expect(EQUIPMENT_PRESETS[GREAT_OLM_KIND].naked.isFallback).toBe(true);
    expect(OLM_KEYS.map((key) => preset(key).name)).toEqual([
      'Max (Sanguinesti)',
      'Max (Shadow)',
      'Bowfa (Eye of Ayak)',
      'Minimum (Trident)',
    ]);
  });

  it.each(OLM_KEYS)('%s has cataloged gear and supplies, fits in 28 slots, and is usable at 99', (key) => {
    const { equipment, inventory, supplies, requirements } = preset(key);
    expect(inventory).toHaveLength(28);
    expect(equipment.weapon).toBeDefined();
    for (const [slot, id] of Object.entries(equipment)) {
      const item = findEquipmentCatalogItem(id as number);
      expect(item, `${key} equipment ${slot} (${id})`).toBeDefined();
      if (item) expect(isVerifiedEquipmentPiece(item), `${key} worn ${item.name}`).toBe(true);
    }
    for (const entry of inventory) {
      if (!entry) continue;
      expect(itemName(entry.id), `${key} inventory item ${entry.id}`).toBeDefined();
      // An unverified weapon attacks as if unarmed, so every carried weapon must pass verification.
      const gear = findEquipmentCatalogItem(entry.id);
      if (gear) expect(isVerifiedEquipmentPiece(gear), `${key} carried ${gear.name}`).toBe(true);
    }
    for (const supply of [
      supplies?.equippedAmmo,
      supplies?.quiverAmmo,
      supplies?.blowpipe,
      ...(supplies?.runePouch?.slots ?? []),
    ]) {
      if (supply) expect(itemName(supply.id), `${key} supply ${supply.id}`).toBeDefined();
    }
    for (const [stat, required] of Object.entries(requirements ?? {})) {
      expect(required, `${key} requires ${required} ${stat}`).toBeLessThanOrEqual(99);
    }
  });

  // The mage hand is taken down first, so magic is worn; the melee hand and the head each need a
  // switch, and the room's damage, prayer drain, acid and running need supplies.
  it.each([
    ['max_sang_tbow', 22323, 22978, 20997],
    ['max_shadow_tbow', 27275, 22978, 20997],
    ['bowfa_ayak', 31113, 22978, 25865],
    ['minimum_trident', 12899, 12006, 9185],
  ] as const)('%s wears its magic weapon and carries an answer to each part of the fight', (key, magic, melee, ranged) => {
    const { equipment, inventory } = preset(key);
    const carried = inventory.map((item) => item?.id);
    expect(equipment.weapon).toBe(magic);
    expect(carried).toContain(melee);
    expect(carried).toContain(ranged);
    for (const supply of [...BOOST_POTIONS, SANFEW, XERICS_AID, REVITALISATION]) expect(carried).toContain(supply);
  });

  // By Olm the raid's own potions have taken the outside brews' and restores' place.
  it.each(OLM_KEYS)('%s carries the Chambers of Xeric potions as cataloged potions', (key) => {
    const carried = preset(key).inventory.map((item) => item?.id);
    expect(carried).not.toContain(SARADOMIN_BREW);
    expect(carried).not.toContain(SUPER_RESTORE);
    expect(carried.filter((id) => id === PRAYER_ENHANCE)).toHaveLength(1);
    expect(findInventoryItem(XERICS_AID)).toMatchObject({ name: "Xeric's aid (+)(4)", category: 'potions' });
    expect(findInventoryItem(REVITALISATION)).toMatchObject({ name: 'Revitalisation (+)(4)', category: 'potions' });
    expect(findInventoryItem(PRAYER_ENHANCE)).toMatchObject({ name: 'Prayer enhance (+)(4)', category: 'potions' });
  });

  it('lays out both Max sets as a melee switch, a ranged switch and the Elder maul', () => {
    for (const key of ['max_sang_tbow', 'max_shadow_tbow'] as const) {
      expect(inventoryNames(key, ZIG_ZAG)).toEqual([
        'Dragon hunter lance',
        'Torva platebody',
        'Torva platelegs',
        'Ferocious gloves',
        'Amulet of rancour',
        'Infernal cape',
        'Torva full helm',
        'Avernic defender',
      ]);
      expect(inventoryNames(key, ROWS_3_4.slice(0, 7))).toEqual([
        'Twisted bow',
        'Necklace of rupture',
        'Masori body (f)',
        'Masori chaps (f)',
        "Blessed Dizana's quiver",
        'Zaryte vambraces',
        'Masori mask (f)',
      ]);
      expect(inventoryNames(key, [16])).toEqual(['Elder maul']);
      expect(preset(key).supplies?.equippedAmmo).toEqual({ id: 33595 });
      expect(preset(key).supplies?.quiverAmmo).toBeNull();
    }
  });

  it('leaves the slot after the bow switch free for the ward or defender in Max (Sanguinesti)', () => {
    const { equipment, inventory } = preset('max_sang_tbow');
    expect(equipment.shield).toBe(27251); // Elidinis' ward (f), dropped by the bow and the maul
    expect(inventory.indexOf(null)).toBe(ROWS_3_4[7]);
    expect(inventory.filter((item) => item === null)).toHaveLength(1);
  });

  it('needs no free slot in Max (Shadow): the worn defender leaves its own slot to drop back into', () => {
    const { equipment, inventory } = preset('max_shadow_tbow');
    // Nothing is in the shield slot at load, and the defender is the melee switch's last stop, so
    // wearing it empties that slot and any two-handed weapon returns it there.
    expect(equipment.shield).toBeUndefined();
    expect(inventory.every((item) => item !== null)).toBe(true);
    expect(inventory[ZIG_ZAG[7]]?.id).toBe(22322);
  });

  it('lays out Bowfa (Eye of Ayak) as the lance switch, the bow switch, then the free slot', () => {
    expect(inventoryNames('bowfa_ayak', ZIG_ZAG.slice(0, 7))).toEqual([
      'Dragon hunter lance',
      'Bandos chestplate',
      'Crystal legs',
      'Ferocious gloves',
      'Amulet of torture',
      'Fire cape',
      'Dragon defender',
    ]);
    expect(inventoryNames('bowfa_ayak', ROWS_3_4.slice(0, 5))).toEqual([
      'Bow of Faerdhinen',
      'Crystal body',
      'Necklace of anguish',
      'Crystal helm',
      "Ava's assembler",
    ]);
    const { equipment, inventory } = preset('bowfa_ayak');
    expect(equipment.shield).toBe(25985); // Elidinis' ward
    expect(inventory.indexOf(null)).toBe(ROWS_3_4[5]);
    expect(inventory.filter((item) => item === null)).toHaveLength(1);
    expect(inventoryNames('bowfa_ayak', [16])).toEqual(['Bandos godsword']);
    expect(preset('bowfa_ayak').supplies?.equippedAmmo).toEqual({ id: 22947 });
  });

  it('lays out Minimum (Trident) with the defender worn throughout and a free slot for the BGS', () => {
    expect(inventoryNames('minimum_trident', ZIG_ZAG.slice(0, 5))).toEqual([
      'Abyssal tentacle',
      'Fighter torso',
      "Black d'hide chaps",
      'Amulet of fury',
      'Fire cape',
    ]);
    const { equipment, inventory } = preset('minimum_trident');
    expect(equipment.shield).toBe(12954); // Dragon defender, kept on with the one-handed trident
    expect(inventory.indexOf(null)).toBe(ZIG_ZAG[5]);
    expect(inventory.filter((item) => item === null)).toHaveLength(1);
    expect(inventoryNames('minimum_trident', ROWS_3_4.slice(0, 3))).toEqual([
      'Rune crossbow',
      "Black d'hide body",
      "Ava's accumulator",
    ]);
    expect(inventoryNames('minimum_trident', [16])).toEqual(['Bandos godsword']);
    expect(preset('minimum_trident').supplies?.equippedAmmo).toEqual({ id: 9242 });
  });

  it.each(OLM_KEYS)('%s keeps utilities bottom-right, brews on the left and restores on the right', (key) => {
    const { inventory } = preset(key);
    const ids = inventory.map((item) => item?.id);
    expect(ids[27]).toBe(key === 'minimum_trident' ? 12791 : 27281);
    if (key.startsWith('max_')) expect(ids[26]).toBe(25818); // Book of the dead

    const indexesOf = (id: number) => ids.flatMap((item, index) => (item === id ? [index] : []));
    // A brew past the restore count may only overflow into the bottom row, beside the utilities.
    const brews = indexesOf(XERICS_AID);
    const restores = [...indexesOf(REVITALISATION), ...indexesOf(SANFEW)];
    for (const index of brews) expect(index % 4 < 2 || index === 26, `${key} brew at ${index}`).toBe(true);
    for (const index of restores) expect(index % 4, `${key} restore at ${index}`).toBeGreaterThanOrEqual(2);
    // Boost potions come first, so the Prayer enhance sits with the overload and stamina potion.
    const lastBoost = Math.max(...BOOST_POTIONS.flatMap(indexesOf));
    expect(lastBoost, `${key} boost potions before brews and restores`).toBeLessThan(Math.min(...brews, ...restores));
  });
});

describe('Great Olm tile packs', () => {
  const packs = getPresetsForEncounter(GREAT_OLM_KIND);

  it('lists the RuneLite Tile Packs Olm packs, then the single-wall packs, with one default', () => {
    expect(packs.map((pack) => pack.id)).toEqual([
      'great_olm_runelite_standard',
      'great_olm_runelite_4_1_melee',
      'great_olm_runelite_3_tick_mage',
      'great_olm_runelite_3_tick_mage_old',
      'great_olm_runelite_5_tick_mage',
      'great_olm_runelite_5_1_head',
      'great_olm_standard_east',
      'great_olm_standard_west',
      'great_olm_shadow_12_0_east',
      'great_olm_shadow_8_1_west',
    ]);
    expect(packs.filter((pack) => pack.defaultActive).map((pack) => pack.id)).toEqual(['great_olm_runelite_standard']);
    for (const pack of packs) expect(pack.link, `${pack.id} link`).toMatch(/^https:\/\//);
  });

  it('keeps the RuneLite Standard pack in its Java colors: white tiles and black thumb tiles', () => {
    const standard = packs.find((pack) => pack.id === 'great_olm_runelite_standard');
    expect(standard?.markers).toHaveLength(10);
    expect(standard?.markers.every((marker) => marker.opacity === 1 && marker.label === undefined)).toBe(true);
    expect(standard?.markers.filter((marker) => marker.color === '#000000').map(({ x, y }) => [x, y])).toEqual([
      [37, 41],
      [28, 47],
    ]);
  });

  it('puts every marker on the floor, the alcove tiles only with Olm on the opposite wall', () => {
    const baseArena = buildOlmArenaConfig(null);
    expect(baseArena.walkableTiles?.size).toBe(183);
    expect(baseArena.walkableTiles?.has('37,52')).toBe(false); // NE crystal rock
    expect(baseArena.walkableTiles?.has('32,34')).toBe(true); // Mystical barrier entrance

    const east = buildOlmArenaConfig('east').walkableTiles;
    const west = buildOlmArenaConfig('west').walkableTiles;
    const oneSided: string[] = [];
    for (const pack of packs) {
      // The authored packs are for one wall each; the RuneLite packs cover both.
      const sides = pack.id.endsWith('_east') ? [east] : pack.id.endsWith('_west') ? [west] : [east, west];
      for (const { x, y } of pack.markers) {
        const key = tileMarkerKey(x, y);
        const walkableOn = sides.filter((side) => side?.has(key)).length;
        expect(walkableOn, `${pack.id} marker (${key}) is not walkable`).toBeGreaterThan(0);
        if (walkableOn < sides.length) oneSided.push(`${pack.id} ${key}`);
      }
    }
    expect(oneSided).toEqual(['great_olm_runelite_5_tick_mage 27,40', 'great_olm_runelite_5_tick_mage 38,48']);
  });
});
