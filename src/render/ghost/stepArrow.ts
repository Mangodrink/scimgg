import type { NpcMesh3DCommand, Poly2DCommand } from '../core/commands';
import { rgba, type Vec2 } from '../core/types';

/**
 * The step marker's arrow: a small pixel-art sprite, gold with a dark outline, floating over the
 * step tile with its tip pointing down at the tile's centre and bouncing there. In the 3D view it is
 * geometry, one square quad per sprite pixel, always turned to the viewer and drawn without depth
 * after the tile's outline, so no model, effect or graphic hides it; a flat shadow on the ground
 * under it shrinks and fades as it rises. The 2D view draws the same sprite flat over the actors.
 *
 * It always moves, whatever `prefers-reduced-motion` says: the owner's decision for training's
 * motion, as for the demonstration's pointer.
 */

/** The sprite's size in pixels: 17 wide, 18 tall, the tip the single bottom-centre pixel. */
export const STEP_ARROW_WIDTH = 17;
export const STEP_ARROW_HEIGHT = 18;
/** One sprite pixel, in tiles. */
export const STEP_ARROW_PIXEL = 0.042;

/** The gold ramp, lightest to deepest: highlight, light, mid, shade, deep. */
export const STEP_ARROW_RAMP = [0xfff4a8, 0xffe066, 0xffc61a, 0xe69500, 0xb36200] as const;
export const STEP_ARROW_OUTLINE = 0x3d1f00;
/** The glint on the shaft. */
export const STEP_ARROW_GLINT = 0xffffff;
const SHADOW_RGB = 0x000000;

/**
 * The packed HSL whose palette colour is nearest each of the arrow's colours: the colours the 3D view
 * renders it in. Constants, proved nearest by `stepArrow.test.ts` against the palette.
 */
export const STEP_ARROW_PACKED_HSL: ReadonlyMap<number, number> = new Map([
  [0xfff4a8, 10213],
  [0xffe066, 9171],
  [0xffc61a, 8130],
  [0xe69500, 7096],
  [0xb36200, 5035],
  [STEP_ARROW_OUTLINE, 5003],
  [STEP_ARROW_GLINT, 5247],
  [SHADOW_RGB, 0],
]);

/** Whether sprite pixel (x, y) (y down from the top) is inside the arrow: a 5-wide shaft over a head that narrows a pixel a side per row. */
export function stepArrowInside(x: number, y: number): boolean {
  if (y >= 1 && y <= 8) return x >= 6 && x <= 10;
  if (y >= 9 && y <= 16) return x >= 1 + (y - 9) && x <= 15 - (y - 9);
  return false;
}

export interface StepArrowPixel {
  /** Column, from the left. */
  readonly x: number;
  /** Row, from the top. */
  readonly y: number;
  readonly rgb: number;
}

let pixels: readonly StepArrowPixel[] | null = null;

/**
 * Every drawn pixel of the sprite: the inside shaded as a bevel lit from the top left (the top and
 * left edges light, the right edge and the bottom-right deep, a second shaded column inside the
 * right edge), the outline on the inside's 4-neighbours, and a two-pixel glint on the shaft.
 */
export function stepArrowPixels(): readonly StepArrowPixel[] {
  if (pixels !== null) return pixels;
  const inside = stepArrowInside;
  const cells: StepArrowPixel[] = [];
  for (let y = 0; y < STEP_ARROW_HEIGHT; y++) {
    for (let x = 0; x < STEP_ARROW_WIDTH; x++) {
      if (inside(x, y)) {
        const up = !inside(x, y - 1);
        const left = !inside(x - 1, y);
        const right = !inside(x + 1, y);
        const down = !inside(x, y + 1);
        let tone = 2;
        if (up && !right) tone = 0;
        else if (right && down) tone = 4;
        else if (right) tone = 3;
        else if (left && !down) tone = 1;
        else if (left) tone = 2;
        else if (!inside(x + 2, y)) tone = 3;
        else if (!inside(x - 2, y) && y <= 9) tone = 1;
        // The lit shoulder keeps its highlight to the corner; the far shoulder's top edge is shaded less.
        if (y === 9 && up && x > 10) tone = 2;
        const glint = x === 7 && (y === 2 || y === 3);
        cells.push({ x, y, rgb: glint ? STEP_ARROW_GLINT : STEP_ARROW_RAMP[tone] });
      } else if (inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1)) {
        cells.push({ x, y, rgb: STEP_ARROW_OUTLINE });
      }
    }
  }
  pixels = Object.freeze(cells);
  return pixels;
}

