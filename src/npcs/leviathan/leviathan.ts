import type { NpcActor } from '../../core/actors/NpcActor';
import { createNpcDefinition, NpcDefinitionCollection } from '../../core/npcs';
import { getMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';

// The Leviathan's type and 7×7 footprint, verified in cache 2772 (RuneLite gameval NpcID LEVIATHAN).
export const LEVIATHAN_NPC_ID = 12214;
export const LEVIATHAN_SIZE = 7;
// https://oldschool.runescape.wiki/w/The_Leviathan/Strategies#Awakened_mode: 900 rises to 2,700.
export const LEVIATHAN_MAX_HP = 2700;
export const LEVIATHAN_ID = 'leviathan';

const definition = createNpcDefinition<Record<string, never>, undefined>({
  id: LEVIATHAN_ID,
  move: false,
  attackTimer: ({ actor }) =>
    actor.alive ? { nextAttackTick: actor.combat.nextActionTick, attackSpeed: actor.combat.attackSpeed } : null,
});
export const leviathanDefinitions = new NpcDefinitionCollection([definition.register(undefined)]);

/**
 * One of the fight's other NPCs (its Tails, the tornado, the pathfinder): untargetable, blocking no one and never
 * attacking. Each type has no options in the cache, so nothing targets it.
 */
export function createLeviathanSceneryNpc({
  id,
  npcTypeId,
  archetypeId,
  tile,
  size,
  facing = 0,
  actionFacing,
  spawnTick,
  idleSeqId,
  nextActionTick = 0,
}: {
  readonly id: string;
  readonly npcTypeId: number;
  readonly archetypeId: string;
  readonly tile: Coordinate;
  readonly size: number;
  readonly facing?: number;
  readonly actionFacing?: number;
  readonly spawnTick?: number;
  readonly idleSeqId: number | null;
  readonly nextActionTick?: number;
}): NpcActor {
  return {
    id,
    kind: 'npc',
    role: 'npc',
    npcTypeId,
    archetypeId,
    position: [...tile],
    previousPosition: [...tile],
    size,
    facing,
    ...(actionFacing === undefined ? {} : { actionFacing }),
    alive: true,
    ...(spawnTick === undefined ? {} : { spawnTick }),
    untargetable: true,
    blocksNpcMovement: false,
    passThruNpcs: true,
    history: new Map(),
    vitals: { hp: 1, maxHp: 1 },
    combat: {
      attackSpeed: 1,
      attackRange: 0,
      attackStyle: 'typeless',
      nextActionTick,
      targetId: null,
      lastAttackTick: null,
      animations: { idle: idleSeqId, walk: null, run: null, attack: null, death: null },
    },
  };
}

export function createLeviathan(position: Coordinate, hp: number): NpcActor {
  const formulaStats =
    getMonsterFormulaStats(LEVIATHAN_NPC_ID, { hitpoints: LEVIATHAN_MAX_HP }) ??
    getMonsterFormulaStats(LEVIATHAN_NPC_ID);
  if (!formulaStats) throw new TypeError('Missing Leviathan formula stats');
  return definition.createActor(
    {
      id: LEVIATHAN_ID,
      kind: 'npc',
      role: 'boss',
      npcTypeId: LEVIATHAN_NPC_ID,
      archetypeId: LEVIATHAN_ID,
      position: [...position],
      previousPosition: [...position],
      size: LEVIATHAN_SIZE,
      facing: 0,
      alive: true,
      alwaysShowHealthBar: true,
      // It never regenerates. Recorded: leviathan-awakened-packet-data-1.txt's 71 HP updates (varbit 6099) from the
      // spawn on 6605 to the kill on 7162 never rose, each continuing from the last, and P2's 17 neither.
      hitpointRegenIntervalTicks: false,
      history: new Map(),
      vitals: { hp, maxHp: LEVIATHAN_MAX_HP },
      formulaStats,
      // Awakened: "immune to stat drains" (Strategies, Awakened mode); see `blockStatDrains`.
      defenceDrainFloor: formulaStats.levels.defence,
      combat: {
        attackSpeed: 3,
        attackRange: 20,
        attackStyle: 'range',
        targetId: null,
        nextActionTick: 0,
        lastAttackTick: null,
        animations: { idle: null, walk: null, run: null, attack: null, death: null },
      },
    },
    {},
  );
}
