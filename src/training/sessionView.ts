import { OSRS_TICK_MS } from '../types/simulation';
import type { HelpToggles } from './help';
import { DEFAULT_HELP } from './help';
import { type CycleReport, type EntryState, practicesOpenEnded } from './judge';
import type { OffsetInput, Tech, TechPurpose, Tile } from './model';
import { loadAllTechProgress, type TechProgress } from './progress';
import { sectionCycles } from './tech';

/**
 * What a training UI renders: one immutable snapshot of a {@link TrainingSession}, read through its
 * `subscribe`/`getSnapshot` pair. A new snapshot is published at most once per committed tick, plus
 * once per learner action or finished preparation, never per animation frame. Everything a strip or
 * panel shows is in it; no further lookups are needed.
 *
 * A tick lasts `tickMs` (600 ms, `OSRS_TICK_MS`, in this phase). To animate between ticks, advance
 * from the published `offset` (or transport `position`) at that rate from the moment the snapshot
 * arrived. The ghost and the pointer read the example track instead, which publishes nothing.
 */
export interface TrainingSessionView {
  readonly techId: string;
  readonly title: string;
  /** The current section's one-line summary (the first section's before an attempt runs). */
  readonly summary: string | null;
  readonly mode: TrainingMode;
  readonly phase: TrainingPhase;
  /** What the learner can do right now. */
  readonly actions: TrainingActions;
  /** The decision prompt of the beat on this tick (`now`) or the next one coming; null when none. */
  readonly prompt: PromptView | null;
  /** The latest verdict; it stays until the next replaces it, through re-arms and mode switches. */
  readonly lastVerdict: VerdictView | null;
  /**
   * Why the fight stopped, in one line, whatever the verdict: the last section's `until` ending or its
   * `endsWhen` ending, once its signal ended the attempt or practice, until the fight is set up again.
   * Null otherwise.
   */
  readonly ending: string | null;
  /**
   * A preview: Watch looping beside a menu that shows the lesson (see the session's `preview`
   * option). The cue strip has nothing to add to it.
   */
  readonly preview: boolean;
  /**
   * The step markers to draw, when the mode's toggle is on (`help.stepMarkers`; in Drill
   * `help.drillStepMarkers`): every tell of the run shown so far in Watch, a preview, a drill and
   * Review (the scene's displayed tick picks which show), the held tell only while Guided holds on it.
   */
  readonly stepMarks: readonly StepMarkView[] | null;
  /**
   * The latest slip in the learner's open cycle of a live Drill, the first included, said as it
   * happens: a hazard firing, an outcome failing or a checkpoint missed, whether or not it decided
   * the cycle. A new object only when a new slip is observed (the strip can key on it); null when the
   * cycle closes (its report says the rest), on re-arm, and in Guided, Watch, Review and recording.
   * It changes no verdict, count, report, progress or assisted status.
   */
  readonly slip: SlipView | null;
  /**
   * What a live Drill is saying of a required check that went against the learner, as it happens: the
   * slip, for as long as all it shows takes to read ({@link missWords}: the lead, the reason and its
   * tip; `readingTicks`), then null.
   * One at a time, like the note: a miss that comes while another is still being read waits its turn,
   * and is dropped if that does not come soon. When an attempt ends on a miss it is that miss, and it
   * stays through the `verdict` phase, until the next attempt is set up ({@link verdictWaitMs}) or the
   * learner restarts. Null outside a Drill's `live` and `verdict` phases. It changes no verdict, count,
   * report or progress. The session always sets it; optional only so hand-built views compile.
   */
  readonly missed?: SlipView | null;
  /**
   * In a Drill's `verdict` phase, how long that phase lasts before the next attempt is set up, in
   * milliseconds from the verdict: the usual pause after a clean attempt, and after a miss at least
   * the time the miss takes to read, tip included ({@link missWords}). Constant while the phase lasts;
   * null otherwise. A restart
   * ends the wait at once. The session always sets it; optional only so hand-built views compile.
   */
  readonly verdictWaitMs?: number | null;
  /**
   * The run is over and nothing starts by itself: a whole fight (`purpose: 'fight'`) rests on its
   * ending, in a Drill's `verdict` phase or after a Guided run played through, until the learner
   * restarts (`restart`). False for every lesson that repeats, where {@link verdictWaitMs} says when.
   * The session always sets it; optional only so hand-built views compile.
   */
  readonly awaitsRestart?: boolean;
  /**
   * The line said between decisions right now, for as long as it takes to read (`readingTicks`), after
   * it happens; see {@link NoteView}.
   */
  readonly note: NoteView | null;
  /**
   * The Drill's latest settled cycles in full, each observed to its end: an open-ended drill's last
   * cycle, or a one-shot attempt's cycles so far. They stay, as `lastVerdict` does, until the next
   * unit settles one, and are the same array until then. Optional only so hand-built views compile.
   */
  readonly reports?: readonly CycleReportView[];
  readonly stats: StatsView;
  /** The latest judged units, oldest first, at most {@link RECENT_RESULTS}. */
  readonly recent: readonly RecentResult[];
  /**
   * The settled results of this session, oldest first, at most {@link RECEIPT_LIMIT}: one per settled
   * unit, see {@link ResultReceipt}. The same array until another unit settles; each receipt is frozen,
   * so one held after it leaves the list stays readable.
   */
  readonly receipts: readonly ResultReceipt[];
  /** The receipt whose miss Review plays now (its frames are kept); null when none can be reviewed. */
  readonly reviewableReceipt: number | null;
  /** The cycle being played (Solo and Watch); null between cycles, before and after an attempt, and in Review. */
  readonly cycle: CycleView | null;
  /** While an attempt waits for a start (a section's, or the entry's): its name, for "waiting for <it>". */
  readonly waitingFor: string | null;
  /** Finding the rhythm, in cycle or lost; null for a Tech without an entry. */
  readonly entry: EntryState | null;
  /** The miss Review replays: the most recent failure in Solo. Null when there is nothing to review. */
  readonly review: ReviewAnchor | null;
  /** Watch and Review playback; null in Solo. */
  readonly transport: TransportView | null;
  readonly help: HelpToggles;
  /** Set in the `error` phase only. */
  readonly error: ErrorView | null;
  /** The committed tick the view reflects, or the tick of the frame shown in Watch and Review; null before any. */
  readonly tick: number | null;
  /** Guided's state; null in every other mode. */
  readonly guided: GuidedView | null;
  /**
   * The example no longer matches the learner's world (Drill, Guided, and the frame shown in Review),
   * so the ghost and the pointer show nothing until it does again; null while it matches.
   */
  readonly outOfSync: OutOfSyncView | null;
  /**
   * The drill's unit in progress counts as assisted, as it will be stored: the ghost was on in it, or is
   * on while its result can still change. Before a run, whether the ghost is on. Shown, never stored.
   * Drill only.
   */
  readonly assisted: boolean;
  /** How long one tick lasts now, in ms: animate between ticks at this rate. */
  readonly tickMs: number;
  /**
   * Recording a take by playing (development builds only); null where the session cannot record.
   * Optional only so hand-built views compile.
   */
  readonly authoring?: AuthoringView | null;
  /**
   * Which world of a Tech with variations is shown: in Watch (each viewing the next), in Review (the
   * one that was played) and while recording. Null in a drill, which never says before the fight
   * shows it, and for a Tech without variations. Optional only so hand-built views compile.
   */
  readonly variation?: VariationView | null;
  /**
   * The Tech's sections that have a name for the learner, by section id; see {@link cycleName}. Optional
   * only so hand-built views compile.
   */
  readonly sectionNames?: SectionNames;
}

