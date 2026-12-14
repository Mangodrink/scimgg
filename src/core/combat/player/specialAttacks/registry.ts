import { BONE_DAGGER_IDS, DRAGON_DAGGER_IDS, forEachId } from '../../../../data/daggers';
import { getEquipmentCombatBaseId } from '../../../../data/equipmentCombatFamilies';
import { SpotAnimID } from '../../../../rs/config/spotanimtype/SpotAnimID';
import type { SpecialAttackDef, SpecialAttackEffect, SpecialAttackRegistry } from './types';

// Pulverize lands two ticks after the swing, a tick after the maul's ordinary attack: "The special
// attack animation has a 1-tick delay over a regular attack" (/w/Elder_maul, oldid 15240979). In the
// captures, all 16 clean specials splat at swing+2 and all 4 ordinary swings at swing+1. The drain
// rides the delayed hit. docs/research/melee-special-hit-delays.md.
const ELDER_MAUL_SPECIAL_ATTACK = {
  energyCost: 50,
  defenceStyle: 'melee_crush',
  profile: 'elderMaul',
  animationId: 11124,
  graphicId: 2804,
  hitDelayTicks: 2,
  postHitEffects: [{ effect: 'drain_defence', percent: 35 }],
} satisfies SpecialAttackDef;

// /w/Saradomin_godsword#Special_attack gives the rates, minimums and pre-HP-cap basis.
// beeSgsRestorationCapture.ts records both restores on the swing tick, ahead of the hitsplat.
const HEALING_BLADE = {
  defenceStyle: 'melee_slash',
  energyCost: 50,
  profile: 'saradominGodsword',
  animationId: 7640,
  graphicId: 1209,
  launchHeal: { percentOfDamage: 50, minimumHeal: 10, prayer: { percentOfDamage: 25, minimumRestore: 5 } },
} satisfies SpecialAttackDef;

// /w/Accursed_sceptre#Special_attack and /w/Accursed_sceptre_(a)#Special_attack.
const CONDEMN = {
  energyCost: 50,
  poweredSpellWeaponId: 27665,
  profile: 'condemn',
  styleOverride: 'magic',
  attackKindOverride: 'magic_fire',
  animationId: 9961,
  // No graphicId: its 2338 caster graphic, at the captured height 98, is Condemn's cast graphic in
  // `weaponCombatVisuals.ts`, which a registry graphic would replace at height 0.
  postHitEffects: [{ effect: 'condemn' }],
} satisfies SpecialAttackDef;

// /w/Abyssal_tentacle#Special_attack: freeze and approximate 50% poison even on a miss.
const BINDING_TENTACLE = {
  energyCost: 50,
  profile: 'ordinary',
  animationId: 1658,
  targetGraphic: { spotAnimId: 341, delayCycles: 0, height: 96 },
  onFireEffects: [
    { effect: 'freeze', durationTicks: 8 },
    { effect: 'poison', severity: 4, chancePercent: 50 },
  ],
} satisfies SpecialAttackDef;

const DIVISION_DRAIN = {
  effect: 'drain_defence_by_magic',
  targetMagicLevelRatio: { numerator: 1, denominator: 8 },
} as const satisfies SpecialAttackEffect;

const SOULREAPER_AXE_BEHEAD = {
  energyCost: 0,
  profile: 'behead',
  animationId: 10173,
  graphicId: 2430,
} satisfies SpecialAttackDef;

const PUNCTURE = {
  energyCost: 25,
  defenceStyle: 'melee_slash',
  profile: 'dragonDagger',
  animationId: 1062,
  graphicId: 252,
  graphicHeight: 96,
} satisfies SpecialAttackDef;

const BACKSTAB = {
  energyCost: 75,
  profile: 'backstab',
  animationId: 4198,
  graphicId: 704,
  postHitEffects: [{ effect: 'drain_defence', flat: true, onlyFromBaseLevel: true }],
} satisfies SpecialAttackDef;

