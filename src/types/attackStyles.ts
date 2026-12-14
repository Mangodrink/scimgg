/**
 * OSRS Attack Style data model.
 *
 * Sources: OSRS Wiki Weapons/Types and Combat_Options; RuneLite
 * AttackStyle.java / WeaponType.
 */
import { BONE_DAGGER_IDS, DRAGON_DAGGER_IDS, forEachId } from '../data/daggers';
import { getEquipmentCombatBaseId } from '../data/equipmentCombatFamilies';
import { getSpellCastInfo } from '../data/spellCatalog';
import { DEFAULT_SPELLBOOK, type SpellbookType } from './spellbook';

export type AttackType = 'Stab' | 'Slash' | 'Crush' | 'Ranged' | 'Magic' | 'None';

export type CombatStyle =
  | 'Accurate'
  | 'Aggressive'
  | 'Defensive'
  | 'Controlled'
  | 'Rapid'
  | 'Longrange'
  | 'Casting'
  | 'Defensive Casting'
  | 'Other'
  | 'None';

export interface AttackStyleOption {
  name: string;
  attackType: AttackType;
  combatStyle: CombatStyle;
  /**
   * Icon filename, relative to /assets/ui/combat-styles/. Absent where the cache has no sprite for
   * the style (the defensive-autocast composite), so its button shows only the label.
   */
  icon?: string;
  /**
   * The style's own attack speed in ticks, replacing the weapon's. Only the Extending Chain Mace's
   * Smash has one: 3 ticks while its Thrusts keep the weapon's 5 (Module:CombatStyles, rev 15399017).
   */
  attackSpeed?: number;
}

export interface WeaponCategory {
  name: string;
  styles: AttackStyleOption[];
}