/** A section's name for the learner (`Section.name`), and whether it plays more than once. */
export interface SectionNameView {
  readonly name: string;
  readonly repeats: boolean;
}

export type SectionNames = Readonly<Record<string, SectionNameView>>;

/**
 * A cycle as the learner calls it: a named section that plays once by its name alone ("Opening"), a
 * repeating one with the cycle's number ("Cycle 5"). Null for a section without a name (and `entry`),
 * which the caller words as it always has.
 */
export function cycleName(names: SectionNames | undefined, sectionId: string, cycle: number): string | null {
  const section = names?.[sectionId];
  if (section === undefined) return null;
  return section.repeats ? `${section.name} ${cycle}` : section.name;
}

/** The names of a Tech's named sections, for {@link TrainingSessionView.sectionNames}. */
export function sectionNamesOf(tech: Tech): SectionNames {
  return deepFreeze(
    Object.fromEntries(
      tech.sections.flatMap((section) =>
        section.name === undefined ? [] : [[section.id, { name: section.name, repeats: sectionCycles(section) > 1 }]],
      ),
    ),
  );
}

/** A settled cycle's report (see `CycleReport`), and which cycle it is. */
export interface CycleReportView extends CycleReport {
  readonly sectionId: string;
  /** 1-based. */
  readonly cycle: number;
}