const VOIDWAKER_SPECIAL = {
  energyCost: 50,
  styleOverride: 'magic',
  attackKindOverride: 'magic_fire',
  profile: 'voidwaker',
  animationId: 11275,
  graphicId: 2834,
  targetGraphic: { spotAnimId: 2363, delayCycles: 0, height: 0 },
} satisfies SpecialAttackDef;

/**
 * Break Shackles (/w/Blue_Moon_spear § Special attack; docs/research/blue-moon-spear.md): 50%, the
 * full Blue Moon set (new or used pieces; the broken ones are not in the catalog), a melee special
 * with no defence roll row, so the selected style's. Its scaling is `breakShacklesProfile`, read off
 * the bind left when it launches; the bind ends on the damaging hit. It "uses the Fend animation"
 * and grants Strength experience. Capture yama-bluemoonspear-full-session-packet-data.txt, tick 888,
 * thrown with Swipe selected (`blueMoonSpearCapture.ts`): `human_zamorakspear_lunge` (1710) on the
 * player, `special_spell_spear_spotanim` (2791) on the target at delay 10 with no height, its sound
 * (`coreAudioRules.ts`), Strength and Hitpoints experience, and the hit a tick later.
 */
const BREAK_SHACKLES = {
  energyCost: 50,
  requiredEquipment: { head: [29019, 29041], body: [29013, 29037], legs: [29016, 29039] },
  profile: 'breakShackles',
  animationId: 1710,
  targetGraphic: { spotAnimId: 2791, delayCycles: 10, height: 0 },
  experienceCombatStyle: 'Aggressive',
  postHitEffects: [{ effect: 'release_binding' }],
} satisfies SpecialAttackDef;

