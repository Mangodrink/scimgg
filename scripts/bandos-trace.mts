/**
 * Writes the General Graardor tick traces: every scripted run the tests pin, one row per tick, as
 * CSV and JSON, with each run's first divergence from the clean lap and the clean lap's comparison
 * against the reference facts; and the replay of capture K12's 11 kills, the simulator beside the
 * capture on every tick.
 *
 * Usage: npx tsx scripts/bandos-trace.mts <output-directory>
 *
 * Needs no cache and no browser: the runs are the engine's, driven through the same input queue the
 * client uses (`src/encounters/bandos/trace.ts`). The output is generated; keep it out of git.
 *
 * Every tile is a region-local tile of map square 44_83 on plane 2 (world tile minus (2816, 5312)).
 * Ticks are relative to T0, the tick General Graardor appears. A value the simulation does not
 * have reads `unknown`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  capturedTicks,
  type KillTick,
  replayCapturedKill,
  simulatedTicks,
} from '../src/encounters/bandos/__tests__/captureReplay';
import { CAPTURE_K12 } from '../src/encounters/bandos/__tests__/fixtures/bandosCaptureK12';
import {
  BOSS_HOLDS,
  CLEAN_LAP_PLAYER_TILES,
  CLEAN_LAP_SHOTS,
  REFERENCE_SERGEANT_SPAWN_OFFSET_TICKS,
  ROOM_SPAWNS,
} from '../src/encounters/bandos/__tests__/fixtures/bandosReference';
import {
  CLEAN_LAP,
  DOOR_CLICKS_SOUTHBOUND,
  EATING_AT_CROSSING,
  FLOOR_CLICK_AT_CROSSING,
  recovery,
  SKIPPED_TURNAROUND_SHOT,
} from '../src/encounters/bandos/__tests__/fixtures/bandosScenarios';
import { firstDivergence, runTrace, type TraceResult, type TraceRow, traceToCsv } from '../src/encounters/bandos/trace';
import { SERGEANT_NAMES } from '../src/npcs/bandos/constants';

const output = process.argv[2];
if (!output) throw new Error('Usage: bandos-trace.mts <output-directory>');
const directory = resolve(output);
await mkdir(directory, { recursive: true });

/** A recovery's boss attack is forced on T3: the first tick he is in reach of a player who never shot. */
const RECOVERY_ATTACK_TICK = 3;
const scenarios = [
  { scenario: CLEAN_LAP, comparedWith: null },
  { scenario: DOOR_CLICKS_SOUTHBOUND, comparedWith: CLEAN_LAP.name },
  { scenario: SKIPPED_TURNAROUND_SHOT, comparedWith: CLEAN_LAP.name },
  { scenario: FLOOR_CLICK_AT_CROSSING, comparedWith: CLEAN_LAP.name },
  { scenario: EATING_AT_CROSSING, comparedWith: CLEAN_LAP.name },
  { scenario: recovery('melee', 0, RECOVERY_ATTACK_TICK), comparedWith: null },
  { scenario: recovery('slam', 0, RECOVERY_ATTACK_TICK), comparedWith: null },
  { scenario: recovery('slam', 2, RECOVERY_ATTACK_TICK), comparedWith: 'recovery-slam' },
];

const results = new Map<string, TraceResult>();
for (const { scenario } of scenarios) results.set(scenario.name, runTrace(scenario));
const rowsOf = (name: string): readonly TraceRow[] => results.get(name)?.rows ?? [];
const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

interface Comparison {
  readonly fact: string;
  /** Where the reference value comes from (docs/encounters/bandos-facts-spec.md). */
  readonly evidence: 'packet' | 'video' | 'wiki' | 'derived';
  /**
   * `outcome`: the simulator produces this from its rules, so agreement is a result. `input`: the
   * simulator is given the reference value (a spawn tile, a delay), so agreement is by construction
   * and says nothing about the game.
   */
  readonly basis: 'outcome' | 'input';
  readonly agrees: boolean;
  readonly firstDivergentTick: number | null;
  readonly simulator: unknown;
  readonly reference: unknown;
  readonly disposition: string;
}