/** How high the tip rests over the ground, and how much higher a bounce takes it, in tiles. */
export const STEP_ARROW_LOW = 0.44;
export const STEP_ARROW_BOUNCE = 0.24;
/** One bounce, ground to ground. */
export const STEP_ARROW_BOUNCE_MS = 900;

/** How far through its bounce the arrow is at wall-clock time `clockMs`: 0 at the bottom, 1 at the top. */
export function stepArrowHop(clockMs: number): number {
  return Math.abs(Math.sin((Math.PI * clockMs) / STEP_ARROW_BOUNCE_MS));
}

/** How far the tip is raised over the tile centre's ground at `clockMs`, in tiles. */
export function stepArrowRaise(clockMs: number): number {
  return STEP_ARROW_LOW + STEP_ARROW_BOUNCE * stepArrowHop(clockMs);
}

/** The pop-in: from this scale to 1 over {@link STEP_ARROW_POP_MS}, after this long unseen. */
export const STEP_ARROW_POP_FROM = 0.4;
export const STEP_ARROW_POP_MS = 200;
export const STEP_ARROW_UNSEEN_MS = 250;
/** The ease-out-back's overshoot. */
const POP_OVERSHOOT = 1.9;

/**
 * The arrows' pop-ins, one per tile, owned by the scene that draws them: an arrow that appears, or
 * reappears after {@link STEP_ARROW_UNSEEN_MS} without being drawn, scales up from
 * {@link STEP_ARROW_POP_FROM} to 1, overshooting a little before it settles.
 */
export class StepArrowPops {
  private readonly seen = new Map<string, { first: number; last: number }>();

  /** The scale of `key`'s arrow drawn at `clockMs`; drawing it counts as seeing it. */
  scale(key: string, clockMs: number): number {
    const entry = this.seen.get(key);
    if (!entry || clockMs - entry.last > STEP_ARROW_UNSEEN_MS) {
      this.seen.set(key, { first: clockMs, last: clockMs });
      return STEP_ARROW_POP_FROM;
    }
    entry.last = clockMs;
    const t = Math.min(1, (clockMs - entry.first) / STEP_ARROW_POP_MS) - 1;
    return (
      STEP_ARROW_POP_FROM + (1 - STEP_ARROW_POP_FROM) * (1 + (POP_OVERSHOOT + 1) * t ** 3 + POP_OVERSHOOT * t ** 2)
    );
  }

  /** Forgets the arrows unseen long enough to pop in again. */
  prune(clockMs: number): void {
    for (const [key, entry] of this.seen) if (clockMs - entry.last > STEP_ARROW_UNSEEN_MS) this.seen.delete(key);
  }

  get size(): number {
    return this.seen.size;
  }

  clear(): void {
    this.seen.clear();
  }
}

/** The shadow's alpha on the ground, and the steps it changes in through a bounce. */
export const STEP_ARROW_SHADOW_ALPHA = 0.32;
export const STEP_ARROW_SHADOW_STEPS = 8;
const SHADOW_SIDES = 12;
/** Squashed north-south, as a shadow lies on the ground. */
const SHADOW_SQUASH = 0.8;

/** The shadow at bounce step `step` (0 grounded to {@link STEP_ARROW_SHADOW_STEPS} at the top): its radius in tiles and alpha. */
export function stepArrowShadow(step: number): { readonly radius: number; readonly alpha: number } {
  const f = step / STEP_ARROW_SHADOW_STEPS;
  return { radius: 0.21 - 0.08 * f, alpha: STEP_ARROW_SHADOW_ALPHA * (1 - 0.4 * f) };
}

