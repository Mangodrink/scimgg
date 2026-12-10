import { canonicalJson } from './canonicalJson';
import { resolveInput, type UnclickableTarget, unclickableTarget } from './driver';
import {
  arenaChangedSince,
  knownBeforeGroundClick,
  type MoveFacts,
  moveFactsOf,
  neutralBeforeGroundClick,
  projectGroundClick,
} from './groundClick';
import type { LearnerIntent } from './host';
import type { CycleSpawns } from './judge';
import type {
  AuthoredInput,
  BeatApplicability,
  GroundClickAim,
  GroundClickAnswer,
  Guidance,
  OffsetInput,
  Sample,
  SpawnedInput,
  TakeInput,
  Tile,
  Tip,
  WorldContext,
} from './model';
import { answeredWithNoInput, type ExampleStep, someTileAnswers, stepMark } from './stepMarks';

/** A beat's input in the learner's fight: `input` resolved from what the example has (`authored`). */
export interface BeatInput {
  readonly beforeOffset: number;
  /** A click on a cycle-produced NPC names the learner's own NPC of that cycle. */
  readonly input: TakeInput;
  readonly decision?: string;
  readonly authored: OffsetInput;
  /** Its place in the span's example, for {@link CycleOrder.swaps}. */
  readonly index: number;
  /**
   * A ground click judged by what it accomplishes (`Guidance.groundClickAim`), resolved on the tell:
   * its instruction stands for `decision` in the hold, and every candidate click, with whatever
   * modifier, is judged by `answer`, made after `before` (what the beat has staged so far). Absent,
   * the example's click, exactly.
   */
  readonly aim?: {
    readonly instruction: string;
    readonly answer: (click: WalkInput, before: readonly TakeInput[]) => AimAnswer;
    /** What the aim was resolved from: the tell's movement facts and the binding's aim. */
    readonly facts: MoveFacts;
    readonly aimed: GroundClickAim;
    /**
     * The tile the hold marks: one whose plain click `answer` takes from the tell (`stepMark`). The
     * hold exists because there is one, and the view draws this one: never searched for again. Null
     * only on an input that is not held for (skipped, or answered by staying put).
     */
    readonly mark: ExampleStep | null;
    /**
     * The marker once `before` is staged on the tell: resolved again only when the learner stages an
     * input that changes how a click moves them (the run orb), so the marked tile stays one the hold
     * takes. Null when no plain click would answer after it.
     */
    readonly markAfter: (before: readonly TakeInput[]) => ExampleStep | null;
    /**
     * The decision's tip, where it is true of this tell: the aim does not decline it
     * (`GroundClickAim.untipped`) and the tip's own rule, followed from where the learner stands
     * (`Tip.follow`), is a click `answer` takes. Null otherwise, and until {@link resolveTell} decides it.
     */
    readonly tip: string | null;
  };
}

/**
 * Where the example stood on `beat`'s tell and on the tick its marker shows (`marksAt`), from its
 * performance: only the session knows it. Null when it is not known.
 */
export type ExampleTiles = (
  beat: Beat,
  input: BeatInput,
  marksAt: number | undefined,
) => { readonly from: Tile; readonly landing: Tile } | null;

type WalkInput = Extract<TakeInput, { readonly kind: 'walk' }>;

/**
 * The aim's answer, or `declined`: no click can be judged on this hold any more (the arena changed
 * under it, or the binding failed), so Guided lets go of it rather than leave it unanswerable.
 */
export type AimAnswer = GroundClickAnswer | { readonly declined: string };

/** What Guided asks of the learner for one input: its aim's instruction, else the example's prompt. */
export function promptOf(input: BeatInput): string {
  return input.aim?.instruction ?? input.decision ?? '';
}

/**
 * One decision beat Guided holds on: the example's inputs at one offset of a cycle, of which the
 * marked ones are the answer, in authored order. Unmarked inputs at the same offset support the
 * answer; they are staged when the learner makes them, but the beat does not wait for them.
 */
export interface Beat {
  readonly sectionId: string;
  readonly cycle: number;
  /** The inputs land before advancing this offset of the cycle. */
  readonly offset: number;
  /** The committed sample that shows the tell, the one held on. */
  readonly tick: number;
  readonly required: readonly BeatInput[];
  readonly optional: readonly BeatInput[];
}

/** A beat's click on a cycle-produced NPC that the learner's cycle has not produced. */
export interface UnresolvedBeat {
  readonly unresolved: SpawnedInput;
}

