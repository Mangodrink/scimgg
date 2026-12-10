/**
 * What the training strip says, derived from a {@link TrainingSessionView} alone. Pure, so each
 * state's words are testable without rendering, and a new mode or help toggle is one table entry.
 *
 * The strip shows facts, never targets: no goal, count to reach, mastery or "goal reached" state.
 */
import type { HelpToggle } from '../help';
import type { EntryState } from '../judge';
import { MIN_READ_TICKS, readingTicks } from '../reading';
import {
  type CycleReportView,
  type CycleView,
  cycleName,
  type JudgedUnit,
  MISS_LEAD,
  type RecentResult,
  type SectionNames,
  type SkippedBeatView,
  type StatsView,
  type TrainingSessionView,
  type VerdictView,
} from '../sessionView';

/** Learner-facing names; the scoring consequence is shared by the two assisted drill aids. */
export const HELP_LABELS = {
  rhythmBar: 'Rhythm bar',
  markedTiles: 'Marked tiles',
  ghost: 'Example ghost',
  pointer: 'Mouse pointer',
  stepMarkers: 'Step markers',
  drillStepMarkers: 'Step markers',
} as const satisfies Record<HelpToggle, string>;

/**
 * The toggles the options show, in order: the strip's own bar, then what is drawn in the scene
 * (marked tiles, the step markers, then the ghost, which also changes what a drill records), then
 * Watch's pointer. The step markers are one row stored per mode: a drill's own choice
 * (`drillStepMarkers`, assisted) in Drill, `stepMarkers` everywhere else.
 */
export function helpOrder(mode: TrainingSessionView['mode']): readonly HelpToggle[] {
  return [
    ...(mode === 'review' ? [] : (['rhythmBar'] as const)),
    'markedTiles',
    mode === 'solo' ? 'drillStepMarkers' : 'stepMarkers',
    mode === 'watch' ? 'pointer' : 'ghost',
  ];
}

/**
 * - `hold`: Guided holds the fight for the learner's answer.
 * - `aside`: something Guided says between decisions (a miss, a decision it could not hold, a
 *   restart): information, not a verdict.
 * - `done`: a Guided attempt played through; acknowledged, never judged.
 */
export type MessageTone = 'muted' | 'neutral' | 'live' | 'pass' | 'miss' | 'error' | 'hold' | 'aside' | 'done';

/** The strip's message line. */
export interface StripMessage {
  readonly tone: MessageTone;
  /** A short lead set in the bold face ("Missed.", "Now:"); null for none. */
  readonly lead: string | null;
  readonly text: string;
  /** Changes when a new verdict arrives, so the line flashes once; null when it shows no verdict. */
  readonly flashKey: string | null;
}

export function verdictKey(verdict: VerdictView): string {
  return `${verdict.tick}:${verdict.sectionId ?? ''}:${verdict.cycle ?? ''}:${verdict.passed ? 'pass' : 'miss'}`;
}

function unitWord(unit: JudgedUnit, count: number): string {
  return count === 1 ? unit : `${unit}s`;
}

/** A cycle named for the learner: by its section's name (see `cycleName`), else "Cycle 3". */
function cycleLabel(names: SectionNames | undefined, sectionId: string, cycle: number): string {
  return cycleName(names, sectionId, cycle) ?? `Cycle ${cycle}`;
}

/**
 * `ending` is why the fight stopped ("The boss is dead: the phase is over."), passed only while it is
 * still true: in the verdict phase, before the fight is set up again. It follows a pass in its text,
 * but the presenter puts it in neutral ink for a miss: the ending is never what was missed.
 */
