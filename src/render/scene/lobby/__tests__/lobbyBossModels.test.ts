import { beforeAll, describe, expect, it } from 'vitest';
import { LobbyEncounter } from '../../../../encounters/lobby/LobbyEncounter';
import { LOBBY_BOSS_NPCS } from '../../../../encounters/lobby/metadata';
import { encounterDefaultCamera } from '../../../../encounters/presentationModules';
import { GRAARDOR_NPC_ID, GRAARDOR_SIZE } from '../../../../npcs/bandos/constants';
import { DUKE_NPC_ID } from '../../../../npcs/duke/duke';
import { LEVIATHAN_NPC_ID } from '../../../../npcs/leviathan/leviathan';
import { VARDORVIS_NPC_ID } from '../../../../npcs/vardorvis/vardorvis';
import { ZULRAH_RANGED_NPC_ID } from '../../../../npcs/zulrah/constants';
import { ArchiveNpcTypeLoader } from '../../../../rs/config/npctype/NpcTypeLoader';
import { IndexModelLoader } from '../../../../rs/model/ModelLoader';
import { NpcModelLoader, YAMA_NPC_ID } from '../../../../rs/model/NpcModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../../test/helpers/real-cache';
import { AnimationSystem } from '../../../backends/picogl/AnimationSystem';
import { NpcInstanceManager, PRIMARY_NPC_ACTOR_ID } from '../../../npc/NpcInstanceManager';
import { createProjection3D } from '../../../projections/Projection3D';
import { LOBBY_BOSS_SNAPSHOTS, lobbyNpcRenderId, syncLobbyNpcInstances } from '../lobbyAnimations';
import { applyLobbyBossTransforms, type LobbyNpcInstanceManagerLike } from '../lobbyBossModels';
import { ARENA_CENTER_X, ARENA_CENTER_Y, LOBBY_DISPLAY_SIZE } from '../lobbyConstants';

/** Actor id the transform writes under, accounting for the Yama primary-NPC remap. */
function actorIdOf(boss: (typeof LOBBY_BOSS_NPCS)[number]): string {
  return boss.npcTypeId === YAMA_NPC_ID ? PRIMARY_NPC_ACTOR_ID : boss.actorId;
}

/** A statue by its NPC type: tests name the boss rather than its place in the west-to-east roster. */
function bossOfType(npcTypeId: number): (typeof LOBBY_BOSS_NPCS)[number] {
  const boss = LOBBY_BOSS_NPCS.find((candidate) => candidate.npcTypeId === npcTypeId);
  if (!boss) throw new Error(`No lobby statue of NPC ${npcTypeId}`);
  return boss;
}

const ZUK_NPC_ID = 7706;

function statueScale(boss: (typeof LOBBY_BOSS_NPCS)[number], naturalSize: number): number {
  return (1 / 128) * ((boss.displaySize ?? LOBBY_DISPLAY_SIZE) / naturalSize);
}

function footprintCenter(boss: (typeof LOBBY_BOSS_NPCS)[number]): { x: number; y: number } {
  return { x: boss.position[0] + LOBBY_DISPLAY_SIZE / 2, y: boss.position[1] + LOBBY_DISPLAY_SIZE / 2 };
}

/**
 * A drawn figure, expressed the way real mesh commands are: flat `[x, y, z, ...]`
 * model-space positions. OSRS model space is `-Y = up`, so `bottomY` is the geometry's
 * LOWEST point. `limb` sits high above the base and stands in for the arms/tails that
 * must NOT influence where the statue is planted.
 */
function meshFigure(opts: { baseX: number; baseZ: number; bottomY: number; limbX?: number; limbZ?: number }) {
  const { baseX, baseZ, bottomY, limbX = baseX, limbZ = baseZ } = opts;
  const foot = 60;
  const positions = new Float32Array([
    baseX - foot,
    bottomY,
    baseZ - foot,
    baseX + foot,
    bottomY,
    baseZ + foot,
    limbX,
    bottomY - 700,
    limbZ,
  ]);
  return [{ meshId: 'test-mesh', positions }];
}

