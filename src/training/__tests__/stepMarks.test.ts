// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCollisionMap } from '../../core/constants';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import type { CollisionMap } from '../../rs/collision/WalkabilityAnalyzer';
import { setStorageNamespace } from '../../util/storage';
import { helpOrder } from '../components/stripModel';
import crashRead from '../content/yama/crash-read.tech';
import { crashSteps } from '../content/yama/crashStepControls';
import { HOME } from '../content/yama/learnerPath';
import mageCrash from '../content/yama/mage-crash.tech';
import mageFlares from '../content/yama/mage-flares.tech';
import magePhase from '../content/yama/mage-phase.tech';
import mageWaves from '../content/yama/mage-waves.tech';
import perfectDodge from '../content/yama/perfect-dodge.tech';
import { TrainingDriver } from '../driver';
import { type MoveFacts, moveFactsOf, projectGroundClick } from '../groundClick';
import { ONLY_WITH_CTRL } from '../guided';
import { DEFAULT_HELP, loadHelpToggles } from '../help';
import type { GroundClickAim, TakeInput, Tile } from '../model';
import { loadTechProgress } from '../progress';
import {
  answeringTile,
  exampleStep,
  GROUND_CLICK_REACH,
  plainClick,
  someTileAnswers,
  stepFrom,
  stepMark,
} from '../stepMarks';
import { beforeOffset, decision, tech, variationsOf, walkTo } from '../tech';
import columnDodge, { COLUMN_STEPS } from './fixtures/lobby/column-dodge.tech';
import lineDodge from './fixtures/lobby/line-dodge.tech';
import { asPlayed, open, SPOT } from './sessionFixtures';
import { engineFor, saveArena } from './testEngine';

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  setStorageNamespace('');
  localStorage.clear();
});
afterEach(() => {
  restoreArena();
  localStorage.clear();
});

/** An open 64x64 map with `blocked` tiles impassable. */
function collisionMap(blocked: readonly Tile[]): CollisionMap {
  const flags = new Int32Array(64 * 64);
  for (const [x, y] of blocked) flags[x + y * 64] |= CollisionFlag.OBJECT;
  const getFlag = (x: number, y: number) => (x < 0 || y < 0 || x >= 64 || y >= 64 ? -1 : flags[x + y * 64]);
  return {
    sizeX: 64,
    sizeY: 64,
    flags,
    getFlag,
    hasFlag: (x, y, flag) => getFlag(x, y) !== -1 && (getFlag(x, y) & flag) !== 0,
    flag: (x, y, flag) => {
      flags[x + y * 64] |= flag;
    },
    unflag: (x, y, flag) => {
      flags[x + y * 64] &= ~flag;
    },
  };
}

/** The lobby's tell (the player on the spot, running), over an open floor with `blocked` walls. */
function tellFacts(blocked: readonly Tile[] = []): MoveFacts {
  const { sample } = new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge);
  setCollisionMap(collisionMap(blocked));
  return moveFactsOf(sample);
}

const [SX, SY] = SPOT;
/** A north-south line through the spot, read `ticks` after the tell: anywhere off its column answers. */
function lineAim(facts: MoveFacts, ticks = 2): GroundClickAim {
  const read = facts.tick + ticks;
  return {
    instruction: 'Off the line.',
    readsThrough: read,
    answeredBy: (move) => (move.at(read)[0] === SX ? { accepted: false, reason: 'On the line.' } : { accepted: true }),
  };
}
const stepEast = { kind: 'walk', to: [SX + 1, SY] } as const;

