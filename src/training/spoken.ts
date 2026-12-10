import { readingTicks } from './reading';

/**
 * One channel of lines said while the fight runs (the note, a Drill's miss): one line at a time, each
 * for as long as it takes to read (`readingTicks` of its `words`), in ticks.
 *
 * A line still being read is never replaced. One said meanwhile waits its turn (one at a time) and
 * then has its own full time; it is dropped instead if its turn has not come within `patience` ticks,
 * since said later it would no longer be about what the learner is looking at. The line already
 * showing is not said again: it stays that much longer.
 */
export class Spoken<Line> {
  private showing: { readonly line: Line; until: number | null } | null = null;
  private waiting: { readonly line: Line; readonly said: number } | null = null;

  constructor(
    private readonly options: {
      /** What is read: the text the reading time is counted on. */
      readonly words: (line: Line) => string;
      readonly same: (a: Line, b: Line) => boolean;
      /** How long a line may wait behind the one showing before it is dropped. */
      readonly patience: number;
      /** Whether `next` may take the waiting place from `waiting`; default: the newer one does. */
      readonly displaces?: (next: Line, waiting: Line) => boolean;
    },
  ) {}

  /** The line showing now. */
  get line(): Line | null {
    return this.showing?.line ?? null;
  }

  private ticksFor(line: Line): number {
    return readingTicks(this.options.words(line));
  }

  /** Says `line` on `tick`: now if nothing is being read, else after it. */
  say(line: Line, tick: number): void {
    const showing = this.showing;
    if (showing === null) {
      this.showing = { line, until: tick + this.ticksFor(line) };
      return;
    }
    if (this.options.same(showing.line, line)) {
      if (showing.until !== null) showing.until = Math.max(showing.until, tick + this.ticksFor(line));
      return;
    }
    const waiting = this.waiting;
    if (waiting !== null && this.options.displaces?.(line, waiting.line) === false) return;
    this.waiting = { line, said: tick };
  }

  /**
   * Replaces everything with `line`, shown from the tick {@link begin} is next called with: for a line
   * about a run that is being set up (the fight it was said in is over).
   */
  announce(line: Line): void {
    this.showing = { line, until: null };
    this.waiting = null;
  }

  /** A run has begun on `tick`: an announced line is read from here. */
  begin(tick: number): void {
    if (this.showing !== null) this.showing.until ??= tick + this.ticksFor(this.showing.line);
  }

  /** A new tick: a line read through gives way, to the one waiting if its turn came in time. */
  turn(tick: number): void {
    const until = this.showing?.until ?? null;
    if (until !== null && tick > until) this.showing = null;
    const waiting = this.waiting;
    if (waiting === null) return;
    if (tick - waiting.said > this.options.patience) this.waiting = null;
    else if (this.showing === null) {
      this.waiting = null;
      this.showing = { line: waiting.line, until: tick + this.ticksFor(waiting.line) };
    }
  }

  clear(): void {
    this.showing = null;
    this.waiting = null;
  }
}