function makeManager(
  naturalSizeByType: Record<number, number>,
  meshByActor: Record<string, ReturnType<typeof meshFigure> | null> = {},
): {
  manager: LobbyNpcInstanceManagerLike;
  matrices: Map<string, Float32Array>;
} {
  const matrices = new Map<string, Float32Array>();
  const manager = {
    getNpcTypeSize: (npcTypeId: number) => naturalSizeByType[npcTypeId] ?? 5,
    getTerrainHeights: () => Array.from({ length: 65 }, () => new Int32Array(65)),
    setInstanceModelMatrix: (actorId: string, modelMatrix: Float32Array) => {
      matrices.set(actorId, modelMatrix);
    },
    getInstanceMeshCommands: (actorId: string) => meshByActor[actorId] ?? null,
  } as unknown as LobbyNpcInstanceManagerLike;
  return { manager, matrices };
}

function matrixFor(matrices: Map<string, Float32Array>, boss: (typeof LOBBY_BOSS_NPCS)[number]): Float32Array {
  const matrix = matrices.get(actorIdOf(boss));
  if (!matrix) throw new Error(`No model matrix set for ${actorIdOf(boss)}`);
  return matrix;
}

/** Push a model-space point through the transform's matrix into world space. */
function toWorld(matrix: Float32Array, x: number, y: number, z: number): { x: number; y: number; z: number } {
  return {
    x: matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    y: matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    z: matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  };
}

