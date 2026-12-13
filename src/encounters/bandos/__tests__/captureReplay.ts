/**
 * Replays a kill of capture K12 through the simulator and lays both out tick by tick, for
 * `captureReplay.test.ts` and the comparison `scripts/bandos-trace.mts` writes.
 *
 * A replay is given what the game could not have derived from the player's clicks: the tile Graardor
 * appeared on, the sergeants' place in their five-tick cycle, the style of each of Graardor's attacks,
 * and the direction of every step an NPC took off the player (the game's random draw). Everything
 * compared is the simulator's own.
 */
import { SERGEANT_NAMES, type SergeantName } from '../../../npcs/bandos/constants';
import { ConstrainedDecisions } from '../../../test/capture/constrainedRandom';
import type { Coordinate } from '../../../types/simulation';
import { GRAARDOR_ACTOR_ID, sergeantActorId } from '../BandosEncounter';
import { GRAARDOR_APPEARANCE_OFFSETS, GRAARDOR_SPAWN, SERGEANT_SPAWNS } from '../constants';
import { BANDOS_APPEARANCE_KEY } from '../controls';
import { attack, clickObject, startTraceRun, type TraceInput, type TraceRow, walk } from '../trace';
import type { CapturedKill } from './fixtures/bandosCaptureK12';

/** One tick of a kill, in the form both the capture and the simulator are compared in. */
export interface KillTick {
  readonly tick: number;
  /** South-west tile of Graardor's four by four. */
  readonly graardor: Coordinate | null;
  /** Null before the sergeants are added. */
  readonly sergeants: Readonly<Record<SergeantName, Coordinate | null>>;
  /** Attacks started this tick, in turn order: `graardor:melee`, `graardor:slam`, or a sergeant's name. */
  readonly attacks: readonly string[];
  /** The bow's shot at Graardor this tick: `<x>,<y>+<ticks to the hitsplat>` from the player's tile. */
  readonly shot: string | null;
}

/** A number pad's digits as steps: 8 is north. */
const STEPS: Readonly<Record<string, Coordinate>> = {
  1: [-1, -1],
  2: [0, -1],
  3: [1, -1],
  4: [-1, 0],
  5: [0, 0],
  6: [1, 0],
  7: [-1, 1],
  8: [0, 1],
  9: [1, 1],
};

const words = (text: string): string[] => (text === '' ? [] : text.split(' '));

function stepOf(digit: string): Coordinate {
  const step = STEPS[digit];
  if (!step) throw new Error(`Not a step: ${digit}`);
  return step;
}

/** The tile on each tick from `fromTick`, following the fixture's one digit a tick. */
function tilesAlong(start: Coordinate, path: string, fromTick: number): Map<number, Coordinate> {
  const tiles = new Map<number, Coordinate>([[fromTick, start]]);
  let [x, y] = start;
  [...path.replaceAll(' ', '')].forEach((digit, index) => {
    const [stepX, stepY] = stepOf(digit);
    x += stepX;
    y += stepY;
    tiles.set(fromTick + 1 + index, [x, y]);
  });
  return tiles;
}

export function graardorAttacksOf(kill: CapturedKill): { tick: number; style: 'melee' | 'slam' }[] {
  return words(kill.graardorAttacks).map((word) => ({
    tick: Number(word.slice(0, -1)),
    style: word.endsWith('s') ? 'slam' : 'melee',
  }));
}

/** The kill as the capture has it, T0 to the tick of the killing hitsplat. */
export function capturedTicks(kill: CapturedKill): KillTick[] {
  const [offsetX, offsetY] = GRAARDOR_APPEARANCE_OFFSETS[kill.appearance];
  const graardor = tilesAlong([GRAARDOR_SPAWN[0] + offsetX, GRAARDOR_SPAWN[1] + offsetY], kill.graardor, 0);
  const strongstack = tilesAlong(SERGEANT_SPAWNS.strongstack, kill.strongstack, kill.sergeantsAppear);
  const steelwill = tilesAlong(SERGEANT_SPAWNS.steelwill, kill.steelwill, kill.sergeantsAppear);
  const graardorAttacks = new Map(graardorAttacksOf(kill).map(({ tick, style }) => [tick, `graardor:${style}`]));
  const sergeantAttacks: Record<SergeantName, Set<number>> = {
    strongstack: new Set(words(kill.strongstackAttacks).map(Number)),
    steelwill: new Set(words(kill.steelwillAttacks).map(Number)),
    grimspike: new Set(words(kill.grimspikeAttacks).map(Number)),
  };
  const shots = new Map(
    words(kill.shots).map((shot) => {
      const [tick, from] = shot.split('@');
      return [Number(tick), from ?? ''] as const;
    }),
  );
  return Array.from({ length: kill.killTick + 1 }, (_, tick) => {
    const added = tick >= kill.sergeantsAppear;
    return {
      tick,
      graardor: graardor.get(tick) ?? null,
      sergeants: {
        strongstack: added ? (strongstack.get(tick) ?? null) : null,
        steelwill: added ? (steelwill.get(tick) ?? null) : null,
        // Grimspike never moves.
        grimspike: added ? SERGEANT_SPAWNS.grimspike : null,
      },
      attacks: [
        ...(graardorAttacks.has(tick) ? [graardorAttacks.get(tick) ?? ''] : []),
        ...SERGEANT_NAMES.filter((sergeant) => sergeantAttacks[sergeant].has(tick)),
      ],
      shot: shots.get(tick) ?? null,
    };
  });
}

