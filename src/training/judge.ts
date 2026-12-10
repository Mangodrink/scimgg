import type { ActorId } from '../core/actors/types';
import { isCoreEvent } from '../core/events/types';
import type {
  CheckpointFact,
  CycleContext,
  Decision,
  FailureKind,
  Goal,
  MissReason,
  Reminder,
  Sample,
  Section,
  Tech,
  Verdict,
} from './model';
import { retainSample } from './sample';
import { sectionCycles } from './tech';

/** The span an input belongs to: a section's cycle, or an entry candidate (`sectionId: 'entry'`). */
export interface CyclePosition {
  readonly sectionId: string;
  /** 1-based. */
  readonly cycle: number;
  /** The sample in which the cycle's start signal was observed. */
  readonly startTick: number;
  /** Whether the cycle already has its verdict; its window still runs, and inputs still belong to it. */
  readonly decided: boolean;
}

export interface CycleResult {
  readonly sectionId: string;
  readonly cycle: number;
  readonly startTick: number;
  /**
   * The cycle's first failure, else its pass. Null when the cycle closed undecided: an `until` signal,
   * the caller's stop or the fight's end interrupted it.
   */
  readonly verdict: Verdict | null;
  /** Everything the cycle showed, observed to its end; null exactly when `verdict` is. */
  readonly report: CycleReport | null;
}

/**
 * A settled cycle in full. The verdict keeps the first failure; this keeps observing to the end of the
 * cycle's window (or whatever closed it first) and lists everything against it.
 */
export interface CycleReport {
  /**
   * Nothing against it: no required hazard fired, nothing required missed, not ended early. Always the
   * verdict's `passed`; reminders never change it.
   */
  readonly passed: boolean;
  /** The cycle was observed to the end of its window, rather than closed early. */
  readonly complete: boolean;
  /** Every required hazard of the goal, in its order: the samples it fired on (0: it did not) and its distinct reasons. */
  readonly hazards: readonly HazardTally[];
  /**
   * The required expected outcomes and checkpoints the cycle did not meet, in the goal's order: those
   * that failed or whose window closed, and, once the window has ended, outcomes never seen (with the
   * goal's timeout as the reason).
   */
  readonly missed: readonly MissedEvidence[];
  /**
   * Every reminder check of the goal (hazards, outcomes, checkpoints, each in the goal's order) and how
   * often it went against the learner (0: never): a hazard's occurrences, an outcome or checkpoint
   * once. Never a miss. Always set by the judge; absent, as in a report from before reminders, is none.
   */
  readonly reminders?: readonly ReminderTally[];
  /** Why the cycle ended against it when that is none of its evidence: the next start or the fight's end came first. */
  readonly ended: string | null;
  /** The goal's measures, counted over the cycle; never judged. */
  readonly measures: readonly MeasureCount[];
}

export interface HazardTally {
  readonly name: string;
  readonly count: number;
  readonly reasons: readonly string[];
}

export interface MissedEvidence {
  readonly kind: 'outcome' | 'checkpoint';
  readonly name: string;
  readonly reason: string;
}

export interface ReminderTally {
  readonly kind: 'hazard' | 'outcome' | 'checkpoint';
  readonly name: string;
  readonly advice: string;
  /** Occurrences: a hazard's runs of consecutive samples it fired on, an outcome or checkpoint's once. */
  readonly count: number;
}

export interface MeasureCount {
  readonly name: string;
  readonly count: number;
}

export type EntryState = 'finding' | 'in-cycle' | 'lost';

/** What one observed sample changed, for a live runner; the full result comes from `result()`. */
export interface JudgeUpdate {
  readonly tick: number;
  /** The section the judge is in after this sample (`entry` while finding the rhythm), or null once done. */
  readonly sectionId: string | null;
  /** True while that section waits for its next start. */
  readonly waiting: boolean;
  readonly entry: EntryState | null;
  readonly opened: CyclePosition | null;
  readonly closed: readonly CycleResult[];
  /**
   * The sample's first failure, else its first pass. A closed cycle in `closed` still carries its own
   * verdict: open-ended practice counts those, one judged unit each (an interrupted one has none).
   */
  readonly decided: Decision | null;
  /**
   * The attempt's verdict (`result().verdict`) can no longer change: a failure has been recorded, or
   * the last cycle the attempt judges has passed (the final section's last counted cycle, with no
   * `until` that could still time out, outside open-ended practice). True from then on, `done` included.
   */
  readonly final: boolean;
  readonly done: boolean;
  /**
   * This sample's slip in the open cycle: a hazard firing, an outcome failing or a checkpoint missed,
   * whether or not it decides the cycle (observed where the report's entries are). Of several on one
   * sample, the first in the judge's order (hazards, outcomes, checkpoints), so the deciding one is
   * the verdict's own failure. Null when there is none.
   */
  readonly slip: Slip | null;
  /**
   * A reminder check that went against the learner on this sample in the open cycle, once per
   * occurrence: a hazard on the first of a run of consecutive samples it fires on, an outcome as it
   * fails (or, never seen, as the window ends), a checkpoint as its window closes unmet. Of several, the
   * first in the judge's order. Never a slip, and it decides nothing.
   */
  readonly reminder: ReminderSlip | null;
}

