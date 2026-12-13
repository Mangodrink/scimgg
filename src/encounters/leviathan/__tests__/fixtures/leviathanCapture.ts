import type { Coordinate } from '../../../../types/simulation';

// Facts extracted from two Leviathan recordings made with the Scim recorder (schema 6), region 8291. The recordings are private and stay out of the repository.
// R1 is 20261130-201117-region-8291.jsonl, a normal-mode kill whose boss (id 12214) npc_spawn is on tick 357. R2 is 20261130-202706-region-8291.jsonl, an Awakened attempt that ended in death, with the boss npc_spawn on tick 1239.
// Ticks are relative to the tick of that npc_spawn record in each file. Tiles are local to map square 32_99: template tile (x, y) minus (2048, 6336). Player tiles are the `me.server` tiles of the tick records.
// Every NPC position is its server `template` tile (the south-west tile) except the pathfinder's, which is the client `template` tile: the centre of its 3x3, one tile north-east of the server tile, and the one that stands still for its first 4 ticks.

// Orb volleys. `orbTicks` are the ticks of the orb projectile records (ids 2487-2489), `gapTicks` the spacing of the cadence, `flightCycles` the projectile's endCycle - startCycle, and `debris` the tick of the debris graphics (2475/2476) that closes the volley. `leadOrbs` counts orbs ahead of the cadence.
export const LEVIATHAN_VOLLEYS: Record<
  'R1' | 'R2',
  readonly {
    firstOrb: number;
    lastOrb: number;
    orbs: number;
    gapTicks: number;
    flightCycles: number;
    debris: number | null;
    orbTicks: readonly number[];
    leadOrbs?: number;
  }[]
> = {
  R1: [
    { firstOrb: 4, lastOrb: 19, orbs: 6, gapTicks: 3, flightCycles: 120, debris: 22, orbTicks: [4, 7, 10, 13, 16, 19] },
    {
      firstOrb: 27,
      lastOrb: 41,
      orbs: 8,
      gapTicks: 2,
      flightCycles: 120,
      debris: 43,
      orbTicks: [27, 29, 31, 33, 35, 37, 39, 41],
    },
    {
      firstOrb: 48,
      lastOrb: 62,
      orbs: 8,
      gapTicks: 2,
      flightCycles: 90,
      debris: 64,
      orbTicks: [48, 50, 52, 54, 56, 58, 60, 62],
    },
    {
      firstOrb: 69,
      lastOrb: 80,
      orbs: 12,
      gapTicks: 1,
      flightCycles: 60,
      debris: 81,
      orbTicks: [69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80],
    },
    {
      firstOrb: 87,
      lastOrb: 96,
      orbs: 10,
      gapTicks: 1,
      flightCycles: 60,
      debris: 97,
      orbTicks: [87, 88, 89, 90, 91, 92, 93, 94, 95, 96],
    },
    {
      firstOrb: 103,
      lastOrb: 112,
      orbs: 10,
      gapTicks: 1,
      flightCycles: 30,
      debris: 113,
      orbTicks: [103, 104, 105, 106, 107, 108, 109, 110, 111, 112],
    },
  ],
  // The opening orbs, then the step-3 run: a lone orb on 446, then 7 orbs every 2 ticks from 456, with the debris and the roar on 470.
  R2: [
    { firstOrb: 4, lastOrb: 6, orbs: 2, gapTicks: 2, flightCycles: 120, debris: null, orbTicks: [4, 6] },
    {
      firstOrb: 446,
      lastOrb: 468,
      orbs: 8,
      gapTicks: 2,
      flightCycles: 90,
      debris: 470,
      orbTicks: [446, 456, 458, 460, 462, 464, 466, 468],
      leadOrbs: 1,
    },
  ],
};

// R2 shadow-spell stuns ("Your spell stuns the Leviathan!") and the wound hits ("You hit the Leviathan right in its weak spot!") that follow 9-11 ticks later. The special named by the chat on each wound tick alternates Lightning ("charges up a lightning attack") and Smoke ("begins to spit out debris"), Lightning first.
export const LEVIATHAN_STUNS = {
  stunMessages: [8, 68, 102, 162, 198, 259, 292, 354, 389, 447, 474],
  woundHits: [18, 78, 112, 172, 209, 270, 302, 364, 398],
  specials: ['Lightning', 'Smoke', 'Lightning', 'Smoke', 'Lightning', 'Smoke', 'Lightning', 'Smoke', 'Lightning'],
} as const;

// R2 Lightning Barrage after the wound on 18. `clips` maps the boss clip (10285 start, 10286 loop, 10287 end) to its tick. `beamEnds` is the far end of the 2503 lightning graphics per tick (the graphic with the largest delay), ticks 25-59 (absolute 1264-1298). `player` is the player's server tile on ticks 23-59, the tiles the beam turned towards. `bursts` are the 2506 orb launches, each with the 2504 landing graphics matched to them by tile (4-6 ticks later). No landing is on the ring around the pool (x 29-37, y 32-40). Every 2506 flies from (33, 36) with slope 3, start offset 200 and heights 800 to 0; `orbFlights` gives, per flight length in ticks, its start and end cycles and the delay of the 1446 graphic put on the target tile on the launch tick. On its burst ticks, all turning onto 9°, the beam's graphics lack the two innermost tiles: that is 9°'s own shape (`LEVIATHAN_BEAM_SHAPES`), the same on every 9° tick with or without a burst. The boss shows spotanim 2493 on every beam tick, 25-59. `orbTiles` are the only 28 tiles the 234 orbs of R2's five Lightning Barrages (wounds 18, 112, 209, 302 and 398) landed on.
export const LEVIATHAN_LIGHTNING: {
  wound: number;
  clips: Record<number, number>;
  nextOrb: number;
  beamEnds: readonly { tick: number; tile: Coordinate }[];
  /** The player's tile the Leviathan turned to face on its spin start (tick 21), recorded on tick 20. */
  spinFacingTile: Coordinate;
  /**
   * Every recorded barrage (5 recordings, 2026-11-30 and 2026-12-01): the player's tile it faced at its spin start,
   * and the beam's first bearing (fitted to the beam tiles on wound + 7).
   */
  firstBeams: readonly { facingTile: Coordinate; firstBearing: number }[];
  player: readonly { tick: number; tile: Coordinate }[];
  beamSpotanimTicks: readonly [number, number];
  orbProjectile: { source: Coordinate; slope: number; startOffset: number; startHeight: number; endHeight: number };
  orbFlights: readonly { ticks: number; startCycles: number; endCycles: number; markerDelayCycles: number }[];
  orbTiles: readonly Coordinate[];
  bursts: readonly { tick: number; orbs: number; landings: readonly { tick: number; tile: Coordinate }[] }[];
} = {
  wound: 18,
  clips: { 10285: 21, 10286: 25, 10287: 60 },
  nextOrb: 66,
  spinFacingTile: [34, 41],
  firstBeams: [
    { facingTile: [34, 41], firstBearing: 351 },
    { facingTile: [28, 37], firstBearing: 261 },
    { facingTile: [32, 31], firstBearing: 171 },
    { facingTile: [32, 31], firstBearing: 171 },
    { facingTile: [33, 41], firstBearing: 351 },
    { facingTile: [40, 43], firstBearing: 27 },
    { facingTile: [38, 32], firstBearing: 117 },
    { facingTile: [41, 29], firstBearing: 117 },
    { facingTile: [38, 34], firstBearing: 99 },
    { facingTile: [38, 34], firstBearing: 99 },
    { facingTile: [38, 33], firstBearing: 99 },
  ],
  beamEnds: [
    { tick: 25, tile: [31, 45] },
    { tick: 26, tile: [35, 46] },
    { tick: 27, tile: [36, 47] },
    { tick: 28, tile: [42, 43] },
    { tick: 29, tile: [36, 47] },
    { tick: 30, tile: [35, 46] },
    { tick: 31, tile: [31, 45] },
    { tick: 32, tile: [27, 46] },
    { tick: 33, tile: [24, 43] },
    { tick: 34, tile: [27, 46] },
    { tick: 35, tile: [31, 45] },
    { tick: 36, tile: [35, 46] },
    { tick: 37, tile: [36, 47] },
    { tick: 38, tile: [42, 43] },
    { tick: 39, tile: [36, 47] },
    { tick: 40, tile: [35, 46] },
    { tick: 41, tile: [31, 45] },
    { tick: 42, tile: [27, 46] },
    { tick: 43, tile: [24, 43] },
    { tick: 44, tile: [27, 46] },
    { tick: 45, tile: [31, 45] },
    { tick: 46, tile: [35, 46] },
    { tick: 47, tile: [36, 47] },
    { tick: 48, tile: [42, 43] },
    { tick: 49, tile: [36, 47] },
    { tick: 50, tile: [35, 46] },
    { tick: 51, tile: [31, 45] },
    { tick: 52, tile: [27, 46] },
    { tick: 53, tile: [24, 43] },
    { tick: 54, tile: [27, 46] },
    { tick: 55, tile: [31, 45] },
    { tick: 56, tile: [35, 46] },
    { tick: 57, tile: [36, 47] },
    { tick: 58, tile: [42, 43] },
    { tick: 59, tile: [36, 47] },
  ],
  player: [
    { tick: 23, tile: [36, 41] },
    { tick: 24, tile: [37, 41] },
    { tick: 25, tile: [37, 41] },
    { tick: 26, tile: [37, 41] },
    { tick: 27, tile: [35, 41] },
    { tick: 28, tile: [33, 41] },
    { tick: 29, tile: [31, 41] },
    { tick: 30, tile: [29, 41] },
    { tick: 31, tile: [29, 41] },
    { tick: 32, tile: [31, 41] },
    { tick: 33, tile: [33, 41] },
    { tick: 34, tile: [35, 41] },
    { tick: 35, tile: [37, 41] },
    { tick: 36, tile: [37, 41] },
    { tick: 37, tile: [35, 41] },
    { tick: 38, tile: [33, 41] },
    { tick: 39, tile: [31, 41] },
    { tick: 40, tile: [29, 41] },
    { tick: 41, tile: [29, 41] },
    { tick: 42, tile: [31, 41] },
    { tick: 43, tile: [33, 41] },
    { tick: 44, tile: [35, 41] },
    { tick: 45, tile: [37, 41] },
    { tick: 46, tile: [37, 41] },
    { tick: 47, tile: [35, 41] },
    { tick: 48, tile: [33, 41] },
    { tick: 49, tile: [31, 41] },
    { tick: 50, tile: [29, 41] },
    { tick: 51, tile: [29, 41] },
    { tick: 52, tile: [31, 41] },
    { tick: 53, tile: [33, 41] },
    { tick: 54, tile: [35, 41] },
    { tick: 55, tile: [37, 41] },
    { tick: 56, tile: [37, 41] },
    { tick: 57, tile: [35, 41] },
    { tick: 58, tile: [33, 41] },
    { tick: 59, tile: [31, 41] },
  ],
  beamSpotanimTicks: [25, 59],
  orbProjectile: { source: [33, 36], slope: 3, startOffset: 200, startHeight: 800, endHeight: 0 },
  orbFlights: [
    { ticks: 4, startCycles: 20, endCycles: 120, markerDelayCycles: 30 },
    { ticks: 5, startCycles: 40, endCycles: 150, markerDelayCycles: 60 },
    { ticks: 6, startCycles: 60, endCycles: 180, markerDelayCycles: 90 },
  ],
  orbTiles: [
    [27, 32],
    [27, 33],
    [27, 34],
    [27, 35],
    [27, 37],
    [27, 39],
    [27, 41],
    [28, 30],
    [29, 42],
    [30, 30],
    [30, 42],
    [31, 29],
    [31, 42],
    [32, 42],
    [33, 30],
    [33, 42],
    [33, 43],
    [34, 30],
    [35, 42],
    [36, 29],
    [36, 42],
    [37, 30],
    [38, 42],
    [39, 33],
    [39, 35],
    [39, 38],
    [39, 39],
    [39, 41],
  ],
  bursts: [
    {
      tick: 26,
      orbs: 7,
      landings: [
        { tick: 30, tile: [27, 37] },
        { tick: 31, tile: [30, 30] },
        { tick: 31, tile: [35, 42] },
        { tick: 32, tile: [27, 34] },
        { tick: 32, tile: [30, 42] },
        { tick: 32, tile: [33, 30] },
        { tick: 32, tile: [39, 38] },
      ],
    },
    { tick: 30, orbs: 1, landings: [{ tick: 36, tile: [37, 30] }] },
    {
      tick: 36,
      orbs: 6,
      landings: [
        { tick: 40, tile: [27, 37] },
        { tick: 40, tile: [30, 42] },
        { tick: 40, tile: [32, 42] },
        { tick: 40, tile: [33, 30] },
        { tick: 41, tile: [30, 30] },
        { tick: 41, tile: [35, 42] },
      ],
    },
    {
      tick: 40,
      orbs: 3,
      landings: [
        { tick: 44, tile: [27, 34] },
        { tick: 44, tile: [39, 38] },
        { tick: 45, tile: [37, 30] },
      ],
    },
    {
      tick: 46,
      orbs: 2,
      landings: [
        { tick: 50, tile: [39, 38] },
        { tick: 51, tile: [35, 42] },
      ],
    },
    {
      tick: 50,
      orbs: 5,
      landings: [
        { tick: 54, tile: [30, 30] },
        { tick: 55, tile: [27, 32] },
        { tick: 55, tile: [27, 34] },
        { tick: 56, tile: [27, 37] },
        { tick: 56, tile: [37, 30] },
      ],
    },
    {
      tick: 56,
      orbs: 8,
      landings: [
        { tick: 60, tile: [29, 42] },
        { tick: 60, tile: [33, 42] },
        { tick: 60, tile: [38, 42] },
        { tick: 61, tile: [27, 39] },
        { tick: 61, tile: [34, 30] },
        { tick: 61, tile: [39, 39] },
        { tick: 62, tile: [28, 30] },
        { tick: 62, tile: [36, 29] },
      ],
    },
  ],
};

