import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CursorArrow } from '../../components/cursors/PointerCursor';
import { TooltipCard } from '../../components/Tooltip/TooltipCard';
import type { TooltipContent } from '../../components/Tooltip/tooltipTypes';
import { tooltipCardScale } from '../../components/Tooltip/tooltipTypes';
import type { PointerPanel, PointerTarget } from '../pointer';
import type { ExampleTrack } from '../track';
import { type PointerFrame, type PointerStep, pointerFrameAt, pointerSchedule, TabClicks } from './pointerModel';
import './TrainingPointer.css';

/**
 * The pointer's own size: a little larger than a real cursor so it is easy to follow, and fixed. It
 * does not grow with the UI scale, which made it and its card far too big on a scaled-up interface.
 */
const POINTER_SCALE = 1.25;

export interface TrainingPointerProps {
  /** The example track now (the session's `getExampleTrack`); read every animation frame, compared by identity. */
  readonly getTrack: () => ExampleTrack | null;
  /**
   * The displayed tick plus the fraction of the way to the next one (412.25), read every animation
   * frame: the live fight's committed tick, or the frame shown in Watch and Review. Null when none.
   */
  readonly getDisplayedTick: () => number | null;
  /**
   * A client-space point for a target right now, or null when it cannot be placed (its panel is
   * closed, it is behind the camera, it is not mounted). A point outside the window is drawn as an
   * edge marker pointing toward it. Called every animation frame while a cue is shown.
   */
  readonly resolve: (target: PointerTarget) => { x: number; y: number } | null;
  /**
   * Opens a side-panel tab (and shows the side panel if it is closed) as the pointer's press on that
   * tab lands, the way a player's click would: presentation only, it reaches no input. Called once
   * per press, only while the demonstration plays on through it; a seek never opens a tab. Without
   * it the pointer still clicks the tab but nothing opens.
   */
  readonly openPanel?: (panel: PointerPanel) => void;
  /**
   * The hover text the player's own mouse would raise resting at a client point (the game's
   * tooltip for an NPC, a prayer, an item, a spell, an orb), read without hovering anything. The
   * pointer shows it beside itself while it rests on a target. Without it, it shows no card.
   */
  readonly hoverTextAt?: (point: { readonly x: number; readonly y: number }) => TooltipContent | null;
  /**
   * Whether the game's own tooltip is on screen now (the learner's mouse on something, a tap
   * tooltip): while it is, the pointer shows no hover text, so the same words never show twice.
   */
  readonly gameTooltipShowing?: () => boolean;
  /**
   * The UI scale the game is drawn at. Only the card follows it, exactly as the game's own tooltips
   * do (`tooltipCardScale`); the pointer itself keeps its fixed size.
   */
  readonly uiScale?: number;
}

/** The card beside the pointer (the game's hover text), and where it sits. */
interface CardState {
  readonly content: TooltipContent;
  /** The content's identity, for telling a change from a repeat. */
  readonly key: string;
  readonly flipX: boolean;
  readonly flipY: boolean;
}

/** A rest shorter than this (ticks) raises no hover text: it would be gone before it could be read. */
const HOVER_MIN_REST_TICKS = 0.5;
/** How often hover text is read again while resting (ms), so a pressed prayer's text follows the press. */
const HOVER_REREAD_MS = 150;

/**
 * The demonstrator's pointer in Watch: the mouse gliding to each control the example uses, arriving
 * as the input is made, with a pulse for the press. The decision's prompt is not the pointer's to
 * show: the demonstrator says it over its head (`demonstratorSpeech`).
 *
 * - It illustrates and never clicks: it dispatches no event and takes none (`pointer-events: none`),
 *   so the learner's own mouse is never blocked or stolen.
 * - It samples on its own animation frame and writes positions straight to its elements; React
 *   renders it again only when the card's text or side changes, never the app.
 * - At most one card beside it: the game's own hover text for the target it rests on
 *   (`hoverTextAt`), as a player's mouse would raise it. None on its way, for a rest too short to
 *   read, where the game raises none, or while the game's own tooltip is on screen.
 * - Nothing is drawn while the track is null, its pointer toggle is off, the example is out of step,
 *   no cue has started, or the current target cannot be placed: never a stale position. A target
 *   off screen shows as a marker on the window's edge, pointing toward it.
 * - It moves the same under `prefers-reduced-motion` (see the note in `apply`).
 * - It draws in client space, so it is portaled to `document.body` as the tutorial's demo cursor is:
 *   no ancestor's transform or stacking can move it off its point or under the game's layers.
 */
