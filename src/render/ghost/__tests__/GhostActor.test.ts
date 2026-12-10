import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MALE_APPEARANCE } from '../../../rs/model/PlayerModelLoader';
import type { NpcMesh3DCommand } from '../../core/commands';
import type { PlayerAnimatedMeshPair } from '../../player/PlayerAnimationController';
import { PlayerAnimationController } from '../../player/PlayerAnimationController';
import { GhostActor, type GhostAssets, type GhostBodyUpdate, GhostMesh } from '../GhostActor';
import type { GhostActorInput } from '../ghostActorInput';
import { sampleGhostPose } from '../ghostSampling';
import { fakeAnimationSystem, fakePlayerModelLoader, ghostFrame, ghostInput, settleGhostLoads } from './ghostFixtures';

afterEach(() => {
  vi.restoreAllMocks();
});

function assets(loader = fakePlayerModelLoader()): GhostAssets & { loader: ReturnType<typeof fakePlayerModelLoader> } {
  return { loader, animationSystem: fakeAnimationSystem(), appearance: DEFAULT_MALE_APPEARANCE };
}

/** The pose at displayed tick `floor(time)`, `time`'s fraction through it. */
function poseAt(frames: GhostActorInput['frames'], time: number) {
  return sampleGhostPose(frames, Math.floor(time), time - Math.floor(time));
}

function update(input: GhostActorInput, tick: number, overrides: Partial<GhostBodyUpdate> = {}): GhostBodyUpdate {
  const pose = poseAt(input.frames, tick);
  if (!pose) throw new Error(`no ghost pose at ${tick}`);
  return {
    pose,
    deltaMs: 16,
    speedMultiplier: 1,
    groundZ: () => 0,
    sorterCamera: null,
    opacity: input.opacity,
    zIndex: 70,
    ...overrides,
  };
}

async function loadedGhost(input = ghostInput(), shared = assets()) {
  const ghost = new GhostActor();
  ghost.setSource(input);
  ghost.requestGear(shared, input.frames[0].equipment);
  await settleGhostLoads();
  return { ghost, input, shared };
}

describe('GhostMesh', () => {
  /** Face `n` of a part: its three vertices carry position n, hsl 100 + n, alpha `alpha`. */
  function part(faces: number[], alpha: number) {
    const vertices = faces.flatMap((face) => [face, face, face]);
    return {
      positions: new Float32Array(vertices.flatMap((face, corner) => [face, corner % 3, 0])),
      normals: new Float32Array(vertices.length * 3),
      hslColors: new Float32Array(vertices.map((face) => 100 + face)),
      alphas: new Float32Array(vertices.length).fill(alpha),
      faceBias: new Float32Array(vertices.length),
    };
  }

  it('fades opaque faces with translucent ones, in the sorter’s painter order, keeping each face’s winding', () => {
    const mesh = new GhostMesh(4);
    const pair: PlayerAnimatedMeshPair = { opaque: part([0, 1], 1), transparent: part([2, 3], 0.5) };

    mesh.write(pair);
    mesh.applyOpacity(0.4);

    expect(mesh.vertexCount).toBe(12);
    // Painter order, as the live player draws: opaque 0, 1, then translucent 2, 3. The depth pre-pass
    // decides which surface shows; the order only settles faces at exactly the same depth.
    expect([...mesh.hslColors.subarray(0, 12)]).toEqual([100, 100, 100, 101, 101, 101, 102, 102, 102, 103, 103, 103]);
    expect([...mesh.positions.subarray(0, 9)]).toEqual([0, 0, 0, 0, 1, 0, 0, 2, 0]);
    expect([...mesh.alphas.subarray(0, 12)].map((alpha) => Number(alpha.toFixed(3)))).toEqual([
      0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2,
    ]);
  });
});

