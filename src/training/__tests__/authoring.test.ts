// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyInventory } from '../../types/inventory';
import { setStorageNamespace } from '../../util/storage';
import { createAuthoring, takeSnippet } from '../authoring';
import { exampleTake } from '../driver';
import type { Take, TakeInput, Tech, TickInput } from '../model';
import { performTake } from '../performance';
import { loadTechProgress } from '../progress';
import { TrainingSession } from '../session';
import { beforeOffset, beforeTick, onTile, protect, techVariation, walkTo } from '../tech';
import { type FakeFrame, FakeHost } from './fakeHost';
import { AWAY, clickMarkers, lobbyTech, open, prayerSwitch, SPOT, twoWays, waveLane } from './sessionFixtures';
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

const runToggle: TakeInput = { kind: 'action', action: { type: 'runToggle' } };

/** Two sections: one cycle with two inputs on one tick, then a section played twice. */
const structured = lobbyTech({
  id: 'run-then-hop',
  sections: [
    {
      id: 'go',
      start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
      example: [beforeOffset(1, runToggle), beforeOffset(1, walkTo(AWAY))],
      goal: { expect: [], avoid: [], checkpoints: [onTile(AWAY, [1, 4], 'Not across.')], within: 6, timeout: '' },
    },
    {
      id: 'hop',
      count: 2,
      start: { name: 'the sixth tick', within: 12, matches: ({ tick }) => tick % 6 === 0 },
      example: [beforeOffset(1, walkTo(SPOT)), beforeOffset(3, walkTo(AWAY))],
      goal: {
        expect: [],
        avoid: [],
        checkpoints: [onTile(SPOT, [1, 2], 'Not back.'), onTile(AWAY, [3, 5], 'Not across again.')],
        within: 5,
        timeout: '',
      },
    },
  ],
});

/** A shark dropped on the spot, then a walk away: the Take walks back to the pile and picks it up. */
const takeBack = (() => {
  const inventory = createEmptyInventory();
  inventory[0] = { id: 385 };
  const base = lobbyTech({ id: 'x', sections: structured.sections });
  return lobbyTech({
    id: 'take-it-back',
    situation: {
      ...base.situation,
      baseline: { ...base.situation.baseline, inventory },
      prefix: [
        beforeTick(1, { kind: 'action', action: { type: 'dropItem', inventoryIndex: 0 } }),
        beforeTick(3, walkTo(AWAY)),
      ],
      throughTick: 6,
    },
    sections: [
      {
        id: 'take',
        start: { name: 'tick eight', within: 4, matches: ({ tick }) => tick === 8 },
        example: [beforeOffset(1, { kind: 'action', action: { type: 'pickupGroundItem', groundItemId: 'gi-1' } })],
        // On the pile the tick after the click, and it is taken the tick after that.
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(SPOT, [1, 2], 'Not on the pile.')],
          within: 3,
          timeout: '',
        },
      },
    ],
  });
})();

/** A session that can record, on a fake host over a real engine. */
function authoringOn(subject: Tech, pickVariation?: (count: number) => number) {
  const host = new FakeHost(engineFor(subject));
  const session = new TrainingSession<FakeFrame>(subject, host, 'solo', {
    authoring: createAuthoring((play) => play(host.engine)),
    ...(pickVariation === undefined ? {} : { pickVariation }),
  });
  return { host, session, view: () => session.getSnapshot() };
}

/** The example's inputs as a person would make them: each clicked so it is applied before its tick. */
function examplePlay(subject: Tech, take: Take = exampleTake(subject)): readonly TickInput[] {
  return performTake(engineFor(subject), subject, take).intents;
}

/**
 * Records `subject` played by `play` (each input clicked to land before its tick), to the attempt's
 * end or, with `stopAt`, stopped once that tick is committed.
 */
