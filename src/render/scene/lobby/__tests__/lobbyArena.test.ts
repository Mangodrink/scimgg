import { afterEach, expect, it, vi } from 'vitest';
import { createLobbyArenaConfig } from '../../../../encounters/lobby/LobbyEncounter';
import {
  LOBBY_CENTER,
  LOBBY_FLOOR_RADIUS,
  LOBBY_STATUE_SIZE,
  lobbyGalleryLayout,
} from '../../../../encounters/lobby/metadata';
import { OSRS_TICK_MS } from '../../../../types/simulation';
import type { RenderQueue } from '../../../core/commands';
import { getLobbyEffectDefaults } from '../../lobbyEffectConfig';
import { buildGroundMist, buildPlazaDust } from '../lobbyAmbientFx';
import { buildArenaFloor } from '../lobbyArenaBase';
import { buildDebrisMesh, buildFallenColumnsMesh } from '../lobbyArenaProps';
import { LobbyArenaRenderer } from '../lobbyArenaRenderer';
import { buildStatueBeams, getStatueLights, STATUE_LIGHTS } from '../lobbyBossEffects';
import type { EmbeddedMeshCommand } from '../lobbyConstants';

const baseZ = 2.5;

afterEach(() => vi.unstubAllGlobals());

it('covers the playable tiles with overlapping low-opacity glass faces, not opaque paving', () => {
  const floor = buildArenaFloor(baseZ);
  expect(floor.depth).toBe('read');
  expect(floor.blend).toBe('normal');
  expect(floor.perVertexAlphas).toHaveLength(floor.positions.length / 3);
  expect(floor.perVertexAlphas?.every((a) => a > 0 && a <= 0.03)).toBe(true);
  expect(Math.max(...(floor.perVertexAlphas ?? []))).toBeCloseTo(getLobbyEffectDefaults().arenaFloorTiles);
  const panes = new Set<string>();
  const depths = new Set<number>();
  for (let i = 0; i < floor.positions.length; i += 3) {
    const [x, y, z] = floor.positions.subarray(i, i + 3);
    depths.add(z);
    if (z === baseZ && !Number.isInteger(x) && !Number.isInteger(y)) {
      panes.add(`${Math.floor(x)},${Math.floor(y)}`);
    }
  }
  expect(depths.size).toBeGreaterThanOrEqual(3);
  expect(panes).toEqual(createLobbyArenaConfig([]).walkableTiles);
});

type Vec3 = [number, number, number];

const columnParams = [14, OSRS_TICK_MS / 1000, LOBBY_CENTER.x, LOBBY_CENTER.y];

// Groups the column vertices by the axis point (normal) and rolling rate (uv)
// that shader mode 14 turns them with, and decodes each piece's axis: uv is
// the signed rate times (run, rise) across the outward direction.
function columnPieces(columns: ReturnType<typeof buildFallenColumnsMesh>) {
  const key = (v: number) => `${columns.normals.subarray(v * 3, v * 3 + 3)}|${columns.uvs.subarray(v * 2, v * 2 + 2)}`;
  const indices = columns.indices ?? [];
  let sheared = 0;
  for (let i = 0; i < indices.length; i += 3) {
    if (key(indices[i + 1]) !== key(indices[i]) || key(indices[i + 2]) !== key(indices[i])) sheared++;
  }
  // A different axis or rate on even one cap or bevel face shears it off over time.
  expect(sheared).toBe(0);
  const pieces = new Map<string, { anchor: Vec3; spin: number[]; vertices: Vec3[] }>();
  for (let v = 0; v < columns.positions.length / 3; v++) {
    const piece = pieces.get(key(v)) ?? {
      anchor: [...columns.normals.subarray(v * 3, v * 3 + 3)] as Vec3,
      spin: [...columns.uvs.subarray(v * 2, v * 2 + 2)],
      vertices: [],
    };
    piece.vertices.push([...columns.positions.subarray(v * 3, v * 3 + 3)] as Vec3);
    pieces.set(key(v), piece);
  }
  return [...pieces.values()].map(({ anchor, spin, vertices }) => {
    const [x, y] = [anchor[0] - LOBBY_CENTER.x, anchor[1] - LOBBY_CENTER.y];
    const distance = Math.hypot(x, y);
    const speed = Math.hypot(spin[0], spin[1]);
    const axis = [(-y * spin[0]) / distance, (x * spin[0]) / distance, spin[1]].map((a) => a / speed);
    // Each vertex circles the point of the axis beside it.
    const orbits = vertices.map((vertex) => {
      const along = vertex.reduce((sum, v, a) => sum + (v - anchor[a]) * axis[a], 0);
      const center = anchor.map((p, a) => p + axis[a] * along);
      return { vertex, along, center, radius: Math.hypot(...vertex.map((v, a) => v - center[a])) };
    });
    return { speed, near: distance < 20, orbits };
  });
}

