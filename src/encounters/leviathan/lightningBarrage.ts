import type { Coordinate } from '../../types/simulation';
import { LEVIATHAN_CENTER, ringFromCentre } from './arena';
import { drawWeighted } from './random';

/**
 * The Lightning Barrage: a beam from its centre that turns after the player, and orbs that fall on fixed tiles
 * on each tick the beam points along one of five spokes. See docs/encounters/leviathan-policy.md#lightning-barrage.
 *
 * Directions are bearings in degrees at its centre, clockwise from north: north (+y) is 0, east (+x) 90.
 */

/** Recorded (`LEVIATHAN_LIGHTNING`): the beam shows from the 7th to the 41st tick after the wound. */
const LIGHTNING_FIRST_BEAM_OFFSET = 7;
export const LIGHTNING_LAST_BEAM_OFFSET = 41;
/**
 * Recorded: R2's beams point in 20 directions, 18° apart and half a step off the cardinals (9°, 27°, …), and
 * move one step a tick or hold.
 */
export const LIGHTNING_BEAM_STEP_DEGREES = 18;
/**
 * Recorded: an orb burst comes on each tick the beam points along every fourth direction, 9°, 81°, 153°, 225° or 297°:
 * as it turns onto one, on the first beam tick and while it holds on one.
 */
const SPOKE_STEPS = 4;
/**
 * The tiles the beam lights in each of its 20 directions, nearest ring first (local tiles; the pool's and its centre's
 * included, as the graphics show them). Recorded: in 2,876 beam ticks, 245 in the Awakened packet logs
 * (leviathan-awakened-packet-data-1.txt and leviathan-awakened-packet-data-(incomplete-death)-2.txt) and 2,631 in 46
 * third-party recordings (2026-11-25 to 2026-12-01), each direction lit exactly the same tiles every time, the 709
 * burst ticks included, from 59 to 387 ticks a direction. Some directions skip their innermost tiles (9° starts on
 * the second ring out).
 */