async function recorded(subject: Tech, play: readonly TickInput[], stopAt?: number) {
  const opened = authoringOn(subject);
  const { host, session, view } = opened;
  await host.settle();
  session.record();
  await host.settle();
  expect(view()).toMatchObject({ mode: 'solo', phase: 'live', authoring: { state: 'recording', inputs: 0 } });
  for (const { beforeTick, input } of play) {
    host.learnerScript.set(beforeTick, [...(host.learnerScript.get(beforeTick) ?? []), input]);
  }
  host.tickUntil(() => view().authoring?.state !== 'recording' || host.engine.currentTick === stopAt);
  if (view().authoring?.state === 'recording') session.stopRecording();
  await host.settle();
  const take = view().authoring?.take;
  if (take == null) throw new Error('no take after the recording');
  return { ...opened, take };
}

/** The take as authored, without its decision marks. */
function unmarked(subject: Tech): Take {
  return Object.fromEntries(
    Object.entries(exampleTake(subject)).map(([span, inputs]) => [
      span,
      inputs.map(({ beforeOffset, input }) => ({ beforeOffset, input })),
    ]),
  );
}

/** The take the snippet writes, read back from the extraction the report certified. */
function takeOf(snippet: string | null): string[] {
  return (snippet ?? '').split('\n').filter((line) => line.startsWith('  beforeOffset('));
}