/**
 * The beat at `offset`, if the example marks any input there, in the learner's fight: each click on a
 * cycle-produced NPC resolved against what the learner's cycle produced (`spawns`). When one cannot be,
 * the beat is that input, for the caller to name.
 */
export function beatAt(
  example: readonly OffsetInput[],
  where: { readonly sectionId: string; readonly cycle: number; readonly offset: number; readonly tick: number },
  spawns: CycleSpawns = {},
  swaps: ReadonlyMap<number, OffsetInput> = NO_SWAPS,
): Beat | UnresolvedBeat | null {
  const inputs = example.flatMap((input, index) =>
    input.beforeOffset === where.offset ? [{ authored: swaps.get(index) ?? input, index }] : [],
  );
  if (!inputs.some(({ authored }) => authored.decision !== undefined)) return null;
  const resolved: BeatInput[] = [];
  for (const { authored, index } of inputs) {
    const input = resolveInput(authored.input, spawns);
    if (input === null) return { unresolved: authored.input as SpawnedInput };
    resolved.push({
      beforeOffset: authored.beforeOffset,
      input,
      ...(authored.decision === undefined ? {} : { decision: authored.decision }),
      authored,
      index,
    });
  }
  return {
    ...where,
    required: resolved.filter((input) => input.decision !== undefined),
    optional: resolved.filter((input) => input.decision === undefined),
  };
}

/**
 * One cycle's answers across its beats: the span's example as authored, what the learner's cycle has
 * produced, and the example inputs the learner's order has swapped (by index in `example`: the input
 * that stands there now, prompt included). Guided's own: the ghost and the pointer keep the example.
 */
export interface CycleOrder {
  readonly example: readonly OffsetInput[];
  readonly spawns: CycleSpawns;
  readonly swaps: Map<number, OffsetInput>;
}

const NO_SWAPS: ReadonlyMap<number, OffsetInput> = new Map();

/** A marked input Guided did not hold for, and why. */
export interface SkippedInput {
  readonly input: BeatInput;
  readonly applicability: Exclude<BeatApplicability, { readonly kind: 'applies' | 'instead' | 'later' }>;
}

/** A cycle's marked inputs whose moment has not come in the learner's fight (`later`), oldest first. */
export interface WaitingInputs {
  readonly sectionId: string;
  readonly cycle: number;
  readonly inputs: readonly BeatInput[];
}

/** Said when no click within reach answers an aimed ground click from where the learner stands. */
export const NOTHING_ANSWERS = 'No tile you can reach in time answers this from where you stand.';
/**
 * Said when only a click with Ctrl held does: Guided marks a tile for a plain click, so it does not
 * hold where none answers, and says what would.
 */
export const ONLY_WITH_CTRL = 'From where you stand only a click with Ctrl held answers this.';

/**
 * Splits `beat` on its tell `sample` into what Guided holds for and what it does not. Every marked
 * input applies unless the binding's `guidance` says otherwise: an input's purpose (a crossing timed to
 * a wave, a prayer flicked off and on) is the lesson's, not a fact of the state, so the framework never
 * skips one on its own. `held` keeps the authored order; it is null when no marked input applies, and
 * the supporting inputs go with the marked ones that do.
 *
 * A ground click with an aim is the exception, as the aim says what the click must accomplish from
 * wherever the learner stands: it is held when a plain click on some tile answers it from there,
 * and that tile is the hold's marker (`stepMark`, with `tiles` for where the example stood). When
 * none does it is skipped with {@link NOTHING_ANSWERS} or {@link ONLY_WITH_CTRL}, and when the
 * learner answers it by staying where they are it is `clear`: neither held nor said.
 */
export function applicableBeat(
  beat: Beat,
  sample: Sample,
  guidance: Guidance | undefined,
  world: WorldContext = { variation: null },
  tiles?: ExampleTiles,
): {
  readonly held: Beat | null;
  readonly skipped: readonly SkippedInput[];
  /** Aimed ground clicks the learner already answers where they stand. */
  readonly clear: readonly BeatInput[];
  /** Marked inputs the binding put off (`later`): asked again on the next tell ({@link tellBeat}). */
  readonly later: readonly BeatInput[];
} {
  const required: BeatInput[] = [];
  const skipped: SkippedInput[] = [];
  const clear: BeatInput[] = [];
  const later: BeatInput[] = [];
  for (const input of beat.required) {
    const context = {
      sectionId: beat.sectionId,
      cycle: beat.cycle,
      offset: beat.offset,
      sample,
      input: input.authored,
      resolved: input.input,
      variation: world.variation,
    };
    const applicability = guidance?.applies?.(context) ?? APPLIES;
    if (applicability.kind === 'instead') {
      // The learner's fight asks for another input here: held for that one, under its own prompt.
      required.push({ ...input, input: applicability.input, decision: applicability.prompt });
      continue;
    }
    if (applicability.kind === 'later') {
      later.push(input);
      continue;
    }
    if (applicability.kind !== 'applies') {
      skipped.push({ input, applicability });
      continue;
    }
    const aimed = aimsGroundClick(beat) ? guidance?.groundClickAim?.(context) : undefined;
    if (aimed === undefined) required.push(input);
    else {
      const asked = askAim(input, aimed, sample, (marksAt) => tiles?.(beat, input, marksAt) ?? null);
      if (asked.kind === 'held') required.push(asked.input);
      else if (asked.kind === 'clear') clear.push(asked.input);
      else skipped.push(asked.skipped);
    }
  }
  return { held: required.length === 0 ? null : { ...beat, required }, skipped, clear, later };
}

