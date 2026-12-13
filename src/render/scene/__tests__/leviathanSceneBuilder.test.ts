import { beforeAll, describe, expect, it } from 'vitest';
import { LEVIATHAN_KIND } from '../../../encounters/catalog';
import { LEVIATHAN_RUBBLE_LOC_ID, LEVIATHAN_SEQS } from '../../../encounters/leviathan/constants';
import { leviathanMarkers } from '../../../encounters/leviathan/markers';
import {
  isInsidePathfinderArea,
  PATHFINDER_ID,
  PATHFINDER_NPC_ID,
  PATHFINDER_SIZE,
} from '../../../encounters/leviathan/pathfinder';
import { LEVIATHAN_RENDER_CONFIG, rubbleRotation } from '../../../encounters/leviathan/renderConfig';
import { TORNADO_NPC_ID } from '../../../encounters/leviathan/tornado';
import { LEVIATHAN_NPC_ID } from '../../../npcs/leviathan/leviathan';
import { ArchiveNpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { ArchiveSeqTypeLoader } from '../../../rs/config/seqtype/SeqTypeLoader';
import { MAX_LEVELS, type MapSquareData } from '../../../rs/map/MapLoader';
import { createTerrainContext } from '../../../rs/map/mapSquareBlock';
import { IndexModelLoader } from '../../../rs/model/ModelLoader';
import { NpcModelLoader } from '../../../rs/model/NpcModelLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import {
  DEFAULT_LEVIATHAN_ADDITIONS_OPTIONS,
  type LeviathanAdditionsOptions,
  parseLeviathanAdditionsOptions,
} from '../../../types/leviathanAdditions';
import { type NpcHighlightEntry, sceneNpcHighlights } from '../../../types/npcHighlight';
import type { Coordinate } from '../../../types/simulation';
import { AnimationSystem } from '../../backends/picogl/AnimationSystem';
import type { NpcMesh3DCommand, RenderQueue } from '../../core/commands';
import type { SceneObjectLocData } from '../../graphics/SceneObjectRenderer';
import { CLIENT_TICK_MS } from '../../npc/animationTypes';
import { NpcAnimationController } from '../../npc/NpcAnimationController';
import { NpcInstanceManager } from '../../npc/NpcInstanceManager';
import { LeviathanSceneCompositor, PATHFINDER_GLOW, pathfinderGlow } from '../leviathanSceneBuilder';

