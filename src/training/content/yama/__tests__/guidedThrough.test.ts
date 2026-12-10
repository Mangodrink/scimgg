// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { asPlayed } from '../../../__tests__/sessionFixtures';
import {
  engineFor,
  itemStatsAvailable,
  loadItemStats,
  reliesOnItemStats,
  saveArena,
} from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { NOTHING_ANSWERS } from '../../../guided';
import { practicesOpenEnded } from '../../../judge';
import type { OffsetInput, TakeInput, Tech } from '../../../model';
import { TrainingSession } from '../../../session';
import type { TrainingSessionView } from '../../../sessionView';
import { sectionCycles, variationName, variationsOf, walkTo } from '../../../tech';
import { HOME } from '../learnerPath';

/** A flare dies to one cast only on the gear's real numbers: those lessons need the pinned cache. */
const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);

/**
 * Node, not a DOM environment, so the pinned cache loads as the contract's does; the session's saved
 * settings go to a fresh in-memory store per test.
 */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

const NEIGHBORS = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
] as const;

const isAttackOnYama = ({ input }: OffsetInput) =>
  input.kind === 'action' && input.action.type === 'attackTarget' && input.action.targetId === 'yama';

/**
 * Every Yama lesson in Guided, each world, played as a learner who answers every decision Guided
 * holds and never clicks Yama unless a hold asks for it: the example's other supporting inputs (a
 * step back home) are made, its supporting clicks on Yama never. Nothing that comes of it (the
 * reminder to keep attacking, a miss) stops Guided: every decision of every cycle played is held or,
 * where the binding says it asks nothing then, skipped with its reason; never given up on, and the
 * run is never restarted. A one-attempt lesson plays to its authored end; open-ended practice through
 * its authored loops. What leaving a click on Yama out costs (advice, never a miss) is each lesson's
 * own control.
 */
describe('Guided, clicking Yama only when a hold asks', () => {
  const lessons = TECHS.filter((tech) => tech.id.startsWith('yama-'));

  for (const lesson of lessons) {
    for (const [index, world] of variationsOf(lesson).entries()) {
      it.skipIf(reliesOnItemStats(world) && !WITH_ITEM_STATS)(
        `${lesson.id}, ${variationName(world) ?? 'its world'}`,
        async () => {
          const host = new FakeHost(engineFor(lesson, reliesOnItemStats(world) ? itemStats : null));
          const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', { pickVariation: () => index });
          const views: TrainingSessionView[] = [];
          session.subscribe(() => views.push(session.getSnapshot()));
          const view = () => session.getSnapshot();
          await host.settle();
          session.start();
          const result = playGuided(world, host, view);
          // Each decision of each cycle played: held, or skipped by the binding with its reason; or a
          // step back the learner, wherever the cycle has left them, already answers by standing still.
          for (const [key, decisions] of result.decisions) {
            const met = new Set([...(result.held.get(key) ?? []), ...(result.skipped.get(key) ?? [])]);
            const section = key.split(':')[0];
            expect(
              [...decisions].filter((offset) => !met.has(offset) && !isReturnAt(world, section, offset)),
              `${key}: decisions neither held nor skipped`,
            ).toEqual([]);
          }
          expect(result.decisions.size).toBeGreaterThan(0);
          const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
          expect(notes.filter((note) => note.kind === 'restarted' || note.kind === 'unguided')).toEqual([]);
          if (!practicesOpenEnded(lesson)) {
            expect(view().guided).toMatchObject({ state: 'done', playedThrough: true });
          }
        },
      );
    }
  }
});

const WAVE_PROMPT = 'Wave: step into it.';
const RETURN_PROMPT = 'Back to your tile.';
const BACK_PROMPT = 'Attack Yama again.';

/** Whether the example's decision at `offset` of `sectionId` is a step back before a following wave. */
function isReturnAt(world: Tech, sectionId: string, offset: number): boolean {
  return world.sections
    .find((section) => section.id === sectionId)!
    .example.some((input) => input.beforeOffset === offset && input.decision === RETURN_PROMPT);
}

const WAVE_LESSONS = TECHS.filter((tech) => tech.id.startsWith('yama-') && tech.sections.some(hasWaveStep));

