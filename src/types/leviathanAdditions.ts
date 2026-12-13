/**
 * Leviathan Additions: the markers players set up for the enrage and the tornado, drawn only. The fight
 * and its replays never read them, so a replay shows the viewer's own choice.
 */

import { HEX_COLOR } from './pillarAdditions';

/** Off, the tile the server has the NPC on this tick, or the tile under its model as it moves. */
type LeviathanMarkerStyle = 'off' | 'trueTile' | 'tile';

export interface LeviathanAdditionsOptions {
  readonly tornadoMarker: LeviathanMarkerStyle;
  readonly tornadoColor: string;
  /** Outlines the 7x7 around the pathfinder, where protection prayers block the enraged orbs. */
  readonly pathfinderArea: LeviathanMarkerStyle;
  readonly pathfinderColor: string;
}

/** Our own choices, not a plugin's: the area was always drawn, and most players mark the tornado. */
export const DEFAULT_LEVIATHAN_ADDITIONS_OPTIONS: LeviathanAdditionsOptions = {
  tornadoMarker: 'trueTile',
  tornadoColor: '#ffd400',
  pathfinderArea: 'trueTile',
  pathfinderColor: '#b04dff',
};

export const LEVIATHAN_MARKER_STYLES: ReadonlyArray<{ readonly value: LeviathanMarkerStyle; readonly label: string }> =
  [
    { value: 'off', label: 'Off' },
    { value: 'trueTile', label: 'True tile' },
    { value: 'tile', label: 'Tile' },
  ];

export function parseLeviathanAdditionsOptions(value: unknown): LeviathanAdditionsOptions {
  const source = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const defaults = DEFAULT_LEVIATHAN_ADDITIONS_OPTIONS;
  const style = (key: 'tornadoMarker' | 'pathfinderArea') =>
    LEVIATHAN_MARKER_STYLES.find((option) => option.value === source[key])?.value ?? defaults[key];
  const color = (key: 'tornadoColor' | 'pathfinderColor') => {
    const saved = source[key];
    return typeof saved === 'string' && HEX_COLOR.test(saved) ? saved.toLowerCase() : defaults[key];
  };
  return {
    tornadoMarker: style('tornadoMarker'),
    tornadoColor: color('tornadoColor'),
    pathfinderArea: style('pathfinderArea'),
    pathfinderColor: color('pathfinderColor'),
  };
}
