import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isWaveTile } from '../../../../encounters/yamaP3/waves';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, type Performer, resolveInput, runAttempt } from '../../../driver';
import { moveFactsOf } from '../../../groundClick';
import { applicableBeat, beatAt, NOTHING_ANSWERS, respond } from '../../../guided';
import type { Sample, TakeInput, Tech, Tile } from '../../../model';
import { retainSample } from '../../../sample';
import { exampleStep, stepFrom } from '../../../stepMarks';
import { variationName, variationsOf, worldContextOf } from '../../../tech';
import mageWaves from '../mage-waves.tech';
import { WAVE_INSTRUCTION, type WavePass, waveHits, wavePassIn } from '../waveAnswers';

/**
 * The wave answers against the real engine: for a spread of ground clicks on each wave step's tell,
 * what the rule says equals what the fight then resolves, with no further input. The rule is given
 * the tiles the engine actually moved the player through, so this pins which tiles and ticks it reads;
 * projecting a click onto those tiles is the framework's helper, checked there.
 *
 * What the fight resolves is read off the engine to the wave's real end, found here by looking at
 * every tile of the arena, and never through the rule's own idea of how long to look
 * (`waveGone`, `hitBy`): a rule that stops looking early is then seen to.
 */

type WaveConfig = WavePass['config'];
/** The fight's waves with only the one at `delta`: which wave a tile belongs to, asked of the fight itself. */
const only = (config: WaveConfig, delta: number): WaveConfig => ({ ...config, deltas: [delta] });
/** Larger than the arena: the fight confines each wave to its own band of it. */
const FIELD = 64;

/** The deltas of the wave reaching `start` on `arrives`, and of those that follow it (they reach it later, within half a period). */
function wavesAt(config: WaveConfig, start: Tile, arrives: number) {
  expect(config.randomOffsets, 'the base phase: no jittered arms').toBe(false);
  const own = config.deltas.filter((delta) => isWaveTile(start[0], start[1], arrives, only(config, delta)));
  expect(own).toHaveLength(1);
  const one = only(config, own[0]);
  /** The last tick any tile of the arena is this wave's: its real end. */
  let gone = arrives;
  for (let tick = arrives + 1; tick <= arrives + 40; tick++) {
    let anywhere = false;
    for (let x = 0; x < FIELD && !anywhere; x++) {
      for (let y = 0; y < FIELD && !anywhere; y++) anywhere = isWaveTile(x, y, tick, one);
    }
    if (!anywhere) break;
    gone = tick;
  }
  const later = config.deltas.filter(
    (delta) =>
      delta !== own[0] &&
      Array.from({ length: Math.floor(config.periodTicks / 2) }, (_, ahead) => arrives + 1 + ahead).some((tick) =>
        isWaveTile(start[0], start[1], tick, only(config, delta)),
      ),
  );
  return { own: own[0], later, gone };
}

/**
 * The last tick a hit by a wave that follows is still this decision's: the step back is asked on the
 * sample of this wave's arrival, and its click moves the learner the tick after. A hit read before
 * that is one no later click avoids; from then on the later wave is the following decisions'.
 */
const laterIsOurs = (arrives: number) => arrives + 1;

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

const WAVE_PROMPT = 'Wave: step into it.';
const RETURN_PROMPT = 'Back to your tile.';

/** A wave step of the example: its section, offset and the tick of its tell. */
interface WaveStep {
  readonly sectionId: string;
  readonly offset: number;
  readonly tell: number;
  /** Where the example stands on the tell. */
  readonly from: Tile;
  readonly to: Tile;
  /** The tick before which the example's last supporting walk (back home) before this step lands. */
  readonly homeStep: number | null;
}

