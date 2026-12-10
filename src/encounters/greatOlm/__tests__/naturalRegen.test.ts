import { describe, expect, it } from 'vitest';
import { advanceNpcHitpointRegen } from '../../../core/combat/npcRegeneration';
import { WorldState } from '../../../core/WorldState';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { OLM_REGEN_LIFETIMES } from './fixtures/olmNaturalRegenCapture';

const actorIds = { head: OLM_HEAD_ACTOR_ID, leftClaw: OLM_LEFT_CLAW_ACTOR_ID, rightClaw: OLM_RIGHT_CLAW_ACTOR_ID };

describe('Olm natural regeneration in solo RuneLogs recordings', () => {
  it.each(OLM_REGEN_LIFETIMES)('fits $source P$phase $part from its first inactive observation through death', ({
    part,
    firstInactivePositionTick,
    deathTick,
    positiveDamageByRelativeTick,
  }) => {
    const npc = new GreatOlmEncounter(1).createNpcs().find((candidate) => candidate.id === actorIds[part]);
    if (!npc) throw new Error(`Missing Olm ${part}`);
    // Starting HP assumes standard solo scaling. The first observed inactive tile is the
    // fixture's clock origin and a proxy for registration, which RuneLogs cannot observe directly.
    expect(npc.vitals).toEqual({ hp: part === 'head' ? 800 : 600, maxHp: part === 'head' ? 800 : 600 });
    const world = new WorldState();
    world.tick = firstInactivePositionTick;
    world.registerNpc(npc);
    const hits = new Map(positiveDamageByRelativeTick);

    for (let tick = firstInactivePositionTick + 1; tick <= deathTick; tick++) {
      const damage = hits.get(tick - firstInactivePositionTick) ?? 0;
      expect(npc.vitals.hp, `remaining HP before damage at tick ${tick}`).toBeGreaterThanOrEqual(damage);
      npc.vitals.hp -= damage;
      if (npc.vitals.hp === 0) {
        expect(tick).toBe(deathTick);
        return;
      }
      advanceNpcHitpointRegen(npc, tick);
    }
    expect.fail(`Expected lethal damage on tick ${deathTick}, ended at ${npc.vitals.hp} HP`);
  });
});
