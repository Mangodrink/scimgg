import { describe, expect, it } from 'vitest';
import { HSL_RGB_MAP } from '../../../rs/util/ColorUtil';
import {
  STEP_ARROW_BOUNCE,
  STEP_ARROW_BOUNCE_MS,
  STEP_ARROW_GLINT,
  STEP_ARROW_HEIGHT,
  STEP_ARROW_LOW,
  STEP_ARROW_OUTLINE,
  STEP_ARROW_PACKED_HSL,
  STEP_ARROW_PIXEL,
  STEP_ARROW_RAMP,
  STEP_ARROW_SHADOW_ALPHA,
  STEP_ARROW_SHADOW_STEPS,
  STEP_ARROW_WIDTH,
  StepArrowPops,
  stepArrow2D,
  stepArrow3D,
  stepArrowInside,
  stepArrowPixels,
  stepArrowRaise,
  stepArrowShadow,
  stepArrowShadowMesh,
  stepArrowShadowStep,
  stepArrowSpriteMesh,
} from '../stepArrow';

const [HI, LIGHT, MID, SHADE, DEEP] = STEP_ARROW_RAMP;
const at = (x: number, y: number) => stepArrowPixels().find((pixel) => pixel.x === x && pixel.y === y)?.rgb;
const LAYERS = { shadowZ: 15.15, spriteZ: 15.2 };

