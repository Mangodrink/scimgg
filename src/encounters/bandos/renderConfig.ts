import {
  BANDOS_SPOTANIMS,
  GRAARDOR_NPC_ID,
  GRAARDOR_SEQS,
  SERGEANT_NPC_IDS,
  SERGEANT_SEQS,
} from '../../npcs/bandos/constants';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import { BANDOS_MAP_LEVEL, BANDOS_ROOM } from './constants';

const sergeantType = (npcTypeId: number) => ({
  npcTypeId,
  idleSeqId: SERGEANT_SEQS.idle,
  walkSeqId: SERGEANT_SEQS.walk,
  // Keyed by attack style; each sergeant is only ever cued with his own.
  attackClips: { melee: SERGEANT_SEQS.melee, magic: SERGEANT_SEQS.magic, ranged: SERGEANT_SEQS.ranged },
  deathSeqId: SERGEANT_SEQS.death,
});

/**
 * Drawn by the common scene from the cache: the room's own terrain and locs on plane 2, the four
 * NPC types, and the attack cues the definitions emit as `encounter_visual`. Nothing here is
 * original art. The map square and level are the descriptor's (`modules.ts`).
 */
export const BANDOS_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: {
    // The room and the walls, door and altar around it; the rest of the dungeon's square is left out.
    bounds: { ...BANDOS_ROOM },
    marginTiles: 6,
    levels: [BANDOS_MAP_LEVEL],
    // The door is a multiloc (varbit 11708) with no model of its own. Draw its first child, the
    // "Big door" whose first option is Open, where the map places it.
    replacements: [{ localX: 47, localY: 42, sourceLocId: 26503, targetLocId: 40419, targetRotation: 0 }],
  },
  spotAnimIds: [
    BANDOS_SPOTANIMS.slamProjectile,
    BANDOS_SPOTANIMS.slamSpot,
    BANDOS_SPOTANIMS.slamImpact,
    BANDOS_SPOTANIMS.steelwillCast,
    BANDOS_SPOTANIMS.magicProjectile,
    BANDOS_SPOTANIMS.magicImpact,
    BANDOS_SPOTANIMS.grimspikeThrow,
    BANDOS_SPOTANIMS.axeProjectile,
    BANDOS_SPOTANIMS.splash,
  ],
  preloadNpcTypes: [
    {
      npcTypeId: GRAARDOR_NPC_ID,
      idleSeqId: GRAARDOR_SEQS.idle,
      walkSeqId: GRAARDOR_SEQS.walk,
      attackClips: { melee: GRAARDOR_SEQS.melee, slam: GRAARDOR_SEQS.slam },
      // A dead boss stays in the snapshot, so his death clip is opted in, as Zulrah's is.
      deathSeqId: GRAARDOR_SEQS.death,
      bossDeathAnimationEnabled: true,
    },
    sergeantType(SERGEANT_NPC_IDS.strongstack),
    sergeantType(SERGEANT_NPC_IDS.steelwill),
    sergeantType(SERGEANT_NPC_IDS.grimspike),
  ],
};
