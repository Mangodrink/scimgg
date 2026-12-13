import { describe, expect, it } from 'vitest';
import { isGreatOlmSnapshot } from '../../../core/encounters/snapshot';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { createOlmTestObjTypeLoader } from '../../../encounters/greatOlm/__tests__/olmTestHelpers';
import { OLM_NPC_SPAWNS, OLM_WALL_LOC_PLACEMENTS } from '../../../encounters/greatOlm/constants';
import { OLM_SIDE_KEY, OLM_START_PHASE_KEY } from '../../../encounters/greatOlm/controls';
import { GreatOlmEncounter } from '../../../encounters/greatOlm/GreatOlmEncounter';
import {
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_ACTOR_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_HEAD_NPC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_NPC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_NPC_ID,
  OLM_SEQS,
  OLM_SPOTANIMS,
} from '../../../npcs/olm/constants';
import { LocModelLoader } from '../../../rs/config/loctype/LocModelLoader';
import { LocModelType } from '../../../rs/config/loctype/LocModelType';
import { ArchiveNpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { MapLoader } from '../../../rs/map/MapLoader';
import { IndexModelLoader } from '../../../rs/model/ModelLoader';
import { NpcModelLoader } from '../../../rs/model/NpcModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import type { Coordinate } from '../../../types/simulation';
import type { Projection2D } from '../../core/camera';
import { createQueue } from '../../core/commands';
import {
  buildLocModelMatrix,
  DEFAULT_BOUNDARY_DISPLACEMENT,
  resolveLocPlacement,
} from '../../environment/locPlacement';
import { PRIMARY_NPC_ACTOR_ID } from '../../npc/NpcInstanceManager';
import { Projection3D } from '../../projections/Projection3D';
import { getTerrainHeightInterpolated } from '../../shared/renderUtils';
import { getEncounterRenderConfig } from '../encounterRenderConfig';
import { type NpcActorResolver, pickNpcsAtScreen } from '../npcPick';
import { OlmSceneCompositor } from '../OlmSceneCompositor';
import type { NpcHitTestData, RenderContext, SceneOptions } from '../types';

const DUMMY_PROJECTION: Projection2D = {
  tileToScreen: ({ x, y }) => ({ x: x * 10, y: y * 10 }),
  tileDeltaToScreen: (delta) => ({ x: delta.x * 10, y: delta.y * 10 }),
  screenToTile: () => null,
  tilePolygonScreen: () => [],
};

const BASE_OPTIONS: SceneOptions = {
  renderMode: '3d',
  showCoordinates: false,
  showNpcClickbox: false,
  showTileMarkers: false,
  showTileMarkerLabels: false,
  showLineMarkers: false,
  showLineMarkerLabels: false,
  smoothTerrain: false,
  brightness: 1,
  contrast: 1,
  saturation: 1,
  encounterDebugFlags: {},
};

function makeRenderContext(state: ReturnType<SimulationEngine['getState']>, interpolatedTick = 0): RenderContext {
  return {
    simulationState: state,
    events: [],
    interpolatedTick,
    speedMultiplier: 1,
    options: BASE_OPTIONS,
    interaction: { hoveredTile: null, targetTile: null },
  };
}

function makeWorldPoint(
  verticesX: Int32Array,
  verticesY: Int32Array,
  verticesZ: Int32Array,
  modelMatrix: Float32Array,
  index: number,
): { x: number; y: number; z: number } {
  const vx = verticesX[index] ?? 0;
  const vy = verticesY[index] ?? 0;
  const vz = verticesZ[index] ?? 0;
  return {
    x: (modelMatrix[0] ?? 0) * vx + (modelMatrix[4] ?? 0) * vy + (modelMatrix[8] ?? 0) * vz + (modelMatrix[12] ?? 0),
    y: (modelMatrix[1] ?? 0) * vx + (modelMatrix[5] ?? 0) * vy + (modelMatrix[9] ?? 0) * vz + (modelMatrix[13] ?? 0),
    z: (modelMatrix[2] ?? 0) * vx + (modelMatrix[6] ?? 0) * vy + (modelMatrix[10] ?? 0) * vz + (modelMatrix[14] ?? 0),
  };
}

function visibleWorldCentroid(hitTestData: {
  verticesX: Int32Array;
  verticesY: Int32Array;
  verticesZ: Int32Array;
  indices1: Int32Array;
  indices2: Int32Array;
  indices3: Int32Array;
  faceCount: number;
  faceColors3: Int32Array | null;
  modelMatrix: Float32Array;
}): { x: number; y: number; z: number } {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let count = 0;
  for (let f = 0; f < hitTestData.faceCount; f++) {
    if (hitTestData.faceColors3 && hitTestData.faceColors3[f] === -2) continue;
    for (const idx of [hitTestData.indices1[f], hitTestData.indices2[f], hitTestData.indices3[f]]) {
      const p = makeWorldPoint(
        hitTestData.verticesX,
        hitTestData.verticesY,
        hitTestData.verticesZ,
        hitTestData.modelMatrix,
        idx,
      );
      sx += p.x;
      sy += p.y;
      sz += p.z;
      count++;
    }
  }
  return { x: sx / count, y: sy / count, z: sz / count };
}

function makeDummyNpcHitTestData(centerX: number, centerY: number, topY: number, depthBias?: number): NpcHitTestData {
  return {
    verticesX: new Int32Array([-241, 241, 0]),
    verticesY: new Int32Array([topY, topY, -1]),
    verticesZ: new Int32Array([0, 0, 258]),
    verticesCount: 3,
    indices1: new Int32Array([0]),
    indices2: new Int32Array([1]),
    indices3: new Int32Array([2]),
    faceCount: 1,
    faceColors3: null,
    modelMatrix: new Float32Array([1 / 128, 0, 0, 0, 0, 0, -1 / 128, 0, 0, 1 / 128, 0, 0, centerX, centerY, 0, 1]),
    ...(depthBias !== undefined ? { depthBias } : {}),
  };
}

function worldBounds(hitTestData: NpcHitTestData): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < hitTestData.verticesCount; i++) {
    const p = makeWorldPoint(
      hitTestData.verticesX,
      hitTestData.verticesY,
      hitTestData.verticesZ,
      hitTestData.modelMatrix,
      i,
    );
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

async function openOlmRealCacheLoaders() {
  const { cache, info } = await openRealCache([0, 1, 2, 5, 7], 'pinned');
  const configIndex = cache.getIndex(2);
  const modelIndex = cache.getIndex(7);
  return {
    mapLoader: new MapLoader(cache.getIndex(5), info.revision),
    npcModelLoader: new NpcModelLoader(
      new ArchiveNpcTypeLoader(info, configIndex.getArchive(9)),
      new IndexModelLoader(modelIndex),
    ),
    locModelLoader: new LocModelLoader(
      info,
      configIndex.getArchive(6),
      modelIndex,
      configIndex.getArchive(12),
      cache.getIndex(0),
      cache.getIndex(1),
    ),
  };
}

function pickNpcAtWorldPoint(
  cam: Projection3D,
  entries: Array<{ actorId: string; hitTestData: NpcHitTestData }>,
  resolver: NpcActorResolver,
  pt: { x: number; y: number; z: number },
  requireInView = false,
): ReturnType<typeof pickNpcsAtScreen> {
  const screen = cam.tileToScreen({ x: pt.x, y: pt.y, level: pt.z });
  if (requireInView) expect(screen).not.toBeNull();
  if (!screen) return [];
  const ray = cam.screenToRay(screen);
  if (requireInView) expect(ray).not.toBeNull();
  if (!ray) return [];
  return pickNpcsAtScreen(screen, ray, entries, cam.getViewMatrix(), cam.getProjectionMatrix(), 1280, 720, resolver);
}

describe('OlmSceneCompositor clickbox substitution', () => {
  it('binds Head to posed LOC mesh while giving Left and Right Claws full 5×5 footprint boxes', async () => {
    const engine = new SimulationEngine({ encounter: new GreatOlmEncounter(1) });
    engine.setMechanicsConfig({ [OLM_SIDE_KEY]: 'east', [OLM_START_PHASE_KEY]: '1' });
    const state = engine.getState();

    const compositor = new OlmSceneCompositor();
    compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));

    const dummyHead = makeDummyNpcHitTestData(40.5, 44.5, -496);
    const dummyLeft = makeDummyNpcHitTestData(40.5, 39.5, -155, 0.001);
    const dummyRight = makeDummyNpcHitTestData(40.5, 49.5, -96, 0.002);
    const dummyFire = makeDummyNpcHitTestData(33.5, 44.5, -100);

    compositor['npcInstanceManager'].getAllHitTestData = () => [
      { actorId: PRIMARY_NPC_ACTOR_ID, hitTestData: dummyHead },
      { actorId: OLM_LEFT_CLAW_ACTOR_ID, hitTestData: dummyLeft },
      { actorId: OLM_RIGHT_CLAW_ACTOR_ID, hitTestData: dummyRight },
      { actorId: 'olm-fire-1', hitTestData: dummyFire },
    ];

    // Before LOCs load, Head falls back to dummyHead while both Claws already use full 5×5 boxes.
    compositor.build(makeRenderContext(state), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });
    const preLocEntries = compositor.getAllNpcHitTestData();
    expect(preLocEntries.find((e) => e.actorId === PRIMARY_NPC_ACTOR_ID)?.hitTestData).toBe(dummyHead);

    const preLeft = preLocEntries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID)?.hitTestData;
    const preRight = preLocEntries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID)?.hitTestData;
    expect(preLeft?.verticesCount).toBe(8);
    expect(preLeft?.faceCount).toBe(12);
    expect(preLeft?.useBoundingBox).toBe(true);
    expect(Math.min(...Array.from(preLeft?.verticesX ?? []))).toBe(-320);
    expect(Math.max(...Array.from(preLeft?.verticesX ?? []))).toBe(320);
    expect(Math.min(...Array.from(preLeft?.verticesZ ?? []))).toBe(-320);
    expect(Math.max(...Array.from(preLeft?.verticesZ ?? []))).toBe(320);
    expect(Math.min(...Array.from(preLeft?.verticesY ?? []))).toBe(-155);
    expect(Math.max(...Array.from(preLeft?.verticesY ?? []))).toBe(0);

    expect(preRight?.verticesCount).toBe(8);
    expect(preRight?.faceCount).toBe(12);
    expect(preRight?.useBoundingBox).toBe(true);
    expect(Math.min(...Array.from(preRight?.verticesY ?? []))).toBe(-96);
    expect(Math.max(...Array.from(preRight?.verticesY ?? []))).toBe(0);

    const requested: Array<{ locId: number; modelIndex: number; rotation: number; seqId: number }> = [];
    const stubLoader = {
      setTextureLayerResolver: () => {},
      getSeqFrameLoader: () => null,
      getSeqTypeLoader: () => null,
      loadLocType: () => ({ sizeX: 5, sizeY: 8 }),
      loadAnimatedLocMeshFrames: () => undefined,
      loadAnimatedLocPartPoseFrames: (locId: number, modelIndex: number, rotation: number, seqId: number) => {
        requested.push({ locId, modelIndex, rotation, seqId });
        return {
          frames: [
            {
              // Face 0 is above ground (Y <= 0); face 1 is completely underground (Y > 0).
              verticesX: new Int32Array([-32, 32, 0, -32, 32, 0]),
              verticesY: new Int32Array([-120, -120, -10, 40, 40, 200]),
              verticesZ: new Int32Array([0, 0, 32, 0, 0, 32]),
              verticesCount: 6,
              indices1: new Int32Array([0, 3]),
              indices2: new Int32Array([1, 4]),
              indices3: new Int32Array([2, 5]),
              faceCount: 2,
              faceColors3: new Int32Array([100, 100]),
            },
          ],
        };
      },
    } as unknown as LocModelLoader;

    await compositor.loadLocs(stubLoader, []);
    compositor.build(makeRenderContext(state), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });

    const entries = compositor.getAllNpcHitTestData();
    const headEntry = entries.find((e) => e.actorId === PRIMARY_NPC_ACTOR_ID);
    const leftEntry = entries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID);
    const rightEntry = entries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID);
    const fireEntry = entries.find((e) => e.actorId === 'olm-fire-1');

    expect(headEntry?.hitTestData.verticesCount).toBe(6);
    expect(headEntry?.hitTestData.useBoundingBox).toBe(false);
    // Underground face (index 1) must be marked invisible (-2); above-ground face stays visible.
    expect(Array.from(headEntry?.hitTestData.faceColors3 ?? [])).toEqual([100, -2]);

    // Claws retain full 5×5 boxes with useBoundingBox: true, original modelMatrix, and preserved depthBias.
    expect(leftEntry?.hitTestData.verticesCount).toBe(8);
    expect(leftEntry?.hitTestData.faceCount).toBe(12);
    expect(leftEntry?.hitTestData.useBoundingBox).toBe(true);
    expect(leftEntry?.hitTestData.modelMatrix).toBe(dummyLeft.modelMatrix);
    expect(leftEntry?.hitTestData.depthBias).toBe(0.001);

    expect(rightEntry?.hitTestData.verticesCount).toBe(8);
    expect(rightEntry?.hitTestData.faceCount).toBe(12);
    expect(rightEntry?.hitTestData.useBoundingBox).toBe(true);
    expect(rightEntry?.hitTestData.modelMatrix).toBe(dummyRight.modelMatrix);
    expect(rightEntry?.hitTestData.depthBias).toBe(0.002);

    // Every triangle of the claw box must be outward-wound so back-face culled overlays draw exterior faces.
    if (leftEntry) {
      const hd = leftEntry.hitTestData;
      const boxCenter = { x: 40.5, y: 39.5, z: 155 / 256 };
      for (let f = 0; f < hd.faceCount; f++) {
        const p0 = makeWorldPoint(hd.verticesX, hd.verticesY, hd.verticesZ, hd.modelMatrix, hd.indices1[f]!);
        const p1 = makeWorldPoint(hd.verticesX, hd.verticesY, hd.verticesZ, hd.modelMatrix, hd.indices2[f]!);
        const p2 = makeWorldPoint(hd.verticesX, hd.verticesY, hd.verticesZ, hd.modelMatrix, hd.indices3[f]!);
        const e1 = { x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z };
        const e2 = { x: p2.x - p0.x, y: p2.y - p0.y, z: p2.z - p0.z };
        const nx = e1.y * e2.z - e1.z * e2.y;
        const ny = e1.z * e2.x - e1.x * e2.z;
        const nz = e1.x * e2.y - e1.y * e2.x;
        const fc = {
          x: (p0.x + p1.x + p2.x) / 3 - boxCenter.x,
          y: (p0.y + p1.y + p2.y) / 3 - boxCenter.y,
          z: (p0.z + p1.z + p2.z) / 3 - boxCenter.z,
        };
        expect(nx * fc.x + ny * fc.y + nz * fc.z, `claw box face ${f} should face outward`).toBeGreaterThan(0);
      }
    }

    // Non-Olm NPCs (such as Fire Wall) keep their original hit-test data.
    expect(fireEntry?.hitTestData).toBe(dummyFire);

    // Only Head queries loadAnimatedLocPartPoseFrames (claws no longer load LOC body meshes for picking).
    expect(requested.map((r) => [r.locId, r.modelIndex, r.rotation])).toEqual([
      [OLM_HEAD_ACTIVE_LOC_ID, 0, OLM_WALL_LOC_PLACEMENTS.east.rotation],
    ]);

    // Clickbox debug overlay emits Head's 1 visible triangle (9 floats) and each claw's 12 box triangles (108 floats).
    const overlayQueue = createQueue();
    compositor.buildNpcClickboxOverlay3D(overlayQueue);
    const headOverlay = overlayQueue.commands.find(
      (cmd) => cmd.kind === 'mesh3d' && cmd.meshId === `npc-clickbox-overlay-${PRIMARY_NPC_ACTOR_ID}`,
    );
    const leftOverlay = overlayQueue.commands.find(
      (cmd) => cmd.kind === 'mesh3d' && cmd.meshId === `npc-clickbox-overlay-${OLM_LEFT_CLAW_ACTOR_ID}`,
    );
    const rightOverlay = overlayQueue.commands.find(
      (cmd) => cmd.kind === 'mesh3d' && cmd.meshId === `npc-clickbox-overlay-${OLM_RIGHT_CLAW_ACTOR_ID}`,
    );
    expect(headOverlay?.kind).toBe('mesh3d');
    if (headOverlay?.kind === 'mesh3d' && 'positions' in headOverlay) {
      expect(headOverlay.positions).toHaveLength(9);
    }
    expect(leftOverlay?.kind).toBe('mesh3d');
    if (leftOverlay?.kind === 'mesh3d' && 'positions' in leftOverlay) {
      expect(leftOverlay.positions).toHaveLength(108);
    }
    expect(rightOverlay?.kind).toBe('mesh3d');
    if (rightOverlay?.kind === 'mesh3d' && 'positions' in rightOverlay) {
      expect(rightOverlay.positions).toHaveLength(108);
    }

    compositor.dispose();
  });

  it('substitutes 5×5 claw boxes while clenched or crippled, and skips substitution when hidden or defeated', () => {
    const engine = new SimulationEngine({ encounter: new GreatOlmEncounter(1) });
    engine.setMechanicsConfig({ [OLM_SIDE_KEY]: 'east', [OLM_START_PHASE_KEY]: '3' });
    const baseState = engine.getState();
    if (!isGreatOlmSnapshot(baseState.encounter)) {
      throw new Error('Expected GreatOlm snapshot');
    }

    const compositor = new OlmSceneCompositor();
    compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));

    const dummyLeft = makeDummyNpcHitTestData(40.5, 39.5, -155);
    const dummyRight = makeDummyNpcHitTestData(40.5, 49.5, -96);
    compositor['npcInstanceManager'].getAllHitTestData = () => [
      { actorId: OLM_LEFT_CLAW_ACTOR_ID, hitTestData: dummyLeft },
      { actorId: OLM_RIGHT_CLAW_ACTOR_ID, hitTestData: dummyRight },
    ];

    for (const [leftState, rightState, expectLeftSub, expectRightSub] of [
      ['clenched', 'crippled', true, true],
      ['crippled', 'active', true, true],
      ['hidden', 'defeated', false, false],
      ['defeated', 'hidden', false, false],
    ] as const) {
      const nextState = {
        ...baseState,
        encounter: {
          ...baseState.encounter,
          state: {
            ...baseState.encounter.state,
            leftClaw: { ...baseState.encounter.state.leftClaw, state: leftState },
            rightClaw: { ...baseState.encounter.state.rightClaw, state: rightState },
          },
        },
      };
      compositor.build(makeRenderContext(nextState), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });
      const entries = compositor.getAllNpcHitTestData();
      const leftHit = entries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID)?.hitTestData;
      const rightHit = entries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID)?.hitTestData;
      if (expectLeftSub) {
        expect(leftHit?.useBoundingBox).toBe(true);
        expect(leftHit?.verticesCount).toBe(8);
      } else {
        expect(leftHit).toBe(dummyLeft);
      }
      if (expectRightSub) {
        expect(rightHit?.useBoundingBox).toBe(true);
        expect(rightHit?.verticesCount).toBe(8);
      } else {
        expect(rightHit).toBe(dummyRight);
      }
    }

    compositor.dispose();
  });
});

