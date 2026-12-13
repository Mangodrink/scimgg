import { resolveEncounterMapFootprint } from '../../core/encounters/mapFootprint';
import { baseEncounterKind } from '../../encounters/catalog';
import { encounterRegistry } from '../../encounters/registry';
import { ENCOUNTER_RENDER_CONFIGS } from '../../encounters/renderConfigs';
import type { MapSquareOffsets } from '../../rs/map/mapSquareBlock';
import type { Coordinate, SimulationState } from '../../types/simulation';
import type { LocRenderOptions } from '../environment/locRenderOptions';
import type { SceneObjectLocData } from '../graphics/SceneObjectRenderer';
import type { SceneObjectController } from '../graphics/sceneObjectTypes';
import type { AnimPlayMode } from '../npc/animationTypes';

export interface NpcRenderConfig {
  actorId: string;
  npcTypeId: number;
  basePosition: Coordinate;
  size: number;
  deathSeqId: number;
  deathRetentionTicks?: number;
  deathSpotAnimId?: number;
}

export interface NpcDeathClipRenderConfig {
  seqId: number;
  durationMs?: number;
}

export interface EncounterNpcTypeRenderConfig {
  npcTypeId: number;
  idleSeqId?: number;
  /** Overrides the cache walk seq; -1 drops the walk clip so moving keeps the idle track running. */
  walkSeqId?: number;
  /** See {@link import('../npc/animationTypes').NpcAnimationSet.idlePlayMode}. */
  idlePlayMode?: AnimPlayMode;
  attackClips?: Record<string, number>;
  /**
   * `attackClips` keys that take the sequence slot whatever is playing, skipping the forced-priority check: a clip the
   * game sets by clearing the NPC's animation first (e.g. a stun's pose), which nothing playing can refuse.
   */
  interruptClips?: readonly string[];
  deathSeqId?: number;
  /**
   * One-shot clip every instance plays from its snapshot `spawnTick`, then returns to its
   * idle/base pose. Derived from the spawn tick rather than cued, so a replay seek lands on
   * the matching frame and an instance first seen after the clip has finished just idles.
   */
  spawnSeqId?: number;
  /**
   * A finished spawn or attack clip holds its last frame until a new clip replaces it or the NPC is removed, instead of returning to the base pose. For an NPC the server removes on the cycle its last clip ends: the live view keeps drawing a snapshot past the tick boundary until the next one lands, and the NPC must not stand back up in its idle (or rest pose) meanwhile.
   */
  holdFinishedClips?: boolean;
  /**
   * Keys of `attackClips` that play on as their cache sequence loops them (`frameStep`: the tail it loops back over, -1 holding the last frame) until a clip that outranks them, or the death clip, replaces them, rather than ending after one play. For a sequence the server sends once and the client keeps looping while the next one is due: between ticks the live view holds a snapshot until the next lands, and a one-play clip would drop the NPC into its idle there. The sequence's `maxLoops` is not modeled, so the encounter must cue the clip that ends one.
   */
  loopingAttackClips?: readonly string[];
  /**
   * Death clips selected by the dead snapshot's `deathCause`, in place of `deathSeqId`. Each
   * entry's `durationMs` is its corpse retention, as `deathDurationMs` is for the default clip;
   * omit it to retain the corpse for the clip's own length.
   */
  deathClips?: Record<string, NpcDeathClipRenderConfig>;
  /**
   * Corpse retention override in milliseconds. When set, the dying instance is
   * removed after this long instead of the death clip's full frame length.
   * For clips whose trailing frames are a held corpse pose rather than played
   * animation, set this to the true animation length.
   */
  deathDurationMs?: number;
  /**
   * The encounter removes this NPC from its snapshot when its corpse should go (e.g. Inferno's
   * per-species removal delays), so the corpse holds the death clip's last frame until then instead
   * of vanishing when the clip ends. The simulation stays the only source of removal timing; the
   * engine's dead-actor pruning bounds a corpse nothing removes. Overrides `deathDurationMs`.
   */
  holdDeathUntilRemoved?: boolean;
  /**
   * A dead `boss` stays in the snapshot, so it only plays its death clip when this opts in (as a
   * primary NPC always does). For a boss drawn as an ordinary instance, e.g. Inferno's TzKal-Zuk.
   */
  bossDeathAnimationEnabled?: boolean;
  depthBias?: number;
  /** Additional NDC depth offset for the translucent command, relative to whole-model depthBias. */
  transparentDepthBiasOffset?: number;
  /**
   * OSRS height units every instance stands above its tile's ground. The actor height grid is the
   * map's level 0, so an NPC the game draws on a bridge tile's upper level (the client takes an
   * actor's height from level 1 where that tile is bridged) says how far up it is.
   */
  heightOffset?: number;
  /**
   * Model height, in OSRS units, the health bar is drawn above (at +15, as for any NPC), in place of
   * the posed model's top. For a model whose top is static scenery rather than the creature.
   */
  healthBarModelHeight?: number;
}

export type EncounterSceneObjectControllerFactory = () => SceneObjectController<SimulationState, SceneObjectLocData>;