describe('the step back after a wave, as the wave lessons author it', () => {
  // Every lesson with a wave step, found by its prompt: a new one is covered without being listed.
  it('covers at least one lesson with a wave step', () => {
    expect(WAVE_LESSONS.length).toBeGreaterThan(0);
  });

  it('is a decision where another wave follows in the section, and a supporting input where none does', () => {
    let decided = 0;
    let supporting = 0;
    for (const lesson of WAVE_LESSONS) {
      for (const world of variationsOf(lesson)) {
        for (const section of world.sections) {
          const walks = section.example.filter((input) => input.input.kind === 'walk');
          walks.forEach((input, index) => {
            const back = walks[index + 1];
            // The walk straight after a wave step, home: the step back. After a wave inside a burst
            // the next walk is a Shadow Crash step instead, and the crash steps lead home.
            if (input.decision !== WAVE_PROMPT || back === undefined) return;
            if (/^Fireballs /.test(back.decision ?? '')) return;
            expect(back.input).toEqual(walkTo(HOME));
            const waveFollows = walks.slice(index + 2).some((later) => later.decision === WAVE_PROMPT);
            expect(back.decision, `${world.id} ${section.id} +${back.beforeOffset}`).toBe(
              waveFollows ? RETURN_PROMPT : undefined,
            );
            if (waveFollows) decided++;
            else supporting++;
          });
        }
      }
    }
    expect(decided).toBeGreaterThan(0);
    expect(supporting).toBeGreaterThan(0);
  });
});

/**
 * The wave lessons in Guided, each world, played as a learner who runs two tiles through every wave
 * (one past the example's one-tile step) and walks back only when Guided holds for it, answering with
 * the example's own click; they keep attacking Yama. Where another wave follows close behind, the step
 * back is held: left two tiles toward the waves, the next one would reach them on the tick after its
 * tell, before any click could land. So every later decision is held from where they stand, no wave
 * hits them, and nothing is ever unanswerable, to the authored end.
 */
describe('Guided, running two tiles through every wave and walking back only when held', () => {
  for (const lesson of WAVE_LESSONS) {
    for (const [index, world] of variationsOf(lesson).entries()) {
      it.skipIf(reliesOnItemStats(world) && !WITH_ITEM_STATS)(
        `${lesson.id}, ${variationName(world) ?? 'its world'}`,
        async () => {
          // The example steps one tile south into every wave, from home: two tiles is one past it.
          for (const section of world.sections) {
            for (const input of section.example.filter((each) => each.decision === WAVE_PROMPT)) {
              expect(input.input).toEqual(walkTo([HOME[0], HOME[1] - 1]));
            }
          }
          const host = new FakeHost(engineFor(lesson, reliesOnItemStats(world) ? itemStats : null));
          const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', { pickVariation: () => index });
          const views: TrainingSessionView[] = [];
          session.subscribe(() => views.push(session.getSnapshot()));
          const view = () => session.getSnapshot();
          await host.settle();
          session.start();
          const started = view().tick ?? 0;
          const result = playGuided(world, host, view, { walksHome: false });
          const notes = views.flatMap((shown) => (shown.note === null ? [] : [shown.note]));
          expect(notes.filter((note) => note.kind === 'restarted' || note.kind === 'unguided')).toEqual([]);
          // Every wave was run two tiles through, and every step back the world asks for held from two tiles out.
          expect(result.waves.length).toBeGreaterThan(0);
          expect(result.waves.filter((wave) => wave.answer !== 'two tiles')).toEqual([]);
          const asksBack = world.sections.some((section) =>
            section.example.some((input) => input.decision === RETURN_PROMPT),
          );
          expect(result.returns.length > 0).toBe(asksBack);
          // Marked on the example's own home tile, which answers from there.
          for (const back of result.returns) {
            expect(back).toEqual({ from: [HOME[0], HOME[1] - 2], marked: HOME, answered: true });
          }
          // Never hit by a wave, and nothing skipped but a prayer already up: no "nothing answers" line.
          const waveHits = host.engine
            .getState()
            .damageHistory.filter((hit) => hit.targetId === 'player' && hit.source === 'Waves' && hit.tick > started);
          expect(waveHits).toEqual([]);
          expect(result.skips.filter((skip) => !skip.reason.endsWith('is already on.'))).toEqual([]);
          expect(views.some((shown) => shown.guided?.skipped?.reason === NOTHING_ANSWERS)).toBe(false);
          // Each decision of each cycle played: held or skipped, to the authored end.
          for (const [key, decisions] of result.decisions) {
            const met = new Set([...(result.held.get(key) ?? []), ...(result.skipped.get(key) ?? [])]);
            expect(
              [...decisions].filter((offset) => !met.has(offset)),
              `${key}: decisions neither held nor skipped`,
            ).toEqual([]);
          }
        },
      );
    }
  }
});