/** One world of a Tech's variations, by name. */
export interface VariationView {
  readonly name: string;
  /** 0-based, in the Tech's `variations` order. */
  readonly index: number;
  readonly count: number;
}

/**
 * Authoring by playing. `recording`: the author plays the prepared situation as a drill (`mode` is
 * `solo`, the verdicts show in `lastVerdict`, nothing is counted) and every input is kept as it reaches
 * the engine; it ends when the attempt does, or on stop. `done`: the recording is over; `take` follows
 * once the take is extracted and certified.
 */
export interface AuthoringView {
  readonly state: 'idle' | 'recording' | 'done';
  /** Inputs kept so far (`recording`) or in the finished recording (`done`). */
  readonly inputs: number;
  /** The result of the finished recording; null until it is ready. */
  readonly take: AuthoredTake | null;
  /**
   * The Tech's variations an author can record, by name, in `record(index)` order; empty for a Tech
   * without variations. Optional only so hand-built views compile.
   */
  readonly variations?: readonly string[];
}

/** A finished recording as a take: its source text and its certification. */
export interface AuthoredTake {
  /**
   * TypeScript for the Tech file: each span's `example`, with no decision marked. Null when something
   * recorded cannot be part of a take (`rejected`): no almost-correct take is ever offered.
   */
  readonly snippet: string | null;
  /** The take passes its goal and reproduces what was played, frame for frame: ready to paste. */
  readonly usable: boolean;
  /** Recorded inputs a take cannot hold, in order. */
  readonly rejected: readonly RejectedInput[];
  /** Spans played more than once whose cycles differ from the one extracted (the first). */
  readonly disagreements: readonly CycleDisagreement[];
  /** The take performed quietly against the Tech's goal; null when it was not performed (`rejected`). */
  readonly goal:
    | { readonly passed: true }
    | { readonly passed: false; readonly tick: number; readonly reason: string }
    | null;
  /** Where the take's frames first differ from the played ones; null when they match or were not compared. */
  readonly firstDifference: FrameDifference | null;
  /** Everything above as lines, for a plain display or the console. */
  readonly report: readonly string[];
}

export interface RejectedInput {
  /** Applied before advancing this tick. */
  readonly tick: number;
  /** The input's kind or action type (`walk`, `protectionPrayer`, `interfaceClick`). */
  readonly type: string;
  readonly reason: string;
}

export interface CycleDisagreement {
  /** The section id, or `entry`. */
  readonly spanId: string;
  readonly cycle: number;
  /** Inputs, as the snippet writes them, that only the first cycle or only this one had. */
  readonly onlyFirst: readonly string[];
  readonly onlyThis: readonly string[];
  /** Offsets where both made the same inputs, in another order: each cycle's, as the snippet writes them. */
  readonly reordered: readonly {
    readonly offset: number;
    readonly first: readonly string[];
    readonly played: readonly string[];
  }[];
}

export interface FrameDifference {
  readonly tick: number;
  /** The player frame's field (`tile`, `prayers`, `intents`...), or `recording` when the play ended first. */
  readonly field: string;
  readonly take: string;
  readonly played: string;
}

/**
 * The learner-facing modes: Drill (`solo`, judged), Guided (the fight holds on each decision beat
 * until the learner answers with the real control; never scored), Watch and Review. The ghost is a
 * help toggle, not a mode.
 */