describe('Leviathan Additions markers', () => {
  const drawn = (
    options: Partial<LeviathanAdditionsOptions>,
    npc: { npcTypeId: number; size: number; position: Coordinate; hidden?: true },
    visualPosition: Coordinate | null = null,
  ) => {
    const scene = new LeviathanSceneCompositor();
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
    scene['npcInstanceManager'].getVisualPosition = () => visualPosition;
    const queue = { commands: [] as NpcMesh3DCommand[] };
    scene['buildNpcHighlights'](
      queue as unknown as RenderQueue,
      null as never,
      leviathanMarkers({ ...DEFAULT_LEVIATHAN_ADDITIONS_OPTIONS, ...options }),
      [{ id: 'marked', alive: true, ...npc }] as never,
      false,
    );
    return queue.commands;
  };
  /** The outline's south-west and north-east corners, without its line width. */
  const extent = (commands: NpcMesh3DCommand[]) => {
    const axis = (offset: number) =>
      commands.flatMap(({ positions }) => [...positions].filter((_, i) => i % 3 === offset));
    const round = (value: number) => Math.round(value * 4) / 4;
    const [xs, ys] = [axis(0), axis(1)];
    return [round(Math.min(...xs)), round(Math.min(...ys)), round(Math.max(...xs)), round(Math.max(...ys))];
  };
  const tornado = { npcTypeId: TORNADO_NPC_ID, size: 1, position: [34, 41] as Coordinate };
  const pathfinder = { npcTypeId: PATHFINDER_NPC_ID, size: PATHFINDER_SIZE, position: [26, 41] as Coordinate };

  it('marks the tornado on its true tile by default, wherever its model is', () => {
    expect(extent(drawn({}, tornado, [33.5, 40.5]))).toEqual([34, 41, 35, 42]);
  });

  it('follows the model between tiles as one rewritten mesh for the Tile style', () => {
    const [first] = drawn({ tornadoMarker: 'tile' }, tornado, [33.5, 40.5]);
    const [second] = drawn({ tornadoMarker: 'tile' }, tornado, [33.75, 40.75]);
    expect(extent([first])).toEqual([33.5, 40.5, 34.5, 41.5]);
    expect(extent([second])).toEqual([33.75, 40.75, 34.75, 41.75]);
    expect(second.meshId).toBe(first.meshId);
    expect(first.animated).toBe(true);
    expect(extent(drawn({ tornadoMarker: 'tile' }, tornado))).toEqual([34, 41, 35, 42]);
  });

  it('drops the outline while the tornado is gone after hitting the player', () => {
    expect(drawn({}, { ...tornado, hidden: true })).toEqual([]);
    expect(drawn({ tornadoMarker: 'tile' }, { ...tornado, hidden: true })).toEqual([]);
  });

  it("gives way to the player's own tag of the tornado, and keeps the area beside a tag of the pathfinder", () => {
    const markers = leviathanMarkers(DEFAULT_LEVIATHAN_ADDITIONS_OPTIONS);
    const tag = (npcTypeId: number): NpcHighlightEntry => ({
      npcName: 'tag',
      npcTypeId,
      mode: 'trueTile',
      color: '#00ffff',
    });
    const user = [tag(TORNADO_NPC_ID), tag(PATHFINDER_NPC_ID)];
    const scene = sceneNpcHighlights(user, true, markers);
    expect(scene.filter(({ npcTypeId }) => npcTypeId === TORNADO_NPC_ID)).toEqual([user[0]]);
    expect(scene.filter(({ npcTypeId }) => npcTypeId === PATHFINDER_NPC_ID)).toEqual([
      user[1],
      markers.find(({ npcTypeId }) => npcTypeId === PATHFINDER_NPC_ID),
    ]);
    // With the player's NPC Highlights off, the plugin's own outlines still draw.
    expect(sceneNpcHighlights(user, false, markers)).toEqual(markers);
  });

  it('draws nothing for markers that are off, or with the plugin off', () => {
    expect(drawn({ tornadoMarker: 'off' }, tornado)).toEqual([]);
    expect(drawn({ pathfinderArea: 'off' }, pathfinder)).toEqual([]);
    expect(leviathanMarkers(null)).toEqual([]);
  });

  it('moves the pathfinder area with the model for its Tile style', () => {
    expect(extent(drawn({ pathfinderArea: 'tile' }, pathfinder, [25.5, 41]))).toEqual([23.5, 39, 30.5, 46]);
  });

  it('outlines as the area exactly the tiles the mechanic counts as inside', () => {
    const [minX, minY, maxX, maxY] = extent(drawn({}, pathfinder)).map(Math.round);
    expect([maxX - minX, maxY - minY]).toEqual([7, 7]);
    for (let x = minX - 2; x < maxX + 2; x++) {
      for (let y = minY - 2; y < maxY + 2; y++) {
        const outlined = x >= minX && x < maxX && y >= minY && y < maxY;
        expect(outlined, `${x},${y}`).toBe(isInsidePathfinderArea([27, 42], [x, y]));
      }
    }
  });

  it('takes the picked colors', () => {
    const colors = (color: string) => drawn({ tornadoColor: color }, tornado)[0].perVertexHslColors?.[0];
    expect(colors('#ff0000')).not.toBe(colors('#0000ff'));
  });

  it('reads a broken saved setting as the defaults, part by part', () => {
    expect(parseLeviathanAdditionsOptions(null)).toEqual(DEFAULT_LEVIATHAN_ADDITIONS_OPTIONS);
    expect(
      parseLeviathanAdditionsOptions({ tornadoMarker: 'hull', tornadoColor: '#00FF00', pathfinderArea: 'tile' }),
    ).toEqual({ ...DEFAULT_LEVIATHAN_ADDITIONS_OPTIONS, tornadoColor: '#00ff00', pathfinderArea: 'tile' });
  });
});

