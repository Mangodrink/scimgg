/**
 * Facts extracted from private gameplay capture yama-bluemoonspear-full-session-packet-data.txt: one
 * Yama session in which the player wields the Blue Moon spear with the full Blue Moon set, and throws
 * Break Shackles at phase-3 Yama (npc 14176). The capture has no worn-items packets; the weapon worn
 * is read off `combat_weapon_category` (varbit 357): 22 while the spear is worn. On each tick it is set
 * (193, 848, 876) `equip_staff` (2247) plays beside one `equip_fun` (2238). Outside the bank deposit
 * of the worn items on tick 49, 2247 otherwise plays only on ticks a staff goes on (categories 18 and
 * 24), while 2238 also plays alone on the Emberlight's (category 9).
 * So the spear's wield sound is taken to be 2247.
 *
 * - Tick 888, the special: `sa_attack` 1 -> 0, `sa_energy` 600 -> 100, `tracking_special_attacks_used`
 *   +1. The player plays `human_zamorakspear_lunge` (1710); Yama gets `special_spell_spear_spotanim`
 *   (2791) at `delay=10` with no height sent; the one player sound is `synth_sound newstaff (2555)`,
 *   delay 0. Experience rises in Strength (540) and Hitpoints (180) only. `com_mode` was last set to 1
 *   on 873 and is unchanged, so Swipe was selected: the special plays the Fend clip ("uses the Fend
 *   animation", /w/Blue_Moon_spear) on another style, and its sound replaces Swipe's.
 * - Tick 889: Yama takes `hit id=16, value=74`, one tick after the special.
 * - Every `human_sword_slash` (390) with `hacksword_slash` (2500) in the session, 101 swings, is on
 *   category 9 (the Emberlight, whose special 11138 shares it on 597), including tick 913 of the shorter
 *   yama-bluemoonspear-packet-data.txt, which is the tail of this session. No ordinary spear swing
 *   appears in either capture; nor does a block while the spear is worn.
 */
export const BLUE_MOON_SPEAR_SPECIAL = {
  tick: 888,
  sequence: 1710,
  /** `[id, delay in client cycles]`, the player's own sounds only. */
  sounds: [[2555, 0]] as readonly (readonly [number, number])[],
  targetGraphic: { spotAnimId: 2791, delayCycles: 10, height: 0 },
  experienceSkills: ['strength', 'hitpoints'] as readonly string[],
  splatTick: 889,
} as const;

/** The spear's wield sound, `equip_staff`, as derived above. */
export const BLUE_MOON_SPEAR_WIELD_SOUND = 2247;
