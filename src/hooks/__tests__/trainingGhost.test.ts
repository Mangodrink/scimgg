// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getPlayerBlockAnimations } from '../../data/weaponAnimations';
import { type FakeFrame, FakeHost } from '../../training/__tests__/fakeHost';
import { open, prayerSwitch, waveLane } from '../../training/__tests__/sessionFixtures';
import { engineFor, saveArena } from '../../training/__tests__/testEngine';
import { createAuthoring } from '../../training/authoring';
import type { ActorFrame, PlayerCue } from '../../training/performance';
import { spokenTicks } from '../../training/reading';
import { TrainingSession } from '../../training/session';
import { walkTo } from '../../training/tech';
import { type ExampleTrack, upcomingFootprints } from '../../training/track';
import { PrayerType } from '../../types/simulation';
import { setStorageNamespace } from '../../util/storage';
import { GHOST_LABEL, GhostInputSource, ghostFrame, ghostFrames } from '../trainingGhost';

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

async function ghostedSolo(subject = waveLane) {
  const opened = open(subject);
  await opened.host.settle();
  opened.session.setHelp('ghost', true);
  opened.session.start();
  return opened;
}

describe("the ghost from a session's example track", () => {
  it('keeps one input while nothing in it changes, and a new identity on a re-arm', async () => {
    const { host, session, view } = await ghostedSolo();
    const source = new GhostInputSource('s1');
    const first = source.next(session.getExampleTrack(), view().tick)!;
    expect(first).toMatchObject({
      identity: `s1:${session.getExampleTrack()!.attempt}`,
      visible: true,
      label: GHOST_LABEL,
    });
    expect(source.next(session.getExampleTrack(), view().tick)).toBe(first);
    expect(first.frames).toBe(ghostFrames(session.getExampleTrack()!.frames));
    // A tick that brings the example's first steps into the lead: new footprints, the same source.
    host.tick();
    const ahead = source.next(session.getExampleTrack(), view().tick)!;
    expect(ahead).not.toBe(first);
    expect(ahead).toMatchObject({ identity: first.identity, frames: first.frames });
    expect(ahead.footprints).not.toEqual(first.footprints);
    expect(source.next(session.getExampleTrack(), view().tick)).toBe(ahead);

    session.restart();
    await host.settle();
    const rearmed = source.next(session.getExampleTrack(), view().tick)!;
    expect(rearmed.identity).not.toBe(first.identity);
    // The same performance: its frames are mapped once.
    expect(rearmed.frames).toBe(first.frames);
    // Another session's attempts count from the same start: its scope keeps them apart.
    expect(new GhostInputSource('s2').next(session.getExampleTrack(), view().tick)!.identity).not.toBe(
      rearmed.identity,
    );
  });

  it('runs on the example tick for the shown one, with its next footprints, re-aligned per cycle', async () => {
    const { host, session, view } = await ghostedSolo();
    const source = new GhostInputSource('s');
    host.tickUntil(() => host.engine.currentTick === 99);
    const atStart = source.next(session.getExampleTrack(), view().tick)!;
    expect(atStart.tickOffset).toBe(0);
    expect(atStart.footprints).toContainEqual([30, 38]);
    // Late into the fourth cycle, past the example's three: anchored on its last cycle.
    host.tickUntil(() => view().cycle?.number === 4);
    const late = source.next(session.getExampleTrack(), view().tick)!;
    expect(late.tickOffset).toBe(239 - 309);
    expect(late.identity).toBe(atStart.identity);
  });

  it('is hidden with the toggle off, in Watch, and while the example does not match', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    const source = new GhostInputSource('s');
    expect(source.next(session.getExampleTrack(), view().tick)).toMatchObject({ visible: false, footprints: [] });
    session.setHelp('ghost', true);
    expect(source.next(session.getExampleTrack(), view().tick)?.visible).toBe(true);
    session.watch();
    await host.settle();
    // The learner's own character is the demonstrator.
    expect(source.next(session.getExampleTrack(), view().tick)?.visible).toBe(false);

    const track = session.getExampleTrack()!;
    const diverged: ExampleTrack = {
      ...track,
      ghost: true,
      comparable: false,
      reason: 'The beat was aimed elsewhere.',
    };
    expect(source.next(diverged, view().tick)).toMatchObject({ visible: false, footprints: [] });
    expect(source.next(null, view().tick)).toBeNull();
  });

  it('says each decision prompt from the tick showing its tell, for as long as its words take to read', async () => {
    const switched = await ghostedSolo(prayerSwitch);
    // The tell shows on tick 19 and the switch lands before tick 20: said from 19, for its words' time.
    const prompt = 'Ranged tell: switch to Protect from Missiles.';
    expect(new GhostInputSource('s').next(switched.session.getExampleTrack(), switched.view().tick)?.speech).toEqual([
      { tick: 19, ticks: spokenTicks(prompt), text: prompt },
    ]);

    const { session, view } = await ghostedSolo(waveLane);
    const speech = new GhostInputSource('s').next(session.getExampleTrack(), view().tick)!.speech!;
    // Three marked crossings in each of three cycles; the unmarked return says nothing.
    expect(speech).toHaveLength(9);
    expect(speech.slice(0, 3)).toEqual([
      { tick: 99, ticks: 3, text: 'Wave four tiles ahead: run to the first marker.' },
      { tick: 112, ticks: 3, text: 'Next wave: run to the second marker.' },
      { tick: 118, ticks: 3, text: 'Last wave: run to the third marker.' },
    ]);
    // No two are up at once: each has run out before the next begins.
    const decisions = session.getExampleTrack()!.cues.filter((cue) => cue.prompt !== null);
    expect(speech).toEqual(
      decisions.map((cue) => ({ tick: cue.tick - 1, ticks: spokenTicks(cue.prompt!), text: cue.prompt })),
    );
    speech.forEach((line, at) => {
      if (at > 0) expect(line.tick).toBeGreaterThanOrEqual(speech[at - 1].tick + speech[at - 1].ticks);
    });
  });

  it('keeps one speech list while the performance stands, and says nothing while hidden', async () => {
    const { host, session, view } = await ghostedSolo();
    const source = new GhostInputSource('s');
    const first = source.next(session.getExampleTrack(), view().tick)!;
    host.tick();
    const ahead = source.next(session.getExampleTrack(), view().tick)!;
    expect(ahead).not.toBe(first);
    expect(ahead.speech).toBe(first.speech);
    session.restart();
    await host.settle();
    expect(source.next(session.getExampleTrack(), view().tick)!.speech).toBe(first.speech);

    session.setHelp('ghost', false);
    const hidden = source.next(session.getExampleTrack(), view().tick)!;
    expect(hidden).toMatchObject({ visible: false, speech: [], footprints: [] });
    expect(source.next(session.getExampleTrack(), view().tick)).toBe(hidden);
    session.setHelp('ghost', true);
    expect(source.next(session.getExampleTrack(), view().tick)!.speech).toBe(first.speech);
  });

  it('shows nothing of the old example while a take is recorded, with the ghost toggle on', async () => {
    const host = new FakeHost(engineFor(waveLane));
    const session = new TrainingSession<FakeFrame>(waveLane, host, 'solo', {
      authoring: createAuthoring((play) => play(host.engine)),
    });
    await host.settle();
    session.setHelp('ghost', true);
    const source = new GhostInputSource('s');
    expect(source.next(session.getExampleTrack(), session.getSnapshot().tick)).toMatchObject({ visible: true });
    session.record();
    await host.settle();
    host.tickUntil(() => host.engine.currentTick === 99);
    expect(session.getSnapshot().authoring?.state).toBe('recording');
    expect(source.next(session.getExampleTrack(), session.getSnapshot().tick)).toMatchObject({
      visible: false,
      footprints: [],
      speech: [],
    });
  });

  it("is shown in Review at the reviewed frame, aligned on the missed cycle's start", async () => {
    const { host, session, view } = await ghostedSolo();
    host.tickUntil(() => view().lastVerdict?.passed === false);
    session.review();
    const source = new GhostInputSource('s');
    const reviewed = source.next(session.getExampleTrack(), view().tick)!;
    const { alignment } = session.getExampleTrack()!;
    expect(reviewed).toMatchObject({ visible: true, tickOffset: alignment.exampleTick - alignment.learnerTick });
    expect(reviewed.footprints).toEqual(upcomingFootprints(session.getExampleTrack()!, view().tick!));
    // Scrubbed to another frame: the same ghost, its next steps from that frame's tick.
    const before = view().tick;
    session.seek(4);
    expect(view().tick).not.toBe(before);
    const scrubbed = source.next(session.getExampleTrack(), view().tick)!;
    expect(scrubbed).toMatchObject({ identity: reviewed.identity, visible: true });
    expect(scrubbed.footprints).toEqual(upcomingFootprints(session.getExampleTrack()!, view().tick!));
  });
});

