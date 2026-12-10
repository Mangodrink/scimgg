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
  encounterVisual,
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
  isOlmMainFloorTile,
  lateralOffset,
  OLM_ARENA_RECT,
  OLM_CLAW_SPECIAL,
  OLM_CLAW_SPECIAL_EVENT,
  OLM_CRYSTAL_BURST_EVENT,
  OLM_CRYSTAL_BURST_SHOVE_SEQ_ID,
  OLM_CYCLE_STEP,
  OLM_NPC_SPAWNS,
  OLM_PHASE_ANIM_EVENT,
  OLM_PLAYER_START,
  type OlmClawSpecial,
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

const P1_P2_SPECIALS: readonly OlmClawSpecial[] = [
  OLM_CLAW_SPECIAL.CRYSTAL_BURST,
  OLM_CLAW_SPECIAL.LIGHTNING,
  OLM_CLAW_SPECIAL.TELEPORT_PORTALS,
];

const P3_SPECIALS: readonly OlmClawSpecial[] = [
  OLM_CLAW_SPECIAL.CRYSTAL_BURST,
  OLM_CLAW_SPECIAL.LIGHTNING,
  OLM_CLAW_SPECIAL.TELEPORT_PORTALS,
  OLM_CLAW_SPECIAL.LEFT_HAND_HEAL,
];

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
/** Phase 3 Left Claw Auto-Heal absorption window (16 ticks; https://oldschool.runescape.wiki/w/Great_Olm#Claw_mechanics). */
const OLM_AUTO_HEAL_DURATION_TICKS = 16;
/** A regained claw, and every part after a rise, cannot be attacked for this many ticks. */
const OLM_PART_UNATTACKABLE_TICKS = 6;
/** Minimum delay from a claw death to Olm's next 2-tick heartbeat (`3` or `4` ticks: head fall or Left Claw solo grip). */
const OLM_MIN_FALL_DELAY_TICKS = 3;
/** Head fall to the next phase's rise. */
const OLM_FALL_TO_RISE_TICKS = 34;
/** Length of the rise LOC animations (cache 2772 seqs 7335/7383/7350/7354), which start one tick after the rise. */
const OLM_RISE_ANIM_TICKS = 5;
/** Ticks between head actions; after a P2/P3 rise the first action follows the 6t unattackable window by 4t (+10t total). */
const OLM_ACTION_INTERVAL_TICKS = 4;
/** Phase 1 opening first head action timing (+7t after rise; 5/5 RSProx, 7/9 outside.wiki recordings, d3mGPAE2M9C0wqIw0EclVA). */
const OLM_P1_FIRST_ACTION_TICKS = 7;
/** Prayer Sphere flight time in solo (6 ticks / 180 cycles; RSProx captures + https://oldschool.runescape.wiki/w/Great_Olm#Standard_Attacks). */
const OLM_PRAYER_SPHERE_DELAY_TICKS = 6;
/** Minimum spacing between Prayer Spheres: blocks +4/+8/+12/+16 ticks (16t CD), earliest next at +20t via catch-up (RuneLogs 1,385 saps). */
const OLM_PRAYER_SPHERE_COOLDOWN_TICKS = 20;
/** Shared minimum spacing between elemental phase-specific head attacks: blocks <= 16t, earliest next at +20t (RSProx). */
const OLM_PHASE_SPECIAL_COOLDOWN_TICKS = 20;
/** Minimum spacing between Head Phase Life Siphons: separate 76t lockout (earliest next at +80t), not blocked by elemental 16t CD (RSProx). */
const OLM_LIFE_SIPHON_COOLDOWN_TICKS = 80;
/** First 3 head attacks of a phase cannot roll elemental phase-specific attacks (0/63 across RSProx). */
const OLM_PHASE_SPECIAL_START_LOCKOUT_ATTACKS = 3;
/** Chance on a standard-attack / special-fallback roll to fire a Prayer Sphere when off cooldown. */
const OLM_PRAYER_SPHERE_FALLBACK_CHANCE = 1 / 12;
/** Lightning bolt damage, typeless: 5–15 in P1/P2, 5–16 (floor(15 * 1.08)) in P3 (90 solo/group Normal RuneLogs single hits). */
const OLM_LIGHTNING_MIN_DAMAGE = 5;
const OLM_LIGHTNING_MAX_DAMAGE_P1_P2 = 15;
const OLM_LIGHTNING_MAX_DAMAGE_P3 = 16;
/** A lightning hit refuses protection prayers while `tick < hitTick + 8` (solo RuneLogs: 0 at +7, 16 at +8; RSProx `sub-820@5484`). */
const OLM_LIGHTNING_PRAYER_LOCKOUT_TICKS = 8;
/** Lightning movement bind: 4 ticks in P1/P2, 6 ticks in P3 (100 Normal RuneLogs hits: 42 P1/P2, 58 P3). */
const OLM_LIGHTNING_BIND_TICKS_P1_P2 = 4;
const OLM_LIGHTNING_BIND_TICKS_P3 = 6;
/** Crystal Burst damage, typeless: 20–40 (RSProx 17–34 under 15% DR; main-game solo Normal RuneLogs up to 40). */
const OLM_CRYSTAL_BURST_MIN_DAMAGE = 20;
const OLM_CRYSTAL_BURST_MAX_DAMAGE = 40;
/** The portal teleports at cast + 8; its damage lands a tick later. */
const OLM_PORTAL_TELEPORT_TICKS = 8;
/** A falling crystal lands (shatter 1358 and damage) 3 ticks after its wave. */
const OLM_FALLING_CRYSTAL_LAND_TICKS = 3;
/**
 * The shatter (`1358`) stands 20 units above the floor graphics: recorded `z = -820` on all 4,374,
 * against `-800` for every shadow `1447`, bolt `1356`, portal `1359` and pool `1363`.
 */
const OLM_FALLING_CRYSTAL_SHATTER_HEIGHT = 20;
/** Falling crystal waves come every 2 ticks, alternating 1 crystal on the player and 3 on random tiles. */
const OLM_CRYSTAL_WAVE_INTERVAL_TICKS = 2;
const OLM_CRYSTAL_WAVE_RANDOM_COUNT = 3;
/** Transition waves run from the head's fall + 6 through the rise (fall + 34). */
const OLM_TRANSITION_CRYSTALS_AFTER_FALL_TICKS = 6;
/** Life Siphon resolves at cast + 8 whatever the flight time (15/15 recorded casts). */
const OLM_LIFE_SIPHON_RESOLVE_TICKS = 8;
/** Life Siphon flight: `endDelayCycles = 46 + 10 * chebyshev(mouth tile, pool tile)` (30/30 recorded projectiles). */
const OLM_LIFE_SIPHON_BASE_END_CYCLES = 46;
const OLM_LIFE_SIPHON_CYCLES_PER_TILE = 10;
/** The head heals five times a Life Siphon's damage (Wiki Great_Olm; recordings). */
const OLM_LIFE_SIPHON_HEAL_MULTIPLIER = 5;
/**
 * Each pool graphic (`1363`, 183 cycles) is re-sent at cast + 3 and + 6 (9/15 recorded casts; the other
 * 6 re-send at + 2 and + 5, unexplained), on top of the first one timed to its projectile's landing.
 */
