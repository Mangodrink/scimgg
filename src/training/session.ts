import { OSRS_TICK_MS } from '../types/simulation';
import type { Authoring, TakeRecorder } from './authoring';
import { canonicalJson } from './canonicalJson';
import {
  clickedName,
  exampleTake,
  type Performer,
  type SeekBoundary,
  scriptedPerformer,
  unclickableText,
} from './driver';
import {
  type Beat,
  type BeatAnswer,
  type BeatInput,
  beatPrompt,
  type CycleOrder,
  type ExampleTiles,
  promptOf,
  resolveTell,
  respond,
  type SkippedInput,
  sameInput,
  type Tell,
  type WaitingInputs,
} from './guided';
import { type HelpToggle, type HelpToggles, loadHelpToggles, saveHelpToggles } from './help';
import type { HostEvent, IntentDecision, LearnerIntent, TrainingHost } from './host';
import {
  type CyclePosition,
  type CycleResult,
  type CycleSpawns,
  type EntryState,
  type JudgeUpdate,
  practicesOpenEnded,
  type Slip,
  TechJudge,
} from './judge';
import type { AuthoredInput, Decision, OffsetInput, Sample, Tech, Tile, Verdict, WorldContext } from './model';
import type { ExampleCycle, Performance } from './performance';
import { lastOf, type PointerCue, pointerCues } from './pointer';
import { loadTechProgress, recordSoloVerdict, type TechProgress } from './progress';
import { MIN_READ_TICKS, readingTicks } from './reading';
import {
  type AuthoredTake,
  type AuthoringView,
  type BeatView,
  beatsOf,
  type CycleReportView,
  type CycleView,
  cycleName,
  deepFreeze,
  type ErrorView,
  type GuidedView,
  judgedUnit,
  missWords,
  type NoteView,
  type PromptView,
  practiceRefsFor,
  practiceRefsOf,
  RECEIPT_LIMIT,
  RECEIPT_SLIPS,
  RECENT_RESULTS,
  type RecentResult,
  type ResultReceipt,
  type ReviewAnchor,
  type SectionNames,
  type SkippedBeatView,
  type SlipView,
  type StepMarkView,
  sectionNamesOf,
  type TrainingMode,
  type TrainingPhase,
  type TrainingSessionView,
  type TransportView,
  type VariationView,
  type VerdictView,
} from './sessionView';
import { Spoken } from './spoken';
import { techVariation, variationName, variationsOf, worldContextOf } from './tech';
import { tipForCheck, tipForDecision } from './tips';
import { type ExampleTrack, GHOST_LEAD_TICKS, type TrackAlignment } from './track';

/**
 * The session methods a training UI may call. `authoring` is present only where the session can
 * record takes (development builds; `view.authoring` is then not null).
 */
export type TrainingControls = Pick<
  TrainingSession,
  | 'start'
  | 'startDrill'
  | 'startGuided'
  | 'restart'
  | 'solo'
  | 'guided'
  | 'watch'
  | 'review'
  | 'canReview'
  | 'play'
  | 'pause'
  | 'step'
  | 'seek'
  | 'replay'
  | 'setHelp'
  | 'exit'
> & { readonly authoring?: AuthoringControls };

/** Recording a take by playing: see `TrainingSession.record`. */
export type AuthoringControls = Pick<TrainingSession, 'record' | 'stopRecording' | 'discardRecording'>;

/** How long a preview holds the demonstration's end before playing it again. */
export const PREVIEW_HOLD_MS = 1200;

/**
 * How long a verdict shows before the session re-arms the situation. After a miss it is longer when
 * the reason takes longer to read: see {@link rearmDelayMs}.
 */
export const REARM_DELAY_MS = 1500;

/**
 * How long a Drill waits before its next attempt after one that ended on `miss` (null: it ended
 * clean): the reading time of everything the miss shows (`missWords`: the lead, the reason and its
 * tip; `readingTicks`, at the normal tick length), never less than {@link REARM_DELAY_MS}. A restart
 * is never made to wait.
 */
export function rearmDelayMs(miss: Pick<SlipView, 'reason' | 'tip'> | null): number {
  if (miss === null) return REARM_DELAY_MS;
  return Math.max(REARM_DELAY_MS, readingTicks(missWords(miss)) * OSRS_TICK_MS);
}

/**
 * The fewest ticks a note (`TrainingSessionView.note`) is said for: a longer one stays as long as it
 * takes to read (`readingTicks`).
 */
export const NOTE_TICKS = MIN_READ_TICKS;

/**
 * How long a note may wait behind one still being read before it is dropped instead: said later than
 * this, it would no longer be about what the learner is looking at.
 */
export const NOTE_WAIT_TICKS = 8;

const SETUP_FAILED = 'This lesson could not be set up, so nothing was counted. Try again, or pick another lesson.';

/** The most learner frames kept for Review: a minute of play. */
export const REVIEW_FRAME_LIMIT = 100;

/** A frame and what the strip shows with it, as it stood when the frame was captured. */
interface Captured<Frame> {
  readonly tick: number;
  readonly frame: Frame;
  /** Whether the rhythm was found after this sample; null for a Tech without an entry. */
  readonly entry: EntryState | null;
  /** Why the example no longer matched the learner's world on this sample; null while it did. */
  readonly diverged: string | null;
}

/** Where the demonstration stood on a frame: what the cue, cycle and prompt show while it is displayed. */
interface Cue {
  /** The open cycle or entry candidate; null while waiting for a start, or once done. */
  readonly position: CyclePosition | null;
  /** The span being played or waited in; null once the demonstration is done. */
  readonly spanId: string | null;
}

interface WatchFrame<Frame> extends Captured<Frame> {
  readonly cue: Cue;
}

/** One attempt (Solo or Guided) or one demonstration (Watch) on the live fight. */
interface Run {
  /** `record`: an author's play being recorded as a take (development builds; see `record`). */
  readonly kind: 'solo' | 'guided' | 'watch' | 'record';
  readonly generation: number;
  readonly judge: TechJudge;
  readonly seekTick: number;
  lastTick: number;
  update: JudgeUpdate | null;
  /** Each opened cycle's start tick, by `sectionId:cycle`, for Review's range. */
  readonly starts: Map<string, number>;
  /** A one-shot attempt reviews its first failure. */
  anchored: boolean;
  /** Solo: the ghost was on at some point of the attempt (a one-shot Tech's unit) before its result was final. */
  assisted: boolean;
  /** The judge's last `final`: the attempt's result can no longer change. */
  final: boolean;
  /** Solo: the cycles the ghost was on in, by `sectionId:cycle` (open-ended practice's units). */
  readonly assistedCycles: Set<string>;
  /** Solo: a cycle of this run has settled its report, so `reports` holds this run's. */
  reported: boolean;
  /** Solo: the distinct slips each cycle showed, by `sectionId:cycle`, for its receipt. */
  readonly slips: Map<string, SlipView[]>;
  /** Solo: a one-shot attempt's settled cycle reports, in order, for its receipt; empty in an open-ended run. */
  readonly cycleReports: CycleReportView[];
  /** Solo and Watch: the step marker of every tell seen so far, a new array on each change. */
  marks: readonly StepMarkView[];
  /** Solo: where the learner stood on each marked tell's read tick, by mark id, for Review alone. */
  readonly stood: Map<string, Tile>;
  /**
   * Solo: the latest tell and what the learner's own fight asks there, as Guided would ask it
   * (`applicableBeat`): the prompts of the inputs that apply, or null when none does.
   */
  told: { readonly tick: number; readonly prompt: string | null } | null;
  /** Solo: the cycle's decisions whose moment has not come in the learner's fight (`tellBeat`). */
  waiting: WaitingInputs | null;
}

/** Guided's hold on the current run. */
interface Guide {
  /** The beat held on, and the answer staged so far. */
  hold: BeatAnswer | null;
  /** The beat just answered, whose inputs land on the next tick: a repeat of them is ignored until then. */
  answered: BeatAnswer | null;
  wrong: string | null;
  /** The attempt has finished: nothing more is guided. */
  done: boolean;
  /** The latest beat (or part) not held for, until the next beat. */
  skipped: SkippedBeatView | null;
  /**
   * The latest tell Guided decided on and the prompt it gives there: the prompts of the inputs it
   * holds for, or null when the binding declined them all (the skip note is then the word for it).
   */
  told: { readonly tick: number; readonly prompt: string | null } | null;
  /** The cycle being guided and the example inputs the learner's order has swapped in it (see `respond`). */
  order: { readonly sectionId: string; readonly cycle: number; readonly swaps: CycleOrder['swaps'] } | null;
  /** The step marker of the hold's ground click, while it holds on one with an aim. */
  stepMark: StepMarkView | null;
  /** The cycle's decisions whose moment has not come in the learner's fight (`tellBeat`). */
  waiting: WaitingInputs | null;
}

interface Transport {
  position: number;
  playing: boolean;
  ended: boolean;
}

type Failure = Extract<Decision, { passed: false }>;

/** A finished recording's result, kept until it is discarded or another recording starts. */
interface Authored {
  readonly state: 'idle' | 'done';
  readonly inputs: number;
  readonly take: AuthoredTake | null;
}

const NOTHING_AUTHORED: Authored = Object.freeze({ state: 'idle', inputs: 0, take: null });

/** A span the learner plays: a section, or the entry while finding the rhythm. */
interface Span {
  readonly example: readonly OffsetInput[];
  readonly length: number;
  readonly repeating: boolean;
  readonly summary: string | null;
  readonly startName: string;
}

/**
 * One learner's time with one Tech, over the mounted fight through a {@link TrainingHost}. Modes:
 * Solo (judged attempts), Watch (the take played on the learner's character, never scored) and
 * Review (the learner's own frames of the latest miss). Any mode can be entered at any time.
 *
 * - Solo prepares the situation and waits in `ready` until the learner starts. From then on nothing
 *   waits: a one-shot Tech shows its verdict for {@link REARM_DELAY_MS} and re-arms through the
 *   baseline; an open-ended Tech runs the judge's practice mode through passes and misses. A miss
 *   never pauses and never opens Review.
 * - Units are counted, and progress written, only in Solo: each closed cycle with a verdict in
 *   open-ended practice, otherwise each finished attempt. Restarting, switching or leaving is not a miss.
 * - Every attempt, mode switch and exit takes a new generation; ticks, timers, deferred re-arms and
 *   preparations from an older one are ignored.
 *
 * The UI reads {@link TrainingSessionView} through `subscribe`/`getSnapshot`.
 */