describe('exampleStep', () => {
  /** A plain click on `tile`, as a learner who clicks the marker makes it: what the aim says of it. */
  const clicked = (facts: MoveFacts, aim: GroundClickAim, tile: Tile) => {
    const move = projectGroundClick(facts, { to: tile }, [], aim.readsThrough);
    return 'unknown' in move ? move : aim.answeredBy(move);
  };

  it("gives where the example's own click leaves the player by the read tick, a tile whose click the aim takes", () => {
    const facts = tellFacts();
    expect(facts.runEnabled).toBe(true);
    const aim = lineAim(facts);
    const mark = exampleStep(facts, aim, stepEast);
    expect(mark).toEqual({ tellTick: facts.tick, readTick: facts.tick + 2, step: [SX + 1, SY] });
    expect(clicked(facts, aim, mark!.step)).toEqual({ accepted: true });
    // A click past the read tick's reach: where it stands then, running two tiles a tick, which a click on also answers.
    const far = exampleStep(facts, aim, { kind: 'walk', to: [SX + 9, SY] });
    expect(far?.step).toEqual([SX + 4, SY]);
    expect(clicked(facts, aim, far!.step)).toEqual({ accepted: true });
  });

  it("walks with the example's Ctrl, and reads the arrival without a read tick", () => {
    const facts = tellFacts();
    const aim = lineAim(facts);
    const walked = exampleStep(facts, aim, { kind: 'walk', to: [SX + 5, SY], ctrl: true });
    expect(walked?.step).toEqual([SX + 2, SY]);
    expect(clicked(facts, aim, walked!.step)).toEqual({ accepted: true });
    const unread = exampleStep(facts, { instruction: 'Anywhere.', answeredBy: () => ({ accepted: true }) }, stepEast);
    expect(unread).toEqual({ tellTick: facts.tick, readTick: facts.tick + 1, step: [SX + 1, SY] });
  });

  it('gives nothing where a plain click on the landing is not one the aim takes', () => {
    const facts = tellFacts();
    // Only a walk (Ctrl) two tiles west answers: the example's own click does, a click on its landing runs there.
    const walkWest: GroundClickAim = {
      instruction: 'Walk two tiles west.',
      readsThrough: facts.tick + 2,
      answeredBy: (move) =>
        move.to[0] === SX - 2 && move.to[1] === SY && move.at(facts.tick + 1)[0] === SX - 1
          ? { accepted: true }
          : { accepted: false, reason: 'Not like that.' },
    };
    const ctrlWest = { kind: 'walk', to: [SX - 2, SY], ctrl: true } as const;
    expect(exampleStep(facts, walkWest, ctrlWest)).toBeNull();
    expect(stepMark(facts, walkWest, { click: ctrlWest, tiles: null })).toBeNull();
    // A run that must be four tiles east two ticks on, marked for the tick before: a click where it passes stops short.
    const runEast: GroundClickAim = {
      instruction: 'Run east.',
      readsThrough: facts.tick + 2,
      marksAt: facts.tick + 1,
      answeredBy: (move) =>
        move.at(facts.tick + 2)[0] === SX + 4 ? { accepted: true } : { accepted: false, reason: 'Not far enough.' },
    };
    const run = { kind: 'walk', to: [SX + 9, SY] } as const;
    expect(clicked(facts, runEast, [SX + 2, SY])).toMatchObject({ accepted: false });
    expect(exampleStep(facts, runEast, run)).toBeNull();
    // The marker is then another tile, one whose click is taken.
    const mark = stepMark(facts, runEast, { click: run, tiles: null });
    expect(mark?.step).toEqual([SX + 4, SY]);
    expect(clicked(facts, runEast, mark!.step)).toEqual({ accepted: true });
  });

  it('never guesses: an unknown projection, a refused click or a throwing aim gives nothing', () => {
    const facts = tellFacts();
    expect(exampleStep({ ...facts, walkHeld: true }, lineAim(facts), stepEast)).toBeNull();
    // A staged input that could change where the click goes.
    expect(
      exampleStep(facts, lineAim(facts), stepEast, [
        { kind: 'action', action: { type: 'attackTarget', targetId: 'x' } },
      ]),
    ).toBeNull();
    // The example's click along the line: the aim refuses it, so no tile is offered.
    expect(exampleStep(facts, lineAim(facts), { kind: 'walk', to: [SX, SY + 2] })).toBeNull();
    const throwing: GroundClickAim = {
      ...lineAim(facts),
      answeredBy: () => {
        throw new Error('binding fault');
      },
    };
    expect(exampleStep(facts, throwing, stepEast)).toBeNull();
  });
});