/** One slip, as {@link JudgeUpdate.slip} reports it: the check's name and its reason. Only required checks slip. */
export interface Slip {
  readonly tick: number;
  readonly sectionId: string;
  readonly cycle: number;
  readonly name: string;
  readonly reason: string;
  /** The check's reason declined its tip (`MissReason`). Absent otherwise. */
  readonly untipped?: true;
}

/** A reminder that went against the learner, as {@link JudgeUpdate.reminder} reports it, with its advice. */
export interface ReminderSlip extends Slip {
  readonly advice: string;
}

export interface JudgeResult {
  readonly verdict: Verdict;
  readonly cycles: readonly CycleResult[];
  readonly entryState: EntryState | null;
  /** The last section's `until.ending` or `endsWhen.ending`, when its signal ended the attempt or practice. */
  readonly ending?: string;
  /**
   * Why the attempt finished before its authored end, in one line: a start that did not come (in
   * open-ended practice too), the rhythm not found, the fight's end, or nothing judged. Absent when it
   * ran to its end: through its sections, on an `until` (its signal or its bound), or on `endsWhen`.
   * A miss is never an early end by itself.
   */
  readonly endedEarly?: string;
}

interface OpenCycle extends SpawnLedger {
  readonly sectionId: string;
  readonly cycle: number;
  readonly goal: Goal;
  /** Retained: goals read it on every later tick of the cycle. */
  readonly start: Sample;
  readonly passedOutcomes: boolean[];
  /** Each outcome's failure reason, once it has reported one; it is not observed again. */
  readonly failedOutcomes: (string | null)[];
  nextCheckpoint: number;
  /** Checkpoints whose window closed unmet; the order moves past them. */
  readonly missedCheckpoints: boolean[];
  /** The pending checkpoint's move, when it is a `moved` fact. */
  move: MoveTrack | null;
  verdict: Verdict | null;
  /** The last offset observed. */
  observedTo: number;
  /** Per hazard: required, the samples it fired on; a reminder, its occurrences. */
  readonly hazardCounts: number[];
  readonly hazardReasons: string[][];
  /** Per hazard, whether it fired on the last sample observed: a reminder's run goes on. */
  readonly hazardFiring: boolean[];
  readonly measureCounts: number[];
}

interface EntryCandidate extends SpawnLedger {
  readonly cycle: number;
  readonly start: Sample;
  move: MoveTrack | null;
}

/**
 * The NPCs a cycle (or entry candidate) has produced so far, by the Tech's spawn kind, in spawn order,
 * from its start sample on: what a `SpawnedTarget` indexes.
 */
export type CycleSpawns = Readonly<Record<string, readonly ActorId[]>>;

interface SpawnLedger {
  readonly spawned: Record<string, ActorId[]>;
  /** The last sample read into `spawned`. */
  spawnedThrough: number;
}

const NO_SPAWNS: CycleSpawns = Object.freeze({});

/**
 * `bounded` plays each section's authored cycles: the demonstration, the pre-roll and CI. `practice`
 * is the learner's open-ended drill, see {@link practicesOpenEnded}.
 */
export type JudgeMode = 'bounded' | 'practice';

/**
 * In practice, a Tech whose final section repeats a counted cycle (`count` above 1, no `until`) keeps
 * opening and judging that cycle past `count` for as long as its start keeps coming, a failed cycle
 * included; it ends when the caller stops it, the fight ends or a start does not come within its
 * bound. Each closed cycle is then one judged unit; for any other Tech the unit is the whole attempt.
 */
export function practicesOpenEnded(tech: Tech): boolean {
  const final = tech.sections[tech.sections.length - 1];
  return final.until === undefined && (final.count ?? 1) > 1;
}

type Failure = Omit<Extract<Verdict, { passed: false }>, 'passed'>;

/**
 * Judges one attempt, once per committed tick, over that tick's state and events. It only ever
 * sees samples after the seek: setup and seek ticks are never observed.
 *
 * Every deadline is evaluated on its last eligible sample and expires on it. A failure beats a pass
 * on the same tick. A cycle lasts its goal's `within` ticks and keeps the first verdict reached in
 * it. The next occurrence of the section's start settles the open cycle first, even after the last
 * counted one, so re-locking never erases a miss and no cycle is judged on the next one's evidence.
 * On that boundary sample the closing cycle is judged on the sample; the new cycle's evidence starts
 * with the following one. When a pass and a failure are both decided on one sample, the update reports
 * the failure.
 *
 * In open-ended practice with an `entry`, a failed cycle sends the learner back to finding the rhythm.
 */
