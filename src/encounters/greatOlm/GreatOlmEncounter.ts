import { z } from 'zod';
import { isNpcTargetable, type NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import type { TargetHitParams, TargetHitResolution } from '../../core/combat/CombatSystem';
import { lookupPrayerMultipliersFromState } from '../../core/combat/formulaInputs';
import { npcFormulaActor, playerFormulaActor } from '../../core/combat/npcAttackRequest';
import { resolveNpcAttack } from '../../core/combat/npcAttackResolution';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import { getArenaAllowUnboundedFallback, setArenaConfig } from '../../core/constants';
import { chebyshevDistance } from '../../core/coordinates';
import type { EncounterCommand } from '../../core/encounters/commands';
import type { EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshotContext, GreatOlmSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCommandResult,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineRules,
  EncounterNpcDefeat,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackInfo,
  EncounterPlayerAttackResolvedContext,
  EncounterPlayerAttackStartedInfo,
  EncounterRunStartContext,
  EnvironmentalDamage,
} from '../../core/encounters/types';
import {
  type EncounterClipCue,
  type EncounterGraphicCue,
  emitEncounterVisual,
  type NpcProjectileCue,
  type NpcVisualTarget,
} from '../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../core/events/gameMessages';
import type { TickEvents } from '../../core/events/TickEvents';
import { NpcDefinitionCollection } from '../../core/npcs';
import { mulberry32 } from '../../core/rng';
import { withStatCurrent } from '../../core/statLevels';
import {
  createOlmHeadActor,
  createOlmLeftClawActor,
  createOlmRightClawActor,
  olmHeadDefinition,
  olmLeftClawDefinition,
  olmRightClawDefinition,
} from '../../npcs/olm/actors';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SEQS,
  OLM_SPOTANIMS,
} from '../../npcs/olm/constants';
import { actorVisualTarget } from '../../npcs/projectileCue';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../types/simulation';
import type { GreatOlmEncounterCommand } from './commands';
import {
  buildOlmArenaConfig,
  GREAT_OLM_KIND,
  isInOlmFov,
  lateralOffset,
  OLM_ARENA_RECT,
  OLM_CYCLE_STEP,
  OLM_NPC_SPAWNS,
  OLM_PHASE_ANIM_EVENT,
  OLM_PLAYER_START,
  type OlmCycleStep,
  type OlmHeadDirection,
  type OlmPhase,
  type OlmSide,
  type OlmSidePreference,
  olmHeadAttackSeq,
  olmHeadIdleSeq,
  olmHeadTurnSeq,
  olmMouthTile,
  type PrayerSphereType,
} from './constants';
import { buildGreatOlmControls, OLM_SIDE_KEY, OLM_START_PHASE_KEY } from './controls';
import type { GreatOlmPublicState } from './snapshot';

const seedsSchema = z.object({ encounterSeed: z.number().int().min(0).max(0xffffffff) }).strict();

interface PrayerSphereConfig {
  readonly chatMessage: string;
  readonly chatColor: string;
  readonly requiredPrayer: PrayerType;
  readonly projectileSpotAnim: number;
  readonly hitSpotAnim: number;
}

const PRAYER_SPHERE_CONFIG: Readonly<Record<PrayerSphereType, PrayerSphereConfig>> = {
  magic: {
    chatMessage: 'The Great Olm fires a sphere of magical power your way.',
    chatColor: CHAT_HIGHLIGHT_COLORS.blue,
    requiredPrayer: PrayerType.ProtectMagic,
    projectileSpotAnim: OLM_SPOTANIMS.magicSphere,
    hitSpotAnim: OLM_SPOTANIMS.magicSphereHit,
  },
  range: {
    chatMessage: 'The Great Olm fires a sphere of accuracy and dexterity your way.',
    chatColor: CHAT_HIGHLIGHT_COLORS.green,
    requiredPrayer: PrayerType.ProtectRange,
    projectileSpotAnim: OLM_SPOTANIMS.rangeSphere,
    hitSpotAnim: OLM_SPOTANIMS.rangeSphereHit,
  },
  melee: {
    chatMessage: 'The Great Olm fires a sphere of aggression your way.',
    chatColor: CHAT_HIGHLIGHT_COLORS.red,
    requiredPrayer: PrayerType.ProtectMelee,
    projectileSpotAnim: OLM_SPOTANIMS.meleeSphere,
    hitSpotAnim: OLM_SPOTANIMS.meleeSphereHit,
  },
};

const ALL_SPHERES: readonly PrayerSphereType[] = ['magic', 'range', 'melee'];

/** Solo Normal standard auto max hits by phase (OSRS Wiki infobox & 101 unscaled solo Normal RuneLogs kills). */
const OLM_AUTO_MAX_HIT_P1_P2 = 27;
const OLM_AUTO_MAX_HIT_P3 = 28;
const OLM_AUTO_MAX_HIT_HEAD = 29;
/** Share of a standard auto that gets through the matching protection prayer: floor(raw / 4), a 75% reduction. */
const OLM_AUTO_PROTECTED_SHARE = 0.25;
/** Auto flight: `endDelayCycles = 46 + 5 * chebyshev(mouth tile, player tile)` (great-olm-facts-spec.md). */
const OLM_AUTO_BASE_END_CYCLES = 46;
const OLM_AUTO_CYCLES_PER_TILE = 5;
/** Each head attack (standard auto, Prayer Sphere, or phase attack) keeps the current style with a 4/5 chance. */
const OLM_AUTO_STYLE_KEEP_CHANCE = 0.8;
/** Left Claw clenches after taking >= 30 melee damage (floor(600 / 20)) within a fixed 8-tick NULL/SPECIAL bucket while Right Claw lives. */
const OLM_CLENCH_DAMAGE_THRESHOLD = 30;
/** Left Claw clench duration (44 ticks / 26.4 s; RSProx 7360 -> 7362, Wiki, Synq guide). */
const OLM_CLENCH_DURATION_TICKS = 44;
/** Phase 3 single-claw revive window (34 ticks / 20.4 s). */
const OLM_CRIPPLE_DURATION_TICKS = 34;
/** A regained claw, and every part after a rise, cannot be attacked for this many ticks. */
const OLM_PART_UNATTACKABLE_TICKS = 6;
/** Last claw death to the head's fall (P1/P2). */
const OLM_FALL_DELAY_TICKS = 4;
/** Head fall to the next phase's rise. */
const OLM_FALL_TO_RISE_TICKS = 34;
/** Length of the rise LOC animations (cache 2772 seqs 7335/7383/7350/7354), which start one tick after the rise. */
const OLM_RISE_ANIM_TICKS = 5;
/** Ticks between head actions; after a P2/P3 rise the first action follows the 6t unattackable window by 4t (+10t total). */
const OLM_ACTION_INTERVAL_TICKS = 4;
/** Phase 1 opening first head action timing (+7t after rise; 5/5 RSProx, 7/9 outside.wiki recordings, d3mGPAE2M9C0wqIw0EclVA). */
const OLM_P1_FIRST_ACTION_TICKS = 7;
/** Prayer Sphere flight time in solo (6 ticks / 180 cycles; https://oldschool.runescape.wiki/w/Great_Olm#Standard_Attacks). */
const OLM_PRAYER_SPHERE_DELAY_TICKS = 6;
/** Minimum spacing between Prayer Spheres: blocks +4/+8/+12/+16 ticks (16t CD), earliest next at +20t via catch-up (RuneLogs 1,385 saps). */
const OLM_PRAYER_SPHERE_COOLDOWN_TICKS = 20;
/** Shared minimum spacing between elemental phase-specific head attacks: blocks <= 16t, earliest next at +20t (RSProx). */
const OLM_PHASE_SPECIAL_COOLDOWN_TICKS = 20;
/** First 3 head attacks of a phase cannot roll elemental phase-specific attacks (0/63 across RSProx). */
const OLM_PHASE_SPECIAL_START_LOCKOUT_ATTACKS = 3;
/** Chance on a standard-attack / special-fallback roll to fire a Prayer Sphere when off cooldown. */
const OLM_PRAYER_SPHERE_FALLBACK_CHANCE = 1 / 12;
const CYCLES_PER_TICK = 30;