describe('stepFrom: the marker from a tile other than the example’s', () => {
  /** An aim, read two ticks on, that takes only clicks on `tiles`. */
  function only(facts: MoveFacts, tiles: readonly Tile[]): GroundClickAim {
    return {
      instruction: 'There.',
      readsThrough: facts.tick + 2,
      answeredBy: (move) =>
        tiles.some(([x, y]) => move.to[0] === x && move.to[1] === y)
          ? { accepted: true }
          : { accepted: false, reason: 'Not there.' },
    };
  }

  it('marks from the learner: a taught tile, else the least move that answers; the example only breaks ties', () => {
    const facts = tellFacts();
    const aim = lineAim(facts);
    const at = (dx: number, dy: number): Tile => [SX + dx, SY + dy];
    // On the line with nothing taught: one step off it, to the side the example landed on.
    expect(stepFrom(facts, aim, at(1, -1))?.step).toEqual(at(1, 0));
    expect(stepFrom(facts, aim, at(-3, 2))?.step).toEqual(at(-1, 0));
    // The example's landing far away does not pull the marker: still one step, on its side.
    expect(stepFrom(facts, aim, at(9, 0))?.step).toEqual(at(1, 0));
    expect(stepFrom(facts, aim, at(-9, 5))?.step).toEqual(at(-1, 0));
    // A tie the landing does not break: the side nearer where the example stood, then west before east.
    expect(stepFrom(facts, aim, at(0, 3), undefined, at(2, 3))?.step).toEqual(at(1, 0));
    expect(stepFrom(facts, aim, at(0, 3))?.step).toEqual(at(-1, 0));
    // The tiles the aim teaches come before a nearer tile that also answers; of two, the one nearer the landing.
    const taught: GroundClickAim = { ...aim, marks: [at(-2, 1), at(2, 1)] };
    expect(stepFrom(facts, taught, at(5, 0))?.step).toEqual(at(2, 1));
    expect(stepFrom(facts, taught, at(-5, 0))?.step).toEqual(at(-2, 1));
    // A taught tile that does not answer, or is where the learner stands, is passed over for the least move.
    expect(stepFrom(facts, { ...aim, marks: [at(0, 2), at(0, 0)] }, at(5, 0))?.step).toEqual(at(1, 0));
    expect(stepFrom(facts, only(facts, []), at(1, 1))).toBeNull();
  });

  it('never marks a tile a plain click on which does not answer', () => {
    // Walled off east of the line: those tiles are never offered, however near.
    const blocked: Tile[] = [];
    for (let y = SY - 6; y <= SY + 6; y++) blocked.push([SX + 1, y]);
    const facts = tellFacts(blocked);
    const aim = lineAim(facts);
    expect(answeringTile(facts, aim, [SX + 2, SY])).toBeNull();
    expect(stepFrom(facts, aim, [SX + 2, SY])?.step).toEqual([SX - 1, SY]);
    // A tile that answers only with Ctrl held is not marked: a marker says "click here", with no key.
    const withCtrl: GroundClickAim = {
      instruction: 'Walk there.',
      readsThrough: facts.tick + 2,
      // Running (the plain click here) arrives a tick sooner than this aim wants.
      answeredBy: (move) =>
        move.to[0] === SX - 2 && move.to[1] === SY && move.at(facts.tick + 1)[0] === SX - 1
          ? { accepted: true }
          : { accepted: false, reason: 'Not like that.' },
    };
    expect(facts.runEnabled).toBe(true);
    expect(answeringTile(facts, withCtrl, [SX - 2, SY])).toMatchObject({ ctrl: true });
    expect(plainClick(facts, withCtrl, [SX - 2, SY])).toBeNull();
    expect(someTileAnswers(facts, withCtrl)).toBe(true);
    expect(stepFrom(facts, withCtrl, [SX - 2, SY])).toBeNull();
  });

  it('marks the tile to click when no answer stands the learner on its tile in time, and last the example’s own click', () => {
    const facts = tellFacts();
    // Read on the tell's next tick, where only a tile four off the line's far side answers: still on the way then.
    const far: Tile = [SX - GROUND_CLICK_REACH, SY];
    const soon: GroundClickAim = {
      instruction: 'Run that way.',
      readsThrough: facts.tick + 1,
      answeredBy: (move) =>
        move.to[0] === far[0] && move.to[1] === far[1] ? { accepted: true } : { accepted: false, reason: 'No.' },
    };
    expect(plainClick(facts, soon, far)).toMatchObject({ reached: false });
    expect(stepFrom(facts, soon, [SX + 1, SY])).toMatchObject({ step: far, tellTick: facts.tick });
    // Only the example's own click answers, on a tile out of reach: that tile is what to click.
    const home: Tile = [SX + 9, SY];
    const onlyHome = only(facts, [home]);
    expect(stepFrom(facts, onlyHome, home)).toBeNull();
    expect(stepFrom(facts, onlyHome, home, { kind: 'walk', to: home })?.step).toEqual(home);
  });
});