export class TechJudge {
  private readonly cycles: CycleResult[] = [];
  private readonly failures: Failure[] = [];
  private lastTick: number;
  private sectionIndex = 0;
  private cyclesStarted = 0;
  /** The tick the current section began waiting for its next start. */
  private waitingSince: number;
  private sectionBegan: number;
  private open: OpenCycle | null = null;
  private entryState: EntryState | null;
  private entryCandidate: EntryCandidate | null = null;
  private entryCandidates = 0;
  /** The tick finding the rhythm began: after the seek, or after a miss in open-ended practice. */
  private entryBegan: number;
  private readonly openEnded: boolean;
  private lastPass = 0;
  private finished = false;
  /** The last section's `until.ending` or `endsWhen.ending`, once its signal ended the attempt or practice. */
  private ending: string | undefined;
  private opened: CyclePosition | null = null;
  private closed: CycleResult[] = [];
  private decided: Decision | null = null;
  private slip: Slip | null = null;
  private reminder: ReminderSlip | null = null;
  /**
   * The reminder hazards whose advice has been said and whose condition has gone on since, by name:
   * across cycles and sections, for the whole attempt. Advice is said when its condition begins and
   * may be said again only once the condition has been seen to stop and has begun again.
   */
  private readonly reminded = new Set<string>();
  /** Why the attempt finished before its authored end; see `JudgeResult.endedEarly`. */
  private endedEarly: string | null = null;

  /** `seekTick` is the last tick the seek committed; the first observed sample is the next one. */
  constructor(
    private readonly tech: Tech,
    seekTick: number,
    mode: JudgeMode = 'bounded',
  ) {
    this.lastTick = seekTick;
    this.waitingSince = seekTick;
    this.sectionBegan = seekTick;
    this.entryBegan = seekTick;
    this.entryState = tech.entry ? 'finding' : null;
    this.openEnded = mode === 'practice' && practicesOpenEnded(tech);
  }

  get done(): boolean {
    return this.finished;
  }

  /** Where inputs for the next advance are anchored; null while waiting for a start. */
  get position(): CyclePosition | null {
    if (this.entryCandidate) {
      const { cycle, start } = this.entryCandidate;
      return { sectionId: 'entry', cycle, startTick: start.tick, decided: false };
    }
    if (!this.open) return null;
    const { sectionId, cycle, start, verdict } = this.open;
    return { sectionId, cycle, startTick: start.tick, decided: verdict !== null };
  }

  get entry(): EntryState | null {
    return this.entryState;
  }

  /** Judges the next committed sample. `sample` is only read during the call. */
  observe(sample: Sample): JudgeUpdate {
    if (this.finished) return this.update(sample.tick);
    if (sample.tick !== this.lastTick + 1) {
      throw new Error(
        `${this.tech.id}: the judge expected sample ${this.lastTick + 1}, got ${sample.tick}; every committed tick is observed once, in order`,
      );
    }
    this.lastTick = sample.tick;
    if (this.entryState === 'finding') this.observeEntry(sample);
    if (this.entryState !== 'finding' && !this.finished) this.observeSections(sample);
    // A miss on this sample sent practice back to finding the rhythm: the fact still ends it.
    if (this.entryState === 'finding' && !this.finished) this.endsPractice(sample);
    this.recordSpawns(sample);
    // Outside open-ended practice of the last section, the end fact is the fight's end.
    const endsWhen = this.tech.sections[this.tech.sections.length - 1].endsWhen;
    if (!this.finished && endsWhen?.signal.matches(sample)) this.endFight(sample.tick);
    return this.update(sample.tick);
  }

  /**
   * In open-ended practice of the last section, its `endsWhen` fact on `sample` (already judged) ends
   * the practice: the open cycle closes as it stands, so an undecided one is interrupted. True when it did.
   */
  private endsPractice(sample: Sample): boolean {
    const { endsWhen } = this.currentSection();
    if (!this.openEnded || !this.isFinal() || endsWhen === undefined || !endsWhen.signal.matches(sample)) {
      return false;
    }
    this.entryCandidate = null;
    this.closeOpen();
    this.ending = endsWhen.ending;
    // Never a failure by itself, even with nothing decided yet: the fight is over, not missed.
    this.finished = true;
    return true;
  }

  /**
   * What the cycle (or entry candidate) inputs are anchored to has produced so far, by spawn kind,
   * the sample last observed included; empty while none is open. Read it at once: it grows.
   */
  get spawns(): CycleSpawns {
    return (this.entryCandidate ?? this.open)?.spawned ?? NO_SPAWNS;
  }

  /** An empty ledger for a cycle starting on `start`, which reads `start` itself. */
  private newLedger(start: Sample): SpawnLedger {
    const kinds = Object.keys(this.tech.spawns ?? {});
    return { spawned: Object.fromEntries(kinds.map((kind) => [kind, []])), spawnedThrough: start.tick - 1 };
  }

  private recordSpawns(sample: Sample): void {
    const ledger = this.entryCandidate ?? this.open;
    if (ledger === null || ledger.spawnedThrough >= sample.tick) return;
    ledger.spawnedThrough = sample.tick;
    for (const [kind, { spawnedIn }] of Object.entries(this.tech.spawns ?? {})) {
      ledger.spawned[kind].push(...spawnedIn(sample));
    }
  }

  /** The engine stopped advancing (a death or the fight's end) after committing `tick`. */
  fightEnded(tick: number): JudgeUpdate {
    if (!this.finished) this.endFight(tick);
    return this.update(tick);
  }

