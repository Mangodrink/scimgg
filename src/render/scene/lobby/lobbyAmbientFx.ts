import { mulberry32 } from '../../../core/rng';
import { LOBBY_FLOOR_RADIUS } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import { OSRS_TICK_MS } from '../../../types/simulation';
import { AMBIENT_HAZE_ALPHA } from '../lobbyEffectConfig';
import { lightAtHeight, STATUE_LIGHT_TOP, STATUE_LIGHTS } from './lobbyBossEffects';
import { ARENA_CENTER_X, ARENA_CENTER_Y, type EmbeddedMeshCommand } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

// Sample when building the cached mist. A zero rate keeps the authored
// composition without stopping the scene clock.
function mistSecondsPerTick(): number {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : OSRS_TICK_MS / 1000;
}

// Count, height band (tiles), drift rates for its heaviest and lightest flakes.
const DUST_BANDS = [
  [32, 0.18, 0.65, 0.42, 0.8],
  [20, 0.65, 1.75, 0.65, 1.05],
  [24, 1.75, 3.8, 0.85, 1.26],
  [16, 3.8, STATUE_LIGHT_TOP, 1.02, 1.5],
] as const;

// Each mote is a clipped lozenge, in units of its size.
const DUST_OUTLINE = [
  [1, 0],
  [0.23, 0.67],
  [-0.27, 0.67],
  [-1, 0],
  [-0.23, -0.67],
  [0.27, -0.67],
] as const;

export function buildPlazaDust(baseZ: number, lights = STATUE_LIGHTS) {
  const mesh = createLobbyMeshBuilder();
  const dynamics: number[] = [];
  const corners: number[] = [];
  const rand = mulberry32(0xbbbbbbbb);
  // Continue the deal across bands so their remainders don't all favor the first statue.
  let dealt = 0;
  for (const [count, low, high, slow, fast] of DUST_BANDS) {
    for (let i = 0; i < count && lights.length > 0; i++, dealt++) {
      const height = low + ((i + rand()) / count) * (high - low);
      const z = baseZ + height;
      const light = lightAtHeight(lights[dealt % lights.length], height);
      const radius = light.radius;
      // Sample uniformly by area over the lit shoulder at the grain's height.
      const distance = radius * Math.sqrt(0.4 ** 2 + rand() * (1.1 ** 2 - 0.4 ** 2));
      const angle = rand() * 2 * Math.PI;
      const x = light.x + distance * Math.cos(angle);
      const y = light.y + distance * Math.sin(angle);
      const phase = rand();
      const weight = rand() ** 2;
      const size = (0.048 + weight * 0.022) * (1 - 0.015 * height);
      const rate = fast + (slow - fast) * weight;
      const turn = rand() * 2 * Math.PI;
      const dx = Math.cos(turn) * size;
      const dy = Math.sin(turn) * size;
      const color = packHsl(4, 96 + rand() * 64, 160 + rand() * 38);
      const lightFade = Math.min(1, (STATUE_LIGHT_TOP - height) / (STATUE_LIGHT_TOP - 2.3));
      // All vertices drift about one world center. The tile-coordinate attribute
      // carries offsets in the camera plane for this untextured mesh.
      const vertex = (u: number, v: number, alpha: number) => {
        dynamics.push(radius, rate);
        corners.push(u * dx - v * dy, u * dy + v * dx);
        return mesh.addVertex(x, y, z, light.x, light.y, phase, color, alpha * lightFade);
      };
      // A glint on the upper bevel, softer on the reverse face, fading to clear
      // around the perimeter instead of a hard polygon.
      const core = vertex(-0.09, 0.08, 0.89);
      for (const [u, v] of DUST_OUTLINE) {
        vertex(u * 0.54, v * 0.54, v > 0 ? 0.43 : 0.24);
        vertex(u, v, 0);
      }
      for (let s = 0; s < DUST_OUTLINE.length; s++) {
        const a = core + 1 + s * 2;
        const b = core + 1 + ((s + 1) % DUST_OUTLINE.length) * 2;
        mesh.indices.push(core, a, b, a, a + 1, b + 1, a, b + 1, b);
      }
    }
  }
  const command = mesh.toCommand('lobby-plaza-dust', 9, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
  });
  return { ...command, uvs: new Float32Array(dynamics), tileCoords: new Float32Array(corners) };
}