describe('pathfinder glow', () => {
  // Its south-west tile (26, 41): centre (27, 42).
  const pathfinder = { id: PATHFINDER_ID, alive: true, position: [27, 41], previousPosition: [26, 41] };
  const state = (playerPreviousPosition: Coordinate, npcs: object[] = [pathfinder]) =>
    ({ npcs, playerPreviousPosition }) as unknown as Parameters<typeof pathfinderGlow>[0];

  it('glows the recorded tint within 2 tiles of its centre as the tick began, edge included', () => {
    expect(pathfinderGlow(state([27, 42]))).toBe(PATHFINDER_GLOW);
    expect(pathfinderGlow(state([29, 44]))).toBe(PATHFINDER_GLOW);
    expect(pathfinderGlow(state([25, 40]))).toBe(PATHFINDER_GLOW);
    expect(PATHFINDER_GLOW).toEqual([9, 7, 70, 70]);
  });

  it('has no glow 3 tiles out, though that is still inside its 7×7 area, as recorded', () => {
    expect(isInsidePathfinderArea([27, 42], [30, 42])).toBe(true);
    expect(pathfinderGlow(state([30, 42]))).toBeNull();
    expect(pathfinderGlow(state([24, 45]))).toBeNull();
  });

  it('judges from where both stood as the tick began, not where they stand now', () => {
    // Now (28, 42) is the centre and the player 3 out of the old one: no glow, as P1 7147.
    expect(pathfinderGlow(state([30, 43]))).toBeNull();
    expect(pathfinderGlow(state([29, 43]))).toBe(PATHFINDER_GLOW);
  });

  it('has no glow with no pathfinder up', () => {
    expect(pathfinderGlow(state([27, 42], []))).toBeNull();
    expect(pathfinderGlow(state([27, 42], [{ ...pathfinder, alive: false }]))).toBeNull();
  });

  it('keeps one recoloured copy per player mesh part however often the model is rebuilt while glowing', () => {
    const scene = new LeviathanSceneCompositor();
    const recolour = (version: number, kind: 'opaque' | 'transparent', colors: Float32Array) =>
      scene['overriddenPlayerColors'](
        { meshId: `player-model-v${version}-${kind}`, perVertexHslColors: colors } as NpcMesh3DCommand,
        PATHFINDER_GLOW,
      );
    const first = new Float32Array([10, 5, 60]);
    const recoloured = recolour(1, 'opaque', first);
    expect(recolour(1, 'opaque', first)).toBe(recoloured);
    for (let version = 2; version <= 50; version++) {
      recolour(version, 'opaque', new Float32Array([10, 5, 60]));
      recolour(version, 'transparent', new Float32Array([10, 5, 60]));
    }
    expect(scene['overriddenPlayerColorCache'].size).toBe(2);
    // A rebuild's new colours are recoloured afresh, not served from the last model's.
    const rebuilt = new Float32Array([20, 5, 60]);
    expect(recolour(51, 'opaque', rebuilt)).not.toBe(recolour(50, 'opaque', first));
  });
});

