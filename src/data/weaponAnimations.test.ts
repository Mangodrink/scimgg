import { describe, expect, it } from 'vitest';
import { EQUIPMENT_COMBAT_FAMILIES } from './equipmentCombatFamilies';
import {
  DEFAULT_ANIMATION_SET,
  getPlayerBlockAnimations,
  getWeaponAnimationSetWithFallbacks,
  getWeaponStyleAttackAnimation,
} from './weaponAnimations';

describe('style attack animations from the weapon sweep capture', () => {
  // capture weapon-attacks-sgs-…-dragon-pickaxe-packet-data.txt, by tick.
  it.each([
    [11806, 'melee_crush', 7054], // Saradomin godsword Smash, 370
    [11802, 'melee_crush', 7054], // Armadyl godsword Smash, 876
    [20374, 'melee_crush', 7054], // Zamorak godsword (or), same family, 981
    [4587, 'melee_stab', 386], // Dragon scimitar Lunge, 842
    [27690, 'melee_stab', 386], // Voidwaker Lunge, 1049
    [13652, 'melee_stab', 1067], // Dragon claws Lunge, 601
    [22978, 'melee_crush', 8290], // Dragon hunter lance Pound, 711
    [11824, 'melee_crush', 1710], // Zamorakian spear Pound, 734
    [11920, 'melee_crush', 400], // Dragon pickaxe Smash, 1084
    [11920, 'melee_stab', 401], // Dragon pickaxe Spike, 1074
  ] as const)('animates %i %s with %i', (weaponId, attackKind, expected) => {
    expect(getWeaponStyleAttackAnimation(weaponId, attackKind)).toBe(expected);
  });
});

describe('Blade of Saeldor, never captured: the shared slash-sword set', () => {
  it.each([23995, 24551, 25870])('lunges item %i with human_sword_stab and slashes with the sword swing', (id) => {
    expect(getWeaponStyleAttackAnimation(id, 'melee_stab')).toBe(386);
    expect(getWeaponStyleAttackAnimation(id, 'melee_slash')).toBeUndefined();
    expect(getWeaponAnimationSetWithFallbacks(id).find((set) => set.attack !== undefined)?.attack).toBe(390);
  });
});

describe('Arkan blade: the shared slash-sword set, observed in game (community encounter recordings)', () => {
  it('lunges with human_sword_stab and slashes with the sword swing', () => {
    expect(getWeaponStyleAttackAnimation(30955, 'melee_stab')).toBe(386);
    expect(getWeaponStyleAttackAnimation(30955, 'melee_slash')).toBeUndefined();
    expect(getWeaponAnimationSetWithFallbacks(30955).find((set) => set.attack !== undefined)?.attack).toBe(390);
  });
});

describe("Dharok's greataxe: gameval clips with swapped names", () => {
  // Observed in game (community encounter recordings): Hack plays 2067, BARROW_DHAROK_CRUSH, and
  // Smash 2066, BARROW_DHAROK_SLASH, as on the Soulreaper axe. Chop and Block are slash, like Hack.
  it('plays 2067 on Chop, Hack and Block and 2066 on Smash', () => {
    expect(getWeaponStyleAttackAnimation(4718, 'melee_slash')).toBe(2067);
    expect(getWeaponStyleAttackAnimation(4718, 'melee_crush')).toBe(2066);
  });

  it('carries its own swing, ready, walk and run, rather than the unarmed set', () => {
    // BARROW_DHAROK_READY 2065, _WALK 2064, _RUN 11466.
    expect(getWeaponAnimationSetWithFallbacks(4718)[0]).toMatchObject({
      idle: 2065,
      walk: 2064,
      run: 11466,
      attack: 2067,
    });
  });
});

describe('style attack animations from the soulreaper/fang/warhammer/axe/halberd capture', () => {
  // capture weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt, by tick.
  it.each([
    [28338, 'melee_slash', 10172], // Soulreaper axe Chop/Hack/Block, ancient_axe_crush, 440
    [28338, 'melee_crush', 10171], // Soulreaper axe Smash, ancient_axe_slash, 454
    [26219, 'melee_stab', 9471], // Osmumten's fang Stab/Lunge/Block, 497
    [27246, 'melee_slash', 390], // Osmumten's fang (or) Slash, 511
    [28810, 'melee_slash', 7004], // Zombie axe Chop/Hack/Block, 560
    [28810, 'melee_crush', 3852], // Zombie axe Smash, 572
    [29796, 'melee_stab', 428], // Noxious halberd Jab/Fend, 596
    [29796, 'melee_slash', 440], // Noxious halberd Swipe, 602
  ] as const)('animates %i %s with %i', (weaponId, attackKind, expected) => {
    expect(getWeaponStyleAttackAnimation(weaponId, attackKind)).toBe(expected);
  });

  // No usable attack clip in their generated sets: without a row these punched.
  it.each([
    [13576, 401], // Dragon warhammer, every style human_blunt_pound, 532-545
    [28338, 10172],
    [28810, 7004],
  ])('gives %i its own swing (%i) rather than the unarmed punch', (weaponId, expected) => {
    expect(getWeaponAnimationSetWithFallbacks(weaponId).find((set) => set.attack !== undefined)?.attack).toBe(expected);
  });
});