it('keeps the broken shafts below the glass and the distant ruins beyond it at every angle', () => {
  const columns = buildFallenColumnsMesh(baseZ);
  expect(columns.shaderId).toBe('scene-effects');
  expect(columns.uniforms?.u_animParams).toEqual(columnParams);
  const { walkableTiles } = createLobbyArenaConfig([]);
  if (!walkableTiles) throw new Error('Lobby requires walkable tiles');
  // Every corner of every walkable tile lies within this distance of the center.
  const tileReach = Math.max(
    ...[...walkableTiles].map((tile) => {
      const [x, y] = tile.split(',').map(Number);
      const dx = Math.max(Math.abs(x - LOBBY_CENTER.x), Math.abs(x + 1 - LOBBY_CENTER.x));
      const dy = Math.max(Math.abs(y - LOBBY_CENTER.y), Math.abs(y + 1 - LOBBY_CENTER.y));
      return Math.hypot(dx, dy);
    }),
  );
  expect(tileReach).toBeLessThanOrEqual(LOBBY_FLOOR_RADIUS + Math.SQRT1_2);
  const submerged = new Set<number>();
  const distant = new Set<string>();
  for (const { near, orbits } of columnPieces(columns)) {
    let clearance = Number.POSITIVE_INFINITY;
    let top = Number.NEGATIVE_INFINITY;
    for (const { vertex, center, radius } of orbits) {
      // At every angle a vertex stays within its orbit radius of the axis.
      clearance = Math.min(clearance, Math.hypot(center[0] - LOBBY_CENTER.x, center[1] - LOBBY_CENTER.y) - radius);
      top = Math.max(top, center[2] + radius);
      const dx = vertex[0] - LOBBY_CENTER.x;
      const dy = vertex[1] - LOBBY_CENTER.y;
      if (near) submerged.add(Math.sign(dx));
      else if (vertex[2] > baseZ) distant.add(`${Math.sign(dx)},${Math.sign(dy)}`);
    }
    if (near) {
      expect(clearance).toBeGreaterThan(LOBBY_FLOOR_RADIUS + Math.SQRT1_2);
      expect(top).toBeLessThan(baseZ);
    } else {
      expect(clearance).toBeGreaterThan(32);
    }
  }
  expect(submerged).toEqual(new Set([-1, 1]));
  expect(distant).toEqual(new Set(['-1,-1', '-1,1', '1,-1', '1,1']));
});

it('rolls each broken column about its own long axis at a slow rate of its own', () => {
  const pieces = columnPieces(buildFallenColumnsMesh(baseZ));
  const directions = { near: new Set<number>(), far: new Set<number>() };
  for (const { speed, near, orbits } of pieces) {
    expect((speed * 180) / Math.PI).toBeGreaterThanOrEqual(2.5);
    expect((speed * 180) / Math.PI).toBeLessThanOrEqual(4.5);
    // Only the shaft's own centerline keeps every facet, collar and broken
    // end at one of two radii, so the piece turns in place.
    const radii = orbits.map(({ radius }) => radius);
    const [narrow, wide] = [Math.min(...radii), Math.max(...radii)];
    expect(narrow).toBeGreaterThan(0.4);
    expect(radii.filter((r) => Math.min(r - narrow, wide - r) > 1e-4)).toEqual([]);
    // The rate's sign: the turn about the shaft from its collar to its break.
    directions[near ? 'near' : 'far'].add(Math.sign(orbits.reduce((sum, { along }) => sum + along, 0)));
  }
  expect(directions).toEqual({ near: new Set([-1, 1]), far: new Set([-1, 1]) });
  expect(new Set(pieces.map(({ speed }) => speed)).size).toBe(pieces.length);
});

