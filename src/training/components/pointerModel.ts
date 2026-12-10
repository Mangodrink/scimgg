/**
 * Where the demonstrator's pointer is for a displayed moment: a function of the example track, the
 * displayed tick time and where its targets are on screen now, so a paused, stepped or scrubbed
 * demonstration shows the pointer the same way each time. `TrainingPointer` samples it once per
 * animation frame.
 *
 * Times here are in the example's own ticks, fractional. An input lands before its cue's `tick`
 * advances, answering the tell shown on `tellTick`; the pointer presses partway through showing that
 * tell. Inputs made together on one tick (a beat of several) press one after another within it.
 *
 * It moves as a hand moves a mouse: it rests on what it last pressed until it has to leave, travels
 * for a time that grows with the distance (Fitts's law), on a minimum-jerk curve (the bell-shaped
 * speed of a human reach), and settles on the target shortly before the press, so the press is seen
 * to land. A short gap squeezes the settle and then the travel; the press itself never moves, so
 * the pointer is never late.
 *
 * A control on a side-panel tab is reached the way a player reaches it: when the panel is not the
 * one open, the pointer first presses its tab (a tab click planned before the cue), and the caller
 * opens that tab as the press lands. Whether a planned tab click is made is the caller's decision
 * (`clicksTab`), taken once, when the pointer would leave for it: a control already on screen then
 * needs no click, and the pointer goes straight to it.
 */
import type { PointerCue, PointerPanel, PointerTarget } from '../pointer';
import { type ExampleTrack, exampleTickAt } from '../track';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A client-space point for a target now, or null when it cannot be placed (see TrainingPointerProps). */
export type ResolvePointerTarget = (target: PointerTarget) => Point | null;

/** How far into its tell's tick the first input of a tick presses, and the span the rest share. */
const PRESS_AT = 0.3;
const PRESS_SPREAD = 0.5;
/** Before the first press: how long before it the pointer shows, resting low in the window. */
const FIRST_LEAD_TICKS = 1.5;
/** The press pulse, and a drag's carry from one slot to the other. */
export const PRESS_TICKS = 0.6;
const DRAG_TICKS = 0.45;
/** How long the pointer stays on a target after pressing it before it may leave for the next. */
const HOLD_TICKS = 0.15;
/** How long before its press the pointer settles on the target, and the most of a gap it may take. */
const SETTLE_TICKS = 0.2;
const SETTLE_SHARE = 0.3;
/** A tab click comes this long before the press it opens the panel for, or half the gap if less. */
const TAB_LEAD_TICKS = 0.5;
/** Targets within this many pixels of the window's edge count as on screen; beyond, the edge marker shows. */
export const EDGE_MARGIN = 18;

/** One game tick in ms, the unit the travel time is converted into. */
const TICK_MS = 600;
/**
 * The travel time for a distance in CSS pixels, Fitts's law `a + b·log2(1 + d/w)`: 150 ms to move
 * at all, about a third of a second across a slot, and under a second across the window.
 */
const TRAVEL_BASE_MS = 150;
const TRAVEL_MS_PER_BIT = 100;
const TRAVEL_TARGET_PX = 12;

export function travelTicks(distancePx: number): number {
  return (TRAVEL_BASE_MS + TRAVEL_MS_PER_BIT * Math.log2(1 + Math.max(0, distancePx) / TRAVEL_TARGET_PX)) / TICK_MS;
}

/**
 * One press of the pointer, in order: a cue's own, or a tab click planned before a cue whose control
 * is on another side-panel tab than the one the cues before it used.
 */
export interface PointerStep {
  /** The cue pressed, or the one this tab click opens the panel for. */
  readonly cue: PointerCue;
  /** What is pressed: the cue's target, or the panel's tab. */
  readonly target: PointerTarget;
  /** For a planned tab click, the panel it opens; null for a cue's own press. */
  readonly tab: PointerPanel | null;
  readonly pressAt: number;
}

/** The side-panel tab a target lives on, or null for the world and the orbs. */
export function panelOf(target: PointerTarget): PointerPanel | null {
  return 'panel' in target ? target.panel : null;
}

/** The panel a press on `target` opens: a tab's own. */
export function opensPanel(target: PointerTarget): PointerPanel | null {
  return target.kind === 'panel-tab' ? target.panel : null;
}