/** The styles array follows the button layout order (top-left, top-right, bottom-left, bottom-right). */
export const WEAPON_CATEGORIES: Record<string, WeaponCategory> = {
  '2h_sword': {
    name: '2h Sword',
    styles: [
      { name: 'Chop', attackType: 'Slash', combatStyle: 'Accurate', icon: '2h_chop.png' },
      { name: 'Slash', attackType: 'Slash', combatStyle: 'Aggressive', icon: '2h_slash.png' },
      { name: 'Smash', attackType: 'Crush', combatStyle: 'Aggressive', icon: '2h_smash.png' },
      { name: 'Block', attackType: 'Slash', combatStyle: 'Defensive', icon: '2h_block.png' },
    ],
  },
  axe: {
    name: 'Axe',
    styles: [
      { name: 'Chop', attackType: 'Slash', combatStyle: 'Accurate', icon: 'axe_chop.png' },
      { name: 'Hack', attackType: 'Slash', combatStyle: 'Aggressive', icon: 'axe_hack.png' },
      { name: 'Smash', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'axe_smash.png' },
      { name: 'Block', attackType: 'Slash', combatStyle: 'Defensive', icon: 'axe_block.png' },
    ],
  },
  banner: {
    name: 'Banner',
    styles: [
      { name: 'Lunge', attackType: 'Stab', combatStyle: 'Accurate', icon: 'banner_lunge.png' },
      { name: 'Swipe', attackType: 'Slash', combatStyle: 'Aggressive', icon: 'banner_swipe.png' },
      { name: 'Pound', attackType: 'Crush', combatStyle: 'Controlled', icon: 'banner_pound.png' },
      { name: 'Block', attackType: 'Stab', combatStyle: 'Defensive', icon: 'banner_block.png' },
    ],
  },
  blunt: {
    name: 'Blunt',
    styles: [
      { name: 'Pound', attackType: 'Crush', combatStyle: 'Accurate', icon: 'blunt_pound.png' },
      { name: 'Pummel', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'blunt_pummel.png' },
      { name: 'Block', attackType: 'Crush', combatStyle: 'Defensive', icon: 'blunt_block.png' },
    ],
  },
  bludgeon: {
    name: 'Bludgeon',
    styles: [
      { name: 'Pound', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'bludgeon_pound.png' },
      { name: 'Pummel', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'bludgeon_pummel.png' },
      { name: 'Smash', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'bludgeon_smash.png' },
    ],
  },
  bulwark: {
    name: 'Bulwark',
    styles: [
      { name: 'Pummel', attackType: 'Crush', combatStyle: 'Accurate', icon: 'bulwark_pummel.png' },
      { name: 'Block', attackType: 'None', combatStyle: 'None', icon: 'bulwark_block.png' },
    ],
  },
  claw: {
    name: 'Claw',
    styles: [
      { name: 'Chop', attackType: 'Slash', combatStyle: 'Accurate', icon: 'claw_chop.png' },
      { name: 'Slash', attackType: 'Slash', combatStyle: 'Aggressive', icon: 'claw_slash.png' },
      { name: 'Lunge', attackType: 'Stab', combatStyle: 'Controlled', icon: 'claw_lunge.png' },
      { name: 'Block', attackType: 'Slash', combatStyle: 'Defensive', icon: 'claw_block.png' },
    ],
  },
  partisan: {
    name: 'Partisan',
    styles: [
      { name: 'Stab', attackType: 'Stab', combatStyle: 'Accurate', icon: 'partisan_stab.png' },
      { name: 'Lunge', attackType: 'Stab', combatStyle: 'Aggressive', icon: 'partisan_lunge.png' },
      { name: 'Pound', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'partisan_pound.png' },
      { name: 'Block', attackType: 'Stab', combatStyle: 'Defensive', icon: 'partisan_block.png' },
    ],
  },
  pickaxe: {
    name: 'Pickaxe',
    styles: [
      { name: 'Spike', attackType: 'Stab', combatStyle: 'Accurate', icon: 'pickaxe_spike.png' },
      { name: 'Impale', attackType: 'Stab', combatStyle: 'Aggressive', icon: 'pickaxe_impale.png' },
      { name: 'Smash', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'pickaxe_smash.png' },
      { name: 'Block', attackType: 'Stab', combatStyle: 'Defensive', icon: 'pickaxe_block.png' },
    ],
  },
  polearm: {
    name: 'Polearm',
    styles: [
      { name: 'Jab', attackType: 'Stab', combatStyle: 'Controlled', icon: 'polearm_jab.png' },
      { name: 'Swipe', attackType: 'Slash', combatStyle: 'Aggressive', icon: 'polearm_swipe.png' },
      { name: 'Fend', attackType: 'Stab', combatStyle: 'Defensive', icon: 'polearm_fend.png' },
    ],
  },
  scythe: {
    name: 'Scythe',
    styles: [
      { name: 'Reap', attackType: 'Slash', combatStyle: 'Accurate', icon: 'scythe_reap.png' },
      { name: 'Chop', attackType: 'Slash', combatStyle: 'Aggressive', icon: 'scythe_chop.png' },
      { name: 'Jab', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'scythe_jab.png' },
      { name: 'Block', attackType: 'Slash', combatStyle: 'Defensive', icon: 'scythe_block.png' },
    ],
  },
  slash_sword: {
    name: 'Slash Sword',
    styles: [
      { name: 'Chop', attackType: 'Slash', combatStyle: 'Accurate', icon: 'slash_sword_chop.png' },
      { name: 'Slash', attackType: 'Slash', combatStyle: 'Aggressive', icon: 'slash_sword_slash.png' },
      { name: 'Lunge', attackType: 'Stab', combatStyle: 'Controlled', icon: 'slash_sword_lunge.png' },
      { name: 'Block', attackType: 'Slash', combatStyle: 'Defensive', icon: 'slash_sword_block.png' },
    ],
  },
  spear: {
    name: 'Spear',
    styles: [
      { name: 'Lunge', attackType: 'Stab', combatStyle: 'Controlled', icon: 'spear_lunge.png' },
      { name: 'Swipe', attackType: 'Slash', combatStyle: 'Controlled', icon: 'spear_swipe.png' },
      { name: 'Pound', attackType: 'Crush', combatStyle: 'Controlled', icon: 'spear_pound.png' },
      { name: 'Block', attackType: 'Stab', combatStyle: 'Defensive', icon: 'spear_block.png' },
    ],
  },
  spiked: {
    name: 'Spiked',
    styles: [
      { name: 'Pound', attackType: 'Crush', combatStyle: 'Accurate', icon: 'spiked_pound.png' },
      { name: 'Pummel', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'spiked_pummel.png' },
      { name: 'Spike', attackType: 'Stab', combatStyle: 'Aggressive', icon: 'spiked_spike.png' },
      { name: 'Block', attackType: 'Crush', combatStyle: 'Defensive', icon: 'spiked_block.png' },
    ],
  },
  stab_sword: {
    name: 'Stab Sword',
    styles: [
      { name: 'Stab', attackType: 'Stab', combatStyle: 'Accurate', icon: 'stab_sword_stab.png' },
      { name: 'Lunge', attackType: 'Stab', combatStyle: 'Aggressive', icon: 'stab_sword_lunge.png' },
      { name: 'Slash', attackType: 'Slash', combatStyle: 'Aggressive', icon: 'stab_sword_slash.png' },
      { name: 'Block', attackType: 'Stab', combatStyle: 'Defensive', icon: 'stab_sword_block.png' },
    ],
  },
  unarmed: {
    name: 'Unarmed',
    styles: [
      { name: 'Punch', attackType: 'Crush', combatStyle: 'Accurate', icon: 'unarmed_punch.png' },
      { name: 'Kick', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'unarmed_kick.png' },
      { name: 'Block', attackType: 'Crush', combatStyle: 'Defensive', icon: 'unarmed_block.png' },
    ],
  },
  whip: {
    name: 'Whip',
    styles: [
      // /w/Abyssal_whip § Combat styles: Flick is Accurate and Lash is Controlled; there is no Aggressive.
      { name: 'Flick', attackType: 'Slash', combatStyle: 'Accurate', icon: 'whip_flick.png' },
      { name: 'Lash', attackType: 'Slash', combatStyle: 'Controlled', icon: 'whip_lash.png' },
      { name: 'Deflect', attackType: 'Slash', combatStyle: 'Defensive', icon: 'whip_deflect.png' },
    ],
  },
  bow: {
    name: 'Bow',
    styles: [
      { name: 'Accurate', attackType: 'Ranged', combatStyle: 'Accurate', icon: 'bow_accurate.png' },
      { name: 'Rapid', attackType: 'Ranged', combatStyle: 'Rapid', icon: 'bow_rapid.png' },
      { name: 'Longrange', attackType: 'Ranged', combatStyle: 'Longrange', icon: 'bow_longrange.png' },
    ],
  },
  crossbow: {
    name: 'Crossbow',
    styles: [
      { name: 'Accurate', attackType: 'Ranged', combatStyle: 'Accurate', icon: 'crossbow_accurate.png' },
      { name: 'Rapid', attackType: 'Ranged', combatStyle: 'Rapid', icon: 'crossbow_rapid.png' },
      { name: 'Longrange', attackType: 'Ranged', combatStyle: 'Longrange', icon: 'crossbow_longrange.png' },
    ],
  },
  thrown: {
    name: 'Thrown',
    styles: [
      { name: 'Accurate', attackType: 'Ranged', combatStyle: 'Accurate', icon: 'thrown_accurate.png' },
      { name: 'Rapid', attackType: 'Ranged', combatStyle: 'Rapid', icon: 'thrown_rapid.png' },
      { name: 'Longrange', attackType: 'Ranged', combatStyle: 'Longrange', icon: 'thrown_longrange.png' },
    ],
  },
  // The fuses are Accurate, Rapid and Longrange stances. No chinchompa style icons are mirrored, so
  // the thrown ones stand in.
  chinchompa: {
    name: 'Chinchompas',
    styles: [
      { name: 'Short fuse', attackType: 'Ranged', combatStyle: 'Accurate', icon: 'thrown_accurate.png' },
      { name: 'Medium fuse', attackType: 'Ranged', combatStyle: 'Rapid', icon: 'thrown_rapid.png' },
      { name: 'Long fuse', attackType: 'Ranged', combatStyle: 'Longrange', icon: 'thrown_longrange.png' },
    ],
  },
  staff: {
    name: 'Staff',
    styles: [
      { name: 'Bash', attackType: 'Crush', combatStyle: 'Accurate', icon: 'staff_bash.png' },
      { name: 'Pound', attackType: 'Crush', combatStyle: 'Aggressive', icon: 'staff_pound.png' },
      { name: 'Focus', attackType: 'Crush', combatStyle: 'Defensive', icon: 'staff_focus.png' },
      { name: 'Spell', attackType: 'Magic', combatStyle: 'Casting', icon: 'staff_spell.png' },
      { name: 'Spell', attackType: 'Magic', combatStyle: 'Defensive Casting' },
    ],
  },
  // Module:CombatStyles (rev 15399017), 'Bladed Staff'. The wiki's bladed staff style icons are
  // pixel-identical to the staff ones, so those stand in. docs/research/blue-moon-spear.md.
  bladed_staff: {
    name: 'Bladed Staff',
    styles: [
      { name: 'Jab', attackType: 'Stab', combatStyle: 'Accurate', icon: 'staff_bash.png' },
      { name: 'Swipe', attackType: 'Slash', combatStyle: 'Aggressive', icon: 'staff_pound.png' },
      { name: 'Fend', attackType: 'Crush', combatStyle: 'Defensive', icon: 'staff_focus.png' },
      { name: 'Spell', attackType: 'Magic', combatStyle: 'Casting', icon: 'staff_spell.png' },
      { name: 'Spell', attackType: 'Magic', combatStyle: 'Defensive Casting' },
    ],
  },
  powered_staff: {
    name: 'Powered Staff',
    styles: [
      { name: 'Accurate', attackType: 'Magic', combatStyle: 'Accurate', icon: 'powered_staff_accurate.png' },
      { name: 'Longrange', attackType: 'Magic', combatStyle: 'Longrange', icon: 'powered_staff_longrange.png' },
    ],
  },
  // Module:CombatStyles (rev 15399017): 'Extending Chain Mace' is Thrust (crush, Accurate), Thrust
  // (crush, Aggressive) and Smash (crush, Aggressive). Its style sprites are not mirrored, so its
  // buttons show only the label.
  extending_chain_mace: {
    name: 'Extending Chain Mace',
    styles: [
      { name: 'Thrust', attackType: 'Crush', combatStyle: 'Accurate' },
      { name: 'Thrust', attackType: 'Crush', combatStyle: 'Aggressive' },
      { name: 'Smash', attackType: 'Crush', combatStyle: 'Aggressive', attackSpeed: 3 },
    ],
  },
};

