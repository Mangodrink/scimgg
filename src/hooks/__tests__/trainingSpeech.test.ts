import { describe, expect, it } from 'vitest';
import { speechLineAt } from '../../render/overlay/overheadSpeech';
import type { PointerCue } from '../../training/pointer';
import type { ExampleTrack } from '../../training/track';
import { PrayerType } from '../../types/simulation';
import { GhostInputSource } from '../trainingGhost';
import { demonstratorSpeech, GUIDED_PAUSE_SPEECH, promptSpeech } from '../trainingSpeech';

const CUES: readonly PointerCue[] = [
  {
    tick: 4,
    tellTick: 3,
    input: { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectRange } },
    target: { kind: 'prayer', panel: 'prayer', prayer: PrayerType.ProtectRange },
    prompt: 'Ranged tell: switch to Protect from Missiles.',
    say: 'Ranged tell: switch to Protect from Missiles.',
    spoken: { tick: 3, ticks: 5 },
  },
  {
    tick: 6,
    tellTick: 6,
    input: { kind: 'walk', to: [9, 11] },
    target: { kind: 'tile', tile: [9, 11] },
    prompt: null,
  },
  {
    tick: 9,
    tellTick: 7,
    input: { kind: 'walk', to: [9, 12] },
    target: { kind: 'tile', tile: [9, 12] },
    prompt: 'Run to the marker.',
    say: 'Run to the marker.',
    spoken: { tick: 7, ticks: 5 },
  },
  // A decision whose line gave way to another: performed, never said.
  {
    tick: 10,
    tellTick: 9,
    input: { kind: 'walk', to: [9, 13] },
    target: { kind: 'tile', tile: [9, 13] },
    prompt: 'Back to the start.',
    say: 'Back to the start.',
    spoken: null,
  },
];

function track(overrides: Partial<ExampleTrack> = {}): ExampleTrack {
  return Object.freeze({
    attempt: 1,
    frames: [],
    cues: CUES,
    alignment: { learnerTick: 100, exampleTick: 0, sectionId: null, cycle: null },
    leadTicks: 2,
    comparable: true,
    reason: null,
    ghost: false,
    pointer: true,
    ...overrides,
  });
}

describe('promptSpeech', () => {
  it('says each line the model chose to say, for the time it gave it; supporting inputs and lines that gave way say nothing', () => {
    expect(promptSpeech(CUES)).toEqual([
      { tick: 3, ticks: 5, text: 'Ranged tell: switch to Protect from Missiles.' },
      { tick: 7, ticks: 5, text: 'Run to the marker.' },
    ]);
    // Hand-built cues with no narration say nothing.
    expect(promptSpeech(CUES.map(({ spoken: _spoken, ...cue }) => cue))).toEqual([]);
    expect(promptSpeech(CUES)).toBe(promptSpeech(CUES));
  });
});

it('uses the same untimed status on a held tick and on adjacent decisions, never a second prompt', () => {
  const { lines, tickOffset } = GUIDED_PAUSE_SPEECH;
  expect(lines).toHaveLength(1);
  expect([312, 312, 313, 314].map((tick) => speechLineAt(lines, tick + tickOffset))).toEqual(
    Array(4).fill('Guided: paused'),
  );
});

describe('demonstratorSpeech', () => {
  it('in Watch says what the ghost says in a drill, on the track’s alignment', () => {
    const watched = track();
    const said = demonstratorSpeech(watched, true);
    const ghost = new GhostInputSource('s').next(track({ ghost: true }), 100);
    expect(said).toEqual({ lines: ghost!.speech, tickOffset: -100 });
    expect(said!.lines).toBe(ghost!.speech);
    // One object per track, so a new view each tick hands the renderer nothing new.
    expect(demonstratorSpeech(watched, true)).toBe(said);
  });

  it('says nothing outside Watch, with no track, out of step, or with nothing to say', () => {
    expect(demonstratorSpeech(track(), false)).toBeNull();
    expect(demonstratorSpeech(null, true)).toBeNull();
    expect(demonstratorSpeech(track({ comparable: false, reason: 'Out of step.' }), true)).toBeNull();
    expect(demonstratorSpeech(track({ cues: [CUES[1]] }), true)).toBeNull();
  });
});