// `defenceStyle` values are each special's "Defence roll" row on /w/Special_attacks (rev 15350782).
// Specials the page gives no row for, and "Selected combat style" ones such as Burning barrage,
// roll against the selected style's defence. "CAPTURE" below is
// capture weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt
export const SPECIAL_ATTACK_REGISTRY: SpecialAttackRegistry = {
  // Blue Moon spear. Its Last Man Standing copy (29849) is left out, so its special is unsupported:
  // it scales at 1% a tick (/w/Blue_moon_spear_(Last_Man_Standing)) and the LMS armour copies do not
  // count, neither of which is modeled.
  28988: BREAK_SHACKLES,
  // /w/Emberlight#Special_attack: ordinary damage, stab defence, base-level drains.
  29589: {
    energyCost: 50,
    defenceStyle: 'melee_stab',
    profile: 'ordinaryWithModifiers',
    animationId: 11138,
    graphicId: 2810,
    postHitEffects: [{ effect: 'weaken' }],
  },
  27665: CONDEMN,
  27679: CONDEMN,
  27676: CONDEMN,
  // /w/Staff_of_the_dead#Special_attack: non-attacking activation, 100% energy.
  11791: { energyCost: 100, instantEffect: 'powerOfDeath' },
  12904: { energyCost: 100, instantEffect: 'powerOfDeath' },
  22296: { energyCost: 100, instantEffect: 'powerOfDeath' },
  24144: { energyCost: 100, instantEffect: 'powerOfDeath' },
  12006: BINDING_TENTACLE,
  26484: BINDING_TENTACLE,
  // DRAGON_CLAWS — Slice and Dice's graphic starts 10 cycles after the swing: observed in game
  // (community encounter recordings), 21 of 21 specials in 2 recordings.
  13652: {
    defenceStyle: 'melee_slash',
    energyCost: 50,
    profile: 'sliceAndDice',
    animationId: 7514,
    graphicId: 1171, // Slice and Dice spec graphic
    graphicDelayCycles: 10,
  },
  20784: {
    defenceStyle: 'melee_slash',
    energyCost: 50,
    profile: 'sliceAndDice',
    animationId: 7514,
    graphicId: 1171,
    graphicDelayCycles: 10,
  },

  11806: HEALING_BLADE,
  // The four ornate godswords swing their own special clip: "The special attacks of the four
  // godswords' ornate versions now show the ornate graphic of the sword during the animations"
  // (/w/Saradomin_godsword_(or) § Changes, 24 August 2017, rev 15373595), RuneLite gameval AnimationID
  // {SGS,ZGS,BGS,AGS}_SPECIAL_ORNATE_PLAYER. Observed in game (community encounter recordings) for the
  // Saradomin (6 of 6, one recording) and Zamorak (4 of 4 in 4) ornaments.
  20372: { ...HEALING_BLADE, animationId: 7641 },

  // BANDOS_GODSWORD — Warstrike. RuneLite gameval (runelite-api/src/main/java/net/runelite/api/gameval/
  // SpotanimID.java, commit 31bc6440d20f26b0df355491bf03e6b20d78d77e) DH_SWORD_UPDATE_BANDOS_SPECIAL_SPOTANIM = 1212.
  11804: {
    defenceStyle: 'melee_slash',
    energyCost: 50,
    profile: 'bandosGodsword',
    animationId: 7642,
    graphicId: 1212,
    postHitEffects: [{ effect: 'drain_defence', flat: true }],
  },
  20370: {
    defenceStyle: 'melee_slash',
    energyCost: 50,
    profile: 'bandosGodsword',
    animationId: 7643,
    graphicId: 1212,
    postHitEffects: [{ effect: 'drain_defence', flat: true }],
  },

  // ARMADYL_GODSWORD
  11802: {
    defenceStyle: 'melee_slash',
    energyCost: 50,
    profile: 'armadylGodsword',
    animationId: 7644,
    graphicId: 1211,
  },
  20368: {
    defenceStyle: 'melee_slash',
    energyCost: 50,
    profile: 'armadylGodsword',
    animationId: 7645,
    graphicId: 1211,
  },

  // ZAMORAK_GODSWORD
  11808: {
    defenceStyle: 'melee_slash',
    energyCost: 50,
    profile: 'zamorakGodsword',
    animationId: 7638,
    graphicId: 1210,
    // /w/Zamorak_godsword#Special_attack: successful-hit freeze for 19.2 seconds.
    postHitEffects: [{ effect: 'freeze', durationTicks: 32 }],
  },
  20374: {
    defenceStyle: 'melee_slash',
    energyCost: 50,
    profile: 'zamorakGodsword',
    animationId: 7639,
    graphicId: 1210,
    postHitEffects: [{ effect: 'freeze', durationTicks: 32 }],
  },

  // DRAGON_WARHAMMER — Smash: 1378 with `dragon_warhammer_sa_spotanim` on the player (CAPTURE tick 551).
  13576: {
    defenceStyle: 'melee_crush',
    energyCost: 50,
    profile: 'dragonWarhammer',
    animationId: 1378,
    graphicId: 1292,
    postHitEffects: [{ effect: 'drain_defence', percent: 30 }],
  },

  // EYE_OF_AYAK
  31113: {
    energyCost: 50,
    attackType: 'magic',
    profile: 'eyeOfAyak',
    // capture yama_forfeit_breath.txt:210-212, the only captured spec (a splash).
    animationId: 12394,
    graphicId: 3364,
    attackSpeedOverride: 5,
    postHitEffects: [{ effect: 'drain_magic', base: 0, percentOfDamage: 100 }],
  },

  // PURGING_STAFF
  29594: {
    energyCost: 25,
    attackType: 'magic',
    // "Scatter ashes uses the best demonbane spell the player can cast" (/w/Purging_staff): the
    // ordinary cast, the refund and the 3-tick reduction below being the whole of the special.
    profile: 'ordinaryWithModifiers',
    styleOverride: 'magic',
    onKillEffect: {
      refundSpecEnergy: 25,
      reduceAttackDelayTicks: 3,
      // "Scatter ashes": `spotanim slot=5, id=vfx_ignite_staff_01_2x2 (2812)` on the killed npc,
      // plus `synth_sound 9315, delay=5` (coreAudioRules) - capture yama_divine_severance.txt
      // tick 3214. Only the 2x2 is captured (every kill is a 2x2 void flare); the 1x1/3x3 picks
      // follow the variants' RuneLite gameval names.
      targetGraphicBySize: [
        SpotAnimID.VFX_IGNITE_STAFF_01_1X1,
        SpotAnimID.VFX_IGNITE_STAFF_01_2X2,
        SpotAnimID.VFX_IGNITE_STAFF_01_3X3,
      ],
    },
  },

  // VOIDWAKER
  27690: VOIDWAKER_SPECIAL,

  // DAWNBRINGER — Pulsate: 35% energy, a guaranteed 75-150 that gear, prayer and Magic do not move
  // (/w/Dawnbringer § Special attack, rev 15235020; /w/Special_attacks, rev 15410960). Observed in game
  // (community encounter recordings): 1167 on 17/17 Pulsates and a 35% drop on all 6 whose energy is
  // visible. Its 1546 cast graphic is the special's visuals in `weaponCombatVisuals.ts`, which a
  // registry graphic would replace at height 0. docs/research/dawnbringer.md.
  22516: { energyCost: 35, attackType: 'magic', profile: 'pulsate', animationId: 1167 },

  // SCORCHING_BOW — "Scorching shackles"
  //
  // All four numbers below are measured off the two sensory-clouding captures and NONE of them
  // is derivable from the others. In particular `hitDelayTicks` must not be dropped in favor of
  // the bow's projectile timing, which lands the special a tick early at footprint distances 1-2,
  // and the bind delay must not become `hitDelayTicks - 1`, which would drag the bind along with
  // an unobserved long-range hit delay. Derivations, subset sizes and the distances still
  // unobserved: `docs/encounters/sensory-clouding-open-questions.md` entries 6 and 6b, redrawn
  // from the captures by `captureConformance.test.ts`.
  //
  // Both effects sit on `onFireEffects`, not `postHitEffects`, because the wiki's "regardless of
  // whether it is a successful hit or not" is visible in the captures: five of the eight casts
  // whose splat is unambiguously the player's land a `hit id=12, value=0` and still pin Yama and
  // start the burn.
  //
  // The visuals come from the same casts: `sequence id=human_weapon_bow_scorched_01_spec
  // (11133)` with `spotanim slot=1, id=vfx_human_scorching_bow_special_attack_01 (2806)` on the
  // caster. Its projectile (2807) and impact (2908) live with the other weapon visuals in
  // `weaponCombatVisuals.ts`; the second target spotanim, 2808, lands with the impact.
  29591: {
    energyCost: 25,
    attackType: 'range',
    targetAttribute: 'demon',
    // No damage modifier of its own: the bind and the burn below are the whole special.
    profile: 'ordinary',
    animationId: 11133,
    graphicId: 2806,
    targetGraphic: { spotAnimId: 2808, delayCycles: 'projectile_arrival', height: 0 },
    hitDelayTicks: 3,
    onFireEffects: [
      { effect: 'bind', delayTicks: 2, durationTicks: 21 },
      // SIX, not the five /w/Burn describes as "5 hitpoints over 20 ticks (12 seconds) in the
      // case of the scorching bow's special attack". Five separate burns in the sensory-clouding
      // capture each run exactly six splats four ticks apart (ticks 8846-8866, 8902-8922,
      // 8932-8952, 9046-9066). The capture outranks the wiki.
      { effect: 'burn', firstPulseDelayTicks: 3, pulses: 6, severity: 'normal' },
    ],
  },

  // capture burning-claws-special-attack-packet-data.txt:48,56-58: 35% energy,
  // animation 11140, spotanim 2814.
  // One burn chance is rolled per hitsplat. Its first pulse stays one full period after impact.
  // All three splats land a tick after the swing. Unlike Slice and Dice's later pair, that is not
  // settled: the capture's first two splats land at swing+1 (:58,78-79) and kill the target, so no
  // third shows.
  29577: {
    energyCost: 35,
    // Burning barrage uses the weapon's ordinary max hit and accuracy, including demonbane.
    profile: 'burningBarrage',
    animationId: 11140,
    graphicId: 2814,
    postHitEffects: [
      // Each stack deals 10 damage over 40 ticks (/w/Burning_claws); `pulses` is per stack.
      // The wiki's 19/29 multi-stack totals remain unresolved; reducing pulses breaks single-stack damage.
      { effect: 'burn', pulses: 10, severity: 'normal', chancePercentByBranch: [15, 30, 45] },
    ],
  },

  // ARKAN_BLADE — Flames of Ralos: 30% energy, rolls against slash (/w/Special_attacks rev 15410960;
  // /w/Arkan_blade rev 15255954). Observed in game (community encounter recordings): all 68 specials
  // play 12297 (gameval VMQ4_ARKAN_BLADE_SPECIAL), and 33 of the 34 whose energy is visible drop 30%.
  // Every one draws 3337, VMQ4_ARKAN_BLADE_SPECIAL_SPOTANIM_F, but every wielder seen is body type B.
  // The player here is always body type A, so it draws the unsuffixed 3336, which no recording shows.
  // A strong burn on a hit that deals damage (/w/Arkan_blade). Ten pulses one period apart
  // (/w/Burn rev 15410099) is not what plays: each fresh burn seen splats on the special's own impact
  // tick and then every four ticks, eleven splats in all (seven specials on a target that outlived the
  // burn, each exactly 11). The recordings win, as the Scorching bow's six-splat burn above does.
  // docs/research/arkan-blade.md.
  30955: {
    energyCost: 30,
    defenceStyle: 'melee_slash',
    profile: 'flamesOfRalos',
    animationId: 12297,
    graphicId: 3336,
    postHitEffects: [{ effect: 'burn', firstPulseDelayTicks: 0, pulses: 11, severity: 'strong' }],
  },

  // Armadyl crossbow: the ordinary reload clip on the special too (weapon sweep capture, tick 1024).
  // Armadyl Eye: 50% energy (/w/Armadyl_crossbow § Special attack, rev 15403140); its doubled
  // accuracy and bolt chance are in `playerAttackProfileSelection.ts`.
  11785: { energyCost: 50, attackType: 'range', profile: 'armadylEye', animationId: 7552 },
  // Zaryte crossbow: Evoke, 75% energy (/w/Zaryte_crossbow § Special attack, rev 15382611). No public
  // source names a special player animation, so the ordinary shot's plays.
  26374: { energyCost: 75, attackType: 'range', profile: 'evoke' },
  // Tonalztics of Ralos: Division, 50% energy; each damaging hit lowers Defence by 1/8 of the target's
  // Magic level (/w/Tonalztics_of_Ralos § Special attack, rev 15368852: "12.5%" since 22 July 2026).
  // Animation and player graphic: RuneLite gameval AnimationID.HUMAN_GLAIVE_RALOS01_CHARGED_SPECIAL and
  // SpotanimID.VFX_GLAIVE_CHARGED_SPECIAL (commit 31bc6440); the graphic's sequence carries the
  // special's sounds as cache frame sounds. Only the charged glaive is offered.
  28922: {
    energyCost: 50,
    attackType: 'range',
    profile: 'division',
    animationId: 10914,
    graphicId: 2725,
    postHitEffects: [DIVISION_DRAIN],
  },

  // Webweaver bow: Swarm, 50% energy, four hits that "can inflict poison, starting at four damage"
  // (/w/Webweaver_bow § Special attack, rev 15309891); its damage is `playerAttackProfileSelection.ts`'s.
  // Severity 20 starts at 4 (/w/Poison § Weapon poisoning, rev 15409179). The wiki gives no chance, so
  // each damaging hit takes the page's ranged one, "1/8 for ranged" (Mod Ash), a simulator policy.
  // Visuals: RuneLite gameval AnimationID.HUMAN_SPECIAL01_WEBWEAVER = 9964 and
  // SpotanimID.FX_WEBWEAVER01_LAUNCH_SPOTANIM = 2354 (commit 31bc6440); observed in game (community
  // encounter recordings) on 7/7 specs, the graphic at height 0, with no projectile and no sound.
  // Its first hit lands 2 ticks after the cast and the other three a tick later (`swarmProfile`), a tick
  // sooner than an ordinary arrow from the same tiles: observed on all 11 recorded specs, 4 to 5 tiles
  // off the target (7 in community recordings of 2026-11-25 and 2026-11-26, and
  // leviathan-awakened-packet-data-1.txt 7134 and 7138, leviathan-awakened-packet-data-(incomplete-death)-2.txt
  // 2856 and 2859). The same 2 from 6 or more tiles is a simulator policy.
  27655: {
    energyCost: 50,
    attackType: 'range',
    profile: 'swarm',
    hitDelayTicks: 2,
    animationId: 9964,
    graphicId: 2354,
    postHitEffects: [{ effect: 'poison', severity: 20, chancePercent: 12.5 }],
  },

  12926: {
    energyCost: 50,
    attackType: 'range',
    profile: 'toxicBlowpipe',
    animationId: 5061,
    // capture inferno-waves-69-zuk-packet-data.txt:18647,18748,18843:
    // HP 52->59 at launch tick 1088, before the 15-damage impact at tick 1091.
    launchHeal: { percentOfDamage: 50, minimumHeal: 0 },
  },

  // DRAGON_DAGGER — Puncture: 25% energy (/w/Dragon_dagger § Special attack, rev 15182980). Player graphic:
  // RuneLite gameval SpotanimID.SP_ATTACK_PUNCTURE_SPOTANIM = 252 (commit 31bc6440), at height 96: observed
  // in game (community encounter recordings), 25 of 25 Punctures (the (p++), one recording).
  ...forEachId(DRAGON_DAGGER_IDS, PUNCTURE),

  // BONE_DAGGER — Backstab, 75% energy (/w/Bone_dagger § Special attack, rev 15320268), on every
  // variant. Observed in game (community encounter recordings): 3/3 specials of the (p) drop 75%, play
  // 4198 (gameval DTTD_PLAYER_STAB_BONE_DAGGER) and graphic 704 (DTTD_DAGGER_SP_ATTACK_SPOTANIM) on the
  // player at height 0. It lowers Defence by the damage dealt, only from an undrained level; its
  // accuracy is in `playerAttackProfileSelection.ts`. docs/research/bone-and-dragon-daggers.md.
  ...forEachId(BONE_DAGGER_IDS, BACKSTAB),

  // CRIMSON_KISTEN — Brutal Swing, 50% energy, rolls against crush (/w/Crimson_kisten, rev 15396945;
  // /w/Special_attacks, rev 15410960). Observed in game (community encounter recordings): 18/18 of the
  // recording player's specials play 14255 (gameval HUMAN_WEAPONS_CRIMSON_KISTEN_SPECIAL), 16 with
  // graphic 3908 (VFX_CRIMSON_KISTEN_SPECIAL) at height 0, and 17 drop 50%. Its four accuracy rolls are
  // in `playerAttackProfileSelection.ts`. docs/research/crimson-kisten.md.
  33631: { energyCost: 50, defenceStyle: 'melee_crush', profile: 'brutalSwing', animationId: 14255, graphicId: 3908 },

  // ABYSSAL_DAGGER
  13265: { defenceStyle: 'melee_slash', profile: 'abyssalDagger', animationId: 3300 },
  13267: { defenceStyle: 'melee_slash', profile: 'abyssalDagger', animationId: 3300 },
  13269: { defenceStyle: 'melee_slash', profile: 'abyssalDagger', animationId: 3300 },
  13271: { defenceStyle: 'melee_slash', profile: 'abyssalDagger', animationId: 3300 },

  // DRAGON_LONGSWORD
  1305: { defenceStyle: 'melee_slash', animationId: 1058 },

  // DRAGON_SWORD
  21009: { defenceStyle: 'melee_stab', animationId: 7515 },

  // DRAGON_SCIMITAR
  // /w/Dragon_scimitar#Special_attack: 55%, not the usual 50%.
  4587: { energyCost: 55, defenceStyle: 'melee_slash', profile: 'quarterAccuracy', animationId: 1872 },

  // DRAGON_MACE
  1434: { defenceStyle: 'melee_crush', animationId: 1060 },

  // ANCIENT_MACE
  11061: { defenceStyle: 'melee_crush', animationId: 6147 },

  // GRANITE_MAUL
  4153: { animationId: 1667 },
  12848: { animationId: 1667 },

  // DRAGON_BATTLEAXE
  1377: { animationId: 1056 },

  // DRAGON_HALBERD — Sweep: 30% energy (/w/Dragon_halberd § Special attack, rev 15395372). Its hits
  // and area: `halberdSweep.ts`; its sweep graphic: `getMeleeSweep`.
  3204: { energyCost: 30, defenceStyle: 'melee_slash', profile: 'sweep', animationId: 1203 },

  // CRYSTAL_HALBERD — the dragon halberd's Sweep, "consuming 30%" (/w/Crystal_halberd § Special attack,
  // rev 15414704).
  23987: { energyCost: 30, defenceStyle: 'melee_slash', profile: 'sweep', animationId: 1203 },
  // CRYSTAL_HALBERD_2500, the new one. (This row was 23986, an inactive crystal bow placeholder.)
  24125: { energyCost: 30, defenceStyle: 'melee_slash', profile: 'sweep', animationId: 1203 },

  // SHOVE — dragon spear, Zamorakian spear, Zamorakian hasta.
  // Explicit 25% avoids the registry default of 50% (wiki, Zamorakian hasta § Special attack).
  1249: { energyCost: 25, animationId: 1064 },
  1263: { energyCost: 25, animationId: 1064 },
  5716: { energyCost: 25, animationId: 1064 },
  5730: { energyCost: 25, animationId: 1064 },
  11824: { energyCost: 25, animationId: 1064 },
  11889: { energyCost: 25, animationId: 1064 },

  // ABYSSAL_WHIP
  4151: {
    energyCost: 50,
    defenceStyle: 'melee_slash',
    profile: 'quarterAccuracy',
    animationId: 1658,
    targetGraphic: { spotAnimId: 341, delayCycles: 0, height: 96 },
  },
  12773: {
    energyCost: 50,
    defenceStyle: 'melee_slash',
    profile: 'quarterAccuracy',
    animationId: 1658,
    targetGraphic: { spotAnimId: 341, delayCycles: 0, height: 96 },
  },
  12774: {
    energyCost: 50,
    defenceStyle: 'melee_slash',
    profile: 'quarterAccuracy',
    animationId: 1658,
    targetGraphic: { spotAnimId: 341, delayCycles: 0, height: 96 },
  },
  26482: {
    energyCost: 50,
    defenceStyle: 'melee_slash',
    profile: 'quarterAccuracy',
    animationId: 1658,
    targetGraphic: { spotAnimId: 341, delayCycles: 0, height: 96 },
  },

  // SARADOMIN_SWORD
  11838: { animationId: 1132 },

  // SARADOMIN_BLESSED_SWORD
  12809: { animationId: 1132 },

  // ABYSSAL_BLUDGEON
  // capture abyssal-bludgeon-special-attack-packet-data.txt:15: abyssal_miasma_spotanim_bludgeon on the target.
  13263: { profile: 'penance', animationId: 3299, targetGraphic: { spotAnimId: 1284, delayCycles: 15, height: 0 } },

  // ELDER_MAUL
  21003: ELDER_MAUL_SPECIAL_ATTACK,
  27100: ELDER_MAUL_SPECIAL_ATTACK,

  // DINHS_BULWARK
  21015: { defenceStyle: 'melee_crush', animationId: 7511 },

  // DARK_BOW
  11235: { attackType: 'range', animationId: 426 },
  12765: { attackType: 'range', animationId: 426 },
  12766: { attackType: 'range', animationId: 426 },
  12767: { attackType: 'range', animationId: 426 },
  12768: { attackType: 'range', animationId: 426 },

  // MAGIC_SHORTBOW
  861: { attackType: 'range', animationId: 426 },

  // MAGIC_SHORTBOW_I
  12788: { attackType: 'range', animationId: 426 },

  // BALLISTA
  19478: { attackType: 'range', animationId: 7555 },
  19481: { attackType: 'range', animationId: 7555 },

  // DRAGON_CROSSBOW
  21902: { attackType: 'range', animationId: 4230 },

  // OSMUMTENS_FANG — Eviscerate: `weapon_sword_osmumten03_special` with
  // `spotanim_weapon_sword_osmumten_special` on the player, 25% energy (CAPTURE tick 522).
  26219: { defenceStyle: 'melee_stab', energyCost: 25, profile: 'eviscerate', animationId: 11222, graphicId: 2833 },
  27246: { defenceStyle: 'melee_stab', energyCost: 25, profile: 'eviscerate', animationId: 11222, graphicId: 2833 },

  // SOULREAPER_AXE — Behead: free, usable at any energy, spends the soul stacks
  // (/w/Soulreaper_axe). `ancient_axe_special` with its spotanim on the player (CAPTURE tick 473).
  28338: SOULREAPER_AXE_BEHEAD,
  // The (o) kit's own "Behead (o)" (/w/Soulreaper_axe_(o), rev 15273151): RuneLite gameval
  // SpotanimID.ANCIENT_AXE_SPECIAL_SPOTANIM_ORN = 4008 (commit 31bc6440).
  33335: { ...SOULREAPER_AXE_BEHEAD, graphicId: 4008 },

  // VESTAS_LONGSWORD
  22613: { defenceStyle: 'melee_stab', animationId: 7515 },
  22622: { defenceStyle: 'melee_stab', animationId: 7515 },

  // STATIUS_WARHAMMER
  22616: { defenceStyle: 'melee_crush', animationId: 1378 },
  22625: { defenceStyle: 'melee_crush', animationId: 1378 },

  // VESTAS_SPEAR
  22610: { animationId: 8184 },
  22619: { animationId: 8184 },

  // MORRIGANS_THROWNAXE and MORRIGANS_JAVELIN (RuneLite gameval ItemID).
  22634: { attackType: 'range', animationId: 929 },
  22636: { attackType: 'range', animationId: 929 },

  // DRAGON_PICKAXE
  11920: { animationId: 400 },
  12797: { animationId: 400 },
  23677: { animationId: 400 },
  25376: { animationId: 400 },

  // VERAC_FLAIL
  4755: { animationId: 2062 },
  4982: { animationId: 2062 },
} as const;

/**
 * An exact-id entry wins over its combat family's base, so a cosmetic variant whose special draws its
 * own graphic or clip (the Soulreaper axe (o), the ornate godswords) can say so. Such an entry must
 * keep the base's rules.
 */
export function getSpecialAttackDef(weaponId: number): SpecialAttackDef | undefined {
  const definition = SPECIAL_ATTACK_REGISTRY[weaponId] ?? SPECIAL_ATTACK_REGISTRY[getEquipmentCombatBaseId(weaponId)];
  return definition !== undefined && weaponId === 28688 ? { ...definition, animationId: 10656 } : definition;
}

export function hasSpecialAttack(weaponId: number): boolean {
  return getSpecialAttackDef(weaponId) !== undefined;
}