describe('step marks from a tile other than the example’s', () => {
  /** The column dodge's second tell (tick 9): a line along column 32, read on tick 12; the example steps to (33, 25). */
  it('Guided marks the least move that answers from where the learner stands, not the example’s landing', async () => {
    const { host, session, view } = open(columnDodge, 'guided');
    await host.settle();
    session.start();
    host.tick();
    // On the column, four tiles north of where the example stands.
    host.learner(walkTo([32, 29]));
    host.tickUntil(() => view().phase === 'holding');
    expect(view()).toMatchObject({ tick: 9 });
    // One step off the column from there, on the side the example stepped to; not the example's (33, 25).
    expect(view().stepMarks).toEqual([expect.objectContaining({ tellTick: 9, readTick: 12, step: [33, 29] })]);
    expect(COLUMN_STEPS.second.to).toEqual([33, 25]);
    host.learner(walkTo([33, 29]));
    expect(view()).toMatchObject({ phase: 'live', stepMarks: null });
  });

  it("a drill's markers follow the same rule", async () => {
    const drilled = async (first: Tile) => {
      const { host, session, view } = open(columnDodge);
      await host.settle();
      session.start();
      session.setHelp('drillStepMarkers', true);
      host.learnerScript.set(4, [walkTo(first)]);
      host.tickUntil(() => view().phase === 'verdict');
      return (view().stepMarks ?? []).map((mark) => [mark.tellTick, mark.step]);
    };
    // On the column at another tile: marked from there, one step off it.
    expect(await drilled([32, 29])).toEqual([
      [3, COLUMN_STEPS.first.to],
      [9, [33, 29]],
    ]);
    // Clear of it: nothing to mark on the second tell.
    expect(await drilled([30, 29])).toEqual([[3, COLUMN_STEPS.first.to]]);
  });
});

/**
 * Guided holds for a ground click only with a marker, and the marker says "click here": whatever the
 * example's own click was, a plain click on the marked tile is taken. Checked by clicking it.
 */