export class TrainingSession<Frame = unknown> {
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeHost: () => void;
  private readonly openEnded: boolean;
  /** See `TrainingSessionView.preview`. */
  private readonly preview: boolean;
  /** The sections' names for the learner; every world shares the lesson's sections. */
  private readonly sectionNames: SectionNames;
  /** The Tech the lesson builds on, for which of the example's lines are said (`pointerCues`). */
  private readonly builtOn: Tech | null;
  /** The lesson's required checks that name the Tech practicing them alone (`practicedIn`), by section. */
  private readonly practiceRefs: ReturnType<typeof practiceRefsOf>;
  /** The world being played or shown: the lesson itself, or one of its variations. */
  private tech: Tech;
  /** The example's performer for `tech`'s world. */
  private performer: Performer;
  private readonly pickVariation: (count: number) => number;
  /** The world Watch shows next: each viewing shows the next one. */
  private watchNext = 0;
  private snapshot: TrainingSessionView;
  private generation = 0;
  private mode: TrainingMode = 'solo';
  private phase: TrainingPhase = 'preparing';
  private exited = false;
  /** Preparations run one after another, so host calls never overlap. */
  private preparations: Promise<void> = Promise.resolve();
  private readonly timers = new Set<() => void>();
  private performance: Performance | null = null;
  private exampleBroken = false;
  /** Where Solo's prepared situation stopped, while `ready`. */
  private boundary: SeekBoundary | null = null;
  /** Whether the learner started an attempt since entering Solo; a re-arm then goes straight to live. */
  private started = false;
  private run: Run | null = null;
  private soloFrames: Captured<Frame>[] = [];
  /** Watch's playhead: the frames captured so far, the newest of which (the frontier) is the live fight. */
  private watchFrames: WatchFrame<Frame>[] = [];
  /** The demonstration has finished (its judge is done or the fight ended): the frontier never moves again. */
  private watchFinished = false;
  /** Watch's cursor follows the frontier with the clock running. */
  private following = false;
  private transport: Transport | null = null;
  private stepping = false;
  private reviewable: {
    readonly anchor: ReviewAnchor;
    /** The run and (in open-ended practice) the cycle whose miss it is, to pair it with its receipt. */
    readonly generation: number;
    readonly key: string | null;
    /** The miss's receipt, once it has settled. */
    receiptId: number | null;
    readonly frames: readonly Captured<Frame>[];
    /** The example aligned on the reviewed cycle's start. */
    readonly alignment: TrackAlignment;
    /** The world that was played, and its example. */
    readonly world: Tech;
    readonly performance: Performance | null;
    /** The missed run's step markers over those frames, with where the learner stood. */
    readonly marks: readonly StepMarkView[];
  } | null = null;
  private lastVerdict: VerdictView | null = null;
  /** See `TrainingSessionView.ending`: set when the judge's ending signal stopped the run, cleared when the next begins. */
  private ending: string | null = null;
  /** See `GuidedView.playedThrough`: set when a Guided run is over, cleared by the learner's next start or switch. */
  private guidedPlayedThrough = false;
  /** The live Drill's latest slip in its open cycle (`TrainingSessionView.slip`). */
  private slip: SlipView | null = null;
  /** See `TrainingSessionView.note`: said until the run's tick passes `until` (null: until its run starts). */
  /** The note between decisions: one at a time, each for as long as it takes to read. A miss is not displaced by advice. */
  private readonly notes = new Spoken<NoteView>({
    words: (note) => note.text,
    same: (a, b) => a.kind === b.kind && a.text === b.text,
    patience: NOTE_WAIT_TICKS,
    displaces: (next, waiting) => !(waiting.kind === 'miss' && next.kind !== 'miss'),
  });
  /** What a Drill says of a required check going against the learner, timed the same way (`TrainingSessionView.missed`). */
  /** How long the verdict showing now waits before the next attempt (`TrainingSessionView.verdictWaitMs`). */
  private verdictWaitMs: number | null = REARM_DELAY_MS;
  /**
   * A whole fight (`purpose: 'fight'`) does not start again by itself: when it ends, in a Drill or in
   * Guided, it rests on its ending until the learner restarts. Every other lesson repeats.
   */
  private readonly restsAtEnd: boolean;
  /** The tip the latest failing verdict is shown with (`failed`); read only while `lastVerdict` is that miss. */
  private missTip: string | null = null;
  private readonly misses = new Spoken<SlipView>({
    words: missWords,
    same: (a, b) => a.name === b.name && a.reason === b.reason,
    patience: NOTE_WAIT_TICKS,
    // The first to wait keeps its turn: it is the earlier cause.
    displaces: () => false,
  });
  /** The Drill's latest settled cycle reports; see `TrainingSessionView.reports`. */
  private reports: readonly CycleReportView[] = [];
  private units = 0;
  private recent: RecentResult[] = [];
  /** See `TrainingSessionView.receipts`: a new frozen array only when a unit settles. */
  private receipts: readonly ResultReceipt[] = Object.freeze([]);
  private receiptCount = 0;
  private progress: TechProgress | null;
  private help: HelpToggles;
  private error: ErrorView | null = null;
  private guide: Guide | null = null;
  /** Whether the host's fight audio is suspended (a Guided hold); every suspend is paired with a resume. */
  private audioSuspended = false;
  /** Why the example stopped matching the live run's world; null while it matches. */
  private divergence: string | null = null;
  /** The live run's example alignment, re-anchored at each cycle start. */
  private anchor: TrackAlignment = { learnerTick: 0, exampleTick: 0, sectionId: null, cycle: null };
  private trackAttempt = 0;
  private track: ExampleTrack | null = null;
  private trackKey = '';
  private cues: { readonly performance: Performance; readonly cues: readonly PointerCue[] } | null = null;
  /** Development builds: recording a take (see `record`). Absent, the session cannot record. */
  private readonly authoring: Authoring | undefined;
  /** The recording in progress, if any. */
  private recorder: TakeRecorder | null = null;
  private authored: Authored = NOTHING_AUTHORED;
  /** From `record()` until the recording is over: the old example coaches nothing meanwhile. */
  private recording = false;

  constructor(
    private readonly lesson: Tech,
    private readonly host: TrainingHost<Frame>,
    mode: 'solo' | 'guided' | 'watch' = 'solo',
    options: {
      readonly authoring?: Authoring;
      /**
       * Which of `count` worlds a Solo or Guided attempt plays, as an index; each attempt asks anew.
       * Default: a uniform pick from the platform's crypto source, never the engine's randomness.
       */
      readonly pickVariation?: (count: number) => number;
      /**
       * Solo or Guided only: start that mode as soon as its preparation succeeds (see
       * {@link startDrill}), rather than wait in `ready` for the learner's Start.
       */
      readonly start?: boolean;
      /**
       * Watch only: a preview, for a menu showing the lesson beside the fight. The demonstration
       * loops: played to its end, held {@link PREVIEW_HOLD_MS}, played again (the next world in turn).
       * Like any Watch it scores, counts and stores nothing.
       */
      readonly preview?: boolean;
      /**
       * The Tech this lesson builds on (`buildsOn`), whose decisions the learner has met: the example's
       * figure says this lesson's new decisions in preference to them (`spokenLines`). Whoever starts
       * the lesson finds it in the catalog it lists lessons from (`useTraining`); absent or null, none.
       */
      readonly builtOn?: Tech | null;
    } = {},
  ) {
    this.authoring = options.authoring;
    this.preview = options.preview === true;
    this.pickVariation = options.pickVariation ?? randomVariation;
    this.tech = variationsOf(lesson)[0];
    this.openEnded = practicesOpenEnded(lesson);
    this.builtOn = options.builtOn ?? null;
    this.sectionNames = sectionNamesOf(lesson);
    this.restsAtEnd = lesson.purpose === 'fight';
    this.practiceRefs = practiceRefsOf(lesson);
    this.performer = scriptedPerformer(exampleTake(this.tech), this.tech);
    this.progress = loadTechProgress(lesson.id, lesson.goalVersion);
    this.help = loadHelpToggles();
    this.unsubscribeHost = host.subscribe((event) => this.onHostEvent(event));
    this.snapshot = this.build();
    if (mode === 'watch') this.watch();
    else if (options.start === true) this.startIn(mode);
    else if (mode === 'guided') this.guided();
    else this.solo();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): TrainingSessionView => this.snapshot;

  /**
   * The example for the ghost and the pointer, for a viewport to read every animation frame: the
   * same object until something in it changes. Null until the example has been performed.
   */
  readonly getExampleTrack = (): ExampleTrack | null => this.track;

  /** Switches to Solo from a fresh ready state. */
  solo(): void {
    this.readyIn('solo');
  }

  /**
   * Switches to Guided from a fresh ready state. Guided runs the learner's own fight, holds it on the
   * tell of each decision beat until they answer with the real control, and never scores.
   */
  guided(): void {
    this.readyIn('guided');
  }

  /**
   * Prepares Drill and starts it, once, as soon as the preparation succeeds: the learner's one press.
   * A newer intent, a mode switch, a restart or exit cancels it; on a setup error the clock stays held.
   */
  startDrill(): void {
    this.startIn('solo');
  }

  /** As {@link startDrill}, for Guided. */
  startGuided(): void {
    this.startIn('guided');
  }

  /** Starts the first Solo or Guided attempt from `ready`. */
  start(): void {
    if (this.exited || this.phase !== 'ready' || this.boundary === null) return;
    const { mode } = this;
    if (mode !== 'solo' && mode !== 'guided') return;
    if (this.performance === null) {
      // Ready after a recording, prepared without the example: the drill is prepared as any drill is
      // (the example performed, a world picked) before a scored attempt starts.
      this.prepare(mode, (boundary) => {
        this.started = true;
        this.beginLive(mode, boundary);
      });
      return;
    }
    this.started = true;
    this.beginLive(mode, this.boundary);
  }

  /**
   * Restarts what the learner is doing. Solo and Guided re-arm now, also mid-preparation (which it
   * supersedes): straight to a live attempt once one was started, otherwise (and after an error) to
   * `ready`. Watch plays the demonstration again from the start. Review has nothing to restart.
   */
  restart(): void {
    if (this.exited || this.mode === 'review') return;
    if (this.mode === 'watch') this.watch();
    else if (!this.started || this.phase === 'error') this.readyIn(this.mode);
    else this.rearm();
  }

  /** Shows the demonstration from the situation, learner input blocked. */
  watch(): void {
    if (this.exited || this.exampleBroken) return;
    this.prepare('watch', (boundary) => this.beginWatch(boundary));
  }

  /**
   * Whether Review can play exactly the miss of receipt `receiptId`: it is the most recent reviewable
   * miss and its frames are kept. An older miss's receipt stays readable but is not reviewable.
   */
  canReview(receiptId: number): boolean {
    return !this.exited && this.reviewableReceipt() === receiptId;
  }

  private reviewableReceipt(): number | null {
    return reviewableReceiptOf(this.reviewable);
  }

  /**
   * Opens Review on the most recent miss, in the world it was played in; a no-op when there is none.
   * With `receiptId`, only on that receipt's miss ({@link canReview}), never on another.
   */
  review(receiptId?: number): void {
    const reviewable = this.reviewable;
    if (this.exited || reviewable === null) return;
    if (receiptId !== undefined && !this.canReview(receiptId)) return;
    const generation = this.supersede('review');
    this.enterWorld(reviewable.world);
    this.performance = reviewable.performance;
    this.phase = 'reviewing';
    this.transport = { position: 0, playing: true, ended: false };
    this.showFrame(0);
    this.schedulePlayback(generation);
    this.publish();
  }

