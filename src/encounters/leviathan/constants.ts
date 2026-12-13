/**
 * The Leviathan's lair: map square 32_99, region 8291 in RuneLite's Discord plugin
 * (runelite-client/.../discord/DiscordGameEventType.java, BOSS_THE_LEVIATHAN, at
 * 9af7b54deaac35b3153af06195d66c1d68fbea5a), the same table that gives Duke's 12132.
 */
export const LEVIATHAN_MAP_SQUARE = { x: 32, y: 99 } as const;

/**
 * Sequences, pinned cache 2772; RuneLite gameval AnimationID names (NPC_LEVIATHAN_01_*) at
 * 5d515bc6bc2dc3b1d79629088858ecb48b5a3ae4. How each plays is recorded in a normal-mode kill
 * (20261130-201117-region-8291.jsonl), whose animations Awakened mode shares:
 * - an orb on a 2- or 3-tick volley plays `projectileStart` on its launch tick and `projectileSingle`
 *   on the next (each one tick long);
 * - a 1-tick volley opens with that single form, then holds `projectileLoop` (a one-tick loop) for
 *   every later orb and plays `projectileEnd` on the tick after the last;
 * - the roar after each volley is `roar`, which gameval names STUN_01;
 * - a stun swaps its pose to `stunIdle` for the stun's length;
 * - `spawn` plays as it appears, `death` as it dies.
 */
export const LEVIATHAN_SEQS = {
  idle: 10276,
  projectileStart: 10278,
  projectileLoop: 10279,
  projectileEnd: 10280,
  projectileSingle: 10281,
  roar: 10282,
  bite: 10283,
  spinStart: 10285,
  spinLoop: 10286,
  spinEnd: 10287,
  spitStart: 10288,
  spitLoop: 10289,
  explosionStart: 10290,
  spawn: 10291,
  death: 10293,
  stunIdle: 10294,
} as const;

/**
 * Spotanims, pinned cache 2772; RuneLite gameval SpotanimID names at the same revision. Every launch
 * puts a flash on the Leviathan: the `*Launch` set with the single form, the `*LoopLaunch` set during
 * a 1-tick volley's loop. Each roar drops falling rocks (FALLING_BREAK_01/02 that shatter, FALLING_STAY_*
 * that stay) on their tiles 20, 50 or 80 cycles after the roar; the one on the player's tile is a
 * FALLING_STAY rock, and `LEVIATHAN_RUBBLE_LOC_ID` appears there 7 ticks after the roar.
 * The stun shows the large Shadow Barrage impact on it. The Smoke Blast (R2) spits `smokeSpit` at the
 * player's tile, `smokeSpitLanding` shows where the first spit on a tile lands, and `smokeExplosion` and
 * `smokeBlast` play on it with the explosion and end clips. The Lightning Barrage (R2) shows `lightningCharge` on
 * it on every beam tick and `lightningBeam` on the beam's tiles; each orb (`lightningOrb`) marks its tile with
 * `lightningOrbMarker` and lands with `lightningOrbLanding`.
 */
export const LEVIATHAN_SPOTANIMS = {
  rangedLoopLaunch: 2481,
  meleeLoopLaunch: 2482,
  magicLoopLaunch: 2483,
  rangedLaunch: 2484,
  meleeLaunch: 2485,
  magicLaunch: 2486,
  rangedOrb: 2487,
  meleeOrb: 2488,
  magicOrb: 2489,
  rangedImpact: 2490,
  meleeImpact: 2491,
  magicImpact: 2492,
  rockBreak: 2475,
  rockBreakAlt: 2476,
  rockStay: 2477,
  rockStay2: 2478,
  rockStay3: 2479,
  rockStay4: 2480,
  stunImpact: 2379,
  smokeSpit: 2472,
  smokeSpitLanding: 2473,
  rubbleCrumble: 2474,
  smokeExplosion: 2494,
  smokeBlast: 2505,
  lightningCharge: 2493,
  lightningBeam: 2503,
  lightningOrbLanding: 2504,
  lightningOrb: 2506,
  lightningOrbMarker: 1446,
  tornadoHit: 2507,
  /** The pathfinder's arrival: a "+" on its spawn tile, in four waves before it appears. */
  pathfinderArrival: 2298,
} as const;
/**
 * How high the Smoke Blast's flat rings (`smokeExplosion`, `smokeBlast`) ride above it, in height units. Recorded at
 * height 0 on it, but its base is the pool's ground (cache height -88), under the platform's ground (-144) and the
 * slabs' tops 108 above that, so at 0 our depth test hides them under the slabs, where the game shows them over the platform. Lifted to
 * the slabs' tops plus the rings' own 10 units of thickness (models 48334 and 48344), so they show on the platform.
 */