describe('applyLobbyBossTransforms', () => {
  it('falls back to pivot placement on the floor when an instance has no geometry yet', () => {
    const { manager, matrices } = makeManager({});
    applyLobbyBossTransforms(manager, new Map(), new Map());

    for (const boss of LOBBY_BOSS_NPCS) {
      const matrix = matrixFor(matrices, boss);
      expect(matrix[12]).toBeCloseTo(footprintCenter(boss).x, 4);
      expect(matrix[13]).toBeCloseTo(footprintCenter(boss).y, 4);
      expect(matrix[14]).toBe(0);
    }
  });

  it('lifts geometry that hangs below the origin plane so it stands on the floor', () => {
    const zuk = bossOfType(ZUK_NPC_ID);
    const bottomY = 155;
    const { manager, matrices } = makeManager(
      { [zuk.npcTypeId]: 7 },
      { [actorIdOf(zuk)]: meshFigure({ baseX: 0, baseZ: 0, bottomY }) },
    );
    applyLobbyBossTransforms(manager, new Map(), new Map());

    const matrix = matrixFor(matrices, zuk);
    expect(toWorld(matrix, 0, bottomY, 0).z).toBeCloseTo(0, 6);
    expect(matrix[14]).toBeCloseTo(bottomY * statueScale(zuk, 7), 6);
  });

  it('stands Zulrah on its visible body, not on the hidden piece deep below its waterline', () => {
    const zulrah = LOBBY_BOSS_NPCS.find((boss) => boss.npcTypeId === ZULRAH_RANGED_NPC_ID);
    if (!zulrah?.hiddenBelowModelY) throw new Error('Zulrah needs a hiddenBelowModelY');
    // Shaped like the cache model's idle: the body ends 180 units below the origin, and a small
    // detached piece sits apart at 565-657 units.
    const bodyBottomY = 180;
    const body = meshFigure({ baseX: 10, baseZ: 20, bottomY: bodyBottomY })[0].positions;
    const hiddenPiece = [-30, 565, -30, 30, 657, 40, 0, 600, 0];
    const mesh = [{ meshId: 'zulrah', positions: new Float32Array([...body, ...hiddenPiece]) }];
    const { manager, matrices } = makeManager({ [zulrah.npcTypeId]: 5 }, { [actorIdOf(zulrah)]: mesh });
    applyLobbyBossTransforms(manager, new Map(), new Map());

    expect(bodyBottomY).toBeLessThan(zulrah.hiddenBelowModelY);
    expect(Math.min(...hiddenPiece.filter((_, i) => i % 3 === 1))).toBeGreaterThan(zulrah.hiddenBelowModelY);
    const matrix = matrixFor(matrices, zulrah);
    expect(toWorld(matrix, 10, bodyBottomY, 20)).toMatchObject({
      x: expect.closeTo(footprintCenter(zulrah).x, 4),
      y: expect.closeTo(footprintCenter(zulrah).y, 4),
      z: expect.closeTo(0, 6),
    });
  });

  it('plants the figure by its base, ignoring limbs held far off to one side', () => {
    const zuk = bossOfType(ZUK_NPC_ID);
    const { manager, matrices } = makeManager(
      { [zuk.npcTypeId]: 7 },
      { [actorIdOf(zuk)]: meshFigure({ baseX: 0, baseZ: 0, bottomY: 0, limbX: -350, limbZ: -400 }) },
    );
    applyLobbyBossTransforms(manager, new Map(), new Map());

    const matrix = matrixFor(matrices, zuk);
    expect(matrix[12]).toBeCloseTo(footprintCenter(zuk).x, 4);
    expect(matrix[13]).toBeCloseTo(footprintCenter(zuk).y, 4);
  });

  it('centers each boss by its base, rotated through its own facing and scale', () => {
    const naturalSizes: Record<number, number> = {};
    const meshes: Record<string, ReturnType<typeof meshFigure>> = {};
    // West to east; Zuk's base sits far forward of its origin.
    const bases = [
      { baseX: 12, baseZ: -35 },
      { baseX: 31, baseZ: -64 },
      { baseX: -9, baseZ: 23 },
      { baseX: -15, baseZ: 57 },
      { baseX: 0, baseZ: 172 },
      { baseX: 7, baseZ: 16 },
      { baseX: 18, baseZ: 44 },
      { baseX: -22, baseZ: -40 },
    ];
    expect(bases).toHaveLength(LOBBY_BOSS_NPCS.length);
    // Zuk, Duke and the Leviathan are size 7, Graardor size 4, Vardorvis size 2, the rest size 5.
    const sizes: Record<number, number> = {
      [ZUK_NPC_ID]: 7,
      [DUKE_NPC_ID]: 7,
      [LEVIATHAN_NPC_ID]: 7,
      [GRAARDOR_NPC_ID]: GRAARDOR_SIZE,
      [VARDORVIS_NPC_ID]: 2,
    };
    const sizeOf = (npcTypeId: number) => sizes[npcTypeId] ?? 5;
    LOBBY_BOSS_NPCS.forEach((boss, i) => {
      naturalSizes[boss.npcTypeId] = sizeOf(boss.npcTypeId);
      meshes[actorIdOf(boss)] = meshFigure({ ...bases[i], bottomY: 0, limbX: 300, limbZ: -300 });
    });

    const { manager, matrices } = makeManager(naturalSizes, meshes);
    applyLobbyBossTransforms(manager, new Map(), new Map());

    LOBBY_BOSS_NPCS.forEach((boss, i) => {
      const world = toWorld(matrixFor(matrices, boss), bases[i].baseX, 0, bases[i].baseZ);
      expect(world.x).toBeCloseTo(footprintCenter(boss).x, 4);
      expect(world.y).toBeCloseTo(footprintCenter(boss).y, 4);
    });

    const zuk = bossOfType(ZUK_NPC_ID);
    const zukMatrix = matrixFor(matrices, zuk);
    expect(zukMatrix[12]).not.toBeCloseTo(footprintCenter(zuk).x, 2);
    expect(zukMatrix[13]).not.toBeCloseTo(footprintCenter(zuk).y, 2);
  });

  it('anchors on the first measurement so an idle animation cannot slide the statue', () => {
    // Re-measuring idle animation frames makes each statue slide.
    const zuk = bossOfType(ZUK_NPC_ID);
    const footprintCache = new Map();
    const mesh = meshFigure({ baseX: 0, baseZ: 172, bottomY: 155 });
    const { manager, matrices } = makeManager({ [zuk.npcTypeId]: 7 }, { [actorIdOf(zuk)]: mesh });

    applyLobbyBossTransforms(manager, new Map(), footprintCache);
    const anchored = Array.from(matrixFor(matrices, zuk));

    mesh[0].positions = meshFigure({ baseX: 34, baseZ: 210, bottomY: 120 })[0].positions;
    applyLobbyBossTransforms(manager, new Map(), footprintCache);

    expect(Array.from(matrixFor(matrices, zuk))).toEqual(anchored);
  });
});

type Point = readonly [number, number];

function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (input: Point[]) => {
    const out: Point[] = [];
    for (const point of input) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], point) <= 0) out.pop();
      out.push(point);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The widest gap a separating axis finds between two convex outlines; negative when they overlap. */