/** The clean lap against each reference fact: what agrees, and for a mismatch the first tick and what is done about it. */
function compareCleanLap(): Comparison[] {
  const rows = rowsOf(CLEAN_LAP.name).filter((row) => row.tick >= 0 && row.tick <= 25);
  const at = (tick: number): TraceRow | undefined => rows.find((row) => row.tick === tick);
  const comparisons: Comparison[] = [];
  const add = (
    fact: string,
    evidence: Comparison['evidence'],
    simulator: unknown,
    reference: unknown,
    firstDivergentTick: number | null,
    mismatchDisposition: string,
    basis: Comparison['basis'] = 'outcome',
  ) => {
    const agrees = firstDivergentTick === null && same(simulator, reference);
    comparisons.push({
      fact,
      evidence,
      basis,
      agrees,
      firstDivergentTick: agrees ? null : firstDivergentTick,
      simulator,
      reference,
      disposition: agrees
        ? basis === 'input'
          ? 'agrees by construction: the simulator is given this value'
          : 'agrees'
        : mismatchDisposition,
    });
  };

  const shots = rows.filter((row) => row.playerShot !== null).map((row) => ({ tick: row.tick, tile: row.playerTile }));
  const referenceShots = CLEAN_LAP_SHOTS.map(({ tick, tile }) => ({ tick, tile }));
  const firstShotMismatch = referenceShots.find((shot, index) => !same(shot, shots[index]))?.tick ?? null;
  add(
    'Player shots, tick and tile, T0 to T25',
    'packet',
    shots,
    referenceShots,
    firstShotMismatch ?? (shots.length === referenceShots.length ? null : 25),
    'open: do not adjust the simulator to fit; compare against K12 and the footage tick by tick',
  );

  const tiles = rows.map((row) => row.playerTile);
  const firstTileMismatch = CLEAN_LAP_PLAYER_TILES.findIndex((tile, tick) => !same(tile, tiles[tick]));
  add(
    'Player tile at the end of every tick, T0 to T25',
    'packet',
    tiles,
    CLEAN_LAP_PLAYER_TILES,
    firstTileMismatch === -1 ? null : firstTileMismatch,
    "open: the reference column is the tiles of K12's clean kills",
  );

  const bossAttacks = rows.flatMap((row) => row.launches.filter((launch) => launch.source === 'graardor'));
  add(
    'No General Graardor attack across the lap',
    'packet',
    bossAttacks.map((attack) => attack.launchTick),
    [],
    bossAttacks[0]?.launchTick ?? null,
    'open: a boss attack in a clean lap is a defect or an unmodelled rule',
  );

  const holds = rows.filter((row) => row.bossHeld).map((row) => ({ tick: row.tick, anchor: row.bossAnchor }));
  const heldAnchors = [...new Set(holds.map((hold) => JSON.stringify(hold.anchor)))].map((anchor) =>
    JSON.parse(anchor),
  );
  add(
    'Boss south-west anchor where he holds during the two crossings',
    'packet',
    heldAnchors,
    BOSS_HOLDS,
    holds.find((hold) => !BOSS_HOLDS.some((anchor) => same(anchor, hold.anchor)))?.tick ?? null,
    'open: compare the whole footprint against K12',
  );

  add(
    'General Graardor spawn tile on T0',
    'packet',
    at(0)?.bossAnchor ?? null,
    ROOM_SPAWNS.graardor,
    null,
    'open',
    'input',
  );
  const sergeantTick =
    rows.find((row) => SERGEANT_NAMES.every((name) => row.sergeantTiles[name] !== null))?.tick ?? null;
  add(
    'Sergeants appear this many ticks after the boss',
    'packet',
    sergeantTick,
    REFERENCE_SERGEANT_SPAWN_OFFSET_TICKS,
    null,
    'configurable: BandosEncounterOptions.sergeantSpawnOffsetTicks',
    'input',
  );
  for (const name of SERGEANT_NAMES) {
    add(
      `${name} tile on the tick the sergeants appear`,
      'packet',
      sergeantTick === null ? null : (at(sergeantTick)?.sergeantTiles[name] ?? null),
      ROOM_SPAWNS[name],
      null,
      'open',
      'input',
    );
  }

  // The same 26 ticks against K12's first respawn kill, which opens as the clean lap does: Graardor on
  // his spawn tile, the sergeants four ticks after him, a shot on T1.
  const [firstKill] = CAPTURE_K12.replays;
  const captured = capturedTicks(firstKill).slice(0, 26);
  const simulated = simulatedTicks(rows);
  const against = (
    fact: string,
    pick: (tick: KillTick) => unknown,
    lastTick: number,
    mismatchDisposition: string,
    basis: Comparison['basis'] = 'outcome',
  ) => {
    const ours = simulated.filter(({ tick }) => tick <= lastTick).map(pick);
    const theirs = captured.filter(({ tick }) => tick <= lastTick).map(pick);
    const first = theirs.findIndex((value, tick) => !same(value, ours[tick]));
    add(fact, 'packet', ours, theirs, first === -1 ? null : first, mismatchDisposition, basis);
  };
  against(
    "K12 first kill: the bow's shots at Graardor, tile and ticks to the hitsplat, every tick T0 to T25",
    ({ shot }) => shot,
    25,
    'a defect: the capture is the reference',
  );
  against(
    "K12 first kill: Graardor's south-west tile on every tick, T0 to T25",
    ({ graardor }) => graardor,
    25,
    'a defect: the capture is the reference',
  );
  against(
    'K12 first kill: no attack from Graardor, T0 to T25',
    ({ attacks }) => attacks.filter((attack) => attack.startsWith('graardor')),
    25,
    'a defect: the capture is the reference',
  );
  against(
    "K12 first kill: Strongstack's and Grimspike's tiles on every tick, T0 to T25",
    ({ sergeants }) => [sergeants.strongstack, sergeants.grimspike],
    25,
    'a defect: the capture is the reference',
  );
  against(
    "K12 first kill: Steelwill's tile on every tick, T0 to T19",
    ({ sergeants }) => sergeants.steelwill,
    19,
    'a defect: the capture is the reference',
  );
  against(
    "K12 first kill: Steelwill's tile, T0 to T25 (on T20 he steps off the player in a direction the game draws)",
    ({ sergeants }) => sergeants.steelwill,
    25,
    'expected: a seeded draw. The K12 replay, which is given the captured direction, agrees on every tick',
  );
  against(
    'K12 first kill: the ticks each sergeant starts an attack, T0 to T25',
    ({ attacks }) => attacks.filter((attack) => !attack.startsWith('graardor')),
    25,
    'a defect: the capture is the reference',
  );
  return comparisons;
}