function olmAutoMaxHit(phase: OlmPhase): number {
  if (phase === 'head') return OLM_AUTO_MAX_HIT_HEAD;
  if (phase === 3) return OLM_AUTO_MAX_HIT_P3;
  return OLM_AUTO_MAX_HIT_P1_P2;
}

const PROTECTION_PRAYERS: ReadonlySet<PrayerType> = new Set([
  PrayerType.ProtectMagic,
  PrayerType.ProtectRange,
  PrayerType.ProtectMelee,
]);

interface PendingPrayerSphere {
  readonly sphere: PrayerSphereType;
  readonly impactTick: number;
}

/** An unprotected sphere's damage, fixed at impact and landing the tick after. */
interface PendingSphereDamage {
  readonly tick: number;
  readonly damage: number;
}

interface VisualBatch {
  readonly animations: EncounterClipCue[];
  readonly projectiles: NpcProjectileCue[];
  readonly graphics: EncounterGraphicCue[];
}

interface PartAnimState {
  seqId: number;
  seqStartTick: number;
  returnTick: number | null;
  returnSeqId: number | null;
}

const createVisualBatch = (): VisualBatch => ({ animations: [], projectiles: [], graphics: [] });

function emitGameMessage(tickEvents: TickEvents, text: string, color?: string): void {
  tickEvents.emit({
    type: 'game_message',
    kind: 'game',
    segments: [color ? { text, color } : { text }],
  });
}

function createPartAnim(seqId: number, seqStartTick = 0): PartAnimState {
  return { seqId, seqStartTick, returnTick: null, returnSeqId: null };
}

function parseStartPhase(value: unknown): OlmPhase {
  if (value === '2') return 2;
  if (value === '3') return 3;
  if (value === 'head') return 'head';
  return 1;
}

function parseSidePreference(value: unknown): OlmSidePreference {
  if (value === 'west' || value === 'random') return value;
  return 'east';
}

export class GreatOlmEncounter implements Encounter {
  readonly kind = GREAT_OLM_KIND;
  readonly runStartMechanicsKeys = [OLM_START_PHASE_KEY, OLM_SIDE_KEY, 'olmMageHandDead'] as const;

  private encounterSeed: number;
  private random: () => number;
  private outcome: EncounterOutcome = { phase: 'active' };
  private readonly definitions = new NpcDefinitionCollection([
    olmHeadDefinition.register(undefined),
    olmLeftClawDefinition.register(undefined),
    olmRightClawDefinition.register(undefined),
  ]);

  // Run configuration (from mechanics)
  private startPhaseOption: OlmPhase = 1;
  private sidePreference: OlmSidePreference = 'east';
  private startWithMageHandDead = false;

  // Encounter state
  private phase: OlmPhase = 1;
  private side: OlmSide = 'east';
  private headDirection: OlmHeadDirection = 'MIDDLE';
  private cycleStep: OlmCycleStep = OLM_CYCLE_STEP.AUTO_1;
  private shiftedAuto = false;
  private headActionTimer = OLM_P1_FIRST_ACTION_TICKS;
  /** Non-splash hit registered on Olm's LEFT side (Right Claw / Mage hand) since the last 4-tick check. */
  private leftSideHit = false;
  /** Non-splash hit registered on Olm's RIGHT side (Left Claw / Melee hand) since the last 4-tick check. */
  private rightSideHit = false;
  private lastAutoStyle: 'magic' | 'range' = 'magic';

  private transitionTicks = 0;
  private risingTicks = 0;
  private isComplete = false;

  // Body part logical states & LOC animations
  private headState: 'active' | 'hidden' | 'fallen' = 'active';
  private headAnim: PartAnimState = createPartAnim(OLM_SEQS.headNormal.idleMiddle);

  private leftClawState: 'active' | 'clenched' | 'crippled' | 'defeated' | 'hidden' = 'active';
  private leftClawClenchTicks = 0;
  private leftClawCrippleTicks = 0;
  /** Melee damage taken by the Left Claw since the last NULL/SPECIAL step. */
  private leftClawWindowDamage = 0;
  private leftClawAnim: PartAnimState = createPartAnim(OLM_SEQS.leftClaw.idle);

  private rightClawState: 'active' | 'crippled' | 'defeated' | 'hidden' = 'active';
  private rightClawCrippleTicks = 0;
  private rightClawAnim: PartAnimState = createPartAnim(OLM_SEQS.rightClaw.idle);

  /** Hits the head took outside the head phase, each healed back in full on the tick after it landed. */
  private pendingHeadHeals: { readonly tick: number; readonly amount: number }[] = [];

  private phaseHeadAttackCount = 0;
  private phaseSpecialCooldown = 0;
  private prayerSphereCooldown = 0;
  private pendingSpheres: PendingPrayerSphere[] = [];
  private pendingSphereDamage: PendingSphereDamage[] = [];
  /** Spheres requested by the practice trigger, launched in the next NPC band. */
  private queuedDebugSpheres: PrayerSphereType[] = [];

  constructor(encounterSeed = Math.floor(Math.random() * 0x100000000)) {
    this.encounterSeed = seedsSchema.parse({ encounterSeed }).encounterSeed;
    this.random = mulberry32(this.encounterSeed);
    this.initializeFreshState(0);
  }

  getDefaultPlayerStart(): Coordinate {
    return [...OLM_PLAYER_START];
  }

  getIntroConfig(): null {
    return null;
  }

  getNpcDefinitions(): NpcDefinitionCollection {
    return this.definitions;
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return { ...buildGreatOlmControls().defaultMechanicsConfig };
  }

  getArenaConfig(): ArenaConfig {
    return buildOlmArenaConfig(this.transitionTicks > 0 ? null : this.side);
  }