describe('tile overlays on a floor LOC', () => {
  it('get new mesh ids once the floor lifts them, so the renderer drops the buffers at the old height', () => {
    const scene = new LeviathanSceneCompositor();
    const bounds = { minX: 0, maxX: 7, minY: 0, maxY: 7, width: 8, height: 8 };
    const ground = Array.from({ length: 9 }, () => new Int32Array(9));
    const draw = () => {
      const queue = { commands: [] as NpcMesh3DCommand[] };
      const target = queue as unknown as RenderQueue;
      scene['pushTileMesh3D'](target, 3, 3, 100, 0.5, 'fill', 0, 0);
      scene['buildTileGrid3D'](target, { color: '#ffffff', opacity: 0.5, width: 1 });
      queue.commands.push(
        scene['createOutlineMesh3D'](3, 3, 3, 3, 100),
        scene['createCornerOutlineMesh3D'](3, 3, 100),
        ...(scene['createJoinedEdgeCommands'](
          [
            [
              [3, 3],
              [4, 3],
            ],
            [
              [4, 3],
              [4, 4],
            ],
          ],
          null,
          { color: { r: 1, g: 1, b: 1, a: 1 }, widthPx: 2, hslColor: 100, zIndex: 0 },
        ) as NpcMesh3DCommand[]),
      );
      return queue.commands;
    };
    const highest = ({ positions }: NpcMesh3DCommand) => Math.max(...positions.filter((_, i) => i % 3 === 2));

    scene['prepareCenterTerrain'](ground, bounds);
    const before = draw();
    scene['floorHeights'] = new Map([['3,3', -128]]);
    scene['prepareCenterTerrain'](ground, bounds);
    const after = draw();

    expect(after).toHaveLength(before.length);
    after.forEach((command, i) => {
      expect(highest(command)).toBeCloseTo(highest(before[i]) + 1);
      expect(command.meshId).not.toBe(before[i].meshId);
    });
    // Still cached from frame to frame.
    expect(draw().map(({ meshId }) => meshId)).toEqual(after.map(({ meshId }) => meshId));
  });

  /** Corner heights by distance along x: the platform's rim as the cache has it at y 36, pool floor from x 30 on. */
  function platformRim() {
    const level = <T>(make: () => T) => Array.from({ length: MAX_LEVELS }, () => Array.from({ length: 64 }, make));
    const heights = (column: (x: number) => number) =>
      Array.from({ length: 65 }, (_, x) => new Int32Array(65).fill(column(x)));
    const platform = (x: number) => x >= 22 && x <= 29;
    const map: MapSquareData = {
      mapX: 32,
      mapY: 99,
      tileHeights: Array.from({ length: MAX_LEVELS }, (_, l) =>
        heights((x) => (platform(x) ? -144 : -88) - (l === 1 ? 104 : 0)),
      ),
      tileUnderlays: level(() => new Uint16Array(64)),
      tileOverlays: level(() => new Int16Array(64)),
      tileShapes: level(() => new Uint8Array(64)),
      tileRotations: level(() => new Uint8Array(64)),
      tileRenderFlags: level(() => new Uint8Array(64)),
      tileLightOcclusions: Array.from({ length: MAX_LEVELS }, () =>
        Array.from({ length: 65 }, () => new Uint8Array(65)),
      ),
    };
    const floors = new Map<string, number>();
    for (let y = 0; y < 64; y++) {
      for (let x = 21; x <= 29; x++) map.tileRenderFlags[1][x][y] = 2;
      for (let x = 22; x <= 28; x++) floors.set(`${x},${y}`, -248);
    }
    const scene = new LeviathanSceneCompositor();
    scene['surfaceHeightResolver'].setTerrain([
      {
        terrain: createTerrainContext(map, (x, y) => (x === 32 && y === 99 ? map : undefined)),
        tileOffsetX: 0,
        tileOffsetY: 0,
      },
    ]);
    scene['floorHeights'] = floors;
    scene['prepareCenterTerrain'](map.tileHeights[0], { minX: 0, maxX: 63, minY: 0, maxY: 63, width: 64, height: 64 });
    return scene;
  }

  /** Cache height units (up is positive) of an outline's vertices by their x, without the lift off the floor. */
  const outlineHeights = ({ positions }: NpcMesh3DCommand) => {
    const heights = new Map<number, Set<number>>();
    for (let i = 0; i < positions.length; i += 3) {
      const x = Math.round(positions[i]);
      heights.set(x, (heights.get(x) ?? new Set()).add(Math.round((positions[i + 2] - 0.01) * 128)));
    }
    return Object.fromEntries([...heights].map(([x, values]) => [x, [...values]]));
  };

  it('keep a rim tile on its bridge level, as the client does, instead of running down to the ground', () => {
    expect(outlineHeights(platformRim()['createOutlineMesh3D'](21, 36, 21, 36, 100))).toEqual({ 21: [192], 22: [248] });
  });

  it('keep the ground beside the platform flat, off the floor top its corner shares', () => {
    expect(outlineHeights(platformRim()['createOutlineMesh3D'](20, 36, 20, 36, 100))).toEqual({ 20: [88], 21: [88] });
  });

  it('run straight between the corners of a larger area, over whatever lies between', () => {
    expect(outlineHeights(platformRim()['createOutlineMesh3D'](20, 34, 22, 36, 100))).toEqual({
      20: [192],
      21: [211],
      22: [229],
      23: [248],
    });
  });
});

