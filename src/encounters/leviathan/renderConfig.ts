import { fmix32 } from '../../core/rng';
import { LEVIATHAN_ID, LEVIATHAN_NPC_ID, LEVIATHAN_SIZE } from '../../npcs/leviathan/leviathan';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type { SceneObjectSpec } from '../../render/graphics/sceneObjectTypes';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import { LEVIATHAN_KIND } from '../catalog';
import { isPoolOrRim, LEVIATHAN_TILE, platformTiles } from './arena';
import { LEVIATHAN_RUBBLE_LOC_ID, LEVIATHAN_SEQS, LEVIATHAN_SPOTANIMS } from './constants';
import { PATHFINDER_NPC_ID, PATHFINDER_SEQ, PATHFINDER_SPAWN_SEQ } from './pathfinder';
import { SMOKE_WAVE_GRAPHICS } from './smokeBlast';
import { TAIL_TYPES } from './tails';
import { TORNADO_NPC_ID, TORNADO_SEQ } from './tornado';

/**
 * How high the platform's floor stands above its level-0 ground: the bridge surface the client stands everything on.
 * Recorded (burst capture, 2026-12-01): the player at -248 on -144 ground, the rubble (LOC 47590) and every ground
 * graphic (rocks, orb shadows, landings) drawn at the level-1 bridge height, 104 above level 0. The slabs (LOCs
 * 49225–49227, model 48891 scaled 75/128) top out at 108 and the edge walls (LOC 49224) at 111, so things stand 4 to 7
 * units into them, as in the game.
 */
const PLATFORM_TOP = 104;
/**
 * The pool (x 29–37, y 32–40, off the platform): its rim and the Leviathan's footprint. Its floor is ordinary depth-tested
 * terrain: the boss's body hangs up to ~250 units below it as it animates (burst capture: posed y −528 to +247 on its
 * −88 ground), and 117 HD, drawing with a depth buffer, hides that part under the floor.
 */
const PLATFORM = platformTiles();
const isPoolFloor = (x: number, y: number): boolean => isPoolOrRim([x, y]) && !PLATFORM.has(`${x},${y}`);
const PLATFORM_FLOOR = [
  { locId: 49225, topHeight: PLATFORM_TOP },
  { locId: 49226, topHeight: PLATFORM_TOP },
  { locId: 49227, topHeight: PLATFORM_TOP },
  // Not the walls in the pool (its rim and the footprint's corners): those tiles are the pool's edge, not the platform,
  // so what stands on them (the tornado as it crosses, beam and smoke graphics on the rim) keeps the surface under them,
  // the pool's ground or the rim's bridge (`groundGraphicsOnSurface`), rather than the slabs' top. The Leviathan's own
  // height comes from its centre (`npcGroundZ`), which none of them touches.
  { locId: 49224, topHeight: PLATFORM_TOP, onTile: (x: number, y: number) => !isPoolFloor(x, y) },
];

const SPOT_ANIM_IDS = [...Object.values(LEVIATHAN_SPOTANIMS), ...SMOKE_WAVE_GRAPHICS];

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * The rubble's LOC rotation (0-3). Recorded: a roar's rubble lands turned any way (P1 15: 1, 4, 4 and 6 at rotations
 * 0-3; P2 11; N 2; the recordings about evenly), a spit's never (P1 31 and P2 7 tiles, all 0). Policy: a roar's
 * is a hash of its tile, so a replay or seek draws the same.
 */
export function rubbleRotation([x, y]: readonly [number, number], fromSpit: boolean): number {
  return fromSpit ? 0 : fmix32(fmix32(fmix32(x) ^ y) ^ LEVIATHAN_RUBBLE_LOC_ID) & 3;
}