  refineArenaConfig(): ArenaConfig {
    return this.getArenaConfig();
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  getNpcDamageSourceLabel(sourceId?: string): string {
    if (sourceId === OLM_LEFT_CLAW_ACTOR_ID) return 'GreatOlmLeftClaw';
    if (sourceId === OLM_RIGHT_CLAW_ACTOR_ID) return 'GreatOlmRightClaw';
    return 'GreatOlm';
  }

  getSeeds(): Record<string, unknown> {
    return { encounterSeed: this.encounterSeed };
  }

  reset(seeds?: Record<string, unknown>): void {
    if (seeds !== undefined) {
      this.encounterSeed = seedsSchema.parse(seeds).encounterSeed;
    } else {
      this.encounterSeed = Math.floor(Math.random() * 0x100000000);
    }
    this.random = mulberry32(this.encounterSeed);
    this.outcome = { phase: 'active' };
    this.initializeFreshState(0);
    this.reinstallArenaConfig();
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx?: EncounterRunStartContext): void {
    this.startPhaseOption = parseStartPhase(mechanics[OLM_START_PHASE_KEY]);
    this.sidePreference = parseSidePreference(mechanics[OLM_SIDE_KEY]);
    this.startWithMageHandDead = mechanics.olmMageHandDead === true;

    this.random = mulberry32(this.encounterSeed);
    this.outcome = { phase: 'active' };
    this.initializeFreshState(0);
    this.reinstallArenaConfig();

    if (ctx) {
      for (const npc of ctx.world.getNpcs()) {
        ctx.despawnNpc(npc.id);
      }
      for (const npc of this.createNpcs()) {
        ctx.spawnNpc(npc);
      }
    }
  }

  createNpcs(): NpcActor[] {
    return this.buildWallNpcs(this.phase !== 'head', this.phase !== 'head' && !this.startWithMageHandDead, 0);
  }

  private buildWallNpcs(includeLeftClaw: boolean, includeRightClaw: boolean, addedTick: number): NpcActor[] {
    const spawns = OLM_NPC_SPAWNS[this.side];
    const actors = [createOlmHeadActor({ position: spawns.head, facingAngle: spawns.facingAngle, addedTick })];
    if (includeLeftClaw) {
      actors.push(createOlmLeftClawActor({ position: spawns.leftClaw, facingAngle: spawns.facingAngle, addedTick }));
    }
    if (includeRightClaw) {
      actors.push(createOlmRightClawActor({ position: spawns.rightClaw, facingAngle: spawns.facingAngle, addedTick }));
    }
    return actors;
  }

  private resetCycleState(): void {
    this.headDirection = 'MIDDLE';
    this.cycleStep = OLM_CYCLE_STEP.AUTO_1;
    this.shiftedAuto = false;
    this.headActionTimer = this.phase === 1 ? OLM_P1_FIRST_ACTION_TICKS : OLM_ACTION_INTERVAL_TICKS;
    this.leftSideHit = false;
    this.rightSideHit = false;
  }

  private resetClawTimers(): void {
    this.leftClawClenchTicks = 0;
    this.leftClawCrippleTicks = 0;
    this.leftClawWindowDamage = 0;
    this.rightClawCrippleTicks = 0;
  }

  private initPartStatesForPhase(tick: number, mageHandDead: boolean): void {
    const empowered = this.isEmpowered();
    this.headState = 'active';
    this.headAnim = createPartAnim(olmHeadIdleSeq('MIDDLE', empowered), tick);

    if (this.phase === 'head') {
      this.leftClawState = 'defeated';
      this.rightClawState = 'defeated';
      this.leftClawAnim = createPartAnim(OLM_SEQS.leftClaw.hidden, tick);
      this.rightClawAnim = createPartAnim(OLM_SEQS.rightClaw.hidden, tick);
    } else {
      this.rightClawState = mageHandDead ? 'defeated' : 'active';
      this.rightClawAnim = createPartAnim(mageHandDead ? OLM_SEQS.rightClaw.hidden : OLM_SEQS.rightClaw.idle, tick);
      this.leftClawState = 'active';
      this.leftClawAnim = createPartAnim(this.leftClawIdleSeq(), tick);
    }
    this.resetClawTimers();
  }

  private initializeFreshState(tick: number): void {
    this.phase = this.startPhaseOption;
    this.side = this.chooseSide();
    this.resetCycleState();
    this.lastAutoStyle = this.random() < 0.5 ? 'magic' : 'range';

    this.transitionTicks = 0;
    this.risingTicks = 0;
    this.isComplete = false;

    this.phaseHeadAttackCount = 0;
    this.phaseSpecialCooldown = 0;
    this.prayerSphereCooldown = 0;
    this.clearTemporaryEffects();
    this.initPartStatesForPhase(tick, this.startWithMageHandDead);
  }

  private isEmpowered(): boolean {
    return this.phase === 3 || this.phase === 'head';
  }

  private chooseSide(): OlmSide {
    if (this.sidePreference === 'east') return 'east';
    if (this.sidePreference === 'west') return 'west';
    return this.random() < 0.5 ? 'east' : 'west';
  }

  private reinstallArenaConfig(): void {
    setArenaConfig(this.getArenaConfig(), getArenaAllowUnboundedFallback());
  }

  private setPartOneShotAnim(
    anim: PartAnimState,
    seqId: number,
    tick: number,
    durationTicks: number,
    idleSeqId: number,
  ): void {
    anim.seqId = seqId;
    anim.seqStartTick = tick;
    anim.returnTick = tick + durationTicks;
    anim.returnSeqId = idleSeqId;
  }

  private setPartIdleAnim(anim: PartAnimState, seqId: number, tick: number): void {
    anim.seqId = seqId;
    anim.seqStartTick = tick;
    anim.returnTick = null;
    anim.returnSeqId = null;
  }

  private tickPartAnimReturn(anim: PartAnimState, tick: number): void {
    if (anim.returnTick !== null && tick >= anim.returnTick && anim.returnSeqId !== null) {
      anim.seqId = anim.returnSeqId;
      anim.seqStartTick = tick;
      anim.returnTick = null;
      anim.returnSeqId = null;
    }
  }

  getEngineRules(): EncounterEngineRules {
    return {
      multiCombat: true,
      validateAttack: () => {
        if (this.transitionTicks > 0 || this.isComplete) return false;
        return null;
      },
      resolveTargetHitDamage: (params, ctx) => this.resolvePlayerHitOnOlm(params, ctx.tick),
    };
  }

  private resolvePlayerHitOnOlm(params: TargetHitParams, tick: number): TargetHitResolution {
    const { target, style, damage } = params;
    // Nothing lands between the last claw's death and the rise, nor while a risen or regained part
    // is still unattackable (a hit launched before the window opened lands for 0).
    if (this.transitionTicks > 0 || this.isComplete || !isNpcTargetable(target, tick)) {
      return { kind: 'damage', damage: 0, blockStatDrains: true };
    }

    if (target.id === OLM_HEAD_ACTOR_ID) {
      const adjusted = style === 'range' ? damage : Math.floor(damage / 3);
      // HP is restored next tick before the head phase, but stat drains still land. P3
      // keeps this actor into the head phase; a burrow/rise respawns it and resets drains.
      // https://github.com/scimgg/scimgg/issues/83 (approved correction to open question 12).
      return { kind: 'damage', damage: adjusted };
    }

    if (target.id === OLM_LEFT_CLAW_ACTOR_ID) {
      if (this.leftClawState !== 'active') {
        return { kind: 'damage', damage: 0, blockStatDrains: true };
      }
      const adjusted = style === 'melee' ? damage : Math.floor(damage / 3);
      return { kind: 'damage', damage: adjusted };
    }

    if (target.id === OLM_RIGHT_CLAW_ACTOR_ID) {
      if (this.rightClawState !== 'active') {
        return { kind: 'damage', damage: 0, blockStatDrains: true };
      }
      const adjusted = style === 'magic' ? damage : Math.floor(damage / 3);
      return { kind: 'damage', damage: adjusted };
    }

    return { kind: 'damage', damage };
  }

  onPlayerAttackResolved(info: EncounterPlayerAttackInfo, _ctx: EncounterPlayerAttackResolvedContext): void {
    if (this.transitionTicks > 0 || this.isComplete || info.effectiveDamage <= 0) return;

    if (info.targetId === OLM_HEAD_ACTOR_ID && this.phase !== 'head') {
      this.pendingHeadHeals.push({ tick: info.tick, amount: info.effectiveDamage });
      return;
    }

    if (
      info.targetId === OLM_LEFT_CLAW_ACTOR_ID &&
      this.leftClawState === 'active' &&
      info.attackType === 'melee' &&
      (this.phase === 1 || this.phase === 2) &&
      this.rightClawState === 'active' &&
      info.hpAfter > 0
    ) {
      // Accumulate melee damage since the last NULL/SPECIAL step; checked and reset on NULL_1 / NULL_2.
      this.leftClawWindowDamage += info.effectiveDamage;
    }
  }

  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo, _ctx: EncounterPlayerAttackContext): void {
    if (this.transitionTicks > 0 || this.isComplete) return;

    // Project Rebalance boosts an accurate player roll of 0 to 1 damage (CombatSystem.ts),
    // while off-style hits on a claw are divided by 3 (floor(damage / 3)).
    if (!info.accurate) return;
    const baseHit = Math.max(1, info.rolledDamage);

    if (info.targetId === OLM_RIGHT_CLAW_ACTOR_ID && this.rightClawState === 'active') {
      const effectiveHit = info.attackType === 'magic' ? baseHit : Math.floor(baseHit / 3);
      if (effectiveHit > 0) this.leftSideHit = true;
    } else if (info.targetId === OLM_LEFT_CLAW_ACTOR_ID && this.leftClawState === 'active') {
      const effectiveHit = info.attackType === 'melee' ? baseHit : Math.floor(baseHit / 3);
      if (effectiveHit > 0) this.rightSideHit = true;
    }
  }