/** Capture K12's 11 kills replayed: the simulator beside the capture on every tick. */
function replayK12() {
  const cell = (value: unknown): string =>
    value === null ? 'unknown' : Array.isArray(value) ? value.join(' ') : String(value);
  const tile = (value: readonly number[] | null): string => (value === null ? 'unknown' : value.join(','));
  const header = [
    'kill_capture_tick_of_T0',
    'tick',
    'capture_tick',
    'agrees',
    ...['graardor', 'strongstack', 'steelwill', 'grimspike', 'attacks', 'shot'].flatMap((field) => [
      `${field}_simulator`,
      `${field}_capture`,
    ]),
  ];
  const lines = [header.join(',')];
  const kills = CAPTURE_K12.replays.map((kill) => {
    const { simulated, captured, ledger } = replayCapturedKill(kill);
    let firstDivergentTick: number | null = null;
    captured.forEach((theirs, tick) => {
      const ours = simulated[tick];
      const agrees = same(ours, theirs);
      if (!agrees && firstDivergentTick === null) firstDivergentTick = tick;
      lines.push(
        [
          kill.captureTick,
          tick,
          kill.captureTick + tick,
          agrees,
          tile(ours?.graardor ?? null),
          tile(theirs.graardor),
          ...SERGEANT_NAMES.flatMap((name) => [tile(ours?.sergeants[name] ?? null), tile(theirs.sergeants[name])]),
          cell(ours?.attacks ?? null),
          cell(theirs.attacks),
          ours?.shot ?? '',
          theirs.shot ?? '',
        ]
          .map((value) => `"${String(value)}"`)
          .join(','),
      );
    });
    return {
      captureTickOfT0: kill.captureTick,
      appearance: kill.appearance,
      sergeantsAppearTicksAfterGraardor: kill.sergeantsAppear,
      ticksCompared: captured.length,
      firstDivergentTick,
      graardorAttacks: kill.graardorAttacks,
      forcedSteps: kill.steps.split(' ').filter((step) => step !== '').length,
      forcedStepsNotTaken: ledger.unused().length,
      forcedStepsTheRulesDisallow: ledger.violations().length,
    };
  });
  return { csv: `${lines.join('\n')}\n`, kills };
}
const k12 = replayK12();

/** What a run's first divergence from its reference run is, and how the run ends. */
function describeDivergence(name: string, comparedWith: string) {
  const divergence = firstDivergence(rowsOf(comparedWith), rowsOf(name));
  const bossAttacks = rowsOf(name)
    .flatMap((row) => row.launches.filter((launch) => launch.source === 'graardor'))
    .map((attack) => ({ tick: attack.launchTick, style: attack.style, impactTick: attack.impactTick }));
  const referenceShots = rowsOf(comparedWith)
    .filter((row) => row.playerShot)
    .map((row) => row.tick);
  const shots = rowsOf(name)
    .filter((row) => row.playerShot)
    .map((row) => row.tick);
  return {
    comparedWith,
    firstDivergentTick: divergence?.tick ?? null,
    divergentFields: divergence?.fields ?? [],
    bossAttacks,
    /** Shots the reference run fires that this run does not, and the reverse. */
    shotsMissing: referenceShots.filter((tick) => !shots.includes(tick)),
    shotsExtra: shots.filter((tick) => !referenceShots.includes(tick)),
  };
}

