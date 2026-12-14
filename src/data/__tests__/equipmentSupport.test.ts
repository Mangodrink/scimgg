import { existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectPlayerAttackProfile } from '../../core/combat/player/playerAttackProfileSelection';
import { getSpecialAttackDef } from '../../core/combat/player/specialAttacks/registry';
import * as attackStyles from '../../types/attackStyles';
import { findWeaponCategoryKey } from '../../types/attackStyles';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { EQUIPMENT_COMBAT_FAMILIES } from '../equipmentCombatFamilies';
import {
  describeWeaponVerificationGaps,
  getEquipmentVerificationStatus,
  isVerifiedEquipmentPiece,
  passesWeaponCapabilityChecks,
} from '../equipmentSupport';
import {
  COMMUNITY_RECORDINGS,
  VERIFIED_WEAPONS,
  WEAPON_VERIFICATION_GAPS,
  WEAPON_VERIFICATION_LIMITATIONS,
} from '../equipmentVerification';
import * as weaponAnimations from '../weaponAnimations';
import * as weaponCombatVisuals from '../weaponCombatVisuals';

const weapon = (id: number) => ({ id, slot: 'weapon' as const });
const VERIFIED = Object.entries(VERIFIED_WEAPONS).map(([id, entry]) => ({ id: Number(id), entry }));
const PROJECTILE_CATEGORIES = new Set(['bow', 'crossbow', 'thrown', 'powered_staff']);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('cosmetic equipment capability', () => {
  it.each(EQUIPMENT_COMBAT_FAMILIES)('preserves state-base weapon capability for family $baseId', ({
    baseId,
    variantIds,
  }) => {
    const capable = passesWeaponCapabilityChecks(baseId);
    for (const id of variantIds) expect(passesWeaponCapabilityChecks(id), String(id)).toBe(capable);
  });

  it.each([23330, 33434, 999999])('does not grant weapon capability to %i', (id) => {
    expect(passesWeaponCapabilityChecks(id)).toBe(false);
  });
});