export const LEVIATHAN_SMOKE_RING_HEIGHT = 144 - 88 + 108 + 10;
/**
 * The player's stumble as rubble lands on them and pushes them a tile, with the push. Recorded: 1114 on every spit push
 * (R3 tick 205, 2026-12-01 ticks 113 and 486). R3's rock push (184) shows none because it landed mid-crossbow-shot: the
 * shot (15114, forced priority 6) outranks the stumble (priority 5). 15114 was once read as the rock's stumble; it is
 * the Ascension crossbows' left shot, every 4 ticks in all three recordings.
 */
export const LEVIATHAN_PLAYER_PUSH_SEQ = 1114;

/** Recorded cycle offsets of the falling rocks after a roar. */
export const LEVIATHAN_ROCK_DELAY_CYCLES = [20, 50, 80] as const;
/**
 * The orb projectile as recorded: packet slope, start offset and heights. It launches from `launchTile`, not the
 * boss's centre.
 */
export const LEVIATHAN_ORB_PROJECTILE = { slope: 30, startOffset: 124, startHeight: 550, endHeight: 100 } as const;

/** `LEVIATHAN_RUBBLE` in RuneLite's gameval ObjectID1, drawn where a boulder blocks a tile. */
export const LEVIATHAN_RUBBLE_LOC_ID = 47590;

/**
 * The volley sequence, https://oldschool.runescape.wiki/w/The_Leviathan/Strategies#Fight_overview:
 * each step's ticks between orbs and the styles it draws from. R2 and R1 (facts spec) record the rest:
 * the orbs fired, the ticks from launch to hit, and the packet's flight in cycles. Steps 1-6 are R1
 * and step 3's 8 orbs and step 4's 12 are confirmed by R2; step 7's 10 orbs is Policy (copying step 6),
 * since R1's two were cut short by a stun.
 */
export type LeviathanOrbStyle = 'melee' | 'range' | 'magic';
export interface LeviathanVolleyStep {
  readonly intervalTicks: number;
  readonly styles: readonly LeviathanOrbStyle[];
  readonly orbs: number;
  readonly hitDelayTicks: number;
  readonly flightCycles: number;
}
const RANGED_MAGIC: readonly LeviathanOrbStyle[] = ['range', 'magic'];
const ALL_STYLES: readonly LeviathanOrbStyle[] = ['range', 'magic', 'melee'];
export const LEVIATHAN_VOLLEY_STEPS: readonly LeviathanVolleyStep[] = [
  { intervalTicks: 3, styles: RANGED_MAGIC, orbs: 6, hitDelayTicks: 5, flightCycles: 120 },
  { intervalTicks: 2, styles: RANGED_MAGIC, orbs: 8, hitDelayTicks: 5, flightCycles: 120 },
  { intervalTicks: 2, styles: ALL_STYLES, orbs: 8, hitDelayTicks: 4, flightCycles: 90 },
  { intervalTicks: 1, styles: RANGED_MAGIC, orbs: 12, hitDelayTicks: 3, flightCycles: 60 },
  { intervalTicks: 1, styles: ALL_STYLES, orbs: 10, hitDelayTicks: 3, flightCycles: 60 },
  { intervalTicks: 1, styles: ALL_STYLES, orbs: 10, hitDelayTicks: 2, flightCycles: 30 },
  // Step 7's 1-tick hit is INFERENCE from the Wiki's "1 tick to react" (open question 2).
  { intervalTicks: 1, styles: ALL_STYLES, orbs: 10, hitDelayTicks: 1, flightCycles: 20 },
];
/**
 * Awakened mode skips the normal fight's first step: R2's first orbs land 4 and 6 ticks after spawn (2-tick
 * gap, 120-cycle flight) where R1's normal fight opens 4, 7 (3-tick gap), so the fight opens at step index 1.
 * Every wound reset returns to step index 2: R2's eight post-wound volleys all fire 2-tick, 90-cycle orbs.
 * Fitted (LEVIATHAN_VOLLEYS R1/R2, LEVIATHAN_STUNS woundHits in leviathanCapture.ts; open questions 1 and 6).
 * The 25% reset returning to the same step is Policy: R2 shows only wound resets (open question 6).
 */