describe('the step arrow sprite', () => {
  it('is 17 by 18, symmetric, with a single tip pixel at the bottom centre', () => {
    const drawn = stepArrowPixels();
    expect(Math.max(...drawn.map((p) => p.x))).toBe(STEP_ARROW_WIDTH - 1);
    expect(Math.min(...drawn.map((p) => p.x))).toBe(0);
    expect(Math.max(...drawn.map((p) => p.y))).toBe(STEP_ARROW_HEIGHT - 1);
    expect(Math.min(...drawn.map((p) => p.y))).toBe(0);
    const cells = new Set(drawn.map(({ x, y }) => `${x},${y}`));
    for (const { x, y } of drawn) expect(cells.has(`${STEP_ARROW_WIDTH - 1 - x},${y}`)).toBe(true);
    expect(drawn.filter((p) => p.y === STEP_ARROW_HEIGHT - 1)).toEqual([
      { x: (STEP_ARROW_WIDTH - 1) / 2, y: STEP_ARROW_HEIGHT - 1, rgb: STEP_ARROW_OUTLINE },
    ]);
  });

  it('is outlined on exactly the 4-neighbours of its inside', () => {
    const neighbours = new Set<string>();
    for (let y = -1; y <= STEP_ARROW_HEIGHT; y++) {
      for (let x = -1; x <= STEP_ARROW_WIDTH; x++) {
        if (stepArrowInside(x, y)) continue;
        const touches = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => stepArrowInside(x + dx, y + dy));
        if (touches) neighbours.add(`${x},${y}`);
      }
    }
    const outline = stepArrowPixels().filter((p) => p.rgb === STEP_ARROW_OUTLINE);
    expect(new Set(outline.map(({ x, y }) => `${x},${y}`))).toEqual(neighbours);
    // Every inside pixel is drawn in the ramp or the glint, never the outline.
    for (const { x, y, rgb } of stepArrowPixels()) {
      if (stepArrowInside(x, y)) expect([...STEP_ARROW_RAMP, STEP_ARROW_GLINT]).toContain(rgb);
    }
  });

  it('is shaded as a bevel lit from the top left, with a glint on the shaft', () => {
    // The shaft's top edge is the highlight, its corner on the right shaded.
    expect([6, 7, 8, 9].map((x) => at(x, 1))).toEqual([HI, HI, HI, HI]);
    expect(at(10, 1)).toBe(SHADE);
    // Across the shaft: the light left edge and the column inside it, the middle, two shaded columns.
    expect([6, 7, 8, 9, 10].map((x) => at(x, 5))).toEqual([LIGHT, LIGHT, MID, SHADE, SHADE]);
    // The head's right edge is deep where it turns under, as is the tip.
    expect([at(14, 10), at(10, 14)]).toEqual([DEEP, DEEP]);
    expect(at(8, 16)).toBe(DEEP);
    // The far shoulder's top edge is shaded less than the lit one's highlight.
    expect(at(2, 9)).toBe(HI);
    expect([at(13, 9), at(15, 9)]).toEqual([MID, MID]);
    expect([at(7, 2), at(7, 3)]).toEqual([STEP_ARROW_GLINT, STEP_ARROW_GLINT]);
  });

  it('renders each colour as the packed HSL the palette draws nearest', () => {
    const distance = (palette: number, rgb: number) =>
      (((palette >> 16) & 255) - ((rgb >> 16) & 255)) ** 2 +
      (((palette >> 8) & 255) - ((rgb >> 8) & 255)) ** 2 +
      ((palette & 255) - (rgb & 255)) ** 2;
    const colours = [...STEP_ARROW_RAMP, STEP_ARROW_OUTLINE, STEP_ARROW_GLINT, 0x000000];
    expect([...STEP_ARROW_PACKED_HSL.keys()].sort()).toEqual([...colours].sort());
    for (const rgb of colours) {
      let best = Number.POSITIVE_INFINITY;
      for (let hsl = 0; hsl < 0xffff; hsl++) best = Math.min(best, distance(HSL_RGB_MAP[hsl], rgb));
      expect(distance(HSL_RGB_MAP[STEP_ARROW_PACKED_HSL.get(rgb)!], rgb)).toBe(best);
    }
  });

  it('is one mesh, built once: a quad per pixel, the tip on the origin, in the palette colours', () => {
    const mesh = stepArrowSpriteMesh();
    expect(stepArrowSpriteMesh()).toBe(mesh);
    expect(mesh.positions.length).toBe(stepArrowPixels().length * 6 * 3);
    const xs = mesh.positions.filter((_, i) => i % 3 === 0);
    const ys = mesh.positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...xs)).toBeCloseTo(-STEP_ARROW_PIXEL * 8.5);
    expect(Math.max(...xs)).toBeCloseTo(STEP_ARROW_PIXEL * 8.5);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(STEP_ARROW_PIXEL * STEP_ARROW_HEIGHT);
    // The tip pixel straddles the origin.
    const bottom = [...xs].filter((_, i) => ys[i] === 0);
    expect(Math.min(...bottom)).toBeCloseTo(-STEP_ARROW_PIXEL / 2);
    expect(Math.max(...bottom)).toBeCloseTo(STEP_ARROW_PIXEL / 2);
    expect(new Set(mesh.perVertexHslColors)).toEqual(
      new Set([...STEP_ARROW_RAMP, STEP_ARROW_OUTLINE, STEP_ARROW_GLINT].map((rgb) => STEP_ARROW_PACKED_HSL.get(rgb))),
    );
  });
});