describe('weapons we have verified', () => {
  it.each(VERIFIED)('$entry.name ($id) is a catalog weapon that passes the automatic checks', ({ id }) => {
    expect(findEquipmentCatalogItem(id)?.slot).toBe('weapon');
    expect(isVerifiedEquipmentPiece(weapon(id))).toBe(true);
    expect(getEquipmentVerificationStatus(weapon(id))).toBe('verified');
    expect(WEAPON_VERIFICATION_LIMITATIONS[id]).toBeUndefined();
  });

  it.each(VERIFIED)("$entry.name's special is simulated, damage included, or it has none", ({ id, entry }) => {
    const special = selectPlayerAttackProfile({ weaponId: id, targetSize: 1, isSpecialAttack: true });
    if (entry.special === 'none') {
      expect(getSpecialAttackDef(id)).toBeUndefined();
      expect(special).toBeNull();
    } else {
      expect(getSpecialAttackDef(id)).toBeDefined();
      expect(special?.kind).not.toBe('unsupported');
    }
  });

  it.each(VERIFIED)('$entry.name cites a projectile exactly when it fires one', ({ id, entry }) => {
    const category = findWeaponCategoryKey(id) ?? '';
    if (entry.projectile === 'spell') return;
    expect(entry.projectile === 'none').toBe(!PROJECTILE_CATEGORIES.has(category));
  });

  it.each(VERIFIED)('$entry.name leaves its attack to the spell only if it is a staff', ({ id, entry }) => {
    const spellDriven = [entry.animation, entry.sound, entry.projectile].filter((aspect) => aspect === 'spell');
    // All three or none: a staff's swing, sound and projectile are the one spell.
    expect(spellDriven.length === 0 || spellDriven.length === 3).toBe(true);
    if (spellDriven.length === 3) expect(findWeaponCategoryKey(id)).toBe('staff');
  });

  it.each(VERIFIED)('$entry.name cites evidence that exists or a named capture', ({ entry }) => {
    for (const evidence of [entry.animation, entry.sound, entry.projectile, entry.special]) {
      if (evidence === 'none' || evidence === 'spell') continue;
      for (const reference of evidence) {
        // A capture is cited by file name and an observation generically; any other reference is a
        // repository path.
        if (reference.startsWith('capture:')) expect(reference).toMatch(/^capture:[^/]+\.txt$/);
        else if (reference.startsWith('observed:')) expect(reference).toBe(COMMUNITY_RECORDINGS);
        else expect(existsSync(reference.split('#')[0]), reference).toBe(true);
      }
    }
  });

  it.each([
    [23528, 'Sarachnis cudgel'],
    [28688, 'Blazing blowpipe'],
    [9185, 'Rune crossbow'],
    [25884, 'Bow of Faerdhinen (c), Ithell: a named color of the recorded shot'],
    [21006, 'Kodai wand: a staff with no special'],
    [24422, 'Nightmare staff: a staff with no special'],
    [11806, 'Saradomin godsword: every style and its special, in the weapon sweep capture'],
    [20997, 'Twisted bow'],
    [27690, 'Voidwaker: every style and its special'],
    [26484, 'Abyssal tentacle (or)'],
    [28338, 'Soulreaper axe: every style and Behead'],
    [26219, "Osmumten's fang: every style and Eviscerate"],
    [27246, "Osmumten's fang (or): wiki sounds, gameval stab, the plain fang's Slash and Eviscerate"],
    [4151, 'Abyssal whip: wiki sounds, gameval swing, the tentacle-shared Energy Drain'],
    [13576, 'Dragon warhammer: every style and Smash'],
    [28810, 'Zombie axe: every style'],
    [11905, 'Trident of the seas (full)'],
    [11907, 'Trident of the seas'],
    [22288, 'Trident of the seas (e)'],
  ])('keeps %i verified (%s)', (id) => {
    expect(isVerifiedEquipmentPiece(weapon(id))).toBe(true);
    expect(describeWeaponVerificationGaps(id)).toEqual([]);
  });
  it("gives Inquisitor's mace its Spiked category but keeps it unverified for Spike", () => {
    expect(passesWeaponCapabilityChecks(24417)).toBe(true);
    expect(isVerifiedEquipmentPiece(weapon(24417))).toBe(false);
  });
});