const BEAM_TILES: Readonly<Record<number, string>> = {
  9: '33,38 33,39 33,40 34,40 33,41 34,41 33,42 34,42 33,43 34,43 35,43 33,44 34,44 35,44 33,45 34,45 35,45 35,46',
  27: '33,36 34,38 34,39 35,39 35,40 35,41 36,41 35,42 36,42 37,42 36,43 37,43 38,43 36,44 37,44 38,44 36,45 37,45 38,45 39,45 36,46 37,46 38,46 39,46 40,46 36,47 37,47 38,47',
  45: '33,36 34,37 35,38 36,39 36,40 37,39 37,40 37,41 38,40 38,41 38,42 39,41 39,42 39,43 40,42 40,43 39,44 40,44 41,42 41,43 41,44 40,45 41,45 42,43 42,44 42,45',
  63: '33,36 35,37 36,37 36,38 37,38 38,38 38,39 39,38 39,39 39,40 40,39 40,40 40,41 41,39 41,40 41,41 42,39 42,40 42,41 42,42 43,39 43,40',
  81: '33,36 34,36 35,36 36,36 37,36 37,37 38,36 38,37 39,36 39,37 40,36 40,37 40,38 41,36 41,37 41,38 42,36 42,37 42,38 43,37 43,38 44,37',
  99: '34,36 35,36 36,36 37,35 37,36 38,35 38,36 39,35 39,36 40,34 40,35 40,36 41,34 41,35 41,36 42,34 42,35 42,36 43,34 43,35 43,36 44,34 44,35 44,36',
  117: '35,35 36,34 36,35 37,34 38,33 38,34 39,32 39,33 39,34 40,31 40,32 40,33 41,31 41,32 41,33 42,30 42,31 42,32 42,33 43,33 44,33',
  135: '33,36 34,35 35,34 36,33 36,32 37,32 37,33 37,31 38,31 38,32 38,30 39,30 39,31 39,29 40,29 40,30 39,28 40,28 41,28 41,29 41,30 40,27 41,27 42,27 42,28 42,29',
  153: '33,36 34,34 34,33 35,33 35,32 35,31 36,31 35,30 36,30 37,30 36,29 37,29 38,29 36,28 37,28 38,28 36,27 37,27 38,27 39,27',
  171: '33,36 33,35 33,34 33,33 33,32 34,32 33,31 34,31 33,30 34,30 33,29 34,29 35,29 33,28 34,28 35,28 33,27 34,27 35,27',
  189: '33,36 33,35 33,34 33,33 32,32 33,32 32,31 33,31 32,30 33,30 31,29 32,29 33,29 31,28 32,28 33,28 31,27 32,27 33,27 31,26 32,26 33,26',
  207: '33,36 32,34 31,33 32,33 31,32 30,31 31,31 29,30 30,30 31,30 28,29 29,29 30,29 28,28 29,28 30,28 27,27 28,27 29,27 30,27 28,26 29,26 30,26',
  225: '33,36 32,35 31,34 30,33 29,32 29,33 30,32 28,31 28,32 29,31 27,30 27,31 28,30 26,29 26,30 27,29 25,28 25,29 25,30 26,28 27,28 24,27 24,28 24,29 25,27 26,27',
  243: '33,36 31,35 30,34 30,35 29,34 28,33 28,34 27,32 27,33 27,34 26,31 26,32 26,33 25,31 25,32 25,33 24,30 24,31 24,32 24,33 23,31 23,32',
  261: '33,36 32,36 31,36 30,36 29,35 29,36 28,35 28,36 27,35 27,36 26,34 26,35 26,36 25,34 25,35 25,36 24,34 24,35 24,36 23,33 23,34 23,35 22,34 22,35',
  279: '33,36 32,36 31,36 30,36 29,36 29,37 28,36 28,37 27,36 27,37 26,36 26,37 26,38 25,36 25,37 25,38 24,36 24,37 24,38 23,36 23,37 23,38 22,36',
  297: '33,36 31,37 30,37 30,38 29,38 28,38 28,39 27,38 27,39 27,40 26,39 26,40 26,41 25,39 25,40 25,41 24,39 24,40 24,41 24,42 23,39 23,40 23,41',
  315: '33,36 32,37 31,38 30,39 29,39 29,40 30,40 28,40 28,41 29,41 27,41 27,42 28,42 26,42 26,43 27,43 25,42 25,43 25,44 26,44 27,44 24,43 24,44 24,45 25,45 26,45',
  333: '33,36 32,38 31,39 32,39 31,40 30,41 31,41 29,42 30,42 31,42 28,43 29,43 30,43 28,44 29,44 30,44 27,45 28,45 29,45 30,45 27,46 28,46 29,46',
  351: '33,36 33,37 33,38 33,39 32,40 33,40 32,41 33,41 32,42 33,42 31,43 32,43 33,43 31,44 32,44 33,44 31,45 32,45 33,45',
};
/** Recorded: each beam graphic starts 2 cycles later per ring out from its centre. */
const BEAM_DELAY_CYCLES_PER_RING = 2;
/**
 * A beam hit. Recorded: all 24 recorded beam hits were 18 to 22, the 19 in `LEVIATHAN_BEAM_HITS` (18 in the
 * third-party recordings, 2026-11-25 to 2026-12-01, both modes, and one in leviathan-awakened-packet-data-1.txt tick
 * 6632) and R2's five (18, 22, 22, 19 and 18); S gives "~15-20". Drawing it evenly from that range is Fitted.
 */
export const LIGHTNING_BEAM_DAMAGE: readonly [number, number] = [18, 22];
/** Policy: R2's one orb hit was 11; S gives the orbs "a similar amount of damage" to the beam (open question 13). */
export const LIGHTNING_ORB_MAX_HIT = 22;
/**
 * How many orbs a burst has: entry i is how often i + 1 were recorded. Recorded: the 709 bursts in the Awakened packet
 * logs (leviathan-awakened-packet-data-1.txt 53, leviathan-awakened-packet-data-(incomplete-death)-2.txt 7) and 46
 * third-party recordings (2026-11-25 to 2026-12-01, 649), each orb of a burst on a different tile; drawing from these
 * weights is Fitted (open question 13).
 */
export const ORB_BURST_SIZE_WEIGHTS: readonly number[] = [26, 49, 87, 98, 106, 89, 62, 52, 57, 37, 22, 13, 6, 5];
/** Recorded: every orb lands 4, 5 or 6 ticks after it launches, about as often each. */
const ORB_FLIGHT_TICKS = [4, 5, 6] as const;
/** The orb projectile as recorded in R2: packet slope, start offset and heights, from its centre. */
export const LIGHTNING_ORB_PROJECTILE = { slope: 3, startOffset: 200, startHeight: 800, endHeight: 0 } as const;