function hasWaveStep(section: Tech['sections'][number]): boolean {
  return section.example.some((input) => input.decision === WAVE_PROMPT);
}

type Host = FakeHost;

/**
 * Answers a held ground click: `click` (the example's, or the learner's own), else the step marker's
 * tile, which must be taken, else, where there is no marker, the tiles around the learner. Past the
 * loops whose lines the example was planned on, or from a tile other than the example's, the example's
 * click may not answer: the learner does as the hold says.
 */
function answerStep(host: Host, view: () => TrainingSessionView, click: TakeInput, answered: () => boolean): void {
  host.learner(click);
  if (answered()) return;
  const mark = view().stepMarks?.[0];
  if (mark !== undefined) {
    host.learner(walkTo(mark.step));
    expect(answered(), `the marked tile [${mark.step.join(',')}] was refused: ${view().guided?.hold?.wrong}`).toBe(
      true,
    );
    return;
  }
  const [x, y] = host.engine.getState().playerPosition;
  for (const [dx, dy] of NEIGHBORS) {
    if (answered()) break;
    host.learner(walkTo([x + dx, y + dy]));
  }
}

/**
 * Plays `world` in Guided as described above; by `sectionId:cycle`, its decisions and what became of
 * them. With `walksHome: false` the learner makes no supporting walk (the step back home after the
 * last wave of a cycle), keeps attacking Yama, and runs two tiles through each wave from where they stand.
 */
