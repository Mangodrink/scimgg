import type { Projection2D } from '../core/camera';
import type { NpcMesh3DCommand, RenderCommand } from '../core/commands';
import { type ColorRGBA, rgba, rgbaFromHex, type Vec2, vec2 } from '../core/types';
import type { GhostTile } from './ghostActorInput';
import { CLICK_CROSS_ARMS } from './ghostSampling';

/** The ghost's own color, for its marker, click cross, footprints and overlap outline. */
export const GHOST_COLOR_HEX = '#c4b5fd';
/** How much further the ghost fades while it shares the live player's tile or overlaps their body. */
export const GHOST_OVERLAP_FADE = 0.5;

/** World z of the ground at a world point (`-osrsHeight / 128`; +z is up). */
export type GroundZ = (worldX: number, worldY: number) => number;

/** Lifts ground marks clear of the terrain, as the tile outlines are. */
const GROUND_OFFSET = 0.01;
/** The click sprite is 22 px on screen (`CLICK_SPRITE_SIZE`): its half in CSS px. */
const CLICK_CROSS_HALF_PX = 11;
/** The sprite's half in world units: a 16 px sprite over a 32 px tile at the default 2D zoom. */
const CLICK_CROSS_HALF_TILES = 0.35;
/** Arm widths, from the sprite's three-pixel arms and one-pixel dark edge. */
const CLICK_CROSS_ARM_PX = 3;
const CLICK_CROSS_EDGE_PX = 5;
const CLICK_CROSS_ARM_TILES = 0.09;
const FOOTPRINT_HALF_TILES = 0.14;
const FOOTPRINT_ALPHA = 0.55;

function ghostColor(opacity: number): ColorRGBA {
  return rgbaFromHex(GHOST_COLOR_HEX, opacity);
}

function tileCenterScreen(projection: Projection2D, tile: GhostTile): Vec2 | null {
  const corners = projection.tilePolygonScreen({ x: tile[0], y: tile[1] });
  if (corners.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const corner of corners) {
    x += corner.x;
    y += corner.y;
  }
  return vec2(x / corners.length, y / corners.length);
}

/** The four diagonal arm segments of a click-cross frame, as [inner, outer] offsets in units of the half-size. */
function crossArms(spriteFrame: number): Array<readonly [number, number, number, number]> {
  const arms = CLICK_CROSS_ARMS[spriteFrame];
  if (!arms) return [];
  const [inner, outer] = arms;
  const segments: Array<readonly [number, number, number, number]> = [];
  for (const [dx, dy] of [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ] as const) {
    segments.push([dx * inner, dy * inner, dx * outer, dy * outer]);
  }
  return segments;
}

/** The world click cross's drawing at `tile`'s center, in the ghost's color, for the 2D view. */
export function ghostClickCross2D(
  projection: Projection2D,
  tile: GhostTile,
  spriteFrame: number,
  opacity: number,
  zIndex: number,
): RenderCommand[] {
  const center = tileCenterScreen(projection, tile);
  if (!center) return [];
  const commands: RenderCommand[] = [];
  const edge = rgba(0, 0, 0, opacity);
  const color = ghostColor(opacity);
  for (const [stroke, widthPx, z] of [
    [edge, CLICK_CROSS_EDGE_PX, zIndex],
    [color, CLICK_CROSS_ARM_PX, zIndex + 0.1],
  ] as const) {
    for (const [x0, y0, x1, y1] of crossArms(spriteFrame)) {
      commands.push({
        kind: 'poly2d',
        points: [
          vec2(center.x + x0 * CLICK_CROSS_HALF_PX, center.y - y0 * CLICK_CROSS_HALF_PX),
          vec2(center.x + x1 * CLICK_CROSS_HALF_PX, center.y - y1 * CLICK_CROSS_HALF_PX),
        ],
        stroke: { color: stroke, widthPx },
        zIndex: z,
        closePath: false,
      });
    }
  }
  return commands;
}

