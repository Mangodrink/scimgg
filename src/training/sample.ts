import type { Sample } from './model';

/**
 * A copy of `sample` that later ticks cannot change. `engine.getState()` shares the engine's live
 * objects (position histories, stats, the event and damage logs), so a sample kept past its tick
 * drifts. Like the replay recorder's frame snapshot, this drops the cumulative histories rather than
 * copying them every tick; it keeps the sample's own tick of damage.
 */
export function retainSample(sample: Sample): Sample {
  const { state } = sample;
  const retained = structuredClone({
    ...state,
    eventLog: [],
    damageHistory: state.damageHistory.filter((hit) => hit.tick === sample.tick),
    playerHistory: new Map(),
    primaryNpcHistory: new Map(),
  });
  // Cleared after cloning, so references to one NPC elsewhere in the state stay aliases.
  for (const npc of retained.npcs) npc.history = new Map();
  return {
    tick: sample.tick,
    state: retained,
    events: structuredClone(sample.events),
    walkHeld: sample.walkHeld,
    walkTarget: sample.walkTarget === null ? null : [sample.walkTarget[0], sample.walkTarget[1]],
  };
}
