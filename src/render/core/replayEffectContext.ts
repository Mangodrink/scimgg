import type { GameEvent } from '../../core/events/types';
import type { NpcSnapshot, SimulationState } from '../../types/simulation';
import type { NpcAnimationTrigger } from '../npc/NpcInstanceManager';

/** The part of a replay frame's state that the effect, actor and primary-cue indexes read. */
export interface ReplayEffectSourceState
  extends Pick<
    SimulationState,
    | 'currentTick'
    | 'playerPosition'
    | 'playerPreviousPosition'
    | 'playerMovementPath'
    | 'playerPushed'
    | 'primaryNpcPosition'
    | 'primaryNpcSize'
  > {
  readonly playerEquipment: Pick<SimulationState['playerEquipment'], 'weapon' | 'shield'>;
  readonly npcs: readonly NpcSnapshot[];
}

export interface ReplayEffectSourceFrame {
  readonly state: ReplayEffectSourceState;
  readonly events: GameEvent[];
}

/**
 * The NPC fields a clip's opening context keeps: the ones the effect, actor and primary-cue indexes,
 * and the death presentations they hand the renderer, read. Anything added here becomes part of every
 * clip, so add only what playback reads.
 */
export type ReplayEffectContextNpc = Pick<
  NpcSnapshot,
  | 'id'
  | 'npcTypeId'
  | 'archetypeId'
  | 'role'
  | 'alive'
  | 'position'
  | 'previousPosition'
  | 'movementPath'
  | 'crawlMovement'
  | 'facingAngle'
  | 'lockedFacing'
  | 'actionFacing'
  | 'combatTargetId'
  | 'size'
  | 'hp'
  | 'maxHp'
  | 'spawnTick'
  | 'despawnTick'
  | 'deathAnimationTick'
  | 'deathCause'
  | 'outline'
>;

/**
 * One step of a clip's opening context (`ReplayFrame.effectContext`): the effect-source part of a
 * frame before the clip's first, standing for every tick through `throughTick` (stationary ticks
 * with nothing to show collapse into one). Its NPCs carry only {@link ReplayEffectContextNpc}, and it
 * keeps no encounter snapshot, so it carries the NPC primary cues the snapshot would have described.
 */
export interface ReplayEffectContextFrame {
  readonly state: Omit<ReplayEffectSourceState, 'npcs'> & { readonly npcs: readonly ReplayEffectContextNpc[] };
  readonly events: GameEvent[];
  readonly throughTick: number;
  readonly npcPrimaries: readonly (NpcAnimationTrigger & { readonly tick: number })[];
}
