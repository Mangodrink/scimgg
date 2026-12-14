/**
 * Weapons we have checked ourselves, end to end: every aspect below is either backed by our own
 * evidence (a capture or an audit that cites one) or does not apply to the weapon. For a melee
 * weapon, the OSRS Wiki's Sound effects table and RuneLite gameval animations named for the weapon
 * are also accepted (docs/research/weapon-wiki-gameval-evidence.md), as are observations in the
 * community encounter recordings (`COMMUNITY_RECORDINGS`, described in that doc). A weapon missing
 * from this list is unverified unless explicitly listed in `WEAPON_VERIFICATION_LIMITATIONS`.
 * Both lists must still pass the automatic checks in `equipmentSupport.ts`, so a stale entry
 * cannot hide a regression.
 *
 * Keyed by exact item id, not by combat family: a cosmetic or charged variant can swing, sound or
 * fire differently (the Blazing blowpipe has its own animation), so each variant is listed only
 * once that variant's own evidence covers it: an observation, or the wiki and gameval evidence
 * above. The one exception is a family whose variants differ only in ids the cache names per
 * variant: the Bow of Faerdhinen colors share one recorded shot.
 *
 * A staff shows the spell it casts, and its own bash hardly matters, so its animation, sound and
 * projectile are `spell`: judged per spell in `spellVisuals.ts`, not per staff. What makes a staff
 * verified is the staff itself: its category, its passive, and its special attack if it has one.
 *
 * To add a fully verified weapon, cite evidence for all four aspects. A special attack must be
 * simulated, damage included, before a weapon with one can be listed in `VERIFIED_WEAPONS`.
 */

/**
 * What establishes an aspect: repo paths (optionally `#section`), `capture:<file name>` for one of
 * the private gameplay captures, cited by name, or `observed:<source>` for an in-game observation
 * cited generically, such as {@link COMMUNITY_RECORDINGS}.
 */
export type Evidence = readonly [string, ...string[]];

/**
 * Observed in game (community encounter recordings): client-side recordings that players shared
 * publicly, cited generically and never committed (docs/research/weapon-wiki-gameval-evidence.md
 * § Community encounter recordings). The values each one settles are noted beside the code.
 */
export const COMMUNITY_RECORDINGS = 'observed:community encounter recordings';

/** A staff's attack is the spell it casts, which is verified per spell rather than per staff. */
type SpellDriven = 'spell';

export interface WeaponVerification {
  readonly name: string;
  readonly animation: Evidence | SpellDriven;
  readonly sound: Evidence | SpellDriven;
  /** `none` for weapons that fire nothing of their own, such as melee. */
  readonly projectile: Evidence | 'none' | SpellDriven;
  /** `none` only for weapons without a special attack in OSRS. */
  readonly special: Evidence | 'none';
}

const SOUND_AUDIT = 'docs/architecture/audio-sound-ids.md#2-player-weapon-and-spell-sounds';
const MELEE_STYLES_CAPTURE =
  'capture:weapon-attacks-zamorakian-hasta-abyssal-bludgeon-sarachnis-cudgel-packet-data.txt';
const BLOWPIPE_BOWFA_CAPTURE = 'capture:blowpipe-spec-bowfa-attacks-packet-data.txt';
const CRYSTAL_BOW_OBSERVATION = 'docs/research/crystal-bow.md#shot';
const WIKI_GAMEVAL_EVIDENCE = 'docs/research/weapon-wiki-gameval-evidence.md';
const INFERNO_CAPTURE = 'capture:inferno-waves-69-zuk-packet-data.txt';
const BLUDGEON_SPECIAL_CAPTURE = 'capture:abyssal-bludgeon-special-attack-packet-data.txt';
const COLOSSEUM_CAPTURE = 'capture:colosseum-no-sol-packet-data.txt';
const YAMA_FORFEIT_BREATH_CAPTURE = 'capture:yama_forfeit_breath.txt';
const TOB_CAPTURE = 'capture:tob-hmt-5-packet-data-3.txt';
const INFERNO_ORNAMENT_BLOWPIPE_CAPTURE = 'capture:inferno-waves-(35ish)-to-68-packet-data.txt';
/** One or more swings on every attack style of each weapon it covers, plus several specials. */
const WEAPON_SWEEP_CAPTURE =
  'capture:weapon-attacks-sgs-elder-maul-burning-claws-tbow-emberlight-accursed-sceptre-ghrazi-rapier-dragon-claws-scythe-bowfa-whip-tentacle-dhl-zspear-hasta-dscim-ags-zgs-voidwaker-dragon-pickaxe-packet-data.txt';
const BURNING_CLAWS_SPECIAL_CAPTURE = 'capture:burning-claws-special-attack-packet-data.txt';
/**
 * Every style and special of each weapon it names, swung at a POH combat dummy whose splat is the
 * max hit; the tridents on every style.
 */
const SOULREAPER_FANG_TRIDENTS_CAPTURE =
  'capture:weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt';
