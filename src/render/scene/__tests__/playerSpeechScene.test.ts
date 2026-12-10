import { beforeEach, describe, expect, it } from 'vitest';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import { PrayerType, type SimulationState } from '../../../types/simulation';
import type { Projection2D } from '../../core/camera';
import type { RenderQueue } from '../../core/commands';
import type { PlayerSpeechInput } from '../../overlay/overheadSpeech';
import { SceneCompositor } from '../SceneCompositor';
import type { RenderContext } from '../types';

const projection: Projection2D = {
  tileToScreen: (tile) => ({ x: tile.x * 10, y: tile.y * 10 - (tile.level ?? 0) * 40 }),
  tileDeltaToScreen: (delta) => delta,
  screenToTile: () => null,
  tilePolygonScreen: () => [],
};
const viewport = { width: 800, height: 600, dpr: 1 };

let baseState: SimulationState;

beforeEach(() => {
  baseState = {
    ...new SimulationEngine({ encounter: new LobbyEncounter(), combatSeed: 1 }).getState(),
    currentTick: 10,
    playerPosition: [30, 30],
    playerPreviousPosition: [30, 30],
    playerMovementPath: [],
    activePrayer: PrayerType.ProtectMelee,
    npcs: [],
  };
});

function context(tick: number, overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    simulationState: { ...baseState, currentTick: tick },
    events: [],
    options: {
      renderMode: '3d',
      showCoordinates: false,
      showNpcClickbox: false,
      showTileMarkers: false,
      showTileMarkerLabels: false,
      showLineMarkers: false,
      showLineMarkerLabels: false,
      smoothTerrain: false,
      brightness: 1,
      contrast: 1,
      saturation: 1,
      encounterDebugFlags: {},
    },
    interaction: { hoveredTile: null, targetTile: null },
    interpolatedTick: tick + 0.5,
    frameDeltaMs: 16,
    speedMultiplier: 1,
    timeline: { timelineKey: 'live', paused: false },
    ...overrides,
  };
}

const said = (queue: RenderQueue) =>
  (queue.overheadTexts ?? []).filter((text) => text.key === 'player-speech').map((text) => text.text);

describe('the local player’s speech (training’s demonstrator)', () => {
  // In the lines' ticks; the scene's displayed tick 10 is the lines' tick 2.
  const speech: PlayerSpeechInput = {
    lines: [
      { tick: 3, ticks: 2, text: 'Ranged tell: switch to Protect from Missiles.' },
      { tick: 6, ticks: 3, text: 'Now attack.' },
    ],
    tickOffset: -8,
  };

  it('says each line from its tick for its ticks, on the displayed tick mapped through the offset', () => {
    const scene = new SceneCompositor();
    expect(
      [10, 11, 12, 13, 14, 16, 17].map((tick) =>
        said(scene.build(context(tick, { playerSpeech: speech }), projection, viewport)),
      ),
    ).toEqual([
      [],
      [speech.lines[0].text],
      [speech.lines[0].text],
      [],
      [speech.lines[1].text],
      [speech.lines[1].text],
      [],
    ]);
  });

  it('says it in the 2D view too, and nothing without the input', () => {
    const scene = new SceneCompositor();
    const twoD = context(11, { playerSpeech: speech });
    twoD.options = { ...twoD.options, renderMode: '2d' };
    expect(said(scene.build(twoD, projection, viewport))).toEqual([speech.lines[0].text]);
    expect(said(scene.build(context(11), projection, viewport))).toEqual([]);
  });

  it('is drawn only: the state it is drawn from is left as it was', () => {
    const scene = new SceneCompositor();
    const ctx = context(11, { playerSpeech: speech });
    const before = structuredClone({ ...ctx.simulationState, eventLog: [] });
    scene.build(ctx, projection, viewport);
    expect({ ...ctx.simulationState, eventLog: [] }).toEqual(before);
    expect(ctx.events).toEqual([]);
  });
});
