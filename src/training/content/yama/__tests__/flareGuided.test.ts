// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isCoreEvent } from '../../../../core/events/types';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import type { TakeInput, Tech } from '../../../model';
import { TrainingSession } from '../../../session';
import type { NoteView } from '../../../sessionView';
import { protect, variationsOf, walkTo } from '../../../tech';
import { phase3 } from '../binding';
import flarePair from '../flare-pair.tech';
import { HOME } from '../learnerPath';
import mageFlares from '../mage-flares.tech';

/**
 * The void flares in Guided, as a learner who does exactly what each hold asks and nothing else, with
 * their attack coming round on other ticks than the example's. The click on the second flare is asked
 * for when their own cast at the first has left, never before: asked sooner, following the hold would
 * take the cast off the first flare and leave it to explode. The one-cast kill needs the game's item stats.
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

let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (itemStatsAvailable()) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);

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

const FLARE_PROMPTS = ['Flare: attack it.', 'Other flare: attack it.'];
const BACK_PROMPT = 'Attack Yama again.';
const BACK_ADVICE = 'Once both flares are dead, attack Yama again.';
const YAMA_CLICK = JSON.stringify(phase3.attackYama);

/** The hold that asks for the second flare: the second of the pair's two flare prompts. */
function secondFlareHold(played: Played) {
  return played.holds.filter((hold) => FLARE_PROMPTS.includes(hold.text))[1];
}

interface Played {
  /** Each hold's instructions with its tick, in order. */
  readonly holds: { readonly tick: number; readonly text: string }[];
  /** The ticks the learner's casts at each flare left on, by flare id, in order of first cast. */
  readonly casts: Map<string, number[]>;
  readonly exploded: number[];
  readonly notes: NoteView[];
  readonly spawned: number;
}

/**
 * Plays `lesson` in Guided to the end of the first pair of flares. Before the pair appears the learner
 * steps off and clicks Yama again `late` ticks later, so their casts come round that much after the
 * example's. They take the `first` flare of the pair (0 or 1) when asked to attack one.
 */
async function playPair(lesson: Tech, options: { readonly late: number; readonly first: 0 | 1 }): Promise<Played> {
  const [world] = variationsOf(lesson);
  const host = new FakeHost(engineFor(world, itemStats));
  const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', { pickVariation: () => 0 });
  const view = () => session.getSnapshot();
  const played: Played & { spawned: number } = { holds: [], casts: new Map(), exploded: [], notes: [], spawned: -1 };
  let flares: string[] = [];
  let clicked = 0;
  session.subscribe(() => {
    const { note } = view();
    if (note !== null && played.notes.at(-1) !== note) played.notes.push(note);
  });
  host.subscribe((event) => {
    if (event.type !== 'tick') return;
    for (const each of event.sample.events) {
      if (each.type === 'voidflare_spawned' && typeof each.flareId === 'string') {
        if (flares.length < 2) flares = [...flares, each.flareId];
        if (played.spawned < 0) played.spawned = event.sample.tick;
      }
      if (each.type === 'voidflare_exploded') played.exploded.push(event.sample.tick);
      if (isCoreEvent(each, 'attack_started') && each.sourceId === 'player' && flares.includes(each.targetId)) {
        played.casts.set(each.targetId, [...(played.casts.get(each.targetId) ?? []), event.sample.tick]);
      }
    }
  });
  await host.settle();
  session.start();

  const attack = (targetId: string): TakeInput => ({ kind: 'action', action: { type: 'attackTarget', targetId } });
  const answer = (text: string): TakeInput | null => {
    if (text.includes('Protect from Magic')) return protect('magic');
    if (text.includes('Protect from Missiles')) return protect('range');
    if (text.includes('Mark of Darkness')) return phase3.markOfDarkness;
    if (text === phase3.firstAttackPrompt || text === BACK_PROMPT) return phase3.attackYama;
    // Either flare prompt: the flare chosen first, then the other. (Taking the example's second flare
    // first swaps the two steps, prompts included, so the words alone do not say which hold this is.)
    if (FLARE_PROMPTS.includes(text)) return attack(flares[clicked++ === 0 ? options.first : 1 - options.first]);
    return null;
  };

  // Off Yama and back on, `late` ticks after the learner gets control: their cooldown now runs late.
  let shifted = options.late === 0;
  const control = view().tick ?? 0;
  const end = () => played.spawned >= 0 && (view().tick ?? 0) > played.spawned + 28;
  for (let ticks = 0; ticks < 400 && !end() && view().guided?.state !== 'done'; ticks++) {
    if (view().phase === 'holding') {
      const hold = view().guided!.hold!;
      for (const step of hold.steps) {
        if (view().phase !== 'holding') break;
        played.holds.push({ tick: hold.tick, text: step.text });
        const input = answer(step.text);
        // A step this learner cannot read (a Shadow Crash or wave step in the layered lesson): its marked tile.
        const mark = view().stepMarks?.[0];
        if (input !== null) host.learner(input);
        else if (mark !== undefined) host.learner(walkTo(mark.step));
      }
      expect(view().phase, `the hold on tick ${hold.tick} (${hold.prompt})`).not.toBe('holding');
    } else if (!shifted && played.spawned < 0 && lesson === flarePair) {
      const tick = view().tick ?? 0;
      if (tick === control) host.learner(walkTo([HOME[0] + 1, HOME[1]]));
      if (tick === control + options.late) {
        host.learner(phase3.attackYama);
        shifted = true;
      }
    }
    expect(host.tick()).toBe(true);
  }
  session.exit();
  return played;
}