/**
 * One ground click's aim, asked of the learner on its tell from where they stand: `clear` when
 * making no input already answers it (standing, or carrying on along the walk they are on:
 * `answeredWithNoInput`, never judged as a click on their own tile); held when a plain click on some tile answers it, with
 * that tile as its marker (`stepMark`: the hold and its marker are one decision, so the marked tile
 * is always one the hold takes); and otherwise skipped with the line that says why. A click that
 * answers only with Ctrl held, the example's own included, is not held for: the marker says "click
 * here", and nothing about a key. `tilesOf` gives where the example stood, for an input of its own.
 */
function askAim(
  input: BeatInput,
  aimed: GroundClickAim | Extract<BeatApplicability, { readonly kind: 'not-applicable' }>,
  sample: Sample,
  tilesOf: (marksAt: number | undefined) => { readonly from: Tile; readonly landing: Tile } | null = () => null,
):
  | { readonly kind: 'held'; readonly input: BeatInput }
  | { readonly kind: 'clear'; readonly input: BeatInput }
  | { readonly kind: 'skipped'; readonly skipped: SkippedInput } {
  const skip = (asked: BeatInput, reason: string) =>
    ({ kind: 'skipped', skipped: { input: asked, applicability: { kind: 'not-applicable', reason } } }) as const;
  if ('kind' in aimed) return { kind: 'skipped', skipped: { input, applicability: aimed } };
  if (sample.walkHeld) return skip(input, 'You cannot move on this tick.');
  // The facts a click's projection needs, read now: the sample is only the tick callback's.
  const facts = moveFactsOf(sample);
  const answer = (click: WalkInput, before: readonly TakeInput[]): AimAnswer => {
    // Collision reinstalled under the hold: the tell's facts no longer judge any click.
    if (arenaChangedSince(facts)) return { declined: 'the arena was reloaded under the hold' };
    try {
      const move = projectGroundClick(facts, click, before, aimed.readsThrough);
      if ('unknown' in move)
        return { accepted: false, reason: `Guided cannot tell where that click takes you: ${move.unknown}` };
      return aimed.answeredBy(move);
    } catch (error) {
      // A binding fault must not leave the hold unanswerable: it is declined, and says why.
      return { declined: error instanceof Error ? error.message : String(error) };
    }
  };
  // An input of the example's own (not one the learner's fight alone asks for) has its click and its tiles.
  const authored = input.index >= 0 && input.input.kind === 'walk' ? input.input : undefined;
  const example = authored && { click: authored, tiles: tilesOf(aimed.marksAt ?? aimed.readsThrough) };
  const markAfter = (before: readonly TakeInput[]) => stepMark(facts, aimed, example, before);
  const asked = (mark: ExampleStep | null): BeatInput => ({
    ...input,
    aim: { instruction: aimed.instruction, answer, facts, aimed, mark, markAfter, tip: null },
  });
  if (answeredWithNoInput(facts, aimed)) return { kind: 'clear', input: asked(null) };
  const mark = markAfter([]);
  if (mark !== null) return { kind: 'held', input: asked(mark) };
  const withCtrl = someTileAnswers(facts, aimed) || exampleAnswers(input.input, answer);
  return skip(asked(null), withCtrl ? ONLY_WITH_CTRL : NOTHING_ANSWERS);
}

/**
 * The ground click the learner's fight asks for on a tell where the example marks none
 * (`Guidance.unmarkedGroundClick`), as a beat input of its own: the example stood where no input was
 * needed, so there is nothing of the example's to resolve, and the click is judged by its aim alone.
 */