function verdictMessage(
  verdict: VerdictView,
  unit: JudgedUnit,
  names: SectionNames | undefined,
  ending: string | null,
): StripMessage {
  const flashKey = verdictKey(verdict);
  const where =
    unit === 'cycle' && verdict.sectionId !== null && verdict.cycle !== null
      ? cycleLabel(names, verdict.sectionId, verdict.cycle)
      : null;
  if (verdict.passed) {
    return { tone: 'pass', lead: where === null ? 'Clean.' : `${where} clean.`, text: ending ?? '', flashKey };
  }
  const reason = verdict.reason ?? 'That one was missed.';
  return { tone: 'miss', lead: where === null ? 'Missed.' : `${where} missed.`, text: reason, flashKey };
}

export function stripMessage(view: TrainingSessionView): StripMessage {
  const summary = view.summary ?? view.title;
  if (view.phase === 'error') {
    return {
      tone: 'error',
      lead: null,
      text: view.error?.message ?? 'This lesson stopped on an error.',
      flashKey: null,
    };
  }
  if (view.phase === 'preparing') {
    const text = view.mode === 'watch' ? 'Setting up the example.' : 'Setting up the fight.';
    return { tone: 'muted', lead: null, text, flashKey: null };
  }
  // The ready face is a choice, not the first tell. The lesson summary stays in Options.
  if (view.phase === 'ready') {
    // Set up again after a Guided run: its result stays until the learner picks what comes next.
    if (view.mode === 'guided' && view.guided?.playedThrough) {
      return { tone: 'done', lead: 'Played through.', text: '', flashKey: null };
    }
    return {
      tone: 'neutral',
      lead: null,
      text: view.mode === 'guided' ? 'The fight waits for your input.' : '',
      flashKey: null,
    };
  }
  if (view.mode === 'review') {
    const anchor = view.review;
    if (anchor === null) return { tone: 'neutral', lead: null, text: summary, flashKey: null };
    const where =
      view.stats.unit === 'cycle' ? `${cycleLabel(view.sectionNames, anchor.sectionId, anchor.cycle)}: ` : '';
    return {
      tone: 'miss',
      lead: view.transport?.ended ? 'Replay finished.' : 'Your miss.',
      text: `${where}${anchor.reason}`,
      flashKey: null,
    };
  }
  if (view.mode === 'guided') return guidedMessage(view, summary);
  if (view.mode === 'watch') {
    if (view.transport?.ended) {
      return { tone: 'neutral', lead: 'Example finished.', text: '', flashKey: null };
    }
    const prompt = view.prompt;
    if (prompt?.now) return { tone: 'live', lead: 'Now:', text: prompt.text, flashKey: null };
    if (prompt) return { tone: 'neutral', lead: 'Next:', text: prompt.text, flashKey: null };
    return { tone: 'neutral', lead: null, text: summary, flashKey: null };
  }
  // Solo.
  if (view.phase === 'live') {
    // A slip is an observation, not another judgment. Its own cue can coexist with a new
    // decision; the unit's older verdict must not narrate this moment in its place.
    return view.prompt?.now
      ? { tone: 'live', lead: 'Now:', text: view.prompt.text, flashKey: null }
      : { tone: 'neutral', lead: null, text: '', flashKey: null };
  }
  const ending = view.phase === 'verdict' ? view.ending : null;
  if (view.lastVerdict !== null) {
    return verdictMessage(view.lastVerdict, view.stats.unit, view.sectionNames, ending);
  }
  // Ended before any cycle was decided: the ending alone.
  if (ending !== null) return { tone: 'neutral', lead: null, text: ending, flashKey: null };
  return { tone: 'neutral', lead: null, text: summary, flashKey: null };
}

