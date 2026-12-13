/**
 * Facts extracted from private outside.wiki encounter recordings (format 6 JSONL), cited by fight id
 * and recording tick. `cEhyuva1` is the solo raid (revision 243, P1 only, mage hand dead from tick
 * 2988); `gUS5-fHs` (duo, 243), `LkQFdwRQ` and `NnQw7JNV` (two members of one trio, 242) are group
 * raids.
 *
 * How they were read: tiles are the recordings' template-resolved world tiles minus (3200, 5696),
 * the origin of map square (50, 89), so they are the simulator's tiles. A player's tile is the
 * per-tick `me.tile` (its true tile at the end of the tick); the start-of-tick tile of tick `t` is
 * the one recorded on `t - 1`. Offsets count ticks from the cast tick `T`: the cast chat line
 * (portal, Life Siphon), the first `1356` graphic of a wave (lightning; the Left Claw seq starts on
 * the same tick), the `30033` LOC spawn (Crystal Burst), or the projectile launch (falling crystal).
 * Graphic delays are `start - c` in client cycles; heights compare the graphic's `z`, the floor
 * graphics (`1447`, `1356`, `1359`, `1363`) all sitting at `z = -800`. Hitsplat type 16 is a
 * plain damage splat, 6 a heal.
 *
 * Disagreements the simulator still has, kept here and in `olmSpecialsCapture.test.ts`'s todos:
 * - Olm's delayed actions run in one of two timings that switch every few hundred ticks in the
 *   group raids; the solo raid `cEhyuva1` stays in the late one throughout. Early: the Left Claw
 *   and the head return to idle `+ 2` after their seq, a Crystal Burst erupts at `+ 3`, falling
 *   crystals shatter at `+ 3` and Life Siphon pools are re-sent at `+2, +5`. Late: `+ 3`, `+ 4`,
 *   `+ 4` and `+3, +6`.
 *   - Crystals: of the 5,438 recorded (records a scene load re-emits, marked `init`, left out:
 *     `KTDPcgC9@5000` re-sends the `1358` of `@4999`, which shattered the `@4996` crystal at `+ 3`),
 *     3,288 have a `1358` on their tile at `+ 3` and 2,141 at `+ 4`; 9 have none, each launched
 *     1–3 ticks before a scene reload (`kyaBh0bd`, `bjNXGuNO`).
 *   - Life Siphon: 20 recording views of 19 casts (`LkQFdwRQ@4017` and `NnQw7JNV@4031` are one
 *     cast). 12 views (11 casts) re-send at `+3, +6`, the crystals launched within 12 ticks of the
 *     cast landing at `+ 4` (all of them, except 20 of 25 around `LkQFdwRQ@4017`/`NnQw7JNV@4031`,
 *     whose 5 at `+ 3` precede a switch at `NnQw7JNV@4025`); 7 views (7 casts) re-send at
 *     `+2, +5`, every nearby crystal landing at `+ 3`; one view, `gVKmEa8e@3660`, has only the
 *     `+2` re-send (the head, 7554, died at `+5` and the cast never resolved, though the recording
 *     runs on).
 *   - Crystal Burst: every cast whose claw return was recorded pairs a `+ 2` return with a `+ 3`
 *     eruption (123) or `+ 3` with `+ 4` (75, the solo raid's 3 included).
 *   - The head: of the 4,182 crystals launched within 6 ticks of the start of a head attack or turn
 *     seq, 4,169 pair `+ 3` with that seq returning after 2 ticks and `+ 4` with 3 (4,157 of 4,176
 *     when measured from the seq's return).
 *   Both timings come within one Head Phase on an unchanged heartbeat (`NnQw7JNV`: `+ 3` from 3997,
 *   `+ 4` from 4025, `+ 3` from 4095), and nothing recorded shows what selects one, so the
 *   simulator keeps the late one throughout (great-olm-policy.md).
 * - On-tile falling-crystal splats of 15 (`gUS5-fHs@5321`, `KTDPcgC9@4184`, both duos), below the
 *   simulator's 16–25. All 29 attributable on-tile splats span 15–25 and the 82 adjacent ones
 *   10–16, in raids of 2–5 (great-olm-open-questions.md 14).
 */