/** The live client derives this from Varbit 357 (Enum 3908); this static table stands in for it. */
export const ITEM_WEAPON_CATEGORY: Record<number, string> = {
  29594: 'staff',

  29589: 'slash_sword',

  11802: '2h_sword', // Armadyl godsword
  11804: '2h_sword', // Bandos godsword
  11806: '2h_sword', // Saradomin godsword
  11808: '2h_sword', // Zamorak godsword
  26233: '2h_sword', // Ancient godsword
  20593: '2h_sword', // Armadyl godsword (or)

  4587: 'slash_sword', // Dragon scimitar
  27690: 'slash_sword', // Voidwaker
  // Blade of Saeldor and its (c); the (c) colors resolve through their family base.
  // /w/Blade_of_Saeldor: CombatStyles Slash Sword, speed 4, range 1, no special attack.
  23995: 'slash_sword',
  24551: 'slash_sword',
  // Arkan blade (/w/Arkan_blade): CombatStyles Slash Sword, speed 4, range 1.
  30955: 'slash_sword',
  // Sulphur blades (/w/Sulphur_blades, rev 15192275): CombatStyles Slash Sword, speed 4, range 1.
  29084: 'slash_sword',
  22324: 'stab_sword', // Ghrazi rapier
  // Dragon and bone daggers: CombatStyles Stab Sword, speed 4, range 1 (/w/Dragon_dagger, rev
  // 15182980; /w/Bone_dagger, rev 15320268).
  ...forEachId(DRAGON_DAGGER_IDS, 'stab_sword'),
  ...forEachId(BONE_DAGGER_IDS, 'stab_sword'),

  4151: 'whip', // Abyssal whip
  12006: 'whip', // Abyssal tentacle

  13576: 'blunt', // Dragon warhammer
  21003: 'blunt', // Elder maul

  28338: 'axe', // Soulreaper axe
  28810: 'axe', // Zombie axe
  // Dharok's greataxe, undegraded only (/w/Dharok's_greataxe: Axe styles, 7 ticks, range 1). Its
  // degraded copies are not in the catalog; degradation is not modeled.
  4718: 'axe',

  // Obligator (/w/Obligator, rev 15416856): CombatStyles Extending Chain Mace, speed 5 (Smash 3), range 1.
  34715: 'extending_chain_mace',

  22325: 'scythe', // Scythe of vitur
  22486: 'scythe', // Scythe of vitur (uncharged)
  25736: 'scythe',
  25738: 'scythe',
  25739: 'scythe',
  25741: 'scythe',
  28543: 'scythe',
  28545: 'scythe',

  11235: 'bow', // Dark bow
  20997: 'bow', // Twisted bow
  23983: 'bow', // Crystal bow
  24123: 'bow', // Crystal bow (new)
  25865: 'bow',
  25867: 'bow',
  27610: 'bow', // Venator bow (/w/Venator_bow: CombatStyles Bow, speed 5, range 6)
  29000: 'bow',
  29591: 'bow', // Scorching bow
  // Webweaver bow, charged (/w/Webweaver_bow, rev 15309891): CombatStyles Bow, speed 4, range 9. It
  // makes its own arrows. The uncharged bow (27652) cannot fire and stays uncategorized.
  27655: 'bow',

  9185: 'crossbow',
  11785: 'crossbow', // Armadyl crossbow
  21012: 'crossbow', // Dragon hunter crossbow
  26374: 'crossbow', // Zaryte crossbow
  // Ascension crossbows (/w/Ascension_crossbows, rev 15411492): CombatStyles Crossbow; speed 3 (2 on
  // Rapid) and range 6 (8 on Longrange) are the cache's weapon params.
  34681: 'crossbow',

  11905: 'powered_staff',
  11907: 'powered_staff', // Trident of the seas
  12899: 'powered_staff', // Trident of the swamp
  22288: 'powered_staff',
  22292: 'powered_staff',
  22323: 'powered_staff', // Sanguinesti staff
  22481: 'powered_staff',
  22552: 'powered_staff',
  22555: 'powered_staff',
  23898: 'powered_staff',
  23899: 'powered_staff',
  23900: 'powered_staff',
  25731: 'powered_staff',
  25733: 'powered_staff',
  27275: 'powered_staff', // Tumeken's shadow
  27277: 'powered_staff',
  27662: 'powered_staff', // Accursed sceptre (uncharged)
  27665: 'powered_staff', // Accursed sceptre (charged)
  28547: 'powered_staff',
  28549: 'powered_staff',
  28583: 'powered_staff',
  28585: 'powered_staff',
  28796: 'powered_staff',
  31113: 'powered_staff',
  31115: 'powered_staff',
  33314: 'powered_staff',
  33318: 'powered_staff',
  33322: 'powered_staff',
  33323: 'powered_staff',
  33326: 'powered_staff',
  // Dawnbringer (/w/Dawnbringer, rev 15235020): CombatStyles Powered Staff, speed 4, range 7.
  22516: 'powered_staff',

  12926: 'thrown', // Toxic blowpipe
  // Tonalztics of Ralos, charged: "a one-handed thrown weapon", CombatStyles Thrown
  // (/w/Tonalztics_of_Ralos, rev 15368852). Speed 7 and range 7 are the cache's weapon params.
  28922: 'thrown',

  10033: 'chinchompa', // Chinchompa
  10034: 'chinchompa', // Red chinchompa
  11959: 'chinchompa', // Black chinchompa

  6914: 'staff',
  4675: 'staff', // Ancient staff
  11791: 'staff', // Staff of the dead
  21006: 'staff',
  22296: 'staff', // Staff of light
  // Nightmare, Volatile and Eldritch Nightmare staves: Staff combat styles, 5-tick casts
  // (/w/Nightmare_staff, /w/Eldritch_Nightmare_staff). The Harmonised staff's 4-tick standard
  // autocasts (/w/Harmonised_Nightmare_staff, rev 15344005) are `getSpellCastSpeed`'s.
  24422: 'staff',
  24423: 'staff',
  24424: 'staff',
  24425: 'staff',
  // Twinflame staff (/w/Twinflame_staff, rev 15389683): Staff combat styles, speed 6; its double cast
  // and bonuses are `twinflame.ts`'s.
  30634: 'staff',
  27624: 'staff',
  27676: 'staff', // Accursed sceptre (au)
  27679: 'staff', // Accursed sceptre (a)
  30070: 'staff',
  // Blue Moon spear (/w/Blue_Moon_spear, rev 15355018): CombatStyles Bladed Staff, speed 5, range 1.
  // 29849, its Last Man Standing copy, is aliased to it in itemAliases.json, but that alias does not
  // reach `getEquipmentCombatBaseId`, so it needs its own row. It swings like the spear; its special
  // is unsupported (`registry.ts`). The Staff of the dead family, also bladed staves (/w/Bladed_staff),
  // stays on `staff` above.
  28988: 'bladed_staff',
  29849: 'bladed_staff',

  26219: 'stab_sword', // Osmumten's fang: Stab, Lunge, Slash, Block (/w/Osmumten's_fang)

  13652: 'claw', // Dragon claws
  29577: 'claw', // Burning claws

  23528: 'spiked', // Sarachnis cudgel
  24417: 'spiked', // Inquisitor's mace (/w/Inquisitor's_mace: CombatStyles Spiked, speed 4)
  28997: 'spiked',
  29850: 'spiked',
  30759: 'spiked', // Soulflame horn
  // Crimson kisten (/w/Crimson_kisten, rev 15396945): CombatStyles Spiked, speed 4, range 1; "now
  // correctly classified as a spiked weapon instead of an axe" since 8 July 2026.
  33631: 'spiked',

  11824: 'spear', // Zamorakian spear
  11889: 'spear', // Zamorakian hasta
  22978: 'spear', // Dragon hunter lance (actually polearm, but spear-like)

  23987: 'polearm', // Crystal halberd
  // Noxious halberd: Jab/Swipe/Fend; its 5-tick speed and 2-tile reach are the cache's weapon params.
  29796: 'polearm',
  // Every other halberd: "the only weapons in the polearm weapon category" (/w/Halberd, rev 15265274;
  // CombatStyles Polearm on /w/Dragon_halberd, rev 15395372, and /w/Crystal_halberd, rev 15414704).
  // Speed and reach are each item's cache params. The Dragon halberd (cr) is 3204's combat family.
  3190: 'polearm', // Bronze halberd
  3192: 'polearm', // Iron halberd
  3194: 'polearm', // Steel halberd
  3196: 'polearm', // Black halberd
  3198: 'polearm', // Mithril halberd
  3200: 'polearm', // Adamant halberd
  3202: 'polearm', // Rune halberd
  3204: 'polearm', // Dragon halberd
  6599: 'polearm', // White halberd
  23989: 'polearm', // Crystal halberd (inactive)
  24125: 'polearm', // Crystal halberd (new)
  23849: 'polearm', // Corrupted halberd (basic)
  23850: 'polearm', // Corrupted halberd (attuned)
  23851: 'polearm', // Corrupted halberd (perfected)
  23895: 'polearm', // Crystal halberd (basic)
  23896: 'polearm', // Crystal halberd (attuned)
  23897: 'polearm', // Crystal halberd (perfected)
  33178: 'polearm', // Noxious halberd (battle royale copy)

  11920: 'pickaxe', // Dragon pickaxe
  13243: 'pickaxe', // Infernal pickaxe

  13263: 'bludgeon', // Abyssal bludgeon

  21015: 'bulwark', // Dinh's bulwark
};