// Lightning Barrage beam shapes, from every beam tick (graphic 2503 on tiles) in the Awakened packet logs (leviathan-awakened-packet-data-1.txt, 210 ticks; leviathan-awakened-packet-data-(incomplete-death)-2.txt, 35) and 46 third-party recordings (2026-11-25 to 2026-12-01, 2,631): 2,876 ticks, 709 of them with an orb burst. Each of the 20 directions lit exactly one set of tiles every time; per direction, the ticks seen, its tile count (pool tiles included) and its reach in rings (Chebyshev from (33, 36)). `lit` and `dark` are platform tiles seen lit, or never lit, on every tick of that direction.
export const LEVIATHAN_BEAM_SHAPES: {
  beamTicks: number;
  directions: readonly { bearing: number; beamTicks: number; tiles: number; reach: number }[];
  checks: readonly { bearing: number; lit: readonly Coordinate[]; dark: readonly Coordinate[] }[];
} = {
  beamTicks: 2876,
  directions: [
    { bearing: 9, beamTicks: 75, tiles: 18, reach: 10 },
    { bearing: 27, beamTicks: 80, tiles: 28, reach: 11 },
    { bearing: 45, beamTicks: 91, tiles: 26, reach: 9 },
    { bearing: 63, beamTicks: 108, tiles: 22, reach: 10 },
    { bearing: 81, beamTicks: 114, tiles: 22, reach: 11 },
    { bearing: 99, beamTicks: 120, tiles: 24, reach: 11 },
    { bearing: 117, beamTicks: 124, tiles: 21, reach: 11 },
    { bearing: 135, beamTicks: 91, tiles: 26, reach: 9 },
    { bearing: 153, beamTicks: 59, tiles: 20, reach: 9 },
    { bearing: 171, beamTicks: 60, tiles: 19, reach: 9 },
    { bearing: 189, beamTicks: 63, tiles: 22, reach: 10 },
    { bearing: 207, beamTicks: 69, tiles: 23, reach: 10 },
    { bearing: 225, beamTicks: 212, tiles: 26, reach: 9 },
    { bearing: 243, beamTicks: 353, tiles: 22, reach: 10 },
    { bearing: 261, beamTicks: 361, tiles: 24, reach: 11 },
    { bearing: 279, beamTicks: 387, tiles: 23, reach: 11 },
    { bearing: 297, beamTicks: 257, tiles: 23, reach: 10 },
    { bearing: 315, beamTicks: 116, tiles: 26, reach: 9 },
    { bearing: 333, beamTicks: 64, tiles: 23, reach: 10 },
    { bearing: 351, beamTicks: 72, tiles: 19, reach: 9 },
  ],
  checks: [
    {
      bearing: 81,
      lit: [[42, 36]],
      dark: [
        [39, 38],
        [43, 39],
      ],
    },
    {
      bearing: 99,
      lit: [
        [42, 36],
        [43, 36],
        [44, 36],
      ],
      dark: [
        [39, 34],
        [43, 33],
      ],
    },
    { bearing: 261, lit: [[24, 36]], dark: [[27, 34]] },
    {
      bearing: 279,
      lit: [
        [22, 36],
        [23, 36],
        [24, 36],
      ],
      dark: [
        [27, 38],
        [23, 39],
      ],
    },
    {
      bearing: 9,
      lit: [[33, 45]],
      dark: [
        [35, 42],
        [36, 46],
      ],
    },
  ],
};

// R2 Smoke Blast after the wound on 78. The 2472 spits fly 60 cycles (2 ticks) from the boss's (35, 34) to the player's server tile of the previous tick. The 2473 landing graphic and the rubble (LOC 47590) are recorded only for the first spit at each tile, 2 ticks after it, so five rubble for ten spits. The blast on 94 (the 10287 clip) did no damage to the player at (42, 31) behind the rubble; no hitsplat is recorded on the player from 80 to 100. After the 10287 clip of the wound on 364 (380) the next orb comes 8 ticks later, on 388.
export const LEVIATHAN_SMOKE: {
  wound: number;
  clips: Record<number, number>;
  spits: readonly { tick: number; from: Coordinate; target: Coordinate }[];
  rubble: readonly { tick: number; tile: Coordinate }[];
  blast: { tick: number; player: Coordinate; damage: number };
  nextOrb: { wound: number; clip10287: number; orb: number };
} = {
  wound: 78,
  clips: { 10288: 81, 10289: 82, 10290: 91, 10287: 94 },
  spits: [
    { tick: 82, from: [35, 34], target: [41, 27] },
    { tick: 83, from: [35, 34], target: [41, 27] },
    { tick: 84, from: [35, 34], target: [41, 29] },
    { tick: 85, from: [35, 34], target: [41, 29] },
    { tick: 86, from: [35, 34], target: [41, 30] },
    { tick: 87, from: [35, 34], target: [41, 30] },
    { tick: 88, from: [35, 34], target: [41, 31] },
    { tick: 89, from: [35, 34], target: [41, 31] },
    { tick: 90, from: [35, 34], target: [41, 32] },
    { tick: 91, from: [35, 34], target: [41, 32] },
  ],
  rubble: [
    { tick: 84, tile: [41, 27] },
    { tick: 86, tile: [41, 29] },
    { tick: 88, tile: [41, 30] },
    { tick: 90, tile: [41, 31] },
    { tick: 92, tile: [41, 32] },
  ],
  blast: { tick: 94, player: [42, 31], damage: 0 },
  nextOrb: { wound: 364, clip10287: 380, orb: 388 },
};