it('keeps the columns turning on the game clock whatever the reduced-motion preference', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const standard = buildFallenColumnsMesh(baseZ);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const reduced = buildFallenColumnsMesh(baseZ);
  for (const columns of [standard, reduced]) {
    expect(columns.uniforms?.u_animParams).toEqual(columnParams);
  }
  expect(reduced.positions).toEqual(standard.positions);
  // The axes, rates and faint alpha stay as authored.
  expect(reduced.normals).toEqual(standard.normals);
  expect(reduced.uvs).toEqual(standard.uvs);
  expect(reduced.perVertexAlphas).toEqual(standard.perVertexAlphas);
  expect(reduced.perVertexHslColors).toEqual(standard.perVertexHslColors);
});

it('rests the rubble on the glass either side of the open approach', () => {
  const debris = buildDebrisMesh(baseZ);
  const { walkableTiles } = createLobbyArenaConfig([]);
  if (!walkableTiles) throw new Error('Lobby requires walkable tiles');
  const stoneAlpha = getLobbyEffectDefaults().debris;
  expect(Math.max(...(debris.perVertexAlphas ?? []))).toBeCloseTo(stoneAlpha);
  const feet = new Set<number>();
  const tops = new Set<number>();
  for (let i = 0; i < debris.positions.length; i += 3) {
    const [x, y, z] = debris.positions.subarray(i, i + 3);
    expect(walkableTiles.has(`${Math.floor(x)},${Math.floor(y)}`)).toBe(true);
    expect(Math.abs(x - LOBBY_CENTER.x)).toBeGreaterThan(4);
    expect(z).toBeGreaterThanOrEqual(baseZ);
    expect(z).toBeLessThan(baseZ + 0.5);
    expect(debris.perVertexAlphas?.[i / 3]).toBeCloseTo(stoneAlpha);
    if (y >= LOBBY_CENTER.y) continue;
    const side = Math.sign(x - LOBBY_CENTER.x);
    if (z === baseZ) feet.add(side);
    if (z > baseZ + 0.15) tops.add(side);
  }
  expect(feet).toEqual(new Set([-1, 1]));
  expect(tops).toEqual(feet);
});

it('scatters stable, solid fragments from the rear panes to the gallery without entering statue footprints', () => {
  const debris = buildDebrisMesh(baseZ);
  expect(buildDebrisMesh(baseZ).positions).toEqual(debris.positions);
  const regions = new Set<string>();
  for (let i = 0; i < debris.positions.length; i += 3) {
    const [x, y, z] = debris.positions.subarray(i, i + 3);
    if (z === baseZ) continue;
    for (const station of STATUE_LIGHTS) {
      if (Math.max(Math.abs(x - station.x), Math.abs(y - station.y)) < LOBBY_STATUE_SIZE / 2) {
        throw new Error(`Fragment inside statue footprint at ${x},${y}`);
      }
    }
    const offset = y - LOBBY_CENTER.y;
    const zone = offset < -8 ? 'rear' : offset < -3 ? 'near' : offset < 3 ? 'sides' : 'gallery';
    regions.add(`${x < LOBBY_CENTER.x ? 'west' : 'east'}-${zone}`);
  }
  expect(regions.size).toBe(8);
});

it.each([7, 8])('casts one backlight per station and grounds all %i statues independently', (count) => {
  const centers = lobbyGalleryLayout(count).stations.map(({ position, facingAngle }) => ({
    x: position[0] + LOBBY_STATUE_SIZE / 2,
    y: position[1] + LOBBY_STATUE_SIZE / 2,
    facingAngle,
  }));
  const lights = getStatueLights(centers);
  for (const [i, { focus, radius, displaySize }] of lights.entries()) {
    expect(radius * 2).toBeGreaterThan(displaySize);
    const next = lights[i + 1];
    if (next) {
      const gap = Math.hypot(next.focus.x - focus.x, next.focus.y - focus.y);
      expect(radius + next.radius).toBeLessThanOrEqual(gap);
    }
  }
  const haze = buildGroundMist(baseZ, lights);
  const contacts: string[] = [];
  for (let i = 0; i < haze.positions.length; i += 3) {
    const [x, y, z] = haze.positions.subarray(i, i + 3);
    const alpha = haze.perVertexAlphas?.[i / 3];
    if (z !== baseZ || !alpha) continue;
    // One translucent contact per footprint, with no bright spill or
    // stacked shadows remaining when the beams are turned off.
    expect(alpha).toBeLessThan(0.5);
    expect(haze.perVertexHslColors[i / 3] & 0x7f).toBeLessThan(8);
    contacts.push(`${x},${y}`);
  }
  expect(contacts.sort()).toEqual(centers.map(({ x, y }) => `${x},${y}`).sort());

  const beams = buildStatueBeams(baseZ, lights);
  expect(beams.cullFace).toBe('front');
  const peak = Math.max(...(beams.perVertexAlphas ?? []));
  expect(peak).toBeCloseTo(getLobbyEffectDefaults().statueBeams);
  // Sample the east edge of each brightest cross-section.
  let station = 0;
  for (let i = 0; i < beams.positions.length; i += 3) {
    if (beams.perVertexAlphas?.[i / 3] !== peak || beams.normals[i] !== 1) continue;
    const [x, y, z] = beams.positions.subarray(i, i + 3);
    expect(x - lights[station].radius).toBeCloseTo(centers[station].x);
    expect(y).toBeCloseTo(centers[station].y);
    expect(z).toBeGreaterThan(baseZ);
    station++;
  }
  expect(station).toBe(count);
});