export interface AutocastSpellInfo {
  name: string;
  /** Interface sprite base name: lowercase, no extension, no size suffix. */
  icon: string;
  spellbook: SpellbookType;
  /** Attack range in tiles. */
  attackRange: number;
  /** Fixed hit delay in game ticks regardless of distance. Undefined = standard magic formula. */
  fixedHitDelay?: number;
}

const WEAPON_DEFAULT_AUTOCAST: Partial<Record<number, Partial<Record<SpellbookType, string>>>> = {
  4675: { ancient: 'Blood Barrage' },
  6914: { ancient: 'Blood Barrage' },
  21006: { ancient: 'Blood Barrage', arceuus: 'Dark Demonbane' },
  // "can autocast offensive standard spells as well as Ancient Magicks" (/w/Nightmare_staff);
  // the Volatile and Eldritch orbs keep that (/w/Eldritch_Nightmare_staff).
  24422: { ancient: 'Blood Barrage' },
  24424: { ancient: 'Blood Barrage' },
  24425: { ancient: 'Blood Barrage' },
  27624: { ancient: 'Blood Barrage' },
  29594: { arceuus: 'Dark Demonbane' },
  30070: { ancient: 'Blood Barrage' },
};

function getDefaultAutocastSpell(weaponId: number | undefined, spellbook: SpellbookType): AutocastSpellInfo | null {
  if (weaponId === undefined) return null;
  const spellName = WEAPON_DEFAULT_AUTOCAST[getEquipmentCombatBaseId(weaponId)]?.[spellbook];
  return spellName ? getSpellCastInfo(spellName) : null;
}

