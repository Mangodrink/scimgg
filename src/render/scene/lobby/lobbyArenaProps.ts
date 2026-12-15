import { mulberry32 } from '../../../core/rng';
import { packHsl } from '../../../rs/util/ColorUtil';
import { OSRS_TICK_MS } from '../../../types/simulation';
import { DEBRIS_ALPHA } from '../lobbyEffectConfig';
import { jitterLuminance } from './lobbyColorUtils';
import { ARENA_CENTER_X, ARENA_CENTER_Y, type EmbeddedMeshCommand, faceLuminanceShift } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

const basalt = packHsl(235, 32, 5);
const shaft = packHsl(234, 32, 14);
const fracture = packHsl(2, 64, 30);

// Offset from arrival (east, north, up), length, tilt from horizontal, radius.
const columns = [
  // Broken ends drifting below the glass.
  [17.5, 2.7, -5.3, 4.2, 0.25, 0.62],
  [-17.35, 4.6, -2.9, 3.3, -0.32, 0.47],
  [-13, -11.6, -2.1, 2.6, 0.16, 0.46],
  [7.2, -16.4, -1.6, 3.8, -0.72, 0.55],
  [-14.7, 10.6, -9.5, 3.8, -0.46, 0.64],
  [17.9, 0, -7.6, 3.1, -1.1, 0.45],
  // The rest of the ruin, well beyond the edge. Vary both the gaps
  // and the depth; leave the sky directly behind each statue open.
  [-28.5, 27, 2.6, 7.6, 1.62, 0.98],
  [-31.5, 40, 2.5, 2.6, -0.48, 0.56],
  [-18, 58, 8.6, 3.2, 0.56, 0.58],
  [18, 51, 7.8, 5.1, 1.83, 0.65],
  [31, 24, 6.3, 5.1, -0.43, 0.71],
  [44, -14, 4, 5.8, 1.72, 0.67],
  [35, -34, 2.6, 5.5, -0.42, 0.75],
  [17, -39, 9.8, 5.6, -1.34, 0.72],
  [-14, -51, 1.4, 3.5, 0.71, 0.62],
  [-35, -23, 4.2, 5, 1.18, 0.68],
  [-48, -19, 3.4, 2.8, -0.28, 0.49],
];

/**
 * Each fragment rolls slowly about its own long axis as one rigid piece,
 * so the shaft stays put while its facets and broken ends turn.
 * Shader mode 14 reads, per vertex:
 * - normal: the anchor, the center of the collar end, on the axis;
 * - uv: the signed rate in radians per second times (run, rise), the axis
 *   direction across the outward direction from the arena center, which the
 *   shader derives from the anchor and u_animParams.zw.
 */
export function buildFallenColumnsMesh(baseZ: number) {
  const mesh = createLobbyMeshBuilder();
  const spins: number[] = [];
  const rand = mulberry32(0x3c6ef372);
  // A separate stream, so the broken ends keep their shapes and colors.
  const spin = mulberry32(0x9e3779b9);
  for (const [index, [east, north, height, length, tilt, radius]] of columns.entries()) {
    const distance = Math.hypot(east, north);
    const dx = east / distance;
    const dy = north / distance;
    const rise = Math.sin(tilt);
    const run = Math.cos(tilt);
    const alpha = 0.16 / Math.max(1, distance / 38, -height / 4);
    const anchor = { x: ARENA_CENTER_X + east, y: ARENA_CENTER_Y + north, z: baseZ + height };
    // 80–144 seconds per turn, alternating direction.
    const degreesPerSecond = (2.5 + 2 * spin()) * (index % 2 ? -1 : 1);
    const rate = (degreesPerSecond * Math.PI) / 180;
    // A short beveled collar catches light at one broken end.
    const profile = [
      { scale: 1.12, offsets: Array.from({ length: 8 }, () => rand() * 0.34) },
      { scale: 1.12, offsets: Array<number>(8).fill(0.62) },
      { scale: 1, offsets: Array<number>(8).fill(0.84) },
      { scale: 1, offsets: Array.from({ length: 8 }, () => length - rand() * radius * 1.45) },
    ];
    const rim = (corner: number, ring: number, color: number) => {
      const { offsets, scale } = profile[ring];
      const along = offsets[corner];
      const angle = (Math.PI * corner) / 4;
      const r = Math.cos(angle) * radius * scale;
      // Rotate the shaft and its cross section together so even nearly
      // upright pieces have a round break rather than a sheared end.
      const h = Math.sin(angle) * radius * scale;
      const tangent = along * run - h * rise;
      return {
        x: anchor.x + dx * r - dy * tangent,
        y: anchor.y + dy * r + dx * tangent,
        z: anchor.z + h * run + along * rise,
        nx: anchor.x,
        ny: anchor.y,
        nz: anchor.z,
        color,
        alpha,
      };
    };
    const start = mesh.vIdx();
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const angle = (Math.PI * (i + 0.5)) / 4;
      const r = Math.cos(angle);
      const h = Math.sin(angle);
      const light = faceLuminanceShift(dx * r + dy * h * rise, dy * r - dx * h * rise, h * run);
      const color = jitterLuminance(shaft, light * 6);
      const bevel = jitterLuminance(fracture, light * 7 + 12);
      mesh.addQuad(rim(i, 0, color), rim(i, 1, color), rim(j, 1, color), rim(j, 0, color));
      mesh.addQuad(rim(i, 1, bevel), rim(i, 2, bevel), rim(j, 2, bevel), rim(j, 1, bevel));
      mesh.addQuad(rim(i, 2, color), rim(i, 3, color), rim(j, 3, color), rim(j, 2, color));
    }
    for (const ring of [0, 3]) {
      const first = mesh.vIdx();
      for (let i = 0; i < 8; i++) {
        const p = rim(i, ring, jitterLuminance(fracture, rand() * 24 - 8));
        const v = mesh.addVertex(p.x, p.y, p.z, p.nx, p.ny, p.nz, p.color, p.alpha);
        if (i >= 2) mesh.indices.push(first, v - 1, v);
      }
    }
    for (let v = start; v < mesh.vIdx(); v++) spins.push(rate * run, rate * rise);
  }
  const command = mesh.toCommand('lobby-fallen-columns', 0, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    // Like the plaza dust, the ruins keep turning under reduced motion.
    uniforms: { u_animParams: [14, OSRS_TICK_MS / 1000, ARENA_CENTER_X, ARENA_CENTER_Y] },
  });
  return { ...command, uvs: new Float32Array(spins) };
}