  play(): void {
    const transport = this.transport;
    if (this.exited || transport === null) return;
    if (this.mode === 'review') {
      if (transport.playing) return;
      if (transport.ended) this.showFrame(0);
      transport.playing = true;
      transport.ended = false;
      this.schedulePlayback(this.generation);
    } else {
      if (transport.ended) {
        this.watch();
        return;
      }
      if (transport.playing) return;
      this.halt();
      transport.playing = true;
      this.phase = 'watching';
      // Captured frames play from the cursor; only an unfinished frontier extends the fight live.
      if (transport.position < this.watchFrames.length - 1) this.schedulePlayback(this.generation);
      else this.followLive();
    }
    this.publish();
  }

  pause(): void {
    if (this.exited || this.transport === null) return;
    this.halt();
    this.publish();
  }

  /** One frame back or forward. In Watch, a step forward from the newest frame plays one more tick. */
  step(delta: -1 | 1): void {
    const transport = this.transport;
    if (this.exited || transport === null) return;
    this.halt();
    const last = this.frames().length - 1;
    if (delta === 1 && this.mode === 'watch' && transport.position >= last) {
      if (!this.watchFinished) {
        this.stepping = true;
        this.host.presentLive();
        this.host.releaseClock('self');
      }
    } else {
      this.showFrame(Math.min(Math.max(transport.position + delta, 0), Math.max(last, 0)));
    }
    this.publish();
  }

  /** Shows frame `position`, paused. */
  seek(position: number): void {
    const transport = this.transport;
    if (this.exited || transport === null) return;
    this.halt();
    this.showFrame(Math.min(Math.max(Math.round(position), 0), Math.max(this.frames().length - 1, 0)));
    this.publish();
  }

  /** Plays Watch or Review again from the start. */
  replay(): void {
    if (this.exited || this.transport === null) return;
    if (this.mode === 'watch') {
      this.watch();
      return;
    }
    this.halt();
    this.showFrame(0);
    this.play();
  }

  setHelp(toggle: HelpToggle, on: boolean): void {
    if (this.exited || this.help[toggle] === on) return;
    this.help = Object.freeze({ ...this.help, [toggle]: on });
    saveHelpToggles(this.help);
    // The unit in progress has now been played with the ghost or the step markers.
    if (toggle === 'ghost' || toggle === 'drillStepMarkers') this.markAssisted(this.run);
    this.publish();
  }

  /**
   * Development builds only: records a take by playing. The situation is prepared as a drill's (the
   * example need not exist or pass), and the author plays it as a drill, with the judge in the
   * example's own bounded mode: verdicts show in `lastVerdict`, nothing is counted or stored. Every
   * input is kept as it reaches the engine. The recording ends with the attempt, or on
   * {@link stopRecording}; then the take is extracted and certified (`authoring.take`) and the
   * situation is prepared again. Leaving the recording any other way (a mode switch, a restart)
   * discards it.
   */
  record(variation = 0): void {
    if (!import.meta.env.DEV || this.authoring === undefined || this.exited) return;
    // The author's choice of world: its index in the lesson's variations.
    techVariation(this.lesson, variation);
    this.authored = NOTHING_AUTHORED;
    this.prepare('solo', (boundary) => this.beginRecording(boundary), {
      example: false,
      recording: true,
      world: variation,
    });
  }

  /** Ends the recording in progress here, as if its attempt had ended; see {@link record}. */
  stopRecording(): void {
    if (!import.meta.env.DEV || this.exited) return;
    const run = this.run;
    if (run?.kind === 'record' && this.recorder !== null) this.finishRecording(run);
  }

  /** Drops the recording in progress or the finished take, and prepares the situation again. */
  discardRecording(): void {
    if (!import.meta.env.DEV || this.authoring === undefined || this.exited) return;
    if (this.recorder === null && this.authored.state === 'idle') return;
    this.recorder = null;
    this.authored = NOTHING_AUTHORED;
    this.readyFor('solo', { example: false });
  }