const SENSORY_CLOUDING_CAPTURES: Evidence = [
  'capture:yama-contract-of-sensory-clouding-packet-data-1(incomplete).txt',
  'capture:yama-contract-of-sensory-clouding-p3-contributed-packet-data(incomplete).txt',
];

/**
 * Every color fires Trahaearn's recorded shot (animation, sound, heights, timing); only its launch and
 * travel spotanims differ, and those are the cache's own per-color names in `BOWFA_VISUALS`.
 */
function bowOfFaerdhinen(name: string): WeaponVerification {
  return {
    name,
    animation: [BLOWPIPE_BOWFA_CAPTURE],
    sound: [BLOWPIPE_BOWFA_CAPTURE],
    projectile: [BLOWPIPE_BOWFA_CAPTURE, 'src/data/weaponCombatVisuals.ts'],
    special: 'none',
  };
}

/** Checked in game rather than captured; it plays the Bowfa's recorded sound. */
function crystalBow(name: string): WeaponVerification {
  return {
    name,
    animation: [CRYSTAL_BOW_OBSERVATION],
    sound: [CRYSTAL_BOW_OBSERVATION, BLOWPIPE_BOWFA_CAPTURE],
    projectile: [CRYSTAL_BOW_OBSERVATION, 'src/data/weaponCombatVisuals.generated.ts'],
    special: 'none',
  };
}

/** A staff with no special attack of its own; any passive is named where it is implemented. */
function plainStaff(name: string): WeaponVerification {
  return { name, animation: 'spell', sound: 'spell', projectile: 'spell', special: 'none' };
}

/** A melee weapon whose every style, and its special if any, is in that capture. */
function capturedMelee(name: string, hasSpecial: boolean): WeaponVerification {
  return {
    name,
    animation: [SOULREAPER_FANG_TRIDENTS_CAPTURE],
    sound: [SOULREAPER_FANG_TRIDENTS_CAPTURE],
    projectile: 'none',
    special: hasSpecial ? [SOULREAPER_FANG_TRIDENTS_CAPTURE] : 'none',
  };
}

/**
 * The full and partly charged Trident of the seas are one item: the capture cannot tell which it held.
 * The (e) version differs only in charge capacity (20,000 rather than 2,500; OSRS Wiki, Trident of
 * the seas (e)), so it shares the evidence.
 */
function tridentOfTheSeas(name: string): WeaponVerification {
  return {
    name,
    animation: [SOULREAPER_FANG_TRIDENTS_CAPTURE],
    sound: [SOULREAPER_FANG_TRIDENTS_CAPTURE],
    projectile: [SOULREAPER_FANG_TRIDENTS_CAPTURE, 'src/data/weaponCombatVisuals.ts'],
    special: 'none',
  };
}

function abyssalTentacle(name: string): WeaponVerification {
  return {
    name,
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE],
    projectile: 'none',
    special: [WEAPON_SWEEP_CAPTURE],
  };
}