// Offsets from arrival and radius, from the gallery to the rear panes.
// A handful of broken edges with a loose chip or two, not a ring of gravel.
const stones = [
  [4.3, 7.1, 0.19],
  [-6.9, 5.4, 0.24],
  [-6.4, 5.1, 0.07],
  [10.6, 2.3, 0.4],
  [9.9, 1.92, 0.1],
  [9.55, 1.8, 0.16],
  [5.2, 1.1, 0.11],
  [-8.9, 0.45, 0.12],
  [-8.9, -0.8, 0.38],
  [-8.55, -1.27, 0.09],
  [-8.24, -1.42, 0.15],
  [-5.45, -1.5, 0.31],
  [-5.69, -1.92, 0.13],
  [7.9, -2.2, 0.13],
  [-4.83, -2.4, 0.06],
  [4.68, -3.41, 0.08],
  [4.9, -3.85, 0.36],
  [4.44, -4.15, 0.16],
  [5.35, -4.5, 0.08],
  [10.4, -4.9, 0.33],
  [-4.65, -5.2, 0.22],
  [10, -5.4, 0.17],
  [-5.1, -5.47, 0.08],
  [-8.1, -6.5, 0.18],
  [-6.3, -10.8, 0.3],
  [-5.8, -11.3, 0.11],
  [4.6, -13.3, 0.18],
];

export function buildDebrisMesh(baseZ: number): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  const rand = mulberry32(0x51f0ab12);
  for (const [dx, dy, r] of stones) {
    const x = ARENA_CENTER_X + dx;
    const y = ARENA_CENTER_Y + dy;
    const height = r * (0.54 + 0.42 * rand());
    const angle = rand() * Math.PI * 2;
    const width = 0.62 + 0.36 * rand();
    const sides = 4 + Math.floor(rand() * 3);
    const points = Array.from({ length: sides }, (_, i) => {
      const t = ((i + rand() * 0.3) * 2 * Math.PI) / sides;
      const u = r * Math.cos(t);
      const v = r * width * Math.sin(t);
      const dx = u * Math.cos(angle) - v * Math.sin(angle);
      const dy = u * Math.sin(angle) + v * Math.cos(angle);
      const inset = 0.54 + 0.38 * rand();
      return {
        foot: { x: x + dx, y: y + dy, z: baseZ },
        top: { x: x + dx * inset, y: y + dy * inset, z: baseZ + height * (0.72 + 0.28 * Math.cos(t)) },
      };
    });
    const vertex = (p: (typeof points)[number]['foot'], color: number) =>
      mesh.addVertex(p.x, p.y, p.z, 0, 0, 1, color, DEBRIS_ALPHA);
    const tone = rand() * 10 - 4;
    for (const [i, a] of points.entries()) {
      const b = points[(i + 1) % sides];
      const light = faceLuminanceShift((b.foot.y - a.foot.y) / r, (a.foot.x - b.foot.x) / r, 0.2);
      const side = vertex(a.foot, basalt);
      vertex(b.foot, basalt);
      const wall = jitterLuminance(basalt, light * 2 + tone + 8);
      vertex(b.top, wall);
      vertex(a.top, wall);
      mesh.indices.push(side, side + 1, side + 2, side, side + 2, side + 3);
      const color = jitterLuminance(fracture, light * 3 + tone - 4);
      const cap = vertex(a.top, color);
      vertex(b.top, color);
      vertex({ x, y, z: baseZ + height }, color);
      mesh.indices.push(cap, cap + 1, cap + 2);
    }
  }
  const command = mesh.toCommand('lobby-debris', 0, { depth: 'read', blend: 'normal' });
  command.cullFace = 'back';
  return command;
}