describe('weapons with accepted limitations', () => {
  it('approves only the listed weapons, keeping their notices', () => {
    expect(Object.keys(WEAPON_VERIFICATION_LIMITATIONS)).toEqual([
      '1215',
      '1231',
      '3204',
      '4718',
      '5680',
      '5698',
      '8872',
      '8874',
      '8876',
      '8878',
      '10033',
      '10034',
      '11785',
      '11804',
      '11959',
      '12899',
      '22292',
      '22516',
      '23987',
      '23995',
      '24125',
      '24423',
      '24424',
      '24425',
      '24551',
      '25731',
      '25870',
      '25872',
      '25874',
      '25876',
      '25878',
      '25880',
      '25882',
      '26374',
      '27610',
      '27655',
      '28049',
      '28922',
      '28988',
      '29000',
      '29084',
      '29796',
      '30434',
      '30634',
      '33631',
      '34681',
      '34715',
    ]);
    expect(findEquipmentCatalogItem(29000)?.slot).toBe('weapon');
    expect(VERIFIED_WEAPONS[29000]).toBeUndefined();
    expect(WEAPON_VERIFICATION_GAPS[29000]).toBeUndefined();
    expect(getEquipmentVerificationStatus(weapon(29000))).toBe('verified-with-limitations');
    expect(isVerifiedEquipmentPiece(weapon(29000))).toBe(true);
    expect(describeWeaponVerificationGaps(29000)).toEqual(['Special attack unavailable.']);
    expect(getSpecialAttackDef(29000)).toBeUndefined();
  });

  it.each([
    [11785, 'crossbow', ['Only ruby and diamond bolt effects modeled.', 'Ruby bolt effect sound not played.']],
    [26374, 'crossbow', ['Only ruby and diamond bolt effects modeled.', 'Ruby bolt effect sound not played.']],
    [
      28922,
      'thrown',
      [
        'Impact graphics not shown.',
        'Charges not tracked; always charged.',
        'Sounds reported wrong in review; unresolved.',
      ],
    ],
    [
      28988,
      'bladed_staff',
      ['Frostweaver set effect not simulated.', 'Jab and Swipe not observed; animations and sounds assumed.'],
    ],
  ])('approves %i as a %s with its notices and a simulated special', (id, category, notices) => {
    expect(findWeaponCategoryKey(id)).toBe(category);
    expect(passesWeaponCapabilityChecks(id)).toBe(true);
    expect(getEquipmentVerificationStatus(weapon(id))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(id)).toEqual(notices);
    expect(VERIFIED_WEAPONS[id]).toBeUndefined();
    expect(WEAPON_VERIFICATION_GAPS[id]).toBeUndefined();
    expect(selectPlayerAttackProfile({ weaponId: id, targetSize: 1, isSpecialAttack: true })?.kind).not.toBe(
      'unsupported',
    );
  });

  it.each([
    [34715, 'extending_chain_mace'],
    [34681, 'crossbow'],
  ])("approves the Fractured Archive's %i as a %s with its notices", (id, category) => {
    expect(findWeaponCategoryKey(id)).toBe(category);
    expect(passesWeaponCapabilityChecks(id)).toBe(true);
    expect(getEquipmentVerificationStatus(weapon(id))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(id)).toEqual(WEAPON_VERIFICATION_LIMITATIONS[id]);
    expect(VERIFIED_WEAPONS[id]).toBeUndefined();
    expect(WEAPON_VERIFICATION_GAPS[id]).toBeUndefined();
  });

  // Their uncharged copies are left out of the catalog (`EXCLUDED_EQUIPMENT_IDS` in sync-osrs-data.ts).
  it.each([
    [34717, 'Obligator'],
    [34727, "Zorya's tome"],
  ])('does not offer the uncharged %i (%s)', (id) => {
    expect(findEquipmentCatalogItem(id)).toBeUndefined();
  });

  it("leaves Zorya's tome unarmed and unapproved", () => {
    expect(findWeaponCategoryKey(34725)).toBeUndefined();
    expect(getEquipmentVerificationStatus(weapon(34725))).toBe('unverified');
  });

  // Observed in game (community encounter recordings) only on other players, whose crossbow shots carry
  // no sound there, so its shot sound stays unverified.
  it('keeps the Dragon hunter crossbow unverified for its shot sound alone', () => {
    expect(passesWeaponCapabilityChecks(21012)).toBe(true);
    expect(getEquipmentVerificationStatus(weapon(21012))).toBe('unverified');
    expect(describeWeaponVerificationGaps(21012)).toEqual(['Shot sound unverified.']);
    expect(VERIFIED_WEAPONS[21012]).toBeUndefined();
    expect(WEAPON_VERIFICATION_LIMITATIONS[21012]).toBeUndefined();
  });

  it('approves the charged Venator bow and its Echo copy with their notices, and no uncharged copy', () => {
    for (const id of [27610, 30434]) {
      expect(passesWeaponCapabilityChecks(id), String(id)).toBe(true);
      expect(getEquipmentVerificationStatus(weapon(id)), String(id)).toBe('verified-with-limitations');
      expect(describeWeaponVerificationGaps(id), String(id)).toEqual([
        'Charges not tracked; always charged.',
        'Ricochet target choice approximated.',
        'Ricochet Salve and flat armour exceptions not modeled.',
      ]);
    }
    expect(describeWeaponVerificationGaps(27612)).toEqual(['Attacks as if unarmed.']);
  });

  it('approves the Bandos godsword with Warstrike draining only Defence, and not its ornament', () => {
    expect(getEquipmentVerificationStatus(weapon(11804))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(11804)).toEqual(['Warstrike drains only Defence.']);
    expect(getEquipmentVerificationStatus(weapon(20370))).toBe('unverified');
  });

  it.each([
    [
      23987,
      [
        'Jab and Fend not observed; animation assumed.',
        'Swing sounds assumed from the Noxious halberd.',
        'Sweep around a 1x1 target approximated.',
        'Charges not tracked; always charged.',
      ],
    ],
    [
      24125,
      [
        'Jab and Fend not observed; animation assumed.',
        'Swing sounds assumed from the Noxious halberd.',
        'Sweep around a 1x1 target approximated.',
        'Charges not tracked; always charged.',
        'Not observed; assumed to match the crystal halberd.',
      ],
    ],
    [
      3204,
      [
        'Attacks not captured; animations and sounds assumed.',
        'Sweep around a 1x1 target approximated.',
        'Sweep graphic color assumed.',
      ],
    ],
    [
      28049,
      [
        'Attacks not captured; animations and sounds assumed.',
        'Sweep around a 1x1 target approximated.',
        'Sweep graphic color assumed.',
      ],
    ],
  ])('approves halberd %i with a simulated Sweep and its notices', (id, notices) => {
    expect(findWeaponCategoryKey(id)).toBe('polearm');
    expect(passesWeaponCapabilityChecks(id)).toBe(true);
    expect(getEquipmentVerificationStatus(weapon(id))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(id)).toEqual(notices);
    expect(VERIFIED_WEAPONS[id]).toBeUndefined();
    for (const targetSize of [1, 3]) {
      expect(selectPlayerAttackProfile({ weaponId: id, targetSize, isSpecialAttack: true })?.kind).not.toBe(
        'unsupported',
      );
    }
  });

  it('leaves the other halberds working but unchecked', () => {
    for (const id of [3190, 3202, 6599, 23989, 23849, 23897, 33178]) {
      expect(findWeaponCategoryKey(id), String(id)).toBe('polearm');
      expect(passesWeaponCapabilityChecks(id), String(id)).toBe(true);
      expect(describeWeaponVerificationGaps(id), String(id)).toEqual(['Not checked yet.']);
    }
  });

  it('approves the Noxious halberd without its poison-gated special or venom passive', () => {
    expect(findWeaponCategoryKey(29796)).toBe('polearm');
    expect(getEquipmentVerificationStatus(weapon(29796))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(29796)).toEqual([
      'Special attack needs poison; not simulated.',
      'Venom passive not simulated.',
    ]);
    expect(getSpecialAttackDef(29796)).toBeUndefined();
    // Only the captured halberd: the Barbarian Assault copy is unchecked.
    expect(getEquipmentVerificationStatus(weapon(33178))).toBe('unverified');
  });

  it.each([
    [24424, 'Volatile Nightmare staff'],
    [24425, 'Eldritch Nightmare staff'],
  ])('approves the %i %s as an autocasting staff without its special', (id) => {
    expect(findWeaponCategoryKey(id)).toBe('staff');
    expect(getEquipmentVerificationStatus(weapon(id))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(id)).toEqual(['Special attack unavailable.']);
    // Like the atlatl's: no registry entry, so the special never arms and no attack is refused.
    expect(getSpecialAttackDef(id)).toBeUndefined();
    expect(selectPlayerAttackProfile({ weaponId: id, targetSize: 1, isSpecialAttack: true })).toBeNull();
    const casting = attackStyles.getDefaultAttackStyleIndex(id, 'ancient');
    expect(attackStyles.getAutocastSpell(id, casting, 'ancient')?.name).toBe('Blood Barrage');
  });

  it('approves the charged Blade of Saeldor and its (c) without a capture, with no special', () => {
    expect(findWeaponCategoryKey(23995)).toBe('slash_sword');
    expect(getEquipmentVerificationStatus(weapon(23995))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(23995)).toEqual([
      'Attacks not captured; animations and sounds assumed.',
      'Charges not tracked; always charged.',
    ]);
    // The (c) is permanently charged; a color differs only in model.
    for (const id of [24551, 25870]) {
      expect(getEquipmentVerificationStatus(weapon(id)), String(id)).toBe('verified-with-limitations');
      expect(describeWeaponVerificationGaps(id), String(id)).toEqual([
        'Attacks not captured; animations and sounds assumed.',
      ]);
    }
    // /w/Blade_of_Saeldor has no special attack, so the special never arms.
    for (const id of [23995, 24551, 25870]) {
      expect(getSpecialAttackDef(id), String(id)).toBeUndefined();
      expect(selectPlayerAttackProfile({ weaponId: id, targetSize: 1, isSpecialAttack: true })).toBeNull();
    }
    expect(getEquipmentVerificationStatus(weapon(23997))).toBe('unverified');
    expect(describeWeaponVerificationGaps(23997)).toEqual(['Attacks as if unarmed.']);
  });

  it("approves the undegraded Dharok's greataxe, and offers no degraded copy of the set", () => {
    expect(findWeaponCategoryKey(4718)).toBe('axe');
    const styles = attackStyles.getWeaponCategory(4718).styles;
    expect(styles.map(({ name, attackType, combatStyle }) => [name, attackType, combatStyle])).toEqual([
      ['Chop', 'Slash', 'Accurate'],
      ['Hack', 'Slash', 'Aggressive'],
      ['Smash', 'Crush', 'Aggressive'],
      ['Block', 'Slash', 'Defensive'],
    ]);
    expect(findEquipmentCatalogItem(4718)).toMatchObject({ slot: 'weapon', isTwoHanded: true });
    expect(getEquipmentVerificationStatus(weapon(4718))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(4718)).toEqual(['Degradation not tracked; always undegraded.']);
    // /w/Dharok's_greataxe has no special attack.
    expect(getSpecialAttackDef(4718)).toBeUndefined();
    expect(selectPlayerAttackProfile({ weaponId: 4718, targetSize: 1, isSpecialAttack: true })).toBeNull();
    // Dharok's helm, greataxe, platebody and platelegs 100/75/50/25, and the unwearable 0s.
    for (const first of [4880, 4886, 4892, 4898]) {
      for (const id of [first, first + 1, first + 2, first + 3, first + 4]) {
        expect(findEquipmentCatalogItem(id), String(id)).toBeUndefined();
      }
    }
    // The rest of the set stays on offer for Wretched Strength.
    for (const id of [4716, 4720, 4722]) expect(isVerifiedEquipmentPiece(findEquipmentCatalogItem(id)!)).toBe(true);
  });

  it('verifies the Arkan blade and Flames of Ralos on community observations, without a capture', () => {
    expect(findWeaponCategoryKey(30955)).toBe('slash_sword');
    expect(findEquipmentCatalogItem(30955)).toMatchObject({ slot: 'weapon', isTwoHanded: false });
    expect(getEquipmentVerificationStatus(weapon(30955))).toBe('verified');
    expect(WEAPON_VERIFICATION_LIMITATIONS[30955]).toBeUndefined();
    expect(describeWeaponVerificationGaps(30955)).toEqual([]);
    const special = selectPlayerAttackProfile({ weaponId: 30955, targetSize: 1, isSpecialAttack: true });
    expect(special?.kind).toBe('singleHit');
  });

  it('verifies the Sanguinesti staff, and accepts its holy copy as unobserved, but not the uncharged staves', () => {
    expect(getEquipmentVerificationStatus(weapon(22323))).toBe('verified');
    expect(describeWeaponVerificationGaps(22323)).toEqual([]);
    expect(getEquipmentVerificationStatus(weapon(25731))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(25731)).toEqual([
      'Not observed; graphics and sounds assumed from the Sanguinesti staff.',
    ]);
    // Uncharged, neither casts its built-in spell.
    for (const id of [22481, 25733]) expect(getEquipmentVerificationStatus(weapon(id)), String(id)).toBe('unverified');
  });

  it.each([24423, 30634])('accepts the %i staff without enforcing its standard-only autocasts', (id) => {
    expect(findWeaponCategoryKey(id)).toBe('staff');
    expect(getEquipmentVerificationStatus(weapon(id))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(id)).toEqual(['Can autocast any spellbook, not only standard spells.']);
    expect(getSpecialAttackDef(id)).toBeUndefined();
  });

  it('accepts the charged Webweaver bow with Swarm simulated, and not the uncharged bow', () => {
    expect(findWeaponCategoryKey(27655)).toBe('bow');
    expect(getEquipmentVerificationStatus(weapon(27655))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(27655)).toEqual([
      'Revenant ether not tracked; always charged.',
      'Wilderness passive not modeled.',
      'Ordinary shot not observed; arrow and launch graphic assumed from cache names (WILD_CAVE_BOW_ARROW_*02).',
      'Ordinary shot animation and sound assumed.',
    ]);
    expect(selectPlayerAttackProfile({ weaponId: 27655, targetSize: 1, isSpecialAttack: true })?.kind).toBe(
      'independentHits',
    );
    expect(getEquipmentVerificationStatus(weapon(27652))).toBe('unverified');
  });

  it.each([
    [1215, 'stab_sword'],
    [1231, 'stab_sword'],
    [5680, 'stab_sword'],
    [5698, 'stab_sword'],
    [8872, 'stab_sword'],
    [8874, 'stab_sword'],
    [8876, 'stab_sword'],
    [8878, 'stab_sword'],
    [33631, 'spiked'],
  ])('approves %i as a %s with limitations and a simulated special', (id, category) => {
    expect(findWeaponCategoryKey(id)).toBe(category);
    expect(passesWeaponCapabilityChecks(id)).toBe(true);
    expect(getEquipmentVerificationStatus(weapon(id))).toBe('verified-with-limitations');
    expect(VERIFIED_WEAPONS[id]).toBeUndefined();
    expect(WEAPON_VERIFICATION_GAPS[id]).toBeUndefined();
    const special = selectPlayerAttackProfile({ weaponId: id, targetSize: 1, isSpecialAttack: true });
    expect(special).not.toBeNull();
    expect(special?.kind).not.toBe('unsupported');
  });

  it('keeps each dagger variant without an observation of its own marked as assumed from its sibling', () => {
    for (const id of [1215, 1231, 5680]) {
      expect(describeWeaponVerificationGaps(id)[0]).toBe('Not observed; assumed to match the dragon dagger (p++).');
    }
    for (const id of [8872, 8876, 8878]) {
      expect(describeWeaponVerificationGaps(id)[0]).toBe('Not observed; assumed to match the bone dagger (p).');
    }
    expect(describeWeaponVerificationGaps(5698)).toEqual([
      'Slash not observed; animation and sound assumed.',
      'Swing sounds not observed; generic sounds.',
    ]);
    expect(describeWeaponVerificationGaps(8874)).toEqual(['Slash not observed; animation and sound assumed.']);
  });

  it('approves the sulphur blades as a slash sword with no special attack', () => {
    expect(findWeaponCategoryKey(29084)).toBe('slash_sword');
    expect(findEquipmentCatalogItem(29084)).toMatchObject({ slot: 'weapon', isTwoHanded: true });
    expect(getEquipmentVerificationStatus(weapon(29084))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(29084)).toEqual([
      'Swing sounds not observed; generic sounds.',
      'Lunge not observed; animation assumed.',
    ]);
    expect(getSpecialAttackDef(29084)).toBeUndefined();
    expect(selectPlayerAttackProfile({ weaponId: 29084, targetSize: 1, isSpecialAttack: false })?.kind).toBe(
      'independentHits',
    );
  });

  it('approves the Trident of the swamp without its venom', () => {
    expect(getEquipmentVerificationStatus(weapon(12899))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(12899)).toEqual(['Venom not simulated.']);
    expect(getEquipmentVerificationStatus(weapon(22292))).toBe('verified-with-limitations');
    expect(describeWeaponVerificationGaps(22292)).toEqual(['Venom not simulated.']);
  });

  it('approves the chinchompas, the grey and red without captured graphics', () => {
    for (const id of [10033, 10034, 11959]) {
      expect(findWeaponCategoryKey(id), String(id)).toBe('chinchompa');
      expect(passesWeaponCapabilityChecks(id), String(id)).toBe(true);
      expect(getEquipmentVerificationStatus(weapon(id)), String(id)).toBe('verified-with-limitations');
    }
    expect(describeWeaponVerificationGaps(11959)).toEqual(['Throw and explosion sounds not modeled.']);
    for (const id of [10033, 10034]) {
      expect(describeWeaponVerificationGaps(id)).toEqual([
        'Projectile graphic unverified.',
        'Throw and explosion sounds not modeled.',
      ]);
    }
  });

  it('fails a chinchompa closed when its projectile goes missing', () => {
    const visuals = weaponCombatVisuals.getWeaponCombatVisuals(11959);
    if (visuals === undefined) throw new Error('Expected black chinchompa visuals');
    vi.spyOn(weaponCombatVisuals, 'getWeaponCombatVisuals').mockReturnValue({ ...visuals, projectileId: -1 });
    expect(describeWeaponVerificationGaps(11959)).toContain('Projectile missing.');
  });

  it.each(['category', 'animation'] as const)('fails closed on a %s regression', (capability) => {
    if (capability === 'category') {
      vi.spyOn(attackStyles, 'findWeaponCategoryKey').mockReturnValue(undefined);
    } else {
      vi.spyOn(weaponCombatVisuals, 'getWeaponCombatVisuals').mockReturnValue(undefined);
      vi.spyOn(weaponAnimations, 'getWeaponAnimationSetWithFallbacks').mockReturnValue([
        weaponAnimations.DEFAULT_ANIMATION_SET,
      ]);
    }
    expect(passesWeaponCapabilityChecks(29000)).toBe(false);
    expect(getEquipmentVerificationStatus(weapon(29000))).toBe('unverified');
    expect(isVerifiedEquipmentPiece(weapon(29000))).toBe(false);
    const reason = capability === 'category' ? 'Attacks as if unarmed.' : 'Attack animation missing.';
    expect(describeWeaponVerificationGaps(29000)).toEqual(
      expect.arrayContaining([reason, 'Special attack unavailable.']),
    );
  });

  it('does not extend approval to an unchecked weapon with working capabilities', () => {
    expect(passesWeaponCapabilityChecks(3202)).toBe(true); // Rune halberd
    expect(getEquipmentVerificationStatus(weapon(3202))).toBe('unverified');
  });
});