describe('frame mapping', () => {
  const base: ActorFrame = {
    tick: 40,
    previousTile: [10, 10],
    tile: [10, 12],
    path: [
      [10, 11],
      [10, 12],
    ],
    facing: 1024,
    moving: true,
    running: true,
    runEnabled: true,
    target: null,
    equipment: { weapon: 20997 },
    inventory: [],
    prayers: { protection: PrayerType.ProtectRange, boosts: [PrayerType.Rigour], independent: [] },
    cues: [],
    intents: [walkTo([10, 12])],
  };

  it('carries the prayer overhead, the walk click and the tile facts', () => {
    expect(ghostFrame(base)).toEqual({
      tick: 40,
      previousTile: [10, 10],
      tile: [10, 12],
      path: [
        [10, 11],
        [10, 12],
      ],
      facing: 1024,
      running: true,
      attackTarget: null,
      equipment: { weapon: 20997 },
      overheadPrayer: PrayerType.ProtectRange,
      cues: [],
      clicks: [{ tile: [10, 12] }],
    });
    expect(ghostFrame({ ...base, prayers: { ...base.prayers, protection: null } }).overheadPrayer).toBeNull();
  });

  it('carries a gear change, and flinches with the gear worn after the tick', () => {
    const shield = 22322;
    const hit = {
      type: 'hit_applied',
      tick: 41,
      targetId: 'player',
      sourceId: 'yama',
      damage: 12,
    } as unknown as PlayerCue;
    const equipped = { type: 'item_equipped', tick: 41 } as unknown as PlayerCue;
    const swapped = ghostFrame({
      ...base,
      tick: 41,
      equipment: { weapon: 4151, shield },
      cues: [equipped, hit],
      intents: [
        { kind: 'action', action: { type: 'equipFromInventory', inventoryIndex: 2, itemId: 4151, slot: 'weapon' } },
      ],
    });
    expect(swapped.equipment).toEqual({ weapon: 4151, shield });
    expect(swapped.cues).toEqual([{ kind: 'block', sequenceIds: getPlayerBlockAnimations(4151, shield) }]);
    // Only ground clicks have a tile to cross.
    expect(swapped.clicks).toEqual([]);
  });
});