/** The shadow's bounce step at `clockMs`. */
export function stepArrowShadowStep(clockMs: number): number {
  return Math.round(stepArrowHop(clockMs) * STEP_ARROW_SHADOW_STEPS);
}

/** The shadow's outline at `step`, as ground offsets in tiles (x east, y north). */
function shadowOutline(step: number): Array<readonly [number, number]> {
  const { radius } = stepArrowShadow(step);
  return Array.from({ length: SHADOW_SIDES }, (_, i) => {
    const angle = (i / SHADOW_SIDES) * 2 * Math.PI;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius * SHADOW_SQUASH] as const;
  });
}

interface FlatMesh {
  readonly meshId: string;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly perVertexHslColors: Float32Array;
  readonly perVertexAlphas: Float32Array;
}

function flatMesh(meshId: string, positions: number[], hsl: number[], alpha: number): FlatMesh {
  const normals = new Float32Array(positions.length);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  return {
    meshId,
    positions: new Float32Array(positions),
    normals,
    perVertexHslColors: new Float32Array(hsl),
    perVertexAlphas: new Float32Array(hsl.length).fill(alpha),
  };
}

let spriteMesh: FlatMesh | null = null;

/** The sprite in tiles, x right and y up, its tip's bottom centre at the origin: built once. */
export function stepArrowSpriteMesh(): FlatMesh {
  if (spriteMesh !== null) return spriteMesh;
  const px = STEP_ARROW_PIXEL;
  const positions: number[] = [];
  const hsl: number[] = [];
  for (const { x, y, rgb } of stepArrowPixels()) {
    const x0 = (x - STEP_ARROW_WIDTH / 2) * px;
    const x1 = x0 + px;
    const y1 = (STEP_ARROW_HEIGHT - y) * px;
    const y0 = y1 - px;
    const color = STEP_ARROW_PACKED_HSL.get(rgb)!;
    for (const [vx, vy] of [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y0],
      [x1, y1],
      [x0, y1],
    ]) {
      positions.push(vx, vy, 0);
      hsl.push(color);
    }
  }
  spriteMesh = flatMesh('step-arrow-sprite', positions, hsl, 1);
  return spriteMesh;
}

const shadowMeshes = new Map<number, FlatMesh>();

/** The shadow at bounce step `step`, flat on the ground around the origin: built once per step. */
export function stepArrowShadowMesh(step: number): FlatMesh {
  let mesh = shadowMeshes.get(step);
  if (mesh === undefined) {
    const outline = shadowOutline(step);
    const positions: number[] = [];
    outline.forEach(([x, y], i) => {
      const [nx, ny] = outline[(i + 1) % outline.length];
      positions.push(0, 0, 0, x, y, 0, nx, ny, 0);
    });
    const black = STEP_ARROW_PACKED_HSL.get(SHADOW_RGB)!;
    mesh = flatMesh(
      `step-arrow-shadow-${step}`,
      positions,
      new Array(positions.length / 3).fill(black),
      stepArrowShadow(step).alpha,
    );
    shadowMeshes.set(step, mesh);
  }
  return mesh;
}

type V3 = readonly [number, number, number];

/** Where the arrow's commands sort: the shadow under the sprite. */
export interface StepArrowLayers {
  readonly shadowZ: number;
  readonly spriteZ: number;
}

/** Just over the ground, so the shadow is never under it; the tile's fill lies at 0.008. */
const SHADOW_LIFT = 0.012;

/**
 * The 3D arrow over the tile whose centre on the ground is `ground`, drawn with the camera `view` (its
 * view matrix, column-major) at wall-clock time `clockMs` and pop-in scale `scale`: its shadow flat
 * on the ground, then the sprite in the camera's plane (x along camera right, y along camera up), its
 * tip raised {@link stepArrowRaise} along camera up. Both drawn without depth.
 */