describe('halberds', () => {
  const HALBERDS = [3190, 3202, 3204, 28049, 6599, 23987, 23989, 24125, 23849, 23897, 33178] as const;

  // Jab and Fend are the Noxious halberd's captured 428; Swipe 440 is also observed in game (community
  // encounter recordings) on the crystal halberd. They used to swing the staff's 419 or punch.
  it.each(HALBERDS)('swings %i with human_spear_spike on Jab and Fend and human_scythe_sweep on Swipe', (weaponId) => {
    expect(getWeaponStyleAttackAnimation(weaponId, 'melee_stab')).toBe(428);
    expect(getWeaponStyleAttackAnimation(weaponId, 'melee_slash')).toBe(440);
    expect(getWeaponAnimationSetWithFallbacks(weaponId).find((set) => set.attack !== undefined)?.attack).toBe(440);
  });

  it.each(HALBERDS)('stands, moves and blocks %i on the halberd clips', (weaponId) => {
    expect(getWeaponAnimationSetWithFallbacks(weaponId)[0]).toMatchObject({
      idle: 813,
      walk: 1205,
      run: 1210,
      walkBack: 1206,
      turnLeft: 1207,
      turnRight: 1208,
      turn180: 1209,
    });
    expect(getPlayerBlockAnimations(weaponId, undefined)[0]).toBe(430);
  });

  it('keeps the category rule off other weapons', () => {
    expect(getWeaponStyleAttackAnimation(22978, 'melee_stab')).toBe(8288);
    expect(getWeaponStyleAttackAnimation(4151, 'melee_stab')).toBeUndefined();
  });
});

describe('Soulreaper axe stance', () => {
  // RuneLite gameval AnimationID ANCIENT_AXE_IDLE / _WALK / _RUN: the axe is carried over the shoulder.
  it.each([28338, 33335])('carries item %i on its own idle, walk and run', (weaponId) => {
    expect(getWeaponAnimationSetWithFallbacks(weaponId)[0]).toMatchObject({ idle: 10169, walk: 10170, run: 11170 });
  });
});

describe('attack-only rows keep the generated poses', () => {
  it('leaves the Dragon warhammer on its generated set, ahead of the row that adds its swing', () => {
    const [generated, override] = getWeaponAnimationSetWithFallbacks(13576);
    expect(generated).toMatchObject({ idle: 808, walk: 819, run: 824, attack: undefined });
    expect(override?.attack).toBe(401);
  });
});

describe('Ghrazi rapier attack animation', () => {
  it.each([22324, 25734])('stabs item %i with ghrazi_rapier_attack, as every captured Lunge does', (itemId) => {
    expect(getWeaponStyleAttackAnimation(itemId, 'melee_stab')).toBe(8145);
  });

  it('slashes with the standard sword swing, the only style the unique clip did not replace', () => {
    expect(getWeaponStyleAttackAnimation(22324, 'melee_slash')).toBeUndefined();
    expect(getWeaponAnimationSetWithFallbacks(22324).find((set) => set.attack !== undefined)?.attack).toBe(390);
  });
});

describe('cosmetic animation inheritance', () => {
  it.each(EQUIPMENT_COMBAT_FAMILIES)('uses state-base animation candidates for family $baseId', ({
    baseId,
    variantIds,
  }) => {
    for (const variantId of variantIds) {
      expect(getWeaponAnimationSetWithFallbacks(variantId), String(variantId)).toEqual(
        getWeaponAnimationSetWithFallbacks(baseId),
      );
      expect(getPlayerBlockAnimations(undefined, variantId), String(variantId)).toEqual(
        getPlayerBlockAnimations(undefined, baseId),
      );
    }
  });
});

describe('weapon animation turn mappings', () => {
  it('uses the OSRS 180-degree turn for the default unarmed set, distinct from walking back', () => {
    expect(DEFAULT_ANIMATION_SET.turn180).toBe(823);
    expect(DEFAULT_ANIMATION_SET.turn180).not.toBe(DEFAULT_ANIMATION_SET.walkBack);
  });
});