export const LEVIATHAN_AWAKENED_OPENING_STEP = 1;
export const LEVIATHAN_RESET_STEP = 2;
/** The orb's packet starts 30 cycles after the launch animation (R1: the flights run 120 to 20 cycles from there). */
export const LEVIATHAN_ORB_LAUNCH_DELAY_CYCLES = 30;
/**
 * The roar comes one volley interval after the last orb, and the next volley 5 ticks after the debris
 * (6 after a 1-tick step); its chip hit lands a tick after the debris (R1 ticks 376-477).
 */
export const LEVIATHAN_NEXT_VOLLEY_DELAY_TICKS = 5;
export const LEVIATHAN_ROAR_CHIP_DELAY_TICKS = 1;
/** A bite's hit lands a tick after its animation (R2: bite on tick 1724, a 53 on 1725). */
export const LEVIATHAN_BITE_HIT_DELAY_TICKS = 1;
/**
 * The chance that an attack it throws while the player stands beside the pool is a bite. Policy (open question 8): rare,
 * as Awakened bites are. Recorded: R2 bit once (1724); none of 76 attacks thrown with the player beside the pool in both
 * Awakened packet logs and six Awakened recordings was a bite (`LEVIATHAN_AWAKENED_BITE_EXPOSURES`), where one in eight
 * would leave about 1 run in 26,000 with none.
 */
export const LEVIATHAN_BITE_CHANCE = 1 / 100;
/**
 * Ticks from a bite to its next action. Recorded: every bite in R2 (1724) and R3 (140, 204, 217, 312) was followed by
 * the next orb 4 ticks later.
 */
export const LEVIATHAN_BITE_RECOVERY_TICKS = 4;
/**
 * The longest it holds for a wound attack in flight before carrying on without it. Recorded: in R2 it took no action
 * between any stun and its wound hit, up to 11 ticks after the stun (1437 → 1448, 1498 → 1509), while unbroken stuns
 * resumed 9 and 10 ticks after (1686 → 1695, 1713 → 1723). The bound itself is Policy, for a hit that never lands.
 */
export const LEVIATHAN_WOUND_HOLD_MAX_TICKS = 6;
/**
 * The roar's rubble appears 7 ticks after the roar (R1 ticks 379 to 386, R2 ticks 1709 to 1716). That
 * damage lands on the same tick is an inference (open question 4).
 */