export const LEVIATHAN_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  // The platform and the lake around it (the slabs sit on level 0; the rim uses bridge tiles on level 1).
  locRender: { bounds: { minX: 14, maxX: 52, minY: 18, maxY: 56 }, marginTiles: 0, levels: [0, 1] },
  floorLocs: PLATFORM_FLOOR,
  primaryNpc: {
    actorId: LEVIATHAN_ID,
    npcTypeId: LEVIATHAN_NPC_ID,
    basePosition: [...LEVIATHAN_TILE],
    size: LEVIATHAN_SIZE,
    deathSeqId: LEVIATHAN_SEQS.death,
  },
  preloadNpcTypes: [
    ...TAIL_TYPES.map(({ npcTypeId, idle, bite, roar }) => ({
      npcTypeId,
      idleSeqId: idle,
      attackClips: { bite, roar },
    })),
    {
      npcTypeId: LEVIATHAN_NPC_ID,
      idleSeqId: LEVIATHAN_SEQS.idle,
      attackClips: {
        projectileStart: LEVIATHAN_SEQS.projectileStart,
        projectileSingle: LEVIATHAN_SEQS.projectileSingle,
        projectileLoop: LEVIATHAN_SEQS.projectileLoop,
        projectileEnd: LEVIATHAN_SEQS.projectileEnd,
        bite: LEVIATHAN_SEQS.bite,
        roar: LEVIATHAN_SEQS.roar,
        stunIdle: LEVIATHAN_SEQS.stunIdle,
        spinStart: LEVIATHAN_SEQS.spinStart,
        spinLoop: LEVIATHAN_SEQS.spinLoop,
        spinEnd: LEVIATHAN_SEQS.spinEnd,
        spitStart: LEVIATHAN_SEQS.spitStart,
        spitLoop: LEVIATHAN_SEQS.spitLoop,
        explosionStart: LEVIATHAN_SEQS.explosionStart,
        spawn: LEVIATHAN_SEQS.spawn,
      },
      // Recorded: a stun clears its animation (-1) and swaps in the stun idle, so a throw playing at a higher forced
      // priority (10280's 5 over 10294's 4) cannot hold it off; as a plain clip it waited out the throw and up to a
      // whole stun-idle replay before showing.
      interruptClips: ['stunIdle'],
      // Cache 2772: the throw's and the spin's starts (10278, 10285: frameStep 1) hold their last frame and the loops
      // (10279, 10286, 10289: frameStep 30 of 30) loop whole, each until the next clip replaces it, as Vardorvis's
      // Strangle clips do. Played once, each ends on a tick boundary mid-throw, and the live view drew the idle, 2.3
      // tiles off that pose, until the next tick's clip landed.
      loopingAttackClips: ['projectileStart', 'projectileLoop', 'spinStart', 'spinLoop', 'spitLoop'],
      deathSeqId: LEVIATHAN_SEQS.death,
      bossDeathAnimationEnabled: true,
    },
    {
      npcTypeId: TORNADO_NPC_ID,
      idleSeqId: TORNADO_SEQ,
      // Its cache walk is the same seq: dropping the walk clip keeps one track running as it moves every tick.
      walkSeqId: -1,
    },
    {
      npcTypeId: PATHFINDER_NPC_ID,
      idleSeqId: PATHFINDER_SEQ,
      // As for the tornado: its cache walk is its stand, so one track keeps running as it walks.
      walkSeqId: -1,
      spawnSeqId: PATHFINDER_SPAWN_SEQ,
    },
  ],
  spotAnimIds: SPOT_ANIM_IDS,
  // The falling rocks (and the other tile effects) carry flat shadow faces at and just under their tile's top, which
  // the slabs would bury or z-fight: every one aimed at a tile draws over the floor, as Colosseum's and Zulrah's floor
  // effects do.
  floorSpotAnimIds: SPOT_ANIM_IDS,
  // Recorded (burst capture, 2026-12-01): the client draws ground graphics on the bridge surface, including the pool's
  // rim, where lightning beams stood 52-68 above our terrain height.
  groundGraphicsOnSurface: true,
  createSceneObjectController: () => ({
    consumeEvents() {},
    update({ state }) {
      if (state.encounter.kind !== LEVIATHAN_KIND) return [];
      const spits = new Set(state.encounter.visuals.spitBlockers.map((tile) => tile.join(',')));
      return state.encounter.visuals.blockers.map(([x, y]): SceneObjectSpec<SceneObjectLocData> => {
        const id = `leviathan-rubble-${x}-${y}`;
        return {
          id,
          meshId: id,
          materialId: 'osrs-npc',
          modelMatrix: IDENTITY,
          lifecycle: { kind: 'sync' },
          classification: 'groundDecal',
          data: {
            kind: 'loc',
            locId: LEVIATHAN_RUBBLE_LOC_ID,
            modelType: LocModelType.NORMAL,
            rotation: rubbleRotation([x, y], spits.has(`${x},${y}`)),
            seqId: -1,
            localX: x,
            localY: y,
          },
        };
      });
    },
  }),
};