export type TrainingMode = 'solo' | 'guided' | 'watch' | 'review';

/**
 * - `preparing`: applying the situation (or pre-rolling the example); the fight clock is held.
 * - `ready`: Solo (or Guided) is set up and waits for the learner to start the first attempt.
 * - `live`: a Solo attempt is running. Misses show in `lastVerdict` and play continues. In Guided,
 *   the fight runs between beats at the learner's own pace; see `guided` for its state.
 * - `holding`: Guided holds the fight on a decision beat until the learner answers; see `guided.hold`.
 * - `verdict`: a one-shot attempt (or an open-ended drill that ran out) has ended; the verdict shows
 *   briefly and the session re-arms the situation on its own.
 * - `watching`: the demonstration plays on the learner's character; `paused`: it is paused or ended.
 * - `reviewing`: Review is showing the learner's own frames of the miss.
 * - `error`: the drill could not be set up or stopped on an internal error; see `error`.
 */
export type TrainingPhase =
  | 'preparing'
  | 'ready'
  | 'live'
  | 'holding'
  | 'verdict'
  | 'watching'
  | 'paused'
  | 'reviewing'
  | 'error';

/** Availability flags; a disabled action is a no-op if called anyway. */
export interface TrainingActions {
  /** Start the first Solo attempt (in `ready`). */
  readonly start: boolean;
  /** Re-arm the situation now (Solo and Guided, also mid-preparation and to retry after an error); never counts as a miss. */
  readonly restart: boolean;
  /** Switch to Solo, from a fresh ready state. */
  readonly solo: boolean;
  /** Switch to Guided, from a fresh ready state. */
  readonly guided: boolean;
  /** Show the demonstration. */
  readonly watch: boolean;
  /** Open Review on the most recent miss. */
  readonly review: boolean;
  readonly exit: boolean;
}

export interface PromptView {
  readonly text: string;
  /** The beat's input offset in its cycle: the input lands before advancing that tick of the cycle. */
  readonly offset: number;
  /** True on the sample that shows the tell, the last before the input must land. */
  readonly now: boolean;
}

export interface VerdictView {
  readonly passed: boolean;
  readonly tick: number;
  /** The section (or `entry`) and the 1-based cycle; both null for a whole attempt's pass. */
  readonly sectionId: string | null;
  readonly cycle: number | null;
  /** What failed (a hazard, outcome or checkpoint name); null for a pass. */
  readonly evidence: string | null;
  /** Why, in words the learner can act on; null for a pass. */
  readonly reason: string | null;
}

/** What is counted: cycles in open-ended practice, otherwise whole attempts. */
export type JudgedUnit = 'cycle' | 'attempt';

/** Facts only: there is no target, goal-reached state or mastery. */
export interface StatsView {
  readonly unit: JudgedUnit;
  /** Stored, for the Tech's current goal version. */
  readonly attempts: number;
  readonly cleanPasses: number;
}

/** The most settled results a session keeps; the oldest goes first. */
export const RECEIPT_LIMIT = 50;
/** The most distinct slips a receipt keeps, in the order they happened. */
export const RECEIPT_SLIPS = 8;

/**
 * What a settled unit came to. `interrupted`: closed with no verdict by the fight itself (the boss
 * defeated, the fight's end, an `until` signal); a unit the learner left by switching or restarting
 * settles nothing.
 */
export type ReceiptOutcome = 'clean' | 'miss' | 'interrupted';

/**
 * One settled unit, as it stood when it settled: a Drill attempt (one-shot Tech) or loop (open-ended
 * practice), or the ending that stopped a run. Small and immutable; nothing in it changes afterward.
 */
