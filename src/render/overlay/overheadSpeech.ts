/**
 * Presentation-only overhead speech: lines an actor the scene draws says over its head, in the
 * overhead text style, like an actor's overhead chat. Never chat, an event, a sound or a recording.
 * The training ghost says its lines (`GhostActorInput.speech`); the local player says the lines of a
 * {@link PlayerSpeechInput} (the demonstrator in Watch, or a state label while Guided is paused).
 * Both use {@link speechLineAt}; Guided removes its state label when it releases the clock.
 */

/** One spoken line, in the ticks of its source. */
export interface SpeechLine {
  /** The tick the line appears on. */
  readonly tick: number;
  /** How many ticks it shows for, at least 1: through tick `tick + ticks - 1`. */
  readonly ticks: number;
  /** One short line; drawn unwrapped. */
  readonly text: string;
}

/**
 * The line showing at tick `tick`: of the lines running then (`[tick, tick + ticks)`), the one with
 * the latest start, the later in the list on a tie, so a new line replaces a running one at once and
 * an empty `text` ends one. Null when none is, or when that line is empty. A held tick keeps its line
 * and never shows the next tick's.
 */
export function speechLineAt(lines: readonly SpeechLine[] | undefined, tick: number): string | null {
  let showing: SpeechLine | null = null;
  for (const line of lines ?? []) {
    if (line.tick <= tick && tick < line.tick + line.ticks && (!showing || line.tick >= showing.tick)) showing = line;
  }
  return showing && showing.text.length > 0 ? showing.text : null;
}

/**
 * Lines the local player says over its head, timed as the ghost's are: the line showing at the
 * displayed whole tick plus `tickOffset` (the lines' ticks for that displayed tick). Above its prayer
 * icon, or its head with none, as the ghost's stands above its own.
 */
export interface PlayerSpeechInput {
  readonly lines: readonly SpeechLine[];
  readonly tickOffset: number;
}
