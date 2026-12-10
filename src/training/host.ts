import type { SeekBoundary } from './driver';
import type { Sample, TakeInput, Tech } from './model';
import type { Performance } from './performance';

/**
 * One gameplay intent of the learner's, as the host's ingress sees it, before input lag and the
 * optimistic previews: a ground click (`walk`, to the clicked tile), one of the player's own actions,
 * both in the take's shape (a world click made with Ctrl held carries `ctrl`), or any other gameplay
 * intent (`other`, named by its engine action type), which never matches a take input. Opening a
 * panel, moving the camera and other non-gameplay interaction are not intents: they never reach a
 * policy and are never blocked.
 */
export type LearnerIntent = TakeInput | { readonly kind: 'other'; readonly type: string };

/**
 * A gate's answer for one intent:
 * - `pass`: handled as if input were allowed (lag, previews and all).
 * - `drop`: discarded, with no preview and no effect on the fight; the session explains it if it should.
 * - `accept`: staged for the next tick, in the order accepted: applied before the next advance as the
 *   player's own input, never lag-buffered, previewed as an applied input would be. The session
 *   releases the clock itself once the beat is complete.
 */
export type IntentDecision = 'pass' | 'drop' | 'accept';

/**
 * Decides each learner gameplay intent while it is installed (Guided's hold on a beat and its answer
 * tick; recording a take).
 */
export interface LearnerInputGate {
  decide(intent: LearnerIntent): IntentDecision;
  /**
   * Told of each intent this gate passed or accepted as it reaches the engine: applied before
   * advancing `beforeTick` (after input lag), in application order. Called just before the intent is
   * applied, so a step the application itself makes comes after.
   */
  applied?(intent: LearnerIntent, beforeTick: number): void;
}

/**
 * Whether the learner's own clicks and keys reach the engine: all of them, none, or as a gate decides
 * each. Installing a gate drops every learner intent still in flight (sent but not yet applied, such
 * as one in the input-lag buffer): nothing sent before a hold may land on the tick that answers it.
 */
export type LearnerInputPolicy = 'allowed' | 'blocked' | LearnerInputGate;

/**
 * How a released clock advances. `self`: it runs by itself, as playing and stepping the
 * demonstration need, whatever the player's auto-advance. `player`: as the player's normal play
 * does, automatically with auto-advance on, by their own manual stepping with it off.
 */
export type ClockPace = 'self' | 'player';

/** What the mounted fight reports to the session. */
export type HostEvent =
  /**
   * A committed tick of the live fight. The sample is a view of the current tick: read it during the
   * call only. `fightEnded`: the engine cannot advance past this tick (a death or the fight's end), so
   * one event carries both and the session publishes once for it.
   */
  | { readonly type: 'tick'; readonly sample: Sample; readonly fightEnded?: true }
  /** The engine stopped advancing (a death or the fight's end) after committing `tick`, with no new tick. */
  | { readonly type: 'fight-ended'; readonly tick: number };

/**
 * Everything a {@link TrainingSession} does to the outside world goes through this interface: the
 * app implements it over the mounted engine and renderer, and tests fake it. The session never
 * touches the engine, the DOM or a clock directly.
 *
 * `Frame` is whatever the host can show again later (a captured display state, an index into its
 * own history); the session only stores and hands back what `captureFrame` returned.
 *
 * Contract for implementers:
 * - The session holds the fight clock before every `prepare` and `performance` call and never calls
 *   either while another is in flight.
 * - `prepare` and `performance` are quiet: no host events, frames, sounds, recording or published
 *   fight results while they run, and both leave the engine on the situation's last seek tick.
 * - Host events are delivered only while the clock runs, one per committed tick, in tick order, and
 *   never re-entrantly from inside a session call.
 */
export interface TrainingHost<Frame = unknown> {
  /**
   * Applies the Tech's situation on the mounted engine (baseline at tick zero, then the quiet seek;
   * `TrainingDriver.applySituation`) and returns where the seek stopped. The host keeps walking to
   * `walkTarget` once the clock runs, as its live click handler would. Rejects when the baseline is
   * refused.
   */
  prepare(tech: Tech): Promise<SeekBoundary>;
  /**
   * The example's performance, pre-rolled quietly on the mounted engine (`PerformanceCache`), which
   * it leaves on the situation. Rejects when the example fails its own goal.
   */
  performance(tech: Tech): Promise<Performance>;
  /** Host events from now on; returns the unsubscribe. */
  subscribe(listener: (event: HostEvent) => void): () => void;
  /** Stops the fight clock after the current tick: no further ticks until `releaseClock`. */
  holdClock(): void;
  /** Lets the fight clock run from the engine's current tick, at `pace`. */
  releaseClock(pace: ClockPace): void;
  /**
   * Inputs applied in order before the next advance, as the player's own (Watch plays the take on
   * the learner's character this way). They bypass the learner input policy.
   */
  feed(inputs: readonly TakeInput[]): void;
  /**
   * Whether the learner's own input reaches the engine. Blocked input is dropped, not queued. A gate
   * is asked at gameplay intent ingress, before input lag and previews; see {@link LearnerInputPolicy}.
   * A gate may call back into the host (`defer`) from `decide`.
   */
  setLearnerInput(policy: LearnerInputPolicy): void;
  /**
   * Suspends (true) or resumes (false) the fight's sounds, playing ones included, while Guided holds
   * on a beat. The session pairs every suspend with one resume, also when it leaves mid-hold.
   */
  setFightAudioSuspended(suspended: boolean): void;
  /** What the host displays for the tick just committed, to be shown again with `presentFrame`. */
  captureFrame(): Frame;
  /** Shows a captured frame instead of the live fight, until `presentLive` or another frame. */
  presentFrame(frame: Frame): void;
  /** Shows the live fight again. */
  presentLive(): void;
  /**
   * Runs `task` once the current tick dispatch (or the current call into the session) has unwound.
   * Every retry and re-arm goes through here, so none runs inside verdict handling.
   *
   * While the app covers the fight with a modal, the host holds training still: deferred tasks wait
   * for the cover to lift, timers pause and resume with their remaining delay, `prepare` and
   * `performance` wait before touching the fight, and no ticks arrive.
   */
  defer(task: () => void): void;
  /** Runs `task` after `delayMs` of wall time the fight is not covered (see {@link defer}); returns its cancel. */
  setTimer(delayMs: number, task: () => void): () => void;
  /** Leaves training: restores the player's own setup and starts a clean normal run. */
  leave(): void;
}
