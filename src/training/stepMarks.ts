import { type MoveFacts, projectGroundClick, projectNoInput } from './groundClick';
import type { GroundClickAim, ProjectedMove, TakeInput, Tile } from './model';

/** Where to step on one tell: the tile the step marker shows. */
export interface ExampleStep {
  /** The tell sample's tick: a click made on it applies before the next. */
  readonly tellTick: number;
  /** The tick the landing is shown on: the aim's `marksAt`, else its `readsThrough`, else the tick the click arrives. */
  readonly readTick: number;
  /** Where the click stands the player on the read tick. */
  readonly step: Tile;
}

type WalkInput = Extract<TakeInput, { readonly kind: 'walk' }>;

/**
 * Further than two ticks of running: the tiles an aimed ground click is looked for in, when Guided
 * asks whether any click answers from where the learner stands and where to mark one.
 */
export const GROUND_CLICK_REACH = 4;

/** Every tile within {@link GROUND_CLICK_REACH} of `from`, `from` itself excluded, nearest first. */
export function tilesWithinReach(from: Tile): Tile[] {
  const tiles: Tile[] = [];
  for (let dx = -GROUND_CLICK_REACH; dx <= GROUND_CLICK_REACH; dx++) {
    for (let dy = -GROUND_CLICK_REACH; dy <= GROUND_CLICK_REACH; dy++) {
      if (dx !== 0 || dy !== 0) tiles.push([from[0] + dx, from[1] + dy]);
    }
  }
  return tiles.sort((a, b) => tileDistance(a, from) - tileDistance(b, from));
}

/** Tiles apart, diagonal steps counting one. */
export function tileDistance(a: Tile, b: Tile): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
}

/** The projected move of a click and whether the aim takes it; null when it cannot be projected or judged. */
function judged(
  facts: MoveFacts,
  aim: GroundClickAim,
  click: { readonly to: Tile; readonly ctrl?: boolean },
  before: readonly TakeInput[],
): { readonly move: ProjectedMove; readonly accepted: boolean } | null {
  try {
    const move = projectGroundClick(facts, click, before, aim.readsThrough);
    if ('unknown' in move) return null;
    return { move, accepted: aim.answeredBy(move).accepted };
  } catch {
    // A binding fault judges nothing here; Guided reports its own on the hold.
    return null;
  }
}

/**
 * The tick a marker shows `move`'s landing on: the aim's `marksAt`, else the last tick it reads
 * (`readsThrough`), else the tick the click arrives.
 */
function readTickOf(aim: GroundClickAim, move: ProjectedMove): number {
  return aim.marksAt ?? aim.readsThrough ?? move.ticks.at(-1)?.tick ?? move.tellTick;
}

/**
 * Whether the aim already takes the learner with no click at all: standing where they are, or
 * carrying on along the walk they are on (`projectNoInput`). Not the same as a click on the tile
 * they stand on, which stops a walk; and never so where the tell does not determine where they go.
 */
export function answeredWithNoInput(facts: MoveFacts, aim: GroundClickAim): boolean {
  try {
    const move = projectNoInput(facts, aim.readsThrough);
    return !('unknown' in move) && aim.answeredBy(move).accepted;
  } catch {
    // A binding fault judges nothing here; Guided reports its own on the hold.
    return false;
  }
}

/** A tile within reach that a ground click answers from the tell. */
export interface AnsweringTile {
  readonly tile: Tile;
  /** The click on it answers with Ctrl held, and not without. */
  readonly ctrl: boolean;
  /** The click stands the player on it by the read tick: it can be marked. */
  readonly reached: { readonly readTick: number } | null;
}

/**
 * Whether a click on some tile within reach of the tell's tile answers, with no modifier or else with
 * Ctrl, nearest first, stopping at the first that does: one projection per tile tried (two where the
 * plain click is refused). For a rule that asks what a learner standing there could still do
 * (a step back from which the next wave must be answerable).
 */