/** Guided's line. Never a verdict: Guided is not judged, and a Drill verdict from before stays out of it. */
function guidedMessage(view: TrainingSessionView, summary: string): StripMessage {
  const guided = view.guided;
  const hold = guided?.hold ?? null;
  if (view.phase === 'holding' && hold !== null) {
    return {
      tone: 'hold',
      lead: 'Paused.',
      // A beat of several inputs lists them as steps instead (holdSteps).
      text: hold.steps.length > 1 ? '' : hold.prompt,
      // Each hold washes in once, as a verdict flashes.
      flashKey: `hold:${hold.tick}:${hold.sectionId}:${hold.cycle}:${hold.offset}`,
    };
  }
  if (guided?.state === 'done') {
    return { tone: 'done', lead: 'Played through.', text: view.ending ?? '', flashKey: null };
  }
  if (view.phase === 'live') {
    const prompt = view.prompt;
    return prompt?.now
      ? { tone: 'live', lead: 'Now:', text: prompt.text, flashKey: null }
      : { tone: 'neutral', lead: null, text: '', flashKey: null };
  }
  return { tone: 'neutral', lead: null, text: summary, flashKey: null };
}

/**
 * The note said between decisions (`view.note`), as a line: a reminder's advice in neutral ink, what
 * Guided says in its aside; never the miss tone. Shown while the fight runs, and a Guided restart's
 * while the fight is set up again; null in a hold, which says its own instruction, and otherwise.
 */
export function noteLine(view: TrainingSessionView): StripMessage | null {
  const { note } = view;
  if (note === null) return null;
  if (view.phase !== 'live' && !(view.phase === 'preparing' && note.kind === 'restarted')) return null;
  return { tone: note.kind === 'reminder' ? 'neutral' : 'aside', lead: null, text: note.text, flashKey: null };
}

/** The steps of a held beat of several inputs, in order, with their done state; null for a single input. */
export function holdSteps(
  view: TrainingSessionView,
): readonly { readonly text: string; readonly done: boolean }[] | null {
  const hold = view.phase === 'holding' ? (view.guided?.hold ?? null) : null;
  return hold !== null && hold.steps.length > 1 ? hold.steps : null;
}

/** The explanation of the latest wrong answer on a hold: dropped, explained, never a miss. */
export function holdWrong(view: TrainingSessionView): string | null {
  return view.phase === 'holding' ? (view.guided?.hold?.wrong ?? null) : null;
}

/**
 * The fewest ticks, after its tell, the note for a decision Guided did not hold for stays on the
 * strip between beats; a longer one stays as long as it takes to read (`readingTicks`).
 */
export const SKIP_NOTE_TICKS = MIN_READ_TICKS;

/** The note's lead for each kind of skip: good news or neutral, never a miss. A decision that does not apply may still cost the learner, so its lead promises nothing. */
export const SKIP_LEADS = {
  satisfied: 'Already done.',
  'not-applicable': 'Skipped.',
} as const satisfies Record<SkippedBeatView['kind'], string>;

/**
 * A decision Guided did not hold for, between beats: its prompt and why no answer was needed, for a
 * few ticks after its tell. Null in a hold (`heldSkip` shows it there), once Guided stops or ends, and
 * after the note's ticks.
 */
export function skipNote(view: TrainingSessionView): SkippedBeatView | null {
  const guided = view.guided;
  const skipped = guided?.skipped ?? null;
  if (view.mode !== 'guided' || skipped === null || guided?.state !== 'between') return null;
  const words = `${SKIP_LEADS[skipped.kind]} ${skipped.prompt} ${skipped.reason}`;
  if (view.tick !== null && view.tick - skipped.tick > readingTicks(words)) return null;
  return skipped;
}

/**
 * {@link skipNote} as a line: why a decision Guided did not hold for needed no answer, under its lead
 * ("Already done.", "Skipped."), in the aside tone, for as long as it takes to read. A fully skipped
 * decision says nothing otherwise. The decision's own prompt is `skipNote(view).prompt`.
 */
export function skipLine(view: TrainingSessionView): StripMessage | null {
  const skipped = skipNote(view);
  if (skipped === null) return null;
  return { tone: 'aside', lead: SKIP_LEADS[skipped.kind], text: skipped.reason, flashKey: `skip:${skipped.tick}` };
}

