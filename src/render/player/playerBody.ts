import {
  DEFAULT_ANIMATION_SET,
  getPlayerBlockAnimations,
  getWeaponAnimationSetWithFallbacks,
  PLAYER_EAT_SEQ_ID,
  type WeaponAnimationSet,
} from '../../data/weaponAnimations';
import type { ModelData } from '../../rs/model/ModelData';
import type { PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import type { AnimationSequence, AnimationSystem } from '../core/animation';
import type { PlayerAnimatedMeshPair } from './PlayerAnimationController';
import type { PlayerAnimationSet, PlayerAnimModelAdapter, PlayerPoseSet } from './playerAnimationTypes';

/**
 * Poses one player body's own mutable model. Each body (the player, the training ghost) owns its
 * model and rest-pose copies; nothing here is shared between bodies.
 */
export class PlayerModelAdapter implements PlayerAnimModelAdapter {
  constructor(
    private model: ModelData,
    private originalX: Int32Array,
    private originalY: Int32Array,
    private originalZ: Int32Array,
    private originalFaceAlphas: Int8Array | null,
    private animationSystem: AnimationSystem,
    private buildMeshFn: () => PlayerAnimatedMeshPair | null,
    private applyMeshFn: (meshPair: PlayerAnimatedMeshPair) => void,
  ) {}

  resetPose(): void {
    this.model.verticesX.set(this.originalX);
    this.model.verticesY.set(this.originalY);
    this.model.verticesZ.set(this.originalZ);
    // Restore original face alphas because transforms can mutate them across frame rebuilds.
    if (this.originalFaceAlphas && this.model.faceAlphas) {
      this.model.faceAlphas.set(this.originalFaceAlphas);
    }
  }

  applyFrame(frameId: number): void {
    const frame = this.animationSystem.loadFrame(frameId);
    if (frame) {
      this.model.animate(frame);
    }
  }

  applyFrameInterleaved(primaryFrameId: number, secondaryFrameId: number, interleaveOrder: number[]): void {
    const primaryFrame = this.animationSystem.loadFrame(primaryFrameId);
    const secondaryFrame = this.animationSystem.loadFrame(secondaryFrameId);
    if (primaryFrame && secondaryFrame) {
      this.model.animateInterleaved(primaryFrame, secondaryFrame, interleaveOrder);
    } else if (primaryFrame) {
      this.model.animate(primaryFrame);
    } else if (secondaryFrame) {
      this.model.animate(secondaryFrame);
    }
  }

  commitPose(): void {
    const meshPair = this.buildMeshFn();
    if (meshPair) {
      this.applyMeshFn(meshPair);
    }
  }

  applyMesh(meshPair: PlayerAnimatedMeshPair): void {
    this.applyMeshFn(meshPair);
  }
}

/**
 * Writes a player body's model matrix into `out`: OSRS model space scaled by `scale`, turned to OSRS
 * angle `facingAngle` and placed at world (`worldX`, `worldY`, `worldZ`). See the coordinate notes
 * in `docs/agent-reference.md`; no axis is flipped here.
 */
export function writePlayerModelMatrix(
  out: Float32Array,
  scale: number,
  worldX: number,
  worldY: number,
  worldZ: number,
  facingAngle: number,
): Float32Array {
  const theta = (facingAngle / 2048) * 2 * Math.PI;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  out[0] = scale * cos;
  out[1] = -scale * sin;
  out[2] = 0;
  out[3] = 0;
  out[4] = 0;
  out[5] = 0;
  out[6] = -scale;
  out[7] = 0;
  out[8] = scale * sin;
  out[9] = scale * cos;
  out[10] = 0;
  out[11] = 0;
  out[12] = worldX;
  out[13] = worldY;
  out[14] = worldZ;
  out[15] = 1;
  return out;
}

/** Rest-pose copies of a freshly loaded body's model, for {@link PlayerModelAdapter}. */
export function restPose(model: ModelData): {
  readonly x: Int32Array;
  readonly y: Int32Array;
  readonly z: Int32Array;
  readonly faceAlphas: Int8Array | null;
} {
  return {
    x: new Int32Array(model.verticesX),
    y: new Int32Array(model.verticesY),
    z: new Int32Array(model.verticesZ),
    faceAlphas: model.faceAlphas ? new Int8Array(model.faceAlphas) : null,
  };
}

/** `seqId` as a frame-based sequence; skeletal and missing sequences are null. */
export function frameBasedSequence(system: AnimationSystem, seqId: number): AnimationSequence | null {
  const seqType = system.loadSeqType(seqId);
  if (!seqType || seqType.isSkeletalSeq()) return null;
  return system.createSequenceFromSeqType(seqType) ?? null;
}

/** The first of `seqIds` that is a frame-based sequence. */
export function firstFrameBasedSequence(system: AnimationSystem, seqIds: readonly number[]): AnimationSequence | null {
  for (const seqId of seqIds) {
    const sequence = frameBasedSequence(system, seqId);
    if (sequence) return sequence;
  }
  return null;
}

function slotSequence(
  system: AnimationSystem,
  animSets: readonly WeaponAnimationSet[],
  slot: keyof WeaponAnimationSet,
): AnimationSequence | null {
  for (const animSet of animSets) {
    const seqId = animSet[slot];
    if (seqId === undefined) continue;
    const sequence = frameBasedSequence(system, seqId);
    if (sequence) return sequence;
  }
  return null;
}

function poseSet(system: AnimationSystem, animSets: readonly WeaponAnimationSet[]): PlayerPoseSet {
  return {
    idle: slotSequence(system, animSets, 'idle'),
    walk: slotSequence(system, animSets, 'walk'),
    run: slotSequence(system, animSets, 'run'),
    turnLeft: slotSequence(system, animSets, 'turnLeft'),
    turnRight: slotSequence(system, animSets, 'turnRight'),
    walkBack: slotSequence(system, animSets, 'turn180'),
    idleTurnLeft: slotSequence(system, animSets, 'turn180'),
    idleTurnRight: slotSequence(system, animSets, 'turn180'),
  };
}

/** The sequences a player body wearing `equipment` moves, eats, attacks and flinches with. */
export function playerAnimationSet(system: AnimationSystem, equipment: PlayerEquipment): PlayerAnimationSet {
  const animSets = getWeaponAnimationSetWithFallbacks(equipment.weapon);
  return {
    ...poseSet(system, animSets),
    eat: frameBasedSequence(system, PLAYER_EAT_SEQ_ID),
    attack: slotSequence(system, animSets, 'attack'),
    // Flinch clip. Keyed on the SHIELD first and the weapon only as a fallback, which
    // is how the servers key it — see `getPlayerBlockAnimations`.
    block: firstFrameBasedSequence(system, getPlayerBlockAnimations(equipment.weapon, equipment.shield)),
    unarmed: poseSet(system, [DEFAULT_ANIMATION_SET]),
  };
}