function unmarkedGroundClick(
  where: { readonly sectionId: string; readonly cycle: number; readonly offset: number },
  sample: Sample,
  guidance: Guidance | undefined,
  world: WorldContext,
): ReturnType<typeof askAim> | null {
  const due = guidance?.unmarkedGroundClick?.({ ...where, sample, variation: world.variation });
  if (due === undefined) return null;
  const [x, y] = sample.state.playerPosition;
  // No input of the example's: the click that changes nothing, staying where the learner stands.
  const stay: OffsetInput = { beforeOffset: where.offset, input: { kind: 'walk', to: [x, y] }, decision: due.prompt };
  return askAim(
    { beforeOffset: where.offset, input: stay.input as TakeInput, decision: due.prompt, authored: stay, index: -1 },
    due.aim,
    sample,
  );
}

/**
 * What one tell asks of the learner: the cycle's inputs still `waiting` from earlier tells, then the
 * example's `beat` at this offset (null when it marks none), each decided on this `sample` by
 * {@link applicableBeat}; and what is still waiting after it. The two are decided apart, so a ground
 * click keeps its aim beside a waiting input, and held together, the waiting ones first. Inputs
 * waiting from another cycle are dropped. A waiting input is asked with this tell's offset.
 *
 * A hold is only for inputs that can be made on one tick. A ground click judged by its aim is
 * projected from the tell with nothing else moving the learner, so an input that could change where
 * it goes (a click on a target, a spell, another ground click: anything `knownBeforeGroundClick`
 * does not clear) cannot be staged before it, since no destination could then be judged, nor after
 * it, since it would cancel the walk the aim just took. A run-orb click's effect is known, but it
 * changes how far the click goes, and the hold's marker was verified as a click made on its own.
 * Such an input is set aside for the ground click ({@link heldTogether}): it waits like a `later`
 * one and is asked again on the next tell, where the binding says whether it still applies. (A
 * run-orb click the learner makes of their own accord during the hold is theirs: `respond` moves
 * the marker to a tile the hold takes after it.)
 */
export function tellBeat(
  beat: Beat | null,
  waiting: WaitingInputs | null,
  where: { readonly sectionId: string; readonly cycle: number; readonly offset: number; readonly tick: number },
  sample: Sample,
  guidance: Guidance | undefined,
  world: WorldContext = { variation: null },
  tiles?: ExampleTiles,
): {
  readonly held: Beat | null;
  readonly skipped: readonly SkippedInput[];
  readonly waiting: WaitingInputs | null;
} {
  const { held, skipped, waiting: waits } = askTell(beat, waiting, where, sample, guidance, world, tiles);
  return { held, skipped, waiting: waits };
}

/** {@link tellBeat}, with the aimed ground clicks that making no input already answers (`clear`). */
function askTell(
  beat: Beat | null,
  waiting: WaitingInputs | null,
  where: { readonly sectionId: string; readonly cycle: number; readonly offset: number; readonly tick: number },
  sample: Sample,
  guidance: Guidance | undefined,
  world: WorldContext,
  tiles: ExampleTiles | undefined,
): {
  readonly held: Beat | null;
  readonly skipped: readonly SkippedInput[];
  readonly clear: readonly BeatInput[];
  readonly waiting: WaitingInputs | null;
} {
  const carried =
    waiting !== null && waiting.sectionId === where.sectionId && waiting.cycle === where.cycle ? waiting.inputs : [];
  const parts = [
    ...(carried.length === 0
      ? []
      : [applicableBeat({ ...where, required: carried, optional: [] }, sample, guidance, world, tiles)]),
    ...(beat === null ? [] : [applicableBeat(beat, sample, guidance, world, tiles)]),
  ];
  const required = parts.flatMap((part) => part.held?.required ?? []);
  const later = parts.flatMap((part) => part.later);
  const skipped = parts.flatMap((part) => part.skipped);
  // A ground click the fight asks of the learner here although the example marks none on this tell.
  const marksWalk = [...carried, ...(beat?.required ?? []), ...(beat?.optional ?? [])].some(
    (input) => input.input.kind === 'walk',
  );
  const due = marksWalk ? null : unmarkedGroundClick(where, sample, guidance, world);
  if (due?.kind === 'held') required.push(due.input);
  else if (due?.kind === 'skipped') skipped.push(due.skipped);
  const { together, aside } = heldTogether(required);
  // Those the binding put off, then those set aside on this tell.
  const waits = [...later, ...aside];
  return {
    held: together.length === 0 ? null : { ...where, required: together, optional: beat?.optional ?? [] },
    skipped,
    clear: [...parts.flatMap((part) => part.clear), ...(due?.kind === 'clear' ? [due.input] : [])],
    waiting: waits.length === 0 ? null : { sectionId: where.sectionId, cycle: where.cycle, inputs: waits },
  };
}