// Every recorded tornado (NPC 12222) spawn: its tile on its first tick and the player's tile the tick before. R2 is relative tick 281 (`LEVIATHAN_TORNADO`), R7 the 2026-12-01 recording `TORNADO_SPAWN_TILES` cites, and the rest the packet log by its tick and third-party recordings by date and time, ticks relative to their start. leviathan-awakened-packet-data-(incomplete-death)-2.txt starts at 2754 with the tornado already up at (38, 29), so its spawn is not known.
export const LEVIATHAN_TORNADO_SPAWNS: readonly {
  source: string;
  tick: number;
  tile: Coordinate;
  player: Coordinate;
}[] = [
  { source: 'R2', tick: 281, tile: [34, 41], player: [25, 40] },
  { source: 'R7', tick: 389, tile: [42, 35], player: [42, 41] },
  { source: 'leviathan-awakened-packet-data-1.txt', tick: 6897, tile: [36, 42], player: [29, 41] },
  { source: '2026-11-25 13:07', tick: 396, tile: [28, 30], player: [30, 31] },
  { source: '2026-11-25 15:21', tick: 383, tile: [30, 44], player: [37, 46] },
  { source: '2026-11-25 16:32', tick: 390, tile: [36, 46], player: [38, 46] },
  { source: '2026-11-26 15:16', tick: 344, tile: [25, 35], player: [28, 37] },
  { source: '2026-11-26 15:46', tick: 425, tile: [34, 44], player: [28, 40] },
];

// R2 tornado (NPC 12222). `path` is its server tile on each tick from `spawnTick` (281, with the boss at 70/140) to the last snapshot before `despawnTick`, so it holds despawnTick - spawnTick tiles. It changes tile by 1 (Chebyshev) on 212 of its 219 steps and stands still on 7. On 371 it is on the player's tile; the 44 damage lands on 372 and it stays put until 378.
export const LEVIATHAN_TORNADO: {
  spawnTick: number;
  despawnTick: number;
  path: readonly Coordinate[];
  /** The player's tile as each `path` tick began (the tile the tornado stepped towards). */
  player: readonly Coordinate[];
  contact: { tick: number; player: Coordinate; damage: number; damageTick: number; stationaryUntil: number };
} = {
  spawnTick: 281,
  despawnTick: 501,
  contact: { tick: 371, player: [42, 39], damage: 44, damageTick: 372, stationaryUntil: 378 },
  player: [
    [25, 41],
    [25, 40],
    [25, 40],
    [25, 39],
    [25, 39],
    [24, 40],
    [24, 41],
    [24, 43],
    [24, 44],
    [24, 44],
    [26, 44],
    [28, 44],
    [30, 44],
    [32, 44],
    [34, 44],
    [36, 42],
    [38, 40],
    [38, 38],
    [38, 36],
    [38, 34],
    [38, 34],
    [38, 32],
    [36, 31],
    [34, 31],
    [32, 31],
    [32, 31],
    [32, 31],
    [30, 31],
    [29, 31],
    [28, 33],
    [28, 35],
    [28, 37],
    [28, 39],
    [28, 40],
    [28, 40],
    [28, 40],
    [26, 38],
    [26, 36],
    [26, 34],
    [28, 32],
    [28, 32],
    [28, 34],
    [28, 36],
    [28, 38],
    [28, 40],
    [28, 40],
    [26, 38],
    [26, 36],
    [26, 34],
    [28, 32],
    [28, 32],
    [28, 34],
    [28, 36],
    [28, 38],
    [28, 40],
    [28, 40],
    [26, 38],
    [26, 36],
    [26, 34],
    [28, 32],
    [28, 32],
    [28, 34],
    [28, 36],
    [28, 38],
    [28, 40],
    [28, 40],
    [26, 38],
    [26, 36],
    [26, 34],
    [26, 32],
    [26, 30],
    [26, 29],
    [26, 29],
    [28, 29],
    [30, 29],
    [32, 29],
    [34, 29],
    [36, 30],
    [38, 32],
    [38, 34],
    [38, 36],
    [38, 38],
    [38, 38],
    [39, 40],
    [40, 42],
    [42, 44],
    [42, 44],
    [42, 42],
    [42, 40],
    [42, 40],
    [42, 39],
    [42, 39],
    [43, 37],
    [43, 37],
    [43, 36],
    [43, 36],
    [43, 34],
    [42, 33],
    [42, 32],
    [42, 30],
    [42, 30],
    [42, 28],
    [40, 28],
    [40, 28],
    [38, 28],
    [37, 29],
    [37, 29],
    [37, 29],
    [35, 29],
    [33, 29],
    [31, 29],
    [29, 31],
    [28, 33],
    [28, 35],
    [28, 37],
    [28, 39],
    [28, 39],
    [28, 39],
    [29, 41],
    [31, 41],
    [33, 41],
    [34, 41],
    [34, 41],
    [36, 41],
    [38, 40],
    [38, 38],
    [38, 36],
    [38, 34],
    [38, 33],
    [38, 33],
    [37, 31],
    [35, 31],
    [33, 31],
    [31, 31],
    [30, 31],
    [30, 31],
    [30, 31],
    [31, 29],
    [33, 29],
    [35, 29],
    [37, 31],
    [37, 31],
    [35, 31],
    [33, 31],
    [31, 31],
    [29, 31],
    [31, 29],
    [33, 29],
    [35, 29],
    [37, 31],
    [37, 31],
    [35, 31],
    [33, 31],
    [31, 31],
    [29, 31],
    [29, 31],
    [31, 29],
    [33, 29],
    [35, 29],
    [37, 31],
    [37, 31],
    [35, 31],
    [33, 31],
    [31, 30],
    [29, 28],
    [29, 28],
    [29, 28],
    [31, 28],
    [33, 28],
    [35, 29],
    [37, 31],
    [38, 33],
    [38, 35],
    [38, 37],
    [38, 39],
    [38, 41],
    [38, 41],
    [40, 42],
    [38, 42],
    [37, 44],
    [37, 44],
    [35, 44],
    [34, 44],
    [34, 44],
    [34, 44],
    [34, 44],
    [32, 44],
    [30, 42],
    [28, 44],
    [27, 45],
    [27, 45],
    [27, 43],
    [27, 41],
    [27, 39],
    [27, 37],
    [26, 35],
    [24, 33],
    [24, 33],
    [26, 33],
    [28, 32],
    [30, 31],
    [32, 31],
    [34, 31],
    [36, 31],
    [36, 31],
    [37, 29],
    [39, 29],
    [40, 28],
    [40, 28],
    [40, 28],
    [40, 28],
    [40, 28],
    [40, 28],
    [38, 28],
    [36, 28],
    [34, 28],
    [32, 28],
    [30, 28],
    [28, 28],
    [27, 28],
  ],
  path: [
    [34, 41],
    [33, 41],
    [32, 41],
    [31, 41],
    [30, 41],
    [29, 41],
    [28, 41],
    [27, 42],
    [26, 43],
    [25, 44],
    [26, 44],
    [27, 44],
    [28, 44],
    [29, 44],
    [30, 44],
    [31, 44],
    [32, 43],
    [33, 42],
    [34, 41],
    [35, 40],
    [35, 39],
    [35, 38],
    [35, 37],
    [35, 36],
    [34, 35],
    [33, 34],
    [33, 33],
    [32, 32],
    [31, 32],
    [30, 32],
    [29, 33],
    [29, 34],
    [29, 35],
    [29, 36],
    [29, 37],
    [29, 38],
    [28, 38],
    [27, 37],
    [27, 36],
    [27, 35],
    [27, 34],
    [28, 34],
    [28, 35],
    [28, 36],
    [28, 37],
    [28, 38],
    [27, 38],
    [26, 37],
    [26, 36],
    [26, 35],
    [27, 34],
    [28, 34],
    [28, 35],
    [28, 36],
    [28, 37],
    [28, 38],
    [27, 38],
    [26, 37],
    [26, 36],
    [26, 35],
    [27, 34],
    [28, 34],
    [28, 35],
    [28, 36],
    [28, 37],
    [28, 38],
    [27, 38],
    [26, 37],
    [26, 36],
    [26, 35],
    [26, 34],
    [26, 33],
    [26, 32],
    [27, 31],
    [28, 30],
    [29, 30],
    [30, 30],
    [31, 30],
    [32, 30],
    [33, 31],
    [34, 32],
    [35, 33],
    [36, 34],
    [37, 35],
    [37, 36],
    [38, 37],
    [39, 38],
    [40, 39],
    [41, 39],
    [42, 40],
    [42, 39],
    [42, 39],
    [42, 39],
    [42, 39],
    [42, 39],
    [42, 39],
    [42, 39],
    [42, 39],
    [42, 38],
    [42, 37],
    [42, 36],
    [42, 35],
    [42, 34],
    [42, 33],
    [41, 32],
    [40, 31],
    [39, 30],
    [38, 30],
    [37, 30],
    [36, 30],
    [35, 30],
    [34, 30],
    [33, 31],
    [32, 32],
    [31, 33],
    [31, 34],
    [30, 35],
    [30, 36],
    [30, 37],
    [30, 38],
    [31, 39],
    [32, 40],
    [33, 40],
    [34, 40],
    [35, 40],
    [36, 39],
    [37, 38],
    [37, 37],
    [37, 36],
    [37, 35],
    [37, 34],
    [36, 33],
    [35, 32],
    [34, 32],
    [33, 32],
    [32, 32],
    [31, 32],
    [31, 31],
    [32, 30],
    [33, 30],
    [34, 30],
    [35, 30],
    [35, 31],
    [34, 31],
    [33, 31],
    [32, 31],
    [31, 30],
    [32, 29],
    [33, 29],
    [34, 29],
    [35, 30],
    [35, 31],
    [34, 31],
    [33, 31],
    [32, 31],
    [31, 31],
    [31, 30],
    [32, 29],
    [33, 29],
    [34, 29],
    [35, 30],
    [35, 31],
    [34, 31],
    [33, 31],
    [32, 30],
    [31, 29],
    [30, 29],
    [31, 28],
    [32, 28],
    [33, 28],
    [34, 29],
    [35, 30],
    [36, 31],
    [36, 32],
    [36, 33],
    [36, 34],
    [36, 35],
    [37, 36],
    [37, 37],
    [37, 38],
    [37, 39],
    [37, 40],
    [36, 41],
    [35, 42],
    [35, 43],
    [34, 44],
    [33, 44],
    [32, 43],
    [31, 43],
    [30, 44],
    [29, 44],
    [28, 44],
    [28, 43],
    [28, 42],
    [28, 41],
    [28, 40],
    [27, 39],
    [26, 38],
    [26, 37],
    [26, 36],
    [27, 35],
    [28, 34],
    [29, 33],
    [30, 33],
    [31, 33],
    [32, 32],
    [33, 32],
    [34, 31],
    [35, 30],
    [36, 30],
    [37, 29],
    [38, 29],
    [39, 28],
    [38, 28],
    [37, 28],
    [36, 28],
    [35, 28],
    [34, 28],
    [33, 28],
    [32, 28],
  ],
};

