import { PLAYER_ACTOR_ID } from '../core/combat/CombatSystem';
import { type GameEvent, isCoreEvent } from '../core/events/types';
import type { PlayerEquipment } from '../rs/model/PlayerModelLoader';
import type { Inventory } from '../types/inventory';
import type { PrayerType } from '../types/simulation';
import { canonicalJson } from './canonicalJson';
import { exampleTake, runAttempt, scriptedPerformer, TrainingDriver, type TrainingEngine } from './driver';
import type { Sample, Take, TakeInput, Tech, TickInput, Tile, Verdict } from './model';
import { TrainingError } from './tech';

/** Bump when a frame's shape or meaning changes, so cached performances are rebuilt. */
const PERFORMANCE_FORMAT = 3;

/** An event about the player's own body or controls, without its engine-lifetime id. */
export type PlayerCue = Omit<GameEvent, 'eventId'>;

/** The player's actor facts after one committed tick of the example. Detached from the engine. */
export interface ActorFrame {
  readonly tick: number;
  readonly previousTile: Tile;
  readonly tile: Tile;
  readonly path: readonly Tile[];
  readonly facing: number;
  readonly moving: boolean;
  readonly running: boolean;
  readonly runEnabled: boolean;
  readonly target: string | null;
  readonly equipment: PlayerEquipment;
  readonly inventory: Inventory;
  readonly prayers: {
    readonly protection: PrayerType | null;
    readonly boosts: readonly PrayerType[];
    readonly independent: readonly PrayerType[];
  };
  readonly cues: readonly PlayerCue[];
  /** The clicks applied before this tick. */
  readonly intents: readonly TakeInput[];
}

/** One input the take marks as a decision. */
export interface DecisionBeat {
  readonly sectionId: string;
  readonly cycle: number;
  /** The committed sample that shows the tell: the last one before the input must land. */
  readonly tick: number;
  /** The input is applied before advancing this tick. */
  readonly inputTick: number;
  readonly prompt: string;
}

/** Where one of the example's cycles (or entry candidates) started. */
export interface ExampleCycle {
  readonly sectionId: string;
  readonly cycle: number;
  /** The committed sample its start signal showed on. */
  readonly startTick: number;
}

export interface Performance {
  readonly key: string;
  readonly frames: readonly ActorFrame[];
  readonly intents: readonly TickInput[];
  readonly beats: readonly DecisionBeat[];
  /** Every cycle and entry candidate the example opened, in order: where a learner's cycle re-aligns. */
  readonly cycles: readonly ExampleCycle[];
  /** The example's own verdict. */
  readonly verdict: Verdict;
}

/**
 * Situation, take and the engine and encounter replay versions. The Tech is not in the key: a
 * {@link PerformanceCache} is scoped to the (frozen) Tech object, so a changed goal is a new scope.
 */
export function performanceKey(engine: TrainingEngine, tech: Tech, take: Take): string {
  const bootstrap = engine.getRunConfig().bootstrap;
  return canonicalJson({
    format: PERFORMANCE_FORMAT,
    engineVersion: bootstrap?.version ?? null,
    encounterVersion: bootstrap?.encounterVersion ?? null,
    situation: tech.situation,
    take,
  });
}

/**
 * The quiet pre-roll: play `take` from the situation on the learner's own engine, capture the
 * example's frames, then apply the situation again so the engine waits on the authored tick, also
 * when the pre-roll throws. If that restoration fails, the error says so: the engine is not ready.
 * Publishes nothing; event ids are not rewound, so compare events by payload and order.
 *
 * Returns a failing example as it is, for authoring diagnostics; learners get performances through
 * {@link PerformanceCache}, which refuses one.
 */
export function performTake(engine: TrainingEngine, tech: Tech, take: Take = exampleTake(tech)): Performance {
  const frames: ActorFrame[] = [];
  const intents: TickInput[] = [];
  const beats: DecisionBeat[] = [];
  const cycles: ExampleCycle[] = [];
  let verdict: Verdict;
  try {
    verdict = runAttempt(engine, tech, scriptedPerformer(take), ({ sample, inputs, position, update }) => {
      frames.push(actorFrameOf(sample, inputs));
      if (update.opened) {
        const { sectionId, cycle, startTick } = update.opened;
        cycles.push({ sectionId, cycle, startTick });
      }
      for (const input of inputs) intents.push({ beforeTick: sample.tick, input });
      if (position === null) return;
      const offset = sample.tick - position.startTick;
      for (const input of take[position.sectionId] ?? []) {
        if (input.beforeOffset !== offset || input.decision === undefined) continue;
        beats.push({
          sectionId: position.sectionId,
          cycle: position.cycle,
          tick: sample.tick - 1,
          inputTick: sample.tick,
          prompt: input.decision,
        });
      }
    }).verdict;
  } catch (error) {
    restoreSituation(engine, tech, error);
    throw error;
  }
  restoreSituation(engine, tech, null);
  return { key: performanceKey(engine, tech, take), frames, intents, beats, cycles, verdict };
}