  resolveHazards(): EnvironmentalDamage[] {
    return [];
  }

  private livePlayerPos(ctx: EncounterContext): Coordinate {
    return ctx.world.getPlayer()?.position ?? ctx.playerPos;
  }

  /**
   * Run Olm's boss cycle in Band 3 (NPC band, before Band 4 player movement/drag and attacks),
   * matching live OSRS turn order: head turning and attacks on tick T evaluate the player's
   * start-of-tick position and prior-tick claw hits before any same-tick drag or step executes.
   * Prayer Spheres resolve here too, so an impact reads the player's HP before the tick's queued hits.
   */
  completeNpcBand(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    if (this.isComplete) return [];

    const player = ctx.world.getPlayer();
    if (!player) return [];

    const damages: EnvironmentalDamage[] = [];
    const visuals = createVisualBatch();

    // Advance one-shot LOC animations back to idle when their window finishes.
    this.tickPartAnimReturn(this.headAnim, ctx.tick);
    this.tickPartAnimReturn(this.leftClawAnim, ctx.tick);
    this.tickPartAnimReturn(this.rightClawAnim, ctx.tick);

    // A hit on the head can land earlier in this band (on its own turn), so only earlier ticks heal now.
    let dueHeal = 0;
    for (const heal of this.pendingHeadHeals) if (heal.tick < ctx.tick) dueHeal += heal.amount;
    if (dueHeal > 0) {
      applyNpcHealing(ctx.world.getNpc(OLM_HEAD_ACTOR_ID), dueHeal, ctx.tickEvents);
    }
    this.pendingHeadHeals = this.pendingHeadHeals.filter((heal) => heal.tick >= ctx.tick);

    this.stepClawTimers(ctx);
    this.stepPendingSpheres(ctx, player, damages, visuals);

    if (this.phaseSpecialCooldown > 0) this.phaseSpecialCooldown--;
    if (this.prayerSphereCooldown > 0) this.prayerSphereCooldown--;

    // Step phase transitions, the rise, or the 4-tick action cycle.
    if (this.transitionTicks > 0) {
      this.transitionTicks--;
      if (this.transitionTicks === OLM_FALL_TO_RISE_TICKS) {
        this.startHeadFall(ctx);
      } else if (this.transitionTicks === 0) {
        this.completePhaseTransition(ctx);
      }
    } else if (this.risingTicks > 0) {
      this.risingTicks--;
      if (this.risingTicks === OLM_PART_UNATTACKABLE_TICKS - 1) {
        this.startRiseAnimations(ctx);
      }
      if (this.risingTicks === 0) {
        this.headActionTimer = OLM_ACTION_INTERVAL_TICKS;
      }
    } else {
      this.headActionTimer--;
      if (this.headActionTimer <= 0) {
        this.headActionTimer = OLM_ACTION_INTERVAL_TICKS;
        const step = this.cycleStep;
        this.cycleStep = ((this.cycleStep + 1) % 4) as OlmCycleStep;
        if (step === OLM_CYCLE_STEP.NULL_1 || step === OLM_CYCLE_STEP.NULL_2) {
          this.clenchLeftClawIfDue(ctx);
        }
        // "Olm Attacks" off keeps the cycle and claw mechanics running but holds the head still.
        if (mechanics.olmAttacks !== false) {
          this.performFourTickAction(ctx, mechanics, visuals, step);
        }
      }
    }

    this.launchQueuedDebugSpheres(ctx, mechanics, player, visuals);

    emitEncounterVisual(ctx.tickEvents, visuals);
    return damages;
  }

  processPostTick(): EnvironmentalDamage[] {
    return [];
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (this.isComplete || this.transitionTicks > 0) return;

    if (defeat.npcId === OLM_HEAD_ACTOR_ID && this.phase === 'head') {
      this.completeVictory(defeat.tick, ctx, ownership);
      return;
    }

    if (defeat.npcId === OLM_LEFT_CLAW_ACTOR_ID) {
      this.handleClawDefeated('left', defeat.tick, ctx);
    } else if (defeat.npcId === OLM_RIGHT_CLAW_ACTOR_ID) {
      this.handleClawDefeated('right', defeat.tick, ctx);
    }
  }

  executeCommand(command: EncounterCommand, ctx: EncounterCommandContext): EncounterCommandResult | undefined {
    if (command.encounter !== GREAT_OLM_KIND) return undefined;
    const cmd = command as GreatOlmEncounterCommand;

    switch (cmd.type) {
      case 'trigger-prayer-sphere': {
        // Launched through the normal sphere path in the next NPC band, which owns the prayer sap
        // and chat message.
        this.queuedDebugSpheres.push(cmd.sphere);
        return { gameEvents: [] };
      }
      case 'jump-phase': {
        this.jumpToPhase(cmd.phase, ctx);
        return { gameEvents: [] };
      }
      default:
        return undefined;
    }
  }

  private jumpToPhase(targetPhase: OlmPhase, ctx: EncounterCommandContext): void {
    this.clearTemporaryEffects();
    this.phaseHeadAttackCount = 0;
    this.phaseSpecialCooldown = 0;
    this.prayerSphereCooldown = 0;
    this.transitionTicks = 0;
    this.risingTicks = 0;
    this.isComplete = false;
    this.phase = targetPhase;
    this.resetCycleState();

    for (const npc of ctx.world.getNpcs()) {
      ctx.despawnNpc(npc.id);
    }

    this.initPartStatesForPhase(ctx.tick, false);
    const hasClaws = targetPhase !== 'head';
    for (const npc of this.buildWallNpcs(hasClaws, hasClaws, ctx.tick)) {
      ctx.spawnNpc(npc);
    }

    this.reinstallArenaConfig();
  }