// Join each new sample to the preceding row. The large clear corners of
// the mist planes need no fragment work, even when viewed from below.
function joinHazeCell(mesh: ReturnType<typeof createLobbyMeshBuilder>, a: number, steps: number) {
  const b = a - steps - 1;
  const { alphas } = mesh;
  if (alphas[b - 1] || alphas[a - 1] || alphas[a] || alphas[b]) {
    mesh.indices.push(b - 1, a - 1, a, b - 1, a, b);
  }
}

export function buildAmbientHaze(baseZ: number): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  // Separate banks beyond the ruins. Some drift below the glass; leave
  // stretches of open sky between them instead of wrapping a horizon.
  // East, north, height, horizontal and vertical reach, rise across a half-width, strength.
  const banks = [
    [-33, 62, 5, 49, 22, 13, 1],
    [18, 70, -9, 46, 19, 6, 0.7],
    [65, 26, 10, 42, 24, -8, 0.56],
    [58, -42, -8, 50, 26, 14, 0.86],
    [14, -72, 18, 38, 18, -12, 0.44],
    [-44, -57, -6, 54, 23, -15, 0.84],
    [-72, 12, 9, 43, 25, 11, 0.62],
  ];
  const color = packHsl(0, 128, 48);
  const steps = 12;
  for (const [east, north, height, width, depth, rise, strength] of banks) {
    const distance = Math.hypot(east, north);
    for (let i = 0; i <= steps; i++) {
      const u = (2 * i) / steps - 1;
      const x = ARENA_CENTER_X + east - (north / distance) * width * u;
      const y = ARENA_CENTER_Y + north + (east / distance) * width * u;
      for (let j = 0; j <= steps; j++) {
        const v = (2 * j) / steps - 1;
        const z = baseZ + height + rise * u + depth * v;
        const weight = strength * Math.max(0, 1 - u * u - v * v) ** 3;
        const a = mesh.addVertex(x, y, z, 0, 0, 1, color, AMBIENT_HAZE_ALPHA * weight);
        if (i && j) joinHazeCell(mesh, a, steps);
      }
    }
  }

  return mesh.toCommand('lobby-ambient-haze', 4, { depth: 'read', blend: 'normal' });
}

export function buildGroundMist(baseZ: number, lights = STATUE_LIGHTS): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  // Occlude just the light beneath the feet. One translucent
  // contact leaves the glass visible and doesn't depend on Statue Beams.
  const contact = packHsl(248, 128, 2);
  for (const { x, y, displaySize } of lights) {
    mesh.addFalloff(x, y, baseZ, displaySize * 0.29, contact, AMBIENT_HAZE_ALPHA);
  }

  // Sample the moving field equally along both axes so the wisps have
  // the same detail from above as they do looking across the glass.
  const extent = LOBBY_FLOOR_RADIUS + 1;
  const steps = extent * 2 * 3;
  for (let i = 0; i <= steps; i++) {
    const u = i / 3 - extent;
    for (let j = 0; j <= steps; j++) {
      const v = j / 3 - extent;
      // Spend the outermost samples on a soft tail beyond the last
      // walkable tile, without thinning the moving field on the glass.
      const distance = Math.hypot(u, v);
      const outside = Math.min(1, Math.max(0, distance - LOBBY_FLOOR_RADIUS));
      const scale = outside ? 1 + (3 * outside) / distance : 1;
      const dx = u * scale;
      const dy = v * scale;
      const x = ARENA_CENTER_X + dx;
      const y = ARENA_CENTER_Y + dy;
      // Ash in the foreground picks up a warmer, longer reflection under
      // each shaft. Use the nearest light rather than stacking the spill.
      let spill = 0;
      for (const { focus, radius } of lights) {
        const u = (x - focus.x) / (radius * 1.16);
        const v = (y - focus.y + 0.9) / (radius * 2.1);
        spill = Math.max(spill, 1 - u * u - v * v);
      }
      // The shafts tint the mist, but only the moving current changes
      // its density inside the arena. Fade beyond the last tile centers.
      const rim = Math.max(0, Math.min(1, (distance - LOBBY_FLOOR_RADIUS + 3) / 3));
      const color = packHsl(252, 52 + 88 * spill, 126 - 46 * rim + 32 * spill);
      const alpha = AMBIENT_HAZE_ALPHA * 0.45 * (1 - outside);
      // Scene effect 13 uses the plane offset for the current. The upright
      // normals on the contacts keep those vertices fixed to the glass.
      const a = mesh.addVertex(x, y, baseZ + 0.06, dx, dy, 0, color, alpha);
      if (i && j) joinHazeCell(mesh, a, steps);
    }
  }
  return mesh.toCommand('lobby-ground-mist', 4, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [13, mistSecondsPerTick(), 0, 0] },
  });
}