it('aims the light forward without moving the footprint', () => {
  const [light] = getStatueLights([{ x: 4.5, y: 6.5, facingAngle: 512, beamFocusForward: 0.44 }]);
  expect([light.x, light.y]).toEqual([4.5, 6.5]);
  expect(light.focus.x).toBeCloseTo(4.06);
  expect(light.focus.y).toBeCloseTo(6.5);
});

it('fits the closer optical gap even beside a wide aisle, and scales unconstrained lights to the statue', () => {
  const station = { x: 0, y: 0, facingAngle: 512 };
  const neighbor = { ...station, x: 5, beamFocusForward: 1 };
  const [left, middle] = getStatueLights([station, neighbor, { ...station, x: 14 }]);
  const gap = middle.focus.x - left.focus.x;
  expect(left.radius * 2).toBeLessThanOrEqual(gap);
  expect(middle.radius * 2).toBeLessThanOrEqual(gap);
  expect(middle.radius).toBe(getStatueLights([station, neighbor])[1].radius);
  const [small, large] = getStatueLights([
    { ...station, displaySize: 2 },
    { ...station, x: 10, displaySize: 3 },
  ]);
  expect(small.radius).toBeLessThan(large.radius);
});

it('leans through the statue, concentrating the light behind the body with a faint reflection below', () => {
  const [light] = getStatueLights([{ x: 0, y: 0, facingAngle: 0 }]);
  const beams = buildStatueBeams(baseZ, [light]);
  const rings = [];
  for (let i = 0; i < beams.positions.length; i += 3) {
    if (beams.normals[i + 1] !== 1) continue;
    rings.push({
      x: beams.positions[i],
      height: beams.positions[i + 2] - baseZ,
      radius: beams.positions[i + 1] - light.focus.y,
      alpha: beams.perVertexAlphas?.[i / 3] ?? 1,
    });
  }
  const peakAlpha = Math.max(...(beams.perVertexAlphas ?? []));
  const peak = rings.findIndex(({ alpha }) => alpha === peakAlpha);
  expect(rings[0].height).toBeLessThan(-LOBBY_STATUE_SIZE);
  expect(rings[0].alpha).toBe(0);
  expect(rings[peak].x).toBeCloseTo(light.focus.x);
  expect(rings[peak].height).toBeGreaterThan(0);
  expect(rings[peak].height).toBeLessThan(LOBBY_STATUE_SIZE / 2);
  const glass = rings.find((ring) => ring.height === 0);
  expect(glass?.x).toBeGreaterThan(light.focus.x);
  for (const [i, { radius, height, alpha, x }] of rings.entries()) {
    expect(radius).toBeGreaterThan(light.radius / 2);
    expect(radius).toBeLessThanOrEqual(Math.fround(light.radius));
    if (i > 0 && height <= 0) expect(x).toBeGreaterThan(rings[i - 1].x);
    if (height > 0) expect(x).toBeLessThan(rings[i - 1].x);
    if (height >= 0 && i <= peak) expect(radius).toBeCloseTo(light.radius);
    if (i > peak) expect(radius).toBeLessThanOrEqual(rings[i - 1].radius);
    if (height > LOBBY_STATUE_SIZE) {
      expect(radius).toBeLessThan(light.radius);
      expect(alpha).toBeLessThan(peakAlpha);
    }
    if (height < 0) expect(alpha).toBeLessThan(peakAlpha / 4);
    if (i > peak) expect(alpha).toBeLessThanOrEqual(rings[i - 1].alpha);
  }
  const shoulder = rings.find(({ height }) => height > LOBBY_STATUE_SIZE);
  expect(shoulder?.alpha).toBeGreaterThan(peakAlpha / 4);
  expect(shoulder?.alpha).toBeLessThan(peakAlpha / 2);
  const high = rings.find(({ height }) => height >= LOBBY_STATUE_SIZE * 2);
  expect(high?.alpha).toBeGreaterThan(0);
  expect(high?.alpha).toBeLessThan(peakAlpha / 6);
  expect(rings.at(-1)?.alpha).toBe(0);
});