/**
 * What a Drill says when a required check goes against the learner, as it happens (`view.missed`):
 * "Missed." and the check's own reason, in the miss tone, while the fight runs on. The session times
 * it: it stays as long as it takes to read, and a later miss follows it rather than replace it. Null
 * outside a live or settling Drill. The session publishes a deciding miss through its reading
 * interval, then clears it on re-arm. A reminder is never here (`noteLine`).
 */
export function missLine(view: TrainingSessionView): StripMessage | null {
  const missed = view.missed ?? null;
  if (view.mode !== 'solo' || (view.phase !== 'live' && view.phase !== 'verdict') || missed === null) return null;
  return { tone: 'miss', lead: MISS_LEAD, text: missed.reason, flashKey: `miss:${missed.tick}:${missed.name}` };
}

/** The part of a held beat that needed no answer (a beat of several inputs, partly already done). */
export function heldSkip(view: TrainingSessionView): SkippedBeatView | null {
  const guided = view.guided;
  const skipped = guided?.skipped ?? null;
  const hold = view.phase === 'holding' ? (guided?.hold ?? null) : null;
  return hold !== null && skipped !== null && skipped.tick === hold.tick ? skipped : null;
}

/**
 * When the example no longer matches the learner's fight: information, with what it changes. Shown
 * only where the example is something the learner sees: in Drill and Guided while the ghost is on,
 * and in Review, which compares the frame shown with the example. Never in Watch, which shows the
 * example itself.
 */
export function syncNote(view: TrainingSessionView): { readonly lead: string; readonly text: string } | null {
  if (view.outOfSync === null || view.mode === 'watch') return null;
  if (view.mode !== 'review' && !view.help.ghost) return null;
  const ghost = view.help.ghost ? ' The ghost is hidden until they match again.' : '';
  return { lead: 'Example out of step.', text: `${view.outOfSync.reason}${ghost}` };
}

/** The assisted drill's tag: this unit is shown but not recorded. Null when the drill records. */
export function assistedTag(view: TrainingSessionView): { readonly text: string; readonly short: string } | null {
  if (!view.assisted || view.mode !== 'solo') return null;
  const text = view.help.ghost
    ? 'Ghost on · not counted'
    : view.help.drillStepMarkers
      ? 'Step markers on · not counted'
      : 'Assisted · not counted';
  return { text, short: 'Not counted' };
}

export const ENTRY_LABELS = {
  finding: 'Finding the rhythm',
  'in-cycle': 'In cycle',
  lost: 'Lost the cycle',
} as const satisfies Record<EntryState, string>;

/** The track row's label: what the fight is waiting for, or which cycle or window is running. */
export interface TrackLabel {
  readonly text: string;
  readonly tone: 'muted' | 'neutral';
}

export function trackLabel(view: TrainingSessionView): TrackLabel | null {
  if (view.awaitsRestart) return null;
  if (view.cycle !== null) {
    const cycle = view.cycle;
    if (cycle.sectionId === 'entry') return { text: `Try ${cycle.number}`, tone: 'neutral' };
    const named = cycleName(view.sectionNames, cycle.sectionId, cycle.number);
    if (named !== null) return { text: named, tone: 'neutral' };
    return { text: cycle.repeating ? `Cycle ${cycle.number}` : 'Answer window', tone: 'neutral' };
  }
  if (view.waitingFor !== null) return { text: `Waiting for ${view.waitingFor}`, tone: 'muted' };
  // After an ending ("the phase is over") there is no "next one" of it: the fight is set up afresh.
  const again = 'Practice restarts automatically.';
  if (view.mode === 'solo' && view.phase === 'verdict') return { text: again, tone: 'muted' };
  // A Guided run that is over waits for the learner's choice: nothing restarts by itself.
  if (view.mode === 'guided' && view.guided?.playedThrough) return null;
  if (view.mode === 'guided' && view.guided?.state === 'done') return { text: again, tone: 'muted' };
  return null;
}

