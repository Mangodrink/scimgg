import type {
  PlayerAppearance,
  PlayerEquipment,
  PlayerModelData,
  PlayerModelLoader,
} from '../../rs/model/PlayerModelLoader';
import { log } from '../../util/Logger';
import { type AnimationSystem, CLIENT_CYCLES_PER_TICK } from '../core/animation';
import type { NpcMesh3DCommand } from '../core/commands';
import type { SorterProjection } from '../core/FacePrioritySorter';
import { sharedModelTextureIndex } from '../core/modelTextures';
import { type PlayerPrimaryClip, type PlayerPrimaryCue, playerPrimarySpec } from '../core/replayPrimaryCues';
import { ReplayPrimaryIndex } from '../core/replayPrimaryIndex';
import {
  type PlayerAnimatedMeshData,
  type PlayerAnimatedMeshPair,
  PlayerAnimationController,
} from '../player/PlayerAnimationController';
import {
  frameBasedSequence,
  PlayerModelAdapter,
  playerAnimationSet,
  restPose,
  writePlayerModelMatrix,
} from '../player/playerBody';
import type { GhostActorInput, GhostFrame } from './ghostActorInput';
import { type GhostPose, ghostPrimaryCues } from './ghostSampling';

/** The camera half of a face-sort projection; each body adds its own orientation and position. */
export type SorterCamera = Omit<SorterProjection, 'orientation' | 'modelX' | 'modelY' | 'modelZ'>;

/** What the ghost shares with the live player: immutable source assets only. */
export interface GhostAssets {
  readonly loader: PlayerModelLoader | null;
  readonly animationSystem: AnimationSystem | null;
  /** The live player's appearance, used unless the source names its own. */
  readonly appearance: PlayerAppearance;
}

export interface GhostBodyUpdate {
  readonly pose: GhostPose;
  /** Wall time to advance looping movement poses by, as the live player's: 0 while paused. */
  readonly deltaMs: number | undefined;
  readonly speedMultiplier: number;
  /** World z of the ground at a world point (`-osrsHeight / 128`; +z is up). */
  readonly groundZ: (worldX: number, worldY: number) => number;
  readonly sorterCamera: SorterCamera | null;
  readonly opacity: number;
  readonly zIndex: number;
}

/**
 * One posed body's triangles in a single translucent draw. Every face, the ones the live player
 * draws opaque included, is faded by the ghost's opacity, and the command asks for a depth
 * pre-pass (`depthPrepass`): drawn after the other translucent content, the body's depth first,
 * then its color where a fragment lies at that depth. Where its faces are at distinct depths a
 * pixel shows the body's nearest surface once; coplanar faces may blend twice. Faces keep the
 * sorter's painter order (opaque list, then translucent list, each back to front, as the live
 * player draws them), which only orders faces at exactly the same depth.
 */
export class GhostMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly hslColors: Float32Array;
  readonly faceBias: Float32Array;
  /** The faces' own alpha, before the ghost's opacity. */
  readonly baseAlphas: Float32Array;
  readonly alphas: Float32Array;
  uvs: Float32Array | null = null;
  textureIds: Float32Array | null = null;
  vertexCount = 0;

  constructor(private readonly faceCapacity: number) {
    const vertices = faceCapacity * 3;
    this.positions = new Float32Array(vertices * 3);
    this.normals = new Float32Array(vertices * 3);
    this.hslColors = new Float32Array(vertices);
    this.faceBias = new Float32Array(vertices);
    this.baseAlphas = new Float32Array(vertices);
    this.alphas = new Float32Array(vertices);
  }

  write(pair: PlayerAnimatedMeshPair): void {
    const textured = (pair.opaque?.uvs ?? pair.transparent?.uvs) !== undefined;
    if (textured && !this.uvs) {
      this.uvs = new Float32Array(this.faceCapacity * 6);
      this.textureIds = new Float32Array(this.faceCapacity * 3);
    }
    let vertex = 0;
    vertex = this.append(pair.opaque, vertex);
    vertex = this.append(pair.transparent, vertex);
    this.vertexCount = vertex;
  }

  private append(part: PlayerAnimatedMeshData | null, start: number): number {
    if (!part) return start;
    const vertices = part.hslColors.length;
    this.positions.set(part.positions.subarray(0, vertices * 3), start * 3);
    this.normals.set(part.normals.subarray(0, vertices * 3), start * 3);
    this.hslColors.set(part.hslColors, start);
    this.baseAlphas.set(part.alphas.subarray(0, vertices), start);
    this.faceBias.set(part.faceBias.subarray(0, vertices), start);
    if (this.uvs && this.textureIds) {
      if (part.uvs && part.textureIds) {
        this.uvs.set(part.uvs.subarray(0, vertices * 2), start * 2);
        this.textureIds.set(part.textureIds.subarray(0, vertices), start);
      } else {
        this.uvs.fill(0, start * 2, (start + vertices) * 2);
        this.textureIds.fill(0, start, start + vertices);
      }
    }
    return start + vertices;
  }

  applyOpacity(opacity: number): void {
    for (let vertex = 0; vertex < this.vertexCount; vertex++) this.alphas[vertex] = this.baseAlphas[vertex] * opacity;
  }
}

