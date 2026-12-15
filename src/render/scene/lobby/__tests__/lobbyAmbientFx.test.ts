import { afterEach, expect, it, vi } from 'vitest';
import { createLobbyArenaConfig } from '../../../../encounters/lobby/LobbyEncounter';
import {
  LOBBY_CENTER,
  LOBBY_FLOOR_RADIUS,
  LOBBY_STATUE_SIZE,
  lobbyGalleryLayout,
} from '../../../../encounters/lobby/metadata';
import { buildAmbientHaze, buildGroundMist, buildPlazaDust } from '../lobbyAmbientFx';
import { getStatueLights, lightAtHeight, STATUE_LIGHT_TOP } from '../lobbyBossEffects';

afterEach(() => vi.unstubAllGlobals());

it('keeps the distant haze behind the gallery with banks above and below the glass', () => {
  const baseZ = 2.5;
  const sky = buildAmbientHaze(baseZ);
  const heights = [];
  const peak = Math.max(...(sky.perVertexAlphas ?? []));
  for (let i = 0; i < sky.positions.length; i += 3) {
    const [x, y, z] = sky.positions.subarray(i, i + 3);
    expect(Math.hypot(x - LOBBY_CENTER.x, y - LOBBY_CENTER.y)).toBeGreaterThan(LOBBY_FLOOR_RADIUS * 3);
    if ((sky.perVertexAlphas?.[i / 3] ?? 0) > peak * 0.75) heights.push(z - baseZ);
  }
  expect(Math.min(...heights)).toBeLessThan(-4);
  expect(Math.max(...heights)).toBeGreaterThan(4);
});

it('carries the same base mist over every pane including arrival, with a feathered outer edge', () => {
  const baseZ = 2.5;
  const mist = buildGroundMist(baseZ);
  const tiles = new Set<string>();
  const densities = new Set<number>();
  const fringe = new Set<number>();
  let clearEdge = false;
  for (let i = 0; i < mist.positions.length; i += 3) {
    const [x, y, z] = mist.positions.subarray(i, i + 3);
    // The shader folds the mist but leaves the contacts on the glass.
    if (z === baseZ) {
      expect(mist.normals[i + 2]).toBe(1);
      continue;
    }
    const alpha = mist.perVertexAlphas?.[i / 3] ?? 1;
    const distance = Math.hypot(x - LOBBY_CENTER.x, y - LOBBY_CENTER.y);
    if (alpha === 0) clearEdge = true;
    if (distance > LOBBY_FLOOR_RADIUS + 1 && alpha > 0) fringe.add(alpha);
    if (distance > LOBBY_FLOOR_RADIUS) continue;
    if (alpha <= 0 || alpha >= 0.2 || z < baseZ || z > baseZ + 0.25 || mist.normals[i + 2] !== 0) {
      throw new Error(`Unexpected ground mist at ${x},${y}: height ${z - baseZ}, alpha ${alpha}`);
    }
    if (x % 1 === 0.5 && y % 1 === 0.5) {
      tiles.add(`${Math.floor(x)},${Math.floor(y)}`);
      densities.add(alpha);
    }
  }
  expect(clearEdge).toBe(true);
  expect(tiles).toEqual(createLobbyArenaConfig([]).walkableTiles);
  expect(densities.size).toBe(1);
  expect(fringe.size).toBeGreaterThan(1);
  expect(Math.max(...fringe)).toBeLessThan(Math.min(...densities));
});

it('picks up more light under a beam without double-lighting overlaps', () => {
  const [light] = getStatueLights([{ x: LOBBY_CENTER.x, y: LOBBY_CENTER.y + 8, facingAngle: 0 }]);
  const sample = (lights: (typeof light)[]) => {
    const { positions, perVertexHslColors } = buildGroundMist(0, lights);
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i] === light.x && positions[i + 1] === light.y && positions[i + 2] > 0) {
        return perVertexHslColors[i / 3] & 0x7f;
      }
    }
    throw new Error('Missing ground mist under the beam');
  };
  const lit = sample([light]);
  expect(lit).toBeGreaterThan(sample([]));
  expect(lit).toBe(sample([light, light]));
});

it('keeps the same mist and lighting when reduced motion stops the current', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const current = buildGroundMist(0);
  expect(current.shaderId).toBe('scene-effects');
  expect(current.uniforms?.u_animParams).toEqual([13, expect.any(Number), 0, 0]);
  expect((current.uniforms?.u_animParams as number[])[1]).toBeGreaterThan(0);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const still = buildGroundMist(0);
  expect(still.uniforms?.u_animParams).toEqual([13, 0, 0, 0]);
  expect(still.positions).toEqual(current.positions);
  expect(still.perVertexAlphas).toEqual(current.perVertexAlphas);
  expect(still.perVertexHslColors).toEqual(current.perVertexHslColors);
});

it.each([5, 8])('shares the fixed dust budget evenly across %i statues in every height band', (statueCount) => {
  const baseZ = 2.5;
  const lights = getStatueLights(
    lobbyGalleryLayout(statueCount).stations.map(({ position, facingAngle }) => ({
      x: position[0] + LOBBY_STATUE_SIZE / 2,
      y: position[1] + LOBBY_STATUE_SIZE / 2,
      facingAngle,
      beamFocusForward: 0.44,
    })),
  );
  const mesh = buildPlazaDust(baseZ, lights);
  const counts = Array.from({ length: 4 }, () => Array<number>(statueCount).fill(0));
  const centers = new Set<string>();
  for (let v = 0; v < mesh.positions.length; v += 3) {
    // Billboard vertices share a mote's world center, regardless of its shape.
    const [x, y, z] = mesh.positions.subarray(v, v + 3);
    const key = `${x},${y},${z}`;
    if (centers.has(key)) continue;
    centers.add(key);
    const height = z - baseZ;
    // Each mote drifts about its own statue's leaning axis at the mote's height.
    const axes = lights.map((light) => lightAtHeight(light, height));
    const [cx, cy] = [mesh.normals[v], mesh.normals[v + 1]];
    const owner = axes.findIndex((axis) => Math.hypot(axis.x - cx, axis.y - cy) < 1e-4);
    expect(owner).toBeGreaterThanOrEqual(0);
    const radius = mesh.uvs[(v / 3) * 2];
    expect(radius).toBeCloseTo(axes[owner].radius, 5);
    const shoulder = Math.hypot(x - cx, y - cy) / radius;
    expect(shoulder).toBeGreaterThanOrEqual(0.4 - 1e-5);
    expect(shoulder).toBeLessThanOrEqual(1.1 + 1e-5);
    const band = [0.65, 1.75, 3.8, STATUE_LIGHT_TOP].findIndex((high) => height < high);
    counts[band][owner]++;
  }
  expect(centers.size).toBe(92);
  expect(counts.map((band) => band.reduce((a, b) => a + b, 0))).toEqual([32, 20, 24, 16]);
  const totals = lights.map((_, i) => counts.reduce((sum, band) => sum + band[i], 0));
  for (const allocation of [...counts, totals]) {
    expect(Math.max(...allocation) - Math.min(...allocation)).toBeLessThanOrEqual(1);
  }
});

it('leaves the plaza clear without statue lights', () => {
  expect(buildPlazaDust(0, []).positions).toHaveLength(0);
});