export function someTileAnswers(facts: MoveFacts, aim: GroundClickAim): boolean {
  return tilesWithinReach(facts.from).some((tile) => answeringTile(facts, aim, tile) !== null);
}

/**
 * How a plain click (no key held) on `tile` answers from the tell, made after `before`, if it does:
 * the tick a marker shows it on, and whether the click stands the player on the tile by then. What
 * a marker can show: it says "click here" and nothing about a key.
 */
export function plainClick(
  facts: MoveFacts,
  aim: GroundClickAim,
  tile: Tile,
  before: readonly TakeInput[] = [],
): { readonly readTick: number; readonly reached: boolean } | null {
  const result = judged(facts, aim, { to: tile }, before);
  if (result === null || !result.accepted) return null;
  const readTick = readTickOf(aim, result.move);
  const [x, y] = result.move.at(readTick);
  return { readTick, reached: x === tile[0] && y === tile[1] };
}

/** How a click on `tile` answers from the tell, if it does. */
export function answeringTile(facts: MoveFacts, aim: GroundClickAim, tile: Tile): AnsweringTile | null {
  for (const ctrl of [false, true]) {
    const result = judged(facts, aim, ctrl ? { to: tile, ctrl } : { to: tile }, []);
    if (result === null || !result.accepted) continue;
    const readTick = readTickOf(aim, result.move);
    const [x, y] = result.move.at(readTick);
    return { tile, ctrl, reached: x === tile[0] && y === tile[1] ? { readTick } : null };
  }
  return null;
}

/**
 * The step marker of one tell where the learner stands on the example's tile: where the example's
 * own click (`example`, made after `before`, the inputs staged ahead of it) leaves the player by the
 * read tick, offered only when the aim accepts that click and also a plain click on that landing,
 * the click the marker asks for. The two differ when the example held Ctrl, or clicked further than
 * it had gone by the read tick: a click on the tile it was passing stops there. Null when it cannot
 * be shown truthfully: the projection is unknown (the player cannot move, the arena changed, energy
 * could run out), the aim refuses either click, or the binding throws. Generic: it reads only the
 * aim and the ground-click projection, and names no mechanic. One projection where the example's
 * own click is the plain click on its landing, else two: compute once per tell.
 */
export function exampleStep(
  facts: MoveFacts,
  aim: GroundClickAim,
  example: WalkInput,
  before: readonly TakeInput[] = [],
): ExampleStep | null {
  const ctrl = example.ctrl === true ? { ctrl: true } : {};
  const result = judged(facts, aim, { to: example.to, ...ctrl }, before);
  if (result === null || !result.accepted) return null;
  const readTick = readTickOf(aim, result.move);
  const [x, y] = result.move.at(readTick);
  if (example.ctrl !== true && sameTile([x, y], example.to)) return { tellTick: facts.tick, readTick, step: [x, y] };
  const plain = plainClick(facts, aim, [x, y], before);
  return plain === null ? null : { tellTick: facts.tick, readTick: plain.readTick, step: [x, y] };
}

/** What the example did on a tell, for its marker. */
export interface ExampleClick {
  /** Its ground click there. */
  readonly click: WalkInput;
  /** Where it stood on the tell and on the tick the marker shows, from its performance; null when that is not known. */
  readonly tiles: { readonly from: Tile; readonly landing: Tile } | null;
}

/**
 * The step marker of an aimed ground click on its tell: a tile whose plain click the aim takes from
 * where the learner stands, or null when there is none to show. Guided holds for the click exactly
 * when this gives one, and draws this one, so a hold never shows a tile its own judge refuses. On the
 * example's tile, the example's landing where a plain click on it answers ({@link exampleStep});
 * anywhere else, or when it does not, from the learner's own position ({@link stepFrom}). `example`
 * is absent for a click the learner's fight alone asks for. `before`: the inputs already staged on
 * the tell that change how the click moves the player (a run-orb click): the tile is one the click
 * answers on after them.
 */
