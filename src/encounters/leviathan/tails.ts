import type { NpcActor } from '../../core/actors/NpcActor';
import { createLeviathanSceneryNpc } from '../../npcs/leviathan/leviathan';
import type { Coordinate } from '../../types/simulation';

/**
 * The Leviathan's five Tails in the lake around the platform: scenery NPCs that never move or turn, idle, and flick on
 * each of its bites and on the roar of each wound hit, not a volley's roar. Recorded: the same five, size 7, on the
 * same south-west tiles and facings in every fight, from the arena's load (R3–R6, 2026-12-01; P1 tick 7129 and the
 * 2026-11-25 13:07 recording agree); the flicks on N's bites (ticks 1436 and 1444) and P1's wound roar (7129), none on
 * N's volley roars (1429 and 1457).
 */

interface TailType {
  readonly npcTypeId: number;
  readonly idle: number;
  readonly bite: number;
  readonly roar: number;
}

/** Recorded: each type's idle pose, and the sequence it plays on the Leviathan's bite (10283) and roar (10282). */
export const TAIL_TYPES: readonly TailType[] = [
  { npcTypeId: 12216, idle: 10298, bite: 10301, roar: 10304 },
  { npcTypeId: 12217, idle: 10299, bite: 10302, roar: 10305 },
  { npcTypeId: 12218, idle: 10300, bite: 10303, roar: 10306 },
];

/** Recorded: each Tail's type, south-west tile and facing (2048 to a turn). */
const TAILS: readonly { readonly npcTypeId: number; readonly tile: Coordinate; readonly facing: number }[] = [
  { npcTypeId: 12216, tile: [27, 57], facing: 66 },
  { npcTypeId: 12218, tile: [48, 53], facing: 238 },
  { npcTypeId: 12216, tile: [47, 21], facing: 712 },
  { npcTypeId: 12217, tile: [31, 10], facing: 1009 },
  { npcTypeId: 12216, tile: [5, 19], facing: 1242 },
];

export const TAIL_ACTOR_IDS: readonly string[] = TAILS.map((_, index) => `leviathan-tail-${index}`);
const TAIL_SIZE = 7;

export function createTails(): NpcActor[] {
  return TAILS.map(({ npcTypeId, tile, facing }, index) =>
    createLeviathanSceneryNpc({
      id: TAIL_ACTOR_IDS[index],
      npcTypeId,
      archetypeId: 'leviathan-tail',
      tile,
      size: TAIL_SIZE,
      facing,
      actionFacing: facing,
      idleSeqId: null,
      nextActionTick: Number.POSITIVE_INFINITY,
    }),
  );
}