// R1 abyssal pathfinder (NPC 12220, size 3) after the enrage roar on 132 (the boss's 10282 clip, with the debris on 133). It spawns on 136 with its 10296 clip at the client tile (27, 42), stands still through 139 and walks 1 tile east per tick from 140 to 146. It despawns on 147. The enraged orbs launch every 2 ticks from 138. The server tile is (26, 41) on 136-138 and starts walking a tick earlier, on 139.
export const LEVIATHAN_PATHFINDER: {
  spawnTick: number;
  spawnClip: number;
  spawn: Coordinate;
  enrageRoar: number;
  firstEnragedOrb: number;
  path: readonly { tick: number; tile: Coordinate }[];
  despawnTick: number;
} = {
  spawnTick: 136,
  spawnClip: 10296,
  spawn: [27, 42],
  enrageRoar: 132,
  firstEnragedOrb: 138,
  path: [
    { tick: 136, tile: [27, 42] },
    { tick: 137, tile: [27, 42] },
    { tick: 138, tile: [27, 42] },
    { tick: 139, tile: [27, 42] },
    { tick: 140, tile: [28, 42] },
    { tick: 141, tile: [29, 42] },
    { tick: 142, tile: [30, 42] },
    { tick: 143, tile: [31, 42] },
    { tick: 144, tile: [32, 42] },
    { tick: 145, tile: [33, 42] },
    { tick: 146, tile: [34, 42] },
  ],
  despawnTick: 147,
};

// Pathfinder spawns, 77 enrages: 75 in third-party RuneLite recordings (2026-11-25 to 2026-12-01; 70 normal-mode roars at or below 540 HP, 5 Awakened enrages brought by a wound) and the two Awakened packet logs (leviathan-awakened-packet-data-1.txt 7130, leviathan-awakened-packet-data-(incomplete-death)-2.txt 2853, both wounds). The pathfinder (NPC 12220) appeared 3 ticks after the enrage roar's debris set every time, and the 20 arrival graphics (2298) on the enrage debris tick fell on the corner it appeared on and the four tiles beside it every time. Every normal-mode one spawned on (27, 42) with no rubble within 2 tiles of it. `awakened` lists the Awakened enrages whose rubble is fully recorded (the second packet log starts mid-fight, so it is left out): recording ticks are relative to each recording's start, packet-log ticks as logged; `rubble` is the rubble (LOC 47590) standing on the debris tick, local tiles.
export const LEVIATHAN_PATHFINDER_SPAWNS: {
  debrisToSpawnTicks: number;
  enrages: number;
  normalModeEnrages: number;
  awakened: readonly {
    source: string;
    debrisTick: number;
    spawnTick: number;
    corner: Coordinate;
    rubble: readonly Coordinate[];
  }[];
} = {
  debrisToSpawnTicks: 3,
  enrages: 77,
  normalModeEnrages: 70,
  awakened: [
    {
      source: '2026-11-25 13:07',
      debrisTick: 644,
      spawnTick: 647,
      corner: [39, 42],
      rubble: [
        [23, 31],
        [23, 32],
        [23, 33],
        [23, 34],
        [23, 35],
        [23, 36],
        [23, 37],
        [23, 38],
        [23, 39],
        [24, 28],
        [25, 40],
        [25, 41],
        [25, 42],
        [25, 43],
        [25, 45],
        [26, 28],
        [26, 44],
        [27, 28],
        [27, 45],
        [28, 28],
        [28, 45],
        [29, 28],
        [29, 45],
        [30, 45],
        [31, 45],
        [32, 45],
        [33, 45],
        [34, 45],
        [35, 45],
        [36, 45],
        [37, 45],
        [38, 45],
        [39, 45],
        [41, 27],
        [41, 29],
        [41, 30],
        [41, 31],
        [41, 32],
        [41, 45],
      ],
    },
    {
      source: '2026-11-25 15:21',
      debrisTick: 659,
      spawnTick: 662,
      corner: [39, 42],
      rubble: [
        [24, 28],
        [25, 39],
        [25, 40],
        [25, 41],
        [25, 42],
        [25, 43],
        [25, 45],
        [26, 28],
        [26, 45],
        [27, 28],
        [27, 45],
        [28, 28],
        [28, 45],
        [29, 28],
        [29, 45],
        [30, 28],
        [30, 45],
        [31, 28],
        [31, 45],
        [32, 28],
        [32, 31],
        [32, 45],
        [33, 28],
        [33, 45],
        [34, 28],
        [34, 31],
        [34, 45],
        [35, 28],
        [35, 45],
        [36, 30],
        [36, 31],
        [36, 45],
        [37, 45],
        [38, 45],
        [39, 45],
        [41, 27],
        [41, 29],
        [41, 30],
        [41, 31],
        [41, 32],
        [41, 45],
      ],
    },
    {
      source: '2026-11-25 16:32',
      debrisTick: 659,
      spawnTick: 662,
      corner: [39, 42],
      rubble: [
        [24, 28],
        [25, 40],
        [25, 41],
        [25, 42],
        [25, 43],
        [25, 45],
        [26, 28],
        [27, 28],
        [27, 45],
        [28, 28],
        [28, 45],
        [29, 28],
        [29, 45],
        [30, 45],
        [31, 45],
        [32, 45],
        [33, 45],
        [34, 45],
        [35, 45],
        [36, 45],
        [37, 45],
        [38, 45],
        [39, 45],
        [41, 27],
        [41, 29],
        [41, 30],
        [41, 31],
        [41, 32],
        [41, 45],
        [42, 28],
        [42, 29],
        [42, 30],
        [42, 31],
        [42, 32],
        [42, 33],
        [42, 34],
        [42, 35],
        [42, 36],
      ],
    },
    {
      source: '2026-11-26 15:16',
      debrisTick: 708,
      spawnTick: 711,
      corner: [39, 42],
      rubble: [
        [23, 31],
        [23, 32],
        [23, 33],
        [23, 34],
        [23, 35],
        [23, 36],
        [23, 37],
        [23, 38],
        [23, 39],
        [24, 28],
        [25, 40],
        [25, 41],
        [25, 42],
        [25, 43],
        [25, 45],
        [26, 28],
        [27, 28],
        [27, 45],
        [28, 28],
        [28, 45],
        [29, 28],
        [29, 45],
        [30, 45],
        [31, 45],
        [32, 45],
        [33, 45],
        [34, 45],
        [35, 45],
        [36, 45],
        [37, 45],
        [38, 45],
        [39, 45],
        [41, 27],
        [41, 29],
        [41, 30],
        [41, 31],
        [41, 32],
        [41, 45],
        [42, 36],
        [42, 37],
        [42, 38],
        [42, 39],
        [42, 40],
        [42, 41],
        [42, 42],
        [42, 43],
        [42, 44],
      ],
    },
    {
      source: '2026-11-26 15:46',
      debrisTick: 724,
      spawnTick: 727,
      corner: [39, 42],
      rubble: [
        [23, 33],
        [23, 34],
        [23, 35],
        [23, 36],
        [23, 37],
        [23, 38],
        [23, 39],
        [23, 40],
        [23, 41],
        [24, 28],
        [25, 40],
        [25, 41],
        [25, 42],
        [25, 43],
        [25, 45],
        [26, 28],
        [27, 28],
        [27, 45],
        [28, 28],
        [28, 45],
        [29, 28],
        [29, 45],
        [30, 45],
        [31, 45],
        [32, 45],
        [33, 45],
        [34, 45],
        [35, 45],
        [36, 45],
        [37, 45],
        [38, 45],
        [39, 45],
        [41, 27],
        [41, 29],
        [41, 30],
        [41, 31],
        [41, 32],
        [41, 45],
        [42, 36],
        [42, 37],
        [42, 38],
        [42, 39],
        [42, 40],
        [42, 41],
        [42, 42],
        [42, 43],
        [42, 44],
      ],
    },
    {
      source: 'leviathan-awakened-packet-data-1.txt',
      debrisTick: 7130,
      spawnTick: 7133,
      corner: [27, 42],
      rubble: [
        [24, 28],
        [24, 30],
        [24, 32],
        [24, 34],
        [24, 36],
        [24, 37],
        [24, 38],
        [24, 39],
        [26, 28],
        [27, 28],
        [29, 28],
        [29, 45],
        [30, 28],
        [30, 45],
        [31, 28],
        [31, 45],
        [32, 45],
        [33, 28],
        [33, 45],
        [34, 28],
        [35, 28],
        [36, 28],
        [37, 45],
        [38, 28],
        [38, 45],
        [39, 45],
        [40, 28],
        [40, 45],
        [41, 45],
        [42, 28],
        [42, 30],
      ],
    },
  ],
};