  private endFight(tick: number): void {
    const reason = `The fight ended at tick ${tick} before the lesson was complete.`;
    if (this.entryState === 'finding') {
      this.endEarly(reason);
      // A failed cycle sent the learner back to finding on this very sample: that miss is the tick's
      // verdict, and the fight's end cut the re-acquisition short before it could begin.
      if (this.entryBegan === tick && this.cycles.length > 0) this.finish(tick);
      else this.failEntry(tick, reason);
      return;
    }
    const open = this.open;
    const section = this.currentSection();
    // Past the authored cycles of the final section, only open-ended practice was still going.
    const lastCycle = this.isFinal() && this.cyclesStarted >= sectionCycles(section);
    // An undecided cycle past the authored count is an opportunity the fight's end cut short, not a
    // miss; a goal it failed on the terminal sample was already decided when that sample was observed.
    const extra = open !== null && this.isFinal() && open.cycle > sectionCycles(section);
    const undecided = open !== null && open.verdict === null;
    if (open && undecided && !extra) {
      this.decide(open, { tick, kind: 'fight-ended', evidence: 'fight', reason, ...this.where(open) });
    } else if (!lastCycle) {
      // Cycles or sections were still to come.
      this.fail({
        tick,
        kind: 'fight-ended',
        evidence: 'fight',
        reason,
        sectionId: section.id,
        cycle: open?.cycle ?? this.cyclesStarted + 1,
      });
    }
    // Early unless a one-shot attempt's last cycle was already decided, which only cuts its window:
    // open-ended practice has no end but its `endsWhen`.
    if (this.openEnded || !lastCycle || undecided) this.endEarly(reason);
    this.closeOpen();
    this.finished = true;
  }

  /** Records why the attempt is finishing before its authored end; the first reason stands. */
  private endEarly(reason: string): void {
    this.endedEarly ??= reason;
  }

  /** The caller ends the attempt. An undecided open cycle is interrupted, not a miss. */
  stop(): JudgeUpdate {
    if (!this.finished) {
      this.entryCandidate = null;
      this.closeOpen();
      this.finish(this.lastTick);
    }
    return this.update(this.lastTick);
  }

  result(): JudgeResult {
    if (!this.finished) throw new Error(`${this.tech.id}: the attempt is not finished at tick ${this.lastTick}`);
    const failure = this.failures[0];
    return {
      verdict:
        failure !== undefined
          ? { passed: false, ...failure }
          : this.ending === undefined
            ? { passed: true, tick: this.lastPass }
            : { passed: true, tick: this.lastPass, ending: this.ending },
      cycles: this.cycles,
      entryState: this.entryState,
      ...(this.ending === undefined ? {} : { ending: this.ending }),
      ...(this.endedEarly === null ? {} : { endedEarly: this.endedEarly }),
    };
  }

  private update(tick: number): JudgeUpdate {
    const waiting = !this.finished && this.entryState !== 'finding' && this.open === null;
    const sectionId = this.finished ? null : this.entryState === 'finding' ? 'entry' : this.currentSection().id;
    const update: JudgeUpdate = {
      tick,
      sectionId,
      waiting,
      entry: this.entryState,
      opened: this.opened,
      closed: this.closed,
      decided: this.decided,
      final: this.finished || this.failures.length > 0 || this.lastCyclePassed(),
      done: this.finished,
      slip: this.slip,
      reminder: this.reminder,
    };
    this.opened = null;
    this.closed = [];
    this.decided = null;
    this.slip = null;
    this.reminder = null;
    return update;
  }

  /** The open cycle is the last one the attempt judges, and it has passed; see `JudgeUpdate.final`. */
  private lastCyclePassed(): boolean {
    const open = this.open;
    if (this.openEnded || open === null || open.verdict?.passed !== true || !this.isFinal()) return false;
    const section = this.currentSection();
    return section.until === undefined && open.cycle >= sectionCycles(section);
  }

  private observeEntry(sample: Sample): void {
    if (this.endsPractice(sample)) return;
    const entry = this.tech.entry!;
    const { corroborate } = entry;
    const candidate = this.entryCandidate;
    if (candidate) {
      const offset = sample.tick - candidate.start.tick;
      const [from, to] = corroborate.window;
      candidate.move = trackMove(corroborate.fact, sample, candidate.move);
      const corroborated = matchFact(corroborate.fact, sample, new Set(), -1, candidate.move) !== null;
      if (offset >= from && offset <= to && corroborated) {
        this.entryCandidate = null;
        this.entryState = 'in-cycle';
        this.waitingSince = sample.tick;
        this.sectionBegan = sample.tick;
        return;
      }
      if (offset >= to || entry.acquire.matches(sample)) {
        this.entryCandidate = null;
        if (this.entryCandidates >= entry.withinCycles) {
          this.failEntry(
            sample.tick,
            `${corroborate.miss} You did not find the rhythm in ${entry.withinCycles} cycles.`,
          );
          return;
        }
      }
    }
    if (this.entryCandidate === null && entry.acquire.matches(sample)) {
      this.entryCandidates += 1;
      this.entryCandidate = {
        cycle: this.entryCandidates,
        start: retainSample(sample),
        move: trackMove(corroborate.fact, sample, null),
        ...this.newLedger(sample),
      };
      this.opened = { sectionId: 'entry', cycle: this.entryCandidates, startTick: sample.tick, decided: false };
    }
    if (sample.tick - this.entryBegan >= entry.withinTicks) {
      this.failEntry(sample.tick, `You did not find the rhythm by tick ${this.entryBegan + entry.withinTicks}.`);
    }
  }