export interface ResultReceipt {
  /** Unique in the session, increasing: a stable key. */
  readonly id: number;
  /** The counted unit's `RecentResult.id`; null for one not counted (interrupted, or an ending alone). */
  readonly unit: number | null;
  readonly techId: string;
  /** Drill settles units; Guided, never judged, files only the ending that stopped it. */
  readonly mode: 'solo' | 'guided';
  /** Null only on an ending receipt with no unit of its own: nothing was open when the run ended. */
  readonly outcome: ReceiptOutcome | null;
  /** The loop in open-ended practice; both null for a whole one-shot attempt or an ending alone. */
  readonly sectionId: string | null;
  readonly cycle: number | null;
  /** The tick it settled on. */
  readonly tick: number;
  /** Played with the ghost (shown, never stored). */
  readonly assisted: boolean;
  /** A miss's evidence and reason, as `lastVerdict` words them; null otherwise. */
  readonly evidence: string | null;
  readonly reason: string | null;
  /** The tip for the check a miss failed on (`Tip`), as its advice; null for none. Optional only so hand-built receipts compile. */
  readonly tip?: string | null;
  /** The distinct slips (name and reason) it showed, in order, at most {@link RECEIPT_SLIPS}. */
  readonly slips: readonly SlipView[];
  /** Its settled cycle reports: a loop's own, a one-shot attempt's every cycle. */
  readonly reports: readonly CycleReportView[];
  /** The ending that stopped the run, when this unit carried it. */
  readonly ending: string | null;
  /**
   * For a miss: the lessons that practice alone what it missed, one entry per required check it
   * missed that names one (`practicedIn`), in the order missed; never this lesson itself, never for a
   * reminder. An offer to show, nothing more: see {@link practiceOffers} for their titles. The session
   * always sets it, empty when there is none; optional only so hand-built receipts compile.
   */
  readonly practice?: readonly PracticeRef[];
}

/** The lead a Drill's miss is said under, as it happens and in its verdict. */
export const MISS_LEAD = 'Missed.';

/**
 * Everything a Drill shows for one miss, as the words it is timed by: the lead, the reason, and the
 * tip when the check has one. The session times `missed` and the wait after a miss on these
 * (`readingTicks`), so a presenter that shows all three needs no timer of its own.
 */
export function missWords(slip: Pick<SlipView, 'reason' | 'tip'>): string {
  return [MISS_LEAD, slip.reason, ...(slip.tip ? [slip.tip] : [])].join(' ');
}

/** A missed required check and the Tech that practices its mechanic on its own. */
export interface PracticeRef {
  /** The check's name, as the receipt's `evidence` and `slips` name it. */
  readonly check: string;
  readonly techId: string;
}

/** A lesson to offer after a miss: starting it is choosing it in the chooser, by its id. */
export interface PracticeOffer {
  readonly techId: string;
  readonly title: string;
  /** The missed checks it practices, by name. */
  readonly checks: readonly string[];
}

/**
 * The lessons a result offers, with their titles from `techs` (the catalog), one per lesson in the
 * order missed. A reference to a Tech not in `techs` offers nothing.
 */
export function practiceOffers(receipt: ResultReceipt | null, techs: readonly Tech[]): readonly PracticeOffer[] {
  const offers: { techId: string; title: string; checks: string[] }[] = [];
  for (const { check, techId } of receipt?.practice ?? []) {
    const tech = techs.find((candidate) => candidate.id === techId);
    if (tech === undefined) continue;
    const offer = offers.find((each) => each.techId === techId);
    if (offer === undefined) offers.push({ techId, title: tech.title, checks: [check] });
    else if (!offer.checks.includes(check)) offer.checks.push(check);
  }
  return deepFreeze(offers);
}

/**
 * Each required check of `tech` that names the Tech practicing it alone, by section and then by the
 * check's name: two sections may judge a check of the same name and send its miss to different lessons.
 */
export function practiceRefsOf(tech: Tech): ReadonlyMap<string, ReadonlyMap<string, string>> {
  const refs = new Map<string, Map<string, string>>();
  for (const { id, goal } of tech.sections) {
    const section = new Map<string, string>();
    for (const check of [...goal.avoid, ...goal.expect, ...goal.checkpoints]) {
      if (check.practicedIn !== undefined && check.reminder === undefined) section.set(check.name, check.practicedIn);
    }
    refs.set(id, section);
  }
  return refs;
}

