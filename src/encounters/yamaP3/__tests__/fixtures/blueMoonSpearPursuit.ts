/**
 * Facts extracted from private gameplay capture yama-bluemoonspear-full-session-packet-data.txt: a
 * base (no contract) phase 3 (`hpbar_hud_basehp` 2500, Yama npc 14176) in which the player frees
 * Yama with a Blue Moon spear Break Shackles and is chased until teleporting out on 927. Capture
 * yama-bluemoonspear-packet-data.txt is an excerpt of the same session (its ticks 911-927 are
 * identical), so it is not read separately.
 *
 * Sim tick 0 is the `busy 1->0` after the last `yama_transition_phase 1->0` (tick 885, the phase-3
 * control tick), as in `yamaP3Captures.ts`, and sim tiles are world minus (1472, 10048); Yama's tile
 * is the south-west corner of his 5x5 footprint. Every position is where the actor stood at the END
 * of the tick (`walk`/`run` newcoord, else the `idle` coord, else unchanged since the last report).
 * Yama moves before the player in the server's turn order, so his step on tick T is decided from the
 * player's tile at the end of T - 1.
 */

type Tile = readonly [x: number, y: number];

/** Packet tick of phase 3's control hand-back: sim tick = packet tick - this. */
export const BLUE_MOON_CONTROL_TICK = 885;

/**
 * Where the player lands (`teleport` to (1504, 10087) on 884) and Yama stands, bound, on his spawn
 * tile (`telejump` to (1501, 10076) on 880; `idle` there on 886-889).
 */
export const BLUE_MOON_START = { player: [32, 39] as Tile, yama: [29, 28] as Tile } as const;

/**
 * Break Shackles. 888 (sim 3): the player runs (1504, 10083) -> (1504, 10081), touching Yama's north
 * edge, and plays `human_zamorakspear_lunge` (1710) with `sa_energy` 600 -> 100 on the same tick;
 * Yama, `idle`, shows `special_spell_spear_spotanim` (2791). 889 (sim 4): Yama's `hit id=16,
 * value=74`, and he is still `idle`. The damage is not something the model is held to: it rolls.
 */
export const BLUE_MOON_SPECIAL = { launchTick: 888, impactTick: 889, damage: 74 } as const;

export interface BlueMoonPursuitTick {
  readonly tick: number;
  readonly yama: Tile;
  readonly player: Tile;
}

/**
 * Packet ticks 886-925. Yama first steps on 890, the tick after the hitsplat, and then follows the
 * player at one tile a tick, standing still whenever the player touches his footprint (889, 892,
 * 906-910, 913-917, 922, 924-925). 926 is unchanged; on 927 the player has teleported out.
 */
export const BLUE_MOON_PURSUIT_TRACE: readonly BlueMoonPursuitTick[] = [
  { tick: 886, yama: [29, 28], player: [32, 37] },
  { tick: 887, yama: [29, 28], player: [32, 35] },
  { tick: 888, yama: [29, 28], player: [32, 33] },
  { tick: 889, yama: [29, 28], player: [30, 35] },
  { tick: 890, yama: [29, 29], player: [30, 35] },
  { tick: 891, yama: [29, 30], player: [30, 35] },
  { tick: 892, yama: [29, 30], player: [29, 37] },
  { tick: 893, yama: [29, 31], player: [29, 37] },
  { tick: 894, yama: [29, 32], player: [28, 38] },
  { tick: 895, yama: [28, 33], player: [26, 38] },
  { tick: 896, yama: [27, 34], player: [24, 38] },
  { tick: 897, yama: [26, 34], player: [22, 36] },
  { tick: 898, yama: [25, 34], player: [21, 34] },
  { tick: 899, yama: [24, 34], player: [20, 34] },
  { tick: 900, yama: [23, 34], player: [20, 32] },
  { tick: 901, yama: [22, 33], player: [20, 30] },
  { tick: 902, yama: [21, 32], player: [20, 28] },
  { tick: 903, yama: [21, 31], player: [22, 28] },
  { tick: 904, yama: [21, 30], player: [24, 27] },
  { tick: 905, yama: [21, 29], player: [24, 28] },
  { tick: 906, yama: [21, 29], player: [24, 28] },
  { tick: 907, yama: [21, 29], player: [24, 28] },
  { tick: 908, yama: [21, 29], player: [24, 28] },
  { tick: 909, yama: [21, 29], player: [24, 28] },
  { tick: 910, yama: [21, 29], player: [24, 27] },
  { tick: 911, yama: [21, 28], player: [25, 26] },
  { tick: 912, yama: [21, 27], player: [25, 26] },
  { tick: 913, yama: [21, 27], player: [25, 26] },
  { tick: 914, yama: [21, 27], player: [25, 26] },
  { tick: 915, yama: [21, 27], player: [25, 26] },
  { tick: 916, yama: [21, 27], player: [24, 26] },
  { tick: 917, yama: [21, 27], player: [24, 25] },
  { tick: 918, yama: [21, 26], player: [23, 23] },
  { tick: 919, yama: [21, 25], player: [23, 23] },
  { tick: 920, yama: [21, 24], player: [24, 22] },
  { tick: 921, yama: [21, 23], player: [24, 22] },
  { tick: 922, yama: [21, 23], player: [25, 21] },
  { tick: 923, yama: [21, 22], player: [25, 21] },
  { tick: 924, yama: [21, 22], player: [25, 21] },
  { tick: 925, yama: [21, 22], player: [25, 21] },
];

/**
 * Yama's attacks, by the tick his animation starts. `cast` is `npc_yama01_magic01` (12144) with
 * `delay=30` and the style's spotanim (3243 shadow, 3246 fire); `shadow-crash` is the same sequence
 * with no delay or spotanim, followed by `vfx_player_yama_falling_rock_impact01` map_anims (892 for
 * the 890 crash); `melee` is `npc_yama01_melee01` (12146). 890 is the tick he first steps. Shadow
 * opens, so the opener is ranged (yama-facts-spec.md §1, ranged-style alternation).
 */
export const BLUE_MOON_ATTACKS: readonly {
  readonly tick: number;
  readonly kind: 'shadow-crash' | 'range' | 'magic' | 'melee';
}[] = [
  { tick: 890, kind: 'shadow-crash' },
  { tick: 897, kind: 'range' },
  { tick: 904, kind: 'magic' },
  { tick: 911, kind: 'shadow-crash' },
  { tick: 918, kind: 'range' },
  { tick: 925, kind: 'melee' },
];

/** The melee swing's void flare: `add yama_voidflare (14179)` on 925 at world (1498, 10073). */
export const BLUE_MOON_FLARE = { tick: 925, position: [26, 25] as Tile } as const;