  /** Leaves training. Safe at any point, including mid-preparation; later calls do nothing. */
  exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.generation += 1;
    this.cancelTimers();
    this.closeRun();
    this.endGuide();
    this.transport = null;
    this.unsubscribeHost();
    this.host.presentLive();
    this.host.leave();
    this.publish();
    this.listeners.clear();
  }

  private startIn(mode: 'solo' | 'guided'): void {
    if (this.exited) return;
    // `prepare` takes a new generation: anything older, a pending intent included, no longer runs.
    this.prepare(mode, (boundary) => {
      this.started = true;
      this.beginLive(mode, boundary);
    });
  }

  private readyIn(mode: 'solo' | 'guided'): void {
    if (this.exited) return;
    this.readyFor(mode);
  }

  /** Prepares `mode`'s ready state; `playedThrough` keeps Guided's handoff on it (see `GuidedView.playedThrough`). */
  private readyFor(mode: 'solo' | 'guided', steps?: PreparationSteps, playedThrough = false): void {
    this.started = false;
    this.prepare(
      mode,
      (boundary) => {
        this.boundary = boundary;
        this.anchorAtSeek(boundary);
        this.phase = 'ready';
        this.publish();
      },
      steps,
    );
    if (playedThrough) {
      this.guidedPlayedThrough = true;
      this.publish();
    }
  }

  private prepare(mode: TrainingMode, then: (boundary: SeekBoundary) => void, steps: PreparationSteps = {}): void {
    const generation = this.supersede(mode);
    this.enterWorld(this.worldFor(mode, steps));
    this.recording = steps.recording === true;
    this.phase = 'preparing';
    this.publish();
    const stale = (): boolean => generation !== this.generation;
    this.host.defer(() => {
      if (stale()) return;
      this.preparations = this.preparations.then(async () => {
        if (stale()) return;
        if (steps.example !== false && this.performance === null) {
          try {
            const performance = await this.host.performance(this.tech);
            if (stale()) return;
            this.performance = performance;
            this.trackAttempt += 1;
            // An earlier failure was transient: the example is there to watch again.
            this.exampleBroken = false;
          } catch (error) {
            if (stale()) return;
            // The example could not be performed: there is nothing to watch either.
            this.exampleBroken = true;
            this.fail(SETUP_FAILED, error);
            return;
          }
        }
        try {
          steps.rehearse?.();
          const boundary = await this.host.prepare(this.tech);
          if (stale()) return;
          then(boundary);
        } catch (error) {
          if (stale()) return;
          this.fail(SETUP_FAILED, error);
        }
      });
    });
  }

  /**
   * The world a preparation plays: the author's choice for a recording, the next in turn for Watch,
   * and a fresh pick for every Solo or Guided attempt, so the previous attempts never tell which.
   */
  private worldFor(mode: TrainingMode, steps: PreparationSteps): Tech {
    const worlds = variationsOf(this.lesson);
    if (worlds.length === 1) return worlds[0];
    if (steps.world !== undefined) return techVariation(this.lesson, steps.world);
    if (mode === 'watch') {
      const shown = this.watchNext;
      this.watchNext = (shown + 1) % worlds.length;
      return worlds[shown];
    }
    const picked = this.pickVariation(worlds.length);
    if (!Number.isInteger(picked) || picked < 0 || picked >= worlds.length) {
      throw new RangeError(`pickVariation returned ${picked} for ${worlds.length} variations`);
    }
    return worlds[picked];
  }

  /** Plays `world` from now: its example is performed afresh when it is another world. */
  private enterWorld(world: Tech): void {
    if (world === this.tech) return;
    this.tech = world;
    this.performance = null;
    this.performer = scriptedPerformer(exampleTake(world), world);
  }

  /** Ends whatever ran: a new generation, the clock held, learner input blocked and the live view shown. */
  private supersede(mode: TrainingMode): number {
    // A recording left any way but its own end or stop is discarded.
    if (import.meta.env.DEV && this.recorder !== null) {
      this.recorder = null;
      this.authored = NOTHING_AUTHORED;
    }
    this.recording = false;
    this.generation += 1;
    this.trackAttempt += 1;
    this.cancelTimers();
    this.closeRun();
    this.endGuide();
    this.divergence = null;
    this.mode = mode;
    this.boundary = null;
    this.transport = null;
    this.stepping = false;
    this.following = false;
    this.watchFinished = false;
    this.error = null;
    this.ending = null;
    this.guidedPlayedThrough = false;
    this.notes.clear();
    this.misses.clear();
    this.host.holdClock();
    this.host.setLearnerInput('blocked');
    this.host.presentLive();
    return this.generation;
  }

  /** A Solo or Guided attempt on the prepared situation, at the learner's own pace. */
  private beginLive(kind: 'solo' | 'guided', boundary: SeekBoundary): void {
    this.generation += 1;
    this.trackAttempt += 1;
    this.cancelTimers();
    this.boundary = null;
    this.run = this.newRun(kind, boundary);
    this.slip = null;
    this.ending = null;
    this.guidedPlayedThrough = false;
    if (kind === 'solo') this.soloFrames = [];
    this.guide =
      kind === 'guided'
        ? {
            hold: null,
            answered: null,
            wrong: null,
            done: false,
            skipped: null,
            told: null,
            order: null,
            stepMark: null,
            waiting: null,
          }
        : null;
    this.divergence = null;
    // A restart's note is said into the run it set up.
    this.notes.begin(boundary.sample.tick);
    this.misses.clear();
    this.anchorAtSeek(boundary);
    this.phase = 'live';
    this.markAssisted(this.run);
    this.host.presentLive();
    this.host.setLearnerInput('allowed');
    // Solo and Guided advance as the player's own play does: their auto-advance, or their stepping.
    this.host.releaseClock('player');
    this.publish();
  }

  /** The author's play from the prepared situation, every input kept as it reaches the engine. */
  private beginRecording(boundary: SeekBoundary): void {
    if (!import.meta.env.DEV) return;
    this.generation += 1;
    this.trackAttempt += 1;
    this.cancelTimers();
    this.boundary = null;
    const run = this.newRun('record', boundary);
    const recorder = this.authoring!.recorder();
    this.run = run;
    this.recorder = recorder;
    this.anchorAtSeek(boundary);
    this.phase = 'live';
    this.host.presentLive();
    this.host.setLearnerInput({
      decide: () => 'pass',
      // Before the advance it lands on: the judge's position is that advance's cycle.
      applied: (intent, beforeTick) => {
        if (this.run === run && this.recorder === recorder)
          recorder.applied(intent, beforeTick, run.judge.position, run.judge.spawns);
      },
    });
    this.host.releaseClock('player');
    this.publish();
  }

  /**
   * The recording is over: its take is extracted and certified by a quiet performance, then the
   * situation is prepared again, ready to drill or record anew.
   */
  private finishRecording(run: Run): void {
    if (!import.meta.env.DEV) return;
    const recording = this.recorder!.finish(run.judge.done);
    this.recorder = null;
    this.authored = { state: 'done', inputs: recording.inputs.length, take: null };
    const authoring = this.authoring!;
    // Certified in the world it was recorded in, whatever the next attempt picks.
    const recorded = this.tech;
    this.readyFor('solo', {
      example: false,
      rehearse: () => {
        this.authored = { ...this.authored, take: authoring.author(recorded, recording) };
      },
    });
  }

  private onRecordUpdate(run: Run, update: JudgeUpdate): void {
    if (!import.meta.env.DEV) return;
    const { decided } = update;
    if (decided !== null) {
      this.lastVerdict = decided.passed
        ? {
            passed: true,
            tick: decided.tick,
            sectionId: decided.sectionId,
            cycle: decided.cycle,
            evidence: null,
            reason: null,
          }
        : this.failed(decided);
    }
    if (update.done) this.finishRecording(run);
  }

  private beginWatch(boundary: SeekBoundary): void {
    this.generation += 1;
    this.trackAttempt += 1;
    this.anchorAtSeek(boundary);
    const run = this.newRun('watch', boundary);
    this.run = run;
    this.watchFrames = [];
    this.watchFinished = false;
    this.following = true;
    this.transport = { position: 0, playing: true, ended: false };
    this.phase = 'watching';
    this.host.feed(
      this.performer({
        sample: boundary.sample,
        position: run.judge.position,
        spawns: run.judge.spawns,
        nextTick: boundary.sample.tick + 1,
      }),
    );
    this.host.releaseClock('self');
    this.publish();
  }

  private newRun(kind: Run['kind'], boundary: SeekBoundary): Run {
    const seekTick = boundary.sample.tick;
    return {
      kind,
      generation: this.generation,
      // Solo and Guided always judge as practice: for a one-shot Tech that is the bounded judge.
      // A recording is judged as the example is, so its take covers the cycles the example plays.
      judge: new TechJudge(this.tech, seekTick, kind === 'solo' || kind === 'guided' ? 'practice' : 'bounded'),
      seekTick,
      lastTick: seekTick,
      update: null,
      starts: new Map(),
      anchored: false,
      assisted: false,
      final: false,
      assistedCycles: new Set(),
      reported: false,
      slips: new Map(),
      cycleReports: [],
      marks: [],
      stood: new Map(),
      told: null,
      waiting: null,
    };
  }

  /** Prepares the situation again and starts the next live attempt; `restarted` is said meanwhile and into it. */
  private rearm(restarted: string | null = null): void {
    const mode = this.mode === 'guided' ? 'guided' : 'solo';
    this.prepare(mode, (boundary) => this.beginLive(mode, boundary));
    if (restarted !== null) {
      // The run it was said in is over: the restart's word replaces whatever was showing or waiting.
      this.notes.announce({ kind: 'restarted', text: restarted });
      this.publish();
    }
  }

  private onHostEvent(event: HostEvent): void {
    const run = this.run;
    if (this.exited || run === null || run.generation !== this.generation) return;
    try {
      this.observe(run, event);
      // The tick the fight ended on: judged first, then the end, and published once.
      if (event.type === 'tick' && event.fightEnded && this.run === run) {
        this.observe(run, { type: 'fight-ended', tick: event.sample.tick });
      }
    } catch (error) {
      this.fail('This lesson stopped because of an internal error. Nothing more was counted.', error);
      return;
    }
    this.publish();
  }

  private observe(run: Run, event: HostEvent): void {
    // After a one-shot verdict the fight runs on until the re-arm; nothing more is judged.
    if (run.kind === 'solo' && this.phase !== 'live') return;
    // After Guided's attempt finished, likewise.
    if (run.kind === 'guided' && this.guide?.done !== false) return;
    if (run.kind === 'record' && this.recorder === null) return;
    let update: JudgeUpdate;
    if (event.type === 'tick') {
      this.notes.turn(event.sample.tick);
      this.misses.turn(event.sample.tick);
      const frame = run.kind === 'guided' || run.kind === 'record' ? null : this.host.captureFrame();
      // The cycle this sample belongs to was played with the ghost on.
      this.markAssisted(run);
      update = run.judge.observe(event.sample);
      run.lastTick = event.sample.tick;
      run.update = update;
      run.final = update.final;
      // Before the mode's own handling, so a miss on a read tick keeps where the learner stood for Review.
      if (run.kind === 'solo' || run.kind === 'watch') this.observeStepMarks(run, event.sample);
      if (run.kind === 'record') this.recorder!.observe(event.sample, update);
      if (run.kind !== 'watch') this.followWorld(update, event.sample);
      if (frame !== null) {
        const captured = { tick: event.sample.tick, frame, entry: run.judge.entry, diverged: this.divergence };
        if (run.kind === 'solo') {
          this.soloFrames.push(captured);
          if (this.soloFrames.length > REVIEW_FRAME_LIMIT) this.soloFrames.shift();
        } else {
          this.watchFrames.push({ ...captured, cue: this.cueOf(run) });
        }
      }
      // A cycle opened on this sample is played from here.
      this.markAssisted(run);
    } else {
      update = run.judge.fightEnded(event.tick);
      run.update = update;
      run.final = update.final;
    }
    if (update.opened) run.starts.set(spanKey(update.opened.sectionId, update.opened.cycle), update.opened.startTick);
    if (run.kind === 'solo') this.onSoloUpdate(run, update);
    else if (run.kind === 'guided') this.onGuidedUpdate(run, update, event);
    else if (run.kind === 'record') this.onRecordUpdate(run, update);
    else this.onWatchUpdate(run, update, event);
  }

  /**
   * The learner's own world against the example's: the ghost re-aligns at each cycle start, and the
   * Tech's comparability decides when the example stops matching and which start brings it back.
   */
  private followWorld(update: JudgeUpdate, sample: Sample): void {
    const { comparability } = this.tech;
    if (update.opened) {
      const { sectionId, cycle, startTick } = update.opened;
      this.anchor = this.alignmentAt(sectionId, cycle, startTick) ?? this.anchor;
      const world = this.worldContext();
      if (this.divergence !== null && (comparability?.realigns?.({ sectionId, cycle, sample, ...world }) ?? true)) {
        this.divergence = null;
      }
    }
    if (this.divergence === null) this.divergence = comparability?.diverged(sample, this.worldContext()) ?? null;
  }

  /** Which world is playing, for the Tech's shared binding code (guidance, comparability). */
  private worldContext(): WorldContext {
    return worldContextOf(this.tech);
  }

  /** The learner's cycle `cycle` of `sectionId`, starting on `learnerTick`, on the example's same cycle (or its last one). */
  private alignmentAt(sectionId: string, cycle: number, learnerTick: number): TrackAlignment | null {
    const cycles = this.performance?.cycles ?? [];
    const example: ExampleCycle | undefined =
      cycles.find((candidate) => candidate.sectionId === sectionId && candidate.cycle === cycle) ??
      lastOf(cycles, (candidate) => candidate.sectionId === sectionId);
    return example === undefined ? null : { learnerTick, exampleTick: example.startTick, sectionId, cycle };
  }

  /** Both worlds stand on the same seek tick of the same situation. */
  private anchorAtSeek(boundary: SeekBoundary): void {
    const tick = boundary.sample.tick;
    this.anchor = { learnerTick: tick, exampleTick: tick, sectionId: null, cycle: null };
  }

  /**
   * The step marker of the tell `sample` shows, if the run's beat there is a ground click with an aim;
   * and in a drill, where the player stands on the read tick of a tell already marked (for Review).
   * Presentation only: whatever the binding does here, the run itself goes on as before.
   */
  private observeStepMarks(run: Run, sample: Sample): void {
    const { tick } = sample;
    if (run.kind === 'solo') {
      const [x, y] = sample.state.playerPosition;
      for (const mark of run.marks) if (mark.readTick === tick) run.stood.set(mark.id, [x, y]);
    }
    const position = run.judge.position;
    if (position === null) return;
    try {
      const where = {
        sectionId: position.sectionId,
        cycle: position.cycle,
        offset: tick + 1 - position.startTick,
        tick,
      };
      const tell = this.tellOf(where, sample, run.judge.spawns, run.kind === 'solo' ? run.waiting : null);
      if (tell.unresolved !== null) return;
      // A drill asks on a tell what Guided would hold for there, never the example's input where the
      // learner's fight needs another, never before its moment in their fight, and never a click on
      // an NPC that cannot be clicked.
      if (run.kind === 'solo') {
        run.waiting = tell.waiting;
        if (tell.decided) run.told = { tick, prompt: tell.prompt };
      }
      const mark = this.stepMarkOf(tell.held, run.generation);
      if (mark !== null) run.marks = [...run.marks, mark];
    } catch {
      // A binding fault only costs this tell its marks.
    }
  }

  /**
   * The step marker of a beat's ground click with an aim; null for any other beat. The tile is the
   * one the click was held for (`BeatInput.aim.mark`, resolved with the hold on its tell): a tile
   * whose plain click the hold takes. Never searched for a second time here.
   */
  private stepMarkOf(beat: Beat | null, generation: number): StepMarkView | null {
    // The beat's one ground click with an aim, whatever else it holds for beside it.
    const mark = beat?.required.find((input) => input.aim !== undefined)?.aim?.mark ?? null;
    return mark === null ? null : { id: `${generation}:${mark.tellTick}`, ...mark, stood: null };
  }

  /** Where the example stood, for a ground click's marker (`ExampleTiles`). */
  private readonly exampleTiles: ExampleTiles = (beat, step, marksAt) => this.exampleTilesOf(beat, step, marksAt);

  /** The one decision about the tell `sample` shows (`resolveTell`), for Guided, a drill and Watch's markers alike. */
  private tellOf(
    where: { readonly sectionId: string; readonly cycle: number; readonly offset: number; readonly tick: number },
    sample: Sample,
    spawns: CycleSpawns,
    waiting: WaitingInputs | null,
    swaps?: CycleOrder['swaps'],
  ): Tell {
    return resolveTell({
      example: this.span(where.sectionId).example,
      where,
      sample,
      spawns,
      swaps,
      waiting,
      guidance: this.tech.guidance,
      world: this.worldContext(),
      tiles: this.exampleTiles,
      tips: this.lesson.tips,
    });
  }

  /**
   * Where the example stood on `beat`'s tell, and on the tick its marker shows (`marksAt`, as many
   * ticks on from its own tell; without one, the tile it clicked), from its performance: the example
   * cycle the learner's is aligned to. Null without a performance or a frame of that tick.
   */
  private exampleTilesOf(
    beat: Beat,
    step: BeatInput,
    marksAt: number | undefined,
  ): { from: Tile; landing: Tile } | null {
    const performance = this.performance;
    const aligned = this.alignmentAt(beat.sectionId, beat.cycle, beat.tick + 1 - beat.offset);
    if (performance === null || aligned === null) return null;
    const tell = aligned.exampleTick + beat.offset - 1;
    const tileOn = (tick: number) => performance.frames.find((frame) => frame.tick === tick)?.tile;
    const from = tileOn(tell);
    if (from === undefined) return null;
    const { input } = step;
    const landing =
      marksAt === undefined ? (input.kind === 'walk' ? input.to : from) : tileOn(tell + marksAt - beat.tick);
    return landing === undefined ? null : { from, landing };
  }

  /** What the view draws: by mode, when its step-marker toggle is on (see `TrainingSessionView.stepMarks`). */
  private stepMarksView(): readonly StepMarkView[] | null {
    if (this.recording) return null;
    const run = this.run;
    switch (this.mode) {
      case 'watch':
        return this.help.stepMarkers && run?.kind === 'watch' ? run.marks : null;
      case 'review':
        return this.help.stepMarkers && this.reviewable !== null ? this.reviewable.marks : null;
      case 'guided': {
        const mark = this.phase === 'holding' ? (this.guide?.stepMark ?? null) : null;
        return this.help.stepMarkers && mark !== null ? [mark] : null;
      }
      case 'solo':
        return this.help.drillStepMarkers && run?.kind === 'solo' ? run.marks : null;
    }
  }

  /** A help shown in a drill that makes its units assisted: the ghost, or the drill's step markers. */
  private assisting(): boolean {
    return this.help.ghost || this.help.drillStepMarkers;
  }

  /** Marks the run's unit in progress as assisted, while an assisting help is on in a drill and the unit is open. */
  private markAssisted(run: Run | null): void {
    if (!this.assisting() || run === null || run.kind !== 'solo' || !this.unitOpen(run)) return;
    if (!this.openEnded) {
      run.assisted = true;
      return;
    }
    const position = run.judge.position;
    if (position !== null) run.assistedCycles.add(spanKey(position.sectionId, position.cycle));
  }

  /**
   * Whether the run's current unit can still become assisted: until its result is final, it keeps the
   * status it had then. An open-ended cycle is final once decided; a one-shot attempt once the judge says
   * so (a failure, or the pass of its last cycle; an earlier section's pass can still be overturned).
   */
  private unitOpen(run: Run): boolean {
    if (run.judge.done) return false;
    return this.openEnded ? run.judge.position?.decided !== true : !run.final;
  }

  private unitAssisted(run: Run, sectionId: string, cycle: number): boolean {
    return this.openEnded ? run.assistedCycles.has(spanKey(sectionId, cycle)) : run.assisted;
  }

  private onGuidedUpdate(run: Run, update: JudgeUpdate, event: HostEvent): void {
    const guide = this.guide!;
    // The answer tick has landed: the learner's input is theirs again.
    if (guide.answered !== null) {
      guide.answered = null;
      this.host.setLearnerInput('allowed');
    }
    // A miss or a reminder is said, never held for: every later decision is held as before. The miss
    // wins a sample both fall on.
    if (update.slip !== null) this.say('miss', update.slip.reason, update.tick);
    else if (update.reminder !== null) this.say('reminder', update.reminder.advice, update.tick);
    const position = run.judge.position;
    if (update.done || event.type === 'fight-ended') {
      guide.done = true;
      const result = run.judge.done ? run.judge.result() : null;
      this.ending = result?.ending ?? null;
      if (this.ending !== null) this.fileEnding(this.receiptCount, 'guided', run.lastTick, this.ending);
      const early = this.ending === null ? (result?.endedEarly ?? null) : null;
      if (early === null) {
        // The run is over at its authored end (played through, or the boss dead): the next step is the
        // learner's to choose, so the fight is set up again and waits on Guided's ready state with the handoff.
        this.guidedPlayedThrough = true;
        // A whole fight rests on its ending, held; anything else is set up again to wait for the learner.
        if (this.restsAtEnd) this.holdAtEnd(run.generation);
        else this.scheduleRearm(run.generation, () => this.readyFor('guided', undefined, true));
      } else {
        // Ended before its authored end (a start that never came, the fight's end): set up again and
        // guided from the first decision, with one line saying why, from now until the new run is under way.
        const restarted = `${early} The fight is set up again from the start.`;
        this.notes.announce({ kind: 'restarted', text: restarted });
        this.scheduleRearm(run.generation, () => this.rearm(restarted));
      }
      return;
    }
    if (event.type !== 'tick' || position === null) return;
    const order = this.cycleOrder(guide, position.sectionId, position.cycle);
    const where = {
      sectionId: position.sectionId,
      cycle: position.cycle,
      offset: event.sample.tick + 1 - position.startTick,
      tick: event.sample.tick,
    };
    // Held only for what the beat asks of the learner as they stand; whether the example still
    // matches their world is the ghost's question, not this one.
    // A decision whose moment has not come in their fight waits, and is held with the tell it comes on.
    const tell = this.tellOf(where, event.sample, run.judge.spawns, guide.waiting, order.swaps);
    if (tell.unresolved !== null) {
      // The learner's fight did not produce the NPC the example clicks here: this decision cannot be held.
      const { spawned } = tell.unresolved.target;
      const produced = run.judge.spawns[spawned]?.length ?? 0;
      this.say(
        'unguided',
        `The example clicks ${this.exampleClick(tell.unresolved)} ${this.cycleWords(position)} here, but your fight has produced ${produced}, so Guided does not hold it.`,
        event.sample.tick,
      );
      return;
    }
    guide.waiting = tell.waiting;
    // A tell with nothing of the example's on it, on which what waits is still waiting: nothing to say.
    if (!tell.decided) return;
    guide.skipped = skippedView(where.tick, tell.skipped);
    guide.told = { tick: where.tick, prompt: tell.prompt };
    if (tell.unclickable !== null) {
      // A held clock cannot make an NPC clickable: the beat is not held on one the learner cannot click.
      const { input, why } = tell.unclickable;
      this.say(
        'unguided',
        `The example clicks ${this.exampleClick(input.authored.input)} ${this.cycleWords(position)} here, but ${unclickableText(why, clickedName(input.authored.input, this.tech))}, so Guided does not hold it.`,
        event.sample.tick,
      );
      return;
    }
    if (tell.held !== null) this.holdOn(tell.held);
  }

  /** Says a note from `tick`, for as long as it takes to read and never over one still being read (`Spoken`). */
  private say(kind: NoteView['kind'], text: string, tick: number): void {
    this.notes.say({ kind, text }, tick);
  }

  /**
   * The text of the lesson's tip for a miss of `check`, by the check's name; null when the check has
   * none, or when the miss's own reason declined it (`MissReason.untipped`): a tip is never shown
   * beside a miss it does not answer.
   */
  private tipFor(check: string | null, untipped?: true): string | null {
    return untipped === true ? null : (tipForCheck(this.lesson, check)?.text ?? null);
  }

  /** The judge's slip as the view has it: with the tip of the check that slipped, unless its reason declined it. */
  private slipView(slip: Slip): SlipView {
    const { tick, sectionId, cycle, name, reason } = slip;
    return { tick, sectionId, cycle, name, reason, tip: this.tipFor(name, slip.untipped) };
  }

  /** A failing verdict as the view has it, keeping the tip its miss is shown with ({@link missTip}). */
  private failed(failure: Extract<Verdict, { passed: false }>): VerdictView {
    this.missTip = this.tipFor(failure.evidence, failure.untipped);
    return failureView(failure);
  }

  /** A cycle in Guided's words: "of this cycle", or by the section's name ("in Cycle 2"). */
  private cycleWords(position: { readonly sectionId: string; readonly cycle: number }): string {
    const cycle = cycleName(this.sectionNames, position.sectionId, position.cycle);
    return cycle === null ? 'of this cycle' : `in ${cycle}`;
  }

  /** What an example input clicks, for Guided's words: "marker 2" for a cycle-produced NPC, else its id. */
  private exampleClick(input: AuthoredInput): string {
    if (input.kind !== 'spawned') return clickedName(input, this.tech);
    const { spawned, index } = input.target;
    return `${this.tech.spawns?.[spawned]?.name ?? spawned} ${index + 1}`;
  }

  /** The guided cycle's order: the same while the cycle lasts, the example's own in a new one. */
  private cycleOrder(guide: Guide, sectionId: string, cycle: number): NonNullable<Guide['order']> {
    if (guide.order?.sectionId !== sectionId || guide.order.cycle !== cycle) {
      guide.order = { sectionId, cycle, swaps: new Map() };
    }
    return guide.order;
  }

  /**
   * For drivers and contract tests: the inputs the current hold still waits for, in the order it
   * takes them, as the learner's fight has them (the binding's `instead` input, the learner's own
   * NPC of the cycle, an aimed ground click with its aim). Null when nothing is held. Read-only: an
   * answer is still the learner's intent, through the host.
   */
  getHeldInputs(): readonly BeatInput[] | null {
    const hold = this.phase === 'holding' ? (this.guide?.hold ?? null) : null;
    return hold === null ? null : hold.beat.required.slice(hold.next);
  }

  /** Holds the fight on `beat`'s tell sample until the learner answers it with the real control. */
  private holdOn(beat: Beat): void {
    const guide = this.guide!;
    const answer: BeatAnswer = { beat, staged: [], next: 0 };
    guide.hold = answer;
    guide.wrong = null;
    guide.stepMark = this.stepMarkOf(beat, this.generation);
    this.host.holdClock();
    this.setAudioSuspended(true);
    this.phase = 'holding';
    const generation = this.generation;
    this.host.setLearnerInput({ decide: (intent) => this.decide(generation, answer, intent) });
  }

  /** The gate's decision for one learner intent while Guided holds on (or has just answered) a beat. */
  private decide(generation: number, answer: BeatAnswer, intent: LearnerIntent): IntentDecision {
    const guide = this.guide;
    if (this.exited || generation !== this.generation || guide === null) return 'drop';
    if (guide.answered === answer) {
      // Until the answer lands, a repeat of it would undo it (a prayer clicked twice): ignored.
      return intent.kind !== 'other' && answer.staged.some((staged) => sameInput(staged, intent)) ? 'drop' : 'pass';
    }
    if (guide.hold !== answer) return 'drop';
    const { beat } = answer;
    const order = this.cycleOrder(guide, beat.sectionId, beat.cycle);
    const response = respond(answer, intent, {
      example: this.span(beat.sectionId).example,
      spawns: this.run?.judge.spawns ?? {},
      swaps: order.swaps,
    });
    if (response.kind === 'duplicate') return 'drop';
    if (response.kind === 'wrong') {
      guide.wrong = response.explanation;
      this.publish();
      return 'drop';
    }
    if (response.kind === 'decline') {
      // No click can be judged on this hold any more: let go of it rather than leave it unanswerable.
      // The click is the learner's own; the next decision is held as usual.
      guide.hold = null;
      guide.wrong = null;
      this.say(
        'unguided',
        `Guided cannot judge this step any more (${response.reason}), so your click stands as you made it.`,
        beat.tick,
      );
      this.phase = 'live';
      this.host.defer(() => {
        if (generation !== this.generation) return;
        this.host.setLearnerInput('allowed');
        this.setAudioSuspended(false);
        this.host.releaseClock('player');
      });
      this.publish();
      return 'pass';
    }
    // A step taken: the last explanation no longer applies, and the marker is the hold's as it now stands
    // (a run-orb click staged before an aimed click moves it: `respond`).
    guide.wrong = null;
    if (!response.complete) guide.stepMark = this.stepMarkOf(answer.beat, generation);
    if (response.complete) {
      guide.hold = null;
      guide.answered = answer;
      this.phase = 'live';
      // After the host has staged this intent: then the fight goes on to the answer tick.
      this.host.defer(() => {
        if (generation !== this.generation || this.guide?.answered !== answer) return;
        this.setAudioSuspended(false);
        this.host.releaseClock('player');
      });
    }
    this.publish();
    return 'accept';
  }

  /** Drops Guided's state, resuming fight audio if a hold had suspended it. */
  private endGuide(): void {
    this.guide = null;
    this.setAudioSuspended(false);
  }

  private setAudioSuspended(suspended: boolean): void {
    if (this.audioSuspended === suspended) return;
    this.audioSuspended = suspended;
    this.host.setFightAudioSuspended(suspended);
  }

  private onSoloUpdate(run: Run, update: JudgeUpdate): void {
    this.keepReports(run, update.closed);
    // Said as it happens; a closing cycle's report says the rest.
    // With the tip of the check that slipped, when it has one: the advice for it.
    const slip = update.slip === null ? null : this.slipView(update.slip);
    if (slip !== null) {
      keepSlip(run, slip);
      this.misses.say({ ...slip }, update.tick);
    }
    const closes = (key: { readonly sectionId: string; readonly cycle: number }) =>
      update.closed.some((closed) => closed.sectionId === key.sectionId && closed.cycle === key.cycle);
    if (slip !== null && !closes(slip)) this.slip = { ...slip };
    else if (this.slip !== null && closes(this.slip)) this.slip = null;
    // Advice, said once as it happens; it decides, counts and anchors nothing.
    if (update.reminder !== null) this.say('reminder', update.reminder.advice, update.tick);
    const { decided } = update;
    // Anchored before the closing cycles file their receipts, so a miss decided and closed on this
    // sample pairs with its own receipt.
    if (decided !== null && !decided.passed && (this.openEnded || !run.anchored)) this.anchorReview(run, decided);
    const filed = this.receiptCount;
    if (this.openEnded) {
      for (const closed of update.closed) {
        if (closed.verdict !== null) {
          this.countUnit(closed.verdict.passed, this.unitAssisted(run, closed.sectionId, closed.cycle));
          this.fileCycle(run, closed, this.units);
        } else {
          // Closed by the fight itself (a stop goes through `closeRun`): interrupted, no verdict.
          this.fileCycle(run, closed, null);
        }
        this.retireCycle(run, closed, update.tick);
      }
    }
    if (decided !== null && !decided.passed) {
      this.lastVerdict = this.failed(decided);
    } else if (decided !== null && this.openEnded) {
      this.lastVerdict = {
        passed: true,
        tick: decided.tick,
        sectionId: decided.sectionId,
        cycle: decided.cycle,
        evidence: null,
        reason: null,
      };
    }
    if (!update.done) return;
    if (!this.openEnded) {
      const { verdict } = run.judge.result();
      this.countUnit(verdict.passed, run.assisted);
      this.fileReceipt(
        run,
        {
          unit: this.units,
          mode: 'solo',
          outcome: verdict.passed ? 'clean' : 'miss',
          sectionId: null,
          cycle: null,
          tick: update.tick,
          assisted: run.assisted,
          evidence: verdict.passed ? null : verdict.evidence,
          reason: verdict.passed ? null : verdict.reason,
          tip: verdict.passed ? null : this.tipFor(verdict.evidence, verdict.untipped),
          slips: [...run.slips.values()].flat().slice(0, RECEIPT_SLIPS),
          reports: [...run.cycleReports],
        },
        null,
        verdict.passed ? null : verdict.sectionId,
      );
      if (!verdict.passed) this.lastVerdict = this.failed(verdict);
      else {
        this.lastVerdict = {
          passed: true,
          tick: verdict.tick,
          sectionId: null,
          cycle: null,
          evidence: null,
          reason: null,
        };
      }
    }
    const { ending, cycles } = run.judge.result();
    this.ending = ending ?? null;
    if (this.ending !== null) this.fileEnding(filed, 'solo', update.tick, this.ending);
    // Practice that ended before deciding a cycle says only the ending, not an earlier fight's verdict.
    if (this.ending !== null && this.openEnded && !cycles.some((cycle) => cycle.verdict !== null)) {
      this.lastVerdict = null;
    }
    // The fight runs on while the verdict shows; then the situation is applied again. A miss stays
    // said until then, and the wait is long enough to read it; a restart cuts it short.
    this.phase = 'verdict';
    const miss = this.lastVerdict !== null && !this.lastVerdict.passed ? this.lastVerdict : null;
    // What the miss shows: its reason and the tip of the check it was, the text the wait is timed by.
    const shown = miss === null ? null : { reason: miss.reason ?? '', tip: this.missTip };
    if (miss !== null && shown !== null && miss.sectionId !== null && miss.cycle !== null) {
      this.misses.announce({
        tick: miss.tick,
        sectionId: miss.sectionId,
        cycle: miss.cycle,
        name: miss.evidence ?? '',
        ...shown,
      });
    } else this.misses.clear();
    // A whole fight is a place to stop: its end rests there, held, until the learner restarts.
    if (this.restsAtEnd) {
      this.verdictWaitMs = null;
      this.holdAtEnd(run.generation);
      return;
    }
    this.verdictWaitMs = rearmDelayMs(shown);
    this.scheduleRearm(run.generation, undefined, this.verdictWaitMs);
  }

  /**
   * The settled cycles' reports: an open-ended drill shows its latest cycle, a one-shot attempt all of
   * its cycles; the previous unit's stay until this one settles a cycle. A new array only on a change.
   */
  private keepReports(run: Run, closed: readonly CycleResult[]): void {
    const settled = closed.flatMap(({ sectionId, cycle, report }) =>
      report === null ? [] : [{ sectionId, cycle, ...report }],
    );
    if (settled.length === 0) return;
    // Only a one-shot attempt's receipt lists every cycle; an open-ended cycle's has its own report.
    if (!this.openEnded) run.cycleReports.push(...settled);
    if (this.openEnded) this.reports = settled.slice(-1);
    else this.reports = run.reported ? [...this.reports, ...settled] : settled;
    run.reported = true;
  }

  /**
   * Holds the fight at a whole fight's end: the clock stopped and the learner's input blocked, until
   * they restart, change mode or exit (each of which sets the fight up afresh). Fight audio is not
   * suspended, as a Guided hold suspends it: this fight does not go on, so a sound already playing
   * (the death's) finishes, and no new one starts while no tick runs. An end the Tech names
   * (`ending`: the kill) is held after the usual verdict pause, so what ended the fight is seen; an
   * end by a miss is held at once, so the fight does not run on unjudged.
   */
  private holdAtEnd(generation: number): void {
    const hold = (): void => {
      if (this.exited || generation !== this.generation) return;
      this.host.holdClock();
      this.host.setLearnerInput('blocked');
    };
    if (this.ending === null) hold();
    else this.scheduleRearm(generation, hold);
  }

  /** Re-arms the situation after `delayMs`, unless something newer happened first. */
  private scheduleRearm(generation: number, then: () => void = () => this.rearm(), delayMs = REARM_DELAY_MS): void {
    const cancel = this.host.setTimer(delayMs, () => {
      this.timers.delete(cancel);
      if (generation !== this.generation) return;
      this.host.defer(() => {
        if (generation === this.generation) then();
      });
    });
    this.timers.add(cancel);
  }

  private onWatchUpdate(run: Run, update: JudgeUpdate, event: HostEvent): void {
    const transport = this.transport!;
    const frontier = Math.max(0, this.watchFrames.length - 1);
    // A tick still in flight after a pause or scrub does not move what is shown.
    if (this.following || this.stepping) transport.position = frontier;
    if (update.done || event.type === 'fight-ended') {
      this.host.holdClock();
      this.stepping = false;
      this.following = false;
      this.watchFinished = true;
      transport.playing = false;
      transport.ended = transport.position >= frontier;
      this.phase = 'paused';
      // A preview loops: no ending to hand over, the demonstration again after a moment.
      if (this.preview) {
        const { generation } = this;
        const cancel = this.host.setTimer(PREVIEW_HOLD_MS, () => {
          this.timers.delete(cancel);
          if (generation !== this.generation) return;
          this.host.defer(() => {
            if (generation === this.generation) this.watch();
          });
        });
        this.timers.add(cancel);
      }
      return;
    }
    if (event.type === 'tick') {
      this.host.feed(
        this.performer({
          sample: event.sample,
          position: run.judge.position,
          spawns: run.judge.spawns,
          nextTick: event.sample.tick + 1,
        }),
      );
    }
    if (this.stepping) {
      this.stepping = false;
      this.host.holdClock();
    }
  }

  /**
   * Drops the run. A live open-ended Solo run is stopped first, so the cycles it already decided
   * count once, as they would have when they closed; an undecided cycle is interrupted, not scored.
   * A one-shot attempt counts only when it finishes, so stopping one scores nothing.
   */
  private closeRun(): void {
    const run = this.run;
    this.run = null;
    if (run === null || run.kind !== 'solo' || !this.openEnded || run.judge.done) return;
    const { closed: stopped } = run.judge.stop();
    this.keepReports(run, stopped);
    for (const closed of stopped) {
      // An undecided cycle the learner left settles nothing.
      if (closed.verdict !== null) {
        this.countUnit(closed.verdict.passed, this.unitAssisted(run, closed.sectionId, closed.cycle));
        this.fileCycle(run, closed, this.units);
      }
    }
  }

  /** One judged Solo unit: in the session's recent results either way, stored only when unassisted. */
  private countUnit(passed: boolean, assisted: boolean): void {
    this.units += 1;
    this.recent.push(assisted ? { id: this.units, passed, assisted: true } : { id: this.units, passed });
    if (this.recent.length > RECENT_RESULTS) this.recent.shift();
    if (assisted) return;
    this.progress = recordSoloVerdict({ techId: this.tech.id, goalVersion: this.tech.goalVersion, passed });
  }

  /**
   * An open-ended drill runs for as long as the learner practices, so what the run kept for a cycle
   * goes once its receipt is filed: its start, its slips, whether it was assisted, and the markers
   * whose landing has been read by `tick` (with where the learner stood on them). Nothing reads them
   * again: the receipt has its own slips and report, and Review of a miss in it took its own copy of
   * the frames and markers when the miss was decided (`anchorReview`).
   */
  private retireCycle(run: Run, closed: CycleResult, tick: number): void {
    const key = spanKey(closed.sectionId, closed.cycle);
    run.starts.delete(key);
    run.slips.delete(key);
    run.assistedCycles.delete(key);
    const read = run.marks.filter((mark) => mark.readTick < tick);
    if (read.length === 0) return;
    for (const mark of read) run.stood.delete(mark.id);
    run.marks = run.marks.filter((mark) => mark.readTick >= tick);
  }

  /** Files an open-ended cycle's receipt: a counted unit (`unit`), or one the fight interrupted (null). */
  private fileCycle(run: Run, closed: CycleResult, unit: number | null): void {
    const { sectionId, cycle, verdict } = closed;
    const key = spanKey(sectionId, cycle);
    this.fileReceipt(run, {
      unit,
      mode: 'solo',
      outcome: verdict === null ? 'interrupted' : verdict.passed ? 'clean' : 'miss',
      sectionId,
      cycle,
      tick: run.lastTick,
      assisted: unit !== null && this.unitAssisted(run, sectionId, cycle),
      evidence: verdict === null || verdict.passed ? null : verdict.evidence,
      reason: verdict === null || verdict.passed ? null : verdict.reason,
      tip: verdict === null || verdict.passed ? null : this.tipFor(verdict.evidence, verdict.untipped),
      slips: [...(run.slips.get(key) ?? [])],
      reports: closed.report === null ? [] : [{ sectionId, cycle, ...closed.report }],
    });
  }

  /** Adds a receipt, pairing a miss with Review's anchor when it is that miss. */
  private fileReceipt(
    run: Run | null,
    entry: Omit<ResultReceipt, 'id' | 'techId' | 'ending' | 'practice'>,
    ending = null as string | null,
    /** The section a miss's verdict failed in, where the receipt itself names none (a one-shot attempt's). */
    evidenceSection: string | null = entry.sectionId,
  ): void {
    this.receiptCount += 1;
    // What a miss missed, from what it settled with: its verdict's evidence first, then its reports.
    const practice =
      entry.outcome === 'miss'
        ? practiceRefsFor(this.practiceRefs, this.lesson.id, {
            evidence: entry.evidence,
            section: evidenceSection,
            reports: entry.reports,
          })
        : [];
    const receipt: ResultReceipt = deepFreeze({
      id: this.receiptCount,
      techId: this.lesson.id,
      ...entry,
      ending,
      practice,
    });
    const reviewable = this.reviewable;
    if (
      run !== null &&
      receipt.outcome === 'miss' &&
      reviewable !== null &&
      reviewable.receiptId === null &&
      reviewable.generation === run.generation &&
      (reviewable.key === null || reviewable.key === spanKey(receipt.sectionId ?? '', receipt.cycle ?? 0))
    ) {
      reviewable.receiptId = receipt.id;
    }
    this.receipts = Object.freeze([...this.receipts, receipt].slice(-RECEIPT_LIMIT));
  }

  /**
   * The ending that stopped a run: on the last receipt filed since there were `filed` (the unit it
   * stopped), else as a receipt of its own, with no result.
   */
  private fileEnding(filed: number, mode: 'solo' | 'guided', tick: number, ending: string): void {
    const last = this.receiptCount > filed ? this.receipts.at(-1) : undefined;
    if (last !== undefined) {
      this.receipts = Object.freeze([...this.receipts.slice(0, -1), deepFreeze({ ...last, ending })]);
      return;
    }
    this.fileReceipt(
      null,
      {
        unit: null,
        mode,
        outcome: null,
        sectionId: null,
        cycle: null,
        tick,
        assisted: false,
        evidence: null,
        reason: null,
        tip: null,
        slips: [],
        reports: [],
      },
      ending,
    );
  }

  private anchorReview(run: Run, failure: Failure): void {
    run.anchored = true;
    const from = run.starts.get(spanKey(failure.sectionId, failure.cycle)) ?? run.seekTick + 1;
    const { tick, sectionId, cycle, evidence, reason } = failure;
    this.reviewable = {
      anchor: { tick, sectionId, cycle, evidence, reason },
      generation: run.generation,
      key: this.openEnded ? spanKey(sectionId, cycle) : null,
      receiptId: null,
      frames: this.soloFrames.filter((captured) => captured.tick >= from && captured.tick <= tick),
      alignment: this.alignmentAt(sectionId, cycle, from) ?? this.anchor,
      world: this.tech,
      performance: this.performance,
      marks: run.marks
        .filter((mark) => mark.tellTick >= from && mark.tellTick <= tick)
        .map((mark) => ({ ...mark, stood: run.stood.get(mark.id) ?? null })),
    };
  }

  private fail(message: string, error: unknown): void {
    // The judge may be what failed: the run is dropped unjudged, nothing more is counted.
    this.run = null;
    this.supersede(this.mode);
    this.phase = 'error';
    this.error = { message, detail: error instanceof Error ? error.message : String(error) };
    this.publish();
  }

  /** Stops playback where it is. */
  private halt(): void {
    const transport = this.transport;
    if (transport === null) return;
    transport.playing = false;
    this.cancelTimers();
    if (this.mode === 'watch') {
      if (this.following || this.stepping) this.host.holdClock();
      this.following = false;
      this.stepping = false;
      this.phase = 'paused';
    }
  }

  private frames(): readonly Captured<Frame>[] {
    return this.mode === 'review' ? (this.reviewable?.frames ?? []) : this.watchFrames;
  }

  /**
   * Moves the cursor to frame `index` and shows it. In Watch the frontier (the newest frame) is the
   * live fight itself, and the cursor is at the end only once the demonstration has finished there.
   */
  private showFrame(index: number): void {
    const transport = this.transport!;
    const frames = this.frames();
    transport.position = index;
    if (frames.length === 0) return;
    const last = index === frames.length - 1;
    if (this.mode === 'watch') {
      transport.ended = last && this.watchFinished;
      if (last) this.host.presentLive();
      else this.host.presentFrame(frames[index].frame);
      return;
    }
    transport.ended = last;
    this.host.presentFrame(frames[index].frame);
  }

  /** Watch plays on from the frontier: the live fight, the clock running, the cursor following it. */
  private followLive(): void {
    const transport = this.transport!;
    transport.position = Math.max(0, this.watchFrames.length - 1);
    this.host.presentLive();
    this.following = true;
    this.host.releaseClock('self');
  }

  private schedulePlayback(generation: number): void {
    const cancel = this.host.setTimer(OSRS_TICK_MS, () => {
      this.timers.delete(cancel);
      const transport = this.transport;
      if (generation !== this.generation || transport === null || !transport.playing) return;
      const last = this.frames().length - 1;
      if (transport.position < last) this.showFrame(transport.position + 1);
      if (transport.position < last) {
        this.schedulePlayback(generation);
      } else if (this.mode === 'watch' && !this.watchFinished) {
        this.followLive();
      } else {
        transport.playing = false;
        transport.ended = true;
        if (this.mode === 'watch') this.phase = 'paused';
      }
      this.publish();
    });
    this.timers.add(cancel);
  }

  private cancelTimers(): void {
    for (const cancel of this.timers) cancel();
    this.timers.clear();
  }

  private publish(): void {
    this.snapshot = deepFreeze(this.build());
    this.refreshTrack();
    for (const listener of [...this.listeners]) listener();
  }

  /** The example track: a new object only when something in it changed. */
  private refreshTrack(): void {
    const performance = this.performance;
    if (performance === null) {
      this.track = null;
      this.trackKey = '';
      return;
    }
    const reason = this.shownDivergence();
    const alignment = this.mode === 'review' ? (this.reviewable?.alignment ?? this.anchor) : this.anchor;
    // The help toggles stand while a take is recorded, but the old example shows nothing of itself.
    const ghost =
      !this.recording && this.help.ghost && (this.mode === 'solo' || this.mode === 'guided' || this.mode === 'review');
    const pointer = !this.recording && this.help.pointer && this.mode === 'watch';
    const key = canonicalJson({ attempt: this.trackAttempt, alignment, reason, ghost, pointer });
    if (this.track !== null && key === this.trackKey) return;
    if (this.cues?.performance !== performance) {
      this.cues = { performance, cues: pointerCues(this.tech, performance, this.builtOn) };
    }
    this.trackKey = key;
    this.track = Object.freeze({
      attempt: this.trackAttempt,
      frames: performance.frames,
      cues: this.cues.cues,
      alignment,
      leadTicks: GHOST_LEAD_TICKS,
      comparable: reason === null,
      reason,
      ghost,
      pointer,
    });
  }

  /** Why the example does not match what is shown: the live run's world, or Review's frame. Watch shows the example itself. */
  private shownDivergence(): string | null {
    if (this.mode === 'watch') return null;
    if (this.mode === 'review') {
      const shown = this.transport === null ? undefined : this.reviewable?.frames[this.transport.position];
      return shown?.diverged ?? null;
    }
    return this.divergence;
  }

  private build(): TrainingSessionView {
    const { tech } = this;
    const run = this.run;
    const transport = this.transport;
    const frames = this.frames();
    const shown = transport === null ? undefined : frames[transport.position];
    // Watch shows the demonstration as it stood on the frame displayed; otherwise the live judge.
    const shownCue = this.mode === 'watch' && shown !== undefined ? this.watchFrames[transport!.position].cue : null;
    const live =
      run !== null &&
      run.update?.done !== true &&
      (this.phase === 'live' || this.phase === 'holding' || run.kind === 'watch');
    const judging = shownCue !== null ? shownCue.spanId !== null : live;
    const position = shownCue !== null ? shownCue.position : live ? run!.judge.position : null;
    const spanId =
      shownCue !== null ? shownCue.spanId : (position?.sectionId ?? (live ? this.waitingSpanId(run!) : null));
    const atTick = shownCue !== null ? shown!.tick : (run?.lastTick ?? 0);
    const span = spanId === null ? null : this.span(spanId);

    let cycle: CycleView | null = null;
    let prompt: PromptView | null = null;
    if (position !== null && span !== null) {
      const offset = atTick - position.startTick;
      const beats = beatsOf(span.example);
      cycle = {
        sectionId: position.sectionId,
        number: position.cycle,
        offset,
        length: span.length,
        beats,
        repeating: span.repeating,
        decided: position.decided,
      };
      const next = upcoming(beats, offset);
      // Before its tell, a drill says only what every world would: the fight shows which one is playing.
      const told =
        next === null ||
        next.now ||
        this.variationShown() ||
        variationsOf(this.lesson).every((world) =>
          samePrompt(upcoming(spanBeats(world, position.sectionId), offset), next),
        );
      prompt = told ? next : null;
      // On a tell the learner's own fight was read on (Guided's hold, a drill's tell), what it asks
      // there: nothing the binding declined, and its own input where the example's is not the answer.
      const said = this.guide?.told ?? (run?.kind === 'solo' && live ? run.told : null);
      if (said?.tick === atTick) {
        // Asked on this tell (a decision that waited comes on a tell the example marks nothing on).
        if (said.prompt !== null) prompt = { text: said.prompt, offset: offset + 1, now: true };
        else if (prompt?.now) prompt = null;
      }
    } else if (span !== null || this.phase === 'ready') {
      // Waiting for a start: the first beat is coming, none is on this sample. A drill names it only
      // when every world would, so the prompt never tells which world was picked.
      const waitingId = spanId ?? this.firstSpanId();
      const first = firstBeat(this.tech, waitingId);
      const told =
        this.variationShown() ||
        variationsOf(this.lesson).every((world) => sameBeat(firstBeat(world, waitingId), first));
      prompt = first === undefined || !told ? null : { text: first.prompt, offset: first.offset, now: false };
    }

    const transportView: TransportView | null =
      transport === null
        ? null
        : {
            position: transport.position,
            captured: frames.length,
            length:
              this.mode === 'watch' ? Math.max(this.performance?.frames.length ?? 0, frames.length) : frames.length,
            playing: transport.playing,
            ended: transport.ended,
          };
    const summarySpan = spanId === null || spanId === 'entry' ? null : this.span(spanId);

    return {
      techId: tech.id,
      title: tech.title,
      summary: summarySpan?.summary ?? tech.sections[0].summary ?? null,
      mode: this.mode,
      phase: this.phase,
      actions: {
        start: !this.exited && this.phase === 'ready',
        restart: !this.exited && (this.mode === 'solo' || this.mode === 'guided'),
        solo: !this.exited,
        guided: !this.exited,
        watch: !this.exited && !this.exampleBroken,
        review: !this.exited && this.reviewable !== null,
        exit: !this.exited,
      },
      prompt,
      lastVerdict: this.lastVerdict,
      ending: this.ending,
      preview: this.preview,
      stepMarks: this.stepMarksView(),
      slip: this.mode === 'solo' && this.run?.kind === 'solo' && this.phase === 'live' ? this.slip : null,
      note: this.notes.line,
      missed: run?.kind === 'solo' && (live || this.phase === 'verdict') ? this.misses.line : null,
      verdictWaitMs: this.mode === 'solo' && this.phase === 'verdict' ? this.verdictWaitMs : null,
      awaitsRestart:
        this.restsAtEnd &&
        ((this.mode === 'solo' && this.phase === 'verdict') ||
          (this.mode === 'guided' && this.guide?.done === true && this.guidedPlayedThrough)),
      reports: this.reports,
      stats: {
        unit: judgedUnit(tech),
        attempts: this.progress?.attempts ?? 0,
        cleanPasses: this.progress?.successes ?? 0,
      },
      recent: [...this.recent],
      receipts: this.receipts,
      reviewableReceipt: this.reviewableReceipt(),
      cycle,
      waitingFor: judging && position === null && span !== null ? span.startName : null,
      // A displayed frame shows its own; only the live fight reads the judge.
      entry: shown !== undefined ? shown.entry : tech.entry ? (run?.judge.entry ?? 'finding') : null,
      review: this.reviewable?.anchor ?? null,
      transport: transportView,
      help: this.help,
      error: this.error,
      tick: shown?.tick ?? run?.lastTick ?? null,
      guided:
        this.mode === 'guided'
          ? { ...guidedView(this.guide, this.lesson), playedThrough: this.guidedPlayedThrough }
          : null,
      outOfSync: (() => {
        const reason = this.shownDivergence();
        return reason === null ? null : { reason };
      })(),
      assisted: this.mode === 'solo' && !this.recording && this.shownAssisted(run),
      tickMs: OSRS_TICK_MS,
      authoring: this.authoringView(),
      variation: this.variationShown() ? this.variationView() : null,
      sectionNames: this.sectionNames,
    };
  }

  /** Watch says which world it shows, Review which was played, a recording which it records; a drill never says. */
  private variationShown(): boolean {
    return this.mode === 'watch' || this.mode === 'review' || this.recording;
  }

  private variationView(): VariationView | null {
    const name = variationName(this.tech);
    const count = this.lesson.variations?.length ?? 0;
    return name === null ? null : { name, index: this.tech.variation ?? 0, count };
  }

  private authoringView(): AuthoringView | null {
    if (!import.meta.env.DEV || this.authoring === undefined) return null;
    const { recorder, authored } = this;
    // The worlds an author can record, by name, in the order `record` takes them.
    const variations = (this.lesson.variations ?? []).map((variation) => variation.name);
    if (recorder !== null) return { state: 'recording', inputs: recorder.count, take: null, variations };
    return { state: authored.state, inputs: authored.inputs, take: authored.take, variations };
  }

  /** The current unit as it will be stored: marked, or still open with the ghost on; before a run, the ghost. */
  private shownAssisted(run: Run | null): boolean {
    if (run?.kind !== 'solo') return this.assisting();
    return this.currentUnitAssisted(run) || (this.assisting() && this.unitOpen(run));
  }

  private currentUnitAssisted(run: Run): boolean {
    if (!this.openEnded) return run.assisted;
    const position = run.judge.position;
    return position !== null && run.assistedCycles.has(spanKey(position.sectionId, position.cycle));
  }

  /** The demonstration's cue after the sample just observed. */
  private cueOf(run: Run): Cue {
    if (run.judge.done) return { position: null, spanId: null };
    const position = run.judge.position;
    return { position, spanId: position?.sectionId ?? this.waitingSpanId(run) };
  }

  /** The span a judge with no open cycle waits in. */
  private waitingSpanId(run: Run): string {
    if (run.judge.entry === 'finding') return 'entry';
    return run.update?.sectionId ?? this.firstSpanId();
  }

  private firstSpanId(): string {
    return this.tech.entry ? 'entry' : this.tech.sections[0].id;
  }

  private span(id: string): Span {
    const { entry, sections } = this.tech;
    if (id === 'entry' && entry !== undefined) {
      return {
        example: entry.example,
        length: entry.corroborate.window[1],
        repeating: true,
        summary: null,
        startName: entry.acquire.name,
      };
    }
    const section = sections.find((candidate) => candidate.id === id) ?? sections[0];
    return {
      example: section.example,
      length: section.goal.within,
      repeating: section.until !== undefined || (section.count ?? 1) > 1,
      summary: section.summary ?? null,
      startName: section.start.name,
    };
  }
}