/** Whether the strip shows its track row (the label, the rhythm bar and the quiet facts). */
export function showsTrack(view: TrainingSessionView): boolean {
  if (view.awaitsRestart) return false;
  if (view.mode === 'solo') return view.phase === 'live' || view.phase === 'verdict';
  if (view.mode === 'guided') return view.phase === 'live' || view.phase === 'holding';
  if (view.mode === 'watch') return view.phase === 'watching' || view.phase === 'paused';
  return false;
}

/** The verdict of the cycle on the bar, once it has one: its window still runs. */
export function cycleVerdict(view: TrainingSessionView, cycle: CycleView): 'pass' | 'miss' | null {
  if (!cycle.decided || view.mode !== 'solo') return null;
  const verdict = view.lastVerdict;
  if (verdict === null || verdict.sectionId !== cycle.sectionId || verdict.cycle !== cycle.number) return null;
  return verdict.passed ? 'pass' : 'miss';
}

/** The latest results in words, assisted ones counted apart since they are not recorded. */
export function recentLabel(recent: readonly RecentResult[]): string {
  const clean = recent.filter((result) => result.passed).length;
  const assisted = recent.filter((result) => result.assisted).length;
  const parts = [`${clean} clean`, `${recent.length - clean} missed`];
  if (assisted > 0) parts.push(`${assisted} assisted`);
  return `Latest ${recent.length}: ${parts.join(', ')}`;
}

/** The quiet facts, for the options panel: counts only, no run of passes. */
export function factLines(stats: StatsView): readonly string[] {
  if (stats.attempts === 0) return [`No ${unitWord(stats.unit, 0)} judged yet.`];
  return [`${stats.attempts} ${unitWord(stats.unit, stats.attempts)} judged, ${stats.cleanPasses} clean.`];
}

/** The transport's readout: the frame shown, one-based, of the playback's length. */
export function transportReadout(position: number, length: number): string {
  return `${Math.min(position + 1, Math.max(length, 1))} / ${Math.max(length, 1)}`;
}

/**
 * One thing that went against a settled cycle: a hazard that fired (with how often), an expected
 * outcome or checkpoint missed, or the cycle ending early. `label` is the glance; `reasons` say what
 * happened and what to do instead, shown only on request. `name` and `count` are the binding's.
 */
export interface ReportSlip {
  readonly kind: 'hazard' | 'missed' | 'ended';
  readonly name: string | null;
  readonly count: number | null;
  readonly label: string;
  readonly reasons: readonly string[];
}

/**
 * A settled cycle's report as the strip shows it. Measures are counts the drill declares, shown as
 * plain information: never compared with a target, a best or another cycle.
 */
export interface ReportModel {
  readonly key: string;
  readonly passed: boolean;
  /** Which cycle ("Loop 5", "Opening", or "Cycle 5" unnamed); for a one-shot attempt of a single cycle, "This attempt". */
  readonly lead: string;
  readonly slips: readonly ReportSlip[];
  /** The hazards that did not fire, by name, in the goal's order. */
  readonly clean: readonly string[];
  readonly measures: readonly { readonly name: string; readonly count: number }[];
}

/** A reminder in a receipt: its advice as the glance, with how often it came. Never a slip. */
export interface ReportReminder {
  readonly name: string;
  readonly count: number;
  readonly label: string;
}

function reminderLabel(advice: string, count: number): string {
  return `${advice}${count > 1 ? ` ×${count}` : ''}`;
}

/**
 * A receipt's reminders over all its cycles, each once (by name and advice) with its total, in the
 * order they first came: what Results lists under its own heading, after the misses.
 */
export function reminderTotals(reports: readonly CycleReportView[]): readonly ReportReminder[] {
  const totals = new Map<string, { name: string; advice: string; count: number }>();
  for (const report of reports) {
    for (const { name, advice, count } of report.reminders ?? []) {
      if (count === 0) continue;
      const key = `${name}\n${advice}`;
      const total = totals.get(key) ?? { name, advice, count: 0 };
      total.count += count;
      totals.set(key, total);
    }
  }
  return [...totals.values()].map(({ name, advice, count }) => ({ name, count, label: reminderLabel(advice, count) }));
}