/** What one tell asks of the learner, decided once for whoever shows it ({@link resolveTell}). */
export interface Tell {
  /** The inputs it holds for, each aimed ground click with its marker and its tip; null when it holds for nothing. */
  readonly held: Beat | null;
  /** What it asks, in words: the prompts of the inputs held for. Null when nothing is asked on it. */
  readonly prompt: string | null;
  /** The marked inputs it does not hold for, with why. */
  readonly skipped: readonly SkippedInput[];
  /** Aimed ground clicks that making no input already answers: neither held nor said. */
  readonly clear: readonly BeatInput[];
  /** The cycle's inputs still waiting after it, for the next tell. */
  readonly waiting: WaitingInputs | null;
  /** The example clicks a cycle-produced NPC here that the learner's cycle has not produced: nothing is decided. */
  readonly unresolved: SpawnedInput | null;
  /**
   * An input it would hold for clicks an NPC the learner cannot click on this sample (dead, not yet
   * targetable): a held clock cannot change that, so nothing is held and nothing is prompted.
   */
  readonly unclickable: { readonly input: BeatInput; readonly why: UnclickableTarget } | null;
  /** The example marks a decision on this tell. */
  readonly marked: boolean;
  /**
   * The tell decided something: the example marks a decision on it, or the learner's fight asked for
   * or declined one. False where nothing is marked and what waits is still waiting.
   */
  readonly decided: boolean;
}

/**
 * The one decision about a tell, for everything that acts on it: the example's beat at this offset in
 * the learner's fight (`beatAt`), the cycle's waiting inputs, what the binding says applies and each
 * ground click's aim with its marker ({@link tellBeat}), whether what would be held can be clicked at
 * all, each aimed click's tip, the prompt, and what waits on. Guided installs the result, a drill
 * shows its prompt and marker, and a control advances it tell by tell to the one it asks about
 * (`guidedAnswerOf`); Watch plays the authored performance and takes only its markers. It reads the
 * sample and nothing of the session, so all three get the same answer.
 */
export function resolveTell(ask: {
  /** The span's example, as authored. */
  readonly example: readonly OffsetInput[];
  readonly where: {
    readonly sectionId: string;
    readonly cycle: number;
    readonly offset: number;
    readonly tick: number;
  };
  readonly sample: Sample;
  readonly spawns?: CycleSpawns;
  readonly swaps?: ReadonlyMap<number, OffsetInput>;
  /** What the cycle's earlier tells left waiting. */
  readonly waiting: WaitingInputs | null;
  readonly guidance: Guidance | undefined;
  readonly world?: WorldContext;
  readonly tiles?: ExampleTiles;
  /** The lesson's tips, for a held ground click's. */
  readonly tips?: readonly Tip[];
}): Tell {
  const { where, sample, guidance, waiting } = ask;
  const nothing = { held: null, prompt: null, skipped: [], clear: [], unresolved: null, unclickable: null };
  const beat = beatAt(ask.example, where, ask.spawns, ask.swaps);
  if (beat !== null && 'unresolved' in beat) {
    return { ...nothing, waiting, unresolved: beat.unresolved, marked: true, decided: false };
  }
  // With no beat and nothing waiting, only a ground click the binding sees in the learner's fight can be asked.
  if (beat === null && waiting === null && guidance?.unmarkedGroundClick === undefined) {
    return { ...nothing, waiting: null, marked: false, decided: false };
  }
  const asked = askTell(beat, waiting, where, sample, guidance, ask.world ?? { variation: null }, ask.tiles);
  const rest = {
    skipped: asked.skipped,
    clear: asked.clear,
    waiting: asked.waiting,
    unresolved: null,
    marked: beat !== null,
    decided: beat !== null || asked.held !== null || asked.skipped.length > 0,
  };
  for (const input of asked.held?.required ?? []) {
    const why = unclickableTarget(input.input, sample);
    if (why !== null) return { ...rest, held: null, prompt: null, unclickable: { input, why } };
  }
  const held =
    asked.held === null
      ? null
      : { ...asked.held, required: asked.held.required.map((input) => withTip(input, ask.tips ?? [], sample)) };
  return { ...rest, held, prompt: held === null ? null : beatPrompt(held), unclickable: null };
}

/** A beat's prompt: what Guided asks for each marked input, in order. */
export function beatPrompt(beat: Beat): string {
  return beat.required.map(promptOf).join(' ');
}