export function TrainingPointer({
  getTrack,
  getDisplayedTick,
  resolve,
  openPanel,
  hoverTextAt,
  gameTooltipShowing,
  uiScale = 1,
}: TrainingPointerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLSpanElement>(null);
  const edgeRef = useRef<HTMLSpanElement>(null);
  const accessors = useRef({ getTrack, getDisplayedTick, resolve, openPanel, hoverTextAt, gameTooltipShowing });
  accessors.current = { getTrack, getDisplayedTick, resolve, openPanel, hoverTextAt, gameTooltipShowing };
  const [card, setCard] = useState<CardState | null>(null);
  const cardRef = useRef<CardState | null>(null);

  useEffect(() => {
    let schedule: { cues: ExampleTrack['cues']; steps: readonly PointerStep[] } | null = null;
    const tabs = new TabClicks();
    let raf = 0;
    // The hover text of the target the pointer rests on, and when it was last read; null between rests.
    let hover: TooltipContent | null = null;
    let readAt = Number.NEGATIVE_INFINITY;

    const showCard = (next: CardState | null) => {
      const current = cardRef.current;
      if (
        current === next ||
        (current !== null &&
          next !== null &&
          current.key === next.key &&
          current.flipX === next.flipX &&
          current.flipY === next.flipY)
      ) {
        return;
      }
      cardRef.current = next;
      setCard(next);
    };

    /**
     * The hover text to show for `frame` now. Read once the pointer rests long enough to be read,
     * then again every so often so it follows a press; once it has arrived it stays until the pointer
     * leaves, even if a later read finds none, so it never flickers. None while the game's own
     * tooltip is on screen.
     */
    const hoverFor = (frame: PointerFrame, now: number): TooltipContent | null => {
      const { hoverTextAt: read, gameTooltipShowing: gameShowing } = accessors.current;
      const resting =
        read !== undefined && frame.placement === 'on' && frame.rest !== null && frame.rest >= HOVER_MIN_REST_TICKS;
      if (!resting) {
        hover = null;
        readAt = Number.NEGATIVE_INFINITY;
        return null;
      }
      if (gameShowing?.() === true) return null;
      if (now - readAt >= HOVER_REREAD_MS) {
        hover = read({ x: frame.x, y: frame.y }) ?? hover;
        readAt = now;
      }
      return hover;
    };

    const apply = (frame: PointerFrame, shownHover: TooltipContent | null) => {
      const root = rootRef.current;
      if (root === null) return;
      root.dataset.placement = frame.placement;
      if (frame.placement === 'hidden') {
        root.dataset.pressed = 'false';
        showCard(null);
        return;
      }
      // Whole pixels: the card's text sits on the pixel grid.
      root.style.transform = `translate3d(${Math.round(frame.x)}px, ${Math.round(frame.y)}px, 0)`;
      root.dataset.pressed = frame.press === null ? 'false' : 'true';
      // No prefers-reduced-motion guard, and that is deliberate (the rest of the simulator keeps its
      // guards): the pointer's travel, its press and the tab it opens are not decoration on the
      // demonstration, they are what it shows.
      const ring = ringRef.current;
      if (ring !== null) {
        if (frame.press === null) {
          ring.style.opacity = '0';
        } else {
          const out = 1 - (1 - frame.press) ** 3;
          ring.style.opacity = String(0.9 * (1 - frame.press));
          ring.style.transform = `scale(${0.4 + 1.6 * out})`;
        }
      }
      const edge = edgeRef.current;
      if (edge !== null && frame.placement === 'edge') edge.style.transform = `rotate(${frame.angle}rad)`;
      showCard(
        shownHover === null
          ? null
          : {
              content: shownHover,
              key: JSON.stringify(shownHover),
              // Keep the card on screen near the right and bottom edges, as the game's tooltip does.
              flipX: frame.x > window.innerWidth * 0.62,
              flipY: frame.y > window.innerHeight * 0.72,
            },
      );
    };

    const tick = () => {
      raf = window.requestAnimationFrame(tick);
      const { getTrack: track, getDisplayedTick: displayed, resolve: place, openPanel: open } = accessors.current;
      const current = track();
      if (current !== null && schedule?.cues !== current.cues) {
        schedule = { cues: current.cues, steps: pointerSchedule(current.cues) };
      }
      const tickTime = current === null ? null : displayed();
      const steps = schedule?.steps ?? [];
      tabs.follow(current, tickTime, steps);
      const frame = pointerFrameAt({
        track: current,
        tickTime,
        schedule: steps,
        resolve: place,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        clicksTab: (index) => tabs.clicks(index, () => place(steps[index].cue.target) === null),
      });
      const opening = tabs.landed(frame);
      if (opening !== null) open?.(opening);
      apply(frame, hoverFor(frame, performance.now()));
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div ref={rootRef} className="training-pointer" data-placement="hidden" data-pressed="false" aria-hidden="true">
      {/* Zoomed about the root's origin, which is the tip: every part is laid out around (0, 0). */}
      <div className="training-pointer__scale" style={{ zoom: POINTER_SCALE }}>
        <span ref={ringRef} className="training-pointer__ring" />
        <CursorArrow />
        <span ref={edgeRef} className="training-pointer__edge">
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
            <path d="M3 2 L16 9 L3 16 L6 9 Z" />
          </svg>
        </span>
      </div>
      {/* Outside the pointer's own scale: a tooltip, at the game's tooltip size. */}
      {card !== null && (
        <span className="training-pointer__card" data-flip-x={card.flipX} data-flip-y={card.flipY}>
          <TooltipCard
            content={card.content}
            scale={tooltipCardScale(uiScale)}
            // The shadow is on the card's text-free ::before, not on the box behind the text.
            style={{ boxShadow: 'none' }}
          />
        </span>
      )}
    </div>,
    document.body,
  );
}