function playGuided(
  world: Tech,
  host: Host,
  view: () => TrainingSessionView,
  options: { readonly walksHome: boolean } = { walksHome: true },
) {
  const decisions = new Map<string, Set<number>>();
  const held = new Map<string, Set<number>>();
  const skipped = new Map<string, Set<number>>();
  const skips: { tick: number; reason: string; prompt: string; at: readonly number[] }[] = [];
  const waves: { from: readonly number[]; answer: 'two tiles' | 'other' }[] = [];
  const returns: { from: readonly number[]; marked: readonly number[] | null; answered: boolean }[] = [];
  const starts = new Map<string, number>();
  const last = world.sections[world.sections.length - 1];
  // Open-ended practice plays on past its authored loops: those are enough.
  const authored = (sectionId: string, cycle: number) =>
    !practicesOpenEnded(world) || sectionId !== last.id || cycle <= sectionCycles(last);
  const example = (sectionId: string) => world.sections.find((section) => section.id === sectionId)!.example;
  const add = (map: Map<string, Set<number>>, key: string, offset: number) =>
    map.set(key, (map.get(key) ?? new Set()).add(offset));

  /** A new cycle: its supporting inputs other than clicks on Yama are scripted, and its decisions listed. */
  const follow = (): boolean => {
    const cycle = view().cycle;
    if (cycle === null || cycle.sectionId === 'entry') return false;
    const key = `${cycle.sectionId}:${cycle.number}`;
    if (!authored(cycle.sectionId, cycle.number)) return true;
    if (!starts.has(key)) {
      const start = view().tick! - cycle.offset;
      starts.set(key, start);
      for (const input of example(cycle.sectionId)) {
        if (input.decision !== undefined) add(decisions, key, input.beforeOffset);
        else if (
          options.walksHome ? !isAttackOnYama(input) && input.input.kind !== 'spawned' : input.input.kind !== 'walk'
        ) {
          const at = start + input.beforeOffset;
          host.learnerScript.set(at, [...(host.learnerScript.get(at) ?? []), asPlayed(input.input)]);
        }
      }
    }
    const skip = view().guided?.skipped ?? null;
    if (skip !== null && skip.tick >= starts.get(key)!) {
      const offset = skip.tick + 1 - starts.get(key)!;
      if (!skipped.get(key)?.has(offset)) {
        const [x, y] = host.engine.getState().playerPosition;
        skips.push({ tick: skip.tick, reason: skip.reason, prompt: skip.prompt, at: [x, y] });
      }
      add(skipped, key, offset);
    }
    return false;
  };

  for (;;) {
    let past = false;
    host.tickUntil(() => {
      past = follow();
      return past || view().phase === 'holding' || view().guided?.state === 'done';
    }, 2000);
    if (past || view().guided?.state === 'done') break;
    const hold = view().guided!.hold!;
    const key = `${hold.sectionId}:${hold.cycle}`;
    add(held, key, hold.offset);
    const done = () => view().guided?.hold?.steps.filter((step) => step.done).length ?? 0;
    const liveFlares = () =>
      host.engine
        .getState()
        .npcs.filter((npc) => npc.archetypeId === 'voidflare' && npc.alive)
        .map((npc) => npc.id);
    // A decision that waited for its moment in this fight (the click on the second flare, until the
    // cast at the first has left; the click back on Yama, until the pair is dead) is held on a later
    // tell than the example's, before that tell's own: it counts as held where the example marks it,
    // and is answered first.
    const here = example(hold.sectionId).filter((each) => each.beforeOffset === hold.offset);
    for (const step of hold.steps) {
      if (here.some((input) => input.decision === step.text)) continue;
      if (step.text !== 'Other flare: attack it.' && step.text !== BACK_PROMPT) continue;
      const waited = example(hold.sectionId)
        .filter((input) => input.decision === step.text && input.beforeOffset < hold.offset)
        .at(-1);
      if (waited !== undefined) add(held, key, waited.beforeOffset);
      const before = done();
      if (step.text === BACK_PROMPT) {
        host.learner({ kind: 'action', action: { type: 'attackTarget', targetId: 'yama' } });
        continue;
      }
      for (const id of liveFlares()) {
        if (view().phase !== 'holding' || done() > before) break;
        host.learner({ kind: 'action', action: { type: 'attackTarget', targetId: id } });
      }
    }
    // Each decision on this tell, in order: the part the binding skipped is refused and passed over.
    for (const input of here) {
      if (input.decision === undefined || view().phase !== 'holding') continue;
      const before = done();
      if (input.input.kind !== 'spawned') {
        if (input.input.kind !== 'walk') {
          host.learner(asPlayed(input.input));
          continue;
        }
        const answered = () => view().phase !== 'holding' || done() > before;
        if (!options.walksHome && input.decision === WAVE_PROMPT) {
          const [x, y] = host.engine.getState().playerPosition;
          host.learner(walkTo([x, y - 2]));
          waves.push({ from: [x, y], answer: answered() ? 'two tiles' : 'other' });
        }
        if (input.decision === RETURN_PROMPT) {
          // The example's own click home, from wherever the learner stands.
          const [x, y] = host.engine.getState().playerPosition;
          const marked = view().stepMarks?.[0]?.step ?? null;
          host.learner(asPlayed(input.input));
          returns.push({ from: [x, y], marked, answered: answered() });
        }
        if (!answered()) answerStep(host, view, asPlayed(input.input), answered);
        continue;
      }
      // A flare by its id in this fight: any live one Guided takes (it swaps the order as a learner may).
      for (const id of liveFlares()) {
        if (view().phase !== 'holding' || done() > before) break;
        host.learner({ kind: 'action', action: { type: 'attackTarget', targetId: id } });
      }
    }
    // A ground click the learner's own fight asks for where the example marks none (a Shadow Crash set
    // the example's step into the wave had already cleared): the marked tile.
    const due = view().stepMarks?.[0];
    if (view().phase === 'holding' && due !== undefined) host.learner(walkTo(due.step));
    expect(view().phase, `the hold on ${hold.tick} (${hold.prompt}) was never answered`).not.toBe('holding');
  }
  // A decision whose tell the run's end came on or before was never due.
  const end = view().tick!;
  for (const [key, offsets] of decisions) {
    const start = starts.get(key)!;
    decisions.set(key, new Set([...offsets].filter((offset) => start + offset - 1 < end)));
  }
  return { decisions, held, skipped, skips, waves, returns };
}