describe('authoring by playing: round trips', () => {
  it('gives back the prayer switch as authored, certified, frame for frame', async () => {
    const { take, view } = await recorded(prayerSwitch, examplePlay(prayerSwitch));
    expect(take).toMatchObject({ usable: true, rejected: [], disagreements: [], goal: { passed: true } });
    expect(take.firstDifference).toBeNull();
    expect(take.snippet).toBe(
      [
        "// The take recorded for yama-prayer-switch. Mark each decision: decision('prompt', beforeOffset(...)).",
        "// section 'switch'",
        'example: [',
        "  beforeOffset(1, protect('range')),",
        '],',
      ].join('\n'),
    );
    expect(take.report).toEqual([
      'Take for yama-prayer-switch: usable.',
      'It passes the goal.',
      'Its frames match what was played.',
    ]);
    // A recording counts nothing, and afterward the situation waits to be drilled or recorded again.
    expect(view()).toMatchObject({
      phase: 'ready',
      lastVerdict: { passed: true },
      recent: [],
      stats: { attempts: 0 },
      authoring: { state: 'done', inputs: 1 },
    });
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();
  });

  it('gives back the wave lane as authored, its three cycles agreeing', async () => {
    const { take } = await recorded(waveLane, examplePlay(waveLane));
    expect(take).toMatchObject({ usable: true, rejected: [], disagreements: [], firstDifference: null });
    expect(take.snippet).toBe(
      [
        "// The take recorded for yama-wave-lane. Mark each decision: decision('prompt', beforeOffset(...)).",
        "// section 'cross-and-return'",
        'example: [',
        '  beforeOffset(1, walkTo([30, 38])),',
        '  beforeOffset(14, walkTo([30, 36])),',
        '  beforeOffset(20, walkTo([30, 34])),',
        '  beforeOffset(38, walkTo([30, 40])),',
        '],',
      ].join('\n'),
    );
  });

  it('gives back a structured Tech input for input, in order within a tick', async () => {
    const { take } = await recorded(structured, examplePlay(structured));
    expect(take).toMatchObject({ usable: true, rejected: [], disagreements: [], firstDifference: null });
    expect(take.snippet).toBe(
      [
        "// The take recorded for run-then-hop. Mark each decision: decision('prompt', beforeOffset(...)).",
        "// section 'go'",
        'example: [',
        "  beforeOffset(1, { kind: 'action', action: { type: 'runToggle' } }),",
        '  beforeOffset(1, walkTo([31, 27])),',
        '],',
        "// section 'hop'",
        'example: [',
        '  beforeOffset(1, walkTo([31, 25])),',
        '  beforeOffset(3, walkTo([31, 27])),',
        '],',
      ].join('\n'),
    );
  });

  it('gives back a Take, walking to the pile as the live click does', async () => {
    const { take, session } = await recorded(takeBack, examplePlay(takeBack));
    expect(take).toMatchObject({ usable: true, rejected: [], goal: { passed: true }, firstDifference: null });
    expect(takeOf(take.snippet)).toEqual([
      "  beforeOffset(1, { kind: 'action', action: { type: 'pickupGroundItem', groundItemId: 'gi-1' } }),",
    ]);
    const performance = performTake(engineFor(takeBack), takeBack, exampleTake(takeBack));
    expect(performance.frames.at(-1)?.tile).toEqual(SPOT);
    session.exit();
  });

  it('records the variation the author chose, certified in it, and says which', async () => {
    const opened = authoringOn(twoWays);
    const { host, session, view } = opened;
    await host.settle();
    expect(view().authoring).toMatchObject({ variations: ['From the spot', 'From the other tile'] });
    session.record(1);
    await host.settle();
    expect(view()).toMatchObject({
      authoring: { state: 'recording' },
      variation: { name: 'From the other tile', index: 1 },
    });
    expect(host.engine.getState().playerPosition).toEqual(AWAY);
    for (const { beforeTick, input } of examplePlay(techVariation(twoWays, 1)))
      host.learnerScript.set(beforeTick, [input]);
    host.tickUntil(() => view().authoring?.state !== 'recording');
    await host.settle();
    const take = view().authoring!.take!;
    expect(take).toMatchObject({ usable: true, goal: { passed: true }, firstDifference: null });
    expect(take.snippet).toBe(
      [
        "// The take recorded for two-ways, variation 'From the other tile'. Paste it as that variation's example, then mark each decision: decision('prompt', beforeOffset(...)).",
        'example: {',
        '  go: [',
        '    beforeOffset(1, walkTo([31, 25])),',
        '  ],',
        '},',
      ].join('\n'),
    );
    expect(() => session.record(2)).toThrow('two-ways / variation: expected a world 0..1, got 2. Inspect variations.');
  });

  it("goes through the drill's own preparation before a scored attempt after a recording", async () => {
    // Drill attempts here always pick the other world from the one recorded.
    const { host, session, view } = authoringOn(twoWays, () => 1);
    await host.settle();
    session.record(0);
    await host.settle();
    for (const { beforeTick, input } of examplePlay(techVariation(twoWays, 0)))
      host.learnerScript.set(beforeTick, [input]);
    host.tickUntil(() => view().authoring?.state !== 'recording');
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', authoring: { state: 'done' } });

    session.setHelp('ghost', true);
    const performed = host.performances;
    session.start();
    // Not straight into a scored run: the example the ghost shows is performed first, as for any drill.
    expect(view().phase).toBe('preparing');
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', assisted: true });
    expect(host.performances).toBe(performed + 1);
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(SPOT)]);
  });

  it('keeps a click on an NPC the cycle produced as that NPC of the cycle, not its id', async () => {
    const attack = (targetId: string): TakeInput => ({ kind: 'action', action: { type: 'attackTarget', targetId } });
    const { host, session, view } = authoringOn(clickMarkers);
    await host.settle();
    session.record();
    await host.settle();
    host.learnerScript.set(7, [attack('marker-6-b'), attack('marker-6-a')]);
    host.learnerScript.set(13, [attack('marker-12-b'), attack('marker-12-a')]);
    host.tickUntil(() => view().authoring?.state !== 'recording');
    await host.settle();
    const take = view().authoring!.take!;
    expect(take).toMatchObject({ usable: true, disagreements: [], firstDifference: null });
    expect(take.snippet).toBe(
      [
        "// The take recorded for click-markers. Mark each decision: decision('prompt', beforeOffset(...)).",
        "// section 'click'",
        'example: [',
        "  beforeOffset(1, clickSpawned('marker', 1)),",
        "  beforeOffset(1, clickSpawned('marker', 0)),",
        '],',
      ].join('\n'),
    );
  });

  it('reports a cycle that made the same inputs in another order within a tick', async () => {
    const attack = (targetId: string): TakeInput => ({ kind: 'action', action: { type: 'attackTarget', targetId } });
    const { host, session, view } = authoringOn(clickMarkers);
    await host.settle();
    session.record();
    await host.settle();
    host.learnerScript.set(7, [attack('marker-6-b'), attack('marker-6-a')]);
    // The second cycle swaps them: the same inputs, so only their order says it was played differently.
    host.learnerScript.set(13, [attack('marker-12-a'), attack('marker-12-b')]);
    host.tickUntil(() => view().authoring?.state !== 'recording');
    await host.settle();
    const take = view().authoring!.take!;
    const [b, a] = ["beforeOffset(1, clickSpawned('marker', 1))", "beforeOffset(1, clickSpawned('marker', 0))"];
    expect(take.disagreements).toEqual([
      {
        spanId: 'click',
        cycle: 2,
        onlyFirst: [],
        onlyThis: [],
        reordered: [{ offset: 1, first: [b, a], played: [a, b] }],
      },
    ]);
    expect(take.report).toContain(
      `section 'click', cycle 2 was played differently from cycle 1 (the one taken). In another order on offset 1: cycle 1 ${b}, ${a}; cycle 2 ${a}, ${b}.`,
    );
  });

  it('extracts exactly the authored inputs for each, unmarked', async () => {
    for (const subject of [prayerSwitch, waveLane, structured, takeBack]) {
      const { session, take } = await recorded(subject, examplePlay(subject));
      // The snippet is printed from the extracted take, so the same text is the same take.
      expect(take.snippet).toBe(takeSnippet(subject, unmarked(subject)));
      session.exit();
    }
  });
});