// Telegraph blockers: the two stays that fall away from the player's "+" (or single stay in normal mode) and show the next special, in third-party recordings (2026-11-25 to 2026-12-01) and the two Awakened packet logs (leviathan-awakened-packet-data-1.txt 7130, leviathan-awakened-packet-data-(incomplete-death)-2.txt 2853). The fight's first roar left a pair every time (77 of 77: 70 normal-mode first roars, 5 Awakened and the 2 packet logs' enrage roars, the first roar of those fights), and no later roar did: none of the 518 normal-mode roars with no special since the last, nor the 71 first roars after a special, nor the 15 later Awakened enrage sets. `tiles` counts the 154 telegraph blockers per tile, zone by zone; every pair matched the special due next.
export const LEVIATHAN_TELEGRAPHS: {
  firstRoars: number;
  firstRoarsWithPair: number;
  firstRoarsAfterSpecial: number;
  firstRoarsAfterSpecialWithPair: number;
  zones: Readonly<Record<'north' | 'south' | 'east' | 'west', readonly { tile: Coordinate; count: number }[]>>;
} = {
  firstRoars: 77,
  firstRoarsWithPair: 77,
  firstRoarsAfterSpecial: 71,
  firstRoarsAfterSpecialWithPair: 0,
  zones: {
    north: [
      { tile: [32, 42], count: 4 },
      { tile: [33, 42], count: 3 },
      { tile: [34, 42], count: 7 },
      { tile: [32, 43], count: 5 },
      { tile: [33, 43], count: 1 },
      { tile: [34, 43], count: 1 },
      { tile: [32, 44], count: 3 },
      { tile: [33, 44], count: 6 },
      { tile: [34, 44], count: 2 },
    ],
    south: [
      { tile: [33, 28], count: 5 },
      { tile: [34, 28], count: 2 },
      { tile: [35, 28], count: 2 },
      { tile: [33, 29], count: 5 },
      { tile: [34, 29], count: 6 },
      { tile: [35, 29], count: 1 },
      { tile: [33, 30], count: 3 },
      { tile: [34, 30], count: 4 },
      { tile: [35, 30], count: 4 },
    ],
    east: [
      { tile: [40, 35], count: 5 },
      { tile: [41, 35], count: 6 },
      { tile: [42, 35], count: 5 },
      { tile: [40, 36], count: 5 },
      { tile: [41, 36], count: 5 },
      { tile: [42, 36], count: 3 },
      { tile: [40, 37], count: 2 },
      { tile: [41, 37], count: 7 },
      { tile: [42, 37], count: 7 },
    ],
    west: [
      { tile: [24, 35], count: 5 },
      { tile: [25, 35], count: 6 },
      { tile: [26, 35], count: 3 },
      { tile: [24, 36], count: 0 },
      { tile: [25, 36], count: 6 },
      { tile: [26, 36], count: 7 },
      { tile: [24, 37], count: 2 },
      { tile: [25, 37], count: 9 },
      { tile: [26, 37], count: 7 },
    ],
  },
};

// Random rocks (the ones that shatter) of 683 debris sets, 661 normal mode and 22 Awakened, in third-party recordings (2026-11-25 to 2026-12-01) and both Awakened packet logs. Ring is Chebyshev distance from the boss's centre (33, 36). Sets fall into two patterns: `close` ones reached no further than ring 8 (farthest ring 6 to 8), `spread` ones had at least 2 rocks at ring 9 or 10 (farthest ring 9 or 10); no set had exactly 1 there. `ringMeans` is each pattern's mean rocks a set per ring; the open tiles a set could hit averaged about the whole platform's (ring 4 to 10: 3.9, 39.6, 47.1, 55.0, 62.4, 62.5, 30.9 of 4, 40, 48, 56, 64, 65, 33).
export const LEVIATHAN_RANDOM_ROCKS: {
  sets: number;
  setsWithOneRockPastRing8: number;
  patterns: Readonly<
    Record<
      'close' | 'spread',
      { sets: number; fewest: number; most: number; ringMeans: Readonly<Record<number, number>> }
    >
  >;
} = {
  sets: 683,
  setsWithOneRockPastRing8: 0,
  patterns: {
    close: { sets: 356, fewest: 9, most: 27, ringMeans: { 4: 1.49, 5: 5.46, 6: 4.54, 7: 3.5, 8: 0.97 } },
    spread: {
      sets: 327,
      fewest: 15,
      most: 36,
      ringMeans: { 4: 0.22, 5: 1.76, 6: 3.84, 7: 5.41, 8: 7.55, 9: 5.16, 10: 1.17 },
    },
  },
};

// Rocks never fall where an earlier set's rock is still falling. In third-party recordings (2026-11-25 to 2026-12-01) and both Awakened packet logs, 99 debris sets were thrown while rocks of an earlier set were still to land (on 925 tiles in all, those landing on the new set's tick included), and none of their 2,026 rocks fell on such a tile. `skips` lists every "+" tile (Awakened) or player's tile (normal mode) on the platform and free of rubble that got no stay rock: each had a rock still falling on it, thrown on `fallingThrown` and landing on `fallingLands`. Recording ticks are relative to each recording's start.
export const LEVIATHAN_FALLING_SKIPS: {
  setsWithRocksFalling: number;
  fallingTiles: number;
  rocks: number;
  rocksOnFallingTiles: number;
  skips: readonly {
    source: string;
    mode: 'awakened' | 'normal';
    setTick: number;
    centre: Coordinate;
    skipped: Coordinate;
    fallingThrown: number;
    fallingLands: number;
  }[];
} = {
  setsWithRocksFalling: 99,
  fallingTiles: 925,
  rocks: 2026,
  rocksOnFallingTiles: 0,
  skips: [
    {
      source: '2026-11-25 15:21',
      mode: 'awakened',
      setTick: 667,
      centre: [39, 41],
      skipped: [38, 41],
      fallingThrown: 659,
      fallingLands: 667,
    },
    {
      source: 'leviathan-awakened-packet-data-1.txt',
      mode: 'awakened',
      setTick: 7138,
      centre: [29, 43],
      skipped: [29, 42],
      fallingThrown: 7130,
      fallingLands: 7138,
    },
    {
      source: '2026-11-26 20:50',
      mode: 'normal',
      setTick: 174,
      centre: [24, 38],
      skipped: [24, 38],
      fallingThrown: 173,
      fallingLands: 180,
    },
    {
      source: '2026-11-26 20:53',
      mode: 'normal',
      setTick: 207,
      centre: [27, 45],
      skipped: [27, 45],
      fallingThrown: 203,
      fallingLands: 210,
    },
    {
      source: '2026-11-30 00:55',
      mode: 'normal',
      setTick: 194,
      centre: [23, 40],
      skipped: [23, 40],
      fallingThrown: 189,
      fallingLands: 196,
    },
    {
      source: '2026-12-01 20:08',
      mode: 'normal',
      setTick: 198,
      centre: [24, 39],
      skipped: [24, 39],
      fallingThrown: 193,
      fallingLands: 200,
    },
    {
      source: '2026-12-01 20:13',
      mode: 'normal',
      setTick: 210,
      centre: [28, 45],
      skipped: [28, 45],
      fallingThrown: 209,
      fallingLands: 216,
    },
    {
      source: '2026-12-01 20:40',
      mode: 'normal',
      setTick: 206,
      centre: [24, 38],
      skipped: [24, 38],
      fallingThrown: 205,
      fallingLands: 212,
    },
    {
      source: '2026-12-01 22:27',
      mode: 'normal',
      setTick: 188,
      centre: [28, 45],
      skipped: [28, 45],
      fallingThrown: 187,
      fallingLands: 194,
    },
  ],
};

// R2 plus-of-five roars (boss clip 10282 on 470, then the 10280 clip on 500). `player` is the player's server tile on the roar tick, which is the plus's centre. The rubble (LOC 47590) of the first roar appears on 477, 7 ticks later, on the centre, north, east, west and south tiles; two more rubble from the roar's debris appear on the same tick, at (35, 30) and (32, 42). The second roar has no recorded rubble: the player's death message is on 507, exactly 7 ticks after it, and no rubble spawn is recorded then.
export const LEVIATHAN_PLUS: readonly {
  roar: number;
  centre: Coordinate;
  player: Coordinate;
  rubbleTick: number | null;
  rubble: readonly Coordinate[];
  otherRubble: readonly Coordinate[];
}[] = [
  {
    roar: 470,
    centre: [27, 45],
    player: [27, 45],
    rubbleTick: 477,
    rubble: [
      [27, 45],
      [27, 46],
      [28, 45],
      [26, 45],
      [27, 44],
    ],
    otherRubble: [
      [35, 30],
      [32, 42],
    ],
  },
  { roar: 500, centre: [27, 28], player: [27, 28], rubbleTick: null, rubble: [], otherRubble: [] },
];

/**
 * Every player shot that landed during a recorded stun, in both Awakened packet logs (P1, P2) and seven recordings
 * (2026-11-30 to 2026-12-01, named by their start time): the player's tile at the Shadow spell's cast (2 ticks before the
 * stun's chat), the tile the shot launched from, and whether it hit the wound ("You hit the Leviathan right in its weak
 * spot!" as it landed) or the front (no such chat). Ticks are each source's own.
 */
