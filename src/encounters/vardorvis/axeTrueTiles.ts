import { VARDORVIS_TENDRIL_NPC_ID, VARDORVIS_TRAVELLING_AXE_NPC_ID } from '../../npcs/vardorvis/axe';
import type { SceneNpcHighlight } from '../../types/npcHighlight';
import type { MechanicsConfig } from '../../types/simulation';
import { VARDORVIS_AXE_TRUE_TILES_KEY } from '../../types/vardorvis';

/**
 * A strong yellow, our own choice rather than a plugin default: far in hue from the teal every boss is pre-tagged in (`DEFAULT_NPC_HIGHLIGHT_COLOR`) and bright against the arena's dark floor.
 */
export const AXE_TRUE_TILE_COLOR = '#ffd400';

/**
 * The NPCs whose true tiles mark the axe hit checks: the travelling axe's is `axeHits`' footprint, and the Large Tendril's floor tiles lie inside the 3×3 around `path[0]` that `tendrilHits` reads, which also reaches the row or column inward of it (docs/encounters/vardorvis-policy.md#known-limitations). Both are size 3 (docs/encounters/vardorvis-facts-spec.md), the two the Wiki's Plugins section (https://oldschool.runescape.wiki/w/Vardorvis/Strategies) suggests. The static axe (12229), the tendril sinking after its throw, is left out: play reports from the contributor who recorded the attempts say that in game its outline is gone once the axe travels, and drawing it showed both at once. The head (12226) is left out too: its hit is a projectile that prayer decides, not its tile. Names are panel labels only; nothing reads them here.
 */
const AXE_NPCS = [
  { npcTypeId: VARDORVIS_TENDRIL_NPC_ID, npcName: 'Large Tendril' },
  { npcTypeId: VARDORVIS_TRAVELLING_AXE_NPC_ID, npcName: 'Travelling axe' },
] as const;

const AXE_TRUE_TILES: readonly SceneNpcHighlight[] = AXE_NPCS.map((npc) => ({
  ...npc,
  mode: 'trueTile',
  color: AXE_TRUE_TILE_COLOR,
}));

/** The true tiles the Axe true tiles option draws: every axe NPC's while it is on or unset (its default), none while off. */
export function vardorvisNpcHighlights(mechanics: Readonly<Partial<MechanicsConfig>>): readonly SceneNpcHighlight[] {
  return mechanics[VARDORVIS_AXE_TRUE_TILES_KEY] === false ? [] : AXE_TRUE_TILES;
}
