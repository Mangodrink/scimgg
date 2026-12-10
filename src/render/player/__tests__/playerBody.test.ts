import { describe, expect, it } from 'vitest';
import type { CacheInfo } from '../../../rs/cache/CacheInfo';
import { IdentKit } from '../../../rs/config/identkit/IdentKit';
import { ModelData } from '../../../rs/model/ModelData';
import { DEFAULT_MALE_APPEARANCE, PlayerModelLoader } from '../../../rs/model/PlayerModelLoader';
import { SeqBase } from '../../../rs/model/seq/SeqBase';
import { SeqFrame } from '../../../rs/model/seq/SeqFrame';
import { SeqTransformType } from '../../../rs/model/seq/SeqTransformType';
import type { AnimationSystem } from '../../core/animation';
import { PlayerModelAdapter, restPose } from '../playerBody';

const CACHE: CacheInfo = {
  name: 'test',
  game: 'oldschool',
  environment: 'live',
  revision: 240,
  timestamp: '',
  size: 0,
};

/** One translucent triangle, skinned to label 0 so an alpha transform reaches its face. */
function translucentPart(): ModelData {
  const model = new ModelData();
  model.verticesCount = model.usedVertexCount = 3;
  model.faceCount = 1;
  model.verticesX = new Int32Array([0, 100, 50]);
  model.verticesY = new Int32Array([0, 0, -100]);
  model.verticesZ = new Int32Array([0, 0, 100]);
  model.indices1 = new Int32Array([0]);
  model.indices2 = new Int32Array([1]);
  model.indices3 = new Int32Array([2]);
  model.faceColors = new Uint16Array([900]);
  model.faceAlphas = new Int8Array([20]);
  model.vertexSkins = new Int32Array([0, 0, 0]);
  model.faceSkins = new Int32Array([0]);
  return model;
}

/** The real loader over a one-kit appearance: its body is the single loaded part, not a merge. */
function onePartLoader(): PlayerModelLoader {
  const part = translucentPart();
  return new PlayerModelLoader(
    { load: () => expect.fail('no worn items'), getCount: () => 0, clearCache() {} },
    {
      load(id) {
        const kit = new IdentKit(id, CACHE);
        kit.models = [7];
        return kit;
      },
      getCount: () => 1,
      clearCache() {},
    },
    { getModel: (id) => (id === 7 ? part : undefined) },
  );
}

const ONE_KIT = {
  ...DEFAULT_MALE_APPEARANCE,
  hairKit: 1,
  jawKit: -1,
  torsoKit: -1,
  armsKit: -1,
  handsKit: -1,
  legsKit: -1,
  feetKit: -1,
};

/** Frame 1 fades label 0 by 10 × 8 alpha units, as a seq's alpha transform does. */
const FADE_FRAME = new SeqFrame(
  1,
  new SeqBase(1, 1, [SeqTransformType.ALPHA], [true], new Uint16Array([0]), [[0]]),
  1,
  [0],
  [10],
  [0],
  [0],
  [-1],
  true,
);

function body(loader: PlayerModelLoader) {
  const data = loader.loadPlayerModel(ONE_KIT, {});
  if (!data) expect.fail('no body loaded');
  const model = data.mergedModel;
  const rest = restPose(model);
  const system = { loadFrame: (id: number) => (id === 1 ? FADE_FRAME : undefined) } as unknown as AnimationSystem;
  const adapter = new PlayerModelAdapter(
    model,
    rest.x,
    rest.y,
    rest.z,
    rest.faceAlphas,
    system,
    () => null,
    () => {},
  );
  return { model, adapter, parts: data.subModelFaceCounts.length };
}

describe('player bodies loaded from one cache', () => {
  it('pose their own face alphas: posing and resetting one body never changes another', () => {
    const loader = onePartLoader();
    const live = body(loader);
    const ghost = body(loader);
    expect(live.parts).toBe(1);
    expect([...live.model.faceAlphas]).toEqual([20]);

    ghost.adapter.resetPose();
    ghost.adapter.applyFrame(1);
    expect([...ghost.model.faceAlphas]).toEqual([100]);
    expect([...live.model.faceAlphas]).toEqual([20]);

    ghost.adapter.resetPose();
    live.adapter.applyFrame(1);
    expect([...ghost.model.faceAlphas]).toEqual([20]);
    expect([...live.model.faceAlphas]).toEqual([100]);
  });

  it('rest a reloaded body on the cache’s alphas, not on the pose of the body it replaces', () => {
    const loader = onePartLoader();
    const before = body(loader);
    before.adapter.resetPose();
    before.adapter.applyFrame(1);
    expect([...before.model.faceAlphas]).toEqual([100]);

    // The live player's own gear reload loads the same part again mid-pose.
    const after = body(loader);
    expect([...after.model.faceAlphas]).toEqual([20]);
    after.adapter.resetPose();
    expect([...after.model.faceAlphas]).toEqual([20]);
  });
});