/** The example's wave steps in its opening and first loop, with their tells, as the example plays them. */
function waveSteps(world: Tech): WaveStep[] {
  const take = exampleTake(world);
  const found: WaveStep[] = [];
  let homeStep: number | null = null;
  const play: Performer = ({ position, spawns, nextTick, sample }) => {
    if (position === null) return [];
    return (take[position.sectionId] ?? [])
      .filter((input) => input.beforeOffset === nextTick - position.startTick)
      .flatMap((input) => {
        if (input.input.kind === 'walk' && (input.decision === undefined || input.decision === RETURN_PROMPT)) {
          homeStep = nextTick;
        }
        if (input.decision === WAVE_PROMPT && input.input.kind === 'walk' && position.cycle === 1) {
          const [x, y] = sample.state.playerPosition;
          found.push({
            sectionId: position.sectionId,
            offset: input.beforeOffset,
            tell: sample.tick,
            from: [x, y],
            to: [input.input.to[0], input.input.to[1]],
            homeStep,
          });
        }
        const resolved = resolveInput(input.input, spawns);
        return resolved === null ? [] : [resolved];
      });
  };
  runAttempt(engineFor(world), world, play);
  return found;
}

interface Played {
  readonly tell: Sample;
  readonly pass: WavePass;
  /** The player's tile as each tick's sample shows it. */
  readonly at: (tick: number) => Tile;
  /**
   * The fight hit the player, after the tell, with the wave the decision is about (or one already in
   * the arena before it) at any time until that wave had left the arena: read off the engine's own
   * damage, whatever the rule looks at. A wave that reaches the start tile later is the following
   * decisions', from the tick they can act on (`laterIsOurs`).
   */
  readonly hit: boolean;
  /** The ticks of those hits, and the last tick any tile of the arena is that wave's. */
  readonly hits: readonly number[];
  readonly gone: number;
}

/**
 * The example up to the tell on `tell`, then `click` (if any), then nothing; with `detour`, its walk
 * before `detour.at` goes to `detour.to` instead. The wave is the one reaching `start` (the example's
 * tile), the learner's own by default.
 */
function play(
  world: Tech,
  tell: number,
  click: TakeInput | null,
  options: { readonly detour?: { readonly at: number; readonly to: Tile }; readonly start?: Tile } = {},
): Played {
  const take = exampleTake(world);
  const samples = new Map<number, Sample>();
  const { detour } = options;
  const performer: Performer = ({ position, spawns, nextTick }) => {
    if (position === null) return [];
    if (nextTick === tell + 1) return click === null ? [] : [click];
    if (nextTick > tell) return [];
    if (nextTick === detour?.at) return [walk(detour.to)];
    return (take[position.sectionId] ?? [])
      .filter((input) => input.beforeOffset === nextTick - position.startTick)
      .flatMap((input) => {
        const resolved = resolveInput(input.input, spawns);
        return resolved === null ? [] : [resolved];
      });
  };
  runAttempt(engineFor(world), world, performer, ({ sample }) => {
    samples.set(sample.tick, retainSample(sample));
  });
  const shown = samples.get(tell)!;
  const from: Tile = [shown.state.playerPosition[0], shown.state.playerPosition[1]];
  const pass = wavePassIn(shown, options.start ?? from)!;
  const at = (tick: number): Tile => {
    const [x, y] = samples.get(tick)!.state.playerPosition;
    return [x, y];
  };
  const { later, gone } = wavesAt(pass.config, pass.start, pass.arrives);
  // The fight was played on to the wave's end.
  expect(Math.max(...samples.keys())).toBeGreaterThanOrEqual(gone);
  const hits = [
    ...new Set(
      [...samples.values()].flatMap((sample) =>
        sample.state.damageHistory.flatMap((entry) =>
          entry.tick > tell && entry.tick <= gone && entry.targetId === 'player' && entry.source === 'Waves'
            ? [entry.tick]
            : [],
        ),
      ),
    ),
  ]
    // A wave hits the tile the tick before left the player on: one that is only a later wave's is not
    // this decision's once a later click could have avoided it.
    .filter((tick) => {
      const [x, y] = at(tick - 1);
      if (tick <= laterIsOurs(pass.arrives)) return true;
      return !later.some((delta) => isWaveTile(x, y, tick, only(pass.config, delta)));
    })
    .sort((a, b) => a - b);
  return { tell: shown, pass, at, hit: hits.length > 0, hits, gone };
}