describe('weapons with known gaps', () => {
  const GAPS = Object.entries(WEAPON_VERIFICATION_GAPS).map(([id, gaps]) => ({ id: Number(id), gaps }));

  it.each(GAPS)('$id is an unverified catalog weapon whose card lists its gaps', ({ id, gaps }) => {
    expect(findEquipmentCatalogItem(id)?.slot).toBe('weapon');
    expect(VERIFIED_WEAPONS[id]).toBeUndefined();
    expect(WEAPON_VERIFICATION_LIMITATIONS[id]).toBeUndefined();
    expect(getEquipmentVerificationStatus(weapon(id))).toBe('unverified');
    expect(isVerifiedEquipmentPiece(weapon(id))).toBe(false);
    expect(describeWeaponVerificationGaps(id)).toEqual(expect.arrayContaining([...gaps]));
  });

  it('says so when a weapon has never been checked', () => {
    expect(describeWeaponVerificationGaps(3202)).toEqual(['Not checked yet.']); // Rune halberd
  });

  it('names a missing category, the worst gap', () => {
    expect(describeWeaponVerificationGaps(1317)).toEqual(['Attacks as if unarmed.']); // Adamant 2h sword
  });

  it("says only the Spike style is unverified on Inquisitor's mace", () => {
    expect(describeWeaponVerificationGaps(24417)).toEqual(['Spike attacks unverified.']);
  });
});
