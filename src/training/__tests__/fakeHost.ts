import type { SimulationEngine } from '../../core/SimulationEngine';
import type { NpcState } from '../../types/simulation';
import { type SeekBoundary, TrainingDriver } from '../driver';
import type {
  ClockPace,
  HostEvent,
  IntentDecision,
  LearnerInputGate,
  LearnerInputPolicy,
  LearnerIntent,
  TrainingHost,
} from '../host';
import type { Sample, TakeInput, Tech, Tile } from '../model';
import { type Performance, PerformanceCache } from '../performance';

/** A learner intent on its way to the engine, with the gate that let it through (null when none decided it). */
interface Sent {
  /** What the engine applies; null for an `other` intent, which applies nothing here. */
  readonly input: TakeInput | null;
  readonly intent: LearnerIntent;
  readonly gate: LearnerInputGate | null;
}

/** What the fake "renderer" shows: the tick and the player's tile. */
export interface FakeFrame {
  readonly tick: number;
  readonly tile: Tile;
}

/**
 * A {@link TrainingHost} over a real headless engine, driven by the test: `tick()` advances one tick
 * when the clock runs, `elapse()` moves the wall clock, `settle()` lets preparations finish. Deferred
 * tasks run after each tick's dispatch, as the app's would.
 */
export class FakeHost implements TrainingHost<FakeFrame> {
  readonly driver: TrainingDriver;
  clock: 'held' | 'running' = 'held';
  /** The pace of the latest release; the fake's `tick()` steps either way. */
  pace: ClockPace | null = null;
  input: LearnerInputPolicy = 'blocked';
  shown: FakeFrame | 'live' = 'live';
  /** Every `presentFrame` and `presentLive` call, in order. */
  readonly presented: (FakeFrame | 'live')[] = [];
  readonly fedLog: { beforeTick: number; input: TakeInput }[] = [];
  readonly dropped: LearnerIntent[] = [];
  /** Every gate decision, in order. */
  readonly decisions: { intent: LearnerIntent; decision: IntentDecision }[] = [];
  /** Accepted intents, as applied: before advancing `beforeTick`. */
  readonly stagedLog: { beforeTick: number; input: TakeInput }[] = [];
  /** Learner inputs still in flight when a gate was installed: dropped, never applied. */
  readonly discarded: TakeInput[] = [];
  /** Every learner input applied, before advancing `beforeTick`, in order. */
  readonly appliedLog: { beforeTick: number; input: TakeInput }[] = [];
  /** Every `setFightAudioSuspended` call, in order. */
  readonly audio: boolean[] = [];
  prepares = 0;
  performances = 0;
  releases = 0;
  left = 0;
  now = 0;
  /** While true, `prepare` waits for `openGates()`. */
  gated = false;
  /** When set, `prepare` rejects with it. */
  refusePrepare: Error | null = null;
  /** Learner inputs by the tick they are clicked before. */
  readonly learnerScript = new Map<number, TakeInput[]>();
  /**
   * NPCs added to every sample this host shows, after the engine's own: stand-ins for what an
   * encounter would spawn, for fixtures whose fight (the lobby) has none.
   */
  sampleNpcs: ((tick: number) => readonly NpcState[]) | null = null;
  private fed: TakeInput[] = [];
  private learnerQueue: Sent[] = [];
  /** Learner inputs sent with input lag: applied before advancing `arrives`. */
  private inFlight: (Sent & { arrives: number })[] = [];
  private staged: Sent[] = [];
  private readonly listeners = new Set<(event: HostEvent) => void>();
  private deferred: (() => void)[] = [];
  private timers: { due: number; task: () => void; canceled: boolean }[] = [];
  private gates: (() => void)[] = [];

  /**
   * `cache`: the example performances this host serves. Its own by default; shared between hosts, a
   * world's example is pre-rolled once for all of them, as the app's one cache does (`trainingHost.ts`).
   */
  constructor(
    readonly engine: SimulationEngine,
    readonly cache: PerformanceCache = new PerformanceCache(),
  ) {
    this.driver = new TrainingDriver(engine);
  }