/** The cues as a press schedule, in order. Cached per cue list by the caller: a track keeps its cues' identity. */
export function pointerSchedule(cues: readonly PointerCue[]): readonly PointerStep[] {
  const steps: PointerStep[] = [];
  let planned: PointerPanel | null = null;
  let previousPress = Number.NEGATIVE_INFINITY;
  let index = 0;
  while (index < cues.length) {
    const tick = cues[index].tick;
    const together: PointerCue[] = [];
    while (cues[index]?.tick === tick) together.push(cues[index++]);
    for (const [order, cue] of together.entries()) {
      const pressAt = cue.tellTick + PRESS_AT + (PRESS_SPREAD * order) / together.length;
      const panel = panelOf(cue.target);
      // A tab pressed as the input needs no click before it; any other control on another tab does.
      if (panel !== null && panel !== planned && cue.target.kind !== 'panel-tab') {
        const lead = Math.min(TAB_LEAD_TICKS, (pressAt - previousPress) / 2);
        steps.push({ cue, target: { kind: 'panel-tab', panel }, tab: panel, pressAt: pressAt - lead });
      }
      if (panel !== null) planned = panel;
      steps.push({ cue, target: cue.target, tab: null, pressAt });
      previousPress = pressAt;
    }
  }
  return steps;
}

/**
 * - `on`: the arrow at a point on screen.
 * - `edge`: the target is off screen; a marker at the window's edge points toward it.
 * - `hidden`: nothing to show now: no cue yet, the pointer is off, the example is out of step, or the
 *   target cannot be placed. Never a stale position.
 */
export type PointerPlacement = 'on' | 'edge' | 'hidden';

export interface PointerFrame {
  readonly placement: PointerPlacement;
  readonly x: number;
  readonly y: number;
  /** For `edge`: the direction from the marker to the target, in radians (0 points right). */
  readonly angle: number;
  /** The press pulse's progress, 0 to 1, while a press shows; null otherwise. */
  readonly press: number | null;
  /** The schedule step the pointer is on or heading for (its index), or -1. */
  readonly step: number;
  /**
   * The last press landed by now: its step, how long ago (ticks) and the panel it opens (a tab's);
   * null before the first. The caller opens that panel as the press lands.
   */
  readonly pressed: { readonly step: number; readonly ago: number; readonly opens: PointerPanel | null } | null;
  /**
   * How long, in ticks, the pointer rests still on the target it is on now, from its arrival until
   * it leaves for the next (Infinity after the last); null while it is not resting on screen.
   */
  readonly rest: number | null;
}

const HIDDEN: PointerFrame = {
  placement: 'hidden',
  x: 0,
  y: 0,
  angle: 0,
  press: null,
  step: -1,
  pressed: null,
  rest: null,
};

export interface PointerFrameInput {
  readonly track: ExampleTrack | null;
  /** The displayed tick plus the fraction of the way to the next one. */
  readonly tickTime: number | null;
  readonly schedule: readonly PointerStep[];
  readonly resolve: ResolvePointerTarget;
  readonly viewport: { readonly width: number; readonly height: number };
  /**
   * Whether planned tab click `index` is made, asked when the pointer would leave for it. Without
   * it, a click is made when the control it opens the panel for cannot be placed at that moment.
   */
  readonly clicksTab?: (index: number) => boolean;
}

/** The minimum-jerk position profile: zero speed and acceleration at both ends, as a human reach. */
function minimumJerk(t: number): number {
  return t * t * t * (10 + t * (-15 + 6 * t));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** The point a target's press is made on (a drag's first slot) and, for a drag, where it is carried. */
function pressPoints(target: PointerTarget, resolve: ResolvePointerTarget): { from: Point | null; to: Point | null } {
  if (target.kind === 'none') return { from: null, to: null };
  if (target.kind !== 'inventory-drag') {
    const point = resolve(target);
    return { from: point, to: point };
  }
  // A drag is a press on one slot carried to another: two slot targets the resolver already knows.
  const slot = (index: number): PointerTarget => ({
    kind: 'inventory-slot',
    panel: 'inventory',
    slot: index,
    item: target.item,
  });
  return { from: resolve(slot(target.from)), to: resolve(slot(target.to)) };
}

/** Where the pointer rests before its first press: low in the middle of the window, as the tutorial's. */
function restPoint(viewport: PointerFrameInput['viewport']): Point {
  return { x: viewport.width / 2, y: viewport.height * 0.82 };
}

function onScreen(point: Point, viewport: PointerFrameInput['viewport']): boolean {
  return (
    point.x >= EDGE_MARGIN &&
    point.y >= EDGE_MARGIN &&
    point.x <= viewport.width - EDGE_MARGIN &&
    point.y <= viewport.height - EDGE_MARGIN
  );
}

function clampToEdge(point: Point, viewport: PointerFrameInput['viewport']): Point {
  return {
    x: Math.min(Math.max(point.x, EDGE_MARGIN), viewport.width - EDGE_MARGIN),
    y: Math.min(Math.max(point.y, EDGE_MARGIN), viewport.height - EDGE_MARGIN),
  };
}