/** A binding's name as a label: hazards are named in running text ("shadow wave hit"). */
function labelCase(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function reportModel(
  report: CycleReportView,
  unit: JudgedUnit,
  numbered = unit === 'cycle',
  names?: SectionNames,
): ReportModel {
  const slips: ReportSlip[] = [];
  for (const { name, count, reasons } of report.hazards) {
    if (count === 0) continue;
    slips.push({ kind: 'hazard', name, count, label: `${labelCase(name)}${count > 1 ? ` ×${count}` : ''}`, reasons });
  }
  for (const { name, reason } of report.missed) {
    slips.push({ kind: 'missed', name, count: null, label: `Missed: ${name}`, reasons: [reason] });
  }
  if (report.ended !== null) {
    slips.push({ kind: 'ended', name: null, count: null, label: 'Ended early', reasons: [report.ended] });
  }
  return {
    key: `${report.sectionId}:${report.cycle}`,
    passed: report.passed,
    // A named section is always named ("Opening", "Loop 4"); an unnamed one-shot attempt's single
    // cycle is the attempt.
    lead:
      numbered || names?.[report.sectionId] !== undefined
        ? cycleLabel(names, report.sectionId, report.cycle)
        : 'This attempt',
    slips,
    clean: report.hazards.filter((hazard) => hazard.count === 0).map((hazard) => labelCase(hazard.name)),
    measures: report.measures.map(({ name, count }) => ({ name: labelCase(name), count })),
  };
}

/**
 * The settled reports the strip shows. The Drill shows its latest settled cycle while it plays;
 * Review the report of the cycle it replays, when the session still holds it. Guided is never judged and Watch is the example, so neither shows one.
 */
export function shownReports(view: TrainingSessionView): readonly CycleReportView[] {
  const reports = view.reports ?? [];
  // The latest only, for a one-shot attempt too: a whole phase settles a cycle a loop, and earlier
  // ones would stack over the fight. Its pass or miss is the line's.
  if (view.mode === 'solo') return view.phase === 'live' || view.phase === 'verdict' ? reports.slice(-1) : [];
  if (view.mode === 'review' && view.review !== null) {
    const { sectionId, cycle } = view.review;
    return reports.filter((report) => report.sectionId === sectionId && report.cycle === cycle);
  }
  return [];
}

/** A report in one short tag, for the Mobile layout's track row: which cycle, and its first slip. */
export function reportTag(model: ReportModel): string {
  if (model.passed || model.slips.length === 0) return `${model.lead} clean`;
  const [first] = model.slips;
  const more = model.slips.length > 1 ? ` +${model.slips.length - 1}` : '';
  return `${model.lead}: ${first.label}${more}`;
}

/** "the other fight" or "the next fight" when Watch's next viewing shows another world; else null. */
function otherFight(view: TrainingSessionView): string | null {
  const variation = view.variation ?? null;
  if (view.mode !== 'watch' || variation === null || variation.count < 2) return null;
  return variation.count === 2 ? 'the other fight' : 'the next fight';
}

/**
 * The name of the world shown, where the strip may say it: Watch (with which of how many, since each
 * viewing shows the next), Review (the one played) and a recording. Null in a drill, which never says.
 */
export function variationLabel(view: TrainingSessionView): string | null {
  const variation = view.variation ?? null;
  if (variation === null) return null;
  return view.mode === 'watch' && variation.count > 1
    ? `${variation.name} · ${variation.index + 1} of ${variation.count}`
    : variation.name;
}

/** What playing Watch again does when it shows another world ("Watch the other fight"); else null. */
export function watchAgainLabel(view: TrainingSessionView): string | null {
  const other = otherFight(view);
  return other === null ? null : `Watch ${other}`;
}