/**
 * An aimed ground click with its decision's tip decided for this tell: shown only where it is true of
 * where the learner stands. The tip's own rule says so (`Tip.follow` on the tell's sample: a click
 * the hold takes), so an aim restates it only where its wording asks for more than that
 * (`GroundClickAim.untipped`). Any other input is returned as it is: its tip is its decision's.
 */
function withTip(input: BeatInput, tips: readonly Tip[], sample: Sample): BeatInput {
  const { aim } = input;
  if (aim === undefined) return input;
  const prompt = input.authored.decision;
  const tip = prompt === undefined ? undefined : tips.find((candidate) => candidate.decisions.includes(prompt));
  if (tip === undefined || aim.aimed.untipped === true) return input;
  let followed = false;
  try {
    followed = tip.follow(sample).some((step) => {
      if (step.kind !== 'walk') return false;
      const judged = aim.answer(step, []);
      return 'accepted' in judged && judged.accepted;
    });
  } catch {
    // A tip whose rule cannot be followed here is not shown; the certificate plays it on its own.
  }
  return followed ? { ...input, aim: { ...aim, tip: tip.text } } : input;
}

/**
 * The inputs of one tell that a learner can make on the same tick, and those set `aside` for a later
 * tell. With no ground click judged by its aim among them, all of them, as authored. With one, that
 * click and whatever changes nothing about where it goes (a prayer, gear; not the run orb, which
 * changes how far a click goes, and the marker is verified as a click made on its own); the tell's own aimed
 * click when a waiting one comes due beside it, as the last in order is. An input set aside drops the
 * aim it was asked with: the tell it is asked on next gives it its own.
 */
function heldTogether(required: readonly BeatInput[]): {
  readonly together: readonly BeatInput[];
  readonly aside: readonly BeatInput[];
} {
  const aimed = required.map((input) => input.aim !== undefined).lastIndexOf(true);
  if (aimed < 0) return { together: required, aside: [] };
  const together: BeatInput[] = [];
  const aside: BeatInput[] = [];
  for (const [index, input] of required.entries()) {
    if (index === aimed || neutralBeforeGroundClick(input.input)) together.push(input);
    else {
      const { aim: _aim, ...asked } = input;
      aside.push(asked);
    }
  }
  return { together, aside };
}

/** Whether the example's own click answers from the learner's tile: then no sweep is needed to hold. */
function exampleAnswers(input: TakeInput, answer: (click: WalkInput, before: readonly TakeInput[]) => AimAnswer) {
  if (input.kind !== 'walk') return false;
  const judged = answer(input, []);
  return 'accepted' in judged && judged.accepted;
}

/**
 * A beat whose ground click may be judged by its aim: its one marked input is a ground click, and no
 * other input of the beat is one. Any other beat (several marked inputs, a second walk) stays exact.
 */
function aimsGroundClick(beat: Beat): boolean {
  return (
    beat.required.length === 1 &&
    beat.required[0].input.kind === 'walk' &&
    !beat.optional.some((input) => input.input.kind === 'walk')
  );
}

const APPLIES: BeatApplicability = Object.freeze({ kind: 'applies' });

/**
 * For a binding's `guidance`: `input` turns on the protection prayer that `sample` already has active.
 * The prayer book sends the icon clicked, so making that input would turn the prayer off.
 */
export function protectionAlreadyActive(input: AuthoredInput, sample: Sample): boolean {
  return (
    input.kind === 'action' &&
    input.action.type === 'protectionPrayer' &&
    input.action.prayer !== null &&
    input.action.prayer === sample.state.activePrayer
  );
}

/** The answer so far, in the order staged. */
export interface BeatAnswer {
  /** Its required inputs in the order answered so far, then the rest (see {@link respond}). */
  beat: Beat;
  readonly staged: TakeInput[];
  /** The next required input not yet staged. */
  next: number;
}

export type BeatResponse =
  /** Stage it; `complete` once every required input is staged. */
  | { readonly kind: 'stage'; readonly complete: boolean }
  /** A repeat of an input already staged that the beat does not ask for again: ignored, with no explanation. */
  | { readonly kind: 'duplicate' }
  /** Not the answer: dropped, with a short explanation. Never a miss. */
  | { readonly kind: 'wrong'; readonly explanation: string }
  /** The hold cannot be answered any more (an aim declined it): let go of it, and say why. */
  | { readonly kind: 'decline'; readonly reason: string };