  private failEntry(tick: number, reason: string): void {
    this.endEarly(reason);
    this.entryCandidate = null;
    this.fail({
      tick,
      kind: 'entry',
      evidence: this.tech.entry!.acquire.name,
      reason,
      sectionId: 'entry',
      cycle: this.entryCandidates,
    });
    this.finished = true;
  }

  private observeSections(sample: Sample): void {
    if (this.open) {
      const section = this.currentSection();
      const offset = sample.tick - this.open.start.tick;
      // Observed to its end: after its verdict, only for the report.
      this.judgeCycle(section, this.open, sample, offset);
      if (this.refindsAfter(this.open, sample.tick)) return;
      if (offset >= section.goal.within) {
        this.closeOpen();
        this.waitingSince = sample.tick;
      }
    }
    // A finished section hands the same sample to the next one, whose start may be in it.
    while (!this.finished) {
      const section = this.currentSection();
      // Before any start on the sample: the fact ends practice, it opens no cycle.
      if (this.endsPractice(sample)) return;
      if (section.until) {
        const ended = section.until.signal.matches(sample);
        if (ended || sample.tick - this.sectionBegan >= section.until.within) {
          // An undecided cycle the section's end interrupts is neither a pass nor a miss.
          this.closeOpen();
          if (ended && this.isFinal()) this.ending = section.until.ending;
          if (!ended && !section.until.onTimeout.passed) {
            this.fail({
              tick: sample.tick,
              kind: 'timeout',
              evidence: section.until.signal.name,
              reason: section.until.onTimeout.reason,
              sectionId: section.id,
              cycle: this.cyclesStarted,
            });
          }
          this.nextSection(sample.tick);
          continue;
        }
      }
      const started = section.start.matches(sample);
      if (started && this.open) {
        if (this.open.verdict === null) {
          this.decide(this.open, {
            tick: sample.tick,
            kind: 'timeout',
            evidence: section.start.name,
            reason: `${section.goal.timeout} The next cycle began at tick ${sample.tick}.`,
            ...this.where(this.open),
          });
        }
        // The cycle that start cut short is a failed closure like any other: no cycle opens on it.
        if (this.refindsAfter(this.open, sample.tick)) return;
        this.closeOpen();
        this.waitingSince = sample.tick;
      }
      if (started && this.cyclesStarted < this.cyclesFor(section)) {
        this.cyclesStarted += 1;
        const { goal } = section;
        const first = goal.checkpoints[0];
        this.open = {
          sectionId: section.id,
          cycle: this.cyclesStarted,
          goal,
          start: retainSample(sample),
          passedOutcomes: goal.expect.map(() => false),
          failedOutcomes: goal.expect.map(() => null),
          nextCheckpoint: 0,
          missedCheckpoints: goal.checkpoints.map(() => false),
          move: first === undefined ? null : trackMove(first.fact, sample, null),
          verdict: null,
          observedTo: 0,
          ...this.newLedger(sample),
          hazardCounts: goal.avoid.map(() => 0),
          hazardReasons: goal.avoid.map(() => []),
          hazardFiring: goal.avoid.map(() => false),
          measureCounts: (goal.measures ?? []).map(() => 0),
        };
        this.opened = { sectionId: section.id, cycle: this.cyclesStarted, startTick: sample.tick, decided: false };
        return;
      }
      if (this.open) return;
      if (this.cyclesStarted >= this.cyclesFor(section)) {
        this.nextSection(sample.tick);
        continue;
      }
      if (sample.tick - this.waitingSince >= section.start.within) {
        const { name } = section.start;
        const reason = `${name.charAt(0).toUpperCase()}${name.slice(1)} did not come by tick ${this.waitingSince + section.start.within}.`;
        this.endEarly(reason);
        if (this.openEnded && this.isFinal() && this.cyclesStarted >= sectionCycles(section)) {
          // Practice past the authored cycles ran out of opportunities: the drill is over, not missed.
          this.finish(sample.tick);
          return;
        }
        this.fail({
          tick: sample.tick,
          kind: 'timeout',
          evidence: section.start.name,
          reason,
          sectionId: section.id,
          cycle: this.cyclesStarted + 1,
        });
        this.finished = true;
      }
      return;
    }
  }