/** When the pointer may leave a step it pressed. */
function releaseOf(step: PointerStep): number {
  return step.pressAt + (step.target.kind === 'inventory-drag' ? DRAG_TICKS : 0) + HOLD_TICKS;
}

/** When the pointer starts traveling to a step's press point from `from`, and when it arrives. */
function travel(step: PointerStep, leaveAt: number, from: Point, to: Point): { start: number; arrive: number } {
  const room = Math.max(0, step.pressAt - leaveAt);
  const settle = Math.min(SETTLE_TICKS, room * SETTLE_SHARE);
  const moving = Math.min(travelTicks(Math.hypot(to.x - from.x, to.y - from.y)), room - settle);
  const arrive = step.pressAt - settle;
  return { start: arrive - moving, arrive };
}

export function pointerFrameAt({
  track,
  tickTime,
  schedule,
  resolve,
  viewport,
  clicksTab,
}: PointerFrameInput): PointerFrame {
  if (track === null || tickTime === null || !track.pointer || !track.comparable) return HIDDEN;
  const whole = Math.floor(tickTime);
  const time = exampleTickAt(track, whole) + (tickTime - whole);
  const decide = clicksTab ?? ((index: number) => resolve(schedule[index].cue.target) === null);

  // The steps the pointer has set off for by now, without the tab clicks it does not make. A tab
  // click is decided as the pointer would set off for it, from where it is then.
  const taken: number[] = [];
  let leaveAt = Number.NaN;
  let next = 0;
  for (; next < schedule.length; next++) {
    const step = schedule[next];
    const leaves = leaveTime(schedule, taken.at(-1), step);
    if (leaves > time) break;
    if (step.tab !== null) {
      const to = resolve(step.target);
      if (to !== null && travel(step, leaves, origin(schedule, taken, resolve, viewport).point, to).start > time) break;
      if (!decide(next)) continue;
    }
    taken.push(next);
    leaveAt = leaves;
  }
  const active = taken.at(-1);
  if (active === undefined) return HIDDEN;
  const step = schedule[active];
  const from = origin(schedule, taken.slice(0, -1), resolve, viewport);
  const target = pressPoints(step.target, resolve);
  let { from: pressPoint, to: carryPoint } = target;
  let { start, arrive } = { start: Number.POSITIVE_INFINITY, arrive: Number.POSITIVE_INFINITY };
  if (pressPoint === null || carryPoint === null) {
    // Nothing to point at: no control makes this input, or it cannot be placed now. The pointer
    // stays on what it pressed last for as long as it would have rested there, then hides.
    const until = Math.max(leaveAt, step.pressAt - FIRST_LEAD_TICKS);
    if (from.step === null || time >= until) return HIDDEN;
    pressPoint = carryPoint = from.point;
    start = arrive = until;
  } else {
    ({ start, arrive } = travel(step, leaveAt, from.point, pressPoint));
  }
  const span = arrive - start;
  const progress = !(span > 0) ? (time >= start ? 1 : 0) : Math.min(Math.max((time - start) / span, 0), 1);
  const moved = minimumJerk(progress);
  let point: Point = {
    x: from.point.x + (pressPoint.x - from.point.x) * moved,
    y: from.point.y + (pressPoint.y - from.point.y) * moved,
  };
  const dragging = step.target.kind === 'inventory-drag' && time > step.pressAt;
  if (dragging) {
    const carried = Math.min((time - step.pressAt) / DRAG_TICKS, 1);
    point = {
      x: pressPoint.x + (carryPoint.x - pressPoint.x) * easeInOutCubic(carried),
      y: pressPoint.y + (carryPoint.y - pressPoint.y) * easeInOutCubic(carried),
    };
  }

  const lastPressed = [...taken].reverse().find((index) => schedule[index].pressAt <= time);
  const pressed =
    lastPressed === undefined
      ? null
      : {
          step: lastPressed,
          ago: time - schedule[lastPressed].pressAt,
          opens: schedule[lastPressed].tab ?? opensPanel(schedule[lastPressed].target),
        };
  const press = pressed !== null && pressed.ago < PRESS_TICKS ? pressed.ago / PRESS_TICKS : null;

  if (!onScreen(point, viewport)) {
    // Off screen: a marker on the edge, pointing on toward the target.
    const edge = clampToEdge(point, viewport);
    return {
      placement: 'edge',
      x: edge.x,
      y: edge.y,
      angle: Math.atan2(point.y - edge.y, point.x - edge.x),
      press,
      step: active,
      pressed,
      rest: null,
    };
  }
  let rest: number | null = null;
  if (progress === 0 && from.step !== null) {
    // Still on what it pressed before, until it sets off.
    rest = start - arrivedAt(schedule[from.step]);
  } else if (progress === 1 && !dragging) {
    rest = restLength(schedule, active, next, pressPoint, resolve) - arrive;
  }
  return { placement: 'on', x: point.x, y: point.y, angle: 0, press, step: active, pressed, rest };
}