describe('its bounce', () => {
  it('raises the tip from its low over the ground to the bounce over that, once a period', () => {
    expect(stepArrowRaise(0)).toBe(STEP_ARROW_LOW);
    expect(stepArrowRaise(STEP_ARROW_BOUNCE_MS / 2)).toBeCloseTo(STEP_ARROW_LOW + STEP_ARROW_BOUNCE);
    expect(stepArrowRaise(STEP_ARROW_BOUNCE_MS)).toBeCloseTo(STEP_ARROW_LOW);
    expect(stepArrowRaise(STEP_ARROW_BOUNCE_MS * 3 + 200)).toBeCloseTo(stepArrowRaise(200));
    for (let ms = 0; ms < 2000; ms += 37) {
      expect(stepArrowRaise(ms)).toBeGreaterThanOrEqual(STEP_ARROW_LOW);
      expect(stepArrowRaise(ms)).toBeLessThanOrEqual(STEP_ARROW_LOW + STEP_ARROW_BOUNCE + 1e-9);
    }
    expect([STEP_ARROW_LOW, STEP_ARROW_BOUNCE, STEP_ARROW_BOUNCE_MS]).toEqual([0.44, 0.24, 900]);
  });

  it('shrinks and fades its shadow in eight steps as it rises', () => {
    expect(stepArrowShadowStep(0)).toBe(0);
    expect(stepArrowShadowStep(STEP_ARROW_BOUNCE_MS / 2)).toBe(STEP_ARROW_SHADOW_STEPS);
    expect(stepArrowShadow(0)).toEqual({ radius: 0.21, alpha: STEP_ARROW_SHADOW_ALPHA });
    expect(stepArrowShadow(STEP_ARROW_SHADOW_STEPS).radius).toBeCloseTo(0.13);
    expect(stepArrowShadow(STEP_ARROW_SHADOW_STEPS).alpha).toBeCloseTo(0.32 * 0.6);
    const mesh = stepArrowShadowMesh(3);
    expect(stepArrowShadowMesh(3)).toBe(mesh);
    // A 12-gon fanned from its centre, flat on the ground, black at the step's alpha.
    expect(mesh.positions.length).toBe(12 * 9);
    expect(mesh.positions.filter((_, i) => i % 3 === 2).every((z) => z === 0)).toBe(true);
    expect(new Set(mesh.perVertexHslColors)).toEqual(new Set([STEP_ARROW_PACKED_HSL.get(0x000000)]));
    expect(mesh.perVertexAlphas[0]).toBeCloseTo(stepArrowShadow(3).alpha);
    expect(Math.max(...mesh.positions.filter((_, i) => i % 3 === 0))).toBeCloseTo(stepArrowShadow(3).radius);
  });
});

describe('its pop-in', () => {
  it('scales from 0.4 to 1 over 200 ms, and again after 250 ms unseen', () => {
    const pops = new StepArrowPops();
    expect(pops.scale('a', 1000)).toBe(0.4);
    const mid = pops.scale('a', 1100);
    expect(mid).toBeGreaterThan(0.4);
    // Ease-out-back: past full size on its way, then settled.
    expect(Math.max(...[1120, 1140, 1160, 1180].map((ms) => pops.scale('a', ms)))).toBeGreaterThan(1);
    expect(pops.scale('a', 1200)).toBe(1);
    expect(pops.scale('a', 1400)).toBe(1);
    // Another tile pops on its own.
    expect(pops.scale('b', 1400)).toBe(0.4);
    // Seen within 250 ms it stays; unseen longer, it pops again.
    expect(pops.scale('a', 1650)).toBe(1);
    expect(pops.scale('a', 1901)).toBe(0.4);
  });

  it('forgets the tiles unseen long enough to pop again', () => {
    const pops = new StepArrowPops();
    pops.scale('a', 0);
    pops.scale('b', 200);
    pops.prune(260);
    expect(pops.size).toBe(1);
    pops.prune(451);
    expect(pops.size).toBe(0);
  });
});

describe('the 3D arrow', () => {
  /** A camera looking along -y with z up: camera right is east, camera up is world up. */
  const VIEW = new Float32Array([1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1]);

  it('draws its shadow on the ground, then the sprite in the camera plane, both without depth after the tile', () => {
    const [shadow, sprite] = stepArrow3D(VIEW, [31.5, 30.5, 2], 0, 1, LAYERS);
    const common = { kind: 'mesh3d', materialId: 'tile-outline', cullFace: 'none', blend: 'normal', depth: 'none' };
    expect(shadow).toMatchObject({ ...common, meshId: 'step-arrow-shadow-0', zIndex: 15.15 });
    expect(sprite).toMatchObject({ ...common, meshId: 'step-arrow-sprite', zIndex: 15.2 });
    expect(sprite.positions).toBe(stepArrowSpriteMesh().positions);
    expect([...shadow.modelMatrix.slice(12, 15)]).toEqual([31.5, 30.5, expect.closeTo(2.012)]);
    // x along camera right, y along camera up, the tip the low over the ground along camera up.
    expect([...sprite.modelMatrix.slice(0, 3)]).toEqual([1, 0, 0]);
    expect([...sprite.modelMatrix.slice(4, 7)]).toEqual([0, 0, 1]);
    expect([...sprite.modelMatrix.slice(12, 15)]).toEqual([31.5, 30.5, expect.closeTo(2 + STEP_ARROW_LOW)]);
  });

  it('bounces along camera up and scales about its tip with the pop-in', () => {
    const peak = STEP_ARROW_BOUNCE_MS / 2;
    const [shadow, sprite] = stepArrow3D(VIEW, [31.5, 30.5, 0], peak, 0.4, LAYERS);
    expect(sprite.modelMatrix[14]).toBeCloseTo(STEP_ARROW_LOW + STEP_ARROW_BOUNCE);
    expect(shadow.meshId).toBe(`step-arrow-shadow-${STEP_ARROW_SHADOW_STEPS}`);
    expect([...sprite.modelMatrix.slice(0, 3)]).toEqual([expect.closeTo(0.4), 0, 0]);
    expect([...sprite.modelMatrix.slice(4, 7)]).toEqual([0, 0, expect.closeTo(0.4)]);
  });
});