export const LEVIATHAN_DEBRIS_FALL_TICKS = 7;
/** One of the two ways a set's random rocks fall (`LEVIATHAN_RANDOM_DEBRIS_PATTERNS`). */
interface LeviathanRockPattern {
  /** Recorded sets that fell this way, the chance of this pattern. */
  sets: number;
  /** The fewest rocks recorded in one of those sets. */
  minRocks: number;
  /** Entry i: how many of those sets had `minRocks + i` rocks. */
  rockCounts: readonly number[];
  /** Entry r: how likely an open tile r rings (Chebyshev) from the boss's centre is to get a rock; none past the end. */
  ringWeights: readonly number[];
}
/**
 * A set's random rocks, besides the stays, fall in one of two patterns: close round the pool, reaching ring 6 to 8, or
 * spread out to ring 9 or 10. Recorded (open question 4, fixture `LEVIATHAN_RANDOM_ROCKS`): in 683 sets (661 normal
 * mode, 22 Awakened) of third-party recordings (2026-11-25 to 2026-12-01) and both Awakened packet logs, 356 reached no
 * further than ring 8 and 327 put at least 2 rocks, never 1, at ring 9 or 10; the close sets had 9 to 27 rocks (mean
 * 16.0) and 1.49 of the pool corners' 4, the spread ones 15 to 36 (mean 25.1) and 0.22. Each pattern's counts are its
 * recorded ones, and its ring weights the share of open tiles (platform tiles free of rubble, of the set's stays and
 * of falling rocks) in that ring that got a rock (Fitted: drawing tiles by them gives each ring's recorded mean rocks
 * within 0.2).
 */
export const LEVIATHAN_RANDOM_DEBRIS_PATTERNS: readonly LeviathanRockPattern[] = [
  {
    sets: 356,
    minRocks: 9,
    rockCounts: [2, 8, 11, 26, 32, 38, 43, 46, 44, 34, 28, 19, 13, 5, 2, 3, 0, 1, 1],
    ringWeights: [0, 0, 0, 0, 0.38, 0.138, 0.097, 0.064, 0.016],
  },
  {
    sets: 327,
    minRocks: 15,
    rockCounts: [2, 1, 2, 14, 7, 17, 18, 22, 31, 33, 23, 31, 39, 22, 18, 21, 13, 4, 3, 4, 1, 1],
    ringWeights: [0, 0, 0, 0, 0.055, 0.045, 0.082, 0.098, 0.121, 0.083, 0.038],
  },
];
/** Every recorded stays rock fell 50 cycles after the roar (R1, R2). */
export const LEVIATHAN_STAY_ROCK_DELAY_CYCLES = 50;
/**
 * Ticks from a roar to its rock landing, by the rock's graphic delay: 6 for 20 cycles, 7 for 50 and 8 for 80. Recorded
 * (P1): all 93 rocks that landed before the kill sounded on their tiles those ticks later. Its damage on the same
 * tick is an inference (open question 4).
 */
export function debrisFallTicks(delayCycles: number): number {
  return LEVIATHAN_DEBRIS_FALL_TICKS + Math.round((delayCycles - LEVIATHAN_STAY_ROCK_DELAY_CYCLES) / 30);
}
export const LEVIATHAN_FIRST_VOLLEY_DELAY_TICKS = 5;

/**
 * Unprotected max hits. Normal mode: Strategies, Fight overview (50 melee, 24 ranged, 32 magic,
 * 25 boulders). Awakened: the main page infobox's second column (86 melee, 41 ranged, 55 magic);
 * which column is Awakened is open question 5. The boulder value is the normal one.
 */
export const LEVIATHAN_MAX_HIT = { melee: 86, range: 41, magic: 55 } as const;
export const LEVIATHAN_BOULDER_MAX_HIT = 25;
/**
 * The roar's chip: "up to 7 chip damage" (Strategies, Fight overview), from 4. Recorded (`LEVIATHAN_ROAR_CHIPS`): all 449
 * chips in the third-party recordings (2026-11-25 to 2026-12-01, both modes) were 4 to 7, about as often each.
 */
export const LEVIATHAN_ROAR_DAMAGE: readonly [number, number] = [4, 7];

