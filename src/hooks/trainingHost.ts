import type { ReplayFrame } from '../core/ReplayRecorder';
import type { SimulationEngine } from '../core/SimulationEngine';
import { type SeekBoundary, TrainingDriver, type TrainingEngine } from '../training/driver';
import type { ClockPace, HostEvent, LearnerInputPolicy, LearnerIntent, TrainingHost } from '../training/host';
import type { TakeInput, Tech } from '../training/model';
import { type Performance, PerformanceCache } from '../training/performance';
import { tickBus } from '../tutorial/runtime/tickBus';

/**
 * What the live wiring (`useSimulationWiring`) lends training: the mounted engine's run, quietly
 * replaced and held. Every method acts on the engine mounted now.
 */
export interface TrainingRunSeam {
  /** The mounted engine, for reading the committed tick. */
  currentEngine(): SimulationEngine;
  /** Whether training holds the mounted engine's run (it claimed it and has not left). */
  ownsRun(): boolean;
  /**
   * The tile the live loop's next tick walks the player toward if nothing is clicked before it (its
   * click target), or null when there is none: what `Sample.walkTarget` is on a live tick.
   */
  walkTarget(): readonly [number, number] | null;
  /** Whether training holds `engine`'s run; nothing else may then write its setup or completion owner. */
  holds(engine: SimulationEngine): boolean;
  /**
   * Training takes the mounted engine's run, at once: the player's own setup there (completion
   * owner included) is captured to restore on leaving, and the run is recorded as training from
   * here. Call it after ending any tutorial and restoring the ordinary setup. Again for the same
   * engine, it keeps the first capture.
   */
  claim(): void;
  /** Runs a quiet pre-roll on the claimed engine: nothing is published, recorded or played. */
  preRoll<T>(run: (engine: TrainingEngine) => T): T;
  /**
   * Replaces the run quietly through `apply` (the driver's situation routine): pending inputs,
   * previews and playing sounds dropped, the seek's walk continued, a training display history
   * started at the boundary, and the live tick restarted from it. No attempt counter, no countdown.
   */
  prepare(apply: (engine: TrainingEngine) => SeekBoundary): SeekBoundary;
  /**
   * The training hold on the fight clock (the wiring's tutorial hold). Released at `self` pace, the
   * clock runs by itself whatever the player's auto-advance; at `player` pace it advances as their
   * normal play does. The player's setting is never changed.
   */
  setClockHeld(held: boolean, pace?: ClockPace): void;
  /**
   * How gameplay ingress treats the learner's input, before lag and previews: allowed, blocked
   * (dropped), or decided intent by intent by Guided's gate. Installing a gate (or blocking) drops
   * whatever the learner sent that has not landed yet.
   */
  setLearnerInput(policy: LearnerInputPolicy): void;
  /**
   * Suspends the fight's sounds (playing ones included) or lifts that; interface sounds and the
   * player's audio settings are untouched. Lifting it when it is not in force does nothing, and
   * `release` (so `leave`) lifts it.
   */
  setFightAudioSuspended(suspended: boolean): void;
  /** Applies take inputs before the next advance, by the driver's own rule. */
  feed(inputs: readonly TakeInput[]): void;
  /** The newest recorded display frame. */
  captureFrame(): ReplayFrame;
  /**
   * Ends training's hold on the run: on the engine it claimed, the player's own setup is restored
   * and a clean normal run starts; on another (the scene changed), only the hold is released.
   */
  leave(): void;
  /** Drops training's hold without touching the engine: the scene is about to replace it. */
  release(): void;
  /** Where the run's restart controls go while training holds it: the session's restart, or none. */
  setRestart(restart: (() => void) | null): void;
  /**
   * Whether a covering modal holds the fight (the wiring's `modalPaused`): its ticks have stopped, and
   * training holds still with it.
   */
  covered(): boolean;
  /** Calls `listener` with each change of {@link covered}; returns the unsubscribe. */
  subscribeCovered(listener: (covered: boolean) => void): () => void;
}

/** Sends one gameplay input's effect to the engine: through the input-lag buffer, or at once. */
export type DispatchInput = (apply: () => void) => void;