export const VERIFIED_WEAPONS: Readonly<Record<number, WeaponVerification>> = {
  13263: {
    name: 'Abyssal bludgeon',
    animation: [MELEE_STYLES_CAPTURE],
    sound: [MELEE_STYLES_CAPTURE, BLUDGEON_SPECIAL_CAPTURE],
    projectile: 'none',
    // Penance: /w/Abyssal_bludgeon § Special attack, in `playerAttackProfileSelection.ts`; its
    // animation, sounds and target graphic are all in the capture.
    special: [BLUDGEON_SPECIAL_CAPTURE],
  },
  23528: {
    name: 'Sarachnis cudgel',
    animation: [MELEE_STYLES_CAPTURE],
    sound: [MELEE_STYLES_CAPTURE],
    projectile: 'none',
    special: 'none',
  },
  12926: {
    name: 'Toxic blowpipe',
    animation: [INFERNO_CAPTURE],
    sound: [SOUND_AUDIT, BLOWPIPE_BOWFA_CAPTURE],
    projectile: [INFERNO_CAPTURE],
    special: [INFERNO_CAPTURE, BLOWPIPE_BOWFA_CAPTURE],
  },
  28688: {
    name: 'Blazing blowpipe',
    // 853/853 ornament swings play 2696 and fire the loaded dart at the toxic blowpipe's heights and
    // timing; the special's projectile and sounds are the ornament's own.
    animation: [INFERNO_ORNAMENT_BLOWPIPE_CAPTURE],
    sound: [INFERNO_ORNAMENT_BLOWPIPE_CAPTURE, BLOWPIPE_BOWFA_CAPTURE],
    projectile: [INFERNO_ORNAMENT_BLOWPIPE_CAPTURE],
    special: [BLOWPIPE_BOWFA_CAPTURE],
  },
  23983: crystalBow('Crystal bow'),
  24123: crystalBow('Crystal bow (new)'),
  25865: bowOfFaerdhinen('Bow of Faerdhinen'),
  25867: bowOfFaerdhinen('Bow of Faerdhinen (c)'),
  25884: bowOfFaerdhinen('Bow of Faerdhinen (c), Ithell'),
  25886: bowOfFaerdhinen('Bow of Faerdhinen (c), Iorwerth'),
  25888: bowOfFaerdhinen('Bow of Faerdhinen (c), Trahaearn'),
  25890: bowOfFaerdhinen('Bow of Faerdhinen (c), Cadarn'),
  25892: bowOfFaerdhinen('Bow of Faerdhinen (c), Crwys'),
  25896: bowOfFaerdhinen('Bow of Faerdhinen (c), Amlodd'),
  6914: plainStaff('Master wand'),
  4675: plainStaff('Ancient staff'),
  // Infinite water runes: `spellRunes.ts`. Its 15% magic damage is a catalog stat.
  21006: plainStaff('Kodai wand'),
  // Its Ancient Magicks boost: `spellHitEffects.ts`, cited to the wiki there.
  27624: plainStaff('Ancient sceptre'),
  // /w/Nightmare_staff: no special and no passive; its 15% magic damage is a catalog stat.
  24422: plainStaff('Nightmare staff'),
  // Life leech: `onHitPassives.ts`. Cast, projectile, impact, heal graphic and sounds are the staff's
  // own (docs/research/sanguinesti-staff.md); blood-rune charges are not tracked, like the tridents'.
  22323: {
    name: 'Sanguinesti staff',
    animation: [COMMUNITY_RECORDINGS],
    sound: [COMMUNITY_RECORDINGS],
    projectile: [COMMUNITY_RECORDINGS, 'src/data/weaponCombatVisuals.generated.ts'],
    special: 'none',
  },
  25736: {
    name: 'Holy scythe of vitur',
    // The swing and its blue sweep graphic; the captures name the weapon in
    // capture tob-hmt-5-packet-data-3.txt ("a Holy Scythe of Vitur").
    animation: [SOUND_AUDIT, COLOSSEUM_CAPTURE, 'capture:tob-hmt-5-packet-data-3.txt', WEAPON_SWEEP_CAPTURE],
    sound: [SOUND_AUDIT, WEAPON_SWEEP_CAPTURE],
    projectile: 'none',
    special: 'none',
  },
  22325: {
    name: 'Scythe of Vitur',
    // Its own swing sound is not captured. Accepted on the Holy scythe's recorded swing and sound,
    // which the variants share; only the sweep's color differs, and its red sweeps are captured
    // (capture tob-normal-mage-packet-data-1.txt, `MELEE_SWEEP_SPOTANIMS_BY_WEAPON`).
    animation: [SOUND_AUDIT, 'capture:tob-normal-mage-packet-data-1.txt', WEAPON_SWEEP_CAPTURE],
    sound: [SOUND_AUDIT, WEAPON_SWEEP_CAPTURE],
    projectile: 'none',
    special: 'none',
  },
  9185: {
    name: 'Rune crossbow',
    // 72/72 shots in the Zuk capture, on Rapid and Longrange. Accurate is not captured, but a ranged
    // style changes only speed and range, never the animation, sound or projectile.
    animation: [INFERNO_CAPTURE],
    sound: [INFERNO_CAPTURE],
    projectile: [INFERNO_CAPTURE],
    special: 'none',
  },
  31113: {
    name: 'Eye of Ayak',
    animation: [TOB_CAPTURE],
    sound: [SOUND_AUDIT, TOB_CAPTURE],
    // Adjacent to its target the projectile lands as it leaves, so no flight shows: observed in game
    // (community encounter recordings), 99 of 666 casts end on their launch cycle 51 (46 + 5 x 1).
    projectile: [TOB_CAPTURE, COMMUNITY_RECORDINGS],
    // The only captured special splashed; its landing was accepted on review without a capture.
    special: [YAMA_FORFEIT_BREATH_CAPTURE, 'src/core/combat/player/specialAttacks/registry.ts'],
  },
  29594: {
    name: 'Purging staff',
    animation: 'spell',
    sound: 'spell',
    projectile: 'spell',
    // Never captured; accepted on review. Its demonbane boost: `ordinaryAttackModifiers.ts`.
    special: ['src/core/combat/player/specialAttacks/registry.ts'],
  },
  11806: {
    name: 'Saradomin godsword',
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE, SOUND_AUDIT],
    projectile: 'none',
    special: [WEAPON_SWEEP_CAPTURE, SOUND_AUDIT],
  },
  11802: {
    name: 'Armadyl godsword',
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE],
    projectile: 'none',
    special: [WEAPON_SWEEP_CAPTURE],
  },
  21003: {
    name: 'Elder maul',
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE],
    projectile: 'none',
    special: [SOUND_AUDIT],
  },
  29577: {
    name: 'Burning claws',
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE],
    projectile: 'none',
    special: [BURNING_CLAWS_SPECIAL_CAPTURE],
  },
  13652: {
    name: 'Dragon claws',
    animation: [WEAPON_SWEEP_CAPTURE, COLOSSEUM_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE, COLOSSEUM_CAPTURE],
    projectile: 'none',
    special: [SOUND_AUDIT],
  },
  20997: {
    name: 'Twisted bow',
    // One Rapid shot with mithril arrows; the arrow's own launch and travel graphics come from the
    // ammunition, and a ranged style changes only speed and range.
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE],
    projectile: [WEAPON_SWEEP_CAPTURE],
    special: 'none',
  },
  22324: {
    name: 'Ghrazi rapier',
    animation: [WEAPON_SWEEP_CAPTURE, COLOSSEUM_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE, COLOSSEUM_CAPTURE],
    projectile: 'none',
    special: 'none',
  },
  29589: {
    name: 'Emberlight',
    // Its demonbane bonus: `ordinaryAttackModifiers.ts`.
    animation: [WEAPON_SWEEP_CAPTURE, SOUND_AUDIT],
    sound: [WEAPON_SWEEP_CAPTURE, SOUND_AUDIT],
    projectile: 'none',
    special: [WEAPON_SWEEP_CAPTURE],
  },
  27679: {
    ...plainStaff('Accursed sceptre (a)'),
    // Condemn casts the powered sceptre's built-in spell: landed in the four Yama captures, splashed in the sweep.
    special: [WEAPON_SWEEP_CAPTURE, YAMA_FORFEIT_BREATH_CAPTURE],
  },
  // The ornament kit changes only the model.
  12006: abyssalTentacle('Abyssal tentacle'),
  26484: abyssalTentacle('Abyssal tentacle (or)'),
  // Energy Drain shares the tentacle's captured swing, target graphic and sound.
  4151: {
    name: 'Abyssal whip',
    animation: [`${WIKI_GAMEVAL_EVIDENCE}#abyssal-whip`],
    sound: [`${WIKI_GAMEVAL_EVIDENCE}#abyssal-whip`],
    projectile: 'none',
    special: [`${WIKI_GAMEVAL_EVIDENCE}#abyssal-whip`, WEAPON_SWEEP_CAPTURE],
  },
  27690: {
    name: 'Voidwaker',
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE, SOUND_AUDIT],
    projectile: 'none',
    special: [WEAPON_SWEEP_CAPTURE, SOUND_AUDIT],
  },
  29591: {
    name: 'Scorching bow',
    // Its ordinary shot is the loaded arrow's, like the Twisted bow's in the weapon sweep capture;
    // accepted on review. Its demonbane bonus: `ordinaryAttackModifiers.ts`.
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [SOUND_AUDIT],
    projectile: [WEAPON_SWEEP_CAPTURE, 'src/data/weaponCombatVisuals.ts'],
    special: SENSORY_CLOUDING_CAPTURES,
  },
  // Soul stacks: `soulreaper.ts`; Behead's 32 -> 41 splat in the capture fits it.
  28338: capturedMelee('Soulreaper axe', true),
  // The 15-85% passive and Eviscerate: `playerAttackProfileSelection.ts`.
  26219: capturedMelee("Osmumten's fang", true),
  // The ornament's own wiki sounds and gameval stab; its Slash and Eviscerate are the plain fang's.
  27246: {
    name: "Osmumten's fang (or)",
    animation: [`${WIKI_GAMEVAL_EVIDENCE}#osmumtens-fang-or`, SOULREAPER_FANG_TRIDENTS_CAPTURE],
    sound: [`${WIKI_GAMEVAL_EVIDENCE}#osmumtens-fang-or`],
    projectile: 'none',
    special: [`${WIKI_GAMEVAL_EVIDENCE}#osmumtens-fang-or`, SOULREAPER_FANG_TRIDENTS_CAPTURE],
  },
  13576: capturedMelee('Dragon warhammer', true),
  28810: capturedMelee('Zombie axe', false),
  11905: tridentOfTheSeas('Trident of the seas (full)'),
  11907: tridentOfTheSeas('Trident of the seas'),
  22288: tridentOfTheSeas('Trident of the seas (e)'),
  27275: {
    name: "Tumeken's shadow",
    animation: [SOUND_AUDIT],
    // The cast sound, and the impact sound at the target on every cast that lands.
    sound: [SOUND_AUDIT, COLOSSEUM_CAPTURE, YAMA_FORFEIT_BREATH_CAPTURE],
    projectile: [COLOSSEUM_CAPTURE, YAMA_FORFEIT_BREATH_CAPTURE, 'src/data/weaponCombatVisuals.ts'],
    special: 'none',
  },
  22978: {
    name: 'Dragon hunter lance',
    // Every style (stab/slash/crush) is captured in the weapon sweep; its +20% dragonbane
    // accuracy and damage modifier lives in `ordinaryAttackModifiers.ts`.
    animation: [WEAPON_SWEEP_CAPTURE],
    sound: [WEAPON_SWEEP_CAPTURE],
    projectile: 'none',
    special: 'none',
  },
  30955: {
    name: 'Arkan blade',
    // Slash Sword styles, speed 4 and Flames of Ralos from /w/Arkan_blade. Slash and Lunge, their
    // sounds, the wield sound and the special (clip, sound, energy and burn) are observed in game
    // (community encounter recordings); the special's graphic there is body type B's, and the
    // player's is its gameval body type A copy. docs/research/arkan-blade.md.
    animation: [COMMUNITY_RECORDINGS, 'docs/research/arkan-blade.md'],
    sound: [COMMUNITY_RECORDINGS, 'docs/research/arkan-blade.md'],
    projectile: 'none',
    special: [COMMUNITY_RECORDINGS, 'docs/research/arkan-blade.md'],
  },
};