const describeWithCache = skipWithoutRealCache('pinned') ? describe.skip : describe;

describeWithCache('OlmSceneCompositor real-cache clickboxes', () => {
  it(
    'gives Head its posed LOC mesh while keeping the full 5×5 square above each hand clickable on East and West walls',
    async () => {
      const { mapLoader, npcModelLoader, locModelLoader } = await openOlmRealCacheLoaders();

      for (const side of ['east', 'west'] as const) {
        const engine = new SimulationEngine({ encounter: new GreatOlmEncounter(42) });
        engine.setMechanicsConfig({ [OLM_SIDE_KEY]: side, [OLM_START_PHASE_KEY]: '1' });
        const state = engine.getState();

        const compositor = new OlmSceneCompositor();
        compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));
        await compositor.loadTerrain(mapLoader);
        await compositor.loadNpc(npcModelLoader);

        // Verify static NPC height scaling in NpcInstanceManager (fallback clickboxes):
        // 7553 (hScale=25) and 7555 (hScale=40) must be shorter than 7554 (hScale=128).
        compositor.build(makeRenderContext(state), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });
        const fallbackHead = compositor['npcInstanceManager'].getHitTestData(PRIMARY_NPC_ACTOR_ID);
        const fallbackRight = compositor['npcInstanceManager'].getHitTestData(OLM_RIGHT_CLAW_ACTOR_ID);
        const fallbackLeft = compositor['npcInstanceManager'].getHitTestData(OLM_LEFT_CLAW_ACTOR_ID);
        expect(fallbackHead).not.toBeNull();
        expect(fallbackRight).not.toBeNull();
        expect(fallbackLeft).not.toBeNull();
        if (fallbackHead && fallbackRight && fallbackLeft) {
          const maxHeight = (vy: Int32Array) => Math.max(...Array.from(vy, (y) => -y));
          expect(maxHeight(fallbackHead.verticesY)).toBeGreaterThan(450);
          expect(maxHeight(fallbackLeft.verticesY)).toBeLessThan(180);
          expect(maxHeight(fallbackRight.verticesY)).toBeLessThan(120);
        }

        // Now load LOCs so OlmSceneCompositor binds Head to its animated LOC body mesh while Claws keep 5×5 boxes.
        await compositor.loadLocs(locModelLoader, []);
        compositor.build(makeRenderContext(state), DUMMY_PROJECTION, { width: 1280, height: 720, dpr: 1 });

        const entries = compositor.getAllNpcHitTestData();
        const headHit = entries.find((e) => e.actorId === PRIMARY_NPC_ACTOR_ID)?.hitTestData;
        const leftHit = entries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID)?.hitTestData;
        const rightHit = entries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID)?.hitTestData;
        expect(headHit).toBeDefined();
        expect(leftHit).toBeDefined();
        expect(rightHit).toBeDefined();
        if (!headHit || !leftHit || !rightHit) return;

        // Head binds to posed LOC body mesh (hundreds of faces, per-face hit testing).
        expect(headHit.faceCount).toBeGreaterThan(500);
        expect(headHit.useBoundingBox).toBe(false);

        // Both claws bind to 8-vertex, 12-face 5×5 footprint boxes using projected-AABB hit testing.
        expect(leftHit.verticesCount).toBe(8);
        expect(leftHit.faceCount).toBe(12);
        expect(leftHit.useBoundingBox).toBe(true);
        expect(rightHit.verticesCount).toBe(8);
        expect(rightHit.faceCount).toBe(12);
        expect(rightHit.useBoundingBox).toBe(true);

        const spawns = OLM_NPC_SPAWNS[side];
        const floorZ = -getTerrainHeightInterpolated(compositor.getTerrainHeights(), 32.5, 44.5) / 128;
        const leftBounds = worldBounds(leftHit);
        const rightBounds = worldBounds(rightHit);
        expect(leftBounds.minX).toBeCloseTo(spawns.leftClaw[0], 5);
        expect(leftBounds.maxX).toBeCloseTo(spawns.leftClaw[0] + 5, 5);
        expect(leftBounds.minY).toBeCloseTo(spawns.leftClaw[1], 5);
        expect(leftBounds.maxY).toBeCloseTo(spawns.leftClaw[1] + 5, 5);
        expect(leftBounds.minZ).toBeCloseTo(floorZ, 3);
        expect(leftBounds.maxZ).toBeCloseTo(floorZ + 155 / 128, 3);

        expect(rightBounds.minX).toBeCloseTo(spawns.rightClaw[0], 5);
        expect(rightBounds.maxX).toBeCloseTo(spawns.rightClaw[0] + 5, 5);
        expect(rightBounds.minY).toBeCloseTo(spawns.rightClaw[1], 5);
        expect(rightBounds.maxY).toBeCloseTo(spawns.rightClaw[1] + 5, 5);
        expect(rightBounds.minZ).toBeCloseTo(floorZ, 3);
        expect(rightBounds.maxZ).toBeCloseTo(floorZ + 96 / 128, 3);

        const resolver: NpcActorResolver = (rawId) => {
          if (rawId === PRIMARY_NPC_ACTOR_ID) {
            return { actorId: OLM_HEAD_ACTOR_ID, npcTypeId: OLM_HEAD_NPC_ID, position: spawns.head };
          }
          if (rawId === OLM_LEFT_CLAW_ACTOR_ID) {
            return { actorId: OLM_LEFT_CLAW_ACTOR_ID, npcTypeId: OLM_LEFT_CLAW_NPC_ID, position: spawns.leftClaw };
          }
          if (rawId === OLM_RIGHT_CLAW_ACTOR_ID) {
            return { actorId: OLM_RIGHT_CLAW_ACTOR_ID, npcTypeId: OLM_RIGHT_CLAW_NPC_ID, position: spawns.rightClaw };
          }
          return null;
        };

        const wall = OLM_WALL_LOC_PLACEMENTS[side];
        const clawVisualCentroid = (locId: number, pos: Readonly<Coordinate>, seqId: number) => {
          const pose = locModelLoader.loadAnimatedLocPartPoseFrames(locId, 0, wall.rotation, seqId);
          const frame = pose?.frames[0];
          const locType = locModelLoader.loadLocType(locId);
          expect(frame).toBeDefined();
          if (!frame) throw new Error(`Missing pose frame for LOC ${locId}`);
          const faceColors3 = new Int32Array(frame.faceColors3);
          for (let f = 0; f < frame.faceCount; f++) {
            if (
              frame.verticesY[frame.indices1[f]!]! > 0 &&
              frame.verticesY[frame.indices2[f]!]! > 0 &&
              frame.verticesY[frame.indices3[f]!]! > 0
            ) {
              faceColors3[f] = -2;
            }
          }
          const placement = resolveLocPlacement({
            type: LocModelType.NORMAL,
            rotation: wall.rotation,
            sizeX: locType?.sizeX ?? 5,
            sizeY: locType?.sizeY ?? 8,
            boundaryDisplacement: DEFAULT_BOUNDARY_DISPLACEMENT,
          });
          const modelMatrix = buildLocModelMatrix({
            placement,
            localX: pos[0],
            localY: pos[1],
            terrainLocalX: pos[0],
            terrainLocalY: pos[1],
            terrainHeights: compositor.getTerrainHeights(),
            animationHeightOffset: pose?.seqType?.heightOffset ?? 0,
          });
          return visibleWorldCentroid({
            verticesX: frame.verticesX,
            verticesY: frame.verticesY,
            verticesZ: frame.verticesZ,
            indices1: frame.indices1,
            indices2: frame.indices2,
            indices3: frame.indices3,
            faceCount: frame.faceCount,
            faceColors3,
            modelMatrix,
          });
        };

        const headCenter = visibleWorldCentroid(headHit);
        const leftVisualCenter = clawVisualCentroid(OLM_LEFT_CLAW_ACTIVE_LOC_ID, wall.leftClaw, OLM_SEQS.leftClaw.idle);
        const rightVisualCenter = clawVisualCentroid(
          OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
          wall.rightClaw,
          OLM_SEQS.rightClaw.idle,
        );
        const leftBoxTopPoint = { x: spawns.leftClaw[0] + 2.5, y: spawns.leftClaw[1] + 2.5, z: floorZ + 1.0 };
        const rightBoxTopPoint = { x: spawns.rightClaw[0] + 2.5, y: spawns.rightClaw[1] + 2.5, z: floorZ + 0.5 };

        const baseYaw = side === 'east' ? 270 : 90;
        const targetX = side === 'east' ? 33.5 : 31.5;

        const cameraPoses = [
          [0, -45, 380],
          [0, -50, 320],
          [5, -35, 340],
          [-40, -35, 380],
          [40, -35, 380],
        ] as const;

        for (const [dYaw, pitch, fovScale] of cameraPoses) {
          const cam = new Projection3D(
            { width: 1280, height: 720, dpr: 1 },
            { yaw: (baseYaw + dYaw + 360) % 360, pitch, fovScale, targetX, targetY: 44.5, targetZ: floorZ + 0.4 },
          );
          const pickWorld = (pt: { x: number; y: number; z: number }) =>
            pickNpcAtWorldPoint(cam, entries, resolver, pt, true)[0]?.actorId ?? null;

          expect(pickWorld(rightVisualCenter)).toBe(OLM_RIGHT_CLAW_ACTOR_ID);
          expect(pickWorld(rightBoxTopPoint)).toBe(OLM_RIGHT_CLAW_ACTOR_ID);
          expect(pickWorld(leftVisualCenter)).toBe(OLM_LEFT_CLAW_ACTOR_ID);
          expect(pickWorld(leftBoxTopPoint)).toBe(OLM_LEFT_CLAW_ACTOR_ID);
          expect(pickWorld(headCenter)).toBe(OLM_HEAD_ACTOR_ID);
        }

        // Every single tile in each hand's 5×5 square must hit that hand, and walkable floor tiles
        // directly in front of Olm must not be stolen on either straight or angled cameras.
        const straightCam = new Projection3D(
          { width: 1280, height: 720, dpr: 1 },
          { yaw: baseYaw, pitch: -50, fovScale: 320, targetX, targetY: 44.5, targetZ: floorZ + 0.4 },
        );

        for (const [expectedId, origin] of [
          [OLM_LEFT_CLAW_ACTOR_ID, spawns.leftClaw],
          [OLM_RIGHT_CLAW_ACTOR_ID, spawns.rightClaw],
        ] as const) {
          for (let dx = 0; dx < 5; dx++) {
            for (let dy = 0; dy < 5; dy++) {
              const picked = pickNpcAtWorldPoint(
                straightCam,
                entries,
                resolver,
                { x: origin[0] + dx + 0.5, y: origin[1] + dy + 0.5, z: floorZ },
                true,
              );
              expect(picked[0]?.actorId, `${expectedId} tile (${origin[0] + dx},${origin[1] + dy}) on ${side}`).toBe(
                expectedId,
              );
            }
          }
        }

        const frontRowX = side === 'east' ? [36, 37] : [28, 29];
        for (const [dYaw, pitch, fovScale] of [
          [0, -50, 320],
          [-40, -35, 380],
          [40, -35, 380],
        ] as const) {
          const cam = new Projection3D(
            { width: 1280, height: 720, dpr: 1 },
            { yaw: (baseYaw + dYaw + 360) % 360, pitch, fovScale, targetX, targetY: 44.5, targetZ: floorZ + 0.4 },
          );
          for (const x of frontRowX) {
            for (let y = 37; y <= 51; y++) {
              const hits = pickNpcAtWorldPoint(cam, entries, resolver, { x: x + 0.5, y: y + 0.5, z: floorZ });
              expect(hits, `floor tile (${x},${y}) on ${side} wall (dYaw=${dYaw}) should not hit Olm`).toEqual([]);
            }
          }
        }

        compositor.dispose();
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    'keeps all wall-pocket limbs visible and swaps to the West wall across P1->P2 rise and idle',
    async () => {
      const { mapLoader, npcModelLoader, locModelLoader } = await openOlmRealCacheLoaders();

      const compositor = new OlmSceneCompositor();
      compositor.setEncounterRenderConfig(getEncounterRenderConfig('great_olm'));
      await compositor.loadTerrain(mapLoader);
      await compositor.loadNpc(npcModelLoader);
      await compositor.loadLocs(locModelLoader, []);

      const engine = new SimulationEngine({
        encounter: new GreatOlmEncounter(42),
        startPos: [37, 48],
        objTypeLoader: createOlmTestObjTypeLoader(),
        mechanics: {
          infiniteHealth: true,
          infiniteStamina: true,
          olmAttacks: false,
          olmSpecials: false,
          [OLM_SIDE_KEY]: 'east',
          [OLM_START_PHASE_KEY]: '1',
        },
        combatSeed: 42,
      });

      const opaqueVertexCount = (queue: ReturnType<OlmSceneCompositor['build']>, meshPrefix: string): number => {
        let total = 0;
        for (const cmd of queue.commands) {
          if (
            cmd.kind === 'mesh3d' &&
            'positions' in cmd &&
            cmd.positions instanceof Float32Array &&
            cmd.meshId.startsWith(meshPrefix) &&
            cmd.meshId.endsWith('-opaque')
          ) {
            total += cmd.positions.length / 3;
          }
        }
        return total;
      };

      const buildCurrent = () => {
        const state = engine.getState();
        return compositor.build(makeRenderContext(state, state.currentTick), DUMMY_PROJECTION, {
          width: 1280,
          height: 720,
          dpr: 1,
        });
      };

      // P1 East idle: all 3 animated LOCs include full limb vertices beyond empty cave walls.
      const p1Queue = buildCurrent();
      expect(
        opaqueVertexCount(
          p1Queue,
          `scene-object-loc:${OLM_HEAD_ACTIVE_LOC_ID}:10:1:${OLM_SEQS.headNormal.idleMiddle}-`,
        ),
      ).toBeGreaterThan(4000);
      expect(
        opaqueVertexCount(p1Queue, `scene-object-loc:${OLM_LEFT_CLAW_ACTIVE_LOC_ID}:10:1:${OLM_SEQS.leftClaw.idle}-`),
      ).toBeGreaterThan(3000);
      expect(
        opaqueVertexCount(p1Queue, `scene-object-loc:${OLM_RIGHT_CLAW_ACTIVE_LOC_ID}:10:1:${OLM_SEQS.rightClaw.idle}-`),
      ).toBeGreaterThan(2000);

      // Defeat Right Claw first (avoids Left Claw clench), then Left Claw to trigger transition.
      engine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
      for (let i = 0; i < 300; i++) {
        engine.advanceTick([37, 48]);
        const snap = engine.getEncounterSnapshot();
        if (isGreatOlmSnapshot(snap) && snap.state.rightClaw.state === 'defeated') break;
      }

      engine.setEquipment({
        weapon: 22978,
        shield: 12954,
        amulet: 29804,
        body: 30779,
        legs: 30781,
        hands: 22981,
      });
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
      for (let i = 0; i < 300; i++) {
        engine.advanceTick([37, 40]);
        const snap = engine.getEncounterSnapshot();
        if (isGreatOlmSnapshot(snap) && snap.state.transitionTicks > 0) break;
      }
      engine.setAttackTarget(null);

      // Build compositor every tick through transition -> P2 rise (alpha-animated seqs) -> P2 idle.
      let sawTransition = false;
      let sawRising = false;
      let p2IdleQueue: ReturnType<OlmSceneCompositor['build']> | null = null;
      for (let i = 0; i < 50; i++) {
        engine.advanceTick([37, 40]);
        const queue = buildCurrent();
        const snap = engine.getEncounterSnapshot();
        expect(isGreatOlmSnapshot(snap)).toBe(true);
        if (!isGreatOlmSnapshot(snap)) break;
        if (snap.state.transitionTicks > 0) sawTransition = true;
        if (snap.state.phase === 2 && snap.state.risingTicks > 0) sawRising = true;
        // The active wall objects replace the hidden ones a tick after the parts become attackable.
        if (snap.state.phase === 2 && snap.state.risingTicks === 0 && snap.state.head.loc === 'active') {
          p2IdleQueue = queue;
          break;
        }
      }

      expect(sawTransition).toBe(true);
      expect(sawRising).toBe(true);
      expect(p2IdleQueue).not.toBeNull();
      const finalSnap = engine.getEncounterSnapshot();
      expect(isGreatOlmSnapshot(finalSnap)).toBe(true);
      if (!isGreatOlmSnapshot(finalSnap) || !p2IdleQueue) return;

      expect(finalSnap.state.phase).toBe(2);
      expect(finalSnap.state.side).toBe('west');

      // West wall carries active P2 idle limbs with full opaque geometry (no modelDataCache alpha poisoning),
      // while East wall carries empty pockets.
      expect(
        opaqueVertexCount(
          p2IdleQueue,
          `scene-object-loc:${OLM_HEAD_ACTIVE_LOC_ID}:10:3:${OLM_SEQS.headNormal.idleMiddle}-`,
        ),
      ).toBeGreaterThan(4000);
      expect(
        opaqueVertexCount(
          p2IdleQueue,
          `scene-object-loc:${OLM_LEFT_CLAW_ACTIVE_LOC_ID}:10:3:${OLM_SEQS.leftClaw.idle}-`,
        ),
      ).toBeGreaterThan(3000);
      expect(
        opaqueVertexCount(
          p2IdleQueue,
          `scene-object-loc:${OLM_RIGHT_CLAW_ACTIVE_LOC_ID}:10:3:${OLM_SEQS.rightClaw.idle}-`,
        ),
      ).toBeGreaterThan(2000);
      expect(opaqueVertexCount(p2IdleQueue, `scene-object-loc:${OLM_HEAD_EMPTY_LOC_ID}:10:1:-1-`)).toBeGreaterThan(0);
      expect(opaqueVertexCount(p2IdleQueue, `scene-object-loc:${OLM_LEFT_CLAW_EMPTY_LOC_ID}:10:1:-1-`)).toBeGreaterThan(
        0,
      );
      expect(
        opaqueVertexCount(p2IdleQueue, `scene-object-loc:${OLM_RIGHT_CLAW_EMPTY_LOC_ID}:10:1:-1-`),
      ).toBeGreaterThan(0);

      // Clickboxes swapped to the West spawns alongside the visible meshes.
      const entries = compositor.getAllNpcHitTestData();
      const headBounds = worldBounds(entries.find((e) => e.actorId === PRIMARY_NPC_ACTOR_ID)!.hitTestData);
      const leftBounds = worldBounds(entries.find((e) => e.actorId === OLM_LEFT_CLAW_ACTOR_ID)!.hitTestData);
      const rightBounds = worldBounds(entries.find((e) => e.actorId === OLM_RIGHT_CLAW_ACTOR_ID)!.hitTestData);
      expect(leftBounds.minX).toBeCloseTo(OLM_NPC_SPAWNS.west.leftClaw[0], 5);
      expect(leftBounds.minY).toBeCloseTo(OLM_NPC_SPAWNS.west.leftClaw[1], 5);
      expect(rightBounds.minX).toBeCloseTo(OLM_NPC_SPAWNS.west.rightClaw[0], 5);
      expect(rightBounds.minY).toBeCloseTo(OLM_NPC_SPAWNS.west.rightClaw[1], 5);
      expect(headBounds.maxX).toBeLessThan(29);

      // Posing claw rise sequences directly must likewise never corrupt subsequent idle mesh frames.
      locModelLoader.loadAnimatedLocPartPoseFrames(OLM_LEFT_CLAW_ACTIVE_LOC_ID, 0, 3, OLM_SEQS.leftClaw.rise);
      locModelLoader.loadAnimatedLocPartPoseFrames(OLM_RIGHT_CLAW_ACTIVE_LOC_ID, 0, 3, OLM_SEQS.rightClaw.rise);
      const leftIdle = locModelLoader.loadAnimatedLocMeshFrames(
        OLM_LEFT_CLAW_ACTIVE_LOC_ID,
        LocModelType.NORMAL,
        3,
        OLM_SEQS.leftClaw.idle,
      );
      const rightIdle = locModelLoader.loadAnimatedLocMeshFrames(
        OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
        LocModelType.NORMAL,
        3,
        OLM_SEQS.rightClaw.idle,
      );
      const countOpaqueVerts = (alphas: Float32Array | undefined) => {
        if (!alphas) return 0;
        let n = 0;
        for (let i = 0; i < alphas.length; i++) {
          if (alphas[i]! >= 0.999) n++;
        }
        return n;
      };
      expect(countOpaqueVerts(leftIdle?.frames[0]?.alphas)).toBeGreaterThan(3000);
      expect(countOpaqueVerts(rightIdle?.frames[0]?.alphas)).toBeGreaterThan(2000);

      compositor.dispose();
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    "poses Head's clickbox sub-model exactly as its drawn frames pose it on both rotated walls",
    async () => {
      const { locModelLoader } = await openOlmRealCacheLoaders();
      const seqId = OLM_SEQS.headNormal.attackLeft;

      for (const side of ['east', 'west'] as const) {
        const { rotation } = OLM_WALL_LOC_PLACEMENTS[side];
        const pose = locModelLoader.loadAnimatedLocPartPoseFrames(OLM_HEAD_ACTIVE_LOC_ID, 0, rotation, seqId);
        const drawn = locModelLoader.loadAnimatedLocMeshFrames(
          OLM_HEAD_ACTIVE_LOC_ID,
          LocModelType.NORMAL,
          rotation,
          seqId,
        );
        if (!pose || !drawn) throw new Error(`Missing Head frames for rotation ${rotation}`);
        expect(pose.seqType?.id).toBe(seqId);
        expect(pose.frames.length).toBeGreaterThan(1);
        expect(pose.frames).toHaveLength(drawn.frames.length);

        // Each drawn frame merges every sub-model in order and emits only non-textured faces, so its
        // leading triangles are Head's (sub-model 0) visible faces, followed by the static cave wall.
        const headSoups = pose.frames.map((frame, i) => {
          const drawnPositions = drawn.frames[i]!.mesh.positions;
          const soup: number[] = [];
          for (let f = 0; f < frame.faceCount; f++) {
            if (frame.faceColors3[f] === -2) continue;
            for (const v of [frame.indices1[f]!, frame.indices2[f]!, frame.indices3[f]!]) {
              soup.push(frame.verticesX[v]!, frame.verticesY[v]!, frame.verticesZ[v]!);
            }
          }
          expect(drawnPositions.length).toBeGreaterThan(soup.length);
          let mismatches = 0;
          for (let k = 0; k < soup.length; k++) {
            if (drawnPositions[k] !== soup[k]) mismatches++;
          }
          expect(mismatches, `rotation ${rotation} frame ${i}`).toBe(0);
          return soup;
        });

        // The comparison only means something if the sequence actually moves the head.
        expect(headSoups.some((soup) => soup.some((value, k) => value !== headSoups[0]![k]))).toBe(true);
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

describe('OlmSceneCompositor stale cues', () => {
  it("drops the cues of a fight a phase chip replaced, and the hazards' at the head's death but not its autos", () => {
    const engine = new SimulationEngine({ encounter: new GreatOlmEncounter(1) });
    engine.setMechanicsConfig({ [OLM_SIDE_KEY]: 'east', [OLM_START_PHASE_KEY]: '3' });
    const compositor = new OlmSceneCompositor();
    const filterOf = () => compositor['encounterEffectFilter'](engine.getState());
    expect(filterOf()).toBeUndefined();
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-life-siphon' });
    engine.advanceTick([33, 44]);
    // The P1 chip between ticks 1 and 2: the siphon's pools (1363), already handed to the cue player, go.
    engine.applyBossHpPreset(800, '1');
    const afterJump = filterOf()!;
    expect(afterJump(OLM_SPOTANIMS.lifeSiphonPool, 1)).toBe(false);
    expect(afterJump(OLM_SPOTANIMS.magicAuto, 1)).toBe(false);
    expect(afterJump(OLM_SPOTANIMS.lifeSiphonPool, 2)).toBe(true);

    engine.applyBossHpPreset(800, 'head');
    engine.advanceTick([33, 44]);
    engine.setBossHp(0);
    engine.advanceTick([33, 44]);
    const afterDeath = filterOf()!;
    expect(afterDeath(OLM_SPOTANIMS.fallingCrystal, 2)).toBe(false);
    expect(afterDeath(OLM_SPOTANIMS.magicAuto, 2)).toBe(true);
    expect(afterDeath(OLM_SPOTANIMS.exitCrystalShatter, 2)).toBe(true);
  });

  it('paints the 2D hazard overlay of a recording made before the Acid phase, which lacks its fields', () => {
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const { acidPools, acidDripTicks, element, ...older } = state.encounter.state;
    const compositor = new OlmSceneCompositor();
    // The pool's tile, [32, 44], painted as a 2D polygon from its south-west corner.
    const poolPolygons = (frame: typeof state) => {
      const queue = createQueue();
      compositor['renderEncounterDebugOverlays'](queue, DUMMY_PROJECTION, frame, 0, true, {});
      return queue.commands.filter(
        (cmd) => cmd.kind === 'poly2d' && cmd.points[0]?.x === 320 && cmd.points[0]?.y === 440,
      );
    };
    expect(acidPools).toHaveLength(1);
    expect(poolPolygons(state)).toHaveLength(1);
    expect(poolPolygons({ ...state, encounter: { ...state.encounter, state: older } })).toEqual([]);
    compositor.dispose();
  });
});