/**
 * One learner intent against the beat: the next required input first (so a beat that repeats a control
 * takes each occurrence in turn), then a later required one ("first, ..."), then a repeat of one already
 * staged (ignored), then a supporting input. A click is the take's input only with the same modifier
 * (`ctrl`) as the take's; one that differs only there is refused, and the explanation names the key.
 * A ground click with an aim is the exception: it is judged by where it takes the learner, however clicked.
 *
 * Clicks on NPCs the cycle produced, of one spawn kind with the same action and modifier, are one set,
 * taken in either order: within the beat, the one clicked becomes the next step; across the cycle
 * (given its `order`), one a later marked beat asks for is taken now, and that beat asks for the one
 * this step did instead.
 */
export function respond(answer: BeatAnswer, intent: LearnerIntent, order?: CycleOrder): BeatResponse {
  if (intent.kind !== 'other') {
    takeInterchangeable(answer, takeInputOf(intent));
    if (order !== undefined) takeAcrossBeats(answer, takeInputOf(intent), order);
  }
  const { required, optional } = answer.beat;
  const expected = required[answer.next];
  const asked = promptOf(expected);
  if (intent.kind !== 'other') {
    const input = takeInputOf(intent);
    if (expected.aim !== undefined && input.kind === 'walk') {
      // Any ground click, the example's own included, is judged by where it takes the player, with
      // the modifier the learner used: the projection moves them as that click would.
      const judged = expected.aim.answer(input, answer.staged);
      if ('declined' in judged) return { kind: 'decline', reason: judged.declined };
      if (!judged.accepted) return { kind: 'wrong', explanation: judged.reason };
      answer.staged.push(input);
      answer.next += 1;
      return { kind: 'stage', complete: answer.next === required.length };
    }
    if (expected.aim === undefined && sameClick(expected.input, input)) {
      if (!sameInput(expected.input, input)) {
        return { kind: 'wrong', explanation: `${ctrlLead(expected.input)} ${expected.decision}` };
      }
      answer.staged.push(input);
      answer.next += 1;
      return { kind: 'stage', complete: answer.next === required.length };
    }
    if (required.slice(answer.next + 1).some((later) => sameInput(later.input, input))) {
      return { kind: 'wrong', explanation: `First: ${asked}` };
    }
    if (answer.staged.some((staged) => sameInput(staged, input))) return { kind: 'duplicate' };
    const support = optional.find((candidate) => sameClick(candidate.input, input));
    if (support !== undefined) {
      if (!sameInput(support.input, input)) {
        return { kind: 'wrong', explanation: `${ctrlLead(support.input)} ${asked}` };
      }
      // Nothing that could change where the aimed click goes is staged before it.
      if (expected.aim !== undefined && !knownBeforeGroundClick(input)) {
        return { kind: 'wrong', explanation: `First: ${asked}` };
      }
      if (expected.aim !== undefined && !neutralBeforeGroundClick(input)) {
        // The run orb changes how far a click goes: the marker is resolved again under it, and the
        // click is not taken where no plain click would then answer (the hold would have no way out).
        const mark = expected.aim.markAfter([...answer.staged, input]);
        if (mark === null) return { kind: 'wrong', explanation: `First: ${asked}` };
        const marked = { ...expected, aim: { ...expected.aim, mark } };
        answer.beat = { ...answer.beat, required: required.map((each) => (each === expected ? marked : each)) };
      }
      answer.staged.push(input);
      return { kind: 'stage', complete: false };
    }
  }
  return { kind: 'wrong', explanation: `${wrongLead(expected.input, intent)} ${asked}` };
}

/**
 * When `input` is a later required click on a cycle-produced NPC that the next one could stand in for
 * (same spawn kind, action and modifier), the two swap places, so the learner's choice is the next step.
 */
function takeInterchangeable(answer: BeatAnswer, input: TakeInput): void {
  const { required } = answer.beat;
  const expected = required[answer.next];
  if (expected === undefined || sameInput(expected.input, input)) return;
  const set = spawnedSet(expected);
  if (set === null) return;
  const later = required.findIndex(
    (candidate, index) => index > answer.next && spawnedSet(candidate) === set && sameInput(candidate.input, input),
  );
  if (later < 0) return;
  const order = [...required];
  [order[answer.next], order[later]] = [order[later], order[answer.next]];
  answer.beat = { ...answer.beat, required: order };
}

/**
 * When `input` is not this beat's but is the NPC a later marked beat of the cycle asks for, of the next
 * step's set, the two swap: this step takes it (with that beat's prompt), and that beat asks for the
 * NPC this step named (with this step's prompt), as {@link takeInterchangeable} does within a beat.
 */