describe('Elder maul attack animation', () => {
  it.each([21003, 27100])('resolves the crush swing for item %i, not the unarmed punch', (itemId) => {
    // 21003's generated attackStyle1 is -1, so without the item override the
    // swing would fall through the 'blunt' category to the unarmed punch.
    const attack = getWeaponAnimationSetWithFallbacks(itemId)
      .map((set) => set.attack)
      .find((seq) => seq !== undefined);
    expect(attack).toBe(7516);
    expect(attack).not.toBe(DEFAULT_ANIMATION_SET.attack);
  });
});

describe("Inquisitor's mace attack animation", () => {
  it('resolves the crush swing, not the unarmed punch', () => {
    // Same shape as the elder maul above: 24417's generated set carries the crush
    // animation in attackStyle2 while mainAttack and attackStyle1 are both -1, so the swing
    // would fall through to the unarmed punch. Both glyphic captures play
    // `human_inquisitors_mace_crush (4503)` on every attack tick.
    const attack = getWeaponAnimationSetWithFallbacks(24417)
      .map((set) => set.attack)
      .find((seq) => seq !== undefined);
    expect(attack).toBe(4503);
    expect(attack).not.toBe(DEFAULT_ANIMATION_SET.attack);
  });
});

describe('player block animation', () => {
  /**
   * The offhand decides the flinch, and the weapon only gets a say when it declines. Each row
   * is a real setup out of the Yama captures paired with the animation that capture actually
   * plays, so the suite fails if the ordering drifts back to being weapon-only.
   */
  it.each([
    { what: 'Emberlight + avernic defender', weapon: 29796, shield: 22322, expected: 4177 },
    { what: "Inquisitor's mace + avernic defender", weapon: 24417, shield: 22322, expected: 4177 },
    { what: 'rune defender is a defender too', weapon: 24417, shield: 8850, expected: 4177 },
    { what: 'ordinary shield blocks as a shield', weapon: 24417, shield: 27251, expected: 1156 },
  ])('$what', ({ weapon, shield, expected }) => {
    expect(getPlayerBlockAnimations(weapon, shield)[0]).toBe(expected);
  });

  it('lets a god book decline, so the weapon flinches instead', () => {
    // rsmod skips an offhand whose defend_anim IS the unarmed block, and the completed god
    // books carry exactly that — so a book must NOT contribute a clip of its own. 420 here
    // would be `human_stafforb_block`, a weapon animation no source ties to books.
    expect(getPlayerBlockAnimations(24417, 3840)).toEqual(getPlayerBlockAnimations(24417, undefined));
    expect(getPlayerBlockAnimations(24417, 3840)).not.toContain(420);
  });

  it('ends every chain at the unarmed block so a flinch always resolves', () => {
    // The Inquisitor's mace has no block of its own, so without the unarmed tail the
    // chain resolves to nothing and the player never flinches.
    const chain = getPlayerBlockAnimations(24417, undefined);
    expect(chain[chain.length - 1]).toBe(424);
    expect(getPlayerBlockAnimations(undefined, undefined)).toEqual([424]);
  });

  it("gives Dinh's bulwark its own flinch", () => {
    // Two-handed, so it never competes with an offhand; the row exists because the generated table has none.
    expect(getPlayerBlockAnimations(21015, undefined)[0]).toBe(7512);
  });

  // Observed in game (community encounter recordings), the weapon with no offhand.
  it.each([
    [12926, 430],
    [28688, 430],
    [27275, 420],
    [31113, 420],
    [24422, 420],
    [22978, 420],
    [21006, 415],
    [13263, 1666],
    [22325, 435],
    [25736, 435],
    [21003, 7517],
    [27100, 7517],
    [28810, 397],
    [29796, 430],
    [23987, 430],
    [11804, 7056],
    [20370, 7056],
    [20372, 7056],
    [20374, 7056],
  ])('blocks with %i as observed: %i', (weapon, expected) => {
    expect(getPlayerBlockAnimations(weapon, undefined)[0]).toBe(expected);
  });

  it("blocks with Ghommal's avernic defender 5 as a defender", () => {
    for (const shield of [27550, 27551]) expect(getPlayerBlockAnimations(22978, shield)[0]).toBe(4177);
  });

  it('lets the Book of the dead decline, so the weapon flinches instead', () => {
    expect(getPlayerBlockAnimations(31113, 25818)[0]).toBe(420);
    expect(getPlayerBlockAnimations(11785, 25818)).toEqual(getPlayerBlockAnimations(11785, undefined));
  });
});

describe('observed stances', () => {
  // Observed in game (community encounter recordings): the staff set.
  it.each([12926, 28688])('stands, walks and runs blowpipe %i on the staff set', (weaponId) => {
    expect(getWeaponAnimationSetWithFallbacks(weaponId)[0]).toMatchObject({
      idle: 813,
      turn180: 1209,
      walk: 1205,
      walkBack: 1206,
      turnLeft: 1207,
      turnRight: 1208,
      run: 1210,
    });
  });

  it.each([28338, 33335])('turns Soulreaper axe %i on the spot with its ready clip', (weaponId) => {
    expect(getWeaponAnimationSetWithFallbacks(weaponId)[0]?.turn180).toBe(10169);
  });
});