describe('a hold for a ground click and its marker are one decision', () => {
  const [first] = lineDodge.sections;
  /** Guided on a one-beat lobby lesson whose example makes `click` under `aim`, played to its tell (tick 3). */
  async function onTheTell(id: string, click: TakeInput, aim: (tell: number) => GroundClickAim) {
    const lesson = tech({
      ...lineDodge,
      id,
      guidance: { groundClickAim: ({ sample }) => aim(sample.tick) },
      sections: [{ ...first, example: [decision('Go.', beforeOffset(1, click))] }],
    });
    const opened = open(lesson, 'guided');
    await opened.host.settle();
    opened.session.start();
    opened.host.tick();
    expect(opened.view().tick).toBe(3);
    return opened;
  }
  /** Clicks the marked tile with no key held, as the marker asks: whether the hold took it. */
  function clickTheMarker({ host, view }: Awaited<ReturnType<typeof onTheTell>>): boolean {
    const [mark] = view().stepMarks ?? [];
    expect(mark, 'a hold for a ground click shows a marker').toBeDefined();
    host.learner(walkTo(mark.step));
    return view().phase === 'live' && view().guided?.hold === null;
  }

  it('does not hold on the example’s Ctrl-click where no plain click answers, and says what would', async () => {
    // Run is on, so a plain click runs: this aim takes only a walk (Ctrl) two tiles west.
    const walkWest = (tell: number): GroundClickAim => ({
      instruction: 'Walk two tiles west.',
      readsThrough: tell + 2,
      answeredBy: (move) =>
        move.to[0] === SX - 2 && move.to[1] === SY && move.at(tell + 1)[0] === SX - 1
          ? { accepted: true }
          : { accepted: false, reason: 'Not like that.' },
    });
    const opened = await onTheTell('ctrl-west', { kind: 'walk', to: [SX - 2, SY], ctrl: true }, walkWest);
    // Held, it would mark the two tiles west, and a click there (running) is refused.
    if (opened.view().phase === 'holding') expect(clickTheMarker(opened)).toBe(true);
    expect(opened.view()).toMatchObject({
      phase: 'live',
      stepMarks: null,
      guided: { hold: null, skipped: { tick: 3, reason: ONLY_WITH_CTRL } },
    });
  });

  it('marks a tile to click, not where the example’s longer run passes on the read tick', async () => {
    // A run east that must be on column 35 two ticks on; the marker is shown for the tick before.
    const runEast = (tell: number): GroundClickAim => ({
      instruction: 'Run east.',
      readsThrough: tell + 2,
      marksAt: tell + 1,
      answeredBy: (move) =>
        move.at(tell + 2)[0] === SX + 4 ? { accepted: true } : { accepted: false, reason: 'Not far enough.' },
    });
    const opened = await onTheTell('run-east', walkTo([SX + 9, SY]), runEast);
    expect(opened.view().phase).toBe('holding');
    // The example passes (33, 25) on the read tick; a click there stops short.
    expect(opened.view().stepMarks?.[0].step).not.toEqual([SX + 2, SY]);
    expect(clickTheMarker(opened)).toBe(true);
    opened.host.tick();
    opened.host.tick();
    expect(opened.host.engine.getState().playerPosition[0]).toBe(SX + 4);
  });

  it('marks the example’s own landing where a plain click on it answers', async () => {
    const opened = open(lineDodge, 'guided');
    await opened.host.settle();
    opened.session.start();
    opened.host.tick();
    expect(opened.view().stepMarks).toEqual([expect.objectContaining({ tellTick: 3, step: [SX + 1, SY] })]);
    expect(clickTheMarker(opened)).toBe(true);
  });
});