export function stepMark(
  facts: MoveFacts,
  aim: GroundClickAim,
  example?: ExampleClick,
  before: readonly TakeInput[] = [],
): ExampleStep | null {
  const click = example?.click;
  const tiles = example?.tiles ?? null;
  const onTheExamplesTile = click !== undefined && (tiles === null || sameTile(tiles.from, facts.from));
  return (
    (onTheExamplesTile ? exampleStep(facts, aim, click, before) : null) ??
    stepFrom(facts, aim, tiles?.landing ?? click?.to ?? facts.from, click, tiles?.from, before)
  );
}

/**
 * The step marker of one tell, from where the learner stands and the fight as it is on that tell. A
 * marker says "click here", so it is always a tile whose plain click the aim takes from there:
 *
 * 1. one of the tiles the aim teaches (`GroundClickAim.marks`: the step the lesson teaches against
 *    this mechanic as the learner's fight shows it), if its click answers and stands them on it by
 *    the read tick; of two, the one nearest `landing`;
 * 2. else the answering tile nearest the learner that the click stands them on by the read tick: the
 *    least move that answers;
 * 3. else the nearest tile whose click answers although they are still on their way at the read
 *    tick (a run through), and last the example's own click (`example`) where that answers from
 *    here: the tile to click, then, rather than where they will stand.
 *
 * A learner on the move (`MoveFacts.onward`) can also click the tile they are on, which stops them:
 * it is the least move of all, and marked like any other where it answers. For one standing it is
 * no click at all, and never marked.
 *
 * `landing` is where the example stood on its read tick and `stood` where it stood on the tell. They
 * only ever break a tie between tiles equally good for the learner (the two sides of a line): the
 * one nearer where the lesson stands, so a learner is not sent further from it for nothing, then
 * west before east and south before north. A marker is never pulled toward the example at the cost
 * of a longer move. Null when no plain click answers; Guided does not hold then. Tried in order, so
 * it stops at the first.
 */
export function stepFrom(
  facts: MoveFacts,
  aim: GroundClickAim,
  landing: Tile,
  example?: WalkInput,
  stood: Tile = landing,
  before: readonly TakeInput[] = [],
): ExampleStep | null {
  const first = (tiles: readonly Tile[], key: (tile: Tile) => number[], reached: boolean): ExampleStep | null => {
    const order = tiles
      .map((tile) => ({ tile, key: key(tile) }))
      .sort((a, b) => (sortsBefore(a.key, b.key) ? -1 : sortsBefore(b.key, a.key) ? 1 : 0));
    for (const { tile } of order) {
      const answer = plainClick(facts, aim, tile, before);
      if (answer !== null && (answer.reached || !reached)) {
        return { tellTick: facts.tick, readTick: answer.readTick, step: tile };
      }
    }
    return null;
  };
  const standing = facts.onward.kind === 'still';
  const taught = (aim.marks ?? []).filter((tile) => !standing || !sameTile(tile, facts.from));
  const towardLanding = (tile: Tile) => [
    squared(tile, landing),
    squared(tile, stood),
    squared(tile, facts.from),
    tile[0],
    tile[1],
  ];
  const leastMove = (tile: Tile) => [
    squared(tile, facts.from),
    squared(tile, landing),
    squared(tile, stood),
    tile[0],
    tile[1],
  ];
  const within = standing ? tilesWithinReach(facts.from) : [facts.from, ...tilesWithinReach(facts.from)];
  return (
    first(taught, towardLanding, true) ??
    first(within, leastMove, true) ??
    first(within, leastMove, false) ??
    (example === undefined || example.ctrl === true ? null : first([example.to], leastMove, false))
  );
}

function sameTile(a: Tile, b: Tile): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function squared(a: Tile, b: Tile): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
}

function sortsBefore(a: readonly number[], b: readonly number[]): boolean {
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return a[index] < b[index];
  return false;
}