export interface EncounterRenderConfig {
  primaryNpc?: NpcRenderConfig;
  preloadNpcTypes?: EncounterNpcTypeRenderConfig[];
  /**
   * Declare the projectile and graphic spot animations here. The base scene preloads them and waits
   * for them to settle before presenting a 3D replay frame.
   */
  spotAnimIds?: readonly number[];
  /** Spot animations drawn flat on the floor: a tile cue of one of these gets the floor depth bias, so it does not flicker against the terrain it lies on. */
  floorSpotAnimIds?: readonly number[];
  /** Models and sequences loaded directly by the encounter's scene, for cache trimming. */
  animatedModels?: readonly { readonly modelId: number; readonly sequenceIds: readonly number[] }[];
  /**
   * The scene-object LOC sequences whose frame sounds play. Scene objects running any other
   * sequence (cache idles included) stay silent. Frame-sound extraction and cache trimming read it.
   */
  locFrameSoundSeqIds?: readonly number[];
  /**
   * The origin map square (`map[x]_[y]` in the OSRS cache) the terrain mesh is built around.
   * Copied from the core descriptor by {@link getEncounterRenderConfig} so SceneCompositor stays
   * registry-agnostic; an authored config never declares it.
   */
  terrainMapSquare?: { x: number; y: number };
  /** Every square the scene draws (the descriptor footprint's scene block). Omitted: the origin alone. */
  mapSquareOffsets?: MapSquareOffsets;
  /**
   * The footprint's arena squares: the composed actor height grid, 3D tile-space overlays and the
   * hover/destination gates cover these. Omitted: the origin alone.
   */
  arenaMapSquareOffsets?: MapSquareOffsets;
  /**
   * The map level actors stand on (the descriptor's `mapLevel`): the actor height grid is this
   * level's heights, and viewport loc picking reads this level's locs. Omitted: level 0.
   */
  arenaLevel?: number;
  /**
   * Per-encounter loc-render filter, choosing how cache locs (walls, scenery,
   * pillars) around the playable area are clipped. Omit for self-contained
   * arena encounters where the playable area IS the scene (default: clip to
   * `getArenaBounds()` + 5 tiles, level 0 only). For arenas embedded in a
   * larger world scene, select
   * {@link import('../environment/locRenderOptions').FULL_MAP_SQUARE_GROUND_LEVEL}
   * or {@link import('../environment/locRenderOptions').FULL_MAP_SQUARE_ALL_LEVELS}
   * according to the cache planes that belong in the scene.
   */
  locRender?: LocRenderOptions;
  /**
   * Cache LOCs that are the floor actors stand on, for an arena whose visible floor is scenery raised
   * above the terrain (`topHeight` units above the LOC's tile). Actors, projectiles and graphics on a
   * tile holding one stand on its top instead of the terrain or bridge surface under it. `onTile` limits an entry to
   * the tiles it accepts (scene tile coordinates).
   */
  floorLocs?: readonly {
    readonly locId: number;
    readonly topHeight: number;
    readonly onTile?: (x: number, y: number) => boolean;
  }[];
  /**
   * Stand graphics aimed at a tile on the scene's surface, as projectiles are (a bridge's upper floor where there is
   * one), rather than on the terrain. For an arena whose floor is partly bridge tiles.
   */
  groundGraphicsOnSurface?: boolean;
  createSceneObjectController?: EncounterSceneObjectControllerFactory;
}

/** An encounter's authored render config (`ENCOUNTER_RENDER_CONFIGS`): the map footprint is the core descriptor's alone. */
export type AuthoredEncounterRenderConfig = Omit<
  EncounterRenderConfig,
  'terrainMapSquare' | 'mapSquareOffsets' | 'arenaMapSquareOffsets' | 'arenaLevel'
>;

/**
 * Render config per registered encounter kind: the authored config `ENCOUNTER_RENDER_CONFIGS` holds
 * for its base kind (a variant's parent), with the map squares of the kind's core descriptor (none
 * added for a kind without one), so `SceneCompositor` stays registry-agnostic. Undefined for a kind
 * the registry does not run.
 *
 * Built lazily and memoized: it reads the encounter registry, populated at the composition root's
 * own module load (`src/encounters/registry.ts`), so no import order can observe it empty.
 */
const RESOLVED_BY_KIND = new Map<string, EncounterRenderConfig | undefined>();

export function getEncounterRenderConfig(encounterKind: string): EncounterRenderConfig | undefined {
  if (RESOLVED_BY_KIND.has(encounterKind)) return RESOLVED_BY_KIND.get(encounterKind);
  const authored = encounterRegistry.hasKind(encounterKind)
    ? ENCOUNTER_RENDER_CONFIGS.get(baseEncounterKind(encounterKind))
    : undefined;
  const descriptor = authored && encounterRegistry.getDescriptorForKind(encounterKind);
  let resolved: EncounterRenderConfig | undefined = authored;
  if (authored && descriptor) {
    const footprint = resolveEncounterMapFootprint(descriptor);
    resolved = {
      ...authored,
      terrainMapSquare: footprint.origin,
      mapSquareOffsets: footprint.sceneOffsets,
      arenaMapSquareOffsets: footprint.arenaOffsets,
      ...(descriptor.mapLevel === undefined ? {} : { arenaLevel: descriptor.mapLevel }),
    };
  }
  RESOLVED_BY_KIND.set(encounterKind, resolved);
  return resolved;
}
