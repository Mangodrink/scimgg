import type { NpcActor } from '../../core/actors/NpcActor';
import { getMonsterFormulaStats, getMonsterHp } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';

/** One of the four Bandos room NPCs, in the encounter-semantic terms the render config keys by. */
export interface BandosIdentity {
  readonly npcTypeId: number;
  readonly size: number;
  readonly archetypeId: string;
  readonly role: 'boss' | 'minion';
}

/**
 * A live Bandos room actor with its Wiki infobox hitpoints and combat stats (`monsters.json`) and an
 * idle combat state. The caller sets its attack speed, range, target and retaliation, and pairs it
 * with its definition.
 */
export function createBandosActor(options: {
  readonly identity: BandosIdentity;
  readonly id: string;
  readonly position: Coordinate;
  readonly spawnTick: number;
}): NpcActor {
  const { identity, position } = options;
  const hp = getMonsterHp(identity.npcTypeId);
  const formulaStats = getMonsterFormulaStats(identity.npcTypeId);
  if (hp === undefined || formulaStats === undefined) {
    throw new TypeError(`Missing monster stats for NPC ${identity.npcTypeId}`);
  }
  return {
    npcTypeId: identity.npcTypeId,
    size: identity.size,
    archetypeId: identity.archetypeId,
    id: options.id,
    kind: 'npc',
    role: identity.role,
    alive: true,
    position: [...position],
    previousPosition: [...position],
    facing: 0,
    vitals: { hp, maxHp: hp },
    history: new Map(),
    formulaStats,
    spawnTick: options.spawnTick,
    combat: {
      attackSpeed: 1,
      attackRange: 0,
      attackStyle: 'typeless',
      // The shared convention for a fresh NPC: its clock is long past, so its first hit flinches it.
      nextActionTick: 0,
      targetId: null,
      lastAttackTick: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

/** OSRS facing angle (0 south, 512 west, 1024 north, 1536 east) from one footprint's center to another's. */
export function facingToward(
  actor: Pick<NpcActor, 'position' | 'size'>,
  target: { readonly position: Coordinate; readonly size: number },
): number | null {
  const deltaX = target.position[0] + target.size / 2 - actor.position[0] - actor.size / 2;
  const deltaY = target.position[1] + target.size / 2 - actor.position[1] - actor.size / 2;
  if (deltaX === 0 && deltaY === 0) return null;
  return (Math.round(Math.atan2(-deltaX, -deltaY) * (2048 / (2 * Math.PI))) + 2048) % 2048;
}
