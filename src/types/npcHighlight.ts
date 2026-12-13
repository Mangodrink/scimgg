import type { Coordinate } from './simulation';

/**
 * Modeled after RuneLite's Better NPC Highlight plugin. Highlight modes:
 *
 *   - trueTile: Outline around the full NPC footprint at its server-side position
 *   - swTile:   Outline on just the NPC's southwest corner tile
 *   - clickbox: Semi-transparent overlay on the NPC's 3D model (per-face mesh)
 *
 * These are the player's own tags, as saved. An encounter or plugin may also declare outlines the scene draws beside
 * them ({@link SceneNpcHighlight}), which are never saved.
 */

export type NpcHighlightMode = 'trueTile' | 'swTile' | 'clickbox';

export const NPC_HIGHLIGHT_MODES: { value: NpcHighlightMode; label: string }[] = [
  { value: 'trueTile', label: 'True Tile' },
  { value: 'swTile', label: 'SW Tile' },
  { value: 'clickbox', label: 'Clickbox' },
];

export interface NpcHighlightEntry {
  npcName: string;
  /** Type id from cache; the primary match key. */
  npcTypeId: number;
  mode: NpcHighlightMode;
  /** Hex color string, e.g. '#00ffff'. */
  color: string;
}

/**
 * The modes the scene draws: the player's, and `tile`, an outline around the full NPC footprint under its model,
 * between tiles as it moves, which only an encounter or plugin declares.
 */
export type SceneNpcHighlightMode = NpcHighlightMode | 'tile';

/** An NPC outline the scene draws: one of the player's tags, or one an encounter or plugin declares. */
export interface SceneNpcHighlight extends Omit<NpcHighlightEntry, 'mode'> {
  mode: SceneNpcHighlightMode;
  /** Tiles a `trueTile` or `tile` outline reaches past the footprint on every side, for an area around the NPC. */
  margin?: number;
  /**
   * False to leave the NPC unmarked while it is hidden (`NpcSnapshot.hidden`). Unset, a hidden NPC keeps its outline, as
   * it does for every one of the player's own tags.
   */
  drawWhileHidden?: false;
}

export const DEFAULT_NPC_HIGHLIGHT_COLOR = '#6fb0ae';

/**
 * Whether a highlighted NPC's right-click entries and hover text are painted in its
 * highlight color instead of the standard NPC gold, as Better NPC Highlight's
 * "Highlight menu names" option does. Off by default, unlike that plugin: a tag placed
 * for a tile outline should not silently repaint the menu and hover text too, and the
 * boss of every encounter arrives pre-tagged, so on-by-default would recolor the one
 * NPC every session interacts with before the player asked for anything.
 */
export const DEFAULT_HIGHLIGHT_MENU_ENTRIES = false;

/** A single NPC can be highlighted with multiple modes simultaneously. */
export function npcHighlightKey(npcTypeId: number, mode: NpcHighlightMode): string {
  return `${npcTypeId}:${mode}`;
}

export function hasHighlightForNpc(highlights: NpcHighlightEntry[], npcTypeId: number): boolean {
  return highlights.some((h) => h.npcTypeId === npcTypeId);
}

export function getHighlightsForNpc(highlights: NpcHighlightEntry[], npcTypeId: number): NpcHighlightEntry[] {
  return highlights.filter((h) => h.npcTypeId === npcTypeId);
}

export function isNpcHighlighted(highlights: NpcHighlightEntry[], npcTypeId: number, mode: NpcHighlightMode): boolean {
  return highlights.some((h) => h.npcTypeId === npcTypeId && h.mode === mode);
}

/**
 * An NPC can hold several modes at once, so the first stored entry decides —
 * recoloring one mode must not leave the menu reading a different mode's color.
 */
export function getNpcHighlightMenuColor(highlights: NpcHighlightEntry[], npcTypeId: number): string | undefined {
  return highlights.find((h) => h.npcTypeId === npcTypeId)?.color;
}

/** The tiles a `trueTile` outline covers: the NPC's size × size footprint from its SW tile and `margin` more on every side, inclusive. */
export function npcTrueTileBounds(
  npc: { readonly position: readonly [number, number]; readonly size: number },
  margin = 0,
): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const [x, y] = npc.position;
  return { minX: x - margin, minY: y - margin, maxX: x + npc.size - 1 + margin, maxY: y + npc.size - 1 + margin };
}

/** The four sides around the tiles `minX, minY` to `maxX, maxY`, as tile-corner edges. */
export function tileRectEdges(minX: number, minY: number, maxX: number, maxY: number): [Coordinate, Coordinate][] {
  const southWest: Coordinate = [minX, minY];
  const southEast: Coordinate = [maxX + 1, minY];
  const northEast: Coordinate = [maxX + 1, maxY + 1];
  const northWest: Coordinate = [minX, maxY + 1];
  return [
    [southWest, southEast],
    [southEast, northEast],
    [northEast, northWest],
    [northWest, southWest],
  ];
}

/**
 * The entries the scene draws: the player's own while their NPC Highlights plugin is on, then the highlights the displayed encounter declares from its settings, for every NPC type and mode the player has not tagged themselves (an area around the NPC, with a `margin`, is never the same as a tag). Declared entries are never stored, so the plugin panel and the Tag/Untag menu read only the player's list, and an encounter option turned off removes exactly what it added. They draw whether or not the player's plugin is on, since their own option already switches them.
 */
export function sceneNpcHighlights(
  user: NpcHighlightEntry[],
  showUser: boolean,
  declared: readonly SceneNpcHighlight[],
): SceneNpcHighlight[] {
  const own: SceneNpcHighlight[] = showUser ? user : [];
  if (declared.length === 0) return own;
  const keyOf = (entry: SceneNpcHighlight) => `${entry.npcTypeId}:${entry.mode}:${entry.margin ?? 0}`;
  const taken = new Set(own.map(keyOf));
  return [...own, ...declared.filter((entry) => !taken.has(keyOf(entry)))];
}