function outlineGap(a: readonly Point[], b: readonly Point[]): number {
  let best = -Infinity;
  for (const hull of [a, b]) {
    for (let i = 0; i < hull.length; i++) {
      const [px, py] = hull[i];
      const [qx, qy] = hull[(i + 1) % hull.length];
      const length = Math.hypot(qx - px, qy - py);
      const [nx, ny] = [(qy - py) / length, (px - qx) / length];
      const onA = a.map(([x, y]) => x * nx + y * ny);
      const onB = b.map(([x, y]) => x * nx + y * ny);
      best = Math.max(best, Math.min(...onB) - Math.max(...onA), Math.min(...onA) - Math.max(...onB));
    }
  }
  return best;
}

describe.skipIf(skipWithoutRealCache('pinned'))('lobby statues posed from the pinned cache', () => {
  // Each statue's clickbox is its posed model (`getHitTestData`, picked per face), so its drawn
  // geometry, placed by the lobby transform, is what a click lands on. The idles are sampled every
  // 250 ms over 10 s, as they play in the lobby.
  type Pose = Map<number, [number, number, number][]>;
  const poses: Pose[] = [];
  /** Per sample and statue type: the lowest and highest world height of the geometry the game shows. */
  const heights: Array<Map<number, { bottom: number; top: number }>> = [];

  beforeAll(async () => {
    const { cache, info } = await openRealCache([0, 1, 2, 7, 22], 'pinned');
    const loader = new NpcModelLoader(
      new ArchiveNpcTypeLoader(info, cache.getIndex(2).getArchive(9)),
      new IndexModelLoader(cache.getIndex(7)),
    );
    const animation = new AnimationSystem();
    animation.initialize(
      info,
      cache.getIndex(0),
      cache.getIndex(1),
      cache.getIndex(2).getArchive(12),
      cache.getIndex(22),
    );
    const manager = new NpcInstanceManager();
    for (const boss of LOBBY_BOSS_NPCS) await manager.loadNpcType(boss.npcTypeId, loader, animation);
    syncLobbyNpcInstances(manager, LOBBY_BOSS_SNAPSHOTS, false);
    const footprints = new Map();
    manager.updateAnimations(20, 1, []);
    for (let sample = 0; sample < 40; sample++) {
      manager.updateAnimations(250, 1, []);
      applyLobbyBossTransforms(manager, new Map(), footprints);
      const pose: Pose = new Map();
      const height = new Map<number, { bottom: number; top: number }>();
      for (const boss of LOBBY_BOSS_NPCS) {
        const hit = manager.getHitTestData(lobbyNpcRenderId({ id: boss.actorId, npcTypeId: boss.npcTypeId }));
        if (!hit) throw new Error(`no clickbox for ${boss.actorId}`);
        const m = hit.modelMatrix;
        const points: [number, number, number][] = [];
        const shown = { bottom: Infinity, top: -Infinity };
        for (let i = 0; i < hit.verticesCount; i++) {
          const [x, y, z] = [hit.verticesX[i], hit.verticesY[i], hit.verticesZ[i]];
          const point: [number, number, number] = [
            m[0] * x + m[4] * y + m[8] * z + m[12],
            m[1] * x + m[5] * y + m[9] * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14],
          ];
          points.push(point);
          if (y > (boss.hiddenBelowModelY ?? Infinity)) continue;
          shown.bottom = Math.min(shown.bottom, point[2]);
          shown.top = Math.max(shown.top, point[2]);
        }
        pose.set(boss.npcTypeId, points);
        height.set(boss.npcTypeId, shown);
      }
      poses.push(pose);
      heights.push(height);
    }
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  const floorOutline = (pose: Pose, npcTypeId: number) =>
    convexHull((pose.get(npcTypeId) ?? []).map(([x, y]) => [x, y] as const));

  /** Statue type ids west to east, by bearing from the lobby center. */
  const bearing = (boss: (typeof LOBBY_BOSS_NPCS)[number]) => {
    const center = footprintCenter(boss);
    return Math.atan2(center.y - ARENA_CENTER_Y, center.x - ARENA_CENTER_X);
  };
  const westToEast = [...LOBBY_BOSS_NPCS].sort((a, b) => bearing(b) - bearing(a)).map((boss) => boss.npcTypeId);

  it('stands every statue on the floor by the geometry the game shows, at heights near each other', () => {
    const report = LOBBY_BOSS_NPCS.map((boss) => {
      const all = heights.map((sample) => sample.get(boss.npcTypeId) ?? { bottom: Number.NaN, top: Number.NaN });
      return {
        npcTypeId: boss.npcTypeId,
        planted: Number(all[0].bottom.toFixed(3)),
        lowest: Number(Math.min(...all.map(({ bottom }) => bottom)).toFixed(2)),
        tallest: Number(Math.max(...all.map(({ top }) => top)).toFixed(2)),
      };
    });
    for (const { npcTypeId, planted, lowest, tallest } of report) {
      // Planted on the floor in the frame it was measured in (baseZ + 0, the flat test terrain), and no idle
      // frame sinks it noticeably into the floor.
      expect(Math.abs(planted), String(npcTypeId)).toBeLessThan(0.01);
      expect(lowest, String(npcTypeId)).toBeGreaterThan(-0.15);
      expect(tallest, String(npcTypeId)).toBeGreaterThan(2);
      expect(tallest, String(npcTypeId)).toBeLessThan(3.9);
    }
    // The Leviathan's and Graardor's display sizes set them about as tall as Zuk and Zulrah.
    const tallestOf = (npcTypeId: number) => report.find((entry) => entry.npcTypeId === npcTypeId)?.tallest ?? 0;
    for (const npcTypeId of [LEVIATHAN_NPC_ID, GRAARDOR_NPC_ID]) {
      expect(Math.abs(tallestOf(npcTypeId) - tallestOf(ZUK_NPC_ID)), String(npcTypeId)).toBeLessThan(0.3);
      expect(Math.abs(tallestOf(npcTypeId) - tallestOf(ZULRAH_RANGED_NPC_ID)), String(npcTypeId)).toBeLessThan(0.3);
    }
  });

  it('stands every statue more than a tile clear of its neighbors on the floor', () => {
    for (const pose of poses) {
      for (let i = 1; i < westToEast.length; i++) {
        const gap = outlineGap(floorOutline(pose, westToEast[i - 1]), floorOutline(pose, westToEast[i]));
        expect(gap, `${westToEast[i - 1]} to ${westToEast[i]}`).toBeGreaterThan(1);
      }
    }
  });

  it.each([
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
    { width: 512, height: 334 },
  ])('keeps every statue clear of the screen edges and its neighbors in the default camera at $width x $height', (viewport) => {
    const camera = encounterDefaultCamera('lobby');
    const [startX, startY] = new LobbyEncounter().getDefaultPlayerStart();
    const projection = createProjection3D(
      { ...viewport, dpr: 1 },
      { yaw: camera.yaw, pitch: camera.pitch, fovScale: camera.zoom, targetX: startX + 0.5, targetY: startY + 0.5 },
    );
    const screenOutline = (pose: Pose, npcTypeId: number) =>
      convexHull(
        (pose.get(npcTypeId) ?? []).map(([x, y, z]) => {
          const screen = projection.tileToScreen({ x, y, level: z });
          if (!screen) throw new Error(`npc ${npcTypeId} is behind the camera`);
          return [screen.x, screen.y] as const;
        }),
      );
    // Every idle pose keeps 2% of the view between it and each edge, rather than touching it.
    const clearance = { x: 0.02 * viewport.width, y: 0.02 * viewport.height };
    for (const pose of poses) {
      for (const npcTypeId of westToEast) {
        const outline = screenOutline(pose, npcTypeId);
        const xs = outline.map(([x]) => x);
        const ys = outline.map(([, y]) => y);
        expect(Math.min(...xs), String(npcTypeId)).toBeGreaterThan(clearance.x);
        expect(Math.max(...xs), String(npcTypeId)).toBeLessThan(viewport.width - clearance.x);
        expect(Math.min(...ys), String(npcTypeId)).toBeGreaterThan(clearance.y);
        expect(Math.max(...ys), String(npcTypeId)).toBeLessThan(viewport.height - clearance.y);
      }
      // Neighboring clickboxes do not overlap on screen, so a click picks one statue.
      for (let i = 1; i < westToEast.length; i++) {
        const gap = outlineGap(screenOutline(pose, westToEast[i - 1]), screenOutline(pose, westToEast[i]));
        expect(gap, `${westToEast[i - 1]} to ${westToEast[i]}`).toBeGreaterThan(0);
      }
    }
  });
});