/** Optional steps of a preparation: the example's pre-roll (on unless `example: false`), and a quiet rehearsal first. */
interface PreparationSteps {
  readonly example?: boolean;
  /** The world to prepare, by index; absent, the mode's own choice (see `worldFor`). */
  readonly world?: number;
  /** The situation is prepared for recording a take. */
  readonly recording?: true;
  /** Runs on the held engine before the situation is applied, as the example's pre-roll does. */
  readonly rehearse?: () => void;
}

function guidedView(guide: Guide | null, lesson: Tech): GuidedView {
  if (guide === null) return { state: 'between', hold: null, skipped: null };
  const answer = guide.hold;
  const state = answer !== null ? 'holding' : guide.done ? 'done' : 'between';
  const { skipped } = guide;
  if (answer === null) return { state, hold: null, skipped };
  const { beat } = answer;
  return {
    state,
    skipped,
    hold: {
      sectionId: beat.sectionId,
      cycle: beat.cycle,
      offset: beat.offset,
      tick: beat.tick,
      prompt: beatPrompt(beat),
      steps: beat.required.map((input, index) => ({ text: promptOf(input), done: index < answer.next })),
      wrong: guide.wrong,
      // By the example's own prompt for the decision, whatever the hold words it as; none where the
      // aim says the tip is not true of where the learner stands.
      tip: holdTip(lesson, beat.required[answer.next] ?? beat.required[0]),
    },
  };
}

