// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getFireballPerfectDodgeTiles } from '../../../../encounters/yamaP3/fireball';
import { stepMarksInput } from '../../../../hooks/trainingStepMarks';
import { setStorageNamespace } from '../../../../util/storage';
import { asPlayed, open } from '../../../__tests__/sessionFixtures';
import { saveArena } from '../../../__tests__/testEngine';
import type { Tile } from '../../../model';
import { variationName, variationsOf, walkTo } from '../../../tech';
import crashRead from '../crash-read.tech';
import { CRASH_LINES, type CrashSet, crashSetAimedIn } from '../crashAnswers';
import { crashSteps, minus } from '../crashStepControls';
import perfectDodge from '../perfect-dodge.tech';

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

/**
 * A whole burst in Guided on the mirrored route: every crash step to the other side of its line from
 * the example's, chained from where the last one left the learner, so each later set is aimed at a
 * tile the example never stood on. Each hold arises on its own tell with the line's instruction, the
 * prayer switch holds as before, and Guided finishes the burst with nothing failed.
 */
describe('a burst in Guided on the mirrored route', () => {
  for (const tech of [crashRead, perfectDodge]) {
    for (const [index, world] of variationsOf(tech).entries()) {
      it(`${tech.id}, ${variationName(world)}`, async () => {
        const { host, session, view } = open(tech, 'guided', { pickVariation: () => index });
        await host.settle();
        session.start();
        const [section] = world.sections;
        const steps = new Map(crashSteps(world, section.id).map((step) => [step.offset, step]));
        const holds: { tick: number; offset: number; prompt: string }[] = [];
        let start: number | null = null;
        for (;;) {
          host.tickUntil(() => view().guided?.state !== 'between');
          if (view().guided?.state !== 'holding') break;
          const hold = view().guided!.hold!;
          if (start === null) {
            start = hold.tick - hold.offset + 1;
            // Between holds the learner clicks Yama again as the example does.
            for (const input of section.example) {
              if (input.decision === undefined)
                host.learnerScript.set(start + input.beforeOffset, [asPlayed(input.input)]);
            }
          }
          holds.push({ tick: hold.tick, offset: hold.offset, prompt: hold.prompt });
          const step = steps.get(hold.offset);
          const marked = section.example.filter((input) => input.beforeOffset === hold.offset && input.decision);
          if (step === undefined) {
            for (const input of marked) host.learner(asPlayed(input.input));
          } else {
            const [x, y] = host.engine.getState().playerPosition;
            host.learner(walkTo(minus([x, y], minus(step.to, step.from))));
          }
          expect(view().guided?.hold?.wrong ?? null, `${hold.prompt} on ${hold.tick}`).toBeNull();
        }
        // Guided ends a one-shot drill done, not lost: nothing failed.
        expect(view().guided).toMatchObject({ state: 'done' });
        const lines = holds.filter((hold) => steps.has(hold.offset));
        // Three holds, each on its own set's tell: the sets are aimed 3 ticks apart, at the learner.
        expect(lines.map((hold) => hold.offset)).toEqual([...steps.keys()]);
        expect(lines.map((hold) => hold.tick - lines[0].tick)).toEqual([0, 3, 6]);
        for (const hold of lines) {
          expect(hold.prompt).toMatch(
            tech === perfectDodge
              ? /^One tile .* of the center fireball\.$/
              : /^Fireballs (north–south|east–west|diagonal): step to either side\.$/,
          );
        }
      });
    }
  }
});

/**
 * The owner's report: in Guided, a learner who has walked far from the start was still shown the
 * tile the example steps to (or one pulled toward it). A Shadow Crash is aimed at the learner's own
 * tile, so the marker, the instruction and what Guided takes all come from where they stand and the
 * line their fight dealt: one tile to the side of the center fireball, wherever that is.
 */
describe('a burst in Guided for a learner who has walked away', () => {
  const walks: readonly (readonly [string, Tile])[] = [
    ['three tiles east', [33, 36]],
    ['five tiles north', [30, 41]],
    ['far to the east', [44, 36]],
    ['far to the north-west', [22, 44]],
  ];
  for (const tech of [crashRead, perfectDodge]) {
    for (const [index, world] of variationsOf(tech).entries()) {
      for (const [name, to] of walks) {
        it(`${tech.id}, ${variationName(world)}, ${name}`, async () => {
          const { host, session, view } = open(tech, 'guided', { pickVariation: () => index });
          const sets = new Map<number, CrashSet>();
          const hits: number[] = [];
          host.subscribe((event) => {
            if (event.type !== 'tick') return;
            const aimed = crashSetAimedIn(event.sample);
            if (aimed !== null) sets.set(event.sample.tick, aimed);
            if (
              event.sample.state.damageHistory.some(
                (hit) => hit.tick === event.sample.tick && hit.targetId === 'player',
              )
            ) {
              hits.push(event.sample.tick);
            }
          });
          await host.settle();
          session.start();
          // Before the first Shadow Crash is aimed: off they go.
          host.learner(walkTo(to));
          const example = new Set(
            world.sections[0].example.flatMap((input) =>
              input.input.kind === 'walk' ? [input.input.to.join(',')] : [],
            ),
          );
          const seen: { tick: number; learner: Tile; marker: Tile; onExample: boolean }[] = [];
          for (;;) {
            host.tickUntil(() => view().guided?.state !== 'between', 60);
            if (view().guided?.state !== 'holding') break;
            const hold = view().guided!.hold!;
            const set = sets.get(hold.tick)!;
            const [x, y] = host.engine.getState().playerPosition;
            // The set is the learner's: aimed where they stood, and the hold names its line.
            expect(set, `no Shadow Crash aimed on the hold's tick ${hold.tick}`).toBeDefined();
            expect(hold.prompt).toContain(
              tech === perfectDodge ? CRASH_LINES[set.angle].across : CRASH_LINES[set.angle].name,
            );
            // What the scene is handed to mark: one tile to the side of that set's center fireball.
            const marks = stepMarksInput(view().stepMarks)?.marks ?? [];
            expect(marks).toHaveLength(1);
            const marker: Tile = [marks[0].step[0], marks[0].step[1]];
            const sides = getFireballPerfectDodgeTiles([set.center[0], set.center[1]], set.angle).map(String);
            expect(sides, `tick ${hold.tick}: the marker ${marker} for the set on ${set.center}`).toContain(
              String(marker),
            );
            seen.push({ tick: hold.tick, learner: [x, y], marker, onExample: example.has(marker.join(',')) });
            host.learner(walkTo(marker));
            expect(view().guided?.hold?.wrong ?? null, `the marked tile ${marker} on tick ${hold.tick}`).toBeNull();
          }
          expect(view().guided).toMatchObject({ state: 'done' });
          // Every set that was held for was dodged, and (for the perfect lesson) perfectly.
          expect(hits).toEqual([]);
          expect(seen.length).toBeGreaterThan(0);
          // Far from the start, no marker is one of the example's tiles: there is nothing of its route out here.
          if (Math.max(Math.abs(to[0] - 30), Math.abs(to[1] - 36)) > 4) {
            expect(seen.filter((hold) => hold.onExample)).toEqual([]);
            for (const hold of seen) {
              expect(
                Math.max(Math.abs(hold.marker[0] - hold.learner[0]), Math.abs(hold.marker[1] - hold.learner[1])),
              ).toBeLessThanOrEqual(3);
            }
          }
        });
      }
    }
  }
});