  /**
   * One sample of an open cycle. Until the cycle has its verdict, the first failure of a required check
   * (a hazard, then an outcome, then a checkpoint) decides it, as does meeting the goal or running out
   * of its window. A reminder is observed alike but only reported. After the verdict the cycle is still
   * observed, for its report only: every hazard that fires, every outcome or checkpoint missed and the
   * measures.
   */
  private judgeCycle(section: Section, cycle: OpenCycle, sample: Sample, offset: number): void {
    const { goal } = section;
    const context: CycleContext = { start: cycle.start, offset };
    const where = this.where(cycle);
    const deciding = cycle.verdict === null;
    cycle.observedTo = offset;
    let failure: Failure | null = null;
    const failWith = (kind: FailureKind, evidence: string, miss: MissReason): void => {
      // A reason that declines the check's tip says so on the slip and on the verdict.
      const why = miss.untipped === true ? { reason: miss.reason, untipped: true as const } : { reason: miss.reason };
      this.slip ??= { tick: sample.tick, ...where, name: evidence, ...why };
      if (deciding) failure ??= { tick: sample.tick, kind, evidence, ...why, ...where };
    };
    const remind = (check: { readonly name: string; readonly reminder?: Reminder }, reason: string): void => {
      this.reminder ??= { tick: sample.tick, ...where, name: check.name, reason, advice: check.reminder!.advice };
    };

    for (const [index, hazard] of goal.avoid.entries()) {
      const observed = hazard.observe(sample, context);
      const miss = typeof observed === 'string' ? { reason: observed } : observed;
      const reason = miss?.reason ?? null;
      const firing = cycle.hazardFiring[index];
      cycle.hazardFiring[index] = reason !== null;
      if (miss === null || reason === null) {
        // Corrected: the advice is free to be said when it lapses again.
        if (hazard.reminder !== undefined) this.reminded.delete(hazard.name);
        continue;
      }
      if (hazard.reminder !== undefined) {
        // Counted once per run of samples it fires on, in every cycle the run reaches: the report
        // says what each cycle had.
        if (!firing) cycle.hazardCounts[index] += 1;
        // Said once while the condition lasts, however many cycles that is. When another reminder
        // has this sample's word, it waits for the next.
        if (!this.reminded.has(hazard.name) && this.reminder === null) {
          this.reminded.add(hazard.name);
          remind(hazard, reason);
        }
        continue;
      }
      cycle.hazardCounts[index] += 1;
      if (!cycle.hazardReasons[index].includes(reason)) cycle.hazardReasons[index].push(reason);
      failWith('hazard', hazard.name, miss);
    }
    for (const [index, outcome] of goal.expect.entries()) {
      if (cycle.passedOutcomes[index] || cycle.failedOutcomes[index] !== null) continue;
      const observation = outcome.observe(sample, context);
      if (observation === null) continue;
      if (observation.passed) cycle.passedOutcomes[index] = true;
      else {
        cycle.failedOutcomes[index] = observation.reason;
        if (outcome.reminder !== undefined) remind(outcome, observation.reason);
        else failWith('outcome', outcome.name, observation);
      }
    }
    // A reminder outcome never seen by the window's end is said then, as a required one would fail.
    if (offset >= goal.within) {
      for (const [index, outcome] of goal.expect.entries()) {
        if (outcome.reminder === undefined || cycle.passedOutcomes[index] || cycle.failedOutcomes[index] !== null)
          continue;
        cycle.failedOutcomes[index] = goal.timeout;
        remind(outcome, goal.timeout);
      }
    }
    // In order, each only inside its own window. Ordered event checkpoints read the sample's events in
    // order too: a later one matches only an event after the one its predecessor took.
    const used = new Set<string>();
    let afterEvent = -1;
    const pending = goal.checkpoints[cycle.nextCheckpoint];
    if (pending !== undefined) cycle.move = trackMove(pending.fact, sample, cycle.move);
    while (cycle.nextCheckpoint < goal.checkpoints.length) {
      const { fact, window } = goal.checkpoints[cycle.nextCheckpoint];
      if (offset < window[0] || offset > window[1]) break;
      const match = matchFact(fact, sample, used, afterEvent, cycle.move);
      if (match === null) break;
      used.add(match.key);
      if (match.eventIndex !== undefined) afterEvent = match.eventIndex;
      // The next checkpoint's departure can be this very sample: a crossing's destination is the next one's start.
      this.advanceCheckpoint(cycle, sample);
    }
    // A window that has closed unmet is a miss, including one still waiting behind an earlier checkpoint.
    // The first decides the verdict; the order then moves past each missed one, so the report shows
    // what the rest of the cycle met.
    for (let index = cycle.nextCheckpoint; index < goal.checkpoints.length; index++) {
      const checkpoint = goal.checkpoints[index];
      if (cycle.missedCheckpoints[index] || checkpoint.window[1] > offset) continue;
      cycle.missedCheckpoints[index] = true;
      if (checkpoint.reminder !== undefined) remind(checkpoint, checkpoint.miss);
      else failWith('checkpoint', checkpoint.name, { reason: checkpoint.miss });
    }
    if (cycle.missedCheckpoints[cycle.nextCheckpoint] === true) this.advanceCheckpoint(cycle, sample);
    for (const [index, measure] of (goal.measures ?? []).entries()) {
      const count = measure.observe(sample, context);
      if (!Number.isInteger(count) || count < 0) {
        throw new Error(
          `${this.tech.id}: measure '${measure.name}' gave ${count} on tick ${sample.tick}; expected a whole number >= 0`,
        );
      }
      cycle.measureCounts[index] += count;
    }

    if (!deciding) return;
    if (failure !== null) {
      this.decide(cycle, failure);
      return;
    }
    // Reminders are never waited for: only a required checkpoint still ahead in the order keeps it unmet.
    const met =
      goal.expect.every((outcome, index) => outcome.reminder !== undefined || cycle.passedOutcomes[index]) &&
      goal.checkpoints.slice(cycle.nextCheckpoint).every((checkpoint) => checkpoint.reminder !== undefined);
    // Required hazards guard the whole cycle, so a goal with any can only pass once its window has ended.
    const guarded = goal.avoid.some((hazard) => hazard.reminder === undefined);
    if (met && (!guarded || offset >= goal.within)) {
      this.decide(cycle, null, sample.tick);
    } else if (offset >= goal.within) {
      this.decide(cycle, { tick: sample.tick, kind: 'timeout', evidence: 'goal', reason: goal.timeout, ...where });
    }
  }