/** Categories whose default stance is chosen outright rather than by the scoring below. */
const CATEGORY_DEFAULT_COMBAT_STYLE: Readonly<Partial<Record<string, CombatStyle>>> = {
  whip: 'Accurate',
};

/**
 * A style's attack speed in ticks on a weapon that attacks every `weaponSpeed` ticks: its own speed
 * if it has one, a tick faster on ranged Rapid, 5 in a casting stance, otherwise the weapon's.
 */
export function getStyleAttackSpeed(style: AttackStyleOption, weaponSpeed: number): number {
  if (style.attackSpeed !== undefined) return style.attackSpeed;
  if (style.attackType === 'Ranged' && style.combatStyle === 'Rapid') return weaponSpeed - 1;
  if (style.combatStyle === 'Casting' || style.combatStyle === 'Defensive Casting') return 5;
  return weaponSpeed;
}

/**
 * Priority: autocast, a category's explicit default, fastest attack on a weapon of `weaponSpeed`
 * ticks, greatest range, greatest melee Strength stance bonus, then the first style in interface
 * order. Casting stances are only the autocast default: without a spell they do not attack.
 */
export function getDefaultAttackStyleIndex(
  weaponId: number | undefined,
  spellbook: SpellbookType = DEFAULT_SPELLBOOK,
  weaponSpeed = 4,
): number {
  if (findWeaponCategoryKey(weaponId) === undefined) return 0;

  const category = getWeaponCategory(weaponId);
  if (getDefaultAutocastSpell(weaponId, spellbook)) {
    const castingIndex = category.styles.findIndex((style) => style.combatStyle === 'Casting');
    if (castingIndex >= 0) return castingIndex;
  }

  const preferred = CATEGORY_DEFAULT_COMBAT_STYLE[getWeaponCategoryKey(weaponId)];
  const preferredIndex = category.styles.findIndex((style) => style.combatStyle === preferred);
  if (preferredIndex >= 0) return preferredIndex;

  let bestIndex = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const [index, style] of category.styles.entries()) {
    if (style.combatStyle === 'Casting' || style.combatStyle === 'Defensive Casting') continue;
    const ticksSaved = weaponSpeed - getStyleAttackSpeed(style, weaponSpeed);
    const rangeScore = style.combatStyle === 'Longrange' ? 10 : 0;
    const strengthScore = style.combatStyle === 'Aggressive' ? 3 : style.combatStyle === 'Controlled' ? 1 : 0;
    const score = ticksSaved * 100 + rangeScore + strengthScore;
    if (score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  }
  return bestIndex;
}