/**
 * Stun: 15 ticks, "reduced by 50%" in Awakened mode (Strategies, Fight overview and Awakened mode). R2's
 * unbroken stuns held the stun idle for 8 and 9 ticks (1687–1694, 1714–1722), and its volley resumed 9
 * and 10 ticks after the stun (1686→1695, 1713→1723); 8 is Policy between those and the halved 7.5
 * (open question 9). Damage while stunned is capped at 10 (Strategies, Fight overview).
 */
export const LEVIATHAN_STUN_TICKS = 8;
/**
 * How many ticks past the stun's end an attack from behind still hits the wound. Recorded (`LEVIATHAN_WOUND_LAUNCHES`):
 * of 77 wound attacks in six Awakened recordings (2026-11-25 and 2026-11-26), 7 launched on the 9th tick after the stun
 * message, the tick after the stun's 8 (`LEVIATHAN_STUN_TICKS`), and none later. No action comes before that late tick
 * is over: the action due when the stun took hold waits `LEVIATHAN_STUN_TICKS`, but no less than to the tick after the
 * late tick, the 10th after the chat. Fitted (`LEVIATHAN_STUN_RESUMES`, open question 6): none of the seven late wound
 * attacks met an orb on its launch tick (with the boss's turn before the player's, an orb due on the 9th would come
 * first), and two unbroken stuns resumed on the 10th (R2 1713, relative 474, due a tick after the stun; 2026-11-26 15:46,
 * stun on 51); R2's unbroken stun on 1686 (relative 447), also due a tick after it, resumed on the 9th instead.
 */
export const LEVIATHAN_WOUND_LATE_TICKS = 1;
/**
 * Ticks from a stunning shadow spell's cast to the stun taking hold, at any distance. Recorded: 2 for all 21 stuns checked
 * in six recordings (R2, the Awakened attempt, among them; 2026-11-30 to 2026-12-01; not every stun in R2 was checked), cast from 3 to 6 tiles off its body, where the standard
 * magic hit delay would give 3 from 5 tiles out. Beyond 6 tiles is Policy.
 */
export const LEVIATHAN_STUN_DELAY_TICKS = 2;
export const LEVIATHAN_STUNNED_HIT_CAP = 10;
/**
 * The "gaping wound on its backside" (Strategies, Fight overview): how many of the platform's eight sections round from
 * the player's at the stun an attack must start to hit it (`isBehind`). Recorded: every one of 40 wound hits was 3 or 4.
 */
export const LEVIATHAN_WOUND_MIN_SECTIONS = 3;
/**
 * A ranged hit on the wound deals at least "~65% of your maximum hit" (Strategies, Fight overview). The exact 65%, and
 * the attack never missing so that the minimum always applies, are Policy (open question 6). The recorded hits
 * (`LEVIATHAN_WOUND_HITS`) rule out lifting a 0-to-max roll to the minimum; they roll from it twice
 * (`LEVIATHAN_RANGED_DAMAGE_ROLLS`). The fit is in docs/encounters/leviathan-policy.md#stun-and-wound.
 */
export const LEVIATHAN_WOUND_RANGED_MINIMUM_PERCENT = 65;
/**
 * A ranged attack on it started inside the pathfinder's area (`PATHFINDER_RANGED_MINIMUM_PERCENT`) or at the wound rolls
 * its damage twice, each uniformly from that minimum to the max hit, and keeps the higher (`playerDamageRoll`). Fitted
 * (open question 14, which gives the fit; `LEVIATHAN_AREA_RANGED_HITS`, `LEVIATHAN_NORMAL_AREA_RANGED_HITS`,
 * `LEVIATHAN_WOUND_HITS`): no source gives the roll, and its exact form is open.
 */
export const LEVIATHAN_RANGED_DAMAGE_ROLLS = 2;
/** "Stun and have done 25% of The Leviathan's health in damage" resets it (Strategies, Fight overview): 25% of 2,700. */
export const LEVIATHAN_RESET_DAMAGE = 675;