describe('daggers, the crimson kisten and the sulphur blades, observed in game (community encounter recordings)', () => {
  it.each([1215, 1231, 5680, 5698])('lunges dragon dagger %i and hacks with the dagger clips', (id) => {
    expect(getWeaponStyleAttackAnimation(id, 'melee_stab')).toBe(376);
    expect(getWeaponStyleAttackAnimation(id, 'melee_slash')).toBe(377);
  });

  it.each([
    8872, 8874, 8876, 8878,
  ])('stabs bone dagger %i with the sword stab and slashes with the sword slash', (id) => {
    expect(getWeaponStyleAttackAnimation(id, 'melee_stab')).toBe(386);
    expect(getWeaponStyleAttackAnimation(id, 'melee_slash')).toBe(390);
  });

  it.each([
    1215, 1231, 5680, 5698, 8872, 8874, 8876, 8878,
  ])('stands dagger %i on the default poses and blocks with the dagger block', (id) => {
    const [first] = getWeaponAnimationSetWithFallbacks(id);
    expect(first).toMatchObject({ idle: 808, walk: 819, run: 824, turn180: 823 });
    expect(getPlayerBlockAnimations(id, undefined)[0]).toBe(378);
    // A defender still flinches with its own clip.
    expect(getPlayerBlockAnimations(id, 12954)[0]).toBe(4177);
  });

  it('swings the crimson kisten with its attack on crush and its original clip on Spike', () => {
    expect(getWeaponStyleAttackAnimation(33631, 'melee_crush')).toBe(14253);
    expect(getWeaponStyleAttackAnimation(33631, 'melee_stab')).toBe(566);
  });

  it('stands, walks, runs and blocks the crimson kisten on its own clips', () => {
    expect(getWeaponAnimationSetWithFallbacks(33631)[0]).toEqual({
      idle: 14251,
      walk: 14252,
      run: 14254,
      walkBack: 14252,
      turnLeft: 14252,
      turnRight: 14252,
      turn180: 14252,
      attack: 14253,
      block: 14257,
    });
    expect(getPlayerBlockAnimations(33631, undefined)[0]).toBe(14257);
  });

  it("swings the sulphur blades with Torag's crush clip on every style and blocks with the sword", () => {
    expect(getWeaponStyleAttackAnimation(29084, 'melee_slash')).toBe(2068);
    expect(getWeaponStyleAttackAnimation(29084, 'melee_stab')).toBe(2068);
    expect(getWeaponAnimationSetWithFallbacks(29084)[0]).toMatchObject({ idle: 808, walk: 819, run: 824 });
    expect(getPlayerBlockAnimations(29084, undefined)[0]).toBe(388);
  });

  it.each([
    28988, 29849,
  ])('poses %i, the Blue Moon spear, on the Zamorakian spear set and swings Fend on its captured clip', (id) => {
    expect(getWeaponAnimationSetWithFallbacks(id)[0]).toEqual({
      idle: 1713,
      walk: 1703,
      run: 1707,
      walkBack: 1704,
      turnLeft: 1706,
      turnRight: 1705,
      turn180: 1702,
      attack: 1712,
      block: 415,
    });
    expect(getPlayerBlockAnimations(id, undefined)[0]).toBe(415);
    // Fend is Break Shackles' captured 1710; Jab and Swipe are the Zamorakian spear's (UNVERIFIED).
    expect(getWeaponStyleAttackAnimation(id, 'melee_crush')).toBe(1710);
    expect(getWeaponStyleAttackAnimation(id, 'melee_stab')).toBe(1711);
    expect(getWeaponStyleAttackAnimation(id, 'melee_slash')).toBe(1712);
  });
});

describe("the Fractured Archive's weapon animations", () => {
  // RuneLite gameval TFA_HUMAN_* (commit 31bc6440), body type A, observed in game (community
  // encounter recordings): the poses and block in `weaponAnimations.ts`.
  it.each([
    [34715, { idle: 15118, walk: 15119, run: 15121, walkBack: 15120, turn180: 15119, attack: 15123, block: 15133 }],
    [34681, { idle: 15110, walk: 15111, run: 15112, walkBack: 4227, turn180: 823, attack: 15116, block: 424 }],
  ])('poses %i on its own clips', (weaponId, expected) => {
    expect(getWeaponAnimationSetWithFallbacks(weaponId)[0]).toMatchObject(expected);
    expect(getPlayerBlockAnimations(weaponId, undefined)[0]).toBe(expected.block);
  });
});
