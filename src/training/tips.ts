import type { Tech, Tip } from './model';
import { readingTicks, wordCount } from './reading';

/**
 * A tip is short enough to read at a glance: its reading time (`readingTicks`) is at most this many
 * ticks, one more than the least any line is shown for. That is thirteen words.
 */
export const TIP_READ_TICKS = 6;

/** Why `text` cannot be a tip, or null when it can: one line that reads in {@link TIP_READ_TICKS}. */
export function tipTextProblem(text: string): string | null {
  if (text.trim() === '' || text.includes('\n')) return 'expected a tip to be one line';
  if (readingTicks(text) > TIP_READ_TICKS) {
    return `expected a tip short enough to read in ${TIP_READ_TICKS} ticks (thirteen words), got ${wordCount(text)} words`;
  }
  return null;
}

/** The tip for a missed check of `tech`, by the check's name; null when it has none. */
export function tipForCheck(tech: Tech, check: string | null): Tip | null {
  if (check === null) return null;
  return tech.tips?.find((tip) => tip.checks.includes(check)) ?? null;
}

/** The tip for a decision of `tech`, by the example's prompt for it; null when it has none. */
export function tipForDecision(tech: Tech, prompt: string | undefined): Tip | null {
  if (prompt === undefined) return null;
  return tech.tips?.find((tip) => tip.decisions.includes(prompt)) ?? null;
}