  private performFourTickAction(
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    visuals: VisualBatch,
    step: OlmCycleStep,
  ): void {
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
    const player = ctx.world.getPlayer();
    if (!head || !head.alive || !player || !player.alive) return;

    const visible = isInOlmFov(this.headDirection, this.side, ctx.playerPos);
    const s = lateralOffset(this.side, ctx.playerPos[1]);
    const empowered = this.isEmpowered();
    const leftHit = this.leftSideHit;
    const rightHit = this.rightSideHit;

    // Case A: Player outside current LOS -> turn toward player (no attack).
    // Turning on AUTO_1 or AUTO_2 sets shiftedAuto = true for catchup on the following NULL slot.
    if (!visible) {
      const oldDir = this.headDirection;
      let newDir: OlmHeadDirection;
      if (oldDir === 'MIDDLE' || !isInOlmFov('MIDDLE', this.side, ctx.playerPos)) {
        newDir = s < 0 ? 'LEFT' : 'RIGHT';
      } else if (oldDir === 'RIGHT' && leftHit) {
        newDir = 'LEFT';
      } else if (oldDir === 'LEFT' && rightHit) {
        newDir = 'RIGHT';
      } else {
        newDir = 'MIDDLE';
      }
      this.headDirection = newDir;
      this.setPartOneShotAnim(
        this.headAnim,
        olmHeadTurnSeq(oldDir, newDir, empowered),
        ctx.tick,
        2,
        olmHeadIdleSeq(newDir, empowered),
      );
      this.shiftedAuto = step === OLM_CYCLE_STEP.AUTO_1 || step === OLM_CYCLE_STEP.AUTO_2;
      this.leftSideHit = false;
      this.rightSideHit = false;
      return;
    }

    // Case B: Player inside current LOS.
    const isAuto =
      step === OLM_CYCLE_STEP.AUTO_1 ||
      step === OLM_CYCLE_STEP.AUTO_2 ||
      ((step === OLM_CYCLE_STEP.NULL_1 || step === OLM_CYCLE_STEP.NULL_2) && this.shiftedAuto);
    this.shiftedAuto = false;

    if (isAuto) {
      // Preserve pending claw hits across auto slots so a subsequent NULL turn check can react.
      this.setPartOneShotAnim(
        this.headAnim,
        olmHeadAttackSeq(this.headDirection, empowered),
        ctx.tick,
        2,
        olmHeadIdleSeq(this.headDirection, empowered),
      );
      this.performHeadAttack(head, player, ctx, mechanics, visuals);
      return;
    }

    // Non-auto visible NULL slot: free-slot claw-hit turning (from MIDDLE or center s = 0), and the
    // return to MIDDLE from a side when the player stands near the centre without a fresh hit on
    // that side's claw. The return applies in every phase.
    this.leftSideHit = false;
    this.rightSideHit = false;

    const oldDir = this.headDirection;
    let newDir: OlmHeadDirection = oldDir;
    if (oldDir === 'MIDDLE') {
      if (leftHit && s <= 0) {
        newDir = 'LEFT';
      } else if (rightHit && s >= 0) {
        newDir = 'RIGHT';
      }
    } else if (oldDir === 'RIGHT') {
      if (leftHit && s === 0) {
        newDir = 'LEFT';
      } else if (!rightHit && Math.abs(s) <= 2) {
        newDir = 'MIDDLE';
      }
    } else if (oldDir === 'LEFT') {
      if (rightHit && s === 0) {
        newDir = 'RIGHT';
      } else if (!leftHit && Math.abs(s) <= 2) {
        newDir = 'MIDDLE';
      }
    }
    if (newDir !== oldDir) {
      this.headDirection = newDir;
      this.setPartOneShotAnim(
        this.headAnim,
        olmHeadTurnSeq(oldDir, newDir, empowered),
        ctx.tick,
        2,
        olmHeadIdleSeq(newDir, empowered),
      );
    }
  }

  private leftClawIdleSeq(): number {
    return this.rightClawState !== 'active' ? OLM_SEQS.leftClaw.crippledIdle : OLM_SEQS.leftClaw.idle;
  }

  private headProjectileStartHeight(): number {
    if (this.headDirection === 'LEFT') return 360;
    if (this.headDirection === 'RIGHT') return 355;
    return 340;
  }

  /** Game ticks from launch to the hitsplat for a flight of `endDelayCycles` client cycles. */
  private impactTicksFromEndDelayCycles(endDelayCycles: number): number {
    return Math.max(1, Math.floor((endDelayCycles - 1) / CYCLES_PER_TICK));
  }

  private pushHeadProjectile(
    visuals: VisualBatch,
    spotAnimId: number,
    target: NpcVisualTarget,
    endDelayCycles: number,
    endHeight = 0,
    slope = 5,
  ): void {
    const mouth = olmMouthTile(this.side, this.headDirection);
    visuals.projectiles.push({
      spotAnimId,
      sourcePosition: [mouth[0] + 0.5, mouth[1] + 0.5],
      target,
      startDelayCycles: 32,
      endDelayCycles,
      slope,
      startOffset: 0,
      startHeight: this.headProjectileStartHeight(),
      endHeight,
    });
  }

  /**
   * Every head attack (standard auto, Prayer Sphere, or phase-specific attack — not turns) rolls a
   * 1/5 chance to switch Olm's active auto style (Mod Ash 1287733801398009857, verified across 502
   * RSProx auto pairs).
   */
  private rollHeadAttackStyle(): 'magic' | 'range' {
    const style: 'magic' | 'range' =
      this.random() < OLM_AUTO_STYLE_KEEP_CHANCE
        ? this.lastAutoStyle
        : this.lastAutoStyle === 'magic'
          ? 'range'
          : 'magic';
    this.lastAutoStyle = style;
    return style;
  }

  /**
   * Head attack selection (B1 model, verified against RSProx N = 693 & RuneLogs 212 full raids):
   * 1. Roll 1/5 style switch on every head attack.
   * 2. Roll 1/3 (P1/P2) or 1/2 (P3/Head) for a phase-specific attack / Life Siphon (shared 20t
   *    cooldown, plus 3-attack phase-start elemental lockout). Until elemental phase attacks and
   *    Life Siphon land in follow-up PRs, an eligible special roll consumes the shared 20t cooldown
   *    and fires a standard auto without rolling a Prayer Sphere.
   * 3. On a failed special roll or while the special pool is on cooldown, roll 1/12 for a Prayer
   *    Sphere (subject to its own 20t cooldown), otherwise fire a standard Magic/Ranged auto.
   */
  private performHeadAttack(
    head: NpcActor,
    player: PlayerActor,
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    visuals: VisualBatch,
  ): void {
    const autoStyle = this.rollHeadAttackStyle();
    const phaseAttackIndex = this.phaseHeadAttackCount;
    this.phaseHeadAttackCount++;

    const specialChance = this.isEmpowered() ? 0.5 : 1 / 3;
    const phaseSpecialReady =
      (this.phase === 'head' || phaseAttackIndex >= OLM_PHASE_SPECIAL_START_LOCKOUT_ATTACKS) &&
      this.phaseSpecialCooldown === 0;
    if (this.random() < specialChance && phaseSpecialReady) {
      this.phaseSpecialCooldown = OLM_PHASE_SPECIAL_COOLDOWN_TICKS;
      this.fireStandardAutoAttack(head, player, ctx, visuals, autoStyle);
      return;
    }

    if (this.prayerSphereCooldown === 0 && this.random() < OLM_PRAYER_SPHERE_FALLBACK_CHANCE) {
      const sphere = ALL_SPHERES[Math.floor(this.random() * ALL_SPHERES.length)];
      this.firePrayerSphere(player, sphere, ctx, mechanics, visuals);
      return;
    }

    this.fireStandardAutoAttack(head, player, ctx, visuals, autoStyle);
  }