/**
 * The lessons a miss offers, from what it settled with: the verdict's own check first (missed in
 * `section`), then every required check each settled cycle report has against it, in order (its
 * hazards that fired, its outcomes and checkpoints not met), each resolved in its report's own
 * section and listed once. Read from the reports, not from the slips kept for display: the judge
 * names one slip a sample and a receipt keeps only a few. Never `own`, the lesson itself.
 */
export function practiceRefsFor(
  refs: ReadonlyMap<string, ReadonlyMap<string, string>>,
  own: string,
  miss: {
    readonly evidence: string | null;
    readonly section: string | null;
    readonly reports: readonly CycleReportView[];
  },
): PracticeRef[] {
  const missed: { readonly sectionId: string; readonly check: string }[] = [];
  const primary = miss.section ?? miss.reports.find((report) => !report.passed)?.sectionId ?? null;
  if (miss.evidence !== null && primary !== null) missed.push({ sectionId: primary, check: miss.evidence });
  for (const report of miss.reports) {
    for (const hazard of report.hazards) {
      if (hazard.count > 0) missed.push({ sectionId: report.sectionId, check: hazard.name });
    }
    for (const evidence of report.missed) missed.push({ sectionId: report.sectionId, check: evidence.name });
  }
  const offered: PracticeRef[] = [];
  for (const { sectionId, check } of missed) {
    const techId = refs.get(sectionId)?.get(check);
    if (techId === undefined || techId === own) continue;
    if (!offered.some((ref) => ref.check === check && ref.techId === techId)) offered.push({ check, techId });
  }
  return offered;
}

export interface RecentResult {
  /** The unit's 1-based number in this session; a stable list key. */
  readonly id: number;
  readonly passed: boolean;
  /** Present on a unit played with the ghost: shown, but never stored. */
  readonly assisted?: true;
}

/**
 * Guided holds every decision of the run, from the first to the last, whatever the learner did
 * before; a miss or a reminder never stops it (see {@link NoteView}).
 * - `between`: the fight runs to the next beat at the learner's pace, their input allowed; the
 *   example's supporting inputs are theirs to make.
 * - `holding`: held on a beat's tell sample, fight audio suspended, until the learner answers with
 *   the real control; see `hold`.
 * - `done`: the run is over. At its authored end the fight is set up again and waits for the
 *   learner (`playedThrough`); ended early, it is set up again and guided from the start (a
 *   `restarted` note says why).
 */
export interface GuidedView {
  readonly state: 'between' | 'holding' | 'done';
  readonly hold: HoldView | null;
  /**
   * The latest beat (or part of one) Guided did not hold for, because the Tech's binding said it asked
   * nothing of the learner then (a Tech with no guidance never skips); it gives way to the next beat.
   * The session always sets it, null when there is none; optional only so hand-built views compile.
   */
  readonly skipped?: SkippedBeatView | null;
  /**
   * The Guided run just ended for good (a one-attempt drill played through, or practice the boss's
   * death ended): from the end through the ready state the fight is then set up on, until the learner
   * starts anything or switches mode. Guided waits there rather than running again by itself. The
   * session always sets it; optional only so hand-built views compile.
   */
  readonly playedThrough?: boolean;
}

/**
 * One slip, as the judge observed it: `name` is the hazard, outcome or checkpoint (a verdict's
 * `evidence`), `reason` its words. Of several on one tick, the first in the judge's order (hazards,
 * outcomes, checkpoints), so the slip that decides a cycle is the verdict's own failure.
 */
export interface SlipView {
  readonly tick: number;
  readonly sectionId: string;
  readonly cycle: number;
  readonly name: string;
  readonly reason: string;
  /**
   * The tip for the check that slipped (`Tip`): the advice to show with the miss. Null when the check
   * has none. The session always sets it; optional only so hand-built slips compile.
   */
  readonly tip?: string | null;
}

/**
 * One line said between decisions as something happens, never during a hold, in neutral ink (never
 * a miss's), for a few ticks:
 * - `reminder`: a reminder check went against the learner (Drill and Guided): its advice, once per
 *   occurrence. Never a miss.
 * - `miss`: Guided only: a required check went against the learner, in its own words. Guided goes
 *   on holding every decision after it.
 * - `unguided`: Guided only: a decision it could not hold (its click cannot be judged or made), and
 *   why. The next one holds as usual.
 * - `restarted`: Guided only: the run ended before its authored end, so the fight was set up again
 *   and is guided from its first decision.
 */