describe('GhostActor', () => {
  it('loads its body after the frame that asked, then draws one translucent, depth-writing command of its own', async () => {
    const shared = assets();
    const ghost = new GhostActor();
    const input = ghostInput();
    ghost.setSource(input);
    ghost.requestGear(shared, {});

    expect(shared.loader.loadPlayerModel).not.toHaveBeenCalled();
    expect(ghost.update(update(input, 10.5))).toBeNull();
    await settleGhostLoads();

    const command = ghost.update(update(input, 10.5)) as NpcMesh3DCommand;
    expect(shared.loader.loadPlayerModel).toHaveBeenCalledTimes(1);
    expect(command).toMatchObject({
      kind: 'mesh3d',
      depth: 'readwrite',
      blend: 'normal',
      // The body's depth first, then its color where a fragment lies at that depth; drawn last.
      depthPrepass: true,
      cullFace: 'back',
      animated: true,
      zIndex: 70,
    });
    expect(command.meshId).toMatch(/^ghost-player-/);
    expect(command.meshId).not.toMatch(/^player-model/);
    // Every face, the opaque ones included, is faded by the ghost's opacity.
    expect(command.perVertexAlphas?.length).toBe(9);
    expect(Math.max(...(command.perVertexAlphas ?? []))).toBeCloseTo(0.6);
    // Placed on its sampled tile's center, with no axis flipped.
    expect([...command.modelMatrix.subarray(12, 15)]).toEqual([20.5, 20.5, expect.any(Number)]);
  });

  it('uses the source’s appearance when it names one, else the live player’s', async () => {
    const appearance = { ...DEFAULT_MALE_APPEARANCE, gender: 1 as const };
    const { shared } = await loadedGhost(ghostInput({ appearance }));
    expect(shared.loader.loadPlayerModel).toHaveBeenCalledWith(appearance, {});
    const second = await loadedGhost(ghostInput({ identity: 'other' }));
    expect(second.shared.loader.loadPlayerModel).toHaveBeenCalledWith(DEFAULT_MALE_APPEARANCE, {});
  });

  it('reloads only its own body on a gear change, drawing the old body until the new one is ready', async () => {
    const { ghost, input, shared } = await loadedGhost();
    const before = ghost.update(update(input, 10.2))?.meshId;

    ghost.requestGear(shared, { weapon: 4151 });
    expect(ghost.update(update(input, 10.3))?.meshId).toBe(before);
    await settleGhostLoads();

    expect(shared.loader.loadPlayerModel).toHaveBeenLastCalledWith(DEFAULT_MALE_APPEARANCE, { weapon: 4151 });
    const after = ghost.update(update(input, 10.4))?.meshId;
    expect(after).toMatch(/^ghost-player-/);
    expect(after).not.toBe(before);
    // The same gear again loads nothing.
    ghost.requestGear(shared, { weapon: 4151 });
    await settleGhostLoads();
    expect(shared.loader.loadPlayerModel).toHaveBeenCalledTimes(2);
  });

  it('cancels a load that a replaced or cleared source no longer wants', async () => {
    const shared = assets();
    const ghost = new GhostActor();
    ghost.setSource(ghostInput({ identity: 'old' }));
    ghost.requestGear(shared, { weapon: 1 });
    ghost.setSource(ghostInput({ identity: 'new' }));
    await settleGhostLoads();
    expect(shared.loader.loadPlayerModel).not.toHaveBeenCalled();
    expect(ghost.isBodyReady()).toBe(false);

    ghost.requestGear(shared, { weapon: 2 });
    ghost.setSource(undefined);
    await settleGhostLoads();
    expect(shared.loader.loadPlayerModel).not.toHaveBeenCalled();

    ghost.setSource(ghostInput({ identity: 'third' }));
    ghost.requestGear(shared, { weapon: 3 });
    ghost.requestGear(shared, { weapon: 4 });
    await settleGhostLoads();
    // Only the latest gear request loads.
    expect(shared.loader.loadPlayerModel).toHaveBeenCalledTimes(1);
    expect(shared.loader.loadPlayerModel).toHaveBeenCalledWith(DEFAULT_MALE_APPEARANCE, { weapon: 4 });
  });

  it('drops its body, controller and pending load when the source is replaced or disposed', async () => {
    const { ghost, shared } = await loadedGhost();
    expect(ghost.isBodyReady()).toBe(true);

    ghost.setSource(ghostInput({ identity: 'replacement' }));
    expect(ghost.isBodyReady()).toBe(false);

    ghost.requestGear(shared, {});
    ghost.dispose();
    await settleGhostLoads();
    expect(ghost.isBodyReady()).toBe(false);
    expect(ghost.isLoading()).toBe(false);
  });

  it('keeps its body while the same source’s frames are rebuilt under the same identity', async () => {
    const { ghost, input } = await loadedGhost();
    ghost.setSource({ ...input, frames: [...input.frames, ghostFrame(13)] });
    expect(ghost.isBodyReady()).toBe(true);
  });

  it('does not retry gear that failed to load, and waits for the assets it needs', async () => {
    const loader = fakePlayerModelLoader();
    loader.loadPlayerModel.mockReturnValue(undefined);
    const shared = assets(loader);
    const ghost = new GhostActor();
    ghost.setSource(ghostInput());
    ghost.requestGear({ ...shared, animationSystem: null }, {});
    ghost.requestGear({ ...shared, loader: null }, {});
    await settleGhostLoads();
    expect(loader.loadPlayerModel).not.toHaveBeenCalled();

    ghost.requestGear(shared, {});
    await settleGhostLoads();
    ghost.requestGear(shared, {});
    await settleGhostLoads();
    expect(loader.loadPlayerModel).toHaveBeenCalledTimes(1);
    expect(ghost.isBodyReady()).toBe(false);
  });

  it('plays a frame’s attack cue through the replay’s sequence lookup, from the cue’s tick', async () => {
    const input = ghostInput({
      frames: [ghostFrame(10), ghostFrame(11, { cues: [{ kind: 'attack', sequenceIds: [-1, 422] }] }), ghostFrame(12)],
    });
    const { ghost } = await loadedGhost(input);
    const frameState = vi.spyOn(PlayerAnimationController.prototype, 'restorePrimaryAt');

    ghost.update(update(input, 10.9));
    expect(frameState.mock.calls.at(-1)?.[0]).toBeNull();
    ghost.update(update(input, 11.5));
    const primary = frameState.mock.calls.at(-1)?.[0];
    expect(primary?.clip).toMatchObject({ kind: 'attack', sequence: { id: -1 } });
    // Half a tick in: 15 client cycles.
    expect(primary?.elapsedTicks).toBe(15);
  });

  it('resets its pose on a backwards jump but not while time runs forward', async () => {
    const { ghost, input } = await loadedGhost();
    const reset = vi.spyOn(PlayerAnimationController.prototype, 'reset');
    ghost.update(update(input, 11));
    ghost.update(update(input, 11.5));
    expect(reset).not.toHaveBeenCalled();
    ghost.update(update(input, 10.2));
    expect(reset).toHaveBeenCalledTimes(1);
    ghost.reset();
    expect(reset).toHaveBeenCalledTimes(2);
  });

  it('owns its matrix: two ghosts never share one', async () => {
    const first = await loadedGhost();
    const second = await loadedGhost(ghostInput({ identity: 'b' }));
    const a = first.ghost.update(update(first.input, 10.5));
    const b = second.ghost.update(
      update(second.input, 10.5, { pose: poseAt([ghostFrame(10, { tile: [3, 3] })], 10.5)! }),
    );
    expect(a?.modelMatrix).not.toBe(b?.modelMatrix);
    expect(a?.modelMatrix[12]).toBe(20.5);
    expect(b?.modelMatrix[12]).toBe(3.5);
  });
});