export function findWeaponVerification(itemId: number): WeaponVerification | undefined {
  return VERIFIED_WEAPONS[itemId];
}

type Gaps = readonly [string, ...string[]];

const CHINCHOMPA_SOUNDS_UNMODELLED = 'Throw and explosion sounds not modeled.';
const CHINCHOMPA_GRAPHICS_UNVERIFIED = 'Projectile graphic unverified.';
const CHARGES_NOT_TRACKED = 'Charges not tracked; always charged.';
const ATTACKS_NOT_CAPTURED = 'Attacks not captured; animations and sounds assumed.';
const ONLY_RUBY_DIAMOND_BOLT_EFFECTS = 'Only ruby and diamond bolt effects modeled.';
const RUBY_BOLT_SOUND_NOT_PLAYED = 'Ruby bolt effect sound not played.';
const IMPACT_GRAPHICS_NOT_SHOWN = 'Impact graphics not shown.';
const DAGGER_SLASH_NOT_OBSERVED = 'Slash not observed; animation and sound assumed.';
const DRAGON_DAGGER_SIBLING = 'Not observed; assumed to match the dragon dagger (p++).';
const BONE_DAGGER_SIBLING = 'Not observed; assumed to match the bone dagger (p).';
const SWING_SOUNDS_NOT_OBSERVED = 'Swing sounds not observed; generic sounds.';
const STANDARD_AUTOCASTS_NOT_ENFORCED = 'Can autocast any spellbook, not only standard spells.';
const HALBERD_JAB_FEND_ASSUMED = 'Jab and Fend not observed; animation assumed.';
const HALBERD_SWING_SOUNDS_ASSUMED = 'Swing sounds assumed from the Noxious halberd.';
const HALBERD_SWEEP_AREA_ASSUMED = 'Sweep around a 1x1 target approximated.';
const HALBERD_RED_SWEEP_ASSUMED = 'Sweep graphic color assumed.';
const SPECIAL_UNAVAILABLE: Gaps = ['Special attack unavailable.'];
const VENATOR_BOW_GAPS: Gaps = [
  CHARGES_NOT_TRACKED,
  'Ricochet target choice approximated.',
  'Ricochet Salve and flat armour exceptions not modeled.',
];