const walk = (to: Tile, ctrl = false): TakeInput => ({ kind: 'walk', to, ...(ctrl ? { ctrl: true as const } : {}) });

/** Every tile within two of `from`, staying put, and farther runs in each straight direction. */
function candidates(from: Tile): { readonly name: string; readonly click: TakeInput | null }[] {
  const near: { name: string; click: TakeInput | null }[] = [{ name: 'no click', click: null }];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if (dx !== 0 || dy !== 0) near.push({ name: `${dx},${dy}`, click: walk([from[0] + dx, from[1] + dy]) });
    }
  }
  for (const [dx, dy] of [
    [0, 4],
    [0, -4],
    [4, 0],
    [-4, 0],
  ] as const) {
    near.push({ name: `${dx},${dy} with Ctrl`, click: walk([from[0] + dx, from[1] + dy], true) });
  }
  return near;
}

const WORLDS = variationsOf(mageWaves);

describe('the wave rule agrees with what the fight resolves', () => {
  for (const world of WORLDS) {
    it(`${variationName(world)}`, () => {
      const steps = waveSteps(world);
      // The opening's one wave, and the loop's three.
      expect(steps.map((step) => step.sectionId)).toEqual(['opening', 'loop', 'loop', 'loop']);
      const mismatches: string[] = [];
      const seen = new Set<boolean>();
      for (const step of steps) {
        const from = play(world, step.tell, null).tell.state.playerPosition;
        for (const { name, click } of candidates([from[0], from[1]])) {
          const played = play(world, step.tell, click);
          const rule = waveHits(played.pass, { from: [from[0], from[1]], at: played.at });
          seen.add(played.hit);
          if (rule !== played.hit)
            mismatches.push(`${step.sectionId}+${step.offset} ${name}: fight ${played.hit}, rule ${rule}`);
        }
      }
      expect(mismatches).toEqual([]);
      expect([...seen].sort()).toEqual([false, true]);
    }, 120_000);
  }
});

describe('a wave step met from another tile than the example’s', () => {
  const world = WORLDS[0];
  /**
   * The loop's last wave: the example walks home from the one before just ahead of it, and the
   * detour sends the learner to another tile instead.
   */
  const step = waveSteps(world).at(-1)!;
  const STARTS: readonly Tile[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [1, 1],
    [-1, 1],
    [0, -1],
    [0, -2],
    [2, 0],
  ];

  it('is held, clear or unanswerable exactly as the fight then resolves, and its marker answers', () => {
    expect(step).toMatchObject({ sectionId: 'loop', offset: 31, homeStep: expect.any(Number) });
    const kinds: string[] = [];
    const mismatches: string[] = [];
    for (const [dx, dy] of STARTS) {
      const start: Tile = [step.from[0] + dx, step.from[1] + dy];
      const options = { detour: { at: step.homeStep!, to: start }, start: step.from };
      const still = play(world, step.tell, null, options);
      const label = `${dx},${dy}`;
      expect(still.tell.state.playerPosition, label).toEqual(start);
      const section = world.sections.find((candidate) => candidate.id === 'loop')!;
      const beat = beatAt(section.example, { sectionId: 'loop', cycle: 1, offset: step.offset, tick: step.tell });
      if (beat === null || 'unresolved' in beat) throw new Error('expected the wave step');
      const { held, skipped, clear } = applicableBeat(beat, still.tell, world.guidance, worldContextOf(world));
      const kind = held !== null ? 'held' : clear.length > 0 ? 'clear' : 'nothing answers';
      kinds.push(`${label}: ${kind}`);
      const outcomes = candidates(start).map(({ name, click }) => {
        const played = play(world, step.tell, click, options);
        const rule = waveHits(played.pass, { from: start, at: played.at });
        if (rule !== played.hit) mismatches.push(`${label} ${name}: fight ${played.hit}, rule ${rule}`);
        return { click, hit: played.hit };
      });
      if (kind === 'clear') expect(still.hit, label).toBe(false);
      if (kind === 'nothing answers') {
        expect(skipped[0]?.applicability, label).toEqual({ kind: 'not-applicable', reason: NOTHING_ANSWERS });
        expect(
          outcomes.every(({ hit }) => hit),
          label,
        ).toBe(true);
      }
      if (kind === 'held') {
        expect(still.hit, label).toBe(true);
        const aim = held!.required[0].aim!;
        const mark = stepFrom(aim.facts, aim.aimed, step.to);
        expect(mark, label).not.toBeNull();
        expect(play(world, step.tell, walk(mark!.step), options).hit, `${label}, marked [${mark!.step}]`).toBe(false);
      }
    }
    expect(mismatches).toEqual([]);
    // The tell is the tick before the wave reaches the example's tile: by then it is already on its
    // way across the tiles level with it and behind it, and only the tiles it has still to reach hold.
    expect(kinds).toEqual([
      '1,0: nothing answers',
      '-1,0: nothing answers',
      '0,1: held',
      '1,1: held',
      '-1,1: held',
      '0,-1: nothing answers',
      '0,-2: nothing answers',
      '2,0: nothing answers',
    ]);
  }, 300_000);
});