export const LEVIATHAN_WOUND_SHOTS: readonly {
  source: string;
  stunTick: number;
  kind: 'wound' | 'front';
  cast: Coordinate;
  from: Coordinate;
}[] = [
  { source: 'P1', stunTick: 6617, kind: 'wound', cast: [26, 33], from: [36, 31] },
  { source: 'P1', stunTick: 6678, kind: 'wound', cast: [36, 29], from: [38, 39] },
  { source: 'P1', stunTick: 6710, kind: 'wound', cast: [36, 43], from: [38, 33] },
  { source: 'P1', stunTick: 6766, kind: 'wound', cast: [40, 39], from: [30, 41] },
  { source: 'P1', stunTick: 6798, kind: 'wound', cast: [30, 43], from: [28, 33] },
  { source: 'P1', stunTick: 6859, kind: 'wound', cast: [30, 43], from: [28, 33] },
  { source: 'P1', stunTick: 6891, kind: 'wound', cast: [30, 29], from: [28, 39] },
  { source: 'P1', stunTick: 6944, kind: 'wound', cast: [40, 33], from: [30, 31] },
  { source: 'P1', stunTick: 6977, kind: 'wound', cast: [30, 29], from: [28, 39] },
  { source: 'P1', stunTick: 7034, kind: 'wound', cast: [26, 33], from: [36, 31] },
  { source: 'P1', stunTick: 7068, kind: 'wound', cast: [26, 39], from: [36, 41] },
  { source: 'P1', stunTick: 7123, kind: 'wound', cast: [40, 33], from: [30, 31] },
  { source: 'P2', stunTick: 2781, kind: 'wound', cast: [36, 43], from: [36, 31] },
  { source: 'P2', stunTick: 2845, kind: 'wound', cast: [40, 33], from: [30, 31] },
  { source: '20261130-201117', stunTick: 478, kind: 'wound', cast: [24, 34], from: [40, 41] },
  { source: '20261130-202706', stunTick: 1247, kind: 'wound', cast: [26, 30], from: [36, 41] },
  { source: '20261130-202706', stunTick: 1307, kind: 'wound', cast: [27, 44], from: [38, 33] },
  { source: '20261130-202706', stunTick: 1341, kind: 'wound', cast: [40, 29], from: [31, 41] },
  { source: '20261130-202706', stunTick: 1401, kind: 'wound', cast: [25, 30], from: [36, 41] },
  { source: '20261130-202706', stunTick: 1437, kind: 'wound', cast: [41, 43], from: [29, 31] },
  { source: '20261130-202706', stunTick: 1498, kind: 'wound', cast: [40, 28], from: [28, 40] },
  { source: '20261130-202706', stunTick: 1531, kind: 'wound', cast: [26, 44], from: [38, 34] },
  { source: '20261130-202706', stunTick: 1593, kind: 'wound', cast: [26, 29], from: [38, 38] },
  { source: '20261130-202706', stunTick: 1628, kind: 'wound', cast: [37, 29], from: [28, 39] },
  { source: '20261201-105540', stunTick: 233, kind: 'wound', cast: [33, 30], from: [36, 42] },
  { source: '20261201-145249', stunTick: 200, kind: 'wound', cast: [25, 31], from: [39, 42] },
  { source: '20261201-145249', stunTick: 261, kind: 'wound', cast: [42, 36], from: [25, 39] },
  { source: '20261201-150346', stunTick: 89, kind: 'wound', cast: [24, 30], from: [36, 41] },
  { source: '20261201-150346', stunTick: 150, kind: 'wound', cast: [39, 42], from: [28, 35] },
  { source: '20261201-150346', stunTick: 191, kind: 'wound', cast: [26, 40], from: [36, 31] },
  { source: '20261201-150346', stunTick: 258, kind: 'wound', cast: [39, 32], from: [28, 41] },
  { source: '20261201-150653', stunTick: 332, kind: 'wound', cast: [25, 42], from: [36, 31] },
  { source: '20261201-150653', stunTick: 391, kind: 'wound', cast: [39, 31], from: [29, 41] },
  { source: '20261201-153558', stunTick: 95, kind: 'wound', cast: [24, 28], from: [32, 41] },
  { source: '20261201-153558', stunTick: 134, kind: 'front', cast: [27, 44], from: [27, 44] },
  { source: '20261201-153558', stunTick: 134, kind: 'wound', cast: [27, 44], from: [38, 37] },
  { source: '20261201-153558', stunTick: 194, kind: 'wound', cast: [39, 42], from: [28, 35] },
  { source: '20261201-153558', stunTick: 231, kind: 'wound', cast: [26, 36], from: [38, 32] },
  { source: '20261201-153558', stunTick: 288, kind: 'wound', cast: [36, 30], from: [28, 40] },
  { source: '20261201-153558', stunTick: 323, kind: 'wound', cast: [27, 42], from: [38, 35] },
  { source: '20261201-153558', stunTick: 381, kind: 'wound', cast: [29, 30], from: [38, 37] },
];

/**
 * Every stun in both Awakened packet logs (P1 `leviathan-awakened-packet-data-1.txt`, P2
 * `leviathan-awakened-packet-data-(incomplete-death)-2.txt`) and six Awakened recordings (2026-11-25 and 2026-11-26, named
 * by their start time): `wound` is the ticks from the stun's chat ("Your spell stuns the Leviathan!") to the launch of the
 * attack that hit the wound ("You hit the Leviathan right in its weak spot!" as it landed), or null when none did;
 * `others` the same for every other attack on it launched up to 10 ticks after the chat (in P1, all after the wound broke
 * the stun). Every attack is a bow shot; the launch tick is the tick of its arrow projectile. The 2026-11-26 15:46 stun on
 * 51 came after a Smoke Blast's end clip and before its next volley: its attack from behind on 7 hit no wound (open
 * question 6).
 */
export const LEVIATHAN_WOUND_LAUNCHES: readonly {
  source: string;
  stunTick: number;
  wound: number | null;
  others: readonly number[];
}[] = [
  { source: 'P1', stunTick: 6617, wound: 4, others: [10] },
  { source: 'P1', stunTick: 6678, wound: 4, others: [9] },
  { source: 'P1', stunTick: 6710, wound: 4, others: [9] },
  { source: 'P1', stunTick: 6766, wound: 4, others: [9] },
  { source: 'P1', stunTick: 6798, wound: 4, others: [9] },
  { source: 'P1', stunTick: 6859, wound: 4, others: [9] },
  { source: 'P1', stunTick: 6891, wound: 4, others: [10] },
  { source: 'P1', stunTick: 6944, wound: 4, others: [9] },
  { source: 'P1', stunTick: 6977, wound: 4, others: [10] },
  { source: 'P1', stunTick: 7034, wound: 5, others: [10] },
  { source: 'P1', stunTick: 7068, wound: 4, others: [10] },
  { source: 'P1', stunTick: 7123, wound: 4, others: [] },
  { source: 'P2', stunTick: 2781, wound: 6, others: [] },
  { source: 'P2', stunTick: 2845, wound: 5, others: [] },
  { source: '2026-11-25 12:57', stunTick: 77, wound: 7, others: [] },
  { source: '2026-11-25 12:57', stunTick: 113, wound: 8, others: [] },
  { source: '2026-11-25 12:57', stunTick: 171, wound: 9, others: [] },
  { source: '2026-11-25 12:57', stunTick: 204, wound: 8, others: [] },
  { source: '2026-11-25 12:57', stunTick: 262, wound: 9, others: [] },
  { source: '2026-11-25 13:07', stunTick: 20, wound: 7, others: [] },
  { source: '2026-11-25 13:07', stunTick: 78, wound: 7, others: [] },
  { source: '2026-11-25 13:07', stunTick: 110, wound: 6, others: [] },
  { source: '2026-11-25 13:07', stunTick: 166, wound: 9, others: [] },
  { source: '2026-11-25 13:07', stunTick: 200, wound: 7, others: [] },
  { source: '2026-11-25 13:07', stunTick: 258, wound: 9, others: [] },
  { source: '2026-11-25 13:07', stunTick: 291, wound: 8, others: [] },
  { source: '2026-11-25 13:07', stunTick: 350, wound: 8, others: [] },
  { source: '2026-11-25 13:07', stunTick: 386, wound: 8, others: [] },
  { source: '2026-11-25 13:07', stunTick: 445, wound: 7, others: [] },
  { source: '2026-11-25 13:07', stunTick: 476, wound: 7, others: [] },
  { source: '2026-11-25 13:07', stunTick: 535, wound: 8, others: [] },
  { source: '2026-11-25 13:07', stunTick: 569, wound: 8, others: [] },
  { source: '2026-11-25 13:07', stunTick: 633, wound: 7, others: [] },
  { source: '2026-11-25 15:21', stunTick: 18, wound: 7, others: [] },
  { source: '2026-11-25 15:21', stunTick: 76, wound: 8, others: [] },
  { source: '2026-11-25 15:21', stunTick: 110, wound: 6, others: [] },
  { source: '2026-11-25 15:21', stunTick: 176, wound: 7, others: [] },
  { source: '2026-11-25 15:21', stunTick: 207, wound: 6, others: [] },
  { source: '2026-11-25 15:21', stunTick: 264, wound: 9, others: [] },
  { source: '2026-11-25 15:21', stunTick: 297, wound: 8, others: [] },
  { source: '2026-11-25 15:21', stunTick: 356, wound: 8, others: [] },
  { source: '2026-11-25 15:21', stunTick: 389, wound: 8, others: [] },
  { source: '2026-11-25 15:21', stunTick: 450, wound: 7, others: [] },
  { source: '2026-11-25 15:21', stunTick: 481, wound: 8, others: [] },
  { source: '2026-11-25 15:21', stunTick: 547, wound: 8, others: [] },
  { source: '2026-11-25 15:21', stunTick: 587, wound: 9, others: [] },
  { source: '2026-11-25 15:21', stunTick: 649, wound: 6, others: [] },
  { source: '2026-11-25 16:32', stunTick: 37, wound: 6, others: [] },
  { source: '2026-11-25 16:32', stunTick: 94, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 126, wound: 7, others: [] },
  { source: '2026-11-25 16:32', stunTick: 184, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 216, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 274, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 306, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 363, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 395, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 460, wound: 7, others: [] },
  { source: '2026-11-25 16:32', stunTick: 491, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 551, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 583, wound: 8, others: [] },
  { source: '2026-11-25 16:32', stunTick: 649, wound: 6, others: [] },
  { source: '2026-11-26 15:16', stunTick: 16, wound: 7, others: [] },
  { source: '2026-11-26 15:16', stunTick: 48, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 106, wound: 7, others: [] },
  { source: '2026-11-26 15:16', stunTick: 137, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 195, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 227, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 286, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 318, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 377, wound: 7, others: [] },
  { source: '2026-11-26 15:16', stunTick: 412, wound: 7, others: [] },
  { source: '2026-11-26 15:16', stunTick: 472, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 512, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 584, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 630, wound: 8, others: [] },
  { source: '2026-11-26 15:16', stunTick: 699, wound: 5, others: [] },
  { source: '2026-11-26 15:46', stunTick: 18, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 51, wound: null, others: [7] },
  { source: '2026-11-26 15:46', stunTick: 71, wound: 9, others: [] },
  { source: '2026-11-26 15:46', stunTick: 130, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 162, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 229, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 261, wound: 7, others: [] },
  { source: '2026-11-26 15:46', stunTick: 319, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 351, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 415, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 450, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 511, wound: 7, others: [] },
  { source: '2026-11-26 15:46', stunTick: 545, wound: 8, others: [] },
  { source: '2026-11-26 15:46', stunTick: 610, wound: 7, others: [] },
  { source: '2026-11-26 15:46', stunTick: 644, wound: 7, others: [] },
  { source: '2026-11-26 15:46', stunTick: 713, wound: 7, others: [] },
];