const summary = {
  generatedBy: 'scripts/bandos-trace.mts',
  note:
    'Simulator regression output, not an observation of the game. Each run is the engine driven through its ' +
    'input queue with the listed inputs; nothing in a run row is taken from footage or a capture. The reference ' +
    'values it is compared with are named by evidence class; `packet` is capture K12 (docs/encounters/bandos-facts-spec.md).',
  coordinates: results.get(CLEAN_LAP.name)?.meta,
  tickZero:
    'T0 is the tick General Graardor appears and can first be clicked. An input listed on T was clicked during T - 1 and applied on T.',
  unknown: 'A null in JSON or `unknown` in CSV: the simulation has no value (an NPC not yet in the room).',
  cleanLapAgainstReference: compareCleanLap(),
  k12Replay: {
    note:
      'Capture K12, 11 respawn kills, T0 to the tick of the killing hitsplat. Each replay is the engine driven by ' +
      "the kill's captured clicks (floor clicks inferred) and given the tile Graardor appeared on, the sergeants' " +
      'tick, the style of each of his attacks and the direction of each step an NPC took off the player. Compared ' +
      'on every tick: where Graardor and each sergeant stand, which attacks start, and the shot at Graardor. ' +
      'Row by row in bandos-k12-comparison.csv.',
    ticksCompared: k12.kills.reduce((ticks, kill) => ticks + kill.ticksCompared, 0),
    killsAgreeingOnEveryTick: k12.kills.filter((kill) => kill.firstDivergentTick === null).length,
    kills: k12.kills,
  },
  runs: scenarios.map(({ scenario, comparedWith }) => ({
    name: scenario.name,
    seed: scenario.seed,
    options: scenario.options ?? {},
    inputs: scenario.inputs,
    divergence: comparedWith ? describeDivergence(scenario.name, comparedWith) : null,
    bossAttacks: rowsOf(scenario.name)
      .flatMap((row) => row.launches.filter((launch) => launch.source === 'graardor'))
      .map((attack) => ({ tick: attack.launchTick, style: attack.style, impactTick: attack.impactTick })),
    rows: rowsOf(scenario.name),
  })),
};

const all = [...results.values()];
const cleanLapOnly: TraceResult[] = all
  .filter(({ scenario }) => scenario.name === CLEAN_LAP.name)
  .map((result) => ({ ...result, rows: result.rows.filter((row) => row.tick >= 0 && row.tick <= 25) }));
await writeFile(resolve(directory, 'bandos-trace.csv'), traceToCsv(all));
await writeFile(resolve(directory, 'bandos-clean-lap-T0-T25.csv'), traceToCsv(cleanLapOnly));
await writeFile(resolve(directory, 'bandos-trace.json'), `${JSON.stringify(summary, null, 2)}\n`);
await writeFile(resolve(directory, 'bandos-k12-comparison.csv'), k12.csv);

for (const comparison of summary.cleanLapAgainstReference) {
  console.log(
    `${comparison.agrees ? 'agrees  ' : 'MISMATCH'} [${comparison.evidence}, ${comparison.basis}] ${comparison.fact}` +
      (comparison.agrees ? '' : ` (first divergent tick T${comparison.firstDivergentTick}; ${comparison.disposition})`),
  );
}
for (const run of summary.runs) {
  const attacks = run.bossAttacks.map((attack) => `T${attack.tick} ${attack.style}`).join(', ') || 'none';
  const divergence = run.divergence
    ? `first divergence from ${run.divergence.comparedWith}: ${run.divergence.firstDivergentTick === null ? 'none' : `T${run.divergence.firstDivergentTick} (${run.divergence.divergentFields.join(', ')})`}`
    : 'reference run';
  console.log(`${run.name}: ${run.rows.length} rows; boss attacks: ${attacks}; ${divergence}`);
}
for (const kill of k12.kills) {
  console.log(
    `K12 kill at capture tick ${kill.captureTickOfT0} (${kill.appearance}, sergeants +${kill.sergeantsAppearTicksAfterGraardor}): ` +
      `${kill.ticksCompared} ticks, ` +
      (kill.firstDivergentTick === null ? 'agrees on every tick' : `FIRST DIVERGENCE T${kill.firstDivergentTick}`) +
      `; forced steps ${kill.forcedSteps}, not taken ${kill.forcedStepsNotTaken}, disallowed ${kill.forcedStepsTheRulesDisallow}`,
  );
}
console.log(
  `Wrote bandos-trace.csv, bandos-clean-lap-T0-T25.csv, bandos-trace.json and bandos-k12-comparison.csv to ${directory}`,
);