export function stepArrow3D(
  view: ArrayLike<number>,
  ground: V3,
  clockMs: number,
  scale: number,
  layers: StepArrowLayers,
): [shadow: NpcMesh3DCommand, sprite: NpcMesh3DCommand] {
  const right: V3 = [view[0], view[4], view[8]];
  const up: V3 = [view[1], view[5], view[9]];
  const back: V3 = [view[2], view[6], view[10]];
  const raise = stepArrowRaise(clockMs);
  const shadow = stepArrowShadowMesh(stepArrowShadowStep(clockMs));
  const sprite = stepArrowSpriteMesh();
  const base = {
    kind: 'mesh3d',
    materialId: 'tile-outline',
    cullFace: 'none',
    blend: 'normal',
    depth: 'none',
  } as const;
  return [
    {
      ...base,
      ...shadow,
      modelMatrix: new Float32Array([
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        ground[0],
        ground[1],
        ground[2] + SHADOW_LIFT,
        1,
      ]),
      zIndex: layers.shadowZ,
    },
    {
      ...base,
      ...sprite,
      modelMatrix: new Float32Array([
        right[0] * scale,
        right[1] * scale,
        right[2] * scale,
        0,
        up[0] * scale,
        up[1] * scale,
        up[2] * scale,
        0,
        back[0],
        back[1],
        back[2],
        0,
        ground[0] + up[0] * raise,
        ground[1] + up[1] * raise,
        ground[2] + up[2] * raise,
        1,
      ]),
      zIndex: layers.spriteZ,
    },
  ];
}

/** A 0xRRGGBB colour at full alpha. */
function color(rgb: number) {
  return rgba(((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, 1);
}

/**
 * The 2D arrow over the tile whose centre is `center` on screen, `tilePx` the tile's size there and
 * `groundDelta` a ground offset in tiles turned to a screen offset (the view's `tileDeltaToScreen`;
 * null leaves the shadow out): the shadow on the ground, then the sprite flat in the ramp's colours, its tip raised
 * {@link stepArrowRaise} tiles up the screen and scaled about it by `scale`. Each run of one colour in
 * a row is one quad, a hairline of its colour closing the seams between them.
 */
export function stepArrow2D(
  center: Vec2,
  tilePx: number,
  groundDelta: (delta: Vec2) => Vec2 | null,
  clockMs: number,
  scale: number,
  layers: StepArrowLayers,
): Poly2DCommand[] {
  const commands: Poly2DCommand[] = [];
  const step = stepArrowShadowStep(clockMs);
  const offsets = shadowOutline(step).map(([x, y]) => groundDelta({ x, y }));
  if (offsets.every((offset) => offset !== null)) {
    commands.push({
      kind: 'poly2d',
      points: offsets.map((offset) => ({ x: center.x + offset.x, y: center.y + offset.y })),
      fill: rgba(0, 0, 0, stepArrowShadow(step).alpha),
      zIndex: layers.shadowZ,
    });
  }
  const tip = { x: center.x, y: center.y - stepArrowRaise(clockMs) * tilePx };
  const px = STEP_ARROW_PIXEL * tilePx * scale;
  const rows = stepArrowPixels();
  for (let i = 0; i < rows.length; ) {
    const { x, y, rgb } = rows[i];
    let end = i + 1;
    while (end < rows.length && rows[end].y === y && rows[end].rgb === rgb && rows[end].x === x + (end - i)) end++;
    const x0 = tip.x + (x - STEP_ARROW_WIDTH / 2) * px;
    const x1 = tip.x + (x + (end - i) - STEP_ARROW_WIDTH / 2) * px;
    const y1 = tip.y - (STEP_ARROW_HEIGHT - y - 1) * px;
    const y0 = y1 - px;
    const fill = color(rgb);
    commands.push({
      kind: 'poly2d',
      points: [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
      fill,
      stroke: { color: fill, widthPx: 0.5 },
      zIndex: layers.spriteZ,
    });
    i = end;
  }
  return commands;
}