export interface NoteView {
  readonly kind: 'reminder' | 'miss' | 'unguided' | 'restarted';
  readonly text: string;
}

/** A decision beat (or the part of one) Guided did not hold for, and why, in one line. */
export interface SkippedBeatView {
  /** The tell it would have held on. */
  readonly tick: number;
  /** The prompt of each input not held for, in order. */
  readonly prompt: string;
  /** `satisfied`: its purpose is already met; `not-applicable`: the decision does not arise now. */
  readonly kind: 'satisfied' | 'not-applicable';
  /** In player terms, from the Tech's binding ("Protect from Missiles is already on."). */
  readonly reason: string;
}

export interface HoldView {
  readonly sectionId: string;
  /** 1-based; for `entry`, the candidate cycle. */
  readonly cycle: number;
  /** The answer lands before advancing this offset of the cycle. */
  readonly offset: number;
  /** The committed sample held on: the one showing the tell. */
  readonly tick: number;
  /** The beat's prompt (each input's, in order, for a beat of several). */
  readonly prompt: string;
  /** What is expected, in words, one step per input of the answer, in the order they are taken. */
  readonly steps: readonly { readonly text: string; readonly done: boolean }[];
  /** The latest wrong answer's short explanation on this hold; null until one. Never a miss. */
  readonly wrong: string | null;
  /**
   * The tip for the decision held on (`Tip`): a certified rule of thumb to show with the hold. For a
   * beat of several inputs, the tip of the next one to answer. Null when it has none. The session
   * always sets it; optional only so hand-built views compile.
   */
  readonly tip?: string | null;
}

export interface OutOfSyncView {
  /** One line, in player terms. */
  readonly reason: string;
}

export interface CycleView {
  readonly sectionId: string;
  /** 1-based; for `entry`, the candidate cycle. */
  readonly number: number;
  /** Ticks since the cycle's start sample (0 on the start sample). */
  readonly offset: number;
  /** The cycle's length in ticks: offsets run 0..length. */
  readonly length: number;
  /** The decision beats in this cycle, by input offset. */
  readonly beats: readonly BeatView[];
  /** Whether the section repeats (draw a rhythm bar) or is one decision (draw its answer window). */
  readonly repeating: boolean;
  /** Whether this cycle already has its verdict; its window still runs. */
  readonly decided: boolean;
}

export interface BeatView {
  /** Input offset: the tell shows on the sample at `offset - 1`. */
  readonly offset: number;
  readonly prompt: string;
}

export interface ReviewAnchor {
  readonly tick: number;
  readonly sectionId: string;
  readonly cycle: number;
  readonly evidence: string;
  readonly reason: string;
}

export interface TransportView {
  /** Index of the frame shown, 0-based. */
  readonly position: number;
  /** Frames that can be shown: Watch grows this as the demonstration plays; Review has them all. */
  readonly captured: number;
  /** The whole playback's length in frames. */
  readonly length: number;
  readonly playing: boolean;
  /** The playback reached its end; `play` starts it again. */
  readonly ended: boolean;
}

export interface ErrorView {
  /** For the learner. */
  readonly message: string;
  /** The underlying problem, for a details disclosure or a bug report. */
  readonly detail: string;
}

/** The most judged units kept in `recent`. */
export const RECENT_RESULTS = 10;

export function judgedUnit(tech: Tech): JudgedUnit {
  return practicesOpenEnded(tech) ? 'cycle' : 'attempt';
}

/** A span's decision beats, by input offset. */
export function beatsOf(example: readonly OffsetInput[]): readonly BeatView[] {
  return example.flatMap((input) =>
    input.decision === undefined ? [] : [{ offset: input.beforeOffset, prompt: input.decision }],
  );
}