/**
 * Gameplay intent ingress, for every learner gameplay input: how to dispatch it, or null to drop it
 * before anything is previewed or sent. `intent` names the input in a take's shape (a ground click
 * is one `walk`, the host's own ctrl-click and attack-target handling folded in); only an installed
 * gate reads it, and a gate that listens (`LearnerInputGate.applied`) hears it as the dispatched
 * effect reaches the engine. `timing: 'immediate'` is for an input the client applies at once, never
 * lag-buffered (its own inventory swap). Panels, the camera and other non-gameplay interaction never
 * come here.
 */
export type LearnerIntentAdmission = (intent: () => LearnerIntent, timing?: 'immediate') => DispatchInput | null;

/**
 * How an intent Guided's gate accepted is dispatched: applied at once, never lag-buffered. The fight
 * is held while the gate accepts, so it lands before the next advance, in acceptance order.
 */
export const applyAcceptedIntent: DispatchInput = (apply) => apply();

/** What the session shows instead of the live fight while Watch or Review scrubs. */
export type TrainingFramePresenter = (frame: ReplayFrame | null) => void;

/** One cache per app: a performance is scoped to its frozen Tech, and refuses a failing example. */
const PERFORMANCES = new PerformanceCache();

/**
 * The app's {@link TrainingHost}: the live wiring through {@link TrainingRunSeam}, the renderer's
 * demo-display path through `present`, and the tick bus. One per session; `retire` cuts it off when
 * the session is replaced or the app unmounts, so a late call can never reach the next session's run.
 */
export class AppTrainingHost implements TrainingHost<ReplayFrame> {
  private retired = false;
  /** This host suspended the fight's audio and has not lifted it. */
  private audioSuspended = false;
  /** A covering modal holds the fight: timers are paused, deferred work and setups wait. */
  private covered: boolean;
  private readonly timers = new Set<HostTimer>();
  /** Deferred while covered, run in order once it lifts. */
  private deferred: (() => void)[] = [];
  /** Setups waiting for the cover to lift. */
  private uncoverWaiters: (() => void)[] = [];
  private readonly unsubscribeCovered: () => void;

  constructor(
    private readonly seam: TrainingRunSeam,
    private readonly present: TrainingFramePresenter,
    private readonly onLeave: () => void,
  ) {
    this.covered = seam.covered();
    this.unsubscribeCovered = seam.subscribeCovered((covered) => this.setCovered(covered));
  }

  /** No further effect on the app; `leave` then neither restores nor restarts. A suspension it made is lifted. */
  retire(): void {
    this.liftAudioSuspension();
    this.retired = true;
    this.dropHeldWork();
  }

  prepare(tech: Tech): Promise<SeekBoundary> {
    return this.uncovered().then(() => {
      this.assertLive();
      return this.seam.prepare((engine) => new TrainingDriver(engine).applySituation(tech));
    });
  }

  performance(tech: Tech): Promise<Performance> {
    return this.uncovered().then(() => {
      this.assertLive();
      return this.seam.preRoll((engine) => PERFORMANCES.get(engine, tech));
    });
  }

  subscribe(listener: (event: HostEvent) => void): () => void {
    // The live loop publishes each committed tick after recording and publishing it; a tick that
    // left the engine unable to advance (a death, the fight's end) is the fight ending too.
    return tickBus.subscribe((tick, events) => {
      // Another engine's ticks (the scene changing under the session) are not this run's.
      if (this.retired || !this.seam.ownsRun()) return;
      const engine = this.seam.currentEngine();
      if (engine.currentTick !== tick) return;
      const walk = this.seam.walkTarget();
      const sample = {
        tick,
        state: engine.getState(),
        events,
        walkHeld: engine.isWalkHeldNextTick(),
        walkTarget: walk === null ? null : ([walk[0], walk[1]] as const),
      };
      listener(engine.canAdvance() ? { type: 'tick', sample } : { type: 'tick', sample, fightEnded: true });
    });
  }

  holdClock(): void {
    if (!this.retired) this.seam.setClockHeld(true);
  }

  releaseClock(pace: ClockPace): void {
    if (!this.retired) this.seam.setClockHeld(false, pace);
  }