describe('Leviathan rubble', () => {
  const rubble = (blockers: Coordinate[], spitBlockers: Coordinate[]) =>
    LEVIATHAN_RENDER_CONFIG.createSceneObjectController?.()
      .update({
        state: {
          encounter: { kind: LEVIATHAN_KIND, state: {}, visuals: { debris: [], blockers, spitBlockers } },
        },
      } as never)
      .map(({ data }) => data as SceneObjectLocData) ?? [];

  it("turns a roar's rubble by its tile, any of the four ways, and leaves a spit's unturned (P1, P2, N)", () => {
    const roar: Coordinate[] = [];
    for (let x = 24; x <= 42; x++) roar.push([x, 28]);
    const spit: Coordinate[] = [
      [40, 45],
      [39, 45],
    ];
    const placed = rubble([...roar, ...spit], spit);
    expect(placed.map(({ locId, modelType }) => `${locId}:${modelType}`)).toEqual(
      placed.map(() => `${LEVIATHAN_RUBBLE_LOC_ID}:10`),
    );
    const turned = placed.slice(0, roar.length).map(({ rotation }) => rotation);
    expect(turned).toEqual(roar.map((tile) => rubbleRotation(tile, false)));
    expect(new Set(turned)).toEqual(new Set([0, 1, 2, 3]));
    expect(placed.slice(roar.length).map(({ rotation }) => rotation)).toEqual([0, 0]);
    // The same tile is drawn the same way every frame, and in a replay or seek.
    expect(rubble([...roar, ...spit], spit)).toEqual(placed);
  });
});

describe.skipIf(skipWithoutRealCache('pinned'))('Leviathan clips on the pinned cache', () => {
  const leviathan = LEVIATHAN_RENDER_CONFIG.preloadNpcTypes?.find(({ npcTypeId }) => npcTypeId === LEVIATHAN_NPC_ID);
  if (!leviathan?.attackClips) throw new Error('Expected the Leviathan type with its clips');
  const { attackClips, loopingAttackClips = [] } = leviathan;
  let pinned: Awaited<ReturnType<typeof openRealCache>>;
  beforeAll(async () => {
    pinned = await openRealCache([0, 1, 2, 7, 22], 'pinned');
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  it('plays on every clip whose cache sequence loops or holds (frameStep set), and only those', () => {
    const seqs = new ArchiveSeqTypeLoader(pinned.info, pinned.cache.getIndex(2).getArchive(12));
    const looping = Object.entries(attackClips)
      .filter(([, seqId]) => (seqs.load(seqId)?.frameStep ?? -1) >= 0)
      .map(([clipId]) => clipId);
    expect([...loopingAttackClips].sort()).toEqual(looping.sort());
  });

  it(
    'holds the throw wind-up on its last frame past its one tick, where a one-play clip falls back to the idle',
    async () => {
      const { cache, info } = pinned;
      const configs = cache.getIndex(2);
      const animation = new AnimationSystem();
      animation.initialize(info, cache.getIndex(0), cache.getIndex(1), configs.getArchive(12), cache.getIndex(22));
      const manager = new NpcInstanceManager();
      await manager.loadNpcType(
        LEVIATHAN_NPC_ID,
        new NpcModelLoader(
          new ArchiveNpcTypeLoader(info, configs.getArchive(9)),
          new IndexModelLoader(cache.getIndex(7)),
        ),
        animation,
        leviathan,
      );
      const animationSet = manager['typeRegistry'].get(LEVIATHAN_NPC_ID)?.animationSet;
      if (!animationSet?.attackClips) throw new Error('Expected the Leviathan animation set');
      /** The sequence and frame showing `cycles` client cycles after `clipId` starts. */
      const shownAfter = (clipId: string, cycles: number) => {
        const controller = new NpcAnimationController({
          animationSet,
          modelAdapter: {
            resetPose() {},
            commitPose() {},
            applyFrame() {},
            applyFrameInterleaved() {},
            applySkeletal() {},
            resize() {},
          },
        });
        controller.triggerAttack({ clip: animationSet.attackClips?.[clipId] });
        const input = {
          speedMultiplier: 1,
          turn: { isTurning: false, turnDeltaSigned: 0 },
          movement: { isMoving: false },
        };
        controller.update({ ...input, deltaMs: 0 });
        for (let cycle = 0; cycle < cycles; cycle++) controller.update({ ...input, deltaMs: CLIENT_TICK_MS });
        const shown = controller.getFrameState();
        return shown && [shown.seqId, shown.currentFrameIndex];
      };
      // The next tick's clip can land a few frames after the tick boundary in the live view.
      expect(shownAfter('projectileStart', 29)).toEqual([LEVIATHAN_SEQS.projectileStart, 29]);
      expect(shownAfter('projectileStart', 45)).toEqual([LEVIATHAN_SEQS.projectileStart, 29]);
      expect(shownAfter('projectileLoop', 45)).toEqual([LEVIATHAN_SEQS.projectileLoop, 15]);
      expect(shownAfter('projectileSingle', 45)?.[0]).toBe(LEVIATHAN_SEQS.idle);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
