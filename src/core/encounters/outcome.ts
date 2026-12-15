import type { ActorId } from '../actors/types';
import type { EncounterCompletionOwnership, EncounterNpcDefeat } from './types';

type CompletedEncounterOutcome = {
  readonly decisiveTick: number;
  readonly completionTick: number;
  readonly primaryActorId: ActorId;
  readonly completionActorIds: readonly ActorId[];
};

export type EncounterOutcome =
  | { readonly phase: 'active' }
  | ({ readonly phase: 'resolving' } & CompletedEncounterOutcome)
  | ({ readonly phase: 'victory' } & CompletedEncounterOutcome);

export const ACTIVE_ENCOUNTER_OUTCOME: EncounterOutcome = { phase: 'active' };

export interface AllDefeatedVictoryConfig {
  /** The NPC the outcome is presented as (`primaryActorId`). Always required. */
  readonly primaryActorId: ActorId;
  /**
   * The run's other NPCs that must die too, spawned yet or not. Read at each defeat, so a run-start
   * setup edit counts; list only NPCs the run will spawn, or it can never be won.
   */
  readonly otherRequiredActorIds: () => readonly ActorId[];
  /**
   * Ticks from the defeat that completes the set to `victory`: a positive integer, since the engine
   * adjudicates a tick's defeats after `processPostTick`, so `advance` first sees one a tick later.
   */
  readonly delayTicks: number;
}

/**
 * An outcome won once every NPC the run requires has been defeated, in any order: `resolving` from
 * the last of those defeats (`decisiveTick`), `victory` `delayTicks` later. `completionActorIds` is
 * the whole required set, so the victory stats count damage on each of them, and the kill time runs
 * to the full clear. It is decided once per run; `reset` starts the next.
 *
 * The encounter keeps its own policy: which NPCs count, and that none of them respawns within the
 * run (a respawned NPC already counted as defeated would not be waited for).
 */
export class AllDefeatedVictory {
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;
  private decided = false;
  private readonly defeated = new Set<ActorId>();

  constructor(private readonly config: AllDefeatedVictoryConfig) {
    if (!Number.isInteger(config.delayTicks) || config.delayTicks < 1) {
      throw new RangeError(`AllDefeatedVictory needs a positive whole delay, not ${config.delayTicks}`);
    }
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  /** Whether every required NPC has been defeated this run, whichever side owns the outcome. */
  isDecided(): boolean {
    return this.decided;
  }

  reset(): void {
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.decided = false;
    this.defeated.clear();
  }

  /**
   * Records a defeat as `Encounter.onNpcDefeated` receives it. Returns true only for the defeat that
   * completes the required set. An externally owned run is decided without leaving `active`, as the
   * single-boss encounters do.
   */
  recordDefeat(defeat: EncounterNpcDefeat, ownership: EncounterCompletionOwnership): boolean {
    if (this.decided) return false;
    this.defeated.add(defeat.npcId);
    const required = [...new Set([this.config.primaryActorId, ...this.config.otherRequiredActorIds()])];
    if (!required.every((id) => this.defeated.has(id))) return false;
    this.decided = true;
    if (ownership === 'encounter-owned') {
      this.outcome = {
        phase: 'resolving',
        decisiveTick: defeat.tick,
        completionTick: defeat.tick + this.config.delayTicks,
        primaryActorId: this.config.primaryActorId,
        completionActorIds: required,
      };
    }
    return true;
  }

  /**
   * Once a tick, from the encounter's `processPostTick`: `victory` from `completionTick` on. That hook
   * runs before the engine adjudicates the tick's defeats, so the deciding defeat is first seen here
   * on the next tick.
   */
  advance(tick: number): void {
    if (this.outcome.phase === 'resolving' && tick >= this.outcome.completionTick) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
  }
}
