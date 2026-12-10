import type { NpcActor } from '../actors/NpcActor';
import { canReceiveHealing } from '../npcDeath';

/** Mod Ash’s NPC timer list (9 July 2026), cited in docs/encounters/npc-regeneration-open-questions.md. */
export const NPC_HITPOINT_REGEN_INTERVAL_TICKS = 100;

/**
 * Starts a clock for this registration. Its first opportunity is one interval after the next
 * tick: Sol heals at add+101, +201, +301... (captures K:4099/4199, M:8374/8474, N:7503/7603/7703).
 */
export function initializeNpcHitpointRegen(npc: NpcActor, addedTick: number): void {
  const interval = npc.hitpointRegenIntervalTicks ?? NPC_HITPOINT_REGEN_INTERVAL_TICKS;
  if (interval === false) {
    delete npc.hitpointRegenNextTick;
    return;
  }
  if (!Number.isSafeInteger(interval) || interval < 1)
    throw new RangeError('NPC regeneration interval must be a positive integer');
  npc.hitpointRegenNextTick = addedTick + 1 + interval;
}

/**
 * Advances the regen clock. It runs on a fixed cadence whether or not the NPC is hurt, so a heal
 * that lands at full HP is simply lost (N:7403 at 1500/1500, then 7503 heals as usual).
 */
export function advanceNpcHitpointRegen(npc: NpcActor, tick: number): void {
  const interval = npc.hitpointRegenIntervalTicks ?? NPC_HITPOINT_REGEN_INTERVAL_TICKS;
  const nextTick = npc.hitpointRegenNextTick;
  if (interval === false || nextTick === undefined || tick < nextTick || !canReceiveHealing(npc)) return;
  const elapsed = tick - nextTick;
  // Missed opportunities expire while an actor cannot take a living turn.
  npc.hitpointRegenNextTick = nextTick + (Math.floor(elapsed / interval) + 1) * interval;
  if (elapsed % interval === 0 && npc.vitals.hp > 0 && npc.vitals.hp < npc.vitals.maxHp) npc.vitals.hp++;
}