/** The tip shown with the hold on `input`: its decision's; for an aimed ground click, where the tell found it true. */
function holdTip(lesson: Tech, input: BeatInput | undefined): string | null {
  if (input === undefined) return null;
  if (input.aim !== undefined) return input.aim.tip;
  return tipForDecision(lesson, input.authored.decision)?.text ?? null;
}

function skippedView(tick: number, skipped: readonly SkippedInput[]): SkippedBeatView | null {
  const [first] = skipped;
  if (first === undefined) return null;
  return {
    tick,
    prompt: skipped.map(({ input }) => promptOf(input)).join(' '),
    kind: first.applicability.kind,
    reason: first.applicability.reason,
  };
}

function spanKey(sectionId: string, cycle: number): string {
  return `${sectionId}:${cycle}`;
}

/** The beat on this sample's tell, or the next one after it. */
function upcoming(beats: readonly BeatView[], offset: number): PromptView | null {
  const next = beats.find((beat) => beat.offset >= offset + 1);
  return next === undefined ? null : { text: next.prompt, offset: next.offset, now: next.offset === offset + 1 };
}

/** The receipt id whose miss Review would play now: kept frames and a settled receipt, else null. */
function reviewableReceiptOf(
  reviewable: { readonly frames: readonly unknown[]; readonly receiptId: number | null } | null,
): number | null {
  return reviewable !== null && reviewable.frames.length > 0 ? reviewable.receiptId : null;
}