/** The same layout from the simulator's rows. */
export function simulatedTicks(rows: readonly TraceRow[]): KillTick[] {
  return rows.map((row) => ({
    tick: row.tick,
    graardor: row.bossAnchor,
    sergeants: row.sergeantTiles,
    attacks: [
      ...row.launches.filter(({ source }) => source === 'graardor').map(({ style }) => `graardor:${style}`),
      ...SERGEANT_NAMES.filter((sergeant) => row.launches.some(({ source }) => source === sergeant)),
    ],
    shot:
      row.playerShot?.target === GRAARDOR_ACTOR_ID
        ? `${row.playerTile.join(',')}+${row.playerShot.impactTick - row.tick}`
        : null,
  }));
}

function inputsOf(kill: CapturedKill): Map<number, TraceInput[]> {
  const inputs = new Map<number, TraceInput[]>();
  for (const click of words(kill.clicks)) {
    const match = /^(\d+)([gadw])(?:(\d+),(\d+))?$/.exec(click);
    if (!match) throw new Error(`Not a click: ${click}`);
    const [, tick, what, x, y] = match;
    const input =
      what === 'g'
        ? attack()
        : what === 'a'
          ? clickObject('altar')
          : what === 'd'
            ? clickObject('door')
            : walk(Number(x), Number(y));
    inputs.set(Number(tick), [...(inputs.get(Number(tick)) ?? []), input]);
  }
  return inputs;
}

const STEPPERS: Readonly<Record<string, string>> = {
  G: GRAARDOR_ACTOR_ID,
  S: sergeantActorId('strongstack'),
  W: sergeantActorId('steelwill'),
};

/**
 * Runs the kill's clicks through the simulator. `ledger` records the forced steps: one left unused
 * is a step the capture shows and the simulator's NPC did not take, and a violation is a direction
 * the simulator's rules did not allow there.
 */
export function replayCapturedKill(kill: CapturedKill, seed = 1) {
  const ledger = new ConstrainedDecisions();
  const run = startTraceRun({
    name: `k12-${kill.captureTick}`,
    seed,
    options: {
      sergeantSpawnOffsetTicks: kill.sergeantsAppear,
      graardorStyles: graardorAttacksOf(kill).map(({ style }) => style),
    },
    mechanics: { [BANDOS_APPEARANCE_KEY]: kill.appearance },
    combatDecisions: (next) => ledger.wrap('combat', next),
  });
  const t0 = run.encounter.bossSpawnTick;
  for (const step of words(kill.steps)) {
    const match = /^(\d+)([GSW])(\d)$/.exec(step);
    if (!match) throw new Error(`Not a step: ${step}`);
    const [, tick, who, digit] = match;
    const [stepX, stepY] = stepOf(digit ?? '');
    ledger.add({
      site: 'npc.movement.overlap_escape',
      tick: t0 + Number(tick),
      actorId: STEPPERS[who ?? ''],
      outcome: {
        kind: 'choose',
        label: digit ?? '',
        matches: (value) => Array.isArray(value) && value[0] === stepX && value[1] === stepY,
      },
      evidence: `K12 tick ${kill.captureTick + Number(tick)}`,
    });
  }

  // The player's prayers are not replayed: nothing compared depends on them.
  while (run.nextTick() < 0) run.step();
  const inputs = inputsOf(kill);
  const rows: TraceRow[] = [];
  for (let tick = 0; tick <= kill.killTick; tick++) {
    rows.push(run.step(inputs.get(tick) ?? []));
    // The simulator rolls its own damage: he is kept alive to the captured kill tick.
    const boss = run.world.getNpc(GRAARDOR_ACTOR_ID);
    if (boss) boss.vitals.hp = boss.vitals.maxHp;
  }
  return { rows, ledger, simulated: simulatedTicks(rows), captured: capturedTicks(kill) };
}