interface GhostBody {
  readonly gearKey: string;
  readonly modelData: PlayerModelData;
  readonly controller: PlayerAnimationController;
  readonly animationSystem: AnimationSystem;
  readonly bottomY: number;
  readonly meshId: string;
  readonly mesh: GhostMesh;
}

function gearKey(appearance: PlayerAppearance, equipment: PlayerEquipment): string {
  return JSON.stringify([appearance, equipment]);
}

/**
 * The scene's one secondary player body. It owns its model, rest pose, animation controller,
 * matrix and draw identity; it shares only the loaders and the animation system's immutable
 * sequences and frames with the live player. Replacing or clearing the source drops the body and
 * cancels its pending load; the body's GPU buffers are keyed by its own mesh id, which is never
 * drawn again and so is evicted by the renderer.
 */
export class GhostActor {
  private identity: string | null = null;
  private frames: readonly GhostFrame[] | null = null;
  private appearance: PlayerAppearance | undefined;
  private primaries: ReplayPrimaryIndex<PlayerPrimaryCue, PlayerPrimaryClip> | null = null;
  private body: GhostBody | null = null;
  private loading: string | null = null;
  private failedGearKey: string | null = null;
  /** Bumped by every load request and every drop; a load applies only under its own token. */
  private loadToken = 0;
  private bodyCount = 0;
  private lastTime: number | undefined;
  private readonly modelMatrix = new Float32Array(16);

  /** Adopts `input` as the source. A new identity, or none, drops everything the old one built. */
  setSource(input: GhostActorInput | undefined): void {
    if (!input) {
      if (this.identity !== null) this.drop();
      return;
    }
    if (input.identity !== this.identity) {
      this.drop();
      this.identity = input.identity;
    }
    this.appearance = input.appearance;
    if (input.frames !== this.frames) {
      this.frames = input.frames;
      this.primaries = new ReplayPrimaryIndex(ghostPrimaryCues(input.frames));
    }
  }

  isBodyReady(): boolean {
    return this.body !== null;
  }

  isLoading(): boolean {
    return this.loading !== null;
  }

  /**
   * Starts loading a body wearing `equipment` unless one is loaded, loading or has failed. The load
   * runs after the current frame and applies only if nothing has replaced it by then; the current
   * body keeps drawing until it does.
   */
  requestGear(assets: GhostAssets, equipment: PlayerEquipment): void {
    if (this.identity === null || !assets.loader || !assets.animationSystem) return;
    const appearance = this.appearance ?? assets.appearance;
    const key = gearKey(appearance, equipment);
    if (this.body?.gearKey === key || this.loading === key || this.failedGearKey === key) return;
    const token = ++this.loadToken;
    this.loading = key;
    const { loader, animationSystem } = assets;
    void Promise.resolve().then(() => {
      if (token !== this.loadToken) return;
      this.loading = null;
      this.load(key, loader, animationSystem, appearance, equipment);
    });
  }

  private load(
    key: string,
    loader: PlayerModelLoader,
    animationSystem: AnimationSystem,
    appearance: PlayerAppearance,
    equipment: PlayerEquipment,
  ): void {
    let modelData: PlayerModelData | undefined;
    try {
      modelData = loader.loadPlayerModel(appearance, equipment);
    } catch (error) {
      log.warn('SceneBuilder', 'Failed to load the ghost body', error);
    }
    if (!modelData) {
      this.failedGearKey = key;
      return;
    }
    const model = modelData.mergedModel;
    model.calculateBounds();
    const rest = restPose(model);
    const mesh = new GhostMesh(model.faceCount);
    let controller: PlayerAnimationController | null = null;
    const adapter = new PlayerModelAdapter(
      model,
      rest.x,
      rest.y,
      rest.z,
      rest.faceAlphas,
      animationSystem,
      () => controller?.buildPlayerAnimatedMesh() ?? null,
      (pair) => mesh.write(pair),
    );
    controller = new PlayerAnimationController({
      playerModelData: modelData,
      animationSet: playerAnimationSet(animationSystem, equipment),
      modelAdapter: adapter,
      resolveTextureLayer: sharedModelTextureIndex.resolve,
    });
    controller.applyInitialAnimationFrame();
    this.failedGearKey = null;
    this.lastTime = undefined;
    this.body = {
      gearKey: key,
      modelData,
      controller,
      animationSystem,
      bottomY: model.minHeight,
      meshId: `ghost-player-${++this.bodyCount}`,
      mesh,
    };
  }

