import type { ActorBase } from '../../actors/ActorBase';
import { canInitiateAttackOnNpc, isNpcTargetable, type NpcActor } from '../../actors/NpcActor';
import type { PlayerActor } from '../../actors/PlayerActor';
import type { ActorId } from '../../actors/types';
import { canReceiveKillTickSpell, canReceiveNewAttack } from '../../npcDeath';
import type { WorldState } from '../../WorldState';

interface PlayerAttackIntent {
  readonly targetId: ActorId | null;
  readonly manualCastSpell: string | null;
}

/** Only a manual cast (the spell-on-NPC op) reaches an NPC on its kill tick; autocast and every other attack do not. */
function canAttackStartOn(manualCast: boolean, target: ActorBase): boolean {
  return manualCast ? canReceiveKillTickSpell(target) : canReceiveNewAttack(target);
}

/** Whether the player's current attack may still start on `target`. */
export function canPlayerStartAttackOn(player: PlayerActor, target: ActorBase): boolean {
  return canAttackStartOn(Boolean(player.manualCastSpell), target);
}

export function clearPlayerAttackIntent(player: PlayerActor): void {
  player.attackTarget = null;
  player.attackInteractionActive = false;
  player.manualCastSpell = null;
}

/**
 * An attack click on an NPC that is gone (a click buffered past its removal), dead, or attack-blocked
 * starts nothing: it drops the attack in progress, as any attack click does, and leaves the NPC the
 * player last interacted with as it was, so the red-X hold never reads a target that cannot be attacked.
 */
export function registerPlayerAttackIntent(player: PlayerActor, world: WorldState, intent: PlayerAttackIntent): void {
  const target = intent.targetId === null ? undefined : world.getNpc(intent.targetId);
  if (
    !target ||
    !canInitiateAttackOnNpc(target, world.tick) ||
    !canAttackStartOn(Boolean(intent.manualCastSpell), target)
  ) {
    clearPlayerAttackIntent(player);
    return;
  }
  player.attackTarget = target.id;
  player.lastAttackTarget = target.id;
  // Set as the click registers, not when the attack lands: the player is interacting from here on.
  player.lastInteractedNpcId = target.id;
  player.attackInteractionActive = true;
  player.manualCastSpell = intent.manualCastSpell;
}

/**
 * The message for an attack `target` drops at `tick` because of its attack block
 * (`NpcActor.attackBlockedMessage`); none when it is not blocked, or is out of reach altogether.
 */
export function playerAttackRefusalMessage(target: NpcActor, tick: number): string | undefined {
  if (!isNpcTargetable(target, tick) || canInitiateAttackOnNpc(target, tick)) return undefined;
  return target.attackBlockedMessage;
}

export function cancelBlockedPlayerAttack(player: PlayerActor, world: WorldState): boolean {
  const target = player.attackTarget === null ? null : world.getNpc(player.attackTarget);
  if (!target || canInitiateAttackOnNpc(target, world.tick)) return false;
  clearPlayerAttackIntent(player);
  return true;
}
