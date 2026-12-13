/**
 * Capture K12: reviewed facts from one normal-mode solo session at General Graardor, recorded with
 * RSProx (`general-graador-packet-data-12-kills-scrubbed.txt`): 2,751 consecutive ticks, 12 kills and
 * 11 in-room respawns, bow of Faerdhinen on Graardor from the altar-door lap, the protection prayer
 * changing on 273 ticks (Protect from Missiles on for 1,237 ticks, none for 817, Melee for 402, Magic
 * for 295). The transcript is not in the repository and holds other players' names; nothing here is
 * copied from it but ticks, tiles and ids.
 *
 * Each fact is `packet` (read off a packet row) unless marked `inferred`.
 * Ticks are relative to T0, the tick Graardor is added. Tiles are simulation tiles.
 */

/** A captured kill, T0 to the tick the killing hitsplat shows, as `captureReplay.test.ts` replays it. */
export interface CapturedKill {
  /** The capture's own tick number at T0, to find the kill in the transcript. */
  readonly captureTick: number;
  /** Where Graardor is on T0: his spawn tile, or one tile south-east or north-west of it. */
  readonly appearance: 'spawn' | 'south_east' | 'north_west';
  /** Ticks after T0 the three sergeants are added, together. */
  readonly sergeantsAppear: number;
  /** The tick the killing hitsplat shows: the last tick compared. */
  readonly killTick: number;
  readonly deathAnimationTick: number;
  /**
   * The player's clicks, `<tick><what>`: `g` attack Graardor, `a` the altar, `d` the door (all packet:
   * `opnpc2`, `oploc1`), and `w<x>,<y>` a floor click. The transcript has no row for a floor click, so
   * each `w` is inferred: a run no object or attack click explains, to the tile where it ends.
   */
  readonly clicks: string;
  /** The bow's shots at Graardor, `<tick>@<x>,<y>+<ticks to the hitsplat>`, from the player's tile. */
  readonly shots: string;
  /** Graardor's attacks, `<tick>m` a punch (sequence 7018) and `<tick>s` the slam (7021). */
  readonly graardorAttacks: string;
  /**
   * One digit a tick from T1, the step taken that tick as on a number pad: 8 north, 2 south, 6 east,
   * 4 west, 9 7 3 1 the diagonals, 5 none. Graardor's starts on his appearance tile; a sergeant's
   * starts the tick after he is added, on his spawn tile. Grimspike never moves.
   */
  readonly graardor: string;
  readonly strongstack: string;
  readonly steelwill: string;
  /** The ticks each sergeant starts an attack (sequences 6154, 7071, 7073). */
  readonly strongstackAttacks: string;
  readonly steelwillAttacks: string;
  readonly grimspikeAttacks: string;
  /**
   * The step an NPC took off a player who ended the previous tick under it, `<tick><who><digit>`:
   * `G` Graardor, `S` Strongstack, `W` Steelwill. The direction is the game's random draw, so a
   * replay forces it; that the NPC stepped at all is the rule under test.
   */
  readonly steps: string;
}