describe.skipIf(!itemStatsAvailable())('the void flares in Guided, following only the holds', () => {
  it('with the example’s own timing, asks for the second flare on the tick the cast at the first leaves', async () => {
    const played = await playPair(flarePair, { late: 0, first: 0 });
    const next = secondFlareHold(played);
    expect(next.text).toBe('Other flare: attack it.');
    const [firstCast] = [...played.casts.values()][0];
    expect(firstCast).toBe(played.spawned + 5);
    expect(next.tick).toBe(firstCast);
    expect([...played.casts.values()].map((casts) => casts.length)).toEqual([1, 1]);
    expect(played.exploded).toEqual([]);
    expect(played.notes.filter((note) => note.kind === 'miss')).toEqual([]);
  });

  for (const first of [0, 1] as const) {
    for (const late of [1, 2, 3]) {
      it(`with casts coming round ${late} tick(s) later and flare ${first + 1} first, waits for the learner’s own cast`, async () => {
        const played = await playPair(flarePair, { late, first });
        const next = secondFlareHold(played);
        const [[, [firstCast]]] = [...played.casts];
        // Later than the example's cast (the pair's fifth tick), and the hold comes with it, not before.
        expect(firstCast).toBeGreaterThan(played.spawned + 5);
        expect(next.tick).toBe(firstCast);
        // Following it kills both, one cast each, before the fuse.
        expect([...played.casts.values()].map((casts) => casts.length)).toEqual([1, 1]);
        expect(played.exploded).toEqual([]);
        expect(played.notes.filter((note) => note.kind === 'miss')).toEqual([]);
      });
    }
  }

  // A learner who clicks Yama only when asked has a cast ready as the flares become clickable: it leaves
  // on the tick the click lands, before the example's tell for the second flare. The hold then comes
  // once the cast has landed (the binding reads the fight a tick at a time, so a tick or two after it
  // left), still ticks before the next cast is ready.
  it('in the layered lesson, where the learner’s cast leaves sooner than the example’s, asks once it has landed', async () => {
    const played = await playPair(mageFlares, { late: 0, first: 0 });
    const next = secondFlareHold(played);
    const [[, [firstCast]]] = [...played.casts];
    expect(firstCast).toBeLessThan(played.spawned + 5);
    expect(next.tick).toBeGreaterThan(firstCast);
    expect(next.tick).toBeLessThanOrEqual(firstCast + 2);
    expect([...played.casts.values()].map((casts) => casts.length)).toEqual([1, 1]);
    expect(played.exploded).toEqual([]);
  });

  // Following the guidance is enough: the click back on Yama is asked for, once the pair is dead.
  it('in the layered lesson, asks for the click back on Yama once both flares are dead, and reminds of nothing after it', async () => {
    const played = await playPair(mageFlares, { late: 0, first: 0 });
    const asked = played.holds.filter((hold) => hold.text === BACK_PROMPT);
    expect(asked).toHaveLength(1);
    // After the second flare's cast has left and landed: neither flare is alive to be left standing.
    const lastCast = Math.max(...[...played.casts.values()].flat());
    expect(asked[0].tick).toBeGreaterThan(lastCast);
    expect(asked[0].tick).toBeLessThanOrEqual(lastCast + 3);
    expect(played.notes.map((note) => note.text)).not.toContain(BACK_ADVICE);
    // The lesson of the pair alone does not ask: its reminder is unchanged.
    const alone = await playPair(flarePair, { late: 0, first: 0 });
    expect(alone.holds.filter((hold) => hold.text === BACK_PROMPT)).toEqual([]);
  });

  // A Drill's learner who does not click Yama again is told why in words that are true of the cause:
  // a step before the flares, the flares after them.
  it('reminds a learner who left Yama after the flares in its own words, never the step’s', () => {
    for (const world of variationsOf(mageFlares)) {
      // The example with no click on Yama but the first: off him after the first step, and after the flares.
      const example = exampleTake(world);
      const take = Object.fromEntries(
        Object.entries(example).map(([section, inputs]) => [
          section,
          inputs.filter(
            (input) => input.decision === phase3.firstAttackPrompt || JSON.stringify(input.input) !== YAMA_CLICK,
          ),
        ]),
      );
      const said: { name: string; advice: string; onFlare: boolean; flareAlive: boolean }[] = [];
      runAttempt(engineFor(world, itemStats), world, scriptedPerformer(take, world), ({ sample, update }) => {
        if (update.reminder === null || !update.reminder.name.startsWith('stopped attacking')) return;
        const last = sample.state.lastAttackTarget;
        said.push({
          name: update.reminder.name,
          advice: update.reminder.advice,
          onFlare: last !== null && last !== 'yama',
          flareAlive: sample.state.npcs.some((npc) => npc.archetypeId === 'voidflare' && npc.alive),
        });
      });
      const step = {
        name: 'stopped attacking',
        advice: 'A step cancels your attack. Click Yama again after each step.',
      };
      const flares = { name: 'stopped attacking after the flares', advice: BACK_ADVICE };
      // Before the first pair, a step was the cause; from the first cast at a flare on, never again.
      expect(said[0]).toEqual({ ...step, onFlare: false, flareAlive: false });
      expect(said.filter((each) => each.name === flares.name).length).toBeGreaterThan(0);
      for (const each of said) {
        expect(each).toEqual(
          each.onFlare
            ? { ...flares, onFlare: true, flareAlive: false }
            : { ...step, onFlare: false, flareAlive: false },
        );
      }
      // The example itself, which clicks back, is told neither.
      const clean: string[] = [];
      runAttempt(engineFor(world, itemStats), world, scriptedPerformer(example, world), ({ update }) => {
        if (update.reminder !== null) clean.push(update.reminder.name);
      });
      expect(clean).toEqual([]);
    }
  });
});