  prepare(tech: Tech): Promise<SeekBoundary> {
    this.prepares += 1;
    const run = (): SeekBoundary => {
      if (this.refusePrepare !== null) throw this.refusePrepare;
      return this.driver.applySituation(tech);
    };
    if (!this.gated) return Promise.resolve().then(run);
    return new Promise((resolve, reject) => {
      this.gates.push(() => {
        try {
          resolve(run());
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  performance(tech: Tech): Promise<Performance> {
    this.performances += 1;
    return Promise.resolve().then(() => this.cache.get(this.engine, tech));
  }

  subscribe(listener: (event: HostEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  holdClock(): void {
    this.clock = 'held';
  }

  releaseClock(pace: ClockPace): void {
    this.releases += 1;
    this.pace = pace;
    this.clock = 'running';
  }

  feed(inputs: readonly TakeInput[]): void {
    for (const input of inputs) this.fedLog.push({ beforeTick: this.engine.currentTick + 1, input });
    this.fed.push(...inputs);
  }

  setLearnerInput(policy: LearnerInputPolicy): void {
    // As the contract asks: nothing in flight before a gate lands on the tick that answers it.
    if (typeof policy !== 'string') {
      this.discarded.push(
        ...[...this.learnerQueue, ...this.inFlight].flatMap(({ input }) => (input === null ? [] : [input])),
      );
      this.learnerQueue = [];
      this.inFlight = [];
    }
    this.input = policy;
  }

  setFightAudioSuspended(suspended: boolean): void {
    this.audio.push(suspended);
  }

  /**
   * The learner clicks: queued for the next advance (or `lagTicks` later, in flight meanwhile),
   * dropped while blocked, or as an installed gate decides. Deferred tasks run after the call, as
   * the app's ingress would let them.
   */
  learner(intent: LearnerIntent, lagTicks = 0): void {
    const policy = this.input;
    let decision: IntentDecision = policy === 'blocked' ? 'drop' : 'pass';
    const gate = typeof policy === 'string' ? null : policy;
    if (gate !== null) {
      decision = gate.decide(intent);
      this.decisions.push({ intent, decision });
    }
    if (decision === 'drop') this.dropped.push(intent);
    else if (intent.kind === 'other') {
      if (decision === 'accept') throw new Error('a gate accepted an intent that is no take input');
      // Nothing the engine applies, but the gate that passed it hears it arrive as the app's would.
      if (lagTicks === 0) this.learnerQueue.push({ input: null, intent, gate });
      else this.inFlight.push({ arrives: this.engine.currentTick + 1 + lagTicks, input: null, intent, gate });
    } else if (decision === 'accept') this.staged.push({ input: intent, intent, gate });
    else if (lagTicks === 0) this.learnerQueue.push({ input: intent, intent, gate });
    else this.inFlight.push({ arrives: this.engine.currentTick + 1 + lagTicks, input: intent, intent, gate });
    this.flush();
  }

  captureFrame(): FakeFrame {
    const [x, y] = this.engine.getState().playerPosition;
    return { tick: this.engine.currentTick, tile: [x, y] };
  }

  presentFrame(frame: FakeFrame): void {
    this.shown = frame;
    this.presented.push(frame);
  }

  presentLive(): void {
    this.shown = 'live';
    this.presented.push('live');
  }

  defer(task: () => void): void {
    this.deferred.push(task);
  }

  setTimer(delayMs: number, task: () => void): () => void {
    const timer = { due: this.now + delayMs, task, canceled: false };
    this.timers.push(timer);
    return () => {
      timer.canceled = true;
    };
  }

  leave(): void {
    this.left += 1;
    this.clock = 'held';
    this.input = 'allowed';
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  /** One tick, if the clock runs: inputs, the advance, the dispatch, then deferred tasks. */
  tick(): boolean {
    if (this.clock !== 'running') return false;
    const next = this.engine.currentTick + 1;
    for (const input of this.learnerScript.get(next) ?? []) this.learner(input);
    const arrived = this.inFlight.filter((sent) => sent.arrives === next);
    this.inFlight = this.inFlight.filter((sent) => sent.arrives !== next);
    const learned = [...this.staged, ...this.learnerQueue, ...arrived];
    for (const { input } of this.staged) if (input !== null) this.stagedLog.push({ beforeTick: next, input });
    for (const input of this.fed) this.driver.apply(input);
    for (const { input, intent, gate } of learned) {
      gate?.applied?.(intent, next);
      if (input === null) continue;
      this.appliedLog.push({ beforeTick: next, input });
      this.driver.apply(input);
    }
    this.fed = [];
    this.staged = [];
    this.learnerQueue = [];
    const sample = this.withSampleNpcs(this.driver.advance());
    // As the app's host: the tick that ends the fight says so itself.
    const event: HostEvent =
      sample === null
        ? { type: 'fight-ended', tick: this.engine.currentTick }
        : this.engine.canAdvance()
          ? { type: 'tick', sample }
          : { type: 'tick', sample, fightEnded: true };
    for (const listener of [...this.listeners]) listener(event);
    this.flush();
    return sample !== null;
  }

  private withSampleNpcs(sample: Sample | null): Sample | null {
    if (sample === null || this.sampleNpcs === null) return sample;
    return { ...sample, state: { ...sample.state, npcs: [...sample.state.npcs, ...this.sampleNpcs(sample.tick)] } };
  }

  /** Up to `count` ticks, stopping when the clock is held. Returns how many ran. */
  ticks(count: number): number {
    let ran = 0;
    while (ran < count && this.tick()) ran += 1;
    return ran;
  }

  /** Ticks until `done()` holds after a tick, at most `limit` ticks; throws if it never does. */
  tickUntil(done: () => boolean, limit = 1000): void {
    for (let ran = 0; ran < limit; ran++) {
      if (!this.tick()) throw new Error(`the clock stopped at tick ${this.engine.currentTick}`);
      if (done()) return;
    }
    throw new Error(`not done after ${limit} ticks, at tick ${this.engine.currentTick}`);
  }

  /** Moves the wall clock, running each timer when it falls due (including ones set meanwhile), then deferred tasks. */
  elapse(ms: number): void {
    const until = this.now + ms;
    for (;;) {
      this.timers = this.timers.filter((timer) => !timer.canceled);
      const due = this.timers.filter((timer) => timer.due <= until).sort((a, b) => a.due - b.due)[0];
      if (due === undefined) break;
      this.now = due.due;
      due.canceled = true;
      due.task();
    }
    this.now = until;
    this.flush();
  }

  openGates(): void {
    const gates = this.gates;
    this.gates = [];
    for (const open of gates) open();
  }

  /** Runs deferred tasks and lets pending preparations finish. */
  async settle(): Promise<void> {
    for (let round = 0; round < 20; round++) {
      this.flush();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  private flush(): void {
    while (this.deferred.length > 0) {
      const tasks = this.deferred;
      this.deferred = [];
      for (const task of tasks) task();
    }
  }
}
