import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createProjection } from '../../core/projection';
import { createProjectionAdapter } from '../../render/adapters/projectionAdapter';
import { Canvas2DRenderer } from '../../render/backends/canvas2d';
import { createCamera2D, type Projection2D } from '../../render/core/camera';
import { createQueue, type RenderCommand } from '../../render/core/commands';
import { rgbaFromHex } from '../../render/core/types';
import { stepArrow2D } from '../../render/ghost/stepArrow';
import { stepMarkDrawing } from '../../render/ghost/stepMarks';
import { tilePolygonCommand, Z_LAYERS } from '../../render/scene/SceneCompositor';
import { clampTileWidth, DEFAULT_TILE_MARKER_WIDTH } from '../../types/tileMarkers';
import {
  STEP_MARK_MOMENTS,
  STEP_MARK_PLAYER,
  STEP_MARK_SIDES,
  type StepMarkMomentName,
  type StepMarkSide,
  stepMarksFixture,
} from './stepMarksFixtures';

const FLOOR = { width: 17, height: 13 } as const;
const TILE_PX = 40;

/**
 * Dev-only preview of the step markers (`?stepMarks=guided|watch|review`, `stepMarksIso=1` for the
 * isometric 2D view, `stepMarksStep=east|north|south|north-east` for where the step is). The harness
 * mounts no world view, so this draws on a canvas of its own over the scene area, through the 2D
 * view's renderer and projection: a stand-in floor, a stand-in purple hazard line through the player
 * painted where the 2D scene paints effects, a player dot on the actors' layer, and the marker as the
 * 2D scene draws it: its tiles (`stepMarkDrawing`, each a `tilePolygonCommand` at the default marker
 * width) and its arrow (`stepArrow2D`, with its shadow). The arrow is held still at the bottom of its
 * bounce, fully popped in, for a steady capture; the 3D arrow needs the app (`?stepMarksDebug=dx,dy`).
 */
export function StepMarksPreview({
  moment,
  isometric = false,
  side = 'east',
}: {
  moment: StepMarkMomentName;
  isometric?: boolean;
  side?: StepMarkSide;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => setHost(document.querySelector<HTMLElement>('.scene-viewport')?.parentElement ?? null), []);

  useEffect(() => {
    const element = canvas.current;
    if (!host || !element) return;
    const renderer = new Canvas2DRenderer();
    renderer.init(element);
    const draw = () => {
      const viewport = { width: host.clientWidth, height: host.clientHeight, dpr: window.devicePixelRatio || 1 };
      renderer.resize(viewport);
      const projection = centred(isometric, viewport);
      const queue = createQueue(rgbaFromHex('#0b0a09', 1));
      queue.commands.push(...floor(projection, side));
      const drawing = stepMarkDrawing(stepMarksFixture(moment, side), STEP_MARK_MOMENTS[moment].tick, STEP_MARK_PLAYER);
      const width = clampTileWidth(DEFAULT_TILE_MARKER_WIDTH);
      for (const { tile, hex, fillAlpha } of drawing.tiles) {
        queue.commands.push(
          tilePolygonCommand(
            projection,
            [tile[0], tile[1]],
            fillAlpha > 0 ? rgbaFromHex(hex, fillAlpha) : undefined,
            { color: rgbaFromHex(hex, 1), widthPx: width },
            Z_LAYERS.TILE_MARKERS + 0.1,
          ),
        );
      }
      for (const [x, y] of drawing.arrows) {
        const center = projection.tileToScreen({ x, y });
        if (!center) continue;
        // The tile's size on screen, as the scene measures it: the mean of two edges.
        const [a, b, c] = projection.tilePolygonScreen({ x, y });
        const tilePx = (Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y)) / 2;
        const layers = { shadowZ: Z_LAYERS.TILE_MARKERS + 0.15, spriteZ: Z_LAYERS.PLAYER + 1 };
        queue.commands.push(
          ...stepArrow2D(center, tilePx, (delta) => projection.tileDeltaToScreen(delta), 0, 1, layers),
        );
      }
      renderer.render({ camera: createCamera2D(projection, viewport), queue });
    };
    draw();
    const sizes = new ResizeObserver(draw);
    sizes.observe(host);
    return () => sizes.disconnect();
  }, [host, moment, isometric, side]);

  if (!host) return null;
  return createPortal(
    <div data-step-marks-preview={moment} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <canvas ref={canvas} style={{ position: 'absolute', inset: 0 }} />
    </div>,
    host,
  );
}

/** The 2D view's projection over the preview's floor, the player's tile in the middle of the canvas. */
function centred(isometric: boolean, viewport: { width: number; height: number }): Projection2D {
  const base = createProjectionAdapter(
    createProjection(isometric ? 'isometric' : 'top-down', {
      gridWidth: FLOOR.width,
      gridHeight: FLOOR.height,
      tileSize: TILE_PX,
    }),
  );
  const player = base.tileToScreen({ x: STEP_MARK_PLAYER[0], y: STEP_MARK_PLAYER[1] })!;
  const dx = viewport.width / 2 - player.x;
  const dy = viewport.height / 2 - player.y;
  return {
    tileToScreen: (tile) => {
      const point = base.tileToScreen(tile);
      return point && { x: point.x + dx, y: point.y + dy };
    },
    tileDeltaToScreen: (delta) => base.tileDeltaToScreen(delta),
    screenToTile: () => null,
    tilePolygonScreen: (tile) => base.tilePolygonScreen(tile).map((point) => ({ x: point.x + dx, y: point.y + dy })),
  };
}

/**
 * The stand-in floor: dark tiles, the hazard's line through the player across the step (where the
 * scene paints effects), the player.
 */
function floor(projection: Projection2D, side: StepMarkSide): RenderCommand[] {
  const commands: RenderCommand[] = [];
  const tile = (x: number, y: number, hex: string, alpha: number, zIndex: number) => {
    commands.push({
      kind: 'poly2d',
      points: projection.tilePolygonScreen({ x, y }),
      fill: rgbaFromHex(hex, alpha),
      stroke: { color: rgbaFromHex('#000000', 0.35), widthPx: 1 },
      zIndex,
    });
  };
  for (let x = 0; x < FLOOR.width; x++) {
    for (let y = 0; y < FLOOR.height; y++) tile(x, y, (x + y) % 2 === 0 ? '#211c17' : '#1c1813', 1, Z_LAYERS.GRID);
  }
  // The hazard's own graphic, translucent purple, painted after the markers as the 2D scene paints effects:
  // a north-south line for a step east, else an east-west one.
  const [px, py] = STEP_MARK_PLAYER;
  const alongColumn = STEP_MARK_SIDES[side][0] !== 0;
  const length = alongColumn ? FLOOR.height : FLOOR.width;
  for (let i = 0; i < length; i++) {
    if (alongColumn) tile(px, i, '#7c3aed', 0.35, Z_LAYERS.EXPLOSION);
    else tile(i, py, '#7c3aed', 0.35, Z_LAYERS.EXPLOSION);
  }
  const center = projection.tileToScreen({ x: px, y: py });
  if (center) {
    commands.push({
      kind: 'circle2d',
      center,
      radiusPx: TILE_PX * 0.3,
      fill: rgbaFromHex('#f5f5f4', 1),
      stroke: { color: rgbaFromHex('#000000', 1), widthPx: 2 },
      zIndex: Z_LAYERS.PLAYER,
    });
  }
  return commands;
}