/** The world click cross's drawing lying on `tile`, in the ghost's color, for the 3D view. */
export function ghostClickCross3D(
  tile: GhostTile,
  spriteFrame: number,
  groundZ: GroundZ,
  hslColor: number,
  opacity: number,
  zIndex: number,
): NpcMesh3DCommand | null {
  const segments = crossArms(spriteFrame);
  if (segments.length === 0) return null;
  const cx = tile[0] + 0.5;
  const cy = tile[1] + 0.5;
  const positions: number[] = [];
  const halfWidth = CLICK_CROSS_ARM_TILES / 2;
  for (const [x0, y0, x1, y1] of segments) {
    const ax = cx + x0 * CLICK_CROSS_HALF_TILES;
    const ay = cy + y0 * CLICK_CROSS_HALF_TILES;
    const bx = cx + x1 * CLICK_CROSS_HALF_TILES;
    const by = cy + y1 * CLICK_CROSS_HALF_TILES;
    const length = Math.hypot(bx - ax, by - ay);
    if (length === 0) continue;
    // Perpendicular to the arm, on the ground plane.
    const px = (-(by - ay) / length) * halfWidth;
    const py = ((bx - ax) / length) * halfWidth;
    pushGroundQuad(positions, groundZ, [ax + px, ay + py], [bx + px, by + py], [bx - px, by - py], [ax - px, ay - py]);
  }
  return groundMesh(`ghost-click-${tile[0]}-${tile[1]}-${spriteFrame}`, positions, hslColor, opacity, zIndex);
}

/** Small marks on each of `tiles`, the ghost's upcoming steps, for the 3D view. */
export function ghostFootprints3D(
  tiles: readonly GhostTile[],
  groundZ: GroundZ,
  hslColor: number,
  opacity: number,
  zIndex: number,
): NpcMesh3DCommand | null {
  if (tiles.length === 0) return null;
  const positions: number[] = [];
  const h = FOOTPRINT_HALF_TILES;
  for (const [x, y] of tiles) {
    const cx = x + 0.5;
    const cy = y + 0.5;
    pushGroundQuad(positions, groundZ, [cx, cy - h], [cx + h, cy], [cx, cy + h], [cx - h, cy]);
  }
  return groundMesh(
    `ghost-footprints-${tiles.map(([x, y]) => `${x},${y}`).join(';')}`,
    positions,
    hslColor,
    opacity * FOOTPRINT_ALPHA,
    zIndex,
  );
}

/** Small marks on each of `tiles`, the ghost's upcoming steps, for the 2D view. */
export function ghostFootprints2D(
  projection: Projection2D,
  tiles: readonly GhostTile[],
  opacity: number,
  zIndex: number,
): RenderCommand[] {
  const commands: RenderCommand[] = [];
  const fill = ghostColor(opacity * FOOTPRINT_ALPHA);
  for (const tile of tiles) {
    const corners = projection.tilePolygonScreen({ x: tile[0], y: tile[1] });
    const center = tileCenterScreen(projection, tile);
    if (!center || corners.length < 4) continue;
    // The tile's own polygon shrunk about its center, so it follows the view's rotation.
    const scale = FOOTPRINT_HALF_TILES * 2;
    commands.push({
      kind: 'poly2d',
      points: corners.map((corner) =>
        vec2(center.x + (corner.x - center.x) * scale, center.y + (corner.y - center.y) * scale),
      ),
      fill,
      zIndex,
    });
  }
  return commands;
}

/** Wider than the live player's dot (0.35 of a tile), so the ring still shows around it on overlap. */
function ghostMarkerRadius(tileSizePx: number): number {
  return Math.max(6, tileSizePx * 0.48);
}

/** How far a 16 px RuneScape Small label's glyphs rise above its baseline. */
const LABEL_RISE_PX = 12;

/** The screen y of the top of {@link ghostMarker2D}'s ring, or of its label when it has one. */
export function ghostMarker2DTop(center: Vec2, tileSizePx: number, label: string | undefined): number {
  const ringTop = center.y - ghostMarkerRadius(tileSizePx);
  return label ? ringTop - 4 - LABEL_RISE_PX : ringTop;
}

/**
 * The ghost's 2D marker: a hollow dashed ring in its color, unlike the live player's filled dot,
 * with its label above.
 */