describe('the wave step a learner meets in Guided', () => {
  const world = WORLDS[0];
  const [step] = waveSteps(world);

  /** Guided's answer to `click` on the opening wave step's tell, by the code Guided runs. */
  function guided(tell: Sample, click: TakeInput) {
    const section = world.sections.find((candidate) => candidate.id === step.sectionId)!;
    const beat = beatAt(section.example, {
      sectionId: step.sectionId,
      cycle: 1,
      offset: step.offset,
      tick: tell.tick,
    });
    if (beat === null || 'unresolved' in beat) throw new Error('expected the wave step');
    const { held, skipped } = applicableBeat(beat, tell, world.guidance, worldContextOf(world));
    return { held, skipped, response: held === null ? null : respond({ beat: held, staged: [], next: 0 }, click) };
  }

  it('holds with its own instruction and takes the example’s step, a run two tiles through, and refuses standing in it', () => {
    const { tell } = play(world, step.tell, null);
    const from = tell.state.playerPosition;
    expect(step.to).toEqual([from[0], from[1] - 1]);
    const example = guided(tell, walk(step.to));
    expect(example.held?.required[0].aim?.instruction).toBe(WAVE_INSTRUCTION);
    expect(example.response).toEqual({ kind: 'stage', complete: true });
    // Two tiles through the wave, walked or run: the fight leaves the player unhit either way.
    const through: Tile = [from[0], from[1] - 2];
    expect(play(world, step.tell, walk(through)).hit).toBe(false);
    expect(play(world, step.tell, walk(through, true)).hit).toBe(false);
    expect(guided(tell, walk(through)).response).toEqual({ kind: 'stage', complete: true });
    // Judged by where it goes, however clicked: the example's click had no Ctrl.
    expect(guided(tell, walk(through, true)).response).toEqual({ kind: 'stage', complete: true });
    // Away from the wave: it catches the player, and Guided says why without calling the example's tile the answer.
    const away: Tile = [from[0], from[1] + 1];
    expect(play(world, step.tell, walk(away)).hit).toBe(true);
    const refused = guided(tell, walk(away)).response;
    expect(refused).toMatchObject({ kind: 'wrong' });
    expect(refused?.kind === 'wrong' ? refused.explanation : '').toContain('The wave would hit you there.');
    expect(refused?.kind === 'wrong' ? refused.explanation : '').not.toMatch(/\[|tile \d/);
  });

  it("marks the example's own landing tile, whatever tile the learner then takes", () => {
    const { tell } = play(world, step.tell, null);
    const { held } = guided(tell, walk(step.to));
    const aim = held!.required[0].aim!;
    expect(exampleStep(aim.facts, aim.aimed, { kind: 'walk', to: step.to })).toMatchObject({
      tellTick: tell.tick,
      step: step.to,
    });
  });

  it('where a click cannot be projected, refuses that click with why; on a held walk, does not hold', () => {
    const { tell } = play(world, step.tell, null);
    const low = { ...tell, state: { ...tell.state, runEnergy: { energy: 0 } } } as Sample;
    const far = walk([tell.state.playerPosition[0], tell.state.playerPosition[1] - 8]);
    // Still held: a step within reach clears the wave without running.
    const { held, response } = guided(low, far);
    expect(held).not.toBeNull();
    expect(response).toMatchObject({ kind: 'wrong' });
    expect(response?.kind === 'wrong' ? response.explanation : '').toContain(
      'Guided cannot tell where that click takes you',
    );
    expect(guided(low, walk(step.to)).response).toEqual({ kind: 'stage', complete: true });
    const stuck = guided({ ...tell, walkHeld: true }, walk(step.to));
    expect(stuck.held).toBeNull();
    expect(stuck.skipped[0]?.applicability).toEqual({
      kind: 'not-applicable',
      reason: 'You cannot move on this tick.',
    });
    // Read from the tell: the facts a projection needs.
    expect(moveFactsOf(tell).from).toEqual(tell.state.playerPosition);
  });
});

/**
 * A click further than the player gets before the wave has gone by: they are still on their way for
 * some of the ticks the decision is judged on. The rule reads each of those ticks' tile on the path
 * the click walks, never the tile clicked, so it says what the fight then does.
 */
describe('a long click, judged on the path actually walked', () => {
  const world = WORLDS[0];
  const [step] = waveSteps(world);
  const section = world.sections.find((candidate) => candidate.id === step.sectionId)!;

  /** Guided's answer to `click` on the opening wave step's tell, with the learner on `from`. */
  function answer(from: Tile, click: TakeInput) {
    const options = { detour: { at: step.tell - 4, to: from }, start: step.from };
    const played = play(world, step.tell, click, options);
    expect(played.tell.state.playerPosition, `[${from}]`).toEqual(from);
    const beat = beatAt(section.example, {
      sectionId: step.sectionId,
      cycle: 1,
      offset: step.offset,
      tick: step.tell,
    });
    if (beat === null || 'unresolved' in beat) throw new Error('expected the wave step');
    const { held } = applicableBeat(beat, played.tell, world.guidance, worldContextOf(world));
    const response = held === null ? null : respond({ beat: held, staged: [], next: 0 }, click);
    return { played, held, response };
  }

  it('running from [28,35] to [35,35] on the opening wave: still on the way while the wave’s later checks run', () => {
    expect(step.tell).toBe(41);
    const from: Tile = [28, 35];
    const to: Tile = [35, 35];
    const { played, response } = answer(from, walk(to));
    // Running two tiles a tick from the tick after the tell: the wave reaches the example's tile on 43,
    // and the learner is on [32,35] then, [34,35] on 44, and on the clicked tile only on 45.
    expect(played.pass.arrives).toBe(43);
    expect(played.at(43)).toEqual([32, 35]);
    expect(played.at(44)).toEqual([34, 35]);
    expect(played.at(45)).toEqual([35, 35]);
    // The tile walked and the tile clicked are not hit alike on the ticks the decision is judged on.
    const differ: number[] = [];
    for (let tick = step.tell + 1; tick <= played.gone; tick++) {
      const [x, y] = played.at(tick - 1);
      if (isWaveTile(x, y, tick, played.pass.config) !== isWaveTile(to[0], to[1], tick, played.pass.config)) {
        differ.push(tick);
      }
    }
    expect(differ.length).toBeGreaterThan(0);
    expect(waveHits(played.pass, { from, at: played.at })).toBe(played.hit);
    expect(response?.kind === 'stage').toBe(!played.hit);
  });

  it('takes and refuses long clicks exactly as the fight resolves them, from other tiles, walking and running', () => {
    const STARTS: readonly Tile[] = [step.from, [28, 35], [32, 37], [29, 37]];
    const FAR: readonly (readonly [number, number])[] = [
      [7, 0],
      [-7, 0],
      [0, -6],
      [0, 5],
      [5, -5],
      [-5, -5],
      [6, 2],
      [-6, -2],
    ];
    const mismatches: string[] = [];
    const seen = new Set<string>();
    let stillWalking = 0;
    for (const from of STARTS) {
      for (const [dx, dy] of FAR) {
        for (const ctrl of [false, true]) {
          const to: Tile = [from[0] + dx, from[1] + dy];
          const label = `[${from}] to [${to}]${ctrl ? ' with Ctrl' : ''}`;
          const { played, held, response } = answer(from, walk(to, ctrl));
          if (held === null || response === null) continue;
          const arrivedAt = played.at(played.pass.arrives);
          if (arrivedAt[0] !== to[0] || arrivedAt[1] !== to[1]) stillWalking++;
          if (response.kind === 'wrong' && response.explanation.includes('cannot tell')) continue;
          const accepted = response.kind === 'stage';
          seen.add(`${accepted ? 'taken' : 'refused'}, ${ctrl ? 'walking' : 'running'}`);
          if (accepted === played.hit) mismatches.push(`${label}: fight hit ${played.hit}, Guided took it ${accepted}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
    // Most of these clicks are still being walked as the wave arrives; both answers were met, at a walk and at a run.
    expect(stillWalking).toBeGreaterThan(20);
    expect([...seen].sort()).toEqual(['refused, running', 'refused, walking', 'taken, running', 'taken, walking']);
  }, 300_000);

  /**
   * A wave is two arms that cross on one column, and off that column they pass a tile ticks apart:
   * a click far to the side is past the first arm and then stands where the second arrives. The
   * decision is judged for as long as that wave is in the arena, wherever the click goes.
   */
  it('refuses a click far to the side that the wave’s other arm then hits, long after it passed the middle', () => {
    expect(step.from).toEqual([30, 36]);
    const { played, held, response } = answer(step.from, walk([19, 37]));
    expect(held).not.toBeNull();
    // With no further input the learner is on the clicked tile on 47, and the wave hits them there on 49.
    expect(played.at(47)).toEqual([19, 37]);
    expect(played.hits).toEqual([49]);
    expect(played.gone).toBeGreaterThanOrEqual(49);
    expect(waveHits(played.pass, { from: step.from, at: played.at })).toBe(true);
    expect(response).toMatchObject({ kind: 'wrong' });
  });

  it('takes and refuses clicks across the arena exactly as the fight resolves them to the wave’s end, from the middle and from off it', () => {
    const STARTS: readonly Tile[] = [step.from, [27, 36], [33, 34]];
    const ACROSS: readonly (readonly [number, number])[] = [
      [-11, 1],
      [11, 1],
      [-9, -4],
      [9, -4],
      [-12, 6],
      [12, 6],
      [-6, 9],
      [6, 9],
      [0, 10],
      [-10, 10],
      [10, 10],
      [0, -9],
    ];
    const mismatches: string[] = [];
    const seen = new Set<string>();
    let late = 0;
    for (const from of STARTS) {
      for (const [dx, dy] of ACROSS) {
        const to: Tile = [from[0] + dx, from[1] + dy];
        const { played, held, response } = answer(from, walk(to));
        if (held === null || response === null) continue;
        if (response.kind === 'wrong' && response.explanation.includes('cannot tell')) continue;
        const accepted = response.kind === 'stage';
        seen.add(accepted ? 'taken' : 'refused');
        // Hit after the wave had passed the middle tile by more than a click's reach: what a short look misses.
        if (played.hits.some((tick) => tick > played.pass.arrives + 5)) late++;
        if (accepted === played.hit) {
          mismatches.push(`[${from}] to [${to}]: the fight hit on ${played.hits}, Guided took it ${accepted}`);
        }
        const rule = waveHits(played.pass, { from, at: played.at });
        if (rule !== played.hit)
          mismatches.push(`[${from}] to [${to}]: the fight hit on ${played.hits}, the rule ${rule}`);
      }
    }
    expect(mismatches).toEqual([]);
    expect(late).toBeGreaterThan(0);
    expect([...seen].sort()).toEqual(['refused', 'taken']);
  }, 300_000);
});