/** Recorded: the only 28 tiles R2's 234 orbs landed on, none of them a bite tile. */
export const LIGHTNING_ORB_TILES: readonly Coordinate[] = [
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
];

function normalize(bearing: number): number {
  return ((bearing % 360) + 360) % 360;
}

export function bearingTo([x, y]: Coordinate): number {
  return normalize((Math.atan2(x - LEVIATHAN_CENTER[0], y - LEVIATHAN_CENTER[1]) * 180) / Math.PI);
}

/**
 * The beam's first direction, from the bearing the Leviathan faces as it spins up (`spinFacing`): the beam direction
 * at or anticlockwise of that bearing less half a step. Recorded (11 barrages in 5 recordings, 2026-11-30 and
 * 2026-12-01): every first beam, e.g. facing 11° gave 351°, 45° gave 27° and 129° gave 117°.
 */
export function firstBeamBearing(facingBearing: number): number {
  const steps = Math.floor((facingBearing - LIGHTNING_BEAM_STEP_DEGREES) / LIGHTNING_BEAM_STEP_DEGREES);
  return normalize(LIGHTNING_BEAM_STEP_DEGREES / 2 + steps * LIGHTNING_BEAM_STEP_DEGREES);
}

/**
 * The bearing the Leviathan faces from its spin start until the beam shows: the player's tile as the spin starts.
 * Recorded: its orientation turned on the spin-start tick and held to the first beam, in all 11 barrages.
 */
const LIGHTNING_SPIN_FACING_OFFSET = 3;

/** Whether `offset` ticks after the wound it is spinning: from the spin's start to the last beam. */
function isSpinOffset(offset: number): boolean {
  return offset >= LIGHTNING_SPIN_FACING_OFFSET && offset <= LIGHTNING_LAST_BEAM_OFFSET;
}

/**
 * One tick's turn: a step towards `target`, unless it lies less than half a step away. Recorded: R2's beam held
 * twice within half a step, and stepped on the one exact half step.
 */
export function turnBeam(bearing: number, target: Coordinate): number {
  const towards = ((bearingTo(target) - bearing + 540) % 360) - 180;
  if (Math.abs(towards) < LIGHTNING_BEAM_STEP_DEGREES / 2) return bearing;
  return normalize(bearing + Math.sign(towards) * LIGHTNING_BEAM_STEP_DEGREES);
}

/** Whether `bearing` is one of the five spokes an orb burst comes on. */
export function isBeamSpoke(bearing: number): boolean {
  const step = Math.round((bearing - LIGHTNING_BEAM_STEP_DEGREES / 2) / LIGHTNING_BEAM_STEP_DEGREES);
  return ((step % SPOKE_STEPS) + SPOKE_STEPS) % SPOKE_STEPS === 0;
}

export function beamDelayCycles(tile: Coordinate): number {
  return BEAM_DELAY_CYCLES_PER_RING * ringFromCentre(tile);
}

/** The tiles the beam pointing at `bearing` lights, nearest first (`BEAM_TILES`). */
export function beamTiles(bearing: number): Coordinate[] {
  const tiles = BEAM_TILES[bearing];
  if (tiles === undefined) throw new RangeError(`No Lightning Barrage beam at ${bearing}°`);
  return tiles.split(' ').map((tile) => tile.split(',').map(Number) as [number, number]);
}

interface LightningOrb {
  readonly tile: Coordinate;
  readonly flightTicks: number;
}

/** One beam tick: where the beam points and the orbs it launches. */
interface BeamTick {
  readonly bearing: number;
  readonly tiles: readonly Coordinate[];
  readonly burst: readonly LightningOrb[];
}

/**
 * A Lightning Barrage's run state, counted in ticks after the wound that started it: the bearing it locked on as its
 * spin started, where the beam points and the player's tile it turns towards next, and the orbs in flight.
 */
export class LeviathanLightningBarrage {
  private spinFacing: number | null = null;
  private beamBearing: number | null = null;
  private beamTarget: Coordinate | null = null;
  private orbs: { readonly tile: Coordinate; readonly landTick: number }[] = [];