function takeAcrossBeats(answer: BeatAnswer, input: TakeInput, order: CycleOrder): void {
  const { required, offset } = answer.beat;
  const expected = required[answer.next];
  if (expected === undefined || required.some((candidate) => sameInput(candidate.input, input))) return;
  const set = spawnedSet(expected.authored.input);
  if (set === null) return;
  const effective = order.example.map((authored, index) => order.swaps.get(index) ?? authored);
  const laterIndex = effective.findIndex((later) => {
    if (later.beforeOffset <= offset || later.decision === undefined || spawnedSet(later.input) !== set) return false;
    const resolved = resolveInput(later.input, order.spawns);
    return resolved !== null && sameInput(resolved, input);
  });
  if (laterIndex < 0) return;
  const later = effective[laterIndex];
  const here: OffsetInput = { ...expected.authored, input: later.input, decision: later.decision };
  const there: OffsetInput = { ...later, input: expected.authored.input, decision: expected.authored.decision };
  order.swaps.set(expected.index, here);
  order.swaps.set(laterIndex, there);
  const steps = [...required];
  steps[answer.next] = { ...expected, input, decision: later.decision, authored: here };
  answer.beat = { ...answer.beat, required: steps };
}

/** The set a click on a cycle-produced NPC belongs to: its spawn kind, action and modifier; null for any other input. */
function spawnedSet(input: BeatInput | AuthoredInput): string | null {
  const authored = 'authored' in input ? input.authored.input : input;
  if (authored.kind !== 'spawned') return null;
  return canonicalJson({ spawned: authored.target.spawned, action: authored.action, ctrl: authored.ctrl === true });
}

/** Names the modifier the take's click had (or did not have) that the learner's differed in. */
function ctrlLead(take: TakeInput): string {
  return take.ctrl === true
    ? 'With Ctrl: the example held Ctrl for this click.'
    : 'Without Ctrl: the example clicked with no key held.';
}

/** The intent as exactly the take input it is (its kind, target and `ctrl`), detached from the caller's objects. */
export function takeInputOf(intent: TakeInput): TakeInput {
  const ctrl = intent.ctrl === true ? { ctrl: true as const } : {};
  return intent.kind === 'walk'
    ? { kind: 'walk', to: [intent.to[0], intent.to[1]], ...ctrl }
    : { kind: 'action', action: structuredClone(intent.action), ...ctrl };
}

/** The same input: the same click ({@link sameClick}) with the same modifier. */
export function sameInput(a: TakeInput, b: TakeInput): boolean {
  return sameClick(a, b) && (a.ctrl === true) === (b.ctrl === true);
}

/** The same action and target as the take's input, for a walk the same destination tile, whatever the modifier. */
function sameClick(a: TakeInput, b: TakeInput): boolean {
  if (a.kind === 'walk' || b.kind === 'walk') {
    return a.kind === 'walk' && b.kind === 'walk' && a.to[0] === b.to[0] && a.to[1] === b.to[1];
  }
  return canonicalJson(a.action) === canonicalJson(b.action);
}

/** Inputs of a kind: a wrong answer of the expected kind is "not that one", any other "not part of this beat". */
function family(input: LearnerIntent): string {
  if (input.kind === 'walk') return 'walk';
  if (input.kind === 'other') return 'other';
  switch (input.action.type) {
    case 'protectionPrayer':
    case 'offensivePrayer':
    case 'independentPrayer':
    case 'quickPrayerToggle':
      return 'prayer';
    case 'equipFromInventory':
    case 'equipAmmoFromInventory':
    case 'itemAction':
    case 'dropItem':
    case 'swapInventory':
    case 'unequip':
    case 'unequipAmmo':
    case 'unequipQuiverAmmo':
    case 'equipmentSlotClick':
      return 'item';
    case 'castMarkOfDarkness':
    case 'castDeathCharge':
    case 'castThrall':
    case 'manualCast':
    case 'selectedSpellChange':
      return 'spell';
    case 'attackTarget':
    case 'npcInteraction':
      return 'target';
    default:
      return input.action.type;
  }
}

const SAME_FAMILY_LEAD: Readonly<Record<string, string>> = {
  walk: 'Not that tile.',
  prayer: 'Not that prayer.',
  item: 'Not that item.',
  spell: 'Not that spell.',
  target: 'Not that target.',
};

function wrongLead(expected: TakeInput, intent: LearnerIntent): string {
  const kind = family(intent);
  if (kind !== family(expected) || kind === 'other') return 'That is not part of this beat.';
  return SAME_FAMILY_LEAD[kind] ?? 'Not that.';
}