  feed(inputs: readonly TakeInput[]): void {
    if (!this.retired) this.seam.feed(inputs);
  }

  setLearnerInput(policy: LearnerInputPolicy): void {
    if (!this.retired) this.seam.setLearnerInput(policy);
  }

  setFightAudioSuspended(suspended: boolean): void {
    if (this.retired) return;
    if (!suspended) {
      // An unmatched resume (a hold that never suspended, or one already lifted) changes nothing.
      this.liftAudioSuspension();
      return;
    }
    if (this.audioSuspended) return;
    this.audioSuspended = true;
    this.seam.setFightAudioSuspended(true);
  }

  captureFrame(): ReplayFrame {
    return this.seam.captureFrame();
  }

  presentFrame(frame: ReplayFrame): void {
    if (!this.retired) this.present(frame);
  }

  presentLive(): void {
    if (!this.retired) this.present(null);
  }

  defer(task: () => void): void {
    // While a modal covers the fight, it waits for the cover to lift.
    if (this.covered) {
      this.deferred.push(task);
      return;
    }
    // After the whole tick callback (record, publish, subscribers, timing) has returned.
    queueMicrotask(task);
  }

  /** Wall time counts only while uncovered: a covered timer keeps its remaining delay. */
  setTimer(delayMs: number, task: () => void): () => void {
    const timer: HostTimer = { task, remainingMs: delayMs, startedAtMs: 0, id: null };
    this.timers.add(timer);
    if (!this.covered) this.runTimer(timer);
    return () => {
      if (timer.id !== null) clearTimeout(timer.id);
      this.timers.delete(timer);
    };
  }

  leave(): void {
    if (this.retired) return;
    this.liftAudioSuspension();
    this.retired = true;
    this.dropHeldWork();
    this.present(null);
    this.seam.leave();
    this.onLeave();
  }

  private liftAudioSuspension(): void {
    if (!this.audioSuspended) return;
    this.audioSuspended = false;
    this.seam.setFightAudioSuspended(false);
  }

  private assertLive(): void {
    if (this.retired) throw new Error('This training session has ended.');
  }

  /** Resolves at once while uncovered, else when the cover lifts. */
  private uncovered(): Promise<void> {
    if (!this.covered) return Promise.resolve();
    return new Promise((resolve) => this.uncoverWaiters.push(resolve));
  }

  private runTimer(timer: HostTimer): void {
    timer.startedAtMs = Date.now();
    timer.id = setTimeout(() => {
      timer.id = null;
      this.timers.delete(timer);
      timer.task();
    }, timer.remainingMs);
  }

  /** Pauses every timer where it is, or resumes them with what was left, then what was deferred. */
  private setCovered(covered: boolean): void {
    if (this.retired || covered === this.covered) return;
    this.covered = covered;
    if (covered) {
      const now = Date.now();
      for (const timer of this.timers) {
        if (timer.id === null) continue;
        clearTimeout(timer.id);
        timer.id = null;
        timer.remainingMs = Math.max(0, timer.remainingMs - (now - timer.startedAtMs));
      }
      return;
    }
    for (const timer of this.timers) this.runTimer(timer);
    const deferred = this.deferred;
    const waiters = this.uncoverWaiters;
    this.deferred = [];
    this.uncoverWaiters = [];
    for (const task of deferred) queueMicrotask(task);
    for (const resolve of waiters) resolve();
  }

  /** A retired host runs nothing it was holding. A setup still waiting is released to find it retired. */
  private dropHeldWork(): void {
    this.unsubscribeCovered();
    for (const timer of this.timers) if (timer.id !== null) clearTimeout(timer.id);
    this.timers.clear();
    this.deferred = [];
    const waiters = this.uncoverWaiters;
    this.uncoverWaiters = [];
    for (const resolve of waiters) resolve();
  }
}

/** One of the host's timers: running (`id`) or paused under a cover with `remainingMs` left. */
interface HostTimer {
  readonly task: () => void;
  remainingMs: number;
  startedAtMs: number;
  id: ReturnType<typeof setTimeout> | null;
}
