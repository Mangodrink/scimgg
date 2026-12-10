import { useLayoutEffect, useRef } from 'react';
import type { CycleView, PromptView } from '../sessionView';

export interface CycleBarProps {
  readonly cycle: CycleView;
  readonly prompt: PromptView | null;
  /** The cycle's verdict once it has one (its window still runs), which tints the elapsed part. */
  readonly verdict: 'pass' | 'miss' | null;
  /** Whether the fight clock is running, so the playhead glides toward the next tick. */
  readonly running: boolean;
  /** How long a tick lasts now (the view's `tickMs`): the glide to the next tick takes this long. */
  readonly tickMs: number;
}

/** Past this many ticks the cells join into one continuous track, so a long cycle does not read as hatching. */
const DENSE_CELLS = 24;

/**
 * One cycle as a row of tick cells: a repeating section's rhythm bar, or a one-off decision's
 * answer window. Cell `k` is the tick from offset `k` to `k + 1`; a decision beat's cell is the one
 * its input must land in, the tick after its tell. The playhead sits at the published offset and
 * glides to the next one over a tick with a compositor transition, restarted per snapshot, so
 * nothing re-renders per frame. Training motion always animates: like the pointer and the step arrow,
 * the glide does not read the reduced-motion setting, since it is the lesson's timing.
 */
export function CycleBar({ cycle, prompt, verdict, running, tickMs }: CycleBarProps) {
  const fillRef = useRef<HTMLSpanElement>(null);
  const headRef = useRef<HTMLSpanElement>(null);
  const length = Math.max(cycle.length, 1);
  const offset = Math.min(Math.max(cycle.offset, 0), length);
  const cycleKey = `${cycle.sectionId}:${cycle.number}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: cycleKey restarts the glide when a new cycle opens at the same offset.
  useLayoutEffect(() => {
    const from = offset / length;
    const glide = running && offset < length;
    const to = glide ? (offset + 1) / length : from;
    for (const element of [fillRef.current, headRef.current]) {
      if (element === null) continue;
      const transform =
        element === fillRef.current ? (p: number) => `scaleX(${p})` : (p: number) => `translateX(${p * 100}%)`;
      element.style.transition = 'none';
      element.style.transform = transform(from);
      if (to !== from) {
        // Commit the start, then glide to the next tick's position over one tick.
        void element.offsetWidth;
        element.style.transition = `transform ${tickMs}ms linear`;
        element.style.transform = transform(to);
      }
    }
  }, [offset, length, running, tickMs, cycleKey]);

  const beatCells = new Map(cycle.beats.map((beat) => [beat.offset - 1, beat]));
  const nowCell = prompt?.now ? prompt.offset - 1 : null;

  return (
    <div
      className="ts-bar"
      data-repeating={cycle.repeating ? 'true' : 'false'}
      data-dense={length > DENSE_CELLS ? 'true' : undefined}
      data-verdict={verdict ?? undefined}
      role="img"
      aria-label={`Tick ${offset} of ${length}${cycle.beats.length > 0 ? `, ${cycle.beats.length} decision ${cycle.beats.length === 1 ? 'beat' : 'beats'}` : ''}`}
    >
      <span className="ts-bar__cells" aria-hidden="true">
        {Array.from({ length }, (_, index) => {
          const beat = beatCells.get(index);
          const state = index < offset ? 'past' : index === offset ? 'current' : 'ahead';
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: cells are tick positions, fixed for the cycle.
              key={index}
              className="ts-bar__cell"
              data-state={state}
              data-beat={beat ? (nowCell === index ? 'now' : 'beat') : undefined}
            />
          );
        })}
      </span>
      <span className="ts-bar__glide" aria-hidden="true">
        <span ref={fillRef} className="ts-bar__fill" />
        <span ref={headRef} className="ts-bar__head" />
      </span>
    </div>
  );
}