/** A deep-frozen view: fields of `overrides` replace the defaults (a Solo drill, ready to start). For tests and UI harnesses. */
export function fakeTrainingView(overrides: Partial<TrainingSessionView> = {}): TrainingSessionView {
  const view: TrainingSessionView = {
    techId: 'example-drill',
    title: 'Example drill',
    summary: 'When the tell shows, answer before the hit lands.',
    mode: 'solo',
    phase: 'ready',
    actions: { start: true, restart: true, solo: true, guided: true, watch: true, review: false, exit: true },
    prompt: { text: 'Switch now.', offset: 1, now: false },
    lastVerdict: null,
    ending: null,
    preview: false,
    stepMarks: null,
    slip: null,
    missed: null,
    verdictWaitMs: null,
    awaitsRestart: false,
    note: null,
    stats: { unit: 'attempt', attempts: 0, cleanPasses: 0 },
    recent: [],
    receipts: [],
    reviewableReceipt: null,
    cycle: null,
    waitingFor: null,
    entry: null,
    review: null,
    transport: null,
    help: DEFAULT_HELP,
    error: null,
    tick: null,
    guided: null,
    outOfSync: null,
    assisted: false,
    tickMs: OSRS_TICK_MS,
    authoring: null,
    variation: null,
    reports: [],
    ...overrides,
  };
  return deepFreeze(view);
}

/** One row of the Tech picker. */
export interface TechListing {
  readonly id: string;
  readonly title: string;
  /** The first section's one-line summary. */
  readonly summary: string | null;
  readonly unit: JudgedUnit;
  /** Stored facts for the Tech's current goal version; null when it has none. */
  readonly progress: TechProgress | null;
  /** What the player wants from it, its picker group; null when it has none. */
  readonly purpose: TechPurpose | null;
  /** The mechanic or style it is about, one short label; null when it names none. */
  readonly topic: string | null;
  /** One line: what the learner can do after it. */
  readonly about: string | null;
  /** The id of the Tech it adds to: a path to show, never a lock. */
  readonly buildsOn: string | null;
}

/** The Techs for an encounter kind, in the given order, with their stored progress. */
export function listTechs(techs: readonly Tech[], encounterKind: string): readonly TechListing[] {
  const forKind = techs.filter((tech) => tech.situation.encounter === encounterKind);
  const progress = loadAllTechProgress(new Map(forKind.map((tech) => [tech.id, tech.goalVersion])));
  return deepFreeze(
    forKind.map((tech) => ({
      id: tech.id,
      title: tech.title,
      summary: tech.sections[0].summary ?? null,
      unit: judgedUnit(tech),
      progress: progress.get(tech.id) ?? null,
      purpose: tech.purpose ?? null,
      topic: tech.topic ?? null,
      about: tech.about ?? null,
      buildsOn: tech.buildsOn ?? null,
    })),
  );
}

/**
 * The topics of an encounter's Techs in the order to list them: the order its binding declares them
 * in (`Situation.trainingMenu.topics`, the fight's teaching order), then any topic a Tech uses that
 * no menu lists, in catalog order. The encounter's own fact, so a chooser never orders by file name.
 */
export function topicOrder(techs: readonly Tech[], encounterKind: string): readonly string[] {
  const forKind = techs.filter((tech) => tech.situation.encounter === encounterKind);
  const order: string[] = [];
  const add = (topic: string | undefined) => {
    if (topic !== undefined && !order.includes(topic)) order.push(topic);
  };
  for (const tech of forKind) for (const topic of Object.keys(tech.situation.trainingMenu?.topics ?? {})) add(topic);
  for (const tech of forKind) add(tech.topic);
  return Object.freeze(order);
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const entry of Object.values(value)) deepFreeze(entry);
    Object.freeze(value);
  }
  return value;
}

/**
 * One tell's step marker (`stepMarks.ts`), in the tick space of the run it was seen in, which is the
 * one the scene shows: the live fight, or that run's frames in Watch and Review.
 */
export interface StepMarkView {
  /** Unique within the session: a new one for each run and tell. */
  readonly id: string;
  readonly tellTick: number;
  readonly readTick: number;
  /** Where the example's click stands the player on the read tick. */
  readonly step: Tile;
  /** Review only: the tile the learner stood on at the read tick; null everywhere else. */
  readonly stood: Tile | null;
}