export function ghostMarker2D(
  center: Vec2,
  tileSizePx: number,
  opacity: number,
  label: string | undefined,
  zIndex: number,
): RenderCommand[] {
  const radius = ghostMarkerRadius(tileSizePx);
  const width = Math.max(1.5, tileSizePx * 0.08);
  const commands: RenderCommand[] = [
    {
      kind: 'circle2d',
      center,
      radiusPx: radius,
      stroke: { color: rgba(0, 0, 0, opacity * 0.8), widthPx: width + 2 },
      zIndex,
    },
    {
      kind: 'circle2d',
      center,
      radiusPx: radius,
      fill: ghostColor(opacity * 0.2),
      stroke: { color: ghostColor(opacity), widthPx: width, dash: [width * 2, width * 1.5] },
      zIndex: zIndex + 0.1,
    },
  ];
  if (label) commands.push(ghostLabel2D(vec2(center.x, center.y - radius - 4), label, opacity, zIndex + 0.2));
  return commands;
}

function ghostLabel2D(anchor: Vec2, label: string, opacity: number, zIndex: number): RenderCommand {
  return {
    kind: 'text2d',
    // text2d draws from its left baseline; RuneScape Small is about 6 px a character.
    position: vec2(anchor.x - label.length * 3, anchor.y),
    text: label,
    color: ghostColor(opacity),
    font: '16px "RuneScape Small", sans-serif',
    zIndex,
    shadow: { color: rgba(0, 0, 0, opacity), blurPx: 0, offsetPx: vec2(1, 1) },
  };
}

/** The ghost's stand-in while its body loads: a translucent upright diamond on its tile. */
export function ghostStandIn3D(
  visualPosition: readonly [number, number],
  groundZ: GroundZ,
  hslColor: number,
  opacity: number,
  zIndex: number,
): NpcMesh3DCommand {
  const cx = visualPosition[0] + 0.5;
  const cy = visualPosition[1] + 0.5;
  // Built about its foot and placed by its matrix, so one cached mesh follows the ghost. Spans
  // roughly a player's height (+z is up), as an elongated octahedron.
  const top = 1.6;
  const middle = 0.9;
  const bottom = 0.05;
  const r = 0.28;
  const ring: Array<readonly [number, number]> = [
    [r, 0],
    [0, r],
    [-r, 0],
    [0, -r],
  ];
  const positions: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % 4];
    positions.push(ax, ay, middle, bx, by, middle, 0, 0, top);
    positions.push(bx, by, middle, ax, ay, middle, 0, 0, bottom);
  }
  const command = solidMesh('ghost-stand-in', positions, hslColor, opacity, zIndex);
  command.modelMatrix[12] = cx;
  command.modelMatrix[13] = cy;
  command.modelMatrix[14] = groundZ(cx, cy);
  command.depth = 'read';
  return command;
}

function pushGroundQuad(
  positions: number[],
  groundZ: GroundZ,
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
  d: readonly [number, number],
): void {
  const z = (point: readonly [number, number]) => groundZ(point[0], point[1]) + GROUND_OFFSET;
  positions.push(a[0], a[1], z(a), b[0], b[1], z(b), c[0], c[1], z(c));
  positions.push(a[0], a[1], z(a), c[0], c[1], z(c), d[0], d[1], z(d));
}

function groundMesh(
  meshId: string,
  positions: number[],
  hslColor: number,
  opacity: number,
  zIndex: number,
): NpcMesh3DCommand | null {
  if (positions.length === 0) return null;
  const command = solidMesh(meshId, positions, hslColor, opacity, zIndex);
  // Ground marks draw over the scene like the tile outlines, so a wall never hides where to step.
  command.depth = 'none';
  return command;
}

function solidMesh(
  meshId: string,
  positions: number[],
  hslColor: number,
  opacity: number,
  zIndex: number,
): NpcMesh3DCommand {
  const vertices = positions.length / 3;
  const normals = new Float32Array(positions.length);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  return {
    kind: 'mesh3d',
    // Alpha is baked into the vertices, so it is part of the cache key.
    meshId: `${meshId}-${hslColor}-${opacity}`,
    materialId: 'tile-outline',
    cullFace: 'none',
    modelMatrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    positions: new Float32Array(positions),
    normals,
    perVertexHslColors: new Float32Array(vertices).fill(hslColor),
    perVertexAlphas: new Float32Array(vertices).fill(opacity),
    blend: 'normal',
    zIndex,
  };
}