describe('step marks in a session, by mode', () => {
  /** The line dodge's first tell (tick 3): a line along the spot's column, read on tick 6; the example steps east. */
  const FIRST = { tellTick: 3, readTick: 6, step: [SX + 1, SY], stood: null } as const;

  it('Watch shows every tell seen so far, each judged once and kept', async () => {
    const groundClickAim = vi.fn(lineDodge.guidance!.groundClickAim!);
    const { host, view } = open({ ...lineDodge, guidance: { groundClickAim } }, 'watch');
    await host.settle();
    host.tickUntil(() => (view().tick ?? 0) >= 3);
    const [first] = view().stepMarks!;
    expect(first).toMatchObject(FIRST);
    host.tickUntil(() => (view().tick ?? 0) >= 12);
    const marks = view().stepMarks!;
    expect(marks.map((mark) => [mark.tellTick, mark.step])).toEqual([
      [3, [SX + 1, SY]],
      [9, [SX + 2, SY]],
    ]);
    // The same object, never recomputed after its tell; the aim asked once per tell.
    expect(marks[0]).toBe(first);
    expect(groundClickAim).toHaveBeenCalledTimes(2);
  });

  it('shows the same in a preview, and nothing with the toggle off', async () => {
    const preview = open(lineDodge, 'watch', { preview: true });
    await preview.host.settle();
    preview.host.tickUntil(() => (preview.view().tick ?? 0) >= 3);
    expect(preview.view().stepMarks?.[0]).toMatchObject(FIRST);
    preview.session.setHelp('stepMarkers', false);
    expect(preview.view().stepMarks).toBeNull();
    expect(loadHelpToggles()).toMatchObject({ stepMarkers: false });
  });

  it('Guided shows the held tell only while it holds, and keeps it through a refused click', async () => {
    const { host, session, view } = open(lineDodge, 'guided');
    await host.settle();
    session.start();
    host.tick();
    expect(view()).toMatchObject({ phase: 'holding', tick: 3 });
    expect(view().stepMarks).toEqual([expect.objectContaining(FIRST)]);
    // Refused: on the line. The mark stays with the refusal.
    host.learner(walkTo([SX, SY + 3]));
    expect(view().guided?.hold?.wrong).toBeTruthy();
    expect(view().stepMarks).toHaveLength(1);
    // Any clearing tile is taken, not only the marked one; the mark goes with the hold.
    host.learner(walkTo([SX - 2, SY + 1]));
    expect(view()).toMatchObject({ phase: 'live', stepMarks: null });
  });

  it('Drill shows none by default; turned on, they show and the unit is assisted, never stored', async () => {
    const { host, session, view } = open(lineDodge);
    await host.settle();
    session.start();
    host.tickUntil(() => (view().tick ?? 0) >= 3);
    expect(view()).toMatchObject({ stepMarks: null, assisted: false });
    session.setHelp('drillStepMarkers', true);
    expect(view()).toMatchObject({ assisted: true, stepMarks: [expect.objectContaining(FIRST)] });
    // Standing on the line: a miss, shown but assisted, so not counted or stored.
    host.tickUntil(() => view().phase === 'verdict');
    // Where the learner stood is Review's alone: the live drill never carries it.
    expect(view().stepMarks?.[0].stood).toBeNull();
    expect(view().recent).toEqual([expect.objectContaining({ passed: false, assisted: true })]);
    expect(view().stats.attempts).toBe(0);
    expect(loadTechProgress(lineDodge.id, lineDodge.goalVersion)).toBeNull();
  });

  it("Review shows the missed run's marks, with where the learner stood when it was read", async () => {
    const { host, session, view } = open(lineDodge);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    // Counted: the drill's own markers were off.
    expect(view().stats.attempts).toBe(1);
    session.review();
    expect(view().mode).toBe('review');
    expect(view().stepMarks).toEqual([expect.objectContaining({ ...FIRST, stood: SPOT })]);
  });

  it('defaults on for Watch, Guided, previews and Review, off for a drill, one row each mode', () => {
    expect(DEFAULT_HELP).toMatchObject({ stepMarkers: true, drillStepMarkers: false });
    expect(helpOrder('solo')).toContain('drillStepMarkers');
    expect(helpOrder('solo')).not.toContain('stepMarkers');
    for (const mode of ['watch', 'guided', 'review'] as const) {
      expect(helpOrder(mode)).toContain('stepMarkers');
      expect(helpOrder(mode)).not.toContain('drillStepMarkers');
    }
  });
});

