/**
 * The reading rule: how long a line of text needs on screen, in ticks. Everything the framework says
 * while the fight runs (a note, a miss, a skipped decision) stays at least this long, and nothing
 * newer takes its place sooner.
 *
 * Three ticks for every ten words (a tick is 0.6 s, so about 330 words a minute: a quick reader's
 * pace, since the learner is also watching the fight), plus two ticks to notice the line and look at
 * it, and never less than {@link MIN_READ_TICKS}.
 */
export const MIN_READ_TICKS = 5;
export const READ_TICKS_PER_WORD = 0.3;
const NOTICE_TICKS = 2;

/** The words of a line: runs of characters with a letter or digit in them. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** The fewest ticks a line over a figure's head is said for. */
export const MIN_SPOKEN_TICKS = 2;

/**
 * How long a line over a figure's head needs: its words' time alone, never fewer than
 * {@link MIN_SPOKEN_TICKS}. It is where the learner is already looking, so it has no allowance for
 * noticing it and none of the rail line's minimum.
 */
export function spokenTicks(text: string): number {
  return Math.max(MIN_SPOKEN_TICKS, Math.ceil(wordCount(text) * READ_TICKS_PER_WORD));
}

/** The ticks `text` stays on screen once shown, and is safe from being replaced. */
export function readingTicks(text: string): number {
  return Math.max(MIN_READ_TICKS, NOTICE_TICKS + Math.ceil(wordCount(text) * READ_TICKS_PER_WORD));
}