  private fireStandardAutoAttack(
    head: NpcActor,
    player: PlayerActor,
    ctx: EncounterContext,
    visuals: VisualBatch,
    style: 'magic' | 'range',
  ): void {
    const formulaAttacker = npcFormulaActor(head);
    const roll = formulaAttacker
      ? resolveNpcAttack({
          attacker: formulaAttacker,
          target: playerFormulaActor(player),
          targetEquipmentStats: player.equipmentStats,
          targetPrayerMultipliers: lookupPrayerMultipliersFromState(player.activePrayer, player.boostPrayers),
          style: style === 'magic' ? 'magic' : 'ranged',
          random: this.random,
          maxHitOverride: olmAutoMaxHit(this.phase),
        })
      : { accuracySucceeded: false, rolledDamage: 0 };

    const dist = chebyshevDistance(olmMouthTile(this.side, this.headDirection), ctx.playerPos);
    const endDelayCycles = OLM_AUTO_BASE_END_CYCLES + OLM_AUTO_CYCLES_PER_TILE * dist;
    const impactDelayTicks = this.impactTicksFromEndDelayCycles(endDelayCycles);

    ctx.queueNpcHit?.({
      attackerId: head.id,
      targetId: player.id,
      style,
      attackKind: style === 'magic' ? 'magic_shadow' : 'range_arrow',
      rolledDamage: roll.rolledDamage,
      accuracySucceeded: roll.accuracySucceeded,
      impactDelayTicks,
      prayerReduction: { type: 'reduce', value: OLM_AUTO_PROTECTED_SHARE },
      prayerCheckAt: 'launch',
      sourceDeathPolicy: 'persist',
    });

    this.pushHeadProjectile(
      visuals,
      style === 'magic' ? OLM_SPOTANIMS.magicAuto : OLM_SPOTANIMS.rangeAuto,
      actorVisualTarget(player),
      endDelayCycles,
      160,
    );
  }

  private launchQueuedDebugSpheres(
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    player: PlayerActor,
    visuals: VisualBatch,
  ): void {
    const queued = this.queuedDebugSpheres;
    this.queuedDebugSpheres = [];
    if (!ctx.world.getNpc(OLM_HEAD_ACTOR_ID)?.alive) return;
    for (const sphere of queued) this.firePrayerSphere(player, sphere, ctx, mechanics, visuals);
  }

  /**
   * Launch a Prayer Sphere. A protection prayer on at launch is switched off and prayer points are
   * halved ("Your prayers have been sapped."); other prayers stay on, and without a protection prayer
   * nothing changes. The impact then only checks the prayer (`stepPendingSpheres`).
   */
  private firePrayerSphere(
    player: PlayerActor,
    sphere: PrayerSphereType,
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    visuals: VisualBatch,
  ): void {
    this.prayerSphereCooldown = OLM_PRAYER_SPHERE_COOLDOWN_TICKS;
    const sapped = player.activePrayer !== null && PROTECTION_PRAYERS.has(player.activePrayer);
    if (sapped) this.sapPrayers(player, ctx, mechanics);

    const { chatMessage, chatColor, projectileSpotAnim } = PRAYER_SPHERE_CONFIG[sphere];
    emitGameMessage(ctx.tickEvents, sapped ? `${chatMessage} Your prayers have been sapped.` : chatMessage, chatColor);

    this.pendingSpheres.push({ sphere, impactTick: ctx.tick + OLM_PRAYER_SPHERE_DELAY_TICKS });
    this.pushHeadProjectile(
      visuals,
      projectileSpotAnim,
      actorVisualTarget(player),
      OLM_PRAYER_SPHERE_DELAY_TICKS * CYCLES_PER_TICK,
      160,
    );
  }

  private sapPrayers(player: PlayerActor, ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): void {
    ctx.setProtectionPrayer?.(null);
    if (mechanics.infinitePrayer) return;
    const previousPoints = player.prayerState.points;
    const nextPoints = Math.floor(previousPoints / 2);
    if (previousPoints > 0 && nextPoints === 0) {
      player.prayerState = {
        ...player.prayerState,
        points: 0,
        drainCounter: 0,
        activePrayers: [],
        prayerActivationTicks: {},
      };
      player.boostPrayers = [];
      player.independentPrayers = [];
      player.quickPrayersActive = false;
      ctx.tickEvents.emit({ type: 'prayer_depleted', actorId: player.id });
    } else {
      player.prayerState = { ...player.prayerState, points: nextPoints };
    }
    player.stats = withStatCurrent(player.stats, 'prayer', nextPoints);
  }

  /**
   * Run on Olm's fixed 8-tick non-auto steps (`NULL_1` / `NULL_2`): clenches if melee damage taken
   * since the last check reached the threshold, then resets the counter to 0. Because Band 3
   * resolves queued hitsplats on the claw before `completeNpcBand` runs, a threshold-crossing
   * hitsplat landing on the check tick itself triggers the clench on that same tick (RSProx
   * `sub-3285@16378`, `sub-3282@7092`; RuneLogs `d84e6a2c`, `b62734a2`, `08337367`), while Band 4
   * swings on the check tick are refused (if clenched) or belong to the next 8-tick window.
   */
  private clenchLeftClawIfDue(ctx: EncounterContext): void {
    const windowDamage = this.leftClawWindowDamage;
    this.leftClawWindowDamage = 0;

    if (windowDamage < OLM_CLENCH_DAMAGE_THRESHOLD) return;
    if (this.phase !== 1 && this.phase !== 2) return;
    if (this.rightClawState !== 'active' || this.leftClawState !== 'active') return;
    const claw = ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID);
    if (!claw?.alive) return;

