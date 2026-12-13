import { chebyshevDistance } from '../../core/coordinates';
import { PATHFINDER_ID, pathfinderCentre } from '../../encounters/leviathan/pathfinder';
import type { SimulationState } from '../../types/simulation';
import type { ColorOverride } from '../player/colorOverride';
import { configureEncounterScene } from './encounterSceneBuilder';
import { SceneCompositor } from './SceneCompositor';
import type { SceneBuilderFactory } from './sceneBuilderFactory';

/**
 * The glow on a player near the pathfinder ("The player will glow", S). Recorded (normal mode, 2026-12-02, and both
 * Awakened packet logs): the player's colour override [9, 7, 70, 70]; where it shows is `pathfinderGlow`.
 */
export const PATHFINDER_GLOW: ColorOverride = [9, 7, 70, 70];

/** The common scene plus the pathfinder's glow on the player. */
export class LeviathanSceneCompositor extends SceneCompositor {
  protected override playerColorOverride(simulationState: SimulationState): ColorOverride | null {
    return pathfinderGlow(simulationState);
  }
}

/**
 * How far from the pathfinder's centre the game glows the player: 2 tiles (Chebyshev), a 5×5, one tile short of the
 * 7×7 area its orbs are judged on. Recorded, both Awakened packet logs: the glow came on every tick the player began
 * within 2 tiles of the centre and never when they began 3 out (P1 7147; P2 2858, 2861, 2868), though correctly prayed
 * orbs landing on P1 7147 and P2 2868 still dealt 0. The glow looks to lag the area in game; the sim shows it as recorded.
 */
const PATHFINDER_GLOW_RADIUS = 2;

/**
 * The glow on the player, as the game draws it: from where the player and the live pathfinder stood as the tick began
 * (their previous tiles), within `PATHFINDER_GLOW_RADIUS` of its centre.
 */
export function pathfinderGlow(state: Pick<SimulationState, 'npcs' | 'playerPreviousPosition'>): ColorOverride | null {
  const pathfinder = state.npcs.find((npc) => npc.id === PATHFINDER_ID && npc.alive);
  if (!pathfinder) return null;
  return chebyshevDistance(state.playerPreviousPosition, pathfinderCentre(pathfinder.previousPosition)) <=
    PATHFINDER_GLOW_RADIUS
    ? PATHFINDER_GLOW
    : null;
}

export const createLeviathanSceneBuilder: SceneBuilderFactory = (options) =>
  configureEncounterScene(new LeviathanSceneCompositor(), options);