/**
 * Explicitly accepted limitations, not evidence of full implementation. Acceptance applies only to
 * the exact item id and never bypasses capability checks or extends to cosmetic variants.
 * These weapons belong in neither the fully verified evidence list nor the blocking gap list.
 */
export const WEAPON_VERIFICATION_LIMITATIONS: Readonly<Record<number, Gaps>> = {
  // Eclipse atlatl: accepted with its rarely used special still unsupported.
  29000: SPECIAL_UNAVAILABLE,
  // Volatile and Eldritch Nightmare staves: ordinary autocasting staves (/w/Nightmare_staff), accepted
  // without Immolate and Invocate (/w/Volatile_Nightmare_staff, /w/Eldritch_Nightmare_staff), which
  // are left out of the special attack registry like the atlatl's.
  24424: SPECIAL_UNAVAILABLE,
  24425: SPECIAL_UNAVAILABLE,
  // Venator bow: shot, sounds and ricochet from the three Colosseum wave captures (124 shots), rules
  // from /w/Venator_bow; `src/core/combat/player/ricochet.ts`. Accepted without these.
  27610: VENATOR_BOW_GAPS,
  // Echo venator bow: its own shot and ricochets observed in game (community encounter recordings) and
  // its wiki sounds, docs/research/weapon-wiki-gameval-evidence.md#echo-venator-bow. The plain bow's rules.
  30434: VENATOR_BOW_GAPS,
  // Bandos godsword: swings, Warstrike and sounds in docs/research/weapon-wiki-gameval-evidence.md#bandos-godsword.
  // Warstrike drains Defence by the damage; the wiki's overflow into the other stats is not modeled.
  11804: ['Warstrike drains only Defence.'],
  // Every style in SOULREAPER_FANG_TRIDENTS_CAPTURE (ticks 596-607). Its special refused there,
  // "You can only use this special attack whilst you are poisoned.", and player poison is not
  // simulated, so it is left out of the special attack registry.
  29796: ['Special attack needs poison; not simulated.', 'Venom passive not simulated.'],
  // Halberds with Sweep (`halberdSweep.ts`), docs/research/weapon-wiki-gameval-evidence.md#halberds.
  // The crystal halberd is observed in game (community encounter recordings): poses, block, Swipe, and
  // 10 specials (animation, sound, white sweep graphic, 30%, two same-tick hits on a large target).
  // Jab and Fend and every swing sound are the Noxious halberd's captured ones.
  23987: [HALBERD_JAB_FEND_ASSUMED, HALBERD_SWING_SOUNDS_ASSUMED, HALBERD_SWEEP_AREA_ASSUMED, CHARGES_NOT_TRACKED],
  24125: [
    HALBERD_JAB_FEND_ASSUMED,
    HALBERD_SWING_SOUNDS_ASSUMED,
    HALBERD_SWEEP_AREA_ASSUMED,
    CHARGES_NOT_TRACKED,
    'Not observed; assumed to match the crystal halberd.',
  ],
  // Never observed: the generated poses and Swipe, the halberd clips and sounds above, the crystal
  // halberd's Sweep, and the red sweep graphic of the gameval names.
  3204: [ATTACKS_NOT_CAPTURED, HALBERD_SWEEP_AREA_ASSUMED, HALBERD_RED_SWEEP_ASSUMED],
  28049: [ATTACKS_NOT_CAPTURED, HALBERD_SWEEP_AREA_ASSUMED, HALBERD_RED_SWEEP_ASSUMED],
  // Every style in SOULREAPER_FANG_TRIDENTS_CAPTURE (ticks 624-632); NPCs cannot be envenomed here.
  12899: ['Venom not simulated.'],
  // The (e) version differs only in charge capacity (OSRS Wiki, Trident of the swamp (e)).
  22292: ['Venom not simulated.'],
  // Chinchompas: docs/research/chinchompas.md marks each fuse, area and accuracy rule as cited,
  // simulator policy or simulator choice. The black
  // throw's animation, projectile, impact and timing are captured
  // (capture inferno-waves-(35ish)-to-68-packet-data.txt L4665-4686, L4806-4822); its throw and
  // explosion sounds there are not modeled, so it plays the generic ranged sound.
  11959: [CHINCHOMPA_SOUNDS_UNMODELLED],
  // Never captured: grenades named by RuneLite gameval (`chinchompaVisuals`), the rest assumed black's.
  10033: [CHINCHOMPA_GRAPHICS_UNVERIFIED, CHINCHOMPA_SOUNDS_UNMODELLED],
  10034: [CHINCHOMPA_GRAPHICS_UNVERIFIED, CHINCHOMPA_SOUNDS_UNMODELLED],
  // Blade of Saeldor: accepted without a capture. Slash Sword styles, speed 4, no special
  // (/w/Blade_of_Saeldor). Its swings and sounds are a simulator policy, assumed from the shared
  // slash-sword set (`weaponAnimations.ts`, `coreAudioRules.ts`). The (c) is permanently charged,
  // and its colors differ only in model (`equipmentCombatFamilies.ts`). The inactive blade (23997)
  // stays unsupported.
  23995: [ATTACKS_NOT_CAPTURED, CHARGES_NOT_TRACKED],
  24551: [ATTACKS_NOT_CAPTURED],
  25870: [ATTACKS_NOT_CAPTURED],
  25872: [ATTACKS_NOT_CAPTURED],
  25874: [ATTACKS_NOT_CAPTURED],
  25876: [ATTACKS_NOT_CAPTURED],
  25878: [ATTACKS_NOT_CAPTURED],
  25880: [ATTACKS_NOT_CAPTURED],
  25882: [ATTACKS_NOT_CAPTURED],
  // Dharok's greataxe, undegraded only (docs/research/dharoks-greataxe.md). Axe styles, 7 ticks and
  // Wretched Strength from the wiki (/w/Dharok's_greataxe; `playerAttackProfileSelection.ts`). Hack
  // and Smash swings, their sounds and the wield sound are observed in game (community encounter
  // recordings) on the 100 copy, which the simulator does not offer: degradation is not modeled, so
  // the numbered copies are not in the catalog.
  4718: ['Degradation not tracked; always undegraded.'],
  // Armadyl crossbow and Zaryte crossbow: specials and the Zaryte passive from /w/Armadyl_crossbow
  // and /w/Zaryte_crossbow, their bolts named by gameval. Each shot, special and sound is observed in
  // game (community encounter recordings), as is the Armadyl crossbow's special in the weapon sweep
  // capture (tick 1024): docs/research/armadyl-zaryte-crossbows-tonalztics.md. Accepted with the
  // bolt effects the specials and passive strengthen modeled for ruby and diamond bolts only, and
  // without the ruby effect's own sound (2911, observed on these shots), which no bolt proc reaches.
  11785: [ONLY_RUBY_DIAMOND_BOLT_EFFECTS, RUBY_BOLT_SOUND_NOT_PLAYED],
  26374: [ONLY_RUBY_DIAMOND_BOLT_EFFECTS, RUBY_BOLT_SOUND_NOT_PLAYED],
  // Tonalztics of Ralos: rules from /w/Tonalztics_of_Ralos; clips, graphics and projectiles by gameval
  // name (same research doc). The charged throw and Division are observed in game (community encounter
  // recordings). The uncharged glaive is not offered (`EXCLUDED_EQUIPMENT_IDS` in sync-osrs-data.ts).
  // Its sounds were reported wrong in review; the ids, cycles and volumes the app plays match the
  // recordings, so the cause is unresolved (same research doc, § Sounds in review).
  28922: [IMPACT_GRAPHICS_NOT_SHOWN, CHARGES_NOT_TRACKED, 'Sounds reported wrong in review; unresolved.'],
  // Dragon and bone daggers (docs/research/bone-and-dragon-daggers.md): Stab Sword styles, Puncture,
  // Backstab and weapon poison from the wiki (`playerAttackProfileSelection.ts`, `weaponPoison.ts`).
  // Observed in game (community encounter recordings): the dragon dagger (p++)'s stab swing (on other
  // players) and Puncture, and the bone dagger (p)'s Lunge and Backstab, with their sounds. Every other
  // variant shares its observed sibling's evidence, which no recording of its own confirms.
  1215: [DRAGON_DAGGER_SIBLING, DAGGER_SLASH_NOT_OBSERVED, SWING_SOUNDS_NOT_OBSERVED],
  1231: [DRAGON_DAGGER_SIBLING, DAGGER_SLASH_NOT_OBSERVED, SWING_SOUNDS_NOT_OBSERVED],
  5680: [DRAGON_DAGGER_SIBLING, DAGGER_SLASH_NOT_OBSERVED, SWING_SOUNDS_NOT_OBSERVED],
  5698: [DAGGER_SLASH_NOT_OBSERVED, SWING_SOUNDS_NOT_OBSERVED],
  8872: [BONE_DAGGER_SIBLING, DAGGER_SLASH_NOT_OBSERVED],
  8874: [DAGGER_SLASH_NOT_OBSERVED],
  8876: [BONE_DAGGER_SIBLING, DAGGER_SLASH_NOT_OBSERVED],
  8878: [BONE_DAGGER_SIBLING, DAGGER_SLASH_NOT_OBSERVED],
  // Crimson kisten (docs/research/crimson-kisten.md): Spiked styles and Brutal Swing from the wiki.
  // Observed in game (community encounter recordings): Pummel, Brutal Swing, the block and the poses.
  33631: ['Spike not observed; animation assumed.', 'Swing sounds from one observation.'],
  // Sulphur blades (docs/research/sulphur-blades.md): Slash Sword styles and the two half hits from the
  // wiki. Observed in game (community encounter recordings) swinging, on other players only.
  29084: [SWING_SOUNDS_NOT_OBSERVED, 'Lunge not observed; animation assumed.'],
  // Dawnbringer (docs/research/dawnbringer.md): the cast, Pulsate, their graphics and sounds are
  // observed in game (community encounter recordings), at Verzik Vitur only.
  22516: ['Theatre of Blood pickup and shield-break crumble not modeled; usable anywhere.'],
  // Holy sanguinesti staff (docs/research/sanguinesti-staff.md): the plain staff's leech and timing,
  // with its own cache graphics (RuneLite gameval SpotanimID.SANGUINESTI_STAFF_*_JUSTICIAR, commit
  // 31bc6440). Not observed, so its graphics and sounds are assumed.
  25731: ['Not observed; graphics and sounds assumed from the Sanguinesti staff.'],
  // Harmonised Nightmare staff (docs/research/harmonised-nightmare-staff.md): 4-tick standard
  // autocasts and 5-tick manual casts, `getSpellCastSpeed`. Like every staff here, it is not kept to
  // the standard spells it may autocast (/w/Harmonised_Nightmare_staff).
  24423: [STANDARD_AUTOCASTS_NOT_ENFORCED],
  // Twinflame staff (docs/research/twinflame-staff.md): double cast, bonuses, weakness autocast and
  // 6-tick casts in `twinflame.ts`, its second spell and doubled cast sound observed in game.
  30634: [STANDARD_AUTOCASTS_NOT_ENFORCED],
  // Webweaver bow (docs/research/webweaver-bow.md): Swarm observed in game (community encounter
  // recordings), 7 specs; its ordinary shot never was. Its arrow is the cache's, by gameval name.
  27655: [
    'Revenant ether not tracked; always charged.',
    'Wilderness passive not modeled.',
    'Ordinary shot not observed; arrow and launch graphic assumed from cache names (WILD_CAVE_BOW_ARROW_*02).',
    'Ordinary shot animation and sound assumed.',
  ],
  // The Fractured Archive's weapons (docs/research/fractured-archive-weapons.md): rules from their
  // wiki pages, clips and graphics by RuneLite gameval name, and every swing, graphic, projectile and
  // sound listed beside the code observed in game (community encounter recordings).
  // Obligator: both Thrusts' highest-of damage rolls, large-target bonus and pierce in `obligator.ts`.
  34715: [
    CHARGES_NOT_TRACKED,
    'Pierce ignores Protect from Melee.',
    'Pierce targets and large-target tiles approximated.',
    'Smash seen twice; sounds from two swings.',
  ],
  // Ascension crossbows: alternating right and left shots in `ascensionCrossbows.ts`, the halved
  // diamond bolt effect in `playerAttackProfileSelection.ts`.
  34681: ['Onyx bolt effect not modeled.', 'Only diamond bolts (e) observed; other bolt graphics by name.'],
  // Blue Moon spear (docs/research/blue-moon-spear.md): Bladed Staff styles and Break Shackles from the
  // wiki (`playerAttackProfileSelection.ts`, `registry.ts`). Break Shackles (clip, target graphic,
  // sound, hit timing), and so Fend's clip and sound, and the wield sound are captured (capture
  // yama-bluemoonspear-full-session-packet-data.txt, ticks 193-888); its poses and block are observed in
  // game (community encounter recordings). Accepted without the Frostweaver set effect, whose inputs
  // (Bind spells, Grasp binds) the simulator lacks, and with Jab and Swipe assumed.
  28988: ['Frostweaver set effect not simulated.', 'Jab and Swipe not observed; animations and sounds assumed.'],
};