describe("step marks on Yama's crash lessons, with no content change", () => {
  it("marks every crash step of the example in Watch, on the example's own tile", async () => {
    const { host, view } = open(crashRead, 'watch', { pickVariation: () => 0 });
    await host.settle();
    host.tickUntil(() => view().transport?.ended === true || view().phase === 'paused', 400);
    const marks = view().stepMarks ?? [];
    const steps = crashSteps(variationsOf(crashRead)[0], 'burst');
    expect(marks.map((mark) => mark.step)).toEqual(steps.map((step) => step.to));
    // Read the tick before the explosion: three after the set is aimed.
    for (const mark of marks) expect(mark.readTick - mark.tellTick).toBe(3);
  });

  it('marks the step back home before a following wave, on the home tile, like any aimed step', async () => {
    const { host, view } = open(mageWaves, 'watch', { pickVariation: () => 0 });
    await host.settle();
    const backAt = new Set<number>();
    host.tickUntil(() => {
      const shown = view();
      if (shown.prompt?.now === true && shown.prompt.text === 'Back to your tile.' && shown.tick !== null) {
        backAt.add(shown.tick);
      }
      return shown.transport?.ended === true || shown.phase === 'paused';
    }, 2000);
    expect(backAt.size).toBeGreaterThan(0);
    const marks = (view().stepMarks ?? []).filter((mark) => backAt.has(mark.tellTick));
    expect(marks.map((mark) => mark.step)).toEqual([...backAt].map(() => HOME));
  });

  it("marks a perfect dodge's example tile when Guided holds for one", async () => {
    const { host, session, view } = open(perfectDodge, 'guided', { pickVariation: () => 0 });
    await host.settle();
    session.start();
    // Through the holds before the first crash step: each answered with the example's own input.
    const [section] = variationsOf(perfectDodge)[0].sections;
    for (;;) {
      host.tickUntil(() => view().guided?.state !== 'between');
      expect(view().guided?.state).toBe('holding');
      if (view().stepMarks !== null) break;
      const hold = view().guided!.hold!;
      for (const input of section.example.filter((each) => each.beforeOffset === hold.offset && each.decision)) {
        host.learner(asPlayed(input.input));
      }
    }
    const hold = view().guided!.hold!;
    expect(hold.prompt).toMatch(/^One tile .* of the center fireball\.$/);
    const step = crashSteps(variationsOf(perfectDodge)[0], section.id).find((each) => each.offset === hold.offset);
    expect(view().stepMarks).toEqual([expect.objectContaining({ step: step!.to })]);
  });

  // The caption names a compass side ("Fireballs east–west: step north."); the marker is the example's own
  // landing tile. Both must point the same way from where the demonstrator stands at the tell.
  const COMPASS: Record<string, string> = {
    '1,0': 'east',
    '-1,0': 'west',
    '0,1': 'north',
    '0,-1': 'south',
    '1,1': 'north-east',
    '-1,-1': 'south-west',
    '1,-1': 'south-east',
    '-1,1': 'north-west',
  };
  const sideOf = (from: Tile, to: Tile) => COMPASS[`${Math.sign(to[0] - from[0])},${Math.sign(to[1] - from[1])}`];
  const crashPrompt = /^Fireballs /;

  // The lessons whose demonstration plays in the test host. (The flare lessons' examples need the
  // app's spellbook setup to pass their own goals; their captions are checked from content below.)
  it.each(
    [crashRead, perfectDodge, mageCrash, mageWaves].flatMap((lesson) =>
      variationsOf(lesson).map((_, index) => [lesson.id, index, lesson] as const),
    ),
  )('%s (world %i): every crash marker lies on the side its caption names, from the tell', async (_id, index, lesson) => {
    const { host, view } = open(lesson, 'watch', { pickVariation: () => index });
    await host.settle();
    // What the scene shows on each displayed tick: the demonstrator's tile and the caption.
    const shownAt = new Map<number, { tile: Tile; prompt: string | undefined }>();
    host.tickUntil(() => {
      const shown = view();
      const frame = host.shown === 'live' ? host.captureFrame() : host.shown;
      if (shown.tick !== null) shownAt.set(shown.tick, { tile: frame.tile, prompt: shown.prompt?.text });
      return shown.transport?.ended === true || shown.phase === 'paused';
    }, 2000);
    const crashes = (view().stepMarks ?? []).flatMap((mark) => {
      const at = shownAt.get(mark.tellTick);
      return at && crashPrompt.test(at.prompt ?? '') ? [{ ...at, step: mark.step }] : [];
    });
    expect(crashes.length).toBeGreaterThan(0);
    for (const { prompt, tile, step } of crashes) {
      expect(prompt, `marked [${step}] from [${tile}]`).toMatch(new RegExp(`: step ${sideOf(tile, step)}\\.$`));
    }
  });

  it("names the side of every authored crash step's own tile, in every Yama lesson and world", () => {
    let checked = 0;
    for (const lesson of [crashRead, perfectDodge, mageCrash, mageFlares, magePhase, mageWaves]) {
      for (const world of variationsOf(lesson)) {
        for (const section of world.sections) {
          for (const step of crashSteps(world, section.id)) {
            const input = section.example.find(
              (each) => each.beforeOffset === step.offset && each.input.kind === 'walk',
            );
            expect(input?.decision, `${lesson.id} ${section.id} +${step.offset}`).toMatch(
              new RegExp(`: step ${sideOf(step.from, step.to)}\\.$`),
            );
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