export const CAPTURE_K12 = {
  ticks: 2751,
  kills: 12,
  respawns: 11,

  /** Graardor: removed 8 ticks after his death animation starts (12 of 12), added 149 ticks later (11 of 11). */
  graardorRemovedTicksAfterDeathAnimation: 8,
  graardorAddedTicksAfterRemoval: 149,
  /** Each sergeant: removed 4 ticks after his death animation starts (36 of 36). */
  sergeantRemovedTicksAfterDeathAnimation: 4,

  /**
   * The tile Graardor is on when he is added, over the 11 respawns, and his first step on T1 in every
   * one. Off his spawn tile he is one tile south-east or north-west of it.
   */
  appearances: { spawn: 8, south_east: 2, north_west: 1 },
  graardorFirstStepTick: 1,

  /**
   * The sergeants are added together, on their spawn tiles, on a capture tick divisible by five: the
   * first such tick at or after Graardor's. In respawn order, ticks after him.
   */
  sergeantCycleTicks: 5,
  sergeantsAppearTicksAfterGraardor: [4, 1, 0, 1, 3, 1, 3, 0, 3, 1, 4],
  /** Steelwill and Grimspike first attack one tick after they are added (11 of 11 each). */
  missileFirstAttackTicksAfterAdd: 1,
  /** Grimspike, who never has to move, throws every five ticks: 175 of 175 gaps. */
  grimspikeThrowGapTicks: 5,

  /**
   * The red-X hold. Ticks an NPC began with the player under it, by the click in force:
   * - an altar or door click, under Graardor, whom the player had shot two to six ticks before: he
   *   stayed on all 136;
   * - an altar or door click, under a sergeant the player had not attacked: he stepped off on all 44
   *   (Strongstack 41, Steelwill 3);
   * - a floor click, under Graardor: he stepped off on all 3.
   * Every step off is one tile north, south, east or west.
   */
  objectClickHold: {
    graardorStayed: 136,
    longestTicksSinceTheShot: 6,
    sergeantSteppedOff: 44,
    graardorSteppedOffAFloorClick: 3,
  },

  /**
   * Death. The animation starts at the later of the tick after the killing hitsplat and three ticks
   * after the NPC's last step: Graardor's 10 deaths with a step on the kill tick animate three ticks
   * after it, his 2 with a last step two ticks before it animate one tick after. The sergeants' 36 fit
   * but two, which show a further hitsplat on the animation's own tick. A sergeant whose attack was
   * due on his kill tick made it, 6 of 6.
   */
  deathAnimation: { afterKillTick: 1, afterLastStep: 3, graardorDeaths: 12, sergeantDeaths: 36, sergeantsFitting: 34 },
  sergeantAttacksOnKillTickWhenDue: { made: 6, of: 6 },

  /**
   * The bow: projectile 1928, start 41, end `46 + 5 * distance`. All 203 shots at Graardor show their
   * hitsplat `1 + floor(end / 30)` ticks after the shot: 2 ticks for end 51 or 56, 3 for 61 or 66.
   */
  bow: {
    projectile: 1928,
    startCycles: 41,
    shotsAtGraardor: 203,
    hitDelayTicksByEndCycles: { 51: 2, 56: 2, 61: 3, 66: 3 },
  },
  /** Steelwill's spell: projectile 1217, start 30, slope 16, heights 90 to 124; end by distance, 1 to 10 tiles. */
  spellEndCyclesByDistance: { 1: 56, 2: 66, 3: 76, 4: 86, 5: 96, 6: 106, 7: 116, 8: 126, 9: 136, 10: 146 },
  /** Grimspike's axe: projectile 1220, start 30, slope 15, heights 120 to 146; end by distance. */
  axeEndCyclesByDistance: { 1: 51, 2: 56, 3: 61, 4: 66, 5: 71, 6: 76, 7: 81, 8: 86, 10: 96 },

  /**
   * Graardor's 14 attacks: 10 punches and 4 slams. Every slam: his own graphic 1203 at height 30,
   * projectile 1202 from start 31 to end 70 with start offset 200 and both heights 0. The projectile
   * leaves the middle tile of his four-by-four nearest the player: one tile in from his south-west
   * tile on an axis where the player is on that side of his centre, two where the player is past it
   * (`sourceTileFromSouthWest` by the player's side; A-3282's 26 were all from the south-west).
   */
  graardorAttacks: { punches: 10, slams: 4 },
  slam: {
    startCycles: 31,
    endCycles: 70,
    startOffset: 200,
    slopes: [20, 13, 18, 8],
    sourceTileFromSouthWest: { playerSouthWest: [1, 1], playerNorthWest: [1, 2] },
    samples: { playerSouthWest: 2, playerNorthWest: 2 },
  },

  /**
   * What each attack on the player did, by the protection prayer on when it was launched. Hitsplats
   * are counted only on ticks where no other attack was due to land.
   * - Steelwill's spell into Protect from Magic failed every time (graphic 85, no hitsplat), whatever
   *   was prayed when it landed; into another prayer or none, 51 of 211 hit. One that hit was cast
   *   under Protect from Missiles and landed under Protect from Magic, for damage.
   * - Grimspike's axe into Protect from Missiles showed a zero every time, 34 of them landing under
   *   another prayer; into another prayer 4 of 15 hit, 3 of those landing under Protect from Missiles.
   * - Graardor's punch into Protect from Melee showed a zero every time; into Protect from Missiles
   *   two of four hit, for 34 and 32.
   * - His slam: two into Protect from Missiles, both with the failed graphic and a zero; one with no
   *   prayer, failed; one into Protect from Melee, a 20.
   */
  prayerAtLaunch: {
    spell: { intoProtectFromMagic: { casts: 89, failed: 89 }, intoAnother: { casts: 211, failed: 160, hit: 51 } },
    axe: {
      intoProtectFromMissiles: { landings: 182, zero: 182, landingUnderAnotherPrayer: 34 },
      intoAnother: { landings: 15, hit: 4, hitLandingUnderProtectFromMissiles: 3 },
    },
    punch: { intoProtectFromMelee: { swings: 6, zero: 6 }, intoProtectFromMissiles: { swings: 4, hit: [34, 32] } },
    slam: { intoProtectFromMissiles: { slams: 2, failed: 2 }, intoProtectFromMelee: { slams: 1, hit: [20] } },
  },

  /**
   * The 11 respawn kills. Seven open on his spawn tile with the lap's clicks and take no attack from
   * Graardor. The four that take one: three where he appears off his spawn tile, and one whose first
   * shot is late (T10).
   */
  replays: [
    {
      captureTick: 1286,
      appearance: 'spawn',
      sergeantsAppear: 4,
      killTick: 43,
      deathAnimationTick: 46,
      clicks: '1g 2a 5g 6a 9g 10a 12g 14d 17g 18w54,45 21g 22w54,42 24g 26a 29g 30a 33g 34a 36g 38d 41g ' + '42w54,43',
      shots:
        '1@54,42+3 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@54,45+3 25@54,42+3 29@54,48+2 ' +
        '33@54,54+3 37@54,57+3 41@54,51+2',
      graardorAttacks: '',
      graardor: '1155558888 8888555522 2222225555 8888888855 552',
      strongstack: '9999888888 5222222222 2255888888 888861222',
      steelwill: '5557788888 5555585555 5555855555 555555558',
      strongstackAttacks: '14 27 40',
      steelwillAttacks: '5 14 19 24 30 35 40',
      grimspikeAttacks: '5 10 15 20 25 30 35 40',
      steps: '20W8 29W8 39S6 43W8',
    },
    {
      captureTick: 1489,
      appearance: 'spawn',
      sergeantsAppear: 1,
      killTick: 96,
      deathAnimationTick: 99,
      clicks:
        '1g 2a 5g 6a 9g 10w54,57 12g 14d 17g 18w54,45 21g 22w54,42 24g 26a 29g 30a 33g 34w54,57 37g ' +
        '38d 41g 42w54,45 45g 46w54,42 48g 50a 53g 54w54,54 57g 58w54,57 60g 62d 65g 66w54,45 69g ' +
        '70w54,42 72g 74a 77g 78w54,54 81g 82w54,57 85g 86d 89g 90w54,45 93g 94w54,42 96g',
      shots:
        '1@54,42+3 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@54,45+3 25@54,42+3 29@54,48+2 ' +
        '33@54,54+3 37@54,57+3 41@54,51+2 45@54,45+3 49@54,42+3 53@54,48+2 57@54,54+3 61@54,57+3 ' +
        '65@54,51+2 69@54,45+3 73@54,42+3 77@54,48+2 81@54,54+3 85@54,57+3 89@54,51+2 93@54,45+3',
      graardorAttacks: '',
      graardor:
        '1155558888 8888555522 2222225555 8888888855 5522222222 5555888888 8855552222 2222555588 ' +
        '8888885555 222222',
      strongstack:
        '3399888888 8886122222 2222285888 8888888252 2222222228 5888888888 8432222222 2226788888 ' + '8888825222 22222',
      steelwill:
        '5555557788 8885555565 5555555555 5555555555 5555555555 5555555555 5555555555 5555555555 ' + '5555555555 55555',
      strongstackAttacks: '6 16 28 40 52 64 76 88',
      steelwillAttacks: '2 7 14 19 24 29 34 39 44 49 54 59 64 69 74 79 84 89 94',
      grimspikeAttacks: '2 7 12 17 22 27 32 37 42 47 52 57 62 67 72 77 82 87 92',
      steps: '15S6 20W6 27S8 39S2 51S8 63S4 75S6 87S2',
    },
    {
      captureTick: 1745,
      appearance: 'south_east',
      sergeantsAppear: 0,
      killTick: 134,
      deathAnimationTick: 137,
      clicks:
        '1g 2a 5g 6a 9g 11w54,57 13g 14d 17g 18d 21g 22w54,42 25g 28a 31g 32w54,54 35g 36w54,57 38g ' +
        '40d 43g 44w54,45 47g 48w54,42 50g 52a 55g 56w54,54 59g 60w54,57 62g 64d 67g 68w54,45 71g ' +
        '72w54,42 74g 76a 79g 80w54,54 83g 84w54,57 86g 88d 91g 92w54,45 95g 96w54,42 98g 100a 103g ' +
        '104w54,54 107g 108w54,57 110g 112d 115g 116w54,45 119g 120w54,42 122g 124a 127g 128w54,54 ' +
        '131g 132w54,57',
      shots:
        '1@54,42+2 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@51,45+3 25@54,42+3 31@54,48+2 ' +
        '35@54,54+3 39@54,57+3 43@54,51+2 47@54,45+3 51@54,42+3 55@54,48+2 59@54,54+3 63@54,57+3 ' +
        '67@54,51+2 71@54,45+3 75@54,42+3 79@54,48+2 83@54,54+3 87@54,57+3 91@54,51+2 95@54,45+3 ' +
        '99@54,42+3 103@54,48+2 107@54,54+3 111@54,57+3 115@54,51+2 119@54,45+3 123@54,42+3 ' +
        '127@54,48+2 131@54,54+3',
      graardorAttacks: '6m 17s 27m',
      graardor:
        '1155758888 8888555521 1133322555 8588888888 5555222222 2255558888 8888555522 2222225555 ' +
        '8888888855 5522222222 5555888888 8855552222 2222555588 8888',
      strongstack:
        '3369888888 8888822221 1133322258 8888888888 5522222222 2285888888 8888822222 2222225588 ' +
        '8888888825 2222222222 4988888888 8861222222 2222288888 8888',
      steelwill:
        '5555555778 8888555555 5555555555 5555555555 5555565555 5555555555 5555555555 5555555555 ' +
        '5555555555 5555555555 5555555555 5555555555 5555555555 5555',
      strongstackAttacks: '3 28 41 54 77 90 102 114',
      steelwillAttacks: '1 6 11 16 21 26 31 36 41 47 52 57 62 67 72 77 82 87 92 97 102 107 112 117 122 127 132',
      grimspikeAttacks: '1 6 11 16 21 26 31 36 41 46 51 56 61 66 71 76 81 86 91 96 101 106 111 116 121 126 131',
      steps: '15S8 46W6 53S8 65S8 89S2 101S4 113S6 125S2',
    },
    {
      captureTick: 2039,
      appearance: 'spawn',
      sergeantsAppear: 1,
      killTick: 108,
      deathAnimationTick: 111,
      clicks:
        '6w54,50 10g 11w54,57 15g 19d 22g 23w54,45 26g 27w54,42 29g 31a 34g 35a 36a 38g 39w54,57 41g ' +
        '43d 46g 47w54,45 50g 51w54,42 53g 55a 58g 59w54,54 62g 63w54,57 65g 67d 70g 71w54,45 74g ' +
        '75w54,42 77g 79a 82g 83w54,54 86g 87w54,57 89g 91d 94g 95w54,45 98g 99w54,42 101g 103a 106g ' +
        '107w54,55',
      shots:
        '10@54,50+2 15@54,57+3 22@54,51+2 26@54,45+3 30@54,42+3 34@54,48+2 38@54,54+3 42@54,57+3 ' +
        '46@54,51+2 50@54,45+3 54@54,42+3 58@54,48+2 62@54,54+3 66@54,57+3 70@54,51+2 74@54,45+3 ' +
        '78@54,42+3 82@54,48+2 86@54,54+3 90@54,57+3 94@54,51+2 98@54,45+3 102@54,42+3 106@54,48+2',
      graardorAttacks: '3s 10m 18s',
      graardor:
        '1125558867 5888888855 5252222222 2555588888 8885555222 2222255558 8888888555 5222222225 ' +
        '5558888888 8555522222 22255558',
      strongstack:
        '3336558888 8888888882 2222222222 5588888888 8882222222 2222558888 8888886122 2222222267 ' +
        '8888888888 8222222222 2255888',
      steelwill:
        '5555555555 7788888555 5556555555 5555555555 5555555555 5555555555 5555555555 5555555555 ' +
        '5555555555 5555555555 5555555',
      strongstackAttacks: '5 32 56 69 81 104',
      steelwillAttacks: '2 7 18 23 28 33 38 43 48 53 58 63 68 73 78 83 88 93 98 103 108',
      grimspikeAttacks: '2 7 12 17 22 27 32 37 42 47 52 57 62 67 72 77 82 87 92 97 102 107',
      steps: '7G8 8G8 9G6 20S8 25W6 44S8 68S6 80S6 92S8',
    },
    {
      captureTick: 2307,
      appearance: 'spawn',
      sergeantsAppear: 3,
      killTick: 72,
      deathAnimationTick: 75,
      clicks:
        '1g 2a 5g 6a 9g 10w54,57 12g 14d 17g 18w54,45 21g 22w54,42 24g 26a 29g 30w54,54 33g 34w54,57 ' +
        '36g 38d 41g 42w54,45 45g 46w54,42 48g 50a 53g 54w54,54 57g 58a 60g 62d 65g 66w54,45 69g ' +
        '70w54,42 72g',
      shots:
        '1@54,42+3 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@54,45+3 25@54,42+3 29@54,48+2 ' +
        '33@54,54+3 37@54,57+3 41@54,51+2 45@54,45+3 49@54,42+3 53@54,48+2 57@54,54+3 61@54,57+3 ' +
        '65@54,51+2 69@54,45+3',
      graardorAttacks: '',
      graardor: '1155558888 8888555522 2222225555 8888888855 5522222222 5555888888 8855552222 22',
      strongstack: '6999888888 8522222222 2225588888 8888825222 2222222288 8888888885 522222222',
      steelwill: '5555778888 8555554555 5555555555 5555555555 5555555555 5555555555 555555555',
      strongstackAttacks: '6 14 27 40 63',
      steelwillAttacks: '4 14 19 24 29 34 39 44 49 54 59 64 69',
      grimspikeAttacks: '4 9 14 19 24 29 34 39 44 49 54 59 64 69',
      steps: '20W4 39S2 51S2',
    },
    {
      captureTick: 2539,
      appearance: 'south_east',
      sergeantsAppear: 1,
      killTick: 58,
      deathAnimationTick: 61,
      clicks:
        '1g 2a 5g 6w54,54 9g 10w54,57 13g 14d 17g 18w54,45 21g 22w54,42 24g 26a 29g 30w54,54 33g ' +
        '34w54,57 37g 39d 42g 43w54,45 46g 47w54,42 49g 53a 56g 57a',
      shots:
        '1@54,42+2 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@54,45+3 25@54,42+3 29@54,48+2 ' +
        '33@54,54+3 37@54,57+3 42@54,51+2 46@54,45+3 50@54,42+3 56@54,48+2',
      graardorAttacks: '6s 17m 29m 39m 52m',
      graardor: '1155758888 8888555522 2222225555 8888888885 5252222222 22555858',
      strongstack: '3399888888 8882522222 2222228888 8888888882 2222222222 2258888',
      steelwill: '5555557788 8885555545 5555555555 5555555555 5555555555 5555555',
      strongstackAttacks: '6 16 53',
      steelwillAttacks: '2 7 14 19 24 29 34 39 44 49 54',
      grimspikeAttacks: '2 7 12 17 22 27 32 37 42 47 52 57',
      steps: '15S2 20W4 27S2 40S8',
    },
    {
      captureTick: 2757,
      appearance: 'north_west',
      sergeantsAppear: 3,
      killTick: 65,
      deathAnimationTick: 66,
      clicks:
        '1g 2a 5g 6w54,54 9g 10w54,57 13g 15d 18g 19w54,45 22g 23w54,42 25g 27a 30g 31w54,54 34g ' +
        '35w54,57 37g 39d 42g 43w54,45 46g 47w54,42 49g 51a 54g 55w54,54 58g 59w54,57 61g 63d',
      shots:
        '1@54,42+3 5@53,48+2 9@54,54+3 13@54,57+2 18@54,51+2 22@54,45+3 26@54,42+3 30@54,48+2 ' +
        '34@54,54+3 38@54,57+3 42@54,51+2 46@54,45+3 50@54,42+3 54@54,48+2 58@54,54+3 62@54,57+3',
      graardorAttacks: '3m 14m',
      graardor: '1255557898 8888555252 2222222555 5888888885 5552222222 2555588888 88855',
      strongstack: '6968898888 8852222222 2222558888 8888888222 2222222255 8888888888 61',
      steelwill: '5555778888 8555555255 5555565555 5557555555 5455555555 5555555555 55',
      strongstackAttacks: '6 15 28 52 65',
      steelwillAttacks: '4 14 19 24 30 35 40 46 51 56 61',
      grimspikeAttacks: '4 9 14 19 24 29 34 39 44 49 54 59 64',
      steps: '21W2 29W6 40S8 45W4 64S6',
    },
    {
      captureTick: 2980,
      appearance: 'spawn',
      sergeantsAppear: 0,
      killTick: 72,
      deathAnimationTick: 75,
      clicks:
        '1g 2a 5g 6a 9g 10w54,57 12g 14d 17g 18w54,45 21g 22w54,42 24g 26a 29g 30w54,54 33g 34w54,57 ' +
        '36g 38d 41g 42w54,45 45g 46w54,42 48g 50a 53g 54w54,54 57g 58w54,57 60g 62d 65g 66w54,45 69g ' +
        '70w54,42',
      shots:
        '1@54,42+3 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@54,45+3 25@54,42+3 29@54,48+2 ' +
        '33@54,54+3 37@54,57+3 41@54,51+2 45@54,45+3 49@54,42+3 53@54,48+2 57@54,54+3 61@54,57+3 ' +
        '65@54,51+2 69@54,45+3',
      graardorAttacks: '',
      graardor: '1155558888 8888555522 2222225555 8888888855 5522222222 5555888888 8855552222 22',
      strongstack: '3369888888 8888252222 2222228588 8888888861 2222222222 6788888888 8843222222 22',
      steelwill: '5555555778 8888555558 5555555585 5555555555 5545555555 5555555555 5555555555 55',
      strongstackAttacks: '3 16 28 40 52 64',
      steelwillAttacks: '1 6 14 19 24 30 35 40 45 50 55 60 65 70',
      grimspikeAttacks: '1 6 11 16 21 26 31 36 41 46 51 56 61 66 71',
      steps: '15S2 20W8 27S8 29W8 39S6 43W4 51S6 63S4',
    },
    {
      captureTick: 3212,
      appearance: 'spawn',
      sergeantsAppear: 3,
      killTick: 67,
      deathAnimationTick: 70,
      clicks:
        '1g 2a 5g 6a 9g 10w54,57 12g 14d 17g 18w54,45 21g 22w54,42 24g 26a 29g 30w54,54 33g 34w54,57 ' +
        '36g 38d 41g 42w54,45 45g 46w54,42 49g 50a 53g 54w54,54 57g 58w54,57 60g 62d 65g 66w54,45',
      shots:
        '1@54,42+3 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@54,45+3 25@54,42+3 29@54,48+2 ' +
        '33@54,54+3 37@54,57+3 41@54,51+2 45@54,45+3 49@54,42+3 53@54,48+2 57@54,54+3 61@54,57+3 ' +
        '65@54,51+2',
      graardorAttacks: '',
      graardor: '1155558888 8888555522 2222225555 8888888855 5522222222 5555888888 8855552',
      strongstack: '6999888888 8522222222 2225588888 8888825222 2222222678 8888888884 3222',
      steelwill: '5555778888 8555554555 5555555555 5555555555 5555555555 5555555555 5555',
      strongstackAttacks: '6 14 27 40 52 64',
      steelwillAttacks: '4 14 19 24 29 34 39 44 49 54 59 64',
      grimspikeAttacks: '4 9 14 19 24 29 34 39 44 49 54 59 64',
      steps: '20W4 39S2 51S6 63S4',
    },
    {
      captureTick: 3439,
      appearance: 'spawn',
      sergeantsAppear: 1,
      killTick: 72,
      deathAnimationTick: 75,
      clicks:
        '1g 2a 5g 6a 9g 10w54,57 12g 14d 17g 18w54,45 21g 22w54,42 24g 26a 29g 30a 33g 34w54,57 36g ' +
        '38d 41g 42w54,45 45g 46w54,42 48g 50a 53g 54w54,54 57g 58w54,57 60g 62d 65g 66w54,45 69g ' +
        '70w54,42',
      shots:
        '1@54,42+3 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@54,45+3 25@54,42+3 29@54,48+2 ' +
        '33@54,54+3 37@54,57+3 41@54,51+2 45@54,45+3 49@54,42+3 53@54,48+2 57@54,54+3 61@54,57+3 ' +
        '65@54,51+2 69@54,45+3',
      graardorAttacks: '',
      graardor: '1155558888 8888555522 2222225555 8888888855 5522222222 5555888888 8855552222 22',
      strongstack: '3399888888 8882522222 2222267888 8888888612 2222222226 7888888888 8252222222 2',
      steelwill: '5555557788 8885555565 5555555555 5555555555 5555555555 5555555555 5555555555 5',
      strongstackAttacks: '6 16 28 40 52 64',
      steelwillAttacks: '2 7 14 19 24 29 34 39 44 49 54 59 64 69',
      grimspikeAttacks: '2 7 12 17 22 27 32 37 42 47 52 57 62 67 72',
      steps: '15S2 20W6 27S6 39S6 51S6 63S2',
    },
    {
      captureTick: 3671,
      appearance: 'spawn',
      sergeantsAppear: 4,
      killTick: 40,
      deathAnimationTick: 41,
      clicks:
        '1g 2a 5g 6a 9g 10w54,57 12g 14d 17g 18w54,45 21g 22w54,42 24g 26a 29g 30w54,54 33g 34w54,57 ' + '36g 38d',
      shots:
        '1@54,42+3 5@54,48+2 9@54,54+3 13@54,57+3 17@54,51+2 21@54,45+3 25@54,42+3 29@54,48+2 ' +
        '33@54,54+3 37@54,57+3',
      graardorAttacks: '',
      graardor: '1155558888 8888555522 2222225555 8888888855',
      strongstack: '9999888888 5222222222 2255888888 888882',
      steelwill: '5557788888 5555565555 5555555555 555555',
      strongstackAttacks: '14 27',
      steelwillAttacks: '5 14 19 24 29 34 39',
      grimspikeAttacks: '5 10 15 20 25 30 35 40',
      steps: '20W6 39S8',
    },
  ],
} as const satisfies { readonly replays: readonly CapturedKill[]; readonly [fact: string]: unknown };