function isCastingStyle(weaponId: number | undefined, selectedStyleIndex: number): boolean {
  if (weaponId === undefined) return false;
  const style = getWeaponCategory(weaponId).styles[selectedStyleIndex];
  if (!style) return false;
  return style.combatStyle === 'Casting' || style.combatStyle === 'Defensive Casting';
}

/** Prefer {@link resolveActiveSpell} in gameplay code — it honors the player's explicitly selected spell and only falls back to this table. */
export function getAutocastSpell(
  weaponId: number | undefined,
  selectedStyleIndex: number,
  spellbook: SpellbookType = DEFAULT_SPELLBOOK,
): AutocastSpellInfo | null {
  if (weaponId === undefined) return null;
  if (!isCastingStyle(weaponId, selectedStyleIndex)) return null;
  return getDefaultAutocastSpell(weaponId, spellbook);
}

export interface ActiveSpellSelection {
  readonly weaponId: number | undefined;
  readonly selectedStyleIndex: number;
  readonly selectedSpell: string | null | undefined;
  readonly spellbook: SpellbookType;
}

/** Melee and ranged styles keep their weapon range and hit-delay model even when their loadout has a spell selected for its magic switch. */
export function resolveActiveSpell({
  weaponId,
  selectedStyleIndex,
  selectedSpell,
  spellbook,
}: ActiveSpellSelection): AutocastSpellInfo | null {
  if (!isCastingStyle(weaponId, selectedStyleIndex)) return null;

  if (selectedSpell) {
    const info = getSpellCastInfo(selectedSpell);
    if (info) {
      return {
        name: info.name,
        icon: info.icon,
        spellbook: info.spellbook,
        attackRange: info.attackRange,
        ...(info.fixedHitDelay === undefined ? {} : { fixedHitDelay: info.fixedHitDelay }),
      };
    }
  }

  return getDefaultAutocastSpell(weaponId, spellbook);
}

export function findWeaponCategoryKey(weaponId: number | undefined): string | undefined {
  return weaponId === undefined ? undefined : ITEM_WEAPON_CATEGORY[getEquipmentCombatBaseId(weaponId)];
}

export function getWeaponCategoryKey(weaponId: number | undefined): string {
  return findWeaponCategoryKey(weaponId) ?? 'unarmed';
}

export function getWeaponCategory(weaponId: number | undefined): WeaponCategory {
  if (weaponId === undefined) {
    return WEAPON_CATEGORIES.unarmed;
  }

  const categoryKey = findWeaponCategoryKey(weaponId);
  if (categoryKey && WEAPON_CATEGORIES[categoryKey]) {
    return WEAPON_CATEGORIES[categoryKey];
  }

  return WEAPON_CATEGORIES.unarmed;
}