it('tracks the sloping edge of the light at each mote’s height above the glass', () => {
  const [light] = getStatueLights([{ x: 4.5, y: 6.5, facingAngle: 512, beamFocusForward: 0.44 }]);
  const beams = buildStatueBeams(baseZ, [light]);
  const dust = buildPlazaDust(baseZ, [light]);
  const edge = [];
  for (let i = 0; i < beams.positions.length; i += 3) {
    if (beams.normals[i] === 1) edge.push({ x: beams.positions[i], z: beams.positions[i + 2] });
  }
  const heights = new Set<number>();
  for (let i = 0; i < dust.positions.length; i += 3) {
    const z = dust.positions[i + 2];
    if (heights.has(z)) continue;
    heights.add(z);
    const upper = edge.findIndex((point) => point.z >= z);
    const a = edge[upper - 1];
    const b = edge[upper];
    const radius = dust.uvs[(i / 3) * 2];
    expect(dust.normals[i] + radius).toBeCloseTo(a.x + ((z - a.z) / (b.z - a.z)) * (b.x - a.x), 5);
  }
  expect(heights.size).toBeGreaterThan(0);
});

it('layers the glass between the columns and the mist and stones, reusing native buffers at app defaults', () => {
  const renderer = new LobbyArenaRenderer();
  const render = () => {
    const queue: RenderQueue = { replayPresentationReady: true, commands: [] };
    renderer.renderTo(queue, { width: 1280, height: 720, dpr: 1 });
    return queue.commands as EmbeddedMeshCommand[];
  };
  const native = render();
  const flags = Object.fromEntries(Object.entries(getLobbyEffectDefaults()).map(([k, v]) => [`lobby_${k}_alpha`, v]));
  renderer.setEffectFlags(flags);
  const defaults = render();
  expect(defaults).toHaveLength(native.length);
  for (const [i, command] of defaults.entries()) {
    expect(command.positions).toBe(native[i].positions);
    expect(command.perVertexAlphas).toBe(native[i].perVertexAlphas);
  }
  const floor = defaults.findIndex((command) => command.meshId === 'lobby-arena-floor-tiles');
  const beams = defaults.findIndex((command) => command.meshId === 'lobby-statue-beams');
  const haze = defaults.findIndex((command) => command.meshId === 'lobby-ambient-haze');
  const mist = defaults.findIndex((command) => command.meshId === 'lobby-ground-mist');
  const debris = defaults.findIndex((command) => command.meshId === 'lobby-debris');
  const columns = defaults.findIndex((command) => command.meshId === 'lobby-fallen-columns');
  expect(haze).toBeGreaterThanOrEqual(0);
  expect(beams).toBeGreaterThan(haze);
  expect(columns).toBeGreaterThan(beams);
  expect(floor).toBeGreaterThan(columns);
  expect(mist).toBeGreaterThan(floor);
  expect(debris).toBeGreaterThan(mist);
  expect(defaults[beams].positions.some((v, i) => i % 3 === 2 && v < 0)).toBe(true);
  for (const index of [haze, beams, columns, mist, debris]) {
    expect(defaults[index].modelMatrix).toEqual(defaults[floor].modelMatrix);
    expect(defaults[index].depth).toBe('read');
  }
  const levels = getLobbyEffectDefaults();
  expect(levels).toMatchObject({ statueBeams: 0.15, debris: 0.35, ambientHaze: 0.2 });
  for (const index of [haze, mist]) {
    expect(Math.max(...(defaults[index].perVertexAlphas ?? []))).toBeCloseTo(levels.ambientHaze);
  }
  const ids = native.map((command) => command.meshId);
  const passes = {
    arenaFloorTiles: [floor],
    statueBeams: [beams],
    ambientHaze: [haze, mist],
    fallenColumns: [columns],
    debris: [debris],
  };
  for (const [key, indices] of Object.entries(passes)) {
    renderer.setEffectFlags({ [`lobby_${key}`]: false });
    const remaining = render().map((command) => command.meshId);
    expect(remaining).toEqual(ids.filter((_, i) => !indices.includes(i)));
  }
});