function sameTile(a: TakeInput, b: TakeInput): boolean {
  return a.kind === 'walk' && b.kind === 'walk' && a.to[0] === b.to[0] && a.to[1] === b.to[1];
}

describe('authoring by playing: what the author did', () => {
  it('records a valid variation as its own certified take: the switch a tick later', async () => {
    const { take } = await recorded(prayerSwitch, [{ beforeTick: 21, input: protect('range') }]);
    expect(takeOf(take.snippet)).toEqual(["  beforeOffset(2, protect('range')),"]);
    expect(take).toMatchObject({ usable: true, goal: { passed: true }, firstDifference: null });
  });

  it('records each input at the tick it reached the engine, after input lag, not when it was clicked', async () => {
    const { host, session, view } = authoringOn(prayerSwitch);
    await host.settle();
    session.record();
    await host.settle();
    host.tickUntil(() => host.engine.currentTick === 19);
    // Clicked as the tell shows, landing a tick later.
    host.learner(protect('range'), 1);
    host.tickUntil(() => view().authoring?.state !== 'recording');
    await host.settle();
    expect(takeOf(view().authoring!.take!.snippet)).toEqual(["  beforeOffset(2, protect('range')),"]);
  });

  it('marks a missed attempt not usable, with the reason, and still shows its take', async () => {
    const { take } = await recorded(prayerSwitch, []);
    expect(take).toMatchObject({
      usable: false,
      firstDifference: null,
      goal: { passed: false, tick: 22, reason: expect.stringContaining('without Protect from Missiles') },
    });
    expect(take.snippet).toContain("// section 'switch'\nexample: [],");
    expect(take.report[1]).toMatch(/^It fails the goal on tick 22: Yama's ranged attack landed without/);
  });

  it('keeps a Ctrl-click with its modifier, through extraction and certification', async () => {
    // Every cycle's run to the first marker made with Ctrl held.
    const first = walkTo([30, 38]);
    const play = examplePlay(waveLane).map((intent) =>
      sameTile(intent.input, first)
        ? { ...intent, input: { kind: 'walk', to: [30, 38], ctrl: true } as const }
        : intent,
    );
    const { take } = await recorded(waveLane, play);
    expect(takeOf(take.snippet)[0]).toBe("  beforeOffset(1, { kind: 'walk', to: [30, 38], ctrl: true }),");
    // Played back with Ctrl held, the take does just what the author's click did.
    expect(take.firstDifference).toBeNull();
    expect(take.goal).not.toBeNull();
  });

  it('reports cycles played differently instead of choosing between them', async () => {
    // The second cycle (from tick 169) returns home a tick later than the others.
    const play = examplePlay(waveLane).map((intent) =>
      intent.beforeTick === 169 + 38 ? { ...intent, beforeTick: 169 + 39 } : intent,
    );
    const { take } = await recorded(waveLane, play);
    expect(take.disagreements).toEqual([
      {
        spanId: 'cross-and-return',
        cycle: 2,
        onlyFirst: ['beforeOffset(38, walkTo([30, 40]))'],
        onlyThis: ['beforeOffset(39, walkTo([30, 40]))'],
        reordered: [],
      },
    ]);
    expect(take).toMatchObject({ usable: false, firstDifference: { tick: 207, field: 'intents' } });
    expect(take.report).toContain(
      "section 'cross-and-return', cycle 2 was played differently from cycle 1 (the one taken). Only cycle 1: beforeOffset(38, walkTo([30, 40])). Only cycle 2: beforeOffset(39, walkTo([30, 40])).",
    );
  });

  it('offers no take when something recorded cannot be part of one, naming its tick and type', async () => {
    const { host, session, view } = authoringOn(waveLane);
    await host.settle();
    session.record();
    await host.settle();
    // Before the first cycle opens on 99, and an interface click no take can hold.
    host.learnerScript.set(98, [walkTo([30, 40])]);
    host.tickUntil(() => host.engine.currentTick === 100);
    host.learner({ kind: 'other', type: 'interfaceClick' });
    host.tick();
    session.stopRecording();
    await host.settle();
    const take = view().authoring!.take!;
    expect(take).toMatchObject({
      snippet: null,
      usable: false,
      goal: null,
      rejected: [
        { tick: 98, type: 'walk', reason: 'made while no cycle was open: a take only holds inputs inside a cycle' },
        { tick: 101, type: 'interfaceClick', reason: 'not a player input a take can hold' },
      ],
    });
    expect(take.report[0]).toBe('No take for yama-wave-lane: 2 recorded input(s) cannot be part of one.');
  });

  it('stops on request: a recording cut short is not a take that reproduces it', async () => {
    const { take, view } = await recorded(waveLane, examplePlay(waveLane), 150);
    expect(view().authoring).toMatchObject({ state: 'done', inputs: 4 });
    expect(take).toMatchObject({ usable: false, firstDifference: { tick: 151, field: 'recording' } });
    expect(take.report).toContain('The recording was stopped before the attempt ended.');
  });

  it('discards a recording, and leaving it any other way discards it too', async () => {
    const { host, session, view } = authoringOn(prayerSwitch);
    await host.settle();
    session.record();
    await host.settle();
    host.learner(protect('range'));
    host.tick();
    expect(view().authoring).toMatchObject({ state: 'recording', inputs: 1 });
    session.solo();
    expect(view().authoring).toEqual({ state: 'idle', inputs: 0, take: null, variations: [] });

    const done = await recorded(prayerSwitch, examplePlay(prayerSwitch));
    done.session.discardRecording();
    await done.host.settle();
    expect(done.view()).toMatchObject({ phase: 'ready', authoring: { state: 'idle', take: null } });
  });

  it('never coaches the author with the old example, whatever the help toggles say', async () => {
    const { host, session, view } = authoringOn(waveLane);
    await host.settle();
    session.setHelp('ghost', true);
    session.setHelp('pointer', true);
    expect(session.getExampleTrack()).toMatchObject({ ghost: true });
    expect(view().assisted).toBe(true);

    session.record();
    const uncoached = () => {
      expect(session.getExampleTrack()).toMatchObject({ ghost: false, pointer: false });
      expect(view().assisted).toBe(false);
      expect(view().help).toMatchObject({ ghost: true, pointer: true });
    };
    uncoached();
    await host.settle();
    expect(view().authoring?.state).toBe('recording');
    uncoached();
    for (const { beforeTick, input } of examplePlay(waveLane)) host.learnerScript.set(beforeTick, [input]);
    host.tickUntil(() => host.engine.currentTick === 120);
    uncoached();
    expect(view().recent).toEqual([]);

    session.stopRecording();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', authoring: { state: 'done' }, assisted: true });
    expect(session.getExampleTrack()).toMatchObject({ ghost: true });
  });

  it('is absent from a session given no authoring, as in a production build', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    expect(view().authoring).toBeNull();
    session.record();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', authoring: null });
    expect(host.input).toBe('blocked');
  });
});