/** When the pointer may set off for `step`, the step after `previous` (the first when undefined). */
function leaveTime(schedule: readonly PointerStep[], previous: number | undefined, step: PointerStep): number {
  return previous === undefined
    ? step.pressAt - FIRST_LEAD_TICKS
    : Math.min(releaseOf(schedule[previous]), step.pressAt);
}

/** When the pointer came to rest on a step's target: settled before the press, or a drag's end. */
function arrivedAt(step: PointerStep): number {
  return step.target.kind === 'inventory-drag' ? step.pressAt + DRAG_TICKS : step.pressAt - SETTLE_TICKS;
}

/**
 * Where the pointer sets off from after the steps `taken`: the last of their targets that can still
 * be placed (a drag's end), else where it first rests, low in the window.
 */
function origin(
  schedule: readonly PointerStep[],
  taken: readonly number[],
  resolve: ResolvePointerTarget,
  viewport: PointerFrameInput['viewport'],
): { point: Point; step: number | null } {
  for (let index = taken.length - 1; index >= 0; index--) {
    const point = pressPoints(schedule[taken[index]].target, resolve).to;
    if (point !== null) return { point, step: taken[index] };
  }
  return { point: restPoint(viewport), step: null };
}

/**
 * When the pointer sets off from `active`'s target at `at` for the next step it makes, from `from`
 * on (Infinity after the last). A tab click not yet decided is judged as the default would now.
 */
function restLength(
  schedule: readonly PointerStep[],
  active: number,
  from: number,
  at: Point,
  resolve: ResolvePointerTarget,
): number {
  for (let index = from; index < schedule.length; index++) {
    const step = schedule[index];
    if (step.tab !== null && resolve(step.cue.target) !== null) continue;
    const leaves = leaveTime(schedule, active, step);
    const to = pressPoints(step.target, resolve).from;
    // An unplaceable next target keeps it here as long as it would have rested anyway (see the frame).
    return to === null ? Math.max(leaves, step.pressAt - FIRST_LEAD_TICKS) : travel(step, leaves, at, to).start;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * The longest step between two frames that still plays through a press (a transport's single step
 * forward included); a longer jump is a seek, which opens no panel.
 */
const PLAYED_THROUGH_TICKS = 1.5;
/** A displayed time this far behind the last counts as going back (a seek, a step back, a replay). */
const BACK_TICKS = 0.5;

/**
 * What the pointer remembers across frames of one demonstration: whether each planned tab click is
 * made, decided the first time it is asked (as the pointer would set off for it), and which presses
 * on a tab have opened their panel. Forgotten on a new attempt or schedule and when the displayed
 * time goes back, so a stretch played again is decided and opened afresh.
 */
export class TabClicks {
  private attempt: number | null = null;
  private steps: readonly PointerStep[] | null = null;
  private time = Number.NEGATIVE_INFINITY;
  private previous = Number.NEGATIVE_INFINITY;
  private readonly decided = new Map<number, boolean>();
  private readonly opened = new Set<number>();

  /** Called once per frame before the frame is computed. */
  follow(track: ExampleTrack | null, tickTime: number | null, steps: readonly PointerStep[]): void {
    if (track === null || tickTime === null) return;
    const fresh = track.attempt !== this.attempt || steps !== this.steps || tickTime < this.time - BACK_TICKS;
    if (fresh) {
      this.decided.clear();
      this.opened.clear();
    }
    this.attempt = track.attempt;
    this.steps = steps;
    this.previous = fresh ? Number.NEGATIVE_INFINITY : this.time;
    this.time = tickTime;
  }

  /** Whether planned tab click `index` is made: `decide()` the first time, the same answer after. */
  clicks(index: number, decide: () => boolean): boolean {
    let made = this.decided.get(index);
    if (made === undefined) {
      made = decide();
      this.decided.set(index, made);
    }
    return made;
  }

  /**
   * The panel to open now: a press on a tab that landed since the last frame, the demonstration
   * playing on through it; null otherwise. Each press opens its panel at most once.
   */
  landed(frame: PointerFrame): PointerPanel | null {
    const { pressed } = frame;
    if (pressed === null || pressed.opens === null || this.opened.has(pressed.step)) return null;
    this.opened.add(pressed.step);
    const elapsed = this.time - this.previous;
    return elapsed <= PLAYED_THROUGH_TICKS && pressed.ago <= elapsed ? pressed.opens : null;
  }
}
