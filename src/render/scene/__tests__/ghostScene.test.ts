import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActorFrameState } from '../../../audio';
import type { GameEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import { PrayerType, type SimulationState } from '../../../types/simulation';
import type { Projection2D } from '../../core/camera';
import type { NpcMesh3DCommand, RenderCommand, RenderQueue } from '../../core/commands';
import {
  fakeAnimationSystem,
  fakePlayerModelLoader,
  ghostFrame,
  ghostInput,
  settleGhostLoads,
} from '../../ghost/__tests__/ghostFixtures';
import { GhostActor } from '../../ghost/GhostActor';
import type { GhostActorInput } from '../../ghost/ghostActorInput';
import { STEP_ARROW_LOW, STEP_ARROW_POP_MS, stepArrow2D, stepArrow3D, stepArrowRaise } from '../../ghost/stepArrow';
import { STEP_TILE_FILL_ALPHA, STEP_TILE_HEX, STOOD_TILE_HEX } from '../../ghost/stepMarks';
import type { StepMarksInput } from '../../ghost/stepMarksInput';
import { makeSnapshot } from '../../npc/__tests__/npcFacingTestHarness';
import { PlayerAnimationController } from '../../player/PlayerAnimationController';
import { SceneCompositor, Z_LAYERS } from '../SceneCompositor';
import type { RenderContext } from '../types';

const projection: Projection2D = {
  tileToScreen: (tile) => ({ x: tile.x * 10, y: tile.y * 10 }),
  tileDeltaToScreen: (delta) => delta,
  screenToTile: () => null,
  tilePolygonScreen: (tile) => [
    { x: tile.x * 10, y: tile.y * 10 },
    { x: tile.x * 10 + 10, y: tile.y * 10 },
    { x: tile.x * 10 + 10, y: tile.y * 10 + 10 },
    { x: tile.x * 10, y: tile.y * 10 + 10 },
  ],
};
const viewport = { width: 800, height: 600, dpr: 1 };

let baseState: SimulationState;

beforeEach(() => {
  baseState = {
    ...new SimulationEngine({ encounter: new LobbyEncounter(), combatSeed: 1 }).getState(),
    currentTick: 10,
    playerPosition: [30, 30],
    playerPreviousPosition: [30, 30],
    playerMovementPath: [],
    activePrayer: PrayerType.ProtectMelee,
    npcs: [],
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

function context(overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    simulationState: baseState,
    events: [],
    options: {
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
    },
    interaction: { hoveredTile: null, targetTile: null },
    interpolatedTick: 10.5,
    frameDeltaMs: 16,
    speedMultiplier: 1,
    timeline: { timelineKey: 'live', paused: false },
    ...overrides,
  };
}

async function loadedScene() {
  const scene = new SceneCompositor();
  const loader = fakePlayerModelLoader();
  scene.setAnimationSystem(fakeAnimationSystem());
  await scene.loadPlayer(loader);
  loader.loadPlayerModel.mockClear();
  return { scene, loader };
}

/** A queue's draw, comparable across scenes: arrays copied, ids and passes kept. */
function drawn(queue: RenderQueue) {
  return {
    commands: queue.commands.map((command: RenderCommand) =>
      command.kind === 'mesh3d'
        ? {
            meshId: command.meshId,
            depth: command.depth,
            blend: command.blend,
            matrix: [...command.modelMatrix],
            positions: [...((command as NpcMesh3DCommand).positions ?? [])],
            alphas: [...((command as NpcMesh3DCommand).perVertexAlphas ?? [])],
          }
        : command,
    ),
    overheadIcons: structuredClone(queue.overheadIcons),
    tileMarkerLabels: structuredClone(queue.tileMarkerLabels),
    hitsplats: structuredClone(queue.hitsplats),
  };
}

const ghostCommands = (queue: RenderQueue) =>
  queue.commands.filter((command) => command.kind === 'mesh3d' && command.meshId.startsWith('ghost-'));
const liveCommands = (queue: RenderQueue) =>
  drawn(queue).commands.filter((command) => !('kind' in command) && command.meshId.startsWith('player-model'));

describe('the scene’s ghost slot', () => {
  it('with no ghost input draws and loads exactly what it did, also after a ghost has come and gone', async () => {
    const plain = await loadedScene();
    const visited = await loadedScene();
    const update = vi.spyOn(GhostActor.prototype, 'update');
    const request = vi.spyOn(GhostActor.prototype, 'requestGear');

    const first = drawn(plain.scene.build(context(), projection, viewport));
    expect(update).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(plain.loader.loadPlayerModel).not.toHaveBeenCalled();

    visited.scene.build(context({ ghost: ghostInput() }), projection, viewport);
    await settleGhostLoads();
    visited.scene.build(context({ ghost: ghostInput(), interpolatedTick: 10.6 }), projection, viewport);
    const second = drawn(plain.scene.build(context({ interpolatedTick: 10.7 }), projection, viewport));
    const afterGhost = drawn(visited.scene.build(context({ interpolatedTick: 10.7 }), projection, viewport));

    expect(first.commands.some((command) => 'meshId' in command && command.meshId.startsWith('ghost-'))).toBe(false);
    expect(afterGhost).toEqual(second);
    plain.scene.dispose();
    visited.scene.dispose();
  });

  it('stands in a labelled translucent marker while its body loads, then draws its own translucent body', async () => {
    const { scene, loader } = await loadedScene();
    const input = ghostInput({ label: 'Example' });

    const loading = scene.build(context({ ghost: input }), projection, viewport);
    expect(ghostCommands(loading).map((command) => (command as NpcMesh3DCommand).meshId)).toEqual([
      expect.stringMatching(/^ghost-stand-in-/),
    ]);
    expect(loading.tileMarkerLabels).toContainEqual(expect.objectContaining({ text: 'Example', key: 'ghost-label' }));

    await settleGhostLoads();
    expect(loader.loadPlayerModel).toHaveBeenCalledTimes(1);
    const loaded = scene.build(context({ ghost: input, interpolatedTick: 10.6 }), projection, viewport);
    const [body] = ghostCommands(loaded) as NpcMesh3DCommand[];
    expect(body).toMatchObject({ depth: 'readwrite', blend: 'normal', cullFace: 'back' });
    expect(body.meshId).toMatch(/^ghost-player-/);
    // Faces the live player draws opaque are faded too.
    expect([...(body.perVertexAlphas ?? [])].every((alpha) => alpha <= 0.6 + 1e-6)).toBe(true);
    // Its own matrix, on its own tile, never the live player's.
    const live = loaded.commands.find(
      (command) => command.kind === 'mesh3d' && command.meshId.startsWith('player-model'),
    ) as NpcMesh3DCommand;
    expect(body.modelMatrix).not.toBe(live.modelMatrix);
    expect([body.modelMatrix[12], body.modelMatrix[13]]).toEqual([20.5, 20.5]);
    expect([live.modelMatrix[12], live.modelMatrix[13]]).toEqual([30.5, 30.5]);
    scene.dispose();
  });

  it('leaves the live player, the state, picking and audio exactly as without it', async () => {
    const plain = await loadedScene();
    const withGhost = await loadedScene();
    const sounds = (scene: SceneCompositor) => {
      const tracker = { update: vi.fn(), silentSync: vi.fn(), reset: vi.fn() };
      const audio = { onEvents: vi.fn(), updateReplayClock: vi.fn(), reset: vi.fn() };
      scene.setFrameSoundTracker(tracker as never);
      scene.setEventAudioPlayer(audio as never);
      return { tracker, audio };
    };
    const plainSounds = sounds(plain.scene);
    const ghostSounds = sounds(withGhost.scene);
    const events: GameEvent[] = [{ type: 'item_consumed', eventId: 4, tick: 10 } as GameEvent];
    const input = ghostInput({
      frames: [
        ghostFrame(10, {
          tile: [30, 30],
          previousTile: [30, 30],
          overheadPrayer: PrayerType.ProtectMagic,
          equipment: { weapon: 4151 },
          cues: [{ kind: 'attack', sequenceIds: [7] }],
          clicks: [{ tile: [31, 30] }],
        }),
      ],
      footprints: [[31, 31]],
    });
    const before = structuredClone(baseState);

    const frames = [10.1, 10.2, 10.4];
    let plainQueue: RenderQueue | undefined;
    let ghostQueue: RenderQueue | undefined;
    for (const [index, tick] of frames.entries()) {
      plainQueue = plain.scene.build(context({ events, interpolatedTick: tick }), projection, viewport);
      ghostQueue = withGhost.scene.build(
        context({ events, interpolatedTick: tick, ghost: input }),
        projection,
        viewport,
      );
      if (index === 0) await settleGhostLoads();
    }
    if (!plainQueue || !ghostQueue) expect.fail('no frames built');

    // Never in the simulation state or its NPCs, and no recordable change to state or events.
    expect(baseState).toEqual(before);
    expect(baseState.npcs).toEqual([]);
    expect(events).toEqual([{ type: 'item_consumed', eventId: 4, tick: 10 }]);
    // Not pickable.
    expect(withGhost.scene.getAllNpcHitTestData()).toEqual(plain.scene.getAllNpcHitTestData());
    // No sound: the same frame-sound actors and the same event audio as without it.
    const actors = (calls: unknown[][]) => calls.map(([states]) => (states as ActorFrameState[]).map((s) => s.actorId));
    expect(actors(ghostSounds.tracker.update.mock.calls)).toEqual(actors(plainSounds.tracker.update.mock.calls));
    expect(ghostSounds.audio.onEvents.mock.calls).toEqual(plainSounds.audio.onEvents.mock.calls);
    // The live player's body, pose, prayer and movement block are its own.
    expect(liveCommands(ghostQueue)).toEqual(liveCommands(plainQueue));
    expect(withGhost.scene.getPrimaryAnimMovementBlock()).toEqual(plain.scene.getPrimaryAnimMovementBlock());
    const playerIcon = (queue: RenderQueue) =>
      queue.overheadIcons?.find((icon) => icon.key === 'prayer-overhead-player');
    expect(playerIcon(ghostQueue)).toEqual(playerIcon(plainQueue));
    expect(ghostQueue.hitsplats).toEqual(plainQueue.hitsplats);
    // Its own overhead at its own head anchor, faded.
    const ghostIcon = ghostQueue.overheadIcons?.find((icon) => icon.key === 'prayer-overhead-ghost');
    expect(ghostIcon).toMatchObject({ iconPath: '/assets/ui/overhead_magic.png', opacity: 0.3 });
    expect(playerIcon(ghostQueue)?.opacity).toBeUndefined();
    // Gear for the ghost loads through the shared loader for the ghost only.
    expect(withGhost.loader.loadPlayerModel).toHaveBeenCalledWith(expect.anything(), { weapon: 4151 });
    expect(plain.loader.loadPlayerModel).not.toHaveBeenCalled();
    plain.scene.dispose();
    withGhost.scene.dispose();
  });

  it('on the live player’s tile keeps its true tile, fades further and outlines that tile', async () => {
    const { scene } = await loadedScene();
    const apart = ghostInput({ frames: [ghostFrame(10, { tile: [25, 30], previousTile: [25, 30] })] });
    const together = ghostInput({ frames: [ghostFrame(10, { tile: [30, 30], previousTile: [30, 30] })] });
    scene.build(context({ ghost: apart }), projection, viewport);
    await settleGhostLoads();

    const away = scene.build(context({ ghost: apart }), projection, viewport);
    const awayBody = ghostCommands(away).find((c) => (c as NpcMesh3DCommand).meshId.startsWith('ghost-player'));
    const awayAlpha = Math.max(...((awayBody as NpcMesh3DCommand).perVertexAlphas ?? []));
    expect(away.commands.some((c) => c.kind === 'mesh3d' && c.meshId.startsWith('outline-30-30-30-30-'))).toBe(false);

    const same = scene.build(context({ ghost: together, interpolatedTick: 10.6 }), projection, viewport);
    const body = ghostCommands(same).find((c) => (c as NpcMesh3DCommand).meshId.startsWith('ghost-player')) as
      | NpcMesh3DCommand
      | undefined;
    expect(Math.max(...(body?.perVertexAlphas ?? []))).toBeCloseTo(awayAlpha / 2);
    expect([body?.modelMatrix[12], body?.modelMatrix[13]]).toEqual([30.5, 30.5]);
    expect(same.commands.some((c) => c.kind === 'mesh3d' && c.meshId.startsWith('outline-30-30-30-30-'))).toBe(true);
    scene.dispose();
  });

  it('draws its click cross and footprints as world marks, in 3D and 2D', async () => {
    const { scene } = await loadedScene();
    const input = ghostInput({
      frames: [ghostFrame(10, { clicks: [{ tile: [22, 23] }] })],
      footprints: [
        [21, 20],
        [22, 20],
      ],
    });
    const three = scene.build(context({ ghost: input, interpolatedTick: 10.1 }), projection, viewport);
    const ids = ghostCommands(three).map((command) => (command as NpcMesh3DCommand).meshId);
    expect(ids).toContainEqual(expect.stringMatching(/^ghost-click-22-23-0-/));
    expect(ids).toContainEqual(expect.stringMatching(/^ghost-footprints-21,20;22,20-/));
    const gone = scene.build(context({ ghost: input, interpolatedTick: 10.9 }), projection, viewport);
    expect(ghostCommands(gone).some((c) => (c as NpcMesh3DCommand).meshId.startsWith('ghost-click-'))).toBe(false);

    const twoD = scene.build(
      context({ ghost: input, interpolatedTick: 10.1, options: { ...context().options, renderMode: '2d' } }),
      projection,
      viewport,
    );
    // The cross: four arms, each a dark edge under the ghost-colored stroke, around tile (22, 23).
    const arms = twoD.commands.filter(
      (command) =>
        command.kind === 'poly2d' &&
        command.closePath === false &&
        command.points.every((p) => Math.abs(p.x - 225) <= 5.5 && Math.abs(p.y - 235) <= 5.5),
    );
    expect(arms).toHaveLength(8);
    expect(new Set(arms.map((arm) => (arm.kind === 'poly2d' ? arm.stroke?.widthPx : 0)))).toEqual(new Set([5, 3]));
    // Footprints: two small marks inside their tiles.
    const marks = twoD.commands.filter(
      (command) => command.kind === 'poly2d' && command.fill && command.points.every((p) => p.y >= 200 && p.y <= 210),
    );
    expect(marks.length).toBeGreaterThanOrEqual(2);
    scene.dispose();
  });

  it('in 2D draws its own dashed ring and label rather than the player’s dot, and loads no body', async () => {
    const { scene, loader } = await loadedScene();
    const queue = scene.build(
      context({ ghost: ghostInput({ label: 'Example' }), options: { ...context().options, renderMode: '2d' } }),
      projection,
      viewport,
    );
    await settleGhostLoads();
    const rings = queue.commands.filter((command) => command.kind === 'circle2d' && command.stroke?.dash);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toMatchObject({ center: { x: 200, y: 200 } });
    expect(queue.commands).toContainEqual(expect.objectContaining({ kind: 'text2d', text: 'Example' }));
    expect(loader.loadPlayerModel).not.toHaveBeenCalled();
    scene.dispose();
  });

  it('resets its pose on a scene discontinuity without reloading, and drops everything on dispose or a new source', async () => {
    const { scene, loader } = await loadedScene();
    const reset = vi.spyOn(GhostActor.prototype, 'reset');
    const input: GhostActorInput = ghostInput();
    scene.build(context({ ghost: input }), projection, viewport);
    await settleGhostLoads();
    scene.build(context({ ghost: input, timeline: { timelineKey: 'attempt-2', paused: false } }), projection, viewport);
    expect(reset).toHaveBeenCalled();
    expect(loader.loadPlayerModel).toHaveBeenCalledTimes(1);

    scene.build(context({ ghost: ghostInput({ identity: 'example-2' }) }), projection, viewport);
    scene.dispose();
    await settleGhostLoads();
    expect(loader.loadPlayerModel).toHaveBeenCalledTimes(1);
  });

  it('draws nothing while hidden or fully transparent, keeping its body', async () => {
    const { scene, loader } = await loadedScene();
    scene.build(context({ ghost: ghostInput() }), projection, viewport);
    await settleGhostLoads();
    for (const ghost of [ghostInput({ visible: false }), ghostInput({ opacity: 0 })]) {
      const queue = scene.build(context({ ghost }), projection, viewport);
      expect(ghostCommands(queue)).toEqual([]);
      expect(queue.overheadIcons?.some((icon) => icon.key === 'prayer-overhead-ghost') ?? false).toBe(false);
    }
    const shown = scene.build(context({ ghost: ghostInput() }), projection, viewport);
    expect(ghostCommands(shown).some((c) => (c as NpcMesh3DCommand).meshId.startsWith('ghost-player'))).toBe(true);
    expect(loader.loadPlayerModel).toHaveBeenCalledTimes(1);
    scene.dispose();
  });

  describe('a held tick never shows the next tick’s frame', () => {
    // The prayer tell: frame 19 prays Magic on one tile, frame 20 Missiles on another, with a click.
    const frames = [
      ghostFrame(19, { tile: [20, 20], previousTile: [20, 20], overheadPrayer: PrayerType.ProtectMagic }),
      ghostFrame(20, {
        tile: [24, 20],
        previousTile: [20, 20],
        path: [
          [22, 20],
          [24, 20],
        ],
        running: true,
        overheadPrayer: PrayerType.ProtectRange,
        equipment: { weapon: 4151 },
        cues: [{ kind: 'attack', sequenceIds: [7] }],
        clicks: [{ tile: [24, 20] }],
      }),
    ];
    const held = (overrides: Partial<RenderContext>, renderMode: '2d' | '3d' = '3d') =>
      context({
        ghost: ghostInput({ frames }),
        simulationState: { ...baseState, currentTick: 19 },
        options: { ...context().options, renderMode },
        ...overrides,
      });
    const overhead = (queue: RenderQueue) =>
      queue.overheadIcons?.find((icon) => icon.key === 'prayer-overhead-ghost')?.iconPath;
    const ringCenter = (queue: RenderQueue) =>
      queue.commands.find((command) => command.kind === 'circle2d' && command.stroke?.dash);

    it('holds frame 19, complete, at the settled endpoint of a long hold', async () => {
      const { scene, loader } = await loadedScene();
      const restore = vi.spyOn(PlayerAnimationController.prototype, 'restorePrimaryAt');
      for (let frame = 0; frame < 30; frame++) {
        const queue = scene.build(held({ interpolatedTick: 20, frameDeltaMs: 16 }), projection, viewport);
        if (frame === 0) await settleGhostLoads();
        expect(overhead(queue)).toBe('/assets/ui/overhead_magic.png');
        expect(ghostCommands(queue).some((c) => (c as NpcMesh3DCommand).meshId.startsWith('ghost-click-'))).toBe(false);
        const body = ghostCommands(queue).find((c) => (c as NpcMesh3DCommand).meshId.startsWith('ghost-player')) as
          | NpcMesh3DCommand
          | undefined;
        if (frame > 0) expect([body?.modelMatrix[12], body?.modelMatrix[13]]).toEqual([20.5, 20.5]);
      }
      // Frame 20's gear and attack never load or play while the engine holds 19.
      expect(loader.loadPlayerModel).not.toHaveBeenCalledWith(expect.anything(), { weapon: 4151 });
      expect(restore.mock.calls.every(([primary]) => primary === null)).toBe(true);
      const twoD = scene.build(held({ interpolatedTick: 20 }, '2d'), projection, viewport);
      expect(ringCenter(twoD)).toMatchObject({ center: { x: 200, y: 200 } });
      scene.dispose();
    });

    it('holds frame 19 after a paused seek back to it, then plays frame 20 once the engine shows 20', async () => {
      const { scene } = await loadedScene();
      const paused = { timelineKey: 'live', paused: true };
      scene.build(
        held({ simulationState: { ...baseState, currentTick: 20 }, interpolatedTick: 20.5 }),
        projection,
        viewport,
      );
      await settleGhostLoads();
      const seeked = scene.build(held({ interpolatedTick: 20, timeline: paused }), projection, viewport);
      expect(overhead(seeked)).toBe('/assets/ui/overhead_magic.png');
      expect(ghostCommands(seeked).some((c) => (c as NpcMesh3DCommand).meshId.startsWith('ghost-click-'))).toBe(false);
      expect(
        ringCenter(scene.build(held({ interpolatedTick: 20, timeline: paused }, '2d'), projection, viewport)),
      ).toMatchObject({
        center: { x: 200, y: 200 },
      });

      const next = held({ simulationState: { ...baseState, currentTick: 20 }, interpolatedTick: 20 }, '2d');
      const shown = scene.build(next, projection, viewport);
      expect(overhead(shown)).toBe('/assets/ui/overhead_missiles.png');
      expect(ringCenter(shown)).toMatchObject({ center: { x: 200, y: 200 } });
      expect(
        shown.commands.filter((command) => command.kind === 'poly2d' && command.closePath === false).length,
      ).toBeGreaterThan(0);
      scene.dispose();
    });
  });

  it('samples the presentation clock plus the source’s tick offset', async () => {
    const { scene } = await loadedScene();
    const frames = [
      ghostFrame(10, { tile: [1, 1], previousTile: [1, 1] }),
      ghostFrame(12, { tile: [9, 9], previousTile: [9, 9] }),
    ];
    const at = (tickOffset: number) =>
      scene
        .build(
          context({ ghost: ghostInput({ frames, tickOffset }), options: { ...context().options, renderMode: '2d' } }),
          projection,
          viewport,
        )
        .commands.find((command) => command.kind === 'circle2d' && command.stroke?.dash);
    expect(at(0)).toMatchObject({ center: { x: 10, y: 10 } });
    expect(at(2)).toMatchObject({ center: { x: 90, y: 90 } });
    scene.dispose();
  });

  describe('speech', () => {
    const frames = [10, 11, 12, 13, 14].map((tick) => ghostFrame(tick));
    const speech = [
      { tick: 11, ticks: 2, text: 'Ranged tell: switch to Protect from Missiles.' },
      { tick: 14, ticks: 3, text: 'Now attack.' },
    ];
    const at = (tick: number, overrides: Partial<RenderContext> = {}, ghost: Partial<GhostActorInput> = {}) =>
      context({
        ghost: ghostInput({ frames, speech, ...ghost }),
        simulationState: { ...baseState, currentTick: tick },
        interpolatedTick: tick + 0.5,
        ...overrides,
      });
    const said = (queue: RenderQueue) =>
      (queue.overheadTexts ?? []).filter((text) => text.key === 'ghost-speech').map((text) => text.text);

    it('shows a line from its tick for its ticks, then nothing', async () => {
      const { scene } = await loadedScene();
      expect([10, 11, 12, 13, 14, 16, 17].map((tick) => said(scene.build(at(tick), projection, viewport)))).toEqual([
        [],
        [speech[0].text],
        [speech[0].text],
        [],
        [speech[1].text],
        [speech[1].text],
        [],
      ]);
      scene.dispose();
    });

    it('follows the displayed whole tick: a held tick keeps its line and never shows the next early', async () => {
      const { scene } = await loadedScene();
      const lines = [
        { tick: 11, ticks: 5, text: 'first' },
        { tick: 12, ticks: 2, text: 'second' },
      ];
      for (let frame = 0; frame < 10; frame++) {
        const held = scene.build(
          at(
            11,
            { interpolatedTick: 12, timeline: { timelineKey: 'live', paused: frame % 2 === 0 } },
            { speech: lines },
          ),
          projection,
          viewport,
        );
        expect(said(held)).toEqual(['first']);
      }
      // The later line wins once its tick is displayed; the earlier, still running, returns after it.
      expect(said(scene.build(at(12, {}, { speech: lines }), projection, viewport))).toEqual(['second']);
      expect(said(scene.build(at(14, {}, { speech: lines }), projection, viewport))).toEqual(['first']);
      // A source offset shifts the displayed ghost tick like everything else.
      expect(said(scene.build(at(10, {}, { speech: lines, tickOffset: 2 }), projection, viewport))).toEqual(['second']);
      scene.dispose();
    });

    it('changes with the input without rebuilding the body, and a new identity says only its own lines', async () => {
      const { scene, loader } = await loadedScene();
      scene.build(at(11), projection, viewport);
      await settleGhostLoads();
      const body = (queue: RenderQueue) =>
        (ghostCommands(queue) as NpcMesh3DCommand[]).find((c) => c.meshId.startsWith('ghost-player'))?.meshId;
      const before = scene.build(at(11), projection, viewport);
      const reworded = scene.build(
        at(11, {}, { speech: [{ tick: 11, ticks: 1, text: 'Reworded.' }] }),
        projection,
        viewport,
      );
      expect(said(reworded)).toEqual(['Reworded.']);
      expect(body(reworded)).toBe(body(before));
      expect(loader.loadPlayerModel).toHaveBeenCalledTimes(1);

      expect(said(scene.build(at(11, {}, { identity: 'example-2', speech: undefined }), projection, viewport))).toEqual(
        [],
      );
      expect(
        said(
          scene.build(
            at(11, {}, { identity: 'example-3', speech: [{ tick: 11, ticks: 1, text: 'Mine.' }] }),
            projection,
            viewport,
          ),
        ),
      ).toEqual(['Mine.']);
      scene.dispose();
    });

    it('says nothing while hidden, fully transparent or before its first frame', async () => {
      const { scene } = await loadedScene();
      expect(said(scene.build(at(11, {}, { visible: false }), projection, viewport))).toEqual([]);
      expect(said(scene.build(at(11, {}, { opacity: 0 }), projection, viewport))).toEqual([]);
      const early = [{ tick: 5, ticks: 10, text: 'too soon' }];
      expect(said(scene.build(at(9, {}, { speech: early }), projection, viewport))).toEqual([]);
      expect(said(scene.build(at(10, {}, { speech: early }), projection, viewport))).toEqual(['too soon']);
      scene.dispose();
    });

    it('stands above the ghost’s prayer icon at its head, faded like it, in the overhead text style', async () => {
      const { scene } = await loadedScene();
      const praying = frames.map((frame) => ({ ...frame, overheadPrayer: PrayerType.ProtectRange }));
      const queue = scene.build(at(11, {}, { frames: praying }), projection, viewport);
      const icon = queue.overheadIcons?.find((candidate) => candidate.key === 'prayer-overhead-ghost');
      const [line] = (queue.overheadTexts ?? []).filter((text) => text.key === 'ghost-speech');
      expect(icon).toBeDefined();
      // The text stands its line box on screenY; the icon is centered on its own.
      expect(line).toMatchObject({
        screenX: icon?.screenX,
        textColor: '#ffff00',
        fontSize: 16,
        opacity: icon?.opacity,
      });
      expect(line.screenY).toBeLessThan((icon?.screenY ?? 0) - (icon?.height ?? 0) / 2);
      // With no prayer up, it drops to the head.
      const bare = (scene.build(at(11), projection, viewport).overheadTexts ?? []).find(
        (t) => t.key === 'ghost-speech',
      );
      expect(bare?.screenY).toBeGreaterThan(line.screenY);
      expect(bare?.screenY).toBeLessThanOrEqual(205);
      scene.dispose();
    });

    it('in 2D stands above the ghost’s label as well', async () => {
      const { scene } = await loadedScene();
      const queue = scene.build(
        at(11, { options: { ...context().options, renderMode: '2d' } }, { label: 'Ghost' }),
        projection,
        viewport,
      );
      const label = queue.commands.find((command) => command.kind === 'text2d' && command.text === 'Ghost');
      const line = (queue.overheadTexts ?? []).find((text) => text.key === 'ghost-speech');
      if (label?.kind !== 'text2d' || !line) expect.fail('no label or speech');
      // The label's glyphs rise about 12 px above its baseline.
      expect(line.screenY).toBeLessThan(label.position.y - 12);
      scene.dispose();
    });

    it('leaves every other overhead, and everything with no speech, exactly as without it', async () => {
      const plain = await loadedScene();
      const speaking = await loadedScene();
      const npc = { ...makeSnapshot({ id: 'boss', npcTypeId: 1, position: [40, 40], size: 1 }), history: new Map() };
      const events = [
        {
          type: 'overhead_text',
          eventId: 1,
          tick: 11,
          anchor: { actorId: 'boss' },
          overheadText: 'Boss line',
          overheadCycle: 5,
        },
        {
          type: 'overhead_text',
          eventId: 2,
          tick: 11,
          anchor: { actorId: 'player' },
          overheadText: 'Player line',
          overheadCycle: 5,
        },
      ] as GameEvent[];
      const withNpc = (overrides: Partial<RenderContext>) =>
        ({
          ...overrides,
          events,
          simulationState: { ...overrides.simulationState!, npcs: [npc] },
        }) as Partial<RenderContext>;
      const plainQueue = plain.scene.build(
        context(withNpc({ simulationState: { ...baseState, currentTick: 11 } })),
        projection,
        viewport,
      );
      const speakingQueue = speaking.scene.build(
        at(11, withNpc({ simulationState: { ...baseState, currentTick: 11 } })),
        projection,
        viewport,
      );
      const others = (queue: RenderQueue) =>
        structuredClone((queue.overheadTexts ?? []).filter((text) => text.key !== 'ghost-speech'));
      expect(others(plainQueue).map((text) => text.text)).toContain('Boss line');
      expect(others(speakingQueue)).toEqual(others(plainQueue));
      expect(speakingQueue.overheadIcons?.find((icon) => icon.key === 'prayer-overhead-player')).toEqual(
        plainQueue.overheadIcons?.find((icon) => icon.key === 'prayer-overhead-player'),
      );
      expect(said(speakingQueue)).toEqual([speech[0].text]);
      // Nothing to the chat, events or audio: the events handed in are the only ones.
      expect(events).toHaveLength(2);

      const silent = speaking.scene.build(
        at(11, withNpc({ simulationState: { ...baseState, currentTick: 11 } }), { speech: undefined }),
        projection,
        viewport,
      );
      expect(structuredClone(silent.overheadTexts ?? [])).toEqual(structuredClone(plainQueue.overheadTexts ?? []));
      plain.scene.dispose();
      speaking.scene.dispose();
    });
  });
});

describe('the scene’s step marks slot', () => {
  /** A tell on tick 9, read on 12: the step tile [31, 30], east of the player on [30, 30]. */
  const mark = { id: 'tell', tellTick: 9, readTick: 12, step: [31, 30], stood: null } as const;
  const input = (overrides: Partial<StepMarksInput['marks'][number]> = {}): StepMarksInput => ({
    marks: [{ ...mark, ...overrides }],
  });
  const twoD = (overrides: Partial<RenderContext> = {}) =>
    context({ options: { ...context().options, renderMode: '2d', tileMarkerWidth: 3 }, ...overrides });
  const flatTerrain = (scene: SceneCompositor) => {
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
  };
  /** The wall clock the arrow bounces and pops on. */
  let wallMs = 0;
  beforeEach(() => {
    wallMs = 5000;
    vi.spyOn(performance, 'now').mockImplementation(() => wallMs);
  });
  /** 2D tile polygons (closed) stroked in `hex`, at full alpha. */
  const outlined = (queue: RenderQueue, hex: string) =>
    queue.commands.filter(
      (command): command is Extract<RenderCommand, { kind: 'poly2d' }> =>
        command.kind === 'poly2d' &&
        command.closePath !== false &&
        command.stroke !== undefined &&
        rgbaToHex(command.stroke.color) === hex &&
        command.stroke.color.a === 1,
    );
  const rgbaToHex = ({ r, g, b }: { r: number; g: number; b: number }) =>
    `#${[r, g, b]
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`.toUpperCase();
  /** 3D tile meshes in `hex`. */
  const meshesIn = (scene: SceneCompositor, queue: RenderQueue, hex: string) => {
    const hsl = scene['hexToPackedHsl'](hex);
    return queue.commands.filter(
      (command): command is NpcMesh3DCommand =>
        command.kind === 'mesh3d' &&
        !command.meshId.startsWith('step-arrow') &&
        (command as NpcMesh3DCommand).perVertexHslColors?.[0] === hsl,
    );
  };
  /** A camera looking straight down, north up the screen: camera up is north. */
  const VIEW = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -31.5, -30.5, -20, 1]);
  const camera = { ...projection, viewMatrix: () => VIEW, projectionMatrix: () => new Float32Array(16) };
  const LAYERS_3D = { shadowZ: Z_LAYERS.TILE_MARKERS + 0.15, spriteZ: Z_LAYERS.TILE_MARKERS + 0.2 };
  const LAYERS_2D = { shadowZ: Z_LAYERS.TILE_MARKERS + 0.15, spriteZ: Z_LAYERS.PLAYER + 1 };
  /** The 3D arrow: its shadow and its sprite. */
  const arrows = (queue: RenderQueue) =>
    queue.commands.filter(
      (command): command is NpcMesh3DCommand => command.kind === 'mesh3d' && command.meshId.startsWith('step-arrow-'),
    );
  const sprite = (queue: RenderQueue) => arrows(queue).find((command) => command.meshId === 'step-arrow-sprite');
  /** Where the sprite's tip lands. */
  const tipOf = (command: NpcMesh3DCommand) => [...command.modelMatrix.slice(12, 15)];
  /** The 2D arrow: its shadow and its sprite's quads. */
  const arrows2D = (queue: RenderQueue) =>
    queue.commands.filter(
      (command): command is Extract<RenderCommand, { kind: 'poly2d' }> =>
        command.kind === 'poly2d' && (command.zIndex === LAYERS_2D.shadowZ || command.zIndex === LAYERS_2D.spriteZ),
    );

  it('in 2D marks the step tile as a tile marker at the marker width with a faint fill, and draws the arrow over it', async () => {
    const { scene } = await loadedScene();
    const queue = scene.build(twoD({ stepMarks: input() }), projection, viewport);
    const [tile] = outlined(queue, STEP_TILE_HEX);
    expect(outlined(queue, STEP_TILE_HEX)).toHaveLength(1);
    expect(tile.points).toEqual(projection.tilePolygonScreen({ x: 31, y: 30 }));
    expect(tile.stroke?.widthPx).toBe(3);
    expect(rgbaToHex(tile.fill as { r: number; g: number; b: number })).toBe(STEP_TILE_HEX);
    expect((tile.fill as { a: number }).a).toBeCloseTo(STEP_TILE_FILL_ALPHA);
    // Exactly what `stepArrow2D` draws over the tile's centre, popping in: its shadow on the floor,
    // its sprite over the actors.
    const center = projection.tileToScreen({ x: 31, y: 30 })!;
    const tilePx = scene['getTileSize'](projection, [31, 30]);
    expect(arrows2D(queue)).toEqual(
      stepArrow2D(center, tilePx, (delta) => projection.tileDeltaToScreen(delta), wallMs, 0.4, LAYERS_2D),
    );
    expect(queue.commands.indexOf(arrows2D(queue)[0])).toBeGreaterThan(queue.commands.indexOf(tile));
    scene.dispose();
  });

  it('in 3D marks the step tile with the tile-marker meshes, then the arrow over its centre', async () => {
    const { scene } = await loadedScene();
    flatTerrain(scene);
    const queue = scene.build(context({ stepMarks: input() }), camera, viewport);
    const tile = meshesIn(scene, queue, STEP_TILE_HEX);
    // The fill and the outline, both on the step tile, in the tile markers' order.
    expect(tile.map((command) => command.meshId)).toEqual([
      expect.stringMatching(/-31-30$/),
      expect.stringMatching(/^outline-31-30-31-30-/),
    ]);
    expect(tile[0].perVertexAlphas?.[0]).toBeCloseTo(STEP_TILE_FILL_ALPHA);
    // Its shadow and sprite, as `stepArrow3D` draws them over the tile centre's ground (flat here),
    // after the outline.
    expect(arrows(queue)).toEqual(stepArrow3D(VIEW, [31.5, 30.5, 0], wallMs, 0.4, LAYERS_3D));
    expect(queue.commands.indexOf(arrows(queue)[0])).toBeGreaterThan(queue.commands.indexOf(tile[1]));
    expect(tipOf(sprite(queue)!)).toEqual([31.5, expect.closeTo(30.5 + stepArrowRaise(wallMs)), 0]);
    scene.dispose();
  });

  it('stands the arrow on the ground under the tile centre', async () => {
    const { scene } = await loadedScene();
    // Raised ground: OSRS heights are negative upwards, 128 a tile. Camera up along world up here.
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65).fill(-64));
    const side = new Float32Array([1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1]);
    wallMs = 0;
    const sideways = { ...camera, viewMatrix: () => side };
    const queue = scene.build(context({ stepMarks: input() }), sideways, viewport);
    expect(tipOf(sprite(queue)!)).toEqual([31.5, 30.5, expect.closeTo(0.5 + STEP_ARROW_LOW)]);
    scene.dispose();
  });

  it('bounces on the wall clock, along camera up, with the scene held', async () => {
    const { scene } = await loadedScene();
    flatTerrain(scene);
    // No frame time passes in the scene (a held or paused fight); only the wall clock moves.
    const held = () =>
      context({ stepMarks: input(), frameDeltaMs: 0, timeline: { timelineKey: 'live', paused: true } });
    const north = (ms: number) => {
      wallMs = ms;
      return tipOf(sprite(scene.build(held(), camera, viewport))!)[1];
    };
    const heights = [5000, 5150, 5300, 5450].map((ms) => north(ms) - 30.5);
    expect(heights).toEqual([5000, 5150, 5300, 5450].map((ms) => expect.closeTo(stepArrowRaise(ms))));
    expect(new Set(heights.map((height) => height.toFixed(3))).size).toBe(4);
    expect(north(5900)).toBeCloseTo(north(5000));
    scene.dispose();
  });

  it('pops in, and again after a while unseen, keeping no state for tiles it no longer draws', async () => {
    const { scene } = await loadedScene();
    flatTerrain(scene);
    const scale = () => sprite(scene.build(context({ stepMarks: input() }), camera, viewport))!.modelMatrix[0];
    expect(scale()).toBeCloseTo(0.4);
    wallMs += STEP_ARROW_POP_MS / 2;
    expect(scale()).toBeGreaterThan(0.4);
    wallMs += STEP_ARROW_POP_MS / 2;
    expect(scale()).toBe(1);
    // Gone for a while (no marks), then back: it pops in again, and nothing was kept meanwhile.
    scene.build(context(), camera, viewport);
    expect(scene['stepArrowPops'].size).toBe(1);
    wallMs += 300;
    scene.build(context(), camera, viewport);
    expect(scene['stepArrowPops'].size).toBe(0);
    expect(scale()).toBeCloseTo(0.4);
    scene.dispose();
  });

  // Regression: a mark present on the first frames cached its outline at height 0 before the terrain
  // loaded, and the outline drew about a tile and a half from its fill for the rest of the session.
  it('in 3D waits for the terrain, as the tile markers do, then draws the tile and its arrow', async () => {
    const { scene } = await loadedScene();
    const marked = () => context({ stepMarks: input() });
    expect(scene['terrainHeights']).toBeFalsy();
    const before = scene.build(marked(), camera, viewport);
    expect(meshesIn(scene, before, STEP_TILE_HEX)).toEqual([]);
    expect(arrows(before)).toEqual([]);
    flatTerrain(scene);
    const after = scene.build(marked(), camera, viewport);
    expect(meshesIn(scene, after, STEP_TILE_HEX)).toHaveLength(2);
    expect(arrows(after)).toHaveLength(2);
    scene.dispose();
  });

  it('draws no 3D arrow without a camera to face, keeping the tile', async () => {
    const { scene } = await loadedScene();
    flatTerrain(scene);
    const queue = scene.build(context({ stepMarks: input() }), projection, viewport);
    expect(arrows(queue)).toEqual([]);
    expect(meshesIn(scene, queue, STEP_TILE_HEX)).toHaveLength(2);
    scene.dispose();
  });

  it("draws after the player's own markers, so it wins on a shared tile", async () => {
    const { scene } = await loadedScene();
    const queue = scene.build(
      twoD({
        stepMarks: input(),
        options: { ...twoD().options, showTileMarkers: true },
        tileMarkers: [{ x: 31, y: 30, color: '#00FF00', opacity: 1 }],
      }),
      projection,
      viewport,
    );
    const own = queue.commands.findIndex(
      (c) => c.kind === 'poly2d' && c.stroke && rgbaToHex(c.stroke.color) === '#00FF00',
    );
    const step = queue.commands.indexOf(outlined(queue, STEP_TILE_HEX)[0]);
    expect(own).toBeGreaterThanOrEqual(0);
    expect(step).toBeGreaterThan(own);
    scene.dispose();
  });

  it("hides the arrow on the player's true tile, keeping the tile", async () => {
    const { scene } = await loadedScene();
    flatTerrain(scene);
    expect(arrows(scene.build(context({ stepMarks: input() }), camera, viewport))).toHaveLength(2);
    const standing = { ...baseState, playerPosition: [31, 30] as [number, number] };
    const onIt = scene.build(context({ stepMarks: input(), simulationState: standing }), camera, viewport);
    expect(arrows(onIt)).toEqual([]);
    expect(meshesIn(scene, onIt, STEP_TILE_HEX)).toHaveLength(2);
    const in2D = scene.build(twoD({ stepMarks: input(), simulationState: standing }), projection, viewport);
    expect(arrows2D(in2D)).toEqual([]);
    expect(outlined(in2D, STEP_TILE_HEX)).toHaveLength(1);
    scene.dispose();
  });

  it('outlines where the learner stood in red, unfilled and without an arrow, never on the step tile', async () => {
    const { scene } = await loadedScene();
    const stood = scene.build(twoD({ stepMarks: input({ stood: [30, 30] }) }), projection, viewport);
    const [red] = outlined(stood, STOOD_TILE_HEX);
    expect(red.points).toEqual(projection.tilePolygonScreen({ x: 30, y: 30 }));
    expect(red.fill).toBeUndefined();
    expect(red.stroke?.widthPx).toBe(3);
    // One arrow, the step tile's.
    expect(arrows2D(stood)).toEqual(arrows2D(scene.build(twoD({ stepMarks: input() }), projection, viewport)));
    const onStep = scene.build(twoD({ stepMarks: input({ stood: [31, 30] }) }), projection, viewport);
    expect(outlined(onStep, STOOD_TILE_HEX)).toEqual([]);
    scene.dispose();
  });

  it('draws nothing before the tell or after the read tick, or for no marks', async () => {
    const { scene } = await loadedScene();
    for (const currentTick of [8, 13]) {
      const queue = scene.build(
        twoD({ stepMarks: input({ stood: [30, 30] }), simulationState: { ...baseState, currentTick } }),
        projection,
        viewport,
      );
      expect(outlined(queue, STEP_TILE_HEX)).toEqual([]);
      expect(outlined(queue, STOOD_TILE_HEX)).toEqual([]);
      expect(arrows2D(queue)).toEqual([]);
    }
    const none = scene.build(twoD({ stepMarks: { marks: [] } }), projection, viewport);
    expect(outlined(none, STEP_TILE_HEX)).toEqual([]);
    scene.dispose();
  });

  it('leaves the rest of the scene and the state exactly as without it', async () => {
    const plain = await loadedScene();
    const marked = await loadedScene();
    flatTerrain(plain.scene);
    flatTerrain(marked.scene);
    const state = structuredClone(baseState);
    const without = drawn(plain.scene.build(context(), camera, viewport));
    const queue = marked.scene.build(context({ stepMarks: input({ stood: [30, 30] }) }), camera, viewport);
    const own = new Set([
      ...meshesIn(marked.scene, queue, STEP_TILE_HEX),
      ...meshesIn(marked.scene, queue, STOOD_TILE_HEX),
      ...arrows(queue),
    ]);
    // The step tile's fill and outline, the red outline, the arrow's shadow and sprite.
    expect(own.size).toBe(5);
    const rest = drawn({
      ...queue,
      commands: queue.commands.filter((command) => !own.has(command as NpcMesh3DCommand)),
    });
    expect(rest).toEqual(without);
    expect(baseState).toEqual(state);
    plain.scene.dispose();
    marked.scene.dispose();
  });
});