/**
 * Every wound hit (the hit landing with "You hit the Leviathan right in its weak spot!") in both Awakened packet logs and
 * six Awakened recordings (2026-11-25 and 2026-11-26), all Twisted bow shots, with the max-hit splats (hitsplat type 43)
 * among them. Two players: the packet logs' and the recordings'. `maxHit` is the simulator's max hit for the shots' setup,
 * which every recorded max-hit splat on it equals: 83 for Masori (f) with a Necklace of rupture and Avernic treads (max),
 * 88 for elite void with the same, 77 for Masori with neither (2026-11-25 15:21, whose last wound shot wore a Phoenix
 * necklace, which leaves it at 77). The recordings' gear is recorded; the packet logs carry none, and their 88 is the
 * void setup their Swarm's max-hit splat of 37 and their Twisted bow's 83 without one fit (docs/research/webweaver-bow.md).
 */
export const LEVIATHAN_WOUND_HITS: readonly {
  source: string;
  maxHit: number;
  hits: readonly number[];
  maxHitSplats: readonly number[];
}[] = [
  { source: 'P1', maxHit: 88, hits: [71, 74, 80, 73, 67, 79, 67, 72, 74, 73, 78, 77], maxHitSplats: [] },
  { source: 'P2', maxHit: 88, hits: [67, 72], maxHitSplats: [] },
  { source: '2026-11-25 12:57', maxHit: 83, hits: [66, 62, 75, 64, 62], maxHitSplats: [] },
  {
    source: '2026-11-25 13:07',
    maxHit: 83,
    hits: [77, 83, 73, 65, 67, 78, 76, 66, 75, 77, 74, 79, 83, 74],
    maxHitSplats: [83, 83],
  },
  {
    source: '2026-11-25 15:21',
    maxHit: 77,
    hits: [69, 74, 72, 77, 73, 72, 74, 72, 66, 76, 51, 76, 74, 68],
    maxHitSplats: [77],
  },
  {
    source: '2026-11-25 16:32',
    maxHit: 83,
    hits: [59, 79, 75, 72, 76, 62, 82, 78, 75, 66, 81, 80, 66, 66],
    maxHitSplats: [],
  },
  {
    source: '2026-11-26 15:16',
    maxHit: 83,
    hits: [58, 82, 83, 53, 76, 77, 80, 82, 63, 71, 70, 75, 76, 62, 67],
    maxHitSplats: [83],
  },
  {
    source: '2026-11-26 15:46',
    maxHit: 88,
    hits: [82, 66, 66, 73, 59, 72, 59, 80, 75, 88, 79, 62, 87, 65, 62],
    maxHitSplats: [88],
  },
];

/**
 * Ranged hits on it launched from inside the pathfinder's area (its centre within 3 tiles of the player's server tile on
 * the launch tick) in the same sources: `bow` the Twisted bow's shots, `swarm` each Webweaver bow Swarm by its source and
 * launch tick with its four hits in landing order. Every Swarm in the recordings and logs was cast inside the area.
 * `maxHit` is the simulator's max hit for the setup worn (as for `LEVIATHAN_WOUND_HITS`): for the bow 79 for Masori with a
 * Phoenix necklace or none and Avernic treads, 81 for elite void with a Phoenix necklace and no boots (its one shot here
 * a max-hit splat), 88 for void with rupture and treads (the packet logs' as for the wound); for Swarm the ordinary max
 * of docs/research/webweaver-bow.md, 37 for the packet logs' void setup.
 */
export const LEVIATHAN_AREA_RANGED_HITS: {
  bow: readonly { source: string; launchTick: number; hit: number; maxHit: number }[];
  swarm: readonly { source: string; launchTick: number; maxHit: number; hits: readonly number[] }[];
} = {
  bow: [
    { source: '2026-11-25 13:07', launchTick: 652, hit: 77, maxHit: 79 },
    { source: '2026-11-25 13:07', launchTick: 657, hit: 43, maxHit: 79 },
    { source: '2026-11-25 13:07', launchTick: 664, hit: 45, maxHit: 79 },
    { source: '2026-11-25 15:21', launchTick: 671, hit: 81, maxHit: 81 },
    { source: '2026-11-25 16:32', launchTick: 669, hit: 65, maxHit: 79 },
    { source: '2026-11-25 16:32', launchTick: 674, hit: 68, maxHit: 79 },
    { source: '2026-11-26 15:16', launchTick: 716, hit: 57, maxHit: 79 },
    { source: '2026-11-26 15:16', launchTick: 721, hit: 58, maxHit: 79 },
    { source: '2026-11-26 15:16', launchTick: 726, hit: 26, maxHit: 79 },
    { source: '2026-11-26 15:16', launchTick: 733, hit: 32, maxHit: 79 },
    { source: '2026-11-26 15:16', launchTick: 738, hit: 40, maxHit: 79 },
    { source: '2026-11-26 15:16', launchTick: 743, hit: 78, maxHit: 79 },
    { source: '2026-11-26 15:46', launchTick: 737, hit: 53, maxHit: 88 },
    { source: '2026-11-26 15:46', launchTick: 742, hit: 78, maxHit: 88 },
    { source: '2026-11-26 15:46', launchTick: 748, hit: 65, maxHit: 88 },
    { source: '2026-11-26 15:46', launchTick: 753, hit: 62, maxHit: 88 },
    { source: 'P1', launchTick: 7142, hit: 79, maxHit: 88 },
    { source: 'P1', launchTick: 7147, hit: 50, maxHit: 88 },
    { source: 'P1', launchTick: 7154, hit: 83, maxHit: 88 },
    { source: 'P1', launchTick: 7159, hit: 70, maxHit: 88 },
  ],
  swarm: [
    { source: 'P1', launchTick: 7134, maxHit: 37, hits: [15, 37, 35, 16] },
    { source: 'P1', launchTick: 7138, maxHit: 37, hits: [36, 33, 25, 32] },
    { source: 'P2', launchTick: 2856, maxHit: 37, hits: [19, 28, 11, 26] },
    { source: 'P2', launchTick: 2859, maxHit: 37, hits: [25, 35, 32, 31] },
    { source: '2026-11-25 13:07', launchTick: 649, maxHit: 35, hits: [17, 14, 18, 34] },
    { source: '2026-11-25 15:21', launchTick: 664, maxHit: 34, hits: [29, 24, 25, 27] },
    { source: '2026-11-25 15:21', launchTick: 668, maxHit: 34, hits: [9, 26, 30, 13] },
    { source: '2026-11-25 16:32', launchTick: 662, maxHit: 28, hits: [28, 22, 26, 20] },
    { source: '2026-11-26 15:16', launchTick: 713, maxHit: 35, hits: [35, 19, 35, 14] },
    { source: '2026-11-26 15:46', launchTick: 729, maxHit: 37, hits: [30, 37, 33, 36] },
    { source: '2026-11-26 15:46', launchTick: 732, maxHit: 37, hits: [10, 35, 31, 29] },
  ],
};

/**
 * Every orb the Leviathan launched while the player's server tile, as the launch tick began, was a bite tile (within two
 * tiles of its footprint, x 30-36, y 33-39), in both Awakened packet logs and six Awakened recordings (2026-11-25 and
 * 2026-11-26). None of them, nor any other attack in those sources, was a bite (boss sequence 10283).
 */
export const LEVIATHAN_AWAKENED_BITE_EXPOSURES: readonly { source: string; attackTicks: readonly number[] }[] = [
  { source: 'P1', attackTicks: [6852] },
  { source: 'P2', attackTicks: [2772, 2837, 2839] },
  { source: '2026-11-25 12:57', attackTicks: [111] },
  { source: '2026-11-25 13:07', attackTicks: [385, 444, 533, 628, 671] },
  { source: '2026-11-25 15:21', attackTicks: [167, 169, 171, 173, 175, 355, 448, 539, 541, 543, 545, 581, 583, 585] },
  { source: '2026-11-25 16:32', attackTicks: [183, 453, 455, 457, 459, 642] },
  {
    source: '2026-11-26 15:16',
    attackTicks: [
      285, 376, 410, 469, 471, 509, 511, 570, 572, 574, 576, 578, 580, 582, 618, 620, 626, 628, 688, 690, 692, 694,
    ],
  },
  {
    source: '2026-11-26 15:46',
    attackTicks: [
      61, 63, 65, 67, 220, 222, 224, 226, 228, 318, 409, 411, 413, 508, 603, 605, 607, 609, 643, 701, 703, 705, 707,
      709,
    ],
  },
];

/**
 * Bow shots on it around the end of a special, in six Awakened recordings (2026-11-25 and 2026-11-26), one player's
 * Twisted bow: by when each started and landed relative to the special's end clip (`endOffset` ticks after the wound, 42
 * for a Lightning Barrage and 16 for a Smoke Blast), the hit each did, and in `maxHits` the simulator's unreduced max hit
 * for the setup it was shot in (77, 83 and 88, as for `LEVIATHAN_WOUND_HITS`). Wounds that brought the enrage, which
 * cancels the special, are left out.
 */