function restoreSituation(engine: TrainingEngine, tech: Tech, cause: unknown): void {
  try {
    new TrainingDriver(engine).applySituation(tech);
  } catch (error) {
    throw new Error(
      `${tech.id}: the pre-roll could not restore the situation, so the engine is not ready for an attempt`,
      { cause: cause === null ? error : new AggregateError([cause, error]) },
    );
  }
}

/**
 * The learner-facing performances: one scope per Tech object, keyed by {@link performanceKey}. A
 * miss pre-rolls on the engine and leaves it on the situation; a hit does not touch the engine.
 * Either way the learner's attempt starts by applying the situation. An example that fails its
 * own goal is refused, never cached or served.
 */
export class PerformanceCache {
  private readonly scopes = new WeakMap<Tech, Map<string, Performance>>();

  get(engine: TrainingEngine, tech: Tech, take: Take = exampleTake(tech)): Performance {
    let scope = this.scopes.get(tech);
    if (scope === undefined) {
      scope = new Map();
      this.scopes.set(tech, scope);
    }
    const key = performanceKey(engine, tech, take);
    const cached = scope.get(key);
    if (cached !== undefined) return cached;
    const performance = performTake(engine, tech, take);
    if (!performance.verdict.passed) {
      const { sectionId, cycle, tick, reason } = performance.verdict;
      throw new TrainingError(
        tech.id,
        `${sectionId}, cycle ${cycle}, tick ${tick}`,
        `expected the example to pass its own goal, but it failed: ${reason}`,
        'the take and the goal',
      );
    }
    scope.set(key, performance);
    return performance;
  }
}

/** The player's frame after `sample`, with the inputs applied before it: an example's, or a recorded play's. */
export function actorFrameOf(sample: Sample, intents: readonly TakeInput[]): ActorFrame {
  const { state } = sample;
  return {
    tick: sample.tick,
    previousTile: tile(state.playerPreviousPosition),
    tile: tile(state.playerPosition),
    path: state.playerMovementPath.map(tile),
    facing: state.playerFacingAngle,
    moving: state.playerIsMoving,
    running: state.playerIsRunning,
    runEnabled: state.isRunEnabled,
    target: state.attackTarget,
    equipment: { ...state.playerEquipment },
    inventory: state.inventory.map((slot) => (slot === null ? null : { ...slot })),
    prayers: {
      protection: state.activePrayer,
      boosts: [...state.boostPrayers],
      independent: [...state.independentPrayers],
    },
    cues: structuredClone(sample.events.filter(isPlayerCue).map(withoutEventId)),
    intents,
  };
}

function tile(position: readonly number[]): Tile {
  return [position[0], position[1]];
}

/** The player's own events: what draws the example's body (its animations, prayers, gear) as the replay draws the player's. */
function isPlayerCue(event: GameEvent): boolean {
  if (isCoreEvent(event, 'attack_started')) return event.sourceId === PLAYER_ACTOR_ID;
  // A hit on the player flinches them (the replay's block cue).
  if (isCoreEvent(event, 'hit_applied')) return event.targetId === PLAYER_ACTOR_ID;
  if (isCoreEvent(event, 'prayer_changed') || isCoreEvent(event, 'movement')) return event.actorId === PLAYER_ACTOR_ID;
  if (isCoreEvent(event, 'overhead_text')) return event.anchor.actorId === PLAYER_ACTOR_ID;
  return (
    event.type === 'item_equipped' ||
    event.type === 'item_consumed' ||
    event.type === 'spell_self_cast' ||
    event.type === 'player_graphic_applied'
  );
}

export function withoutEventId(event: GameEvent): PlayerCue {
  return Object.fromEntries(Object.entries(event).filter(([key]) => key !== 'eventId')) as PlayerCue;
}