/** Keeps a cycle's slip for its receipt: each distinct one (name and reason) once, at most {@link RECEIPT_SLIPS}. */
function keepSlip(run: Run, slip: SlipView): void {
  const key = spanKey(slip.sectionId, slip.cycle);
  const kept = run.slips.get(key) ?? [];
  if (kept.length >= RECEIPT_SLIPS || kept.some((other) => other.name === slip.name && other.reason === slip.reason))
    return;
  kept.push({ ...slip });
  run.slips.set(key, kept);
}

function failureView(failure: Extract<Verdict, { passed: false }>): VerdictView {
  return {
    passed: false,
    tick: failure.tick,
    sectionId: failure.sectionId,
    cycle: failure.cycle,
    evidence: failure.evidence,
    reason: failure.reason,
  };
}

/**
 * A uniform pick of one of `count` worlds from the platform's crypto source: unpredictable, and no engine randomness.
 * Draws are masked to the smallest power of two that covers `count` and redrawn when out of range, because a modulo
 * of the raw value would favor the low indices.
 */
export function randomVariation(count: number): number {
  if (!Number.isInteger(count) || count < 1)
    throw new RangeError(`randomVariation needs a positive count, got ${count}`);
  if (count === 1) return 0;
  const mask = 2 ** Math.ceil(Math.log2(count)) - 1;
  const draw = new Uint32Array(1);
  for (;;) {
    const value = crypto.getRandomValues(draw)[0] & mask;
    if (value < count) return value;
  }
}

/** The first decision beat a world's span asks for, if any. */
function spanBeats(world: Tech, spanId: string): readonly BeatView[] {
  const example = spanId === 'entry' ? world.entry?.example : world.sections.find((s) => s.id === spanId)?.example;
  return beatsOf(example ?? []);
}

function firstBeat(world: Tech, spanId: string): BeatView | undefined {
  return spanBeats(world, spanId)[0];
}

function samePrompt(a: PromptView | null, b: PromptView | null): boolean {
  return a?.text === b?.text && a?.offset === b?.offset && a?.now === b?.now;
}

function sameBeat(a: BeatView | undefined, b: BeatView | undefined): boolean {
  return a?.prompt === b?.prompt && a?.offset === b?.offset;
}