describe('the 2D arrow', () => {
  const center = { x: 400, y: 300 };
  const TILE = 40;
  const delta = ({ x, y }: { x: number; y: number }) => ({ x: x * TILE, y: -y * TILE });

  it('draws the shadow on the ground, then the sprite in the ramp’s colours, its tip raised up the screen', () => {
    const [shadow, ...sprite] = stepArrow2D(center, TILE, delta, 0, 1, LAYERS);
    expect(shadow).toMatchObject({ kind: 'poly2d', zIndex: 15.15, fill: { r: 0, g: 0, b: 0, a: 0.32 } });
    expect(shadow.points).toHaveLength(12);
    expect(shadow.points[0]).toEqual({ x: center.x + 0.21 * TILE, y: center.y });
    expect(sprite.every((quad) => quad.zIndex === 15.2)).toBe(true);
    const ys = sprite.flatMap((quad) => quad.points.map((p) => p.y));
    const xs = sprite.flatMap((quad) => quad.points.map((p) => p.x));
    const px = STEP_ARROW_PIXEL * TILE;
    expect(Math.max(...ys)).toBeCloseTo(center.y - STEP_ARROW_LOW * TILE);
    expect(Math.min(...ys)).toBeCloseTo(center.y - STEP_ARROW_LOW * TILE - STEP_ARROW_HEIGHT * px);
    expect(Math.min(...xs)).toBeCloseTo(center.x - 8.5 * px);
    expect(Math.max(...xs)).toBeCloseTo(center.x + 8.5 * px);
    // Runs of a colour along a row are one quad; every pixel is covered once.
    const area = sprite.reduce((sum, quad) => sum + (quad.points[1].x - quad.points[0].x) * px, 0);
    expect(area).toBeCloseTo(stepArrowPixels().length * px * px);
    expect(sprite.length).toBeLessThan(stepArrowPixels().length);
    const hex = (c: { r: number; g: number; b: number }) =>
      (Math.round(c.r * 255) << 16) | (Math.round(c.g * 255) << 8) | Math.round(c.b * 255);
    expect(new Set(sprite.map((quad) => hex(quad.fill as { r: number; g: number; b: number })))).toEqual(
      new Set([...STEP_ARROW_RAMP, STEP_ARROW_OUTLINE, STEP_ARROW_GLINT]),
    );
  });

  it('bounces and pops as the 3D arrow does, and leaves the shadow out without a ground mapping', () => {
    const peak = stepArrow2D(center, TILE, delta, STEP_ARROW_BOUNCE_MS / 2, 0.5, LAYERS);
    const ys = peak.slice(1).flatMap((quad) => quad.points.map((p) => p.y));
    const bottom = center.y - (STEP_ARROW_LOW + STEP_ARROW_BOUNCE) * TILE;
    expect(Math.max(...ys)).toBeCloseTo(bottom);
    expect(Math.min(...ys)).toBeCloseTo(bottom - STEP_ARROW_HEIGHT * STEP_ARROW_PIXEL * TILE * 0.5);
    expect(peak[0].fill).toMatchObject({ a: expect.closeTo(0.32 * 0.6) });
    const none = stepArrow2D(center, TILE, () => null, 0, 1, LAYERS);
    expect(none.every((quad) => quad.zIndex === 15.2)).toBe(true);
  });
});
