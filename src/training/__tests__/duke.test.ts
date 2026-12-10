import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DUKE_AUDIO_EVENT } from '../../types/duke';
import { exampleTake, runAttempt, scriptedPerformer } from '../driver';
import type { Sample, Take } from '../model';
import { retainSample } from '../sample';
import gazeCoverControls from './fixtures/duke/gaze-cover.controls';
import gazeCover from './fixtures/duke/gaze-cover.tech';
import { asPlayed } from './sessionFixtures';
import { engineFor, saveArena } from './testEngine';

/** Engine facts behind the Duke gaze fixture (the framework's second encounter), beyond the verdicts its controls pin. */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

function control(name: string): Take {
  const found = gazeCoverControls.controls.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`no control '${name}'`);
  return found.take;
}

function cues(sample: Sample): unknown[] {
  return sample.events.flatMap((event) => (event.type === DUKE_AUDIO_EVENT ? [event.cue] : []));
}

/** The attempt, then one more tick of the same fight, where a failed check's damage lands. */
function attemptAndAftermath(take: Take) {
  const engine = engineFor(gazeCover);
  const samples: Sample[] = [];
  const attempt = runAttempt(engine, gazeCover, scriptedPerformer(take), ({ sample }) =>
    samples.push(retainSample(sample)),
  );
  const [x, y] = engine.getState().playerPosition;
  engine.advanceTick([x, y]);
  const gazeHits = engine
    .getState()
    .damageHistory.filter((hit) => hit.targetId === 'player' && hit.source === 'Freezing Gaze')
    .map((hit) => hit.tick);
  return { attempt, samples, gazeHits };
}

describe('duke-gaze-cover', () => {
  it('starts on the gaze on tick 26 and passes on the cover check on tick 30, taking no gaze hit', () => {
    const { attempt, samples, gazeHits } = attemptAndAftermath(exampleTake(gazeCover));
    expect(attempt.cycles.map((cycle) => cycle.startTick)).toEqual([26]);
    expect(attempt.verdict).toEqual({ passed: true, tick: 30 });
    expect(samples.map((sample) => [sample.tick, sample.state.playerPosition, cues(sample)])).toEqual([
      [26, [28, 51], expect.arrayContaining(['gazeWindup'])],
      [27, [27, 51], []],
      [28, [27, 51], ['ventIdle']],
      [29, [27, 51], []],
      [30, [27, 51], ['gazeAvoided']],
    ]);
    expect(gazeHits).toEqual([]);
  });

  it('fails standing still on the failed check, a tick before the gaze hits', () => {
    const { attempt, gazeHits } = attemptAndAftermath({});
    expect(attempt.verdict).toMatchObject({ passed: false, tick: 30 });
    expect(gazeHits).toEqual([31]);
  });

  it('explains a miss in player terms: the tell, how long after it, and the pillar', () => {
    const reason = (take: Take) => {
      const { verdict } = runAttempt(engineFor(gazeCover), gazeCover, scriptedPerformer(take));
      return verdict.passed ? null : verdict.reason;
    };
    expect(reason({})).toBe(
      "Duke's Freezing Gaze caught you in the open, 4 ticks after his eyes opened. Step onto the tile right behind a pillar as soon as his eyes open.",
    );
    expect(reason(control('a row too far back'))).toBe(reason({}));
    // Shown standing in cover on the check tick, so the reason says why that did not count.
    const late =
      'You reached cover one tick too late: Duke looked 4 ticks after his eyes opened. Step behind a pillar as soon as his eyes open.';
    expect(reason(control('west pillar, stepped before tick 30'))).toBe(late);
    expect(reason(control('east pillar from the west end of the lane'))).toBe(late);
  });

  it('keeps the tile left on the check tick in the sample: the one Duke checked', () => {
    const { samples } = attemptAndAftermath(control('west pillar, stepped before tick 30'));
    const check = samples.find((sample) => sample.tick === 30)!;
    expect(cues(check)).toContain('gazeFailed');
    expect(check.state.playerPreviousPosition).toEqual([28, 51]);
    expect(check.state.playerPosition).toEqual([27, 51]);
  });

  it('marks the cover tile behind the west front pillar', () => {
    expect(gazeCover.places).toEqual([[27, 51]]);
  });

  it('does not hold Guided for the step when the learner is already behind a pillar at the tell', () => {
    const [section] = gazeCover.sections;
    const [input] = section.example;
    const applies = (position: readonly [number, number]) =>
      gazeCover.guidance?.applies?.({
        sectionId: section.id,
        cycle: 1,
        offset: 1,
        input,
        resolved: asPlayed(input.input),
        variation: null,
        sample: { tick: 26, events: [], state: { playerPosition: position } } as unknown as Sample,
      });
    expect(applies([28, 51])).toBeUndefined();
    expect(applies([35, 51])).toEqual({ kind: 'satisfied', reason: 'You are already behind a pillar.' });
  });
});
