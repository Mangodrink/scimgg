import {
  OLM_ACID_POOL_LOC_ID,
  OLM_ANCIENT_CHEST_LOC_ID,
  OLM_CHEST_CRYSTAL_LOC_ID,
  OLM_EXIT_CRYSTAL_LOC_ID,
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_HEAD_HIDDEN_LOC_ID,
  OLM_LARGE_CRYSTALS_LOC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_HIDDEN_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_HIDDEN_LOC_ID,
  OLM_SEQS,
  OLM_SMALL_CRYSTALS_LOC_ID,
} from '../../npcs/olm/constants';
import { FLOOR_EFFECT_DEPTH_BIAS } from '../../render/effects/spotAnimRenderPolicy';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectClassification,
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
  SceneObjectStyle,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { SimulationState } from '../../types/simulation';
import {
  GREAT_OLM_KIND,
  OLM_CHEST_TILE,
  OLM_EXIT_CRYSTAL_SHATTER_TICKS,
  OLM_EXIT_CRYSTAL_TILE,
  OLM_WALL_LOC_PLACEMENTS,
  type OlmSide,
} from './constants';

/** Each part's wall objects by the kind the snapshot publishes (`OlmPartLoc`). */
const OLM_PART_LOC_IDS = {
  head: { active: OLM_HEAD_ACTIVE_LOC_ID, hidden: OLM_HEAD_HIDDEN_LOC_ID, empty: OLM_HEAD_EMPTY_LOC_ID },
  leftClaw: {
    active: OLM_LEFT_CLAW_ACTIVE_LOC_ID,
    hidden: OLM_LEFT_CLAW_HIDDEN_LOC_ID,
    empty: OLM_LEFT_CLAW_EMPTY_LOC_ID,
  },
  rightClaw: {
    active: OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
    hidden: OLM_RIGHT_CLAW_HIDDEN_LOC_ID,
    empty: OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  },
} as const;

const IDENTITY = (): Float32Array => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function makeLocSpec(
  id: string,
  locId: number,
  localX: number,
  localY: number,
  rotation: number,
  opts: {
    readonly seqId?: number;
    readonly animationStartTick?: number;
    readonly classification?: SceneObjectClassification;
    readonly style?: SceneObjectStyle;
  } = {},
): SceneObjectSpec<SceneObjectLocData> {
  return {
    id,
    meshId: id,
    materialId: 'osrs-npc',
    modelMatrix: IDENTITY(),
    lifecycle: { kind: 'sync' },
    classification: opts.classification ?? 'sceneMesh',
    ...(opts.style ? { style: opts.style } : {}),
    data: {
      kind: 'loc',
      locId,
      modelType: LocModelType.NORMAL,
      rotation,
      seqId: opts.seqId ?? -1,
      localX,
      localY,
      level: 0,
      ...(opts.animationStartTick !== undefined ? { animationStartTick: opts.animationStartTick } : {}),
    },
  };
}

function buildEmptyWallSpecs(side: OlmSide): SceneObjectSpec<SceneObjectLocData>[] {
  const wall = OLM_WALL_LOC_PLACEMENTS[side];
  return [
    makeLocSpec(`olm-wall-${side}-head`, OLM_HEAD_EMPTY_LOC_ID, wall.head[0], wall.head[1], wall.rotation),
    makeLocSpec(`olm-wall-${side}-left`, OLM_LEFT_CLAW_EMPTY_LOC_ID, wall.leftClaw[0], wall.leftClaw[1], wall.rotation),
    makeLocSpec(
      `olm-wall-${side}-right`,
      OLM_RIGHT_CLAW_EMPTY_LOC_ID,
      wall.rightClaw[0],
      wall.rightClaw[1],
      wall.rotation,
    ),
  ];
}

/**
 * Drives Great Olm's 6 animated wall pockets (Head + Left/Right claws on the active wall, empty
 * caves on the opposite wall) directly from the encounter snapshot.
 */
export class OlmSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  private readonly emptyEast = buildEmptyWallSpecs('east');
  private readonly emptyWest = buildEmptyWallSpecs('west');

  consumeEvents(): void {}

  update(context: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    const snapshot = context.state.encounter;
    if (snapshot.kind !== GREAT_OLM_KIND) return [];

    const s = snapshot.state;
    const specs: SceneObjectSpec<SceneObjectLocData>[] = [];

    const activeSide = s.side;
    specs.push(...(activeSide === 'east' ? this.emptyWest : this.emptyEast));
    const wall = OLM_WALL_LOC_PLACEMENTS[activeSide];
    const parts = [
      ['head', s.head, wall.head, OLM_PART_LOC_IDS.head],
      ['left', s.leftClaw, wall.leftClaw, OLM_PART_LOC_IDS.leftClaw],
      ['right', s.rightClaw, wall.rightClaw, OLM_PART_LOC_IDS.rightClaw],
    ] as const;
    for (const [name, part, tile, locIds] of parts) {
      // The empty pocket is a static object; the hidden and active ones play the part's seqs.
      specs.push(
        makeLocSpec(
          `olm-wall-${activeSide}-${name}`,
          locIds[part.loc],
          tile[0],
          tile[1],
          wall.rotation,
          part.loc === 'empty' ? {} : { seqId: part.seqId, animationStartTick: part.seqStartTick },
        ),
      );
    }

    // The exit crystal stands until the Great Olm's death, then shatters and is gone, and the crystal
    // on the chest's tile becomes the Ancient chest.
    const shatter = s.exitCrystalShatterTick;
    const exitGone = shatter !== null && context.currentTick >= shatter + OLM_EXIT_CRYSTAL_SHATTER_TICKS;
    if (!exitGone) {
      const [x, y] = OLM_EXIT_CRYSTAL_TILE;
      specs.push(
        makeLocSpec(
          'olm-exit-crystal',
          OLM_EXIT_CRYSTAL_LOC_ID,
          x,
          y,
          0,
          shatter !== null && context.currentTick >= shatter
            ? { seqId: OLM_SEQS.exitCrystal.shatter, animationStartTick: shatter }
            : {},
        ),
      );
    }
    specs.push(
      makeLocSpec(
        'olm-chest',
        exitGone ? OLM_ANCIENT_CHEST_LOC_ID : OLM_CHEST_CRYSTAL_LOC_ID,
        OLM_CHEST_TILE[0],
        OLM_CHEST_TILE[1],
        0,
      ),
    );

    // Always placed unrotated (RSProx: shape 10, rotation 0 on every pool).
    for (const pool of s.acidPools ?? []) {
      specs.push(
        makeLocSpec(`olm-acid-${pool.x}-${pool.y}`, OLM_ACID_POOL_LOC_ID, pool.x, pool.y, 0, {
          classification: 'groundDecal',
          style: { depthBias: FLOOR_EFFECT_DEPTH_BIAS },
        }),
      );
    }

    for (const burst of s.crystalBursts) {
      specs.push(
        makeLocSpec(
          `olm-cburst-${burst.x}-${burst.y}`,
          burst.erupted ? OLM_LARGE_CRYSTALS_LOC_ID : OLM_SMALL_CRYSTALS_LOC_ID,
          burst.x,
          burst.y,
          0,
        ),
      );
    }

    return specs;
  }
}