  /**
   * Moves the cycle's order past its pending checkpoint (met or missed) to the next one not yet missed,
   * tracking that one's move from `sample`.
   */
  private advanceCheckpoint(cycle: OpenCycle, sample: Sample): void {
    const { checkpoints } = cycle.goal;
    do cycle.nextCheckpoint += 1;
    while (cycle.missedCheckpoints[cycle.nextCheckpoint] === true);
    const next = checkpoints[cycle.nextCheckpoint];
    cycle.move = next === undefined ? null : trackMove(next.fact, sample, null);
  }

  /**
   * The one re-entry rule: in open-ended practice with an `entry`, a failed cycle of the final section
   * closes and sends the learner back to finding the rhythm from `tick`, however it failed. The sample
   * that closed it opens nothing. True when it did.
   */
  private refindsAfter(cycle: OpenCycle, tick: number): boolean {
    if (!this.openEnded || !this.tech.entry || cycle.verdict?.passed !== false || !this.isFinal()) return false;
    this.closeOpen();
    this.entryState = 'finding';
    this.entryCandidates = 0;
    this.entryBegan = tick;
    return true;
  }

  private decide(cycle: OpenCycle, failure: Failure | null, passTick = 0): void {
    if (failure === null) {
      cycle.verdict = { passed: true, tick: passTick };
      this.lastPass = Math.max(this.lastPass, passTick);
      this.decided ??= { passed: true, tick: passTick, ...this.where(cycle) };
      return;
    }
    cycle.verdict = { passed: false, ...failure };
    this.fail(failure);
  }

  private fail(failure: Failure): void {
    this.failures.push(failure);
    // The first failure on a sample wins over a pass decided earlier on it.
    if (this.decided === null || this.decided.passed) this.decided = { passed: false, ...failure };
    if (this.entryState === 'in-cycle') this.entryState = 'lost';
  }

  private closeOpen(): void {
    if (!this.open) return;
    const { sectionId, cycle, start, verdict } = this.open;
    const result = { sectionId, cycle, startTick: start.tick, verdict, report: settle(this.open) };
    this.cycles.push(result);
    this.closed.push(result);
    this.open = null;
  }

  private nextSection(tick: number): void {
    this.sectionIndex += 1;
    this.cyclesStarted = 0;
    this.waitingSince = tick;
    this.sectionBegan = tick;
    if (this.sectionIndex < this.tech.sections.length) return;
    this.sectionIndex = this.tech.sections.length - 1;
    this.finish(tick);
  }

  private finish(tick: number): void {
    this.finished = true;
    // Interrupted cycles are not misses, but an attempt that judged nothing has not passed.
    if (this.failures.length === 0 && !this.cycles.some((cycle) => cycle.verdict !== null)) {
      const reason = `The drill ended at tick ${tick} before any cycle was judged.`;
      this.endEarly(reason);
      this.fail({
        tick,
        kind: 'nothing-judged',
        evidence: 'cycles',
        reason,
        sectionId: this.currentSection().id,
        cycle: this.cyclesStarted,
      });
    }
  }

  private isFinal(): boolean {
    return this.sectionIndex === this.tech.sections.length - 1;
  }

  /** The authored cycles, or no limit for the final section in open-ended practice. */
  private cyclesFor(section: Section): number {
    return this.openEnded && this.isFinal() ? Number.POSITIVE_INFINITY : sectionCycles(section);
  }

  private currentSection(): Section {
    return this.tech.sections[this.sectionIndex];
  }

  private where(cycle: OpenCycle): { sectionId: string; cycle: number } {
    return { sectionId: cycle.sectionId, cycle: cycle.cycle };
  }
}