    this.leftClawState = 'clenched';
    this.leftClawClenchTicks = OLM_CLENCH_DURATION_TICKS;
    // Attacks on the clenched claw are refused with its message (`attackBlockedMessage`); the block
    // lifts on the tick it opens (`stepClawTimers`).
    claw.attackBlockedUntilTick = ctx.tick + OLM_CLENCH_DURATION_TICKS;
    this.setPartOneShotAnim(this.leftClawAnim, OLM_SEQS.leftClaw.clench, ctx.tick, 2, OLM_SEQS.leftClaw.clenchedIdle);
    emitGameMessage(ctx.tickEvents, "The Great Olm's left claw clenches to protect itself temporarily.");
  }

  private liftLeftClawAttackBlock(ctx: EncounterContext): void {
    const claw = ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID);
    if (claw) claw.attackBlockedUntilTick = undefined;
  }

  private stepClawTimers(ctx: EncounterContext): void {
    if (this.leftClawState === 'clenched') {
      this.leftClawClenchTicks--;
      if (this.leftClawClenchTicks <= 0) {
        this.leftClawState = 'active';
        this.leftClawClenchTicks = 0;
        this.liftLeftClawAttackBlock(ctx);
        this.leftClawWindowDamage = 0;
        this.setPartOneShotAnim(this.leftClawAnim, OLM_SEQS.leftClaw.unclench, ctx.tick, 2, OLM_SEQS.leftClaw.idle);
      }
    }

    if (this.leftClawState === 'crippled' && this.phase === 3) {
      this.leftClawCrippleTicks--;
      if (this.leftClawCrippleTicks <= 0) {
        this.reviveClaw('left', ctx);
      }
    }

    if (this.rightClawState === 'crippled' && this.phase === 3) {
      this.rightClawCrippleTicks--;
      if (this.rightClawCrippleTicks <= 0) {
        this.reviveClaw('right', ctx);
      }
    }
  }

  /** P3: a claw left down for the whole window comes back at full HP, unattackable for its first ticks. */
  private reviveClaw(hand: 'left' | 'right', ctx: EncounterContext): void {
    const spawns = OLM_NPC_SPAWNS[this.side];
    const targetableFromTick = ctx.tick + OLM_PART_UNATTACKABLE_TICKS;
    if (hand === 'left') {
      this.leftClawState = 'active';
      this.leftClawCrippleTicks = 0;
      this.leftClawWindowDamage = 0;
      this.setPartOneShotAnim(this.leftClawAnim, OLM_SEQS.leftClaw.rise, ctx.tick, 3, OLM_SEQS.leftClaw.idle);
      if (ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)) ctx.despawnNpc(OLM_LEFT_CLAW_ACTOR_ID);
      ctx.spawnNpc(
        createOlmLeftClawActor({
          position: spawns.leftClaw,
          facingAngle: spawns.facingAngle,
          addedTick: ctx.tick,
          targetableFromTick,
        }),
      );
    } else {
      this.rightClawState = 'active';
      this.rightClawCrippleTicks = 0;
      this.setPartOneShotAnim(this.rightClawAnim, OLM_SEQS.rightClaw.rise, ctx.tick, 3, OLM_SEQS.rightClaw.idle);
      if (this.leftClawState === 'active') {
        if (this.leftClawAnim.returnTick !== null) {
          this.leftClawAnim.returnSeqId = OLM_SEQS.leftClaw.idle;
        } else {
          this.setPartIdleAnim(this.leftClawAnim, OLM_SEQS.leftClaw.idle, ctx.tick);
        }
      }
      if (ctx.world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)) ctx.despawnNpc(OLM_RIGHT_CLAW_ACTOR_ID);
      ctx.spawnNpc(
        createOlmRightClawActor({
          position: spawns.rightClaw,
          facingAngle: spawns.facingAngle,
          addedTick: ctx.tick,
          targetableFromTick,
        }),
      );
    }
    emitGameMessage(ctx.tickEvents, `The Great Olm regains control of its ${hand} claw!`);
  }

  private handleClawDefeated(hand: 'left' | 'right', tick: number, ctx: EncounterContext): void {
    if (this.phase === 1 || this.phase === 2) {
      if (hand === 'left') {
        if (this.leftClawState === 'defeated') return;
        this.leftClawState = 'defeated';
        this.leftClawClenchTicks = 0;
        this.setPartOneShotAnim(this.leftClawAnim, OLM_SEQS.leftClaw.fall, tick, 3, OLM_SEQS.leftClaw.hidden);
        ctx.despawnNpc(OLM_LEFT_CLAW_ACTOR_ID);
      } else {
        if (this.rightClawState === 'defeated') return;
        this.rightClawState = 'defeated';
        this.setPartOneShotAnim(this.rightClawAnim, OLM_SEQS.rightClaw.fall, tick, 3, OLM_SEQS.rightClaw.hidden);
        ctx.despawnNpc(OLM_RIGHT_CLAW_ACTOR_ID);
        if (this.leftClawState === 'clenched') {
          this.leftClawState = 'active';
          this.liftLeftClawAttackBlock(ctx);
          this.leftClawClenchTicks = 0;
          this.leftClawWindowDamage = 0;
          this.setPartOneShotAnim(
            this.leftClawAnim,
            OLM_SEQS.leftClaw.crippleFromClench,
            tick,
            3,
            OLM_SEQS.leftClaw.crippledIdle,
          );
        } else if (this.leftClawState === 'active') {
          this.leftClawWindowDamage = 0;
          this.setPartOneShotAnim(
            this.leftClawAnim,
            OLM_SEQS.leftClaw.crippleFromOpen,
            tick,
            3,
            OLM_SEQS.leftClaw.crippledIdle,
          );
        }
      }

      if (this.leftClawState === 'defeated' && this.rightClawState === 'defeated') {
        this.beginPhaseTransition(ctx);
      }
      return;
    }

    if (this.phase === 3) {
      const otherAlreadyDown =
        hand === 'left'
          ? this.rightClawState === 'crippled' || this.rightClawState === 'defeated'
          : this.leftClawState === 'crippled' || this.leftClawState === 'defeated';

      if (otherAlreadyDown) {
        this.leftClawState = 'defeated';
        this.rightClawState = 'defeated';
        this.resetClawTimers();
        this.setPartOneShotAnim(this.leftClawAnim, OLM_SEQS.leftClaw.fall, tick, 3, OLM_SEQS.leftClaw.hidden);
        this.setPartOneShotAnim(this.rightClawAnim, OLM_SEQS.rightClaw.fall, tick, 3, OLM_SEQS.rightClaw.hidden);
        if (ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)) ctx.despawnNpc(OLM_LEFT_CLAW_ACTOR_ID);
        if (ctx.world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)) ctx.despawnNpc(OLM_RIGHT_CLAW_ACTOR_ID);
        this.enterHeadPhase(ctx);
      } else if (hand === 'left') {
        const wasClenched = this.leftClawState === 'clenched';
        this.leftClawState = 'crippled';
        this.leftClawCrippleTicks = OLM_CRIPPLE_DURATION_TICKS;
        this.leftClawClenchTicks = 0;
        this.setPartOneShotAnim(
          this.leftClawAnim,
          wasClenched ? OLM_SEQS.leftClaw.crippleFromClench : OLM_SEQS.leftClaw.crippleFromOpen,
          tick,
          3,
          OLM_SEQS.leftClaw.crippledIdle,
        );
        ctx.despawnNpc(OLM_LEFT_CLAW_ACTOR_ID);
      } else {
        this.rightClawState = 'crippled';
        this.rightClawCrippleTicks = OLM_CRIPPLE_DURATION_TICKS;
        this.setPartOneShotAnim(this.rightClawAnim, OLM_SEQS.rightClaw.fall, tick, 3, OLM_SEQS.rightClaw.hidden);
        ctx.despawnNpc(OLM_RIGHT_CLAW_ACTOR_ID);
        if (this.leftClawState === 'active') {
          this.setPartOneShotAnim(
            this.leftClawAnim,
            OLM_SEQS.leftClaw.crippleFromOpen,
            tick,
            3,
            OLM_SEQS.leftClaw.crippledIdle,
          );
        }
      }
    }
  }

  /**
   * P1/P2 last claw death: Olm stops acting, the head falls {@link OLM_FALL_DELAY_TICKS} later and
   * rises on the other wall {@link OLM_FALL_TO_RISE_TICKS} after that (`completeNpcBand` counts down).
   */
  private beginPhaseTransition(ctx: EncounterContext): void {
    this.transitionTicks = OLM_FALL_DELAY_TICKS + OLM_FALL_TO_RISE_TICKS;
    if (ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)) ctx.despawnNpc(OLM_LEFT_CLAW_ACTOR_ID);
    if (ctx.world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)) ctx.despawnNpc(OLM_RIGHT_CLAW_ACTOR_ID);
    this.reinstallArenaConfig();
  }

  private startHeadFall(ctx: EncounterContext): void {
    this.headState = 'fallen';
    this.setPartOneShotAnim(this.headAnim, OLM_SEQS.headNormal.fall, ctx.tick, 3, OLM_SEQS.headNormal.hidden);
    ctx.tickEvents.emit({
      type: OLM_PHASE_ANIM_EVENT,
      kind: 'fall',
      position: [...OLM_NPC_SPAWNS[this.side].head],
    });
    this.clearTemporaryEffects();
    if (ctx.world.getNpc(OLM_HEAD_ACTOR_ID)) ctx.despawnNpc(OLM_HEAD_ACTOR_ID);
  }

  /**
   * The rise: the next phase's parts appear on the other wall, unattackable for
   * {@link OLM_PART_UNATTACKABLE_TICKS}; their rise animations start a tick later
   * (`startRiseAnimations`), and the first head action comes one action gap after the window.
   */
  private completePhaseTransition(ctx: EncounterContext): void {
    const prevPhase = this.phase;

    this.phase = prevPhase === 1 ? 2 : 3;
    this.side = this.side === 'east' ? 'west' : 'east';
    this.resetCycleState();
    this.phaseHeadAttackCount = 0;
    this.phaseSpecialCooldown = 0;
    this.prayerSphereCooldown = 0;

    // Evict player from the newly occupied wall alcove if they stood in it during transition.
    const playerPos = this.livePlayerPos(ctx);
    const blockedAlcove: Coordinate = this.side === 'east' ? [38, 48] : [27, 40];
    if (playerPos[0] === blockedAlcove[0] && playerPos[1] === blockedAlcove[1]) {
      const safeX = this.side === 'east' ? OLM_ARENA_RECT.maxX : OLM_ARENA_RECT.minX;
      ctx.teleportPlayer([safeX, blockedAlcove[1]], ctx.world.getPlayer()?.facing ?? 0);
    }

    this.headState = 'active';
    this.leftClawState = 'active';
    this.rightClawState = 'active';
    this.resetClawTimers();

    // Still below the wall until the rise animations start next tick.
    this.setPartIdleAnim(this.headAnim, OLM_SEQS.headNormal.hidden, ctx.tick);
    this.setPartIdleAnim(this.leftClawAnim, OLM_SEQS.leftClaw.hidden, ctx.tick);
    this.setPartIdleAnim(this.rightClawAnim, OLM_SEQS.rightClaw.hidden, ctx.tick);

    const spawns = OLM_NPC_SPAWNS[this.side];
    const targetableFromTick = ctx.tick + OLM_PART_UNATTACKABLE_TICKS;
    ctx.spawnNpc(
      createOlmHeadActor({
        position: spawns.head,
        facingAngle: spawns.facingAngle,
        addedTick: ctx.tick,
        targetableFromTick,
      }),
    );
    ctx.spawnNpc(
      createOlmLeftClawActor({
        position: spawns.leftClaw,
        facingAngle: spawns.facingAngle,
        addedTick: ctx.tick,
        targetableFromTick,
      }),
    );
    ctx.spawnNpc(
      createOlmRightClawActor({
        position: spawns.rightClaw,
        facingAngle: spawns.facingAngle,
        addedTick: ctx.tick,
        targetableFromTick,
      }),
    );

    this.risingTicks = OLM_PART_UNATTACKABLE_TICKS;
    this.reinstallArenaConfig();
  }

  private startRiseAnimations(ctx: EncounterContext): void {
    const empowered = this.isEmpowered();
    this.setPartOneShotAnim(
      this.headAnim,
      empowered ? OLM_SEQS.headEmpowered.rise : OLM_SEQS.headNormal.rise,
      ctx.tick,
      OLM_RISE_ANIM_TICKS,
      olmHeadIdleSeq('MIDDLE', empowered),
    );
    this.setPartOneShotAnim(
      this.leftClawAnim,
      OLM_SEQS.leftClaw.rise,
      ctx.tick,
      OLM_RISE_ANIM_TICKS,
      OLM_SEQS.leftClaw.idle,
    );
    this.setPartOneShotAnim(
      this.rightClawAnim,
      OLM_SEQS.rightClaw.rise,
      ctx.tick,
      OLM_RISE_ANIM_TICKS,
      OLM_SEQS.rightClaw.idle,
    );
    ctx.tickEvents.emit({
      type: OLM_PHASE_ANIM_EVENT,
      kind: 'rise',
      position: [...OLM_NPC_SPAWNS[this.side].head],
    });
  }

  private enterHeadPhase(ctx: EncounterContext): void {
    this.phase = 'head';
    emitGameMessage(ctx.tickEvents, 'The Great Olm is giving its all. This is its final stand.');
  }

  private completeVictory(tick: number, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    this.isComplete = true;
    this.headState = 'fallen';
    this.setPartOneShotAnim(this.headAnim, OLM_SEQS.headNormal.fall, tick, 4, OLM_SEQS.headNormal.hidden);
    ctx.tickEvents.emit({
      type: OLM_PHASE_ANIM_EVENT,
      kind: 'fall',
      position: [...OLM_NPC_SPAWNS[this.side].head],
    });
    this.clearTemporaryEffects();
    this.reinstallArenaConfig();
    emitGameMessage(ctx.tickEvents, 'As the Great Olm collapses, the crystal blocking your exit has been shattered.');
    if (ownership === 'encounter-owned') {
      this.outcome = {
        phase: 'victory',
        decisiveTick: tick,
        completionTick: tick,
        primaryActorId: OLM_HEAD_ACTOR_ID,
        completionActorIds: [OLM_HEAD_ACTOR_ID],
      };
    }
  }

  private clearTemporaryEffects(): void {
    this.pendingSpheres = [];
    this.pendingSphereDamage = [];
    this.queuedDebugSpheres = [];
    this.pendingHeadHeals = [];
  }

  /**
   * Sphere impacts and their delayed damage. At impact the matching protection prayer blocks the
   * sphere outright; otherwise it deals floor(HP / 2) typeless, judged on the HP the player has at
   * impact before that tick's queued hits, with the hitsplat one tick after the impact graphic.
   */
  private stepPendingSpheres(
    ctx: EncounterContext,
    player: PlayerActor,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const remaining: PendingPrayerSphere[] = [];
    for (const entry of this.pendingSpheres) {
      if (ctx.tick < entry.impactTick) {
        remaining.push(entry);
        continue;
      }
      const { hitSpotAnim, requiredPrayer } = PRAYER_SPHERE_CONFIG[entry.sphere];
      visuals.graphics.push({
        spotAnimId: hitSpotAnim,
        target: { kind: 'attached', actorId: player.id },
        delayCycles: 0,
        height: 64,
      });

      if (player.activePrayer !== requiredPrayer) {
        this.pendingSphereDamage.push({ tick: ctx.tick + 1, damage: Math.floor(player.vitals.hp / 2) });
      }
    }
    this.pendingSpheres = remaining;

    const waiting: PendingSphereDamage[] = [];
    for (const entry of this.pendingSphereDamage) {
      if (ctx.tick < entry.tick) {
        waiting.push(entry);
        continue;
      }
      damages.push({ baseDamage: entry.damage, attackType: 'typeless', source: 'OlmPrayerSphere' });
    }
    this.pendingSphereDamage = waiting;
  }

  getSnapshot(_ctx: EncounterSnapshotContext): GreatOlmSnapshot {
    const state: GreatOlmPublicState = {
      phase: this.phase,
      side: this.side,
      headDirection: this.headDirection,
      cycleStep: this.cycleStep,
      shiftedAuto: this.shiftedAuto,
      transitionTicks: this.transitionTicks,
      risingTicks: this.risingTicks,
      isComplete: this.isComplete,
      head: {
        state: this.headState,
        seqId: this.headAnim.seqId,
        seqStartTick: this.headAnim.seqStartTick,
        lastAutoStyle: this.lastAutoStyle,
      },
      leftClaw: {
        state: this.leftClawState,
        clenchTicks: this.leftClawClenchTicks,
        crippleTicks: this.leftClawCrippleTicks,
        seqId: this.leftClawAnim.seqId,
        seqStartTick: this.leftClawAnim.seqStartTick,
      },
      rightClaw: {
        state: this.rightClawState,
        crippleTicks: this.rightClawCrippleTicks,
        seqId: this.rightClawAnim.seqId,
        seqStartTick: this.rightClawAnim.seqStartTick,
      },
    };

    return {
      kind: GREAT_OLM_KIND,
      state,
      visuals: {
        showFovOverlay: _ctx.mechanics.olmShowFov === true,
      },
    };
  }
}