const SPECIAL_NOT_IMPLEMENTED = 'Special attack not implemented.';
const SPECIAL_GRAPHICS_MISSING = 'Special attack graphics missing.';
const DRAGON_BONUS_NOT_IMPLEMENTED = 'Dragon damage bonus not implemented.';
const SWING_SOUND_UNVERIFIED = 'Swing sound unverified.';
const ARROW_GRAPHICS_UNVERIFIED = 'Arrow graphics unverified.';

/**
 * Weapons we checked and found short of verified: what is unverified or missing, one short
 * player-facing line each, shown on the unverified item's hover card. A weapon listed here must not
 * also be in {@link VERIFIED_WEAPONS} or {@link WEAPON_VERIFICATION_LIMITATIONS}; fixing its last
 * gap means moving it to the evidence list, while accepting a limitation means moving it, with its
 * gaps, to {@link WEAPON_VERIFICATION_LIMITATIONS}.
 * Keyed by exact item id. A weapon in none of these lists has not been checked.
 */
export const WEAPON_VERIFICATION_GAPS: Readonly<Record<number, Gaps>> = {
  // No capture carries this variant's swing sound.
  25739: [SWING_SOUND_UNVERIFIED],
  // Every captured mace swing is Pummel (the three Glyphic captures); the crush styles share its
  // swing and sound, but Spike's stab has never been recorded.
  24417: ['Spike attacks unverified.'],
  // Shove could not be captured: it refuses large targets ("That creature is too large to knockback!").
  11824: [SPECIAL_NOT_IMPLEMENTED],
  11889: [SPECIAL_NOT_IMPLEMENTED],
  // Rock Knocker boosts Mining rather than attacking.
  11920: [SPECIAL_NOT_IMPLEMENTED],
  // The cache names no spotanims of their own, so these draw the plain (c) bow's.
  25894: [ARROW_GRAPHICS_UNVERIFIED],
  33021: [ARROW_GRAPHICS_UNVERIFIED],
  // Every captured cast of its own attack splashed (weapon sweep capture, ticks 517-529).
  27665: ['Landed attacks unverified.'],
  27662: [SPECIAL_NOT_IMPLEMENTED],
  // Power of Death works, but its activation animation and graphic are unknown.
  22296: [SPECIAL_GRAPHICS_MISSING],
  11791: [SPECIAL_GRAPHICS_MISSING],
  // The freeze's ice graphic on the target (weapon sweep capture, tick 987) needs a hit-only graphic.
  11808: ['Special attack freeze graphic missing.'],
  // Sever is simulated from the wiki; its animation and sounds were never captured.
  4587: ['Special attack unverified.'],
  // Dragon hunter wand spell dragonbane passive is not modeled yet.
  30070: [DRAGON_BONUS_NOT_IMPLEMENTED],
  // Its dragonbane bonus is in `ordinaryAttackModifiers.ts`. Its clip and bolt are observed in game
  // (community encounter recordings), but only on other players, and no other player's crossbow shot
  // carries a sound of its own there (0 of 82 Dragon hunter, 242 Armadyl and 771 Zaryte crossbow
  // shots), so the shot sound is heard only from the recorder's own shots. The wiki page has no sound table.
  21012: ['Shot sound unverified.'],
};