const OLM_LIFE_SIPHON_POOL_RESEND_TICKS: readonly number[] = [3, 6];
const CYCLES_PER_TICK = 30;

const NEIGHBOUR_OFFSETS: readonly Coordinate[] = [
  [-1, 1],
  [0, 1],
  [1, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

/**
 * The tile a falling crystal's projectile starts above: one of the 8 around its target, about evenly
 * (recordings: 4,376/4,376 adjacent; never beyond the side or north walls, sometimes the row south of
 * the floor). Purely visual, so the pick hashes the hazard's sequence number instead of drawing from
 * the fight's RNG.
 */
function fallingCrystalSourceTile(target: Coordinate, hazardSeq: number): Coordinate {
  const options = NEIGHBOUR_OFFSETS.map(([dx, dy]): Coordinate => [target[0] + dx, target[1] + dy]).filter(
    ([x, y]) => x >= OLM_ARENA_RECT.minX && x <= OLM_ARENA_RECT.maxX && y <= OLM_ARENA_RECT.maxY,
  );
  return options[(Math.imul(hazardSeq, 0x9e3779b1) >>> 16) % options.length] ?? target;
}

function olmAutoMaxHit(phase: OlmPhase): number {
  if (phase === 'head') return OLM_AUTO_MAX_HIT_HEAD;
  if (phase === 3) return OLM_AUTO_MAX_HIT_P3;
  return OLM_AUTO_MAX_HIT_P1_P2;
}

function olmLightningMaxHit(phase: OlmPhase): number {
  return phase === 3 || phase === 'head' ? OLM_LIGHTNING_MAX_DAMAGE_P3 : OLM_LIGHTNING_MAX_DAMAGE_P1_P2;
}

function olmLightningBindTicks(phase: OlmPhase): number {
  return phase === 3 || phase === 'head' ? OLM_LIGHTNING_BIND_TICKS_P3 : OLM_LIGHTNING_BIND_TICKS_P1_P2;
}

/** Deterministic solo/group portal warp damage: `5 * d` in P1/P2, `floor(5.4 * d)` in empowered P3 (207/207 RuneLogs warps). */
function olmPortalDamage(phase: OlmPhase, distance: number): number {
  return phase === 3 || phase === 'head' ? Math.floor((27 * distance) / 5) : 5 * distance;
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

/**
 * Damage fixed earlier that lands on `tick`: an unprotected sphere's (the tick after its impact) and a
 * portal's (the tick after its teleport).
 */
interface PendingHazardDamage {
  readonly tick: number;
  readonly damage: number;
  readonly source: 'OlmPrayerSphere' | 'OlmPortal';
}

interface CrystalBurstState {
  readonly x: number;
  readonly y: number;
  ticksRemaining: number;
  erupted: boolean;
}

/** On its start tile on `spawnTick`, then one tile a tick along `dy` until it leaves the floor. */
interface LightningBoltState {
  readonly id: string;
  readonly x: number;
  y: number;
  readonly dy: 1 | -1;
  readonly spawnTick: number;
}

interface PortalState {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly castTick: number;
}

interface FallingCrystalState {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly landTick: number;
}

/** A pool is published once its projectile has landed; both resolve together on `resolveTick`. */
interface LifeSiphonState {
  readonly id: string;
  readonly pools: readonly { readonly x: number; readonly y: number; readonly visibleFromTick: number }[];
  readonly resolveTick: number;
}

/** The next falling crystal wave, the last tick a wave may fall, and whether the next wave is the single one. */
interface CrystalWaveSchedule {
  nextTick: number;
  readonly endTick: number;
  single: boolean;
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

function tileGraphic(spotAnimId: number, x: number, y: number, delayCycles = 0, height = 0): EncounterGraphicCue {
  return { spotAnimId, target: { kind: 'tile', position: [x, y] }, delayCycles, height };
}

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

/** A phase id as the `Start Phase` choices and the phase chips write it (`OLM_PHASE_CHOICES`). */
function parseOlmPhase(value: unknown): OlmPhase | null {
  if (value === '1') return 1;
  if (value === '2') return 2;
  if (value === '3') return 3;
  if (value === 'head') return 'head';
  return null;
}

function parseStartPhase(value: unknown): OlmPhase {
  return parseOlmPhase(value) ?? 1;
}

function parseSidePreference(value: unknown): OlmSidePreference {
  if (value === 'west' || value === 'random') return value;
  return 'east';
}

function tileKey(x: number, y: number): string {
  return `${x},${y}`;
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
  private specialIndex = 0;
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
  /** Auto-Heal turns hits into healing on ticks `[start, end]` (cast + 1 through cast + 16). */
  private leftClawAutoHealStartTick = Number.NEGATIVE_INFINITY;
  private leftClawAutoHealEndTick = Number.NEGATIVE_INFINITY;
  /** Melee damage taken by the Left Claw since the last NULL/SPECIAL step. */
  private leftClawWindowDamage = 0;
  /** True once Left Claw has retracted into its gripping stance (`7363`/`7364` -> `7365`) after Mage Hand falls. */
  private leftClawGripping = false;
  private leftClawAnim: PartAnimState = createPartAnim(OLM_SEQS.leftClaw.idle);

  private rightClawState: 'active' | 'crippled' | 'defeated' | 'hidden' = 'active';
  private rightClawCrippleTicks = 0;
  private rightClawAnim: PartAnimState = createPartAnim(OLM_SEQS.rightClaw.idle);

  /** Hits the head took outside the head phase, each healed back in full on the tick after it landed. */
  private pendingHeadHeals: { readonly tick: number; readonly amount: number }[] = [];

  // Cooldowns & timed debuffs
  private phaseHeadAttackCount = 0;
  private phaseSpecialCooldown = 0;
  private prayerSphereCooldown = 0;
  private lifeSiphonCooldown = 0;
  private playerFrozenUntilTick = Number.NEGATIVE_INFINITY;

  // Active hazards
  private nextHazardId = 1;
  private pendingSpheres: PendingPrayerSphere[] = [];
  private pendingHazardDamage: PendingHazardDamage[] = [];
  /** Spheres requested by the practice trigger, launched in the next NPC band. */
  private queuedDebugSpheres: PrayerSphereType[] = [];
  private crystalBursts: CrystalBurstState[] = [];
  private lightningBolts: LightningBoltState[] = [];
  private portals: PortalState[] = [];
  private fallingCrystals: FallingCrystalState[] = [];
  private crystalWaves: CrystalWaveSchedule | null = null;
  private lifeSiphons: LifeSiphonState[] = [];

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
    this.specialIndex = 0;
    this.shiftedAuto = false;
    this.headActionTimer = this.phase === 1 ? OLM_P1_FIRST_ACTION_TICKS : OLM_ACTION_INTERVAL_TICKS;
    this.leftSideHit = false;
    this.rightSideHit = false;
  }

  private resetClawTimers(): void {
    this.leftClawClenchTicks = 0;
    this.leftClawCrippleTicks = 0;
    this.endLeftClawAutoHeal();
    this.leftClawWindowDamage = 0;
    this.leftClawGripping = false;
    this.rightClawCrippleTicks = 0;
  }

  /** Delay (`3` or `4` ticks) from last claw death to Olm's next 2-tick heartbeat >= death + 3. */
  private transitionFallDelay(): number {
    return this.headActionTimer % 2 === 1 ? OLM_MIN_FALL_DELAY_TICKS : OLM_MIN_FALL_DELAY_TICKS + 1;
  }

  /** True once Mage Hand is down (defeated or P3-crippled) and its 3-tick fall animation (`7352`) has completed. */
  private hasRightClawFallen(): boolean {
    return this.rightClawState !== 'active' && this.rightClawAnim.returnTick === null;
  }

  /** True while Left Claw is still up (open or clenched) and has not yet retracted into its gripping stance. */
  private canLeftClawStartGripping(): boolean {
    return !this.leftClawGripping && (this.leftClawState === 'active' || this.leftClawState === 'clenched');
  }

  /** Retract Left Claw into its gripping stance (`7363` open / `7364` clenched -> `7365`), lifting any active clench. */
  private enterLeftClawGripping(ctx: EncounterContext): void {
    const wasClenched = this.leftClawState === 'clenched';
    if (wasClenched) {
      this.leftClawState = 'active';
      this.liftLeftClawAttackBlock(ctx);
      this.leftClawClenchTicks = 0;
    }
    this.leftClawWindowDamage = 0;
    this.leftClawGripping = true;
    const seqId = wasClenched ? OLM_SEQS.leftClaw.crippleFromClench : OLM_SEQS.leftClaw.crippleFromOpen;
    this.setPartOneShotAnim(this.leftClawAnim, seqId, ctx.tick, 3, OLM_SEQS.leftClaw.crippledIdle);
  }

  private endLeftClawAutoHeal(): void {
    this.leftClawAutoHealStartTick = Number.NEGATIVE_INFINITY;
    this.leftClawAutoHealEndTick = Number.NEGATIVE_INFINITY;
  }

  private isLeftClawAutoHealing(tick: number): boolean {
    return tick >= this.leftClawAutoHealStartTick && tick <= this.leftClawAutoHealEndTick;
  }

  private initPartStatesForPhase(tick: number, mageHandDead: boolean): void {
    const empowered = this.isEmpowered();
    this.resetClawTimers();
    this.headState = 'active';
    this.headAnim = createPartAnim(olmHeadIdleSeq('MIDDLE', empowered), tick);

    if (this.phase === 'head') {
      this.leftClawState = 'defeated';
      this.rightClawState = 'defeated';
      this.leftClawAnim = createPartAnim(OLM_SEQS.leftClaw.hidden, tick);
      this.rightClawAnim = createPartAnim(OLM_SEQS.rightClaw.hidden, tick);
      this.startHeadPhaseCrystalWaves(tick, true);
    } else {
      this.rightClawState = mageHandDead ? 'defeated' : 'active';
      this.rightClawAnim = createPartAnim(mageHandDead ? OLM_SEQS.rightClaw.hidden : OLM_SEQS.rightClaw.idle, tick);
      this.leftClawState = 'active';
      this.leftClawGripping = mageHandDead;
      this.leftClawAnim = createPartAnim(this.leftClawIdleSeq(), tick);
    }
  }

  private initializeFreshState(tick: number): void {
    this.phase = this.startPhaseOption;
    this.side = this.chooseSide();
    this.resetCycleState();
    this.lastAutoStyle = this.random() < 0.5 ? 'magic' : 'range';

    this.transitionTicks = 0;
    this.risingTicks = 0;
    this.isComplete = false;

    this.resetCooldowns();
    this.clearAllHazardState();
    this.initPartStatesForPhase(tick, this.startWithMageHandDead);
  }

  private resetCooldowns(): void {
    this.phaseHeadAttackCount = 0;
    this.phaseSpecialCooldown = 0;
    this.prayerSphereCooldown = 0;
    this.lifeSiphonCooldown = 0;
    this.playerFrozenUntilTick = Number.NEGATIVE_INFINITY;
  }

  private clearAllHazardState(): void {
    this.pendingSpheres = [];
    this.pendingHazardDamage = [];
    this.queuedDebugSpheres = [];
    this.pendingHeadHeals = [];
    this.crystalBursts = [];
    this.lightningBolts = [];
    this.portals = [];
    this.fallingCrystals = [];
    this.crystalWaves = null;
    this.lifeSiphons = [];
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
      if (this.isLeftClawAutoHealing(tick)) {
        return { kind: 'heal', amount: Math.abs(damage) };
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
      !this.isLeftClawAutoHealing(info.tick) &&
      info.attackType === 'melee' &&
      (this.phase === 1 || this.phase === 2) &&
      this.rightClawState === 'active' &&
      info.hpAfter > 0
    ) {
      // Accumulate melee damage since the last NULL/SPECIAL step; checked and reset on NULL / SPECIAL.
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
    } else if (
      info.targetId === OLM_LEFT_CLAW_ACTOR_ID &&
      this.leftClawState === 'active' &&
      !this.isLeftClawAutoHealing(info.tick)
    ) {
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
   * Lightning, falling crystals and Life Siphon also judge the start-of-tick tile (recordings: a step
   * onto or off the hazard tile on the deciding tick does not change the outcome).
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

    // Step claw clench / auto-heal / cripple timers.
    this.stepClawTimers(ctx);
    this.stepPendingSpheres(ctx, player, visuals);
    this.stepPendingHazardDamage(ctx, damages);

    // Decrement special replacement cooldowns.
    if (this.phaseSpecialCooldown > 0) this.phaseSpecialCooldown--;
    if (this.prayerSphereCooldown > 0) this.prayerSphereCooldown--;
    if (this.lifeSiphonCooldown > 0) this.lifeSiphonCooldown--;

    // Snapshot bursts that existed entering Band 3 so any newly created by Olm this tick wait for next tick.
    const preActionBursts = new Set(this.crystalBursts);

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
      // Every 2-tick heartbeat, once Mage Hand has finished falling, retract Melee Hand into its
      // gripping stance (7363 from open, 7364 from clenched). When this lands on NULL or SPECIAL,
      // that claw step is suppressed (specialIndex does not advance) and NULL/SPECIAL swap (+8t).
      let enteredGripping = false;
      if (this.headActionTimer % 2 === 0 && this.hasRightClawFallen() && this.canLeftClawStartGripping()) {
        this.enterLeftClawGripping(ctx);
        enteredGripping = true;
      }
      if (this.headActionTimer <= 0) {
        this.headActionTimer = OLM_ACTION_INTERVAL_TICKS;
        const step = this.cycleStep;
        const gripShiftedClawStep =
          enteredGripping && (step === OLM_CYCLE_STEP.NULL || step === OLM_CYCLE_STEP.SPECIAL);
        // Entering gripping on NULL/SPECIAL keeps Head autos on cadence (+4t) but stalls specials
        // by 2 actions (+8t): SPECIAL -> AUTO_2 -> SPECIAL, NULL -> AUTO_1 -> NULL.
        this.cycleStep = gripShiftedClawStep
          ? step === OLM_CYCLE_STEP.SPECIAL
            ? OLM_CYCLE_STEP.AUTO_2
            : OLM_CYCLE_STEP.AUTO_1
          : (((step + 1) % 4) as OlmCycleStep);
        if (step === OLM_CYCLE_STEP.NULL || step === OLM_CYCLE_STEP.SPECIAL) {
          this.clenchLeftClawIfDue(ctx);
        }
        // "Olm Attacks" off keeps the cycle and claw mechanics running but holds the head still.
        if (mechanics.olmAttacks !== false) {
          this.performFourTickAction(ctx, mechanics, visuals, step, gripShiftedClawStep);
        }
      }
    }

    this.launchQueuedDebugSpheres(ctx, mechanics, player, visuals);

    // Every hazard below judges the tile the player started the tick on, before this tick's shoves
    // and teleports and before Band 4 movement (so a teleport also discards the stale walk target).
    const startPos = this.livePlayerPos(ctx);
    this.stepCrystalWaves(ctx, mechanics, startPos, visuals);
    this.stepFallingCrystals(ctx, startPos, damages, visuals);
    this.stepLightningBolts(ctx, startPos, damages, visuals);
    this.stepLifeSiphons(ctx, startPos, damages, visuals);
    this.stepCrystalBursts(ctx, startPos, damages, preActionBursts);
    this.stepPortals(ctx, startPos, visuals);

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
    const visuals = createVisualBatch();
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);

    switch (cmd.type) {
      // The hazards alone: the claw animation belongs to a real cast (`executeClawSpecial`), so a
      // trigger while the claw is down or hidden does not animate it.
      case 'trigger-crystal-burst': {
        this.spawnCrystalBurst(ctx.playerPos);
        return { gameEvents: [] };
      }
      case 'trigger-lightning': {
        this.spawnLightningWave(ctx.tick, visuals);
        return { gameEvents: this.buildVisualEvents(visuals) };
      }
      case 'trigger-portal': {
        this.spawnTeleportPortal(ctx.playerPos, ctx.tick);
        return { gameEvents: [] };
      }
      case 'trigger-prayer-sphere': {
        // Launched through the normal sphere path in the next NPC band, which owns the prayer sap
        // and chat message.
        this.queuedDebugSpheres.push(cmd.sphere);
        return { gameEvents: [] };
      }
      case 'trigger-life-siphon': {
        if (head) {
          this.startLifeSiphon(ctx.tick, visuals);
        }
        return { gameEvents: this.buildVisualEvents(visuals) };
      }
      case 'jump-phase': {
        this.jumpToPhase(cmd.phase, ctx);
        return { gameEvents: [] };
      }
      default:
        return undefined;
    }
  }

  private buildVisualEvents(visuals: VisualBatch): NonNullable<EncounterCommandResult['gameEvents']> {
    if (visuals.graphics.length === 0 && visuals.projectiles.length === 0 && visuals.animations.length === 0) {
      return [];
    }
    return [encounterVisual(visuals)];
  }

  /**
   * Practice: a phase chip (`bossHpPresets`) rebuilds its phase on the current wall, then sets the fresh
   * head to the chip's HP. The head is full in every phase before the Head Phase, so the chips name
   * their phase; a preset without one (none is offered) stays the plain HP set the engine applied.
   */
  enterBossHpPhase(
    hp: number,
    ctx: Pick<EncounterContext, 'tick' | 'world' | 'spawnNpc' | 'despawnNpc'>,
    phase?: string,
  ): void {
    const target = parseOlmPhase(phase);
    if (target === null) return;
    this.jumpToPhase(target, ctx);
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
    // `hp` is already the applied value (1..max) of the head this replaced.
    if (head) head.vitals.hp = Math.min(head.vitals.maxHp, hp);
  }

  /**
   * Rebuilds `targetPhase` from scratch on the current wall, whatever was in progress (a transition
   * included): the wall the player chose stays put, and none of its tiles become unwalkable.
   */
  private jumpToPhase(
    targetPhase: OlmPhase,
    ctx: Pick<EncounterContext, 'tick' | 'world' | 'spawnNpc' | 'despawnNpc'>,
  ): void {
    this.clearAllHazardState();
    this.resetCooldowns();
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
    suppressClawSpecial: boolean,
  ): void {
    const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
    const player = ctx.world.getPlayer();
    if (!head || !head.alive || !player || !player.alive) return;

    const visible = isInOlmFov(this.headDirection, this.side, ctx.playerPos);
    const s = lateralOffset(this.side, ctx.playerPos[1]);
    const empowered = this.isEmpowered();
    const leftHit = this.leftSideHit;
    const rightHit = this.rightSideHit;

    const specialList = this.isEmpowered() ? P3_SPECIALS : P1_P2_SPECIALS;
    let specToFire: OlmClawSpecial | null = null;
    if (step === OLM_CYCLE_STEP.SPECIAL && !suppressClawSpecial) {
      specToFire = specialList[this.specialIndex % specialList.length];
      // Every SPECIAL step advances the rotation, skipped ones included, except while the Left Claw is
      // clenched (checked just before this step, so a clench starting now counts): the rotation pauses
      // and the same special comes next (recordings: 449/460 pairs advance; clenches cut short by the
      // Mage Hand's death repeat it, `NGECvgVC`, `LN8ExE`).
      if (this.leftClawState !== 'clenched') {
        this.specialIndex = (this.specialIndex + 1) % specialList.length;
      }
    }

    // Case A: Player outside current LOS -> turn toward player (no attack / no special).
    // Turning on AUTO_1 or AUTO_2 sets shiftedAuto = true for catchup on the following NULL / SPECIAL slot.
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
    const isShiftedSpecial = step === OLM_CYCLE_STEP.SPECIAL && this.shiftedAuto;
    const isAuto =
      step === OLM_CYCLE_STEP.AUTO_1 ||
      step === OLM_CYCLE_STEP.AUTO_2 ||
      (step === OLM_CYCLE_STEP.NULL && this.shiftedAuto) ||
      isShiftedSpecial;
    this.shiftedAuto = false;

    if (isAuto) {
      // Preserve pending claw hits across auto slots so a subsequent NULL/SPECIAL turn check can react.
      this.setPartOneShotAnim(
        this.headAnim,
        olmHeadAttackSeq(this.headDirection, empowered),
        ctx.tick,
        2,
        olmHeadIdleSeq(this.headDirection, empowered),
      );
      this.performHeadAttack(head, player, ctx, mechanics, visuals);
      if (
        isShiftedSpecial &&
        specToFire !== null &&
        mechanics.olmSpecials !== false &&
        this.phase !== 'head' &&
        this.canLeftClawPerformSpecials(ctx)
      ) {
        this.executeClawSpecial(specToFire, ctx, visuals);
      }
      return;
    }

    // Non-auto visible slot (unshifted NULL or SPECIAL): fire Left Claw special first if scheduled,
    // then apply free-slot claw-hit turning (from MIDDLE or center s = 0) and the return to MIDDLE
    // from a side when standing near the centre without a fresh hit on that side's claw (every phase).
    this.leftSideHit = false;
    this.rightSideHit = false;

    if (
      step === OLM_CYCLE_STEP.SPECIAL &&
      specToFire !== null &&
      mechanics.olmSpecials !== false &&
      this.phase !== 'head' &&
      this.canLeftClawPerformSpecials(ctx)
    ) {
      this.executeClawSpecial(specToFire, ctx, visuals);
    }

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

  private canLeftClawPerformSpecials(ctx: EncounterContext): boolean {
    return (
      this.leftClawState === 'active' &&
      this.transitionTicks <= 0 &&
      !this.isComplete &&
      ctx.world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)?.alive === true
    );
  }

  private leftClawIdleSeq(): number {
    return this.leftClawGripping ? OLM_SEQS.leftClaw.crippledIdle : OLM_SEQS.leftClaw.idle;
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
   * 2. Roll 1/3 (P1/P2) or 1/2 (P3/Head) for the special pool:
   *    - Elemental phase attacks (shared 20t cooldown + 3-attack phase-start elemental lockout);
   *      until elemental phases land, an eligible elemental slot consumes the shared 20t cooldown
   *      and falls back to a standard auto without rolling a Prayer Sphere.
   *    - Head Phase Life Siphon (independent 80t cooldown, not gated by the shared elemental CD).
   * 3. On a failed special roll or when no special is eligible, roll 1/12 for a Prayer Sphere
   *    (subject to its own 20t cooldown), otherwise fire a standard Magic/Ranged auto.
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
    const elementalReady =
      (this.phase === 'head' || phaseAttackIndex >= OLM_PHASE_SPECIAL_START_LOCKOUT_ATTACKS) &&
      this.phaseSpecialCooldown === 0;
    // The Specials toggle removes Life Siphon only; Prayer Spheres and the elemental fallback stay.
    const lifeSiphonReady = this.phase === 'head' && this.lifeSiphonCooldown === 0 && mechanics.olmSpecials !== false;

    if ((elementalReady || lifeSiphonReady) && this.random() < specialChance) {
      if (lifeSiphonReady && !elementalReady) {
        this.fireLifeSiphon(ctx, visuals);
        return;
      }
      if (lifeSiphonReady && elementalReady) {
        if (this.random() < 1 / 3) {
          this.fireLifeSiphon(ctx, visuals);
          return;
        }
      }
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

  private executeClawSpecial(special: OlmClawSpecial, ctx: EncounterContext, visuals: VisualBatch): void {
    const solo = this.leftClawGripping;
    const seqs = OLM_SEQS.leftClaw;
    const playSpecial = (pairedSeqId: number, soloSeqId: number, durationTicks: number): void =>
      this.setPartOneShotAnim(
        this.leftClawAnim,
        solo ? soloSeqId : pairedSeqId,
        ctx.tick,
        durationTicks,
        this.leftClawIdleSeq(),
      );

    switch (special) {
      case OLM_CLAW_SPECIAL.CRYSTAL_BURST:
        playSpecial(seqs.crystalBurstSpec, seqs.crystalBurstSoloSpec, 3);
        this.spawnCrystalBurst(ctx.playerPos);
        break;
      case OLM_CLAW_SPECIAL.LIGHTNING:
        playSpecial(seqs.lightningSpec, seqs.lightningSoloSpec, 3);
        this.spawnLightningWave(ctx.tick, visuals);
        break;
      case OLM_CLAW_SPECIAL.TELEPORT_PORTALS:
        playSpecial(seqs.portalsSpec, seqs.portalsSoloSpec, 3);
        this.spawnTeleportPortal(ctx.playerPos, ctx.tick);
        emitGameMessage(
          ctx.tickEvents,
          'The Great Olm had no one to pair you with! The magical power will enact soon...',
        );
        break;
      case OLM_CLAW_SPECIAL.LEFT_HAND_HEAL:
        // Silent; a hit landing on the cast tick still damages (recordings: 43 casts).
        playSpecial(seqs.autoHealSpec, seqs.autoHealSoloSpec, OLM_AUTO_HEAL_DURATION_TICKS);
        this.leftClawAutoHealStartTick = ctx.tick + 1;
        this.leftClawAutoHealEndTick = ctx.tick + OLM_AUTO_HEAL_DURATION_TICKS;
        break;
    }

    ctx.tickEvents.emit({
      type: OLM_CLAW_SPECIAL_EVENT,
      special,
      position: [...OLM_NPC_SPAWNS[this.side].leftClaw],
    });
  }

  private spawnCrystalBurst(playerPos: Coordinate): void {
    this.crystalBursts.push({ x: playerPos[0], y: playerPos[1], ticksRemaining: 4, erupted: false });
  }

  /**
   * Four bolts in distinct columns, each heading north or south at random (recordings: solo waves
   * split 2/2, 3/1, 1/3 and 4/0). A southbound bolt starts on its column's northernmost floor row, a
   * northbound one on `y = minY`. Each bolt's graphic is re-sent on its tile every tick (`stepLightningBolts`).
   */
  private spawnLightningWave(tick: number, visuals: VisualBatch): void {
    const columns: number[] = [];
    for (let x = OLM_ARENA_RECT.minX; x <= OLM_ARENA_RECT.maxX; x++) {
      columns.push(x);
    }
    this.shuffleInPlace(columns);
    for (const x of columns.slice(0, 4)) {
      const dy = this.random() < 0.5 ? 1 : -1;
      const northStartY = isOlmMainFloorTile(x, OLM_ARENA_RECT.maxY) ? OLM_ARENA_RECT.maxY : OLM_ARENA_RECT.maxY - 1;
      const y = dy === 1 ? OLM_ARENA_RECT.minY : northStartY;
      this.lightningBolts.push({ id: `bolt-${this.nextHazardId++}`, x, y, dy, spawnTick: tick });
      visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.lightning, x, y));
    }
  }

  /** Solo: one portal on any floor tile but the player's. */
  private spawnTeleportPortal(playerPos: Coordinate, tick: number): void {
    const tile = this.pickRandomWalkableTile(
      (candidate) => candidate[0] !== playerPos[0] || candidate[1] !== playerPos[1],
    );
    if (tile) {
      this.portals.push({ id: `portal-${this.nextHazardId++}`, x: tile[0], y: tile[1], castTick: tick });
    }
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

  private fireLifeSiphon(ctx: EncounterContext, visuals: VisualBatch): void {
    this.lifeSiphonCooldown = OLM_LIFE_SIPHON_COOLDOWN_TICKS;
    emitGameMessage(ctx.tickEvents, 'The Great Olm prepares to absorb energy from anyone unprotected...');
    this.startLifeSiphon(ctx.tick, visuals);
  }

  /**
   * Two pools on distinct random floor tiles (recordings: 1–11 tiles from the player), each shown once
   * its projectile lands (its graphic sent at the cast, delayed to the landing); both resolve at cast + 8
   * (`stepLifeSiphons`).
   */
  private startLifeSiphon(tick: number, visuals: VisualBatch): void {
    const mouth = olmMouthTile(this.side, this.headDirection);
    const pools = this.pickDistinctWalkableTiles(2).map((tile) => {
      const endDelayCycles =
        OLM_LIFE_SIPHON_BASE_END_CYCLES + OLM_LIFE_SIPHON_CYCLES_PER_TILE * chebyshevDistance(mouth, tile);
      this.pushHeadProjectile(visuals, OLM_SPOTANIMS.healSpit, { kind: 'tile', position: [...tile] }, endDelayCycles);
      visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.lifeSiphonPool, tile[0], tile[1], endDelayCycles));
      return { x: tile[0], y: tile[1], visibleFromTick: tick + Math.ceil(endDelayCycles / CYCLES_PER_TICK) };
    });
    this.lifeSiphons.push({
      id: `siphon-${this.nextHazardId++}`,
      pools,
      resolveTick: tick + OLM_LIFE_SIPHON_RESOLVE_TICKS,
    });
  }

  /**
   * The crystal drops from above a neighbouring tile with its shadow (`1447`, 120 cycles, as long as
   * the fall) sent once on the target (4,376/4,376 recorded crystals).
   */
  private spawnFallingCrystal(tile: Coordinate, tick: number, visuals: VisualBatch): void {
    const hazardSeq = this.nextHazardId++;
    this.fallingCrystals.push({
      id: `fall-${hazardSeq}`,
      x: tile[0],
      y: tile[1],
      landTick: tick + OLM_FALLING_CRYSTAL_LAND_TICKS,
    });
    const [sourceX, sourceY] = fallingCrystalSourceTile(tile, hazardSeq);
    visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.crystalShadow, tile[0], tile[1]));
    visuals.projectiles.push({
      spotAnimId: OLM_SPOTANIMS.fallingCrystal,
      sourcePosition: [sourceX + 0.5, sourceY + 0.5],
      target: { kind: 'tile', position: [...tile] },
      startDelayCycles: 0,
      endDelayCycles: 4 * CYCLES_PER_TICK,
      slope: 10,
      startOffset: 64,
      startHeight: 1000,
      endHeight: 0,
    });
  }

  /**
   * Run on Olm's fixed 8-tick non-auto steps (`NULL` / `SPECIAL`): clenches if melee damage taken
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
      this.leftClawGripping = false;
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
        this.leftClawGripping = false;
        this.endLeftClawAutoHeal();
        this.setPartOneShotAnim(this.leftClawAnim, OLM_SEQS.leftClaw.fall, tick, 3, OLM_SEQS.leftClaw.hidden);
        ctx.despawnNpc(OLM_LEFT_CLAW_ACTOR_ID);
      } else {
        if (this.rightClawState === 'defeated') return;
        this.rightClawState = 'defeated';
        this.setPartOneShotAnim(this.rightClawAnim, OLM_SEQS.rightClaw.fall, tick, 3, OLM_SEQS.rightClaw.hidden);
        ctx.despawnNpc(OLM_RIGHT_CLAW_ACTOR_ID);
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
        this.leftClawGripping = false;
        this.endLeftClawAutoHeal();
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
      }
    }
  }

  /**
   * P1/P2 last claw death: Olm stops acting, the head falls on the next 2-tick heartbeat
   * `>= death + 3` (`3` or `4` ticks; 21/21 across RSProx + outside.wiki) and rises on the other
   * wall {@link OLM_FALL_TO_RISE_TICKS} later (`completeNpcBand` counts down).
   */
  private beginPhaseTransition(ctx: EncounterContext): void {
    this.transitionTicks = this.transitionFallDelay() + OLM_FALL_TO_RISE_TICKS;
    this.leftClawGripping = false;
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
    // Waves from fall + 6 through the rise (fall + 34): 15 waves (recordings: 22/22 transitions).
    // `fall + 6` has opposite mod-4 parity from `fall`, so a `2 mod 4` fall opens single (1) and `0 mod 4` opens triple (3).
    const fallDelay = this.transitionFallDelay();
    this.crystalWaves = {
      nextTick: ctx.tick + OLM_TRANSITION_CRYSTALS_AFTER_FALL_TICKS,
      endTick: ctx.tick + OLM_FALL_TO_RISE_TICKS,
      single: (((this.headActionTimer - fallDelay) % 4) + 4) % 4 === 2,
    };
  }

  /** Head Phase waves run until victory; direct practice starts open single, P3->Head follows the 2-tick heartbeat. */
  private startHeadPhaseCrystalWaves(firstWaveTick: number, single: boolean): void {
    this.crystalWaves = { nextTick: firstWaveTick, endTick: Number.POSITIVE_INFINITY, single };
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
    this.lifeSiphonCooldown = 0;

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
    const delay = this.headActionTimer % 2 === 1 ? 1 : 2;
    const single = (((this.headActionTimer - delay) % 4) + 4) % 4 === 0;
    this.startHeadPhaseCrystalWaves(ctx.tick + delay, single);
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
    this.pendingHazardDamage = [];
    this.queuedDebugSpheres = [];
    this.pendingHeadHeals = [];
    this.lifeSiphons = [];
  }

  /**
   * Sphere impacts. At impact the matching protection prayer blocks the sphere outright; otherwise it
   * deals floor(HP / 2) typeless, judged on the HP the player has at impact before that tick's queued
   * hits, with the hitsplat one tick after the impact graphic.
   */
  private stepPendingSpheres(ctx: EncounterContext, player: PlayerActor, visuals: VisualBatch): void {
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
        this.pendingHazardDamage.push({
          tick: ctx.tick + 1,
          damage: Math.floor(player.vitals.hp / 2),
          source: 'OlmPrayerSphere',
        });
      }
    }
    this.pendingSpheres = remaining;
  }

  private stepPendingHazardDamage(ctx: EncounterContext, damages: EnvironmentalDamage[]): void {
    const waiting: PendingHazardDamage[] = [];
    for (const entry of this.pendingHazardDamage) {
      if (ctx.tick < entry.tick) {
        waiting.push(entry);
        continue;
      }
      damages.push({ baseDamage: entry.damage, attackType: 'typeless', source: entry.source });
    }
    this.pendingHazardDamage = waiting;
  }

  /**
   * Falling crystal waves every 2 ticks while a window is open, alternating 1 crystal on the player's
   * start-of-tick tile (`0 mod 4` action beats) and 3 on distinct random floor tiles (`2 mod 4`
   * half-beats; 24/24 across RSProx + outside.wiki, 41/41 single crystals on the solo player's tile).
   * The schedule keeps running while the toggles are off, so turning them back on keeps the cadence.
   */
  private stepCrystalWaves(
    ctx: EncounterContext,
    mechanics: Partial<MechanicsConfig>,
    startPos: Coordinate,
    visuals: VisualBatch,
  ): void {
    const waves = this.crystalWaves;
    if (!waves || ctx.tick < waves.nextTick) return;
    if (ctx.tick > waves.endTick) {
      this.crystalWaves = null;
      return;
    }
    const single = waves.single;
    waves.nextTick = ctx.tick + OLM_CRYSTAL_WAVE_INTERVAL_TICKS;
    waves.single = !single;
    if (mechanics.olmAttacks === false || mechanics.olmSpecials === false) return;
    const tiles = single
      ? [[...startPos] as Coordinate]
      : this.pickDistinctWalkableTiles(OLM_CRYSTAL_WAVE_RANDOM_COUNT);
    for (const tile of tiles) this.spawnFallingCrystal(tile, ctx.tick, visuals);
  }

  private stepCrystalBursts(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    eligible: ReadonlySet<CrystalBurstState>,
  ): void {
    const remaining: CrystalBurstState[] = [];
    for (const burst of this.crystalBursts) {
      if (!eligible.has(burst)) {
        remaining.push(burst);
        continue;
      }
      if (burst.erupted) {
        continue;
      }
      burst.ticksRemaining--;
      if (burst.ticksRemaining <= 0) {
        // The large crystals (LOC 30034) show for this tick; the eruption has no graphic of its own.
        burst.erupted = true;
        ctx.tickEvents.emit({ type: OLM_CRYSTAL_BURST_EVENT, position: [burst.x, burst.y] });
        if (startPos[0] === burst.x && startPos[1] === burst.y) {
          damages.push({
            baseDamage: this.randomInt(OLM_CRYSTAL_BURST_MIN_DAMAGE, OLM_CRYSTAL_BURST_MAX_DAMAGE),
            attackType: 'typeless',
            source: 'OlmCrystalBurst',
          });
          this.shovePlayerOffTile(ctx);
          emitGameMessage(ctx.tickEvents, 'The crystal beneath your feet grows rapidly and shunts you to the side.');
        }
      }
      remaining.push(burst);
    }
    this.crystalBursts = remaining;
  }

  /**
   * A bolt keeps travelling after a hit (recordings). Its graphic (`1356`, 45 cycles) is sent anew on
   * each tile it moves to, so the last one fades out behind it (13,090 recorded, one per bolt per tick).
   */
  private stepLightningBolts(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const remaining: LightningBoltState[] = [];
    for (const bolt of this.lightningBolts) {
      if (ctx.tick > bolt.spawnTick) {
        const nextY = bolt.y + bolt.dy;
        if (nextY < OLM_ARENA_RECT.minY || nextY > OLM_ARENA_RECT.maxY || !isOlmMainFloorTile(bolt.x, nextY)) {
          continue;
        }
        bolt.y = nextY;
        visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.lightning, bolt.x, bolt.y));
      }
      remaining.push(bolt);

      if (startPos[0] !== bolt.x || startPos[1] !== bolt.y) continue;
      damages.push({
        baseDamage: this.randomInt(OLM_LIGHTNING_MIN_DAMAGE, olmLightningMaxHit(this.phase)),
        attackType: 'typeless',
        source: 'OlmLightning',
        disablesProtectionPrayersForTicks: OLM_LIGHTNING_PRAYER_LOCKOUT_TICKS,
      });
      const unbindTick = ctx.tick + olmLightningBindTicks(this.phase);
      ctx.bindPlayerMovementUntil(unbindTick);
      this.playerFrozenUntilTick = Math.max(this.playerFrozenUntilTick, unbindTick);
      emitGameMessage(ctx.tickEvents, "You've been electrocuted to the spot!", '#ef4444');
    }
    this.lightningBolts = remaining;
  }

  /**
   * Solo portal: the portal graphic (1359, 67 cycles) plays on the player every 2 ticks from the cast
   * through the teleport, and on the portal's tile every 2 ticks from cast + 2 (recordings: 18/19
   * casts, e.g. `cEhyuva1@2905`; the other ended early); the tile has no lasting effect. At cast + 8 a
   * player not already on the portal is moved onto it, and deterministic damage (`5 * d` in P1/P2,
   * `floor(5.4 * d)` in empowered P3; 207/207 RuneLogs warps, uncapped at 50) lands a tick later.
   * Olm does not heal from it (recordings: 19 casts).
   */
  private stepPortals(ctx: EncounterContext, startPos: Coordinate, visuals: VisualBatch): void {
    const player = ctx.world.getPlayer();
    const remaining: PortalState[] = [];
    for (const portal of this.portals) {
      const elapsed = ctx.tick - portal.castTick;
      if (elapsed >= 0 && elapsed <= OLM_PORTAL_TELEPORT_TICKS && elapsed % 2 === 0) {
        if (player) {
          visuals.graphics.push({
            spotAnimId: OLM_SPOTANIMS.portalWhite,
            target: { kind: 'attached', actorId: player.id },
            delayCycles: 0,
            height: 0,
          });
        }
        if (elapsed > 0) visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.portalWhite, portal.x, portal.y));
      }
      if (elapsed < OLM_PORTAL_TELEPORT_TICKS) {
        remaining.push(portal);
        continue;
      }
      const d = chebyshevDistance(startPos, [portal.x, portal.y]);
      if (d === 0) {
        emitGameMessage(ctx.tickEvents, 'The teleport attack has no effect!');
        continue;
      }
      ctx.teleportPlayer([portal.x, portal.y], player?.facing ?? 0);
      emitGameMessage(ctx.tickEvents, 'As you had no pairing... you are taken to a random spot.');
      this.pendingHazardDamage.push({
        tick: ctx.tick + 1,
        damage: olmPortalDamage(this.phase, d),
        source: 'OlmPortal',
      });
    }
    this.portals = remaining;
  }

  /** Lands 3 ticks after its wave: 16–25 on the tile, 10–16 on the 8 around it. */
  private stepFallingCrystals(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const remaining: FallingCrystalState[] = [];
    for (const crystal of this.fallingCrystals) {
      if (ctx.tick < crystal.landTick) {
        remaining.push(crystal);
        continue;
      }
      visuals.graphics.push(
        tileGraphic(OLM_SPOTANIMS.fallingCrystalShatter, crystal.x, crystal.y, 0, OLM_FALLING_CRYSTAL_SHATTER_HEIGHT),
      );
      const dx = Math.abs(startPos[0] - crystal.x);
      const dy = Math.abs(startPos[1] - crystal.y);
      if (dx === 0 && dy === 0) {
        damages.push({ baseDamage: this.randomInt(16, 25), attackType: 'typeless', source: 'OlmFallingCrystal' });
      } else if (dx <= 1 && dy <= 1) {
        damages.push({ baseDamage: this.randomInt(10, 16), attackType: 'typeless', source: 'OlmFallingCrystal' });
      }
    }
    this.fallingCrystals = remaining;
  }

  /**
   * A player off both pools at the start of cast + 8 takes `floor(HP / 5) + 1` (provisional fit) and the
   * head heals five times that.
   */
  private stepLifeSiphons(
    ctx: EncounterContext,
    startPos: Coordinate,
    damages: EnvironmentalDamage[],
    visuals: VisualBatch,
  ): void {
    const player = ctx.world.getPlayer();
    const remaining: LifeSiphonState[] = [];
    for (const siphon of this.lifeSiphons) {
      if (ctx.tick < siphon.resolveTick) {
        const elapsed = ctx.tick - (siphon.resolveTick - OLM_LIFE_SIPHON_RESOLVE_TICKS);
        if (OLM_LIFE_SIPHON_POOL_RESEND_TICKS.includes(elapsed)) {
          for (const pool of siphon.pools) {
            visuals.graphics.push(tileGraphic(OLM_SPOTANIMS.lifeSiphonPool, pool.x, pool.y));
          }
        }
        remaining.push(siphon);
        continue;
      }
      if (!player || siphon.pools.some((pool) => pool.x === startPos[0] && pool.y === startPos[1])) continue;
      const damage = Math.floor(player.vitals.hp / 5) + 1;
      damages.push({ baseDamage: damage, attackType: 'typeless', source: 'OlmLifeSiphon' });
      emitGameMessage(ctx.tickEvents, 'Your health is sapped!');
      const head = ctx.world.getNpc(OLM_HEAD_ACTOR_ID);
      if (head?.alive) applyNpcHealing(head, OLM_LIFE_SIPHON_HEAL_MULTIPLIER * damage, ctx.tickEvents);
    }
    this.lifeSiphons = remaining;
  }

  /** Onto a random walkable neighbouring tile (recordings: NE, NE, N, NW, E). */
  private shovePlayerOffTile(ctx: EncounterContext): void {
    const [px, py] = this.livePlayerPos(ctx);
    const walkable = this.getArenaConfig().walkableTiles;
    const targets = NEIGHBOUR_OFFSETS.map(([dx, dy]): Coordinate => [px + dx, py + dy]).filter(([x, y]) =>
      walkable?.has(tileKey(x, y)),
    );
    if (targets.length === 0) return;
    const target = targets[Math.floor(this.random() * targets.length)];
    ctx.pushPlayer(target, { animationId: OLM_CRYSTAL_BURST_SHOVE_SEQ_ID, preserveAttackTarget: true });
  }

  private randomInt(min: number, max: number): number {
    return min + Math.floor(this.random() * (max - min + 1));
  }

  private shuffleInPlace<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }

  private pickRandomWalkableTile(predicate?: (tile: Coordinate) => boolean): Coordinate | null {
    return this.pickDistinctWalkableTiles(1, predicate)[0] ?? null;
  }

  private pickDistinctWalkableTiles(count: number, predicate?: (tile: Coordinate) => boolean): Coordinate[] {
    const candidates: Coordinate[] = [];
    for (let x = OLM_ARENA_RECT.minX; x <= OLM_ARENA_RECT.maxX; x++) {
      for (let y = OLM_ARENA_RECT.minY; y <= OLM_ARENA_RECT.maxY; y++) {
        if (!isOlmMainFloorTile(x, y)) continue;
        const coord: Coordinate = [x, y];
        if (predicate && !predicate(coord)) continue;
        candidates.push(coord);
      }
    }
    return this.shuffleInPlace(candidates).slice(0, count);
  }

  getSnapshot(ctx: EncounterSnapshotContext): GreatOlmSnapshot {
    const state: GreatOlmPublicState = {
      phase: this.phase,
      side: this.side,
      headDirection: this.headDirection,
      cycleStep: this.cycleStep,
      shiftedAuto: this.shiftedAuto,
      specialIndex: this.specialIndex,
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
        autoHealTicks: Math.max(0, this.leftClawAutoHealEndTick - ctx.tick),
        seqId: this.leftClawAnim.seqId,
        seqStartTick: this.leftClawAnim.seqStartTick,
      },
      rightClaw: {
        state: this.rightClawState,
        crippleTicks: this.rightClawCrippleTicks,
        seqId: this.rightClawAnim.seqId,
        seqStartTick: this.rightClawAnim.seqStartTick,
      },
      crystalBursts: this.crystalBursts.map((burst) => ({ ...burst })),
      lightningBolts: this.lightningBolts.map(({ id, x, y, dy }) => ({ id, x, y, dy })),
      portals: this.portals.map(({ id, x, y, castTick }) => ({
        id,
        x,
        y,
        ticksRemaining: castTick + OLM_PORTAL_TELEPORT_TICKS - ctx.tick,
      })),
      fallingCrystals: this.fallingCrystals.map(({ id, x, y, landTick }) => ({
        id,
        x,
        y,
        ticksRemaining: landTick - ctx.tick,
      })),
      lifeSiphons: this.lifeSiphons.flatMap((siphon) =>
        siphon.pools.flatMap((pool, idx) =>
          pool.visibleFromTick <= ctx.tick
            ? [{ id: `${siphon.id}-${idx}`, x: pool.x, y: pool.y, ticksRemaining: siphon.resolveTick - ctx.tick }]
            : [],
        ),
      ),
      playerFrozenTicks: Math.max(0, this.playerFrozenUntilTick - ctx.tick - 1),
    };

    return {
      kind: GREAT_OLM_KIND,
      state,
      visuals: {
        showFovOverlay: ctx.mechanics.olmShowFov === true,
      },
    };
  }
}