/** The report of a closing cycle; see {@link CycleReport}. */
function settle(cycle: OpenCycle): CycleReport | null {
  const { verdict, goal } = cycle;
  if (verdict === null) return null;
  const complete = cycle.observedTo >= goal.within;
  const missed: MissedEvidence[] = [];
  const hazards: HazardTally[] = [];
  const reminders: ReminderTally[] = [];
  for (const [index, hazard] of goal.avoid.entries()) {
    const count = cycle.hazardCounts[index];
    if (hazard.reminder !== undefined) {
      reminders.push({ kind: 'hazard', name: hazard.name, advice: hazard.reminder.advice, count });
    } else hazards.push({ name: hazard.name, count, reasons: cycle.hazardReasons[index] });
  }
  for (const [index, outcome] of goal.expect.entries()) {
    const reason = cycle.failedOutcomes[index] ?? (complete && !cycle.passedOutcomes[index] ? goal.timeout : null);
    if (outcome.reminder !== undefined) {
      const count = reason === null ? 0 : 1;
      reminders.push({ kind: 'outcome', name: outcome.name, advice: outcome.reminder.advice, count });
    } else if (reason !== null) missed.push({ kind: 'outcome', name: outcome.name, reason });
  }
  for (const [index, checkpoint] of goal.checkpoints.entries()) {
    const count = cycle.missedCheckpoints[index] ? 1 : 0;
    if (checkpoint.reminder !== undefined) {
      reminders.push({ kind: 'checkpoint', name: checkpoint.name, advice: checkpoint.reminder.advice, count });
    } else if (count > 0) missed.push({ kind: 'checkpoint', name: checkpoint.name, reason: checkpoint.miss });
  }
  // A cycle cut short by the next start, or by the fight's end, failed on neither its evidence nor its window.
  const endedEarly =
    !verdict.passed && (verdict.kind === 'fight-ended' || (verdict.kind === 'timeout' && verdict.evidence !== 'goal'));
  const ended = endedEarly ? verdict.reason : null;
  return {
    passed: ended === null && missed.length === 0 && hazards.every((hazard) => hazard.count === 0),
    complete,
    hazards,
    missed,
    reminders,
    ended,
    measures: (goal.measures ?? []).map((measure, index) => ({
      name: measure.name,
      count: cycle.measureCounts[index],
    })),
  };
}

interface FactMatch {
  readonly key: string;
  readonly eventIndex?: number;
}

/**
 * The fact in this sample if it holds and is not yet used (events only after `afterEvent`), else null.
 * A `moved` fact reads its {@link trackMove} state, already updated with this sample.
 */
function matchFact(
  fact: CheckpointFact,
  sample: Sample,
  used: ReadonlySet<string>,
  afterEvent: number,
  move: MoveTrack | null,
): FactMatch | null {
  const { state } = sample;
  switch (fact.kind) {
    case 'tile': {
      const key = `tile:${fact.actor}`;
      if (used.has(key)) return null;
      const position = actorTile(fact.actor, sample);
      return position !== undefined && sameTile(position, fact.tile) ? { key } : null;
    }
    case 'moved': {
      const key = `tile:${fact.actor}`;
      return !used.has(key) && move?.arrivedAt === sample.tick ? { key } : null;
    }
    case 'prayer': {
      const key = `prayer:${fact.prayer}`;
      if (used.has(key)) return null;
      const active =
        state.activePrayer === fact.prayer ||
        state.boostPrayers.includes(fact.prayer) ||
        state.independentPrayers.includes(fact.prayer);
      return active ? { key } : null;
    }
    case 'attack-started': {
      for (let index = afterEvent + 1; index < sample.events.length; index++) {
        const event = sample.events[index];
        if (!isCoreEvent(event, 'attack_started') || event.sourceId !== fact.source) continue;
        if (fact.target !== undefined && event.targetId !== fact.target) continue;
        if (fact.style !== undefined && event.style !== fact.style) continue;
        return { key: `event:${index}`, eventIndex: index };
      }
      return null;
    }
  }
}

function actorTile(actor: string, sample: Sample): readonly number[] | undefined {
  const { state } = sample;
  return actor === 'player' ? state.playerPosition : state.npcs.find((npc) => npc.id === actor)?.position;
}

function sameTile(a: readonly number[], b: readonly number[]): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function chebyshev(a: readonly number[], b: readonly number[]): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
}

/** Progress of one `moved` fact over consecutive samples. */
interface MoveTrack {
  /** The last tick the actor stood on `from`, while every tile since lies on a shortest path to `to`. */
  readonly departedAt: number | null;
  /** The tick it then reached `to`; it stays the arrival while the actor waits there. */
  readonly arrivedAt: number | null;
}

/** The `moved` fact's track after this sample; null for any other fact. */
function trackMove(fact: CheckpointFact, sample: Sample, previous: MoveTrack | null): MoveTrack | null {
  if (fact.kind !== 'moved') return null;
  const at = actorTile(fact.actor, sample);
  const departedAt = previous?.departedAt ?? null;
  if (at === undefined) return { departedAt: null, arrivedAt: null };
  if (sameTile(at, fact.from)) return { departedAt: sample.tick, arrivedAt: null };
  if (sameTile(at, fact.to)) {
    return { departedAt, arrivedAt: previous?.arrivedAt ?? (departedAt === null ? null : sample.tick) };
  }
  const direct = chebyshev(fact.from, at) + chebyshev(at, fact.to) === chebyshev(fact.from, fact.to);
  return { departedAt: direct ? departedAt : null, arrivedAt: null };
}
