import type { PlayerSpeechInput, SpeechLine } from '../render/overlay/overheadSpeech';
import type { PointerCue } from '../training/pointer';
import type { ExampleTrack } from '../training/track';

/** Built once per performance's cues, so the lines keep their identity while the performance stands. */
const LINES = new WeakMap<readonly PointerCue[], readonly SpeechLine[]>();

/**
 * What the example's figure says over its head, in example ticks: the lines the training model
 * chose to say and for how long (`PointerCue.spoken`, `spokenLines`): each long enough to read, from
 * the tick that shows its decision's tell, and never two at once, so no line here replaces another.
 * Supporting inputs, and decisions whose line gave way to another, say nothing. The ghost says these
 * in a drill (`GhostInputSource`), the demonstrator in Watch ({@link demonstratorSpeech}).
 */
export function promptSpeech(cues: readonly PointerCue[]): readonly SpeechLine[] {
  let lines = LINES.get(cues);
  if (lines === undefined) {
    const said = new Set<NonNullable<PointerCue['spoken']>>();
    lines = Object.freeze(
      cues.flatMap((cue) => {
        const { spoken, say } = cue;
        // Two decisions sharing one line share its window: said once.
        if (spoken == null || say == null || said.has(spoken)) return [];
        said.add(spoken);
        return [{ tick: spoken.tick, ticks: spoken.ticks, text: say }];
      }),
    );
    LINES.set(cues, lines);
  }
  return lines;
}

/** One per track, which keeps its identity until one of its fields changes. */
const DEMONSTRATOR = new WeakMap<ExampleTrack, PlayerSpeechInput | null>();

/** A state label, not a timed instruction. The caller removes it as soon as Guided releases the hold. */
export const GUIDED_PAUSE_SPEECH: PlayerSpeechInput = {
  tickOffset: 0,
  lines: [{ tick: 0, ticks: Infinity, text: 'Guided: paused' }],
};

/**
 * What the learner's own character says in Watch (and its preview), where it is the demonstrator:
 * the prompts the ghost says in a drill ({@link promptSpeech}), timed the same way through the
 * track's alignment. Null outside Watch, with no track, while the example is out of step, or with
 * nothing to say. Presentation only: never chat, an event, a sound or a recording.
 */
export function demonstratorSpeech(track: ExampleTrack | null, watching: boolean): PlayerSpeechInput | null {
  if (track === null || !watching) return null;
  let speech = DEMONSTRATOR.get(track);
  if (speech === undefined) {
    const lines = promptSpeech(track.cues);
    speech =
      track.comparable && lines.length > 0
        ? Object.freeze({ lines, tickOffset: track.alignment.exampleTick - track.alignment.learnerTick })
        : null;
    DEMONSTRATOR.set(track, speech);
  }
  return speech;
}
