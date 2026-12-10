import type { NpcActor } from '../../core/actors/NpcActor';
import { chebyshevDistanceToRect } from '../../core/combat/chebyshevDistance';
import { hasLineOfSight } from '../../core/combat/distance';
import { isNpcActionReady, scheduleNpcAction } from '../../core/combat/npcActionClock';
import { type AttackPlan, canNpcAttack, resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import type { NpcMovementRequest } from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { isNpcMovementSuppressed, standardNpcCombatMove } from '../../core/npcCombatMovement';
import { canNpcActThisTurn, canReceiveHealing, isNpcLiving } from '../../core/npcDeath';
import { isArenaFootprintWalkable } from '../../core/npcMovementCollision';
import { type NpcPursuitProfile, pursuePlayer } from '../../core/npcPursuit';
import { createNpcDefinition, type DefinedNpcActor, type NpcDefinitionContext } from '../../core/npcs';
import { getMonsterFormulaStats, getMonsterHp } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';
import { COLOSSEUM_SPOTANIMS, type ColosseumRelentlessRank } from './constants';
import { applyRelentless } from './relentless';

/**
 * Fortis Colosseum Minotaur, a wave 7-11 reinforcement. Stats are the Wiki infobox
 * (/w/Minotaur_(Fortis_Colosseum), oldid=15412054) as synced into `monsters.json`. Capture citations
 * use A/B/C for the three wave recordings named in `__tests__/fixtures/minotaurCapture.ts`, which
 * replays every captured minotaur life (11) against this file.
 */

/** RuneLite gameval `COLOSSEUM_MINOTAUR`. */
export const MINOTAUR_NPC_ID = 12812;
/**
 * RuneLite gameval `COLOSSEUM_MINOTAUR_ROUTEFIND`, the wave minotaur while Red Flag is owned. No capture
 * has Red Flag. WIKI: it routefinds around obstacles and cannot be safespotted
 * (/w/Fortis_Colosseum/Modifiers oldid=15163385; /w/Minotaur_(Fortis_Colosseum) oldid=15412054), and
 * other NPCs can move into its tiles (/w/Fortis_Colosseum/Strategies oldid=15414089); one recorded run
 * adds that it walks through other NPCs as well (`routeTowardPlayer`). It shares 12812's stats row;
 * everything else here is 12812's behavior. UNKNOWN: its cache param 26 is 4 where
 * 12812's is 2 (perhaps the Monster Examine attack-type text); nothing here reads it.
 */
export const MINOTAUR_ROUTEFIND_NPC_ID = 12813;
const MINOTAUR_NPC_IDS: ReadonlySet<number> = new Set([MINOTAUR_NPC_ID, MINOTAUR_ROUTEFIND_NPC_ID]);
export const MINOTAUR_SIZE = 3;

/** RuneLite gameval `NPC_MINOTAUR_BOSS_*`; captures A/B/C play 10841/10843/10844/10845/10846. */
export const MINOTAUR_SEQS = {
  defend: 10841,
  attack: 10843,
  /** `ATTACK_MAGIC` by name, but its only capture (C:2478) is the ally heal; no magic attack exists. */
  heal: 10844,
  spawn: 10845,
  death: 10846,
} as const;
/** On the healed NPC on the heal tick; no projectile (C:2478). */
export const MINOTAUR_HEAL_SPOTANIM = { spotAnimId: COLOSSEUM_SPOTANIMS.minotaurHeal, height: 128 } as const;

/** Wiki infobox and cache param 14: 5. VERIFIED: 58/60 melee gaps; the other two waited out of reach. */
export const MINOTAUR_ATTACK_SPEED_TICKS = 5;
/**
 * CAPTURE-FIT: the first action is add+3. C:2478 heals at add+3 with its target already in reach at
 * add+1/+2, and C:3511 would heal at add+1 or +2 but is out of reach by +3, so it never heals.
 */
export const MINOTAUR_FIRST_ACTION_TICKS = 3;
/**
 * SINGLE-OBSERVATION policy: a heal costs 10 ticks before the next action. C:2478's minotaur is in
 * melee reach from C:2487 but first swings at C:2488 = heal+10.
 */
export const MINOTAUR_HEAL_COOLDOWN_TICKS = 10;
/** Wiki infobox: 74 crush. Captures have no unprayed minotaur hit (all 66 are 0 under Protect from Melee). */
export const MINOTAUR_MAX_HIT = 74;

/**
 * Heal scan, quoted from Mod Arcane on the Wiki NPC page (oldid=15412054): on its timer, if the player
 * is not in melee range, it scans 10 tiles from its center for an NPC that is not a minotaur, below 75%
 * HP, whose center is in line of sight of the minotaur's center and at most 7 tiles away, and heals it
 * (to full, Wiki). Both radii are Chebyshev from the center here (MODEL), so the 7 binds and the 10 adds
 * nothing. The Strategies page says 6; no capture separates 6/7/8, but 10 alone would heal at A:2714 and
 * A:3317, and dropping line of sight would heal at C:2710, C:2932 and A:2735, none of which happen.
 * Third-party encounter recordings (facts spec 6.5) settle the rest: reach 7 (6 misses heals at exactly
 * 7, 8 heals where none happen), the ray minotaur center -> target center, "melee range" as Chebyshev 1
 * from its body (diagonal and underneath included), and the `floor(3 * max / 4)` cut-off.
 */
export const MINOTAUR_HEAL_REACH_TILES = 7;
/** A player tile this close to its start-of-turn body (Chebyshev, 0 = underneath) suppresses the heal. */
export const MINOTAUR_HEAL_SUPPRESS_RANGE_TILES = 1;

/** The scan's HP cut-off, an integer: 93 of 125 is not healed and 92 is (recordings, 3 lives). */
export function minotaurHealHpLimit(maxHp: number): number {
  return Math.floor((maxHp * 3) / 4);
}

/**
 * DERIVED (11/11 lives close at exactly 0 HP, 340/340 headbars match; `minotaurCapture.test.ts`):
 * +5 HP, capped at max and without a hitsplat, every 20 ticks from the spawn tick, not a global
 * modulus. The captures show it ahead of the hits of add+1+20k (B:3062, C:2748 and the two otherwise
 * overkilling final hits B:3082, A:2389 need that order), which is the same as after the hits of
 * add+20k: it runs at the end of its own turn then, and nothing else damages it between its turns.
 * The engine's generic regeneration stays off for this NPC; this is its only regeneration.
 */
export const MINOTAUR_REGEN_AMOUNT = 5;
export const MINOTAUR_REGEN_INTERVAL_TICKS = 20;

/** VERIFIED: its `del` is the death sequence's tick + 4 (11/11), one later than the shaman's and jaguar's. */
export const MINOTAUR_REMOVAL_DELAY_TICKS = 4;

const MELEE_PLAN = {
  formulaStyle: 'melee_crush',
  damageType: 'melee',
  attackKind: 'melee_crush',
  // VERIFIED: the splat lands the tick after the swing (66/66, e.g. C:2488 -> 2489).
  impactDelayTicks: 1,
  maxHit: MINOTAUR_MAX_HIT,
  // A swing made alive lands after its source dies (A:4485's lands at 4486, the tick it is killed and
  // starts dying); one made at 0 HP on its killing tick still plays but lands nothing (issue #77).
  sourceDeathPolicy: 'persist-if-alive-at-attack',
} as const satisfies AttackPlan & { readonly maxHit: number };

interface MinotaurState {
  nextRegenTick: number;
  readonly relentless: ColosseumRelentlessRank;
}
export type MinotaurActor = DefinedNpcActor<MinotaurState>;

function spawnTickOf(actor: NpcActor): number {
  return actor.spawnTick ?? 0;
}

/** The center tile the server measures from: south-west + floor(size / 2), as `projectileDistance`. */
function centerOf(npc: Pick<NpcActor, 'position' | 'size'>): Coordinate {
  const offset = Math.floor(npc.size / 2);
  return [npc.position[0] + offset, npc.position[1] + offset];
}

/**
 * The scan's choice among the living NPCs, or null, measured from the body passed in (its start-of-turn
 * tile in play). Candidates are taken in NPC processing order and the first eligible one wins (simulator
 * tie policy; the scan's own order is unknown). The line of sight is traced minotaur center -> target
 * center: the recordings separate the two rays (the reverse one would heal on 80 ticks in 4 lives where
 * none happens, and misses 2 heals), which the captures do not.
 */
export function selectMinotaurHealTarget(
  minotaur: Pick<NpcActor, 'id' | 'position' | 'size'>,
  npcs: readonly NpcActor[],
): NpcActor | null {
  const [mx, my] = centerOf(minotaur);
  const candidates = npcs
    .filter((npc) => npc.id !== minotaur.id && !MINOTAUR_NPC_IDS.has(npc.npcTypeId) && canReceiveHealing(npc))
    .sort((left, right) => (left.processingOrder ?? 0) - (right.processingOrder ?? 0));
  for (const npc of candidates) {
    if (npc.vitals.hp >= minotaurHealHpLimit(npc.vitals.maxHp)) continue;
    const [tx, ty] = centerOf(npc);
    if (Math.max(Math.abs(tx - mx), Math.abs(ty - my)) > MINOTAUR_HEAL_REACH_TILES) continue;
    if (hasLineOfSight(mx, my, tx, ty)) return npc;
  }
  return null;
}

/**
 * Whether the heal is suppressed: the player's start-of-tick tile is within Chebyshev 1 of the body,
 * cardinal, diagonal or underneath (recordings: 0 heals in 1,351 diagonal and 3 underneath ready ticks
 * with a qualifying ally, 143/143 from 2+ tiles). It only skips the heal; the action stays ready.
 */
export function isMinotaurHealSuppressed(
  minotaur: Pick<NpcActor, 'position' | 'size'>,
  playerTile: Readonly<Coordinate>,
): boolean {
  const [x, y] = minotaur.position;
  return (
    chebyshevDistanceToRect(playerTile[0], playerTile[1], x, y, minotaur.size) <= MINOTAUR_HEAL_SUPPRESS_RANGE_TILES
  );
}

/** One +5 pulse when due; at full HP the pulse is spent without effect, like the generic clock. */
function advanceMinotaurRegen(actor: MinotaurActor, tick: number): void {
  if (!canReceiveHealing(actor) || tick < actor.state.nextRegenTick) return;
  actor.state.nextRegenTick += MINOTAUR_REGEN_INTERVAL_TICKS;
  actor.vitals = {
    ...actor.vitals,
    hp: Math.min(actor.vitals.maxHp, actor.vitals.hp + MINOTAUR_REGEN_AMOUNT),
  };
}

/**
 * Red Flag's pursuit, the production melee route search (`pursuePlayer`, as Sol's) around walls and
 * pillars only: other NPCs block neither its route nor its steps. SINGLE-RUN (third-party encounter
 * recordings, not redistributed, used by maintainer decision; one run, 2 lives, 28 steps): it walks
 * straight into live NPCs from a clear tile (into two manticores at once, and into the shaman) and on
 * through them, 7 steps that NPC occupancy would refuse, where 12812 steps into none once player-made
 * gaps are counted (`redFlagMinotaurRecording.ts`). One tile per tick like 12812, toward cardinal reach
 * of the player's start-of-tick tile. UNVERIFIED: whether the player's tile blocks it (this ignores it
 * too; the recordings do not test it), the random cardinal step out from under the player, and
 * walking to the nearest reachable tile when no route reaches.
 */
const RED_FLAG_PURSUIT: NpcPursuitProfile = {
  size: MINOTAUR_SIZE,
  maxSpeed: 1,
  canOccupy: isArenaFootprintWalkable,
  underFootprint: 'random-cardinal',
  unreachable: 'nearest-reachable',
};

function routeTowardPlayer(actor: MinotaurActor, context: NpcDefinitionContext): NpcMovementRequest[] {
  const player = context.world.getPlayer();
  if (!canNpcActThisTurn(actor, context.tick) || !player?.alive || isNpcMovementSuppressed(actor, player, context.tick))
    return [];
  return pursuePlayer(actor, player.position, context.random, RED_FLAG_PURSUIT);
}

export const minotaurDefinition = createNpcDefinition<MinotaurState, undefined>({
  id: 'colosseum-minotaur',
  // The existing hit-queue rule: its death sequence starts on the killing tick (9/11) or the next (2/11).
  deathPolicy: 'queued',
  // Wiki: "minotaurs will immediately move upon spawning"; every capture's first step is add+1.
  move: ({ actor, context }) => {
    if (context.tick <= spawnTickOf(actor)) return [];
    return actor.npcTypeId === MINOTAUR_ROUTEFIND_NPC_ID
      ? routeTowardPlayer(actor, context)
      : standardNpcCombatMove(actor, context);
  },
  /**
   * After its own movement and before the player's, so `actor.position` is its post-move tile and the
   * player's is the start-of-tick tile the captures gate on. Other NPCs earlier in processing order
   * have already taken this tick's hits, which is why C:2478's javelin takes its 7 before the heal.
   *
   * The heal is decided first and from its start-of-turn tile (`previousPosition`, recorded by the engine
   * before the move), so a heal takes the place of a swing the move would have allowed (recordings: one
   * add+3 heal whose post-move tile was cardinal to the player, and 4 ticks in 3 lives that only the
   * start-of-turn tile gets right). A suppressed heal leaves the action ready for the swing below.
   */
  tick: ({ actor, context }) => {
    const none = { environmentalDamages: [] };
    const { tick } = context;
    if (!canNpcActThisTurn(actor, tick) || tick <= spawnTickOf(actor)) return none;
    advanceMinotaurRegen(actor, tick);
    const player = context.world.getPlayer();
    if (!isNpcActionReady(actor.combat, tick) || !player?.alive) return none;
    const startOfTurn = { id: actor.id, size: actor.size, position: actor.previousPosition };
    // A dying minotaur's kept turn does not heal (UNVERIFIED: never captured either way).
    const target =
      isNpcLiving(actor) && !isMinotaurHealSuppressed(startOfTurn, player.position)
        ? selectMinotaurHealTarget(startOfTurn, context.world.getNpcs())
        : null;
    if (target !== null) {
      applyNpcHealing(target, target.vitals.maxHp - target.vitals.hp, context.tickEvents);
      scheduleNpcAction(actor.combat, tick, MINOTAUR_HEAL_COOLDOWN_TICKS);
      emitEncounterVisual(context.tickEvents, {
        animations: [{ actorId: actor.id, clipId: 'heal', delayCycles: 0 }],
        projectiles: [],
        graphics: [{ ...MINOTAUR_HEAL_SPOTANIM, target: { kind: 'attached', actorId: target.id }, delayCycles: 0 }],
      });
      return none;
    }
    // VERIFIED (66/66 captured, 3,053/3,053 recorded): it swings when ready and cardinally adjacent after
    // its move, never diagonally.
    if (canNpcAttack(actor, player, MELEE_PLAN)) {
      // Relentless as for the warband (UNVERIFIED here: no unprayed minotaur hit was captured).
      const attack = resolveAttackRequest({
        attacker: actor,
        ...applyRelentless(player, MELEE_PLAN, actor.state.relentless),
        random: context.random,
      });
      if (attack === null) throw new TypeError(`Missing formula stats for ${actor.id}`);
      scheduleNpcAction(actor.combat, tick, MINOTAUR_ATTACK_SPEED_TICKS);
      emitEncounterVisual(context.tickEvents, {
        animations: [{ actorId: actor.id, clipId: 'attack', delayCycles: 0 }],
        projectiles: [],
        graphics: [],
      });
      return { environmentalDamages: [], npcAttacks: [attack] };
    }
    return none;
  },
  onDamageResolved: ({ actor, damage, context }) => {
    if (damage.effectiveDamage < 0 || damage.hpAfter <= 0 || damage.hpAfter > damage.hpBefore) return;
    emitEncounterVisual(context.tickEvents, {
      animations: [{ actorId: actor.id, clipId: 'defend', delayCycles: 0 }],
      projectiles: [],
      graphics: [],
    });
  },
});

export function createMinotaur(input: {
  readonly id: string;
  readonly position: Readonly<Coordinate>;
  readonly spawnTick: number;
  /** The run's Relentless tier; omitted means the modifier is off. */
  readonly relentless?: ColosseumRelentlessRank;
  /** Red Flag is owned: the routefinding variant 12813. Omitted means the ordinary 12812. */
  readonly routefinding?: boolean;
}): MinotaurActor {
  const npcTypeId = input.routefinding === true ? MINOTAUR_ROUTEFIND_NPC_ID : MINOTAUR_NPC_ID;
  const hp = getMonsterHp(npcTypeId);
  const formulaStats = getMonsterFormulaStats(npcTypeId);
  if (hp === undefined || formulaStats === undefined) {
    throw new TypeError(`Missing Colosseum monster data for ${npcTypeId}`);
  }
  const actor: NpcActor = {
    id: input.id,
    kind: 'npc',
    npcTypeId,
    archetypeId: 'colosseum_minotaur',
    role: 'minion',
    size: MINOTAUR_SIZE,
    alive: true,
    position: [...input.position],
    previousPosition: [...input.position],
    facing: 0,
    spawnTick: input.spawnTick,
    // Colosseum facts spec §6.5: the captured 5 HP pulse accounts for the full heal budget.
    hitpointRegenIntervalTicks: false,
    // WIKI (Strategies oldid=15414089): other NPCs can move into a Red Flag minotaur's tiles.
    ...(npcTypeId === MINOTAUR_ROUTEFIND_NPC_ID ? { blocksNpcMovement: false } : {}),
    vitals: { hp, maxHp: hp },
    history: new Map(),
    formulaStats: structuredClone(formulaStats),
    combat: {
      attackSpeed: MINOTAUR_ATTACK_SPEED_TICKS,
      attackRange: 1,
      attackStyle: 'melee',
      nextActionTick: input.spawnTick + MINOTAUR_FIRST_ACTION_TICKS,
      targetId: 'player',
      lastAttackTick: null,
      // Idle (10840) and walk (10842) come from the cache NpcType.
      animations: { idle: null, walk: null, run: null, attack: MINOTAUR_SEQS.attack, death: MINOTAUR_SEQS.death },
    },
  };
  return minotaurDefinition.createActor(actor, {
    nextRegenTick: input.spawnTick + MINOTAUR_REGEN_INTERVAL_TICKS,
    relentless: input.relentless ?? 0,
  });
}