import type { Coordinate } from '../../../../types/simulation';

// ---------------------------------------------------------------------------------------------
// Teleport Portal (solo): every cast in `cEhyuva1`.
// ---------------------------------------------------------------------------------------------

export interface CapturedPortalCast {
  readonly source: string;
  /** Cast after the mage hand's death (`cEhyuva1@2988`), when the Left Claw plays its solo seqs. */
  readonly mageHandDown: boolean;
  /** The Left Claw LOC's seq on `T` (`7359` paired, `7369` solo). */
  readonly clawSeq: number;
  readonly portal: Coordinate;
  /** The player's start-of-tick tile on `T + 8` (its tile at the end of `T + 7`). */
  readonly startTileAtTeleport: Coordinate;
  /** The player's tile at the end of `T + 8`. */
  readonly tileAfterTeleport: Coordinate;
  /** Offsets with `1359` in the player's spotanim (delay 0). */
  readonly playerGraphicOffsets: readonly number[];
  /** Even offsets where the player's own spell spotanim (`665`) took the slot instead. */
  readonly playerGraphicOverwrittenOffsets: readonly number[];
  /** Offsets with a `1359` graphic on the portal tile (delay 0, `z = -800`). */
  readonly portalGraphicOffsets: readonly number[];
  readonly resultOffset: number;
  readonly resultMessage: string;
  /** The type-16 splat on the player at `T + 9`, or null when there was none. */
  readonly warpHit: { readonly offset: number; readonly amount: number } | null;
}

export const PORTAL_CAST_MESSAGE = 'The Great Olm had no one to pair you with! The magical power will enact soon...';
export const PORTAL_NO_EFFECT_MESSAGE = 'The teleport attack has no effect!';
export const PORTAL_WARP_MESSAGE = 'As you had no pairing... you are taken to a random spot.';

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const SOLO_PORTAL_CASTS: readonly CapturedPortalCast[] = [
  {"source":"cEhyuva1@2905","mageHandDown":false,"clawSeq":7359,"portal":[32,37],"startTileAtTeleport":[32,37],"tileAfterTeleport":[32,37],"playerGraphicOffsets":[0,2,4,6,8],"playerGraphicOverwrittenOffsets":[],"portalGraphicOffsets":[2,4,6,8],"resultOffset":8,"resultMessage":PORTAL_NO_EFFECT_MESSAGE,"warpHit":null},
  {"source":"cEhyuva1@2953","mageHandDown":false,"clawSeq":7359,"portal":[31,48],"startTileAtTeleport":[31,48],"tileAfterTeleport":[31,48],"playerGraphicOffsets":[2,6,8],"playerGraphicOverwrittenOffsets":[0,4],"portalGraphicOffsets":[2,4,6,8],"resultOffset":8,"resultMessage":PORTAL_NO_EFFECT_MESSAGE,"warpHit":null},
  {"source":"cEhyuva1@3009","mageHandDown":true,"clawSeq":7369,"portal":[29,43],"startTileAtTeleport":[29,43],"tileAfterTeleport":[29,43],"playerGraphicOffsets":[0,2,4,6,8],"playerGraphicOverwrittenOffsets":[],"portalGraphicOffsets":[2,4,6,8],"resultOffset":8,"resultMessage":PORTAL_NO_EFFECT_MESSAGE,"warpHit":null},
  {"source":"cEhyuva1@3057","mageHandDown":true,"clawSeq":7369,"portal":[37,48],"startTileAtTeleport":[37,48],"tileAfterTeleport":[37,48],"playerGraphicOffsets":[0,2,4,6,8],"playerGraphicOverwrittenOffsets":[],"portalGraphicOffsets":[2,4,6,8],"resultOffset":8,"resultMessage":PORTAL_NO_EFFECT_MESSAGE,"warpHit":null},
  {"source":"cEhyuva1@3105","mageHandDown":true,"clawSeq":7369,"portal":[32,48],"startTileAtTeleport":[32,48],"tileAfterTeleport":[32,48],"playerGraphicOffsets":[0,2,4,6,8],"playerGraphicOverwrittenOffsets":[],"portalGraphicOffsets":[2,4,6,8],"resultOffset":8,"resultMessage":PORTAL_NO_EFFECT_MESSAGE,"warpHit":null},
  {"source":"cEhyuva1@3249","mageHandDown":true,"clawSeq":7369,"portal":[37,35],"startTileAtTeleport":[37,35],"tileAfterTeleport":[37,35],"playerGraphicOffsets":[0,2,4,6,8],"playerGraphicOverwrittenOffsets":[],"portalGraphicOffsets":[2,4,6,8],"resultOffset":8,"resultMessage":PORTAL_NO_EFFECT_MESSAGE,"warpHit":null},
  {"source":"cEhyuva1@3345","mageHandDown":true,"clawSeq":7369,"portal":[29,42],"startTileAtTeleport":[33,41],"tileAfterTeleport":[29,42],"playerGraphicOffsets":[0,2,4,6,8],"playerGraphicOverwrittenOffsets":[],"portalGraphicOffsets":[2,4,6,8],"resultOffset":8,"resultMessage":PORTAL_WARP_MESSAGE,"warpHit":{"offset":9,"amount":20}},
];