  /** Poses the body at `update.pose` and returns its draw, or null while no body is loaded. */
  update(update: GhostBodyUpdate): NpcMesh3DCommand | null {
    const body = this.body;
    const primaries = this.primaries;
    if (!body || !primaries) return null;
    const { pose, sorterCamera } = update;
    const { controller, animationSystem } = body;
    // The primary clip's clock: frame `tick`'s cues have played `tickProgress` of a tick, and the
    // next frame's cues stay out (`throughFrameIndex`) until the scene displays its tick.
    const time = pose.tick + pose.tickProgress;
    if (this.lastTime !== undefined && time < this.lastTime) controller.reset();
    this.lastTime = time;

    const primary = primaries.sample(
      { cycle: time * CLIENT_CYCLES_PER_TICK, throughFrameIndex: pose.frameIndex },
      animationSystem,
      (cue) => {
        for (const id of cue.sequenceIds) {
          const sequence = frameBasedSequence(animationSystem, id);
          if (sequence) return playerPrimarySpec(sequence, cue.kind);
        }
        return null;
      },
    ).primary;
    controller.restorePrimaryAt(primary);

    const { visual } = pose;
    const worldX = visual.position[0] + 0.5;
    const worldY = visual.position[1] + 0.5;
    const ground = update.groundZ(worldX, worldY);
    const lift = () => (body.bottomY + controller.getAnimationHeightOffset()) / 128;
    controller.setSorterProjection(
      sorterCamera
        ? {
            ...sorterCamera,
            orientation: visual.facingAngle,
            modelX: worldX * 128,
            modelY: -(ground + lift()) * 128,
            modelZ: worldY * 128,
          }
        : null,
    );
    controller.updatePlayerAnimation({
      deltaMs: update.deltaMs,
      isMoving: visual.isVisuallyMoving,
      simIsMoving: visual.simIsMoving,
      isRunning: visual.isRunning,
      locomotionState: visual.locomotionState,
      visualAngle: visual.facingAngle,
      targetAngle: visual.targetAngle,
      speedMultiplier: update.speedMultiplier,
      isTurning: visual.isTurning,
    });
    const worldZ = ground + lift();
    controller.refreshSorterModelY(-worldZ * 128);
    writePlayerModelMatrix(this.modelMatrix, 1 / 128, worldX, worldY, worldZ, visual.facingAngle);

    const { mesh } = body;
    if (mesh.vertexCount === 0) return null;
    mesh.applyOpacity(update.opacity);
    const vertices = mesh.vertexCount;
    return {
      kind: 'mesh3d',
      meshId: body.meshId,
      materialId: 'osrs-npc',
      modelMatrix: this.modelMatrix,
      positions: mesh.positions.subarray(0, vertices * 3),
      normals: mesh.normals.subarray(0, vertices * 3),
      perVertexHslColors: mesh.hslColors.subarray(0, vertices),
      perVertexAlphas: mesh.alphas.subarray(0, vertices),
      perVertexFaceBias: mesh.faceBias.subarray(0, vertices),
      ...(mesh.uvs && mesh.textureIds
        ? { uvs: mesh.uvs.subarray(0, vertices * 2), perVertexTextureIds: mesh.textureIds.subarray(0, vertices) }
        : {}),
      // Drawn last in the translucent pass with a depth pre-pass (see `depthPrepass` for what that
      // guarantees); walls, NPCs and the live player's opaque body still occlude it.
      depth: 'readwrite',
      blend: 'normal',
      depthPrepass: true,
      cullFace: 'back',
      zIndex: update.zIndex,
      animated: true,
    };
  }

  /** Drops pose and cue progress after a jump in the source or the scene; keeps the body. */
  reset(): void {
    this.body?.controller.reset();
    this.lastTime = undefined;
  }

  dispose(): void {
    this.drop();
  }

  private drop(): void {
    this.loadToken++;
    this.identity = null;
    this.frames = null;
    this.appearance = undefined;
    this.primaries = null;
    this.body = null;
    this.loading = null;
    this.failedGearKey = null;
    this.lastTime = undefined;
  }
}
