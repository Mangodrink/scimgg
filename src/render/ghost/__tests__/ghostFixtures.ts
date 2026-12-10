import { vi } from 'vitest';
import { ModelData } from '../../../rs/model/ModelData';
import type { PlayerEquipment, PlayerModelData, PlayerModelLoader } from '../../../rs/model/PlayerModelLoader';
import type { AnimationSequence, AnimationSystem } from '../../core/animation';
import type { GhostActorInput, GhostFrame } from '../ghostActorInput';

/**
 * A small upright body: two opaque faces and one translucent one, each a fresh model per load as
 * `PlayerModelLoader` returns. OSRS model y is height with negative up.
 */
export function bodyModelData(): PlayerModelData {
  const model = new ModelData();
  const faces = [
    { z: 0, alpha: 0 },
    { z: 10, alpha: 0 },
    { z: 20, alpha: 96 },
  ];
  model.verticesCount = model.usedVertexCount = faces.length * 3;
  model.faceCount = faces.length;
  model.verticesX = new Int32Array(faces.flatMap(() => [-40, 40, 0]));
  model.verticesY = new Int32Array(faces.flatMap(() => [0, 0, -200]));
  model.verticesZ = new Int32Array(faces.flatMap(({ z }) => [z, z, z]));
  model.indices1 = new Int32Array(faces.map((_, index) => index * 3));
  model.indices2 = new Int32Array(faces.map((_, index) => index * 3 + 1));
  model.indices3 = new Int32Array(faces.map((_, index) => index * 3 + 2));
  model.faceColors = new Uint16Array(faces.map((_, index) => 1000 + index));
  model.faceAlphas = new Int8Array(faces.map(({ alpha }) => alpha));
  model.faceRenderPriorities = new Int8Array(faces.length);
  return {
    mergedModel: model,
    litColors: {
      faceColors1: new Int32Array(faces.map((_, index) => 1000 + index)),
      faceColors2: new Int32Array(faces.map((_, index) => 1000 + index)),
      faceColors3: new Int32Array(faces.map((_, index) => 1000 + index)),
    },
    weaponShieldFaceMask: new Uint8Array(faces.length),
    subModelFaceCounts: [faces.length],
  };
}

export function fakePlayerModelLoader(): PlayerModelLoader & {
  loadPlayerModel: ReturnType<typeof vi.fn<(a: unknown, e: PlayerEquipment) => PlayerModelData | undefined>>;
} {
  return { loadPlayerModel: vi.fn((_appearance: unknown, _equipment: PlayerEquipment) => bodyModelData()) } as never;
}

/** Sequence `id` with four one-cycle frames; ids under 100 are movement poses, the rest one-shots. */
export function sequence(id: number, frames = 4, forcedPriority = 6): AnimationSequence {
  return {
    id,
    frameIds: Array.from({ length: frames }, (_, index) => id * 100 + index),
    frameLengths: Array.from({ length: frames }, () => 30),
    looping: true,
    heightOffset: 0,
    precedenceAnimating: 1,
    priority: 1,
    forcedPriority,
  };
}

/** Every sequence id resolves to a frame-based {@link sequence}; frames apply no transform. */
export function fakeAnimationSystem(): AnimationSystem {
  return {
    loadSeqType: (id: number) => ({ id, isSkeletalSeq: () => false }),
    createSequenceFromSeqType: (type: { id: number }) => sequence(type.id),
    loadFrame: () => undefined,
  } as unknown as AnimationSystem;
}

export function ghostFrame(tick: number, overrides: Partial<GhostFrame> = {}): GhostFrame {
  return {
    tick,
    previousTile: [20, 20],
    tile: [20, 20],
    path: [],
    facing: 0,
    running: false,
    attackTarget: null,
    equipment: {},
    overheadPrayer: null,
    cues: [],
    clicks: [],
    ...overrides,
  };
}

export function ghostInput(overrides: Partial<GhostActorInput> = {}): GhostActorInput {
  return {
    identity: 'example-1',
    frames: [ghostFrame(10), ghostFrame(11), ghostFrame(12)],
    tickOffset: 0,
    visible: true,
    opacity: 0.6,
    ...overrides,
  };
}

/** Runs the microtasks a ghost gear load waits for. */
export async function settleGhostLoads(): Promise<void> {
  for (let index = 0; index < 3; index++) await Promise.resolve();
}