export const LEVIATHAN_SPECIAL_END_HITS: readonly {
  special: 'lightning' | 'smoke';
  launchOffset: number;
  landOffset: number;
  hits: readonly number[];
  maxHits: readonly number[];
}[] = [
  {
    special: 'lightning',
    launchOffset: -1,
    landOffset: 1,
    hits: [36, 0, 40, 0, 0, 28, 35, 28, 29, 28, 0, 36, 0, 0, 30],
    maxHits: [83, 83, 83, 83, 77, 77, 77, 83, 83, 83, 83, 88, 88, 88, 88],
  },
  {
    special: 'lightning',
    launchOffset: 0,
    landOffset: 2,
    hits: [38, 48, 45, 6, 5, 0, 4, 3],
    maxHits: [77, 83, 83, 83, 83, 83, 83, 88],
  },
  { special: 'lightning', launchOffset: 1, landOffset: 3, hits: [10, 68], maxHits: [83, 77] },
  { special: 'lightning', launchOffset: 2, landOffset: 4, hits: [32, 74], maxHits: [88, 88] },
  { special: 'lightning', launchOffset: 4, landOffset: 6, hits: [41, 35], maxHits: [77, 88] },
  {
    special: 'smoke',
    launchOffset: -2,
    landOffset: 1,
    hits: [48, 47, 48, 7, 0, 37, 41, 26, 26, 4, 54, 51, 0, 32, 39, 0, 0, 27, 14, 0],
    maxHits: [83, 83, 83, 83, 77, 77, 77, 77, 83, 83, 83, 83, 83, 83, 83, 83, 88, 88, 88, 88],
  },
  { special: 'smoke', launchOffset: 1, landOffset: 4, hits: [23], maxHits: [88] },
  { special: 'smoke', launchOffset: 2, landOffset: 5, hits: [48, 0, 0, 0, 4], maxHits: [83, 83, 83, 88, 88] },
  { special: 'smoke', launchOffset: 4, landOffset: 7, hits: [40], maxHits: [83] },
];

/**
 * A shot started the tick before a stun took hold and landing during it, in 60 normal-mode stuns of third-party
 * recordings (2026-11-26 to 2026-12-01): each time the shadow spell was cast 2 ticks before the stun's chat, a bow shot
 * started the tick after the cast, as the stun's attack-delay reset allows, and it landed 2 ticks after the chat, during
 * the stun. Its hit each time.
 */
export const LEVIATHAN_STUN_EDGE_HITS: {
  castOffset: number;
  launchOffset: number;
  landOffset: number;
  hits: readonly number[];
} = {
  castOffset: -2,
  launchOffset: -1,
  landOffset: 2,
  hits: [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 3, 4, 6, 7, 7, 8, 8, 11, 14, 15, 15, 16, 17, 18, 19, 20, 20, 20, 21,
    23, 24, 24, 24, 26, 26, 28, 28, 28, 30, 31, 32, 32, 33, 33, 34, 36, 37, 38, 38, 39, 40, 42, 43, 44,
  ],
};

/**
 * The roar's chip on the player, the tick after each roar's debris: how many of each value, in all 449 roars of the
 * third-party recordings (2026-11-25 to 2026-12-01, both modes). No other value came.
 */
export const LEVIATHAN_ROAR_CHIPS: Readonly<Record<number, number>> = { 4: 119, 5: 122, 6: 96, 7: 112 };

/**
 * Every Lightning Barrage beam hit on a player who stood on a lit tile as the tick began: 18 in the third-party
 * recordings (2026-11-25 to 2026-12-01, both modes) and the Awakened packet log's leviathan-awakened-packet-data-1.txt
 * tick 6632.
 */
export const LEVIATHAN_BEAM_HITS: readonly number[] = [
  18, 18, 19, 20, 21, 19, 19, 20, 20, 20, 20, 21, 21, 21, 21, 21, 22, 22, 20,
];

/**
 * Hitsplats on it from the shadow spell that set off each stun: the player's hitsplats on it in the 3 ticks from the
 * spell's impact graphic (2 ticks before "Your spell stuns the Leviathan!"). None, in the three packet logs
 * (leviathan-awakened-packet-data-1.txt, leviathan-awakened-packet-data-(incomplete-death)-2.txt and
 * leviathan-normal-packet-data-1.txt) and in every stun of the third-party recordings (2026-11-25 to 2026-12-01).
 */
export const LEVIATHAN_STUN_CAST_SPLATS: readonly { source: string; stunningCasts: number; splats: number }[] = [
  { source: 'P1', stunningCasts: 12, splats: 0 },
  { source: 'P2', stunningCasts: 2, splats: 0 },
  { source: 'N', stunningCasts: 1, splats: 0 },
  { source: 'recordings', stunningCasts: 151, splats: 0 },
];

/**
 * The climb onto the platform up the west handholds: the player's tile on the tick of the climbing animation (828) and on
 * the next, where the climb lands. In leviathan-awakened-packet-data-1.txt (animation on 6598, the move on 6599) and in
 * every third-party recording that shows the climb (2026-11-25 to 2026-12-01, both modes).
 */
export const LEVIATHAN_CLIMBS: readonly { source: string; tick: number; from: Coordinate; to: Coordinate }[] = [
  { source: 'P1', tick: 6598, from: [21, 32], to: [23, 32] },
  { source: '2026-11-25 12:57', tick: 67, from: [21, 32], to: [23, 32] },
  { source: '2026-11-25 13:07', tick: 9, from: [21, 32], to: [23, 32] },
  { source: '2026-11-25 15:21', tick: 9, from: [21, 32], to: [23, 32] },
  { source: '2026-11-25 16:32', tick: 27, from: [21, 32], to: [23, 32] },
  { source: '2026-11-26 15:16', tick: 7, from: [21, 32], to: [23, 32] },
  { source: '2026-11-26 15:46', tick: 8, from: [21, 32], to: [23, 32] },
  { source: '2026-11-26 21:05', tick: 19, from: [21, 32], to: [23, 32] },
  { source: '2026-12-01 20:16', tick: 8, from: [21, 32], to: [23, 32] },
  { source: '2026-12-01 22:07', tick: 722, from: [21, 32], to: [23, 32] },
];

/**
 * The one recorded tick on which the tornado's step towards the player's tile as the tick began would have left the
 * platform and pool for the lake: leviathan-awakened-packet-data-1.txt tick 6967, the step (23, 38) → (22, 37). It held
 * its tile. In the 1,875 tornado moves of both Awakened packet logs (263 and 114) and five Awakened recordings
 * (2026-11-25 and 2026-11-26, 1,498), every move matched the step rule and none entered the lake, though 1,101 went onto
 * the pool or its rim.
 */
export const LEVIATHAN_TORNADO_EDGE_HOLD: { source: string; tick: number; tornado: Coordinate; player: Coordinate } = {
  source: 'P1',
  tick: 6967,
  tornado: [23, 38],
  player: [22, 36],
};

/**
 * Ranged hits on the normal-mode Leviathan started inside the pathfinder's area, in 68 third-party normal-mode
 * recordings (2026-11-26 to 2026-12-01): one player's blowpipe shots with a max hit of 27 (26 max-hit splats of
 * 27 among all its shots, none higher, 24 of them in these counts), away from stuns, specials and the kill. `counts[d]` is how many hit `d`. None missed and none was
 * under 7; the area's 20% minimum is 5.
 */
export const LEVIATHAN_NORMAL_AREA_RANGED_HITS: { maxHit: number; counts: readonly number[] } = {
  maxHit: 27,
  counts: [0, 0, 0, 0, 0, 0, 0, 6, 5, 9, 3, 9, 17, 13, 10, 17, 19, 18, 24, 28, 30, 25, 28, 40, 38, 31, 40, 24],
};

/**
 * When it acted again after a stun whose wound attack came on the late tick, or that went unbroken. By the stun's chat
 * tick S: `due`, the tick its next action was due as the stun took hold (from its volley timing up to then: an orb's
 * cadence, or the volley after a roar or a special); `woundLaunch`, the wound attack's launch; `nextOrb`, the first orb
 * after the stun; each relative to S, null for none. Every late-tick wound attack in six Awakened recordings
 * (2026-11-25 and 2026-11-26) and every unbroken stun with its due action known (R2, relative ticks; 2026-11-26 15:46).
 * No orb came between the stun and the wound hit in any of the seven late cases.
 */
export const LEVIATHAN_STUN_RESUMES: readonly {
  source: string;
  stunTick: number;
  due: number;
  woundLaunch: number | null;
  nextOrb: number | null;
}[] = [
  { source: '2026-11-25 12:57', stunTick: 171, due: 0, woundLaunch: 9, nextOrb: null },
  { source: '2026-11-25 12:57', stunTick: 262, due: 1, woundLaunch: 9, nextOrb: null },
  { source: '2026-11-25 13:07', stunTick: 166, due: 0, woundLaunch: 9, nextOrb: null },
  { source: '2026-11-25 13:07', stunTick: 258, due: 0, woundLaunch: 9, nextOrb: null },
  { source: '2026-11-25 15:21', stunTick: 264, due: 0, woundLaunch: 9, nextOrb: null },
  { source: '2026-11-25 15:21', stunTick: 587, due: 0, woundLaunch: 9, nextOrb: null },
  { source: '2026-11-26 15:46', stunTick: 71, due: 0, woundLaunch: 9, nextOrb: null },
  { source: 'R2', stunTick: 447, due: 1, woundLaunch: null, nextOrb: 9 },
  { source: 'R2', stunTick: 474, due: 1, woundLaunch: null, nextOrb: 10 },
  { source: '2026-11-26 15:46', stunTick: 51, due: 2, woundLaunch: null, nextOrb: 10 },
];

/**
 * The one recorded tornado contact on its spawn tick (2026-11-25 16:32): it spawned on `tile` on `spawnTick` as the
 * player moved from `playerFrom` onto that tile, ending the tick there; the hit of `hit` landed on `hitTick` with
 * graphic 2507 on the player, and the tornado stood on its tile through `stillThrough`, stepping again the tick after.
 */
export const LEVIATHAN_TORNADO_SPAWN_CONTACT: {
  spawnTick: number;
  tile: Coordinate;
  playerFrom: Coordinate;
  hitTick: number;
  hit: number;
  stillThrough: number;
} = { spawnTick: 390, tile: [36, 46], playerFrom: [38, 46], hitTick: 391, hit: 47, stillThrough: 397 };