// ---------------------------------------------------------------------------------------------
// Lightning (solo): every complete wave in `cEhyuva1` (the wave at 3425 is cut off by the end of
// the recording at 3443 and left out).
// ---------------------------------------------------------------------------------------------

/**
 * One bolt: its column, direction, and first and last rows. Every bolt had exactly one `1356`
 * graphic (delay 0) per tick from `T`, on `firstY + k * dy` at `T + k`, through `lastY`.
 */
export type CapturedBolt = readonly [x: number, dy: 1 | -1, firstY: number, lastY: number];

export interface CapturedLightningWave {
  readonly source: string;
  readonly mageHandDown: boolean;
  /** The Left Claw LOC's seq on `T` (`7358` paired, `7368` solo). */
  readonly clawSeq: number;
  readonly bolts: readonly CapturedBolt[];
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const SOLO_LIGHTNING_WAVES: readonly CapturedLightningWave[] = [
  {"source":"cEhyuva1@2841","mageHandDown":false,"clawSeq":7358,"bolts":[[29,1,35,52],[32,1,34,52],[36,-1,52,35],[37,1,35,51]]},
  {"source":"cEhyuva1@2937","mageHandDown":false,"clawSeq":7358,"bolts":[[28,-1,52,35],[31,-1,52,34],[36,1,35,52],[37,1,35,51]]},
  {"source":"cEhyuva1@2985","mageHandDown":false,"clawSeq":7358,"bolts":[[28,1,35,52],[29,1,35,52],[36,1,35,52],[37,1,35,51]]},
  {"source":"cEhyuva1@3041","mageHandDown":true,"clawSeq":7368,"bolts":[[30,1,35,52],[33,1,34,52],[35,-1,52,35],[36,1,35,52]]},
  {"source":"cEhyuva1@3089","mageHandDown":true,"clawSeq":7368,"bolts":[[28,-1,52,35],[29,1,35,52],[33,-1,52,34],[37,1,35,51]]},
  {"source":"cEhyuva1@3137","mageHandDown":true,"clawSeq":7368,"bolts":[[30,-1,52,35],[31,-1,52,34],[32,1,34,52],[36,1,35,52]]},
  {"source":"cEhyuva1@3185","mageHandDown":true,"clawSeq":7368,"bolts":[[30,-1,52,35],[32,1,34,52],[35,1,35,52],[36,-1,52,35]]},
  {"source":"cEhyuva1@3233","mageHandDown":true,"clawSeq":7368,"bolts":[[28,-1,52,35],[30,1,35,52],[34,1,34,52],[37,1,35,51]]},
  {"source":"cEhyuva1@3329","mageHandDown":true,"clawSeq":7368,"bolts":[[28,-1,52,35],[33,-1,52,34],[34,1,34,52],[36,1,35,52]]},
];

/**
 * The one solo hit (`cEhyuva1@3051`, wave `@3041`): the column-36 northbound bolt reached row 45
 * on `T + 10`, the player's start-of-tick (and end-of-tick) tile. Protect from Magic was on through
 * `T + 9` and off from the hit tick. The two lines came in this order, the first untagged and the
 * second `@mes_hl_red@`, in all 12 recorded hits (each with a protection prayer on; none recorded
 * without one).
 */
export const SOLO_LIGHTNING_HIT = {
  source: 'cEhyuva1@3051',
  wave: 'cEhyuva1@3041',
  bolt: [36, 1, 35, 52] as CapturedBolt,
  offset: 10,
  startTile: [36, 45] as Coordinate,
  amount: 5,
  messages: [
    "You've been electrocuted to the spot!",
    "@mes_hl_red@You've been injured and can't use protection prayers!",
  ],
} as const;

// ---------------------------------------------------------------------------------------------
// Crystal Burst (solo): every cast in `cEhyuva1`. The player had left the tile by the eruption
// each time, so none shows the shove.
// ---------------------------------------------------------------------------------------------

export interface CapturedCrystalBurst {
  readonly source: string;
  readonly mageHandDown: boolean;
  /** The `30033` LOC's tile, which was the player's start-of-tick tile on `T`. */
  readonly tile: Coordinate;
  /** The Left Claw LOC's seq on `T` (`7356` paired, `7366` solo). */
  readonly clawSeq: number;
  /** `30033` removed and `30034` added. */
  readonly eruptOffset: number;
  /** `30034` removed and map_anim `1338` on the tile. */
  readonly shatterOffset: number;
}

/**
 * The shatter map_anim on the burst tile the tick after the eruption: delay 0 and `z = -800`, the
 * floor height, in all 439 recorded `30034` removals (3 solo, 436 group).
 */
export const CRYSTAL_BURST_SHATTER_GRAPHIC = { spotAnimId: 1338, delayCycles: 0, height: 0 } as const;

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const SOLO_CRYSTAL_BURSTS: readonly CapturedCrystalBurst[] = [
  {"source":"cEhyuva1@2873","mageHandDown":false,"tile":[37,45],"clawSeq":7356,"eruptOffset":4,"shatterOffset":5},
  {"source":"cEhyuva1@3169","mageHandDown":true,"tile":[36,44],"clawSeq":7366,"eruptOffset":4,"shatterOffset":5},
  {"source":"cEhyuva1@3409","mageHandDown":true,"tile":[37,41],"clawSeq":7366,"eruptOffset":4,"shatterOffset":5},
];

/**
 * Offset from the cast at which the Left Claw LOC went back to its idle seq (`7355`, or `7365`
 * solo): all 7 portal casts, 9 lightning waves and 3 bursts.
 */
export const CLAW_SPECIAL_SEQ_TICKS = 3;

/**
 * Offset from a head attack or turn seq (`7339`–`7347`) at which the head LOC went back to its idle
 * seq: 133/133 in the solo raid (69 attacks, 64 turns).
 */
export const HEAD_ACTION_SEQ_TICKS = 3;

// ---------------------------------------------------------------------------------------------
// Falling crystals: 12 Head Phase waves of `LkQFdwRQ` from 4011, in the late timing the simulator
// keeps (every crystal shatters at `+ 4`; the Life Siphon cast `LkQFdwRQ@4017` in the same stretch
// re-sends at `+3, +6`).
// ---------------------------------------------------------------------------------------------

/**
 * Every falling crystal's `1357` projectile, as recorded (all 5,438 launched in the recordings;
 * the other `1357`s are the head's 32-cycle-delayed phase attack): no start delay, 120 cycles of
 * flight, start height 1000, end height 0, slope 10, start offset 64, launched from a tile
 * adjacent to its target (5,438/5,438), with its `1447` shadow sent on the target that tick.
 */
export const FALLING_CRYSTAL_PROJECTILE = {
  startDelayCycles: 0,
  endDelayCycles: 120,
  startHeight: 1000,
  endHeight: 0,
  slope: 10,
  startOffset: 64,
} as const;

/** The shatter `1358` stands at `z = -820`, against `-800` for the shadow `1447` sent on the target at launch. */
export const FALLING_CRYSTAL_SHATTER_HEIGHT = 20;

/**
 * Where a triple's 3 crystals fall. Number the tiles `i = 10 * (y - 35) + (x - 28)`; every recorded
 * triple has exactly one tile in each band (1,356/1,356 in the original corpus: 1,048 Head Phase, 308
 * transition; and 43/43 in `WyrlE3Pn`), e.g. `NnQw7JNV@3515` on 39, 109 and 130. No triple tile has
 * `i > 170`: the pool is rows 35–51 and `[28, 52]`, never the rest of row 52 or the entrance row
 * (`y = 34`). Within each band the counts fit uniform (chi-square 53.4, 51.0 and 77.4 on 56 df over
 * 1,399 tiles each).
 */
export const TRIPLE_CRYSTAL_BANDS = {
  originX: 28,
  originY: 35,
  rowLength: 10,
  bands: [
    [0, 56],
    [57, 113],
    [114, 170],
  ],
} as const;

/**
 * The floor indices (numbered as {@link TRIPLE_CRYSTAL_BANDS}) the head aims Acid Spray, Crystal Bomb
 * and Life Siphon at, by the mouth's row: the rows it faces plus the next row's first tile. With `N`
 * targets and stride `s = ceil((hi - lo) / N)`, target `k` (in ascending order) lies in
 * `[lo + k * s, min(lo + (k + 1) * s - 1, hi)]`, the triples' rule over their whole floor (`[0, 170]`,
 * 3 targets, `s = 57`). Every scale-1 cast fits: in live kills 197/197 sprays (1,637 spits), 183/183
 * bomb casts and 41/41 Life Siphons (82 pools); in RSProx `sub-843`, `sub-3282` and `sub-3285` 6/6
 * sprays, 4/4 bomb casts and 2/2 Life Siphons. On the extra rows (45, 50, 52) only `x = 28` is ever hit
 * (23 live spits).
 */
export const FACED_FLOOR_INDEX_RANGES: Readonly<Record<42 | 44 | 46, readonly [lo: number, hi: number]>> = {
  42: [0, 100],
  44: [40, 150],
  46: [90, 170],
};

export interface CapturedCrystalWave {
  /** Ticks after `LkQFdwRQ@4011`. */
  readonly offset: number;
  readonly crystals: readonly {
    readonly target: Coordinate;
    readonly source: Coordinate;
    /** Ticks from launch to the shatter. */
    readonly land: number;
  }[];
  /** A single crystal's target was this player's start-of-tick tile (another member's, when not the recorder's). */
  readonly singleOn: 'recorder' | 'otherPlayer' | null;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const HEAD_PHASE_CRYSTAL_WAVES: readonly CapturedCrystalWave[] = [
  {"offset":0,"crystals":[{"target":[37,37],"source":[37,38],"land":4},{"target":[36,42],"source":[35,43],"land":4},{"target":[32,48],"source":[31,48],"land":4}],"singleOn":null},
  {"offset":2,"crystals":[{"target":[37,45],"source":[36,44],"land":4}],"singleOn":"otherPlayer"},
  {"offset":4,"crystals":[{"target":[37,35],"source":[36,36],"land":4},{"target":[37,40],"source":[36,41],"land":4},{"target":[28,50],"source":[28,49],"land":4}],"singleOn":null},
  {"offset":6,"crystals":[{"target":[35,38],"source":[36,38],"land":4}],"singleOn":"recorder"},
  {"offset":8,"crystals":[{"target":[32,37],"source":[32,36],"land":4},{"target":[33,43],"source":[32,42],"land":4},{"target":[37,47],"source":[36,47],"land":4}],"singleOn":null},
  {"offset":10,"crystals":[{"target":[37,43],"source":[36,43],"land":4}],"singleOn":"otherPlayer"},
  {"offset":12,"crystals":[{"target":[28,36],"source":[29,37],"land":4},{"target":[33,44],"source":[32,45],"land":4},{"target":[31,50],"source":[32,50],"land":4}],"singleOn":null},
  {"offset":14,"crystals":[{"target":[28,49],"source":[29,48],"land":4}],"singleOn":"otherPlayer"},
  {"offset":16,"crystals":[{"target":[37,36],"source":[36,35],"land":4},{"target":[30,41],"source":[31,40],"land":4},{"target":[36,48],"source":[37,49],"land":4}],"singleOn":null},
  {"offset":18,"crystals":[{"target":[35,43],"source":[36,44],"land":4}],"singleOn":"otherPlayer"},
  {"offset":20,"crystals":[{"target":[28,35],"source":[28,36],"land":4},{"target":[36,44],"source":[35,43],"land":4},{"target":[35,48],"source":[34,49],"land":4}],"singleOn":null},
  {"offset":22,"crystals":[{"target":[32,50],"source":[31,50],"land":4}],"singleOn":"otherPlayer"},
];

/**
 * `LN8ExE-X@5783` (late timing): a single crystal on the recorder's start-of-tick tile, which was
 * still its start-of-tick tile on the shatter tick `T + 4`, where the 17 splat landed (none at `+ 3`).
 */
export const FALLING_CRYSTAL_HIT = {
  source: 'LN8ExE-X@5783',
  target: [37, 38] as Coordinate,
  offset: 4,
  amount: 17,
} as const;

// ---------------------------------------------------------------------------------------------
// Life Siphon: one Head Phase cast seen by two members of the same trio. `LkQFdwRQ@4017` and
// `NnQw7JNV@4031` are the same tick of that raid (identical pools and projectiles).
// ---------------------------------------------------------------------------------------------

export const LIFE_SIPHON_CAST_MESSAGE = 'The Great Olm prepares to absorb energy from anyone unprotected...';
export const LIFE_SIPHON_HIT_MESSAGE = 'Your health is sapped!';

export const LIFE_SIPHON_CAST = {
  source: 'LkQFdwRQ@4017',
  /** The head faced LEFT on the East wall; both `1355` projectiles started here. */
  mouth: [38, 46] as Coordinate,
  projectile: { startDelayCycles: 32, startHeight: 360, endHeight: 0, slope: 5 },
  /** Each pool's `1355` flight (`endDelayCycles`) and Chebyshev distance from the mouth. */
  pools: [
    { tile: [33, 45] as Coordinate, distance: 5, endDelayCycles: 96 },
    { tile: [28, 49] as Coordinate, distance: 10, endDelayCycles: 146 },
  ],
  /** Each pool's `1363` graphic on `T` has the delay of its projectile's flight; later ones have none. */
  poolResendOffsets: [3, 6],
  resolveOffset: 8,
  /** The recorder, off both pools at the start of `T + 8` (start tile `[37, 36]`, 50 HP): its splat and the head's heal splat. */
  offPool: { startTile: [37, 36] as Coordinate, hpBefore: 50, damage: 11, headHeal: 55 },
  /** `NnQw7JNV@4031`: the other recorder, whose start-of-tick tile on `T + 8` was a pool: no message, no splat. */
  onPool: { source: 'NnQw7JNV@4031', startTile: [28, 49] as Coordinate },
} as const;

/**
 * A `+2, +5` cast that also resolved on `T + 8`: "Your health is sapped!" with a 10 splat on the
 * recorder (46 HP) and a 100 heal splat on the head, both on `T + 8`.
 *
 * Across the archive, 15 of the 20 views show the resolution (that message, a head heal splat, or
 * both), always on `T + 8` and on no other tick from `T` to `T + 9`, in both re-send patterns.
 * Three completed views show neither (`OeNrkmq8@4139`, `KTDPcgC9@5036`, `NGECvgVC@5261`), and
 * two end with the head's death before `T + 8`: `gVKmEa8e@3660` (`+5`) and `DmNE3_ZY@3527` (`+6`,
 * after both `+3, +6` re-sends).
 */
export const LIFE_SIPHON_OTHER_PATTERN = {
  source: 'gUS5-fHs@5329',
  poolResendOffsets: [2, 5],
  resolveOffset: 8,
} as const;

// ---------------------------------------------------------------------------------------------
// Head Phase opening: every recorded final stand (21 views; `LkQFdwRQ@3983`/`NnQw7JNV@3997` and
// `0ImMZv2P@3367`/`wINC8y-i@3371` are one raid each). `T` is the tick of "The Great Olm is giving
// its all. This is its final stand.", which in every view is also the first Head Phase wave. The
// head acts on through the wait, and `NGECvgVC@5261` casts Life Siphon (Head Phase only) on `T`.
// ---------------------------------------------------------------------------------------------

export const HEAD_PHASE_MESSAGE = 'The Great Olm is giving its all. This is its final stand.';

export interface CapturedHeadPhaseOpening {
  readonly source: string;
  /** Offset of the last claw's fall seq (`7370` Left Claw or `7352` Right Claw LOC). */
  readonly lastClawFall: number;
  /** Offset of that claw's NPC `death` event. */
  readonly lastClawDeath: number;
  /** `T` falls on one of the head's 4-tick action beats (attack or turn seqs every 4 ticks around it). */
  readonly onActionBeat: boolean;
  /** Crystals in the first wave, on `T`. */
  readonly firstWaveCrystals: 1 | 3;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const HEAD_PHASE_OPENINGS: readonly CapturedHeadPhaseOpening[] = [
  {"source":"NnQw7JNV@3997","lastClawFall":-3,"lastClawDeath":-4,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"LkQFdwRQ@3983","lastClawFall":-3,"lastClawDeath":-4,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"0ImMZv2P@3367","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"wINC8y-i@3371","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"gVKmEa8e@3550","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"DmNE3_ZY@3285","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"kyaBh0bd@8892","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"Hk6dQthj@6057","lastClawFall":-4,"lastClawDeath":-5,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"gUS5-fHs@5239","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"aubQPjl1@6405","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"OeNrkmq8@4029","lastClawFall":-3,"lastClawDeath":-4,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"ByLHHnoS@4679","lastClawFall":-4,"lastClawDeath":-5,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"d3mGPAE2@5589","lastClawFall":-4,"lastClawDeath":-4,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"KTDPcgC9@4942","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"LN8ExE-X@5683","lastClawFall":-4,"lastClawDeath":-4,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"bKN4j7E8@4589","lastClawFall":-4,"lastClawDeath":-4,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"NGECvgVC@5261","lastClawFall":-4,"lastClawDeath":-4,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"bjNXGuNO@3340","lastClawFall":-3,"lastClawDeath":-4,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"TD_ZTlJc@3569","lastClawFall":-3,"lastClawDeath":-3,"onActionBeat":false,"firstWaveCrystals":3},
  {"source":"-25VcTB5@2649","lastClawFall":-4,"lastClawDeath":-5,"onActionBeat":true,"firstWaveCrystals":1},
  {"source":"ZyQwoX6m@2713","lastClawFall":-4,"lastClawDeath":-4,"onActionBeat":true,"firstWaveCrystals":1},
];

// ---------------------------------------------------------------------------------------------
// Head turning (solo): `cEhyuva1` from 3208, the mage hand down. The Left Claw's 3214 swing (44)
// turns the head RIGHT at 3217; it turns back to MIDDLE at 3221 (an AUTO slot, the player out of
// its sight), so the auto moves to 3225. The 3222 swing hits (17) before that shifted auto; the
// head attacks MIDDLE at 3225 and 3229, does not turn on the 3233 SPECIAL (Lightning) and attacks
// MIDDLE at 3237. The 3232 swing misses (a 0).
// ---------------------------------------------------------------------------------------------

export interface CapturedHeadTraceTick {
  readonly tick: number;
  /** The player's tile at the end of the tick. */
  readonly end: Coordinate;
  /** A Left Claw swing whose splat was positive (the 3232 miss is left out). */
  readonly hit: boolean;
  /** The head's attack or turn seq started this tick. */
  readonly head: number | null;
}

export const SOLO_HEAD_TRACE_START: Coordinate = [37, 41];

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const SOLO_HEAD_TRACE: readonly CapturedHeadTraceTick[] = [
  {"tick":3208,"end":[37,39],"hit":false,"head":null},
  {"tick":3209,"end":[37,41],"hit":false,"head":7345},
  {"tick":3210,"end":[37,43],"hit":false,"head":null},
  {"tick":3211,"end":[37,45],"hit":false,"head":null},
  {"tick":3212,"end":[37,45],"hit":false,"head":null},
  {"tick":3213,"end":[37,43],"hit":false,"head":7345},
  {"tick":3214,"end":[37,41],"hit":true,"head":null},
  {"tick":3215,"end":[37,39],"hit":false,"head":null},
  {"tick":3216,"end":[36,38],"hit":false,"head":null},
  {"tick":3217,"end":[36,40],"hit":false,"head":7341},
  {"tick":3218,"end":[36,42],"hit":false,"head":null},
  {"tick":3219,"end":[36,44],"hit":false,"head":null},
  {"tick":3220,"end":[37,45],"hit":false,"head":null},
  {"tick":3221,"end":[37,43],"hit":false,"head":7342},
  {"tick":3222,"end":[37,41],"hit":true,"head":null},
  {"tick":3223,"end":[37,41],"hit":false,"head":null},
  {"tick":3224,"end":[37,39],"hit":false,"head":null},
  {"tick":3225,"end":[36,38],"hit":false,"head":7345},
  {"tick":3226,"end":[36,40],"hit":false,"head":null},
  {"tick":3227,"end":[36,42],"hit":false,"head":null},
  {"tick":3228,"end":[36,44],"hit":false,"head":null},
  {"tick":3229,"end":[37,45],"hit":false,"head":7345},
  {"tick":3230,"end":[37,45],"hit":false,"head":null},
  {"tick":3231,"end":[37,43],"hit":false,"head":null},
  {"tick":3232,"end":[37,41],"hit":false,"head":null},
  {"tick":3233,"end":[37,39],"hit":false,"head":null},
  {"tick":3234,"end":[36,38],"hit":false,"head":null},
  {"tick":3235,"end":[36,40],"hit":false,"head":null},
  {"tick":3236,"end":[36,42],"hit":false,"head":null},
  {"tick":3237,"end":[36,44],"hit":false,"head":7345},
];

/** `cEhyuva1`'s P1 cycle: 3217 is a SPECIAL step, sim tick 35 (P1's SPECIALs are 19 mod 16). */
export const SOLO_HEAD_TRACE_TICK_OFFSET = 3182;

// ---------------------------------------------------------------------------------------------
// Mage Hand death (solo): `cEhyuva1@2988`. One positive splat (15) and no other hit that tick or in
// flight: the claw dies on 2988 and its fall seq `7352` starts a tick later, as for every recorded
// claw whose lethal tick ends on a positive splat with nothing serviced after it (the engine's queued
// NPC death, `src/core/npcDeath.ts`). The Left Claw's grip `7363` comes on the first heartbeat at
// least 3 ticks after the fall, 2993, a NULL step: the 3001 SPECIAL is skipped and the next special,
// Portals (`7369`), comes at 3009. The previous special was Lightning at 2985.
// ---------------------------------------------------------------------------------------------

export const SOLO_MAGE_HAND_DEATH = {
  source: 'cEhyuva1@2988',
  /** The SPECIAL step before the death (Lightning, paired seq `7358`). */
  previousSpecial: 2985,
  death: 2988,
  fall: 2989,
  grip: 2993,
  /** No special on this SPECIAL step: the grip on the NULL step swapped them. */
  skippedSpecial: 3001,
  nextSpecial: 3009,
} as const;