  /** No barrage under way: the beam stops and the orbs in flight are dropped. */
  clear(): void {
    this.spinFacing = null;
    this.beamBearing = null;
    this.beamTarget = null;
    this.orbs = [];
  }

  /**
   * Its turn `offset` ticks after the wound: as the spin starts (`LIGHTNING_SPIN_FACING_OFFSET`) it locks its facing on
   * `playerTile`, or on the first later tick of the spin if that one was skipped.
   */
  lockSpin(offset: number, playerTile: Coordinate): void {
    if (!isSpinOffset(offset)) return;
    if (offset === LIGHTNING_SPIN_FACING_OFFSET || this.spinFacing === null) this.spinFacing = bearingTo(playerTile);
  }

  /**
   * The bearing it faces `offset` ticks after the wound: the locked spin until the beam shows, then the beam's; null
   * outside the spin.
   */
  facingBearing(offset: number): number | null {
    if (!isSpinOffset(offset) || this.spinFacing === null) return null;
    return this.beamBearing ?? this.spinFacing;
  }

  /**
   * The beam `offset` ticks after the wound, on `tick`: it turns towards the player's tile of the tick before
   * (`playerTile` is this tick's, kept for the next), and a beam tick on a spoke launches an orb burst drawn from
   * `random`. Null on a tick with no beam.
   */
  beam(offset: number, tick: number, playerTile: Coordinate, random: () => number): BeamTick | null {
    if (offset < LIGHTNING_FIRST_BEAM_OFFSET - 1 || offset > LIGHTNING_LAST_BEAM_OFFSET) return null;
    const target = this.beamTarget;
    this.beamTarget = [...playerTile];
    if (offset < LIGHTNING_FIRST_BEAM_OFFSET || !target) return null;
    const previous = this.beamBearing;
    // A spin never locked (its tick skipped) starts the beam from the target instead.
    const bearing =
      previous === null ? firstBeamBearing(this.spinFacing ?? bearingTo(target)) : turnBeam(previous, target);
    this.beamBearing = bearing;
    // Every beam tick on a spoke throws a burst: the first beam tick and a hold on one too. Recorded (recordings of
    // 2026-11-25 to 2026-12-01): 13 of 13 first beam ticks on a spoke, 6 of 6 holds on one, and 690 of 698 turns onto one.
    const burst = isBeamSpoke(bearing) ? drawOrbBurst(random) : [];
    for (const { tile, flightTicks } of burst) this.orbs.push({ tile, landTick: tick + flightTicks });
    return { bearing, tiles: beamTiles(bearing), burst };
  }

  /** The tiles of the orbs landing on `tick`, which leave the flight. */
  landOrbs(tick: number): Coordinate[] {
    const landing = this.orbs.filter(({ landTick }) => landTick === tick);
    if (landing.length > 0) this.orbs = this.orbs.filter(({ landTick }) => landTick > tick);
    return landing.map(({ tile }) => tile);
  }
}

/**
 * A burst: 1 to 14 orbs (`ORB_BURST_SIZE_WEIGHTS`) on distinct orb tiles, each with its own flight. Each tile is drawn
 * evenly from the 28 recorded orb tiles: Fitted, the 4,120 recorded landings fell 131 to 161 times on each.
 */
export function drawOrbBurst(random: () => number): LightningOrb[] {
  const open = [...LIGHTNING_ORB_TILES];
  const count = 1 + drawWeighted(ORB_BURST_SIZE_WEIGHTS, random);
  const orbs: LightningOrb[] = [];
  for (let i = 0; i < count; i++) {
    const [tile] = open.splice(Math.floor(random() * open.length), 1);
    orbs.push({ tile, flightTicks: ORB_FLIGHT_TICKS[Math.floor(random() * ORB_FLIGHT_TICKS.length)] });
  }
  return orbs;
}

/**
 * Recorded: the orb's packet starts 20 cycles per tick of flight past 3 and arrives on its landing tick, and the
 * 1446 marker on the target tile starts 30 cycles per tick past 3.
 */
export function orbCycles(flightTicks: number) {
  return {
    startDelayCycles: 20 * (flightTicks - 3),
    endDelayCycles: 30 * flightTicks,
    markerDelayCycles: 30 * (flightTicks - 3),
  };
}
