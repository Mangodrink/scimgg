import { z } from 'zod';
import type { NpcActor } from '../../core/actors/NpcActor';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { chooseWeighted } from '../../core/decisionRandom';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshot } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterEngineContext,
  EncounterInput,
  EncounterLocInteraction,
  EncounterLocInteractionTarget,
  EncounterNpcDefeat,
  EncounterTickResult,
  EnvironmentalDamage,
} from '../../core/encounters/types';
import { NpcDefinitionCollection, type NpcDefinitionContext } from '../../core/npcs';
import { mulberry32 } from '../../core/rng';
import { SERGEANT_NAMES, type SergeantName } from '../../npcs/bandos/constants';
import {
  createGraardor,
  type GraardorAttackEvent,
  type GraardorAttackStyle,
  graardorDefinition,
} from '../../npcs/bandos/graardor';
import { createSergeant, type SergeantAttackEvent, sergeantDefinition } from '../../npcs/bandos/sergeants';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { bandosPlaceholderArena } from './arena';
import {
  BANDOS_DEFAULT_LEAD_IN_TICKS,
  BANDOS_KIND,
  BANDOS_LOC_INTERACTIONS,
  BANDOS_MIN_LEAD_IN_TICKS,
  BANDOS_NORMAL_RESPAWN_TICKS,
  BANDOS_PLAYER_START,
  BANDOS_SERGEANT_CYCLE_TICKS,
  BANDOS_VICTORY_DELAY_TICKS,
  GRAARDOR_APPEARANCE_CAPTURED_COUNTS,
  GRAARDOR_APPEARANCE_OFFSETS,
  GRAARDOR_SPAWN,
  type GraardorAppearance,
  SERGEANT_SPAWNS,
} from './constants';
import {
  BANDOS_APPEARANCE_KEY,
  BANDOS_BOSS_ATTACKS_KEY,
  BANDOS_SERGEANTS_KEY,
  buildBandosControls,
  parseBandosAppearance,
} from './controls';
import type { BandosStage } from './snapshot';

export const GRAARDOR_ACTOR_ID = 'bandos-graardor';

const DAMAGE_SOURCE_LABELS: Readonly<Record<'graardor' | SergeantName, string>> = {
  graardor: 'GeneralGraardor',
  strongstack: 'SergeantStrongstack',
  steelwill: 'SergeantSteelwill',
  grimspike: 'SergeantGrimspike',
};

export function sergeantActorId(sergeant: SergeantName): string {
  return `bandos-${sergeant}`;
}

/**
 * Fixed per instance (docs/architecture/encounters.md, Determinism and run setup). Every field is
 * optional; a missing or invalid one takes its default and unknown fields are ignored.
 */
export interface BandosEncounterOptions {
  /** Ticks the respawn preset runs before Graardor appears. */
  readonly leadInTicks: number;
  /** Ticks from Graardor's appearance to the sergeants'. Null draws zero to four from the seed. */
  readonly sergeantSpawnOffsetTicks: number | null;
  /** Policy 2: whether Graardor's steps ignore his sergeants' tiles. Off, they can wedge him. */
  readonly graardorPassesThroughNpcs: boolean;
  /** Fixtures only: the style of Graardor's attacks in order. Past its end the seeded draw applies. */
  readonly graardorStyles: readonly GraardorAttackStyle[];
}

const optionsSchema = z.object({
  leadInTicks: z
    .number()
    .int()
    .min(BANDOS_MIN_LEAD_IN_TICKS)
    .max(BANDOS_NORMAL_RESPAWN_TICKS)
    .optional()
    .catch(undefined),
  sergeantSpawnOffsetTicks: z.number().int().min(0).max(50).optional().catch(undefined),
  graardorPassesThroughNpcs: z.boolean().optional().catch(undefined),
  graardorStyles: z
    .array(z.enum(['melee', 'slam']))
    .max(64)
    .optional()
    .catch(undefined),
});

export function parseBandosOptions(raw: Record<string, unknown> | undefined): BandosEncounterOptions {
  const parsed = optionsSchema.parse(raw ?? {});
  return {
    leadInTicks: parsed.leadInTicks ?? BANDOS_DEFAULT_LEAD_IN_TICKS,
    sergeantSpawnOffsetTicks: parsed.sergeantSpawnOffsetTicks ?? null,
    graardorPassesThroughNpcs: parsed.graardorPassesThroughNpcs ?? true,
    graardorStyles: parsed.graardorStyles ?? [],
  };
}

/** What a run draws once, as it opens: the sergeants' place in their cycle and the random spawn tile. */
interface BandosRunSchedule {
  readonly sergeantSpawnOffsetTicks: number;
  readonly mixedAppearance: GraardorAppearance;
}

const SCHEDULE_STREAM_SALT = 0x5c4ed01e;

/** Drawn from a stream of its own, so the schedule never shifts the NPCs' draws for a seed. */
function drawRunSchedule(encounterSeed: number): BandosRunSchedule {
  const next = mulberry32((encounterSeed ^ SCHEDULE_STREAM_SALT) >>> 0);
  const sergeantSpawnOffsetTicks = Math.floor(next() * BANDOS_SERGEANT_CYCLE_TICKS);
  const mixedAppearance = chooseWeighted(
    (Object.keys(GRAARDOR_APPEARANCE_CAPTURED_COUNTS) as GraardorAppearance[]).map((value) => ({
      value,
      weight: GRAARDOR_APPEARANCE_CAPTURED_COUNTS[value],
    })),
    next(),
  );
  return { sergeantSpawnOffsetTicks, mixedAppearance };
}

/** A replay's seed record: exactly the 32-bit encounter seed, as `getSeeds` writes it. */
const seedsSchema = z.object({ encounterSeed: z.number().int().min(0).max(0xffffffff) }).strict();

/** The attack events of one tick, kept for the tick trace; cleared as the next tick opens. */
export interface BandosTickAttacks {
  readonly boss: readonly GraardorAttackEvent[];
  readonly sergeants: readonly SergeantAttackEvent[];
}

/**
 * Solo, normal-mode General Graardor from an in-room respawn: a cleared room, the boss appearing
 * after a short lead-in, and his three sergeants shortly after him.
 *
 * The encounter owns the spawn schedule, the outcome and the two usable objects. Graardor and the
 * sergeants own their attacks on their own actors (`src/npcs/bandos`). Pursuit, collision, the
 * red-X hold, flinching and the player's route are the shared engine's: nothing here encodes the
 * altar-door lap.
 */
export class BandosEncounter implements Encounter {
  public readonly kind = BANDOS_KIND;

  private readonly options: BandosEncounterOptions;
  private encounterSeed: number;
  private random: () => number;
  private schedule: BandosRunSchedule;
  private appearance: GraardorAppearance | 'mixed' = 'spawn';
  private npcDefinitions: NpcDefinitionCollection;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;
  private stage: BandosStage = 'lead_in';
  private bossAttacksEnabled = true;
  private sergeantsEnabled = true;
  private lastBossAttack: GraardorAttackEvent | null = null;
  private bossAttackCount = 0;
  private tickAttacks: { tick: number; boss: GraardorAttackEvent[]; sergeants: SergeantAttackEvent[] } = {
    tick: -1,
    boss: [],
    sergeants: [],
  };

  readonly runStartMechanicsKeys = [BANDOS_SERGEANTS_KEY, BANDOS_APPEARANCE_KEY] as const;

  constructor(options?: Partial<BandosEncounterOptions>, encounterSeed = Math.floor(Math.random() * 0x100000000)) {
    this.options = { ...parseBandosOptions(undefined), ...options };
    this.encounterSeed = encounterSeed >>> 0;
    this.random = mulberry32(this.encounterSeed);
    this.schedule = drawRunSchedule(this.encounterSeed);
    this.npcDefinitions = this.createNpcDefinitions();
  }

  /** T0: the tick Graardor appears and can first be targeted. */
  get bossSpawnTick(): number {
    return this.options.leadInTicks;
  }

  get sergeantSpawnTick(): number {
    return this.bossSpawnTick + (this.options.sergeantSpawnOffsetTicks ?? this.schedule.sergeantSpawnOffsetTicks);
  }

  /** The tile Graardor is added on: his spawn tile, or one tile off it by the run's setup. */
  get graardorAppearanceTile(): Coordinate {
    const appearance = this.appearance === 'mixed' ? this.schedule.mixedAppearance : this.appearance;
    const [offsetX, offsetY] = GRAARDOR_APPEARANCE_OFFSETS[appearance];
    return [GRAARDOR_SPAWN[0] + offsetX, GRAARDOR_SPAWN[1] + offsetY];
  }

  /** Whether the sergeants appear and where Graardor does are the run's setup, read before the world is built. */
  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>): void {
    this.sergeantsEnabled = mechanics[BANDOS_SERGEANTS_KEY] !== false;
    this.appearance = parseBandosAppearance(mechanics[BANDOS_APPEARANCE_KEY]);
  }

  getDefaultPlayerStart(): Coordinate {
    return [...BANDOS_PLAYER_START];
  }

  getIntroConfig(): null {
    return null;
  }

  /** A cleared room: the respawn preset opens before anything has appeared. */
  createNpcs(_playerStart: Coordinate): NpcActor[] {
    return [];
  }

  reset(seeds?: Record<string, unknown>): void {
    this.encounterSeed = seedsSchema.parse(
      seeds ?? { encounterSeed: Math.floor(Math.random() * 0x100000000) },
    ).encounterSeed;
    this.random = mulberry32(this.encounterSeed);
    this.schedule = drawRunSchedule(this.encounterSeed);
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
    this.stage = 'lead_in';
    this.bossAttacksEnabled = true;
    this.lastBossAttack = null;
    this.bossAttackCount = 0;
    this.tickAttacks = { tick: -1, boss: [], sergeants: [] };
    // The registrations close over this instance's attack sinks and options; rebuilt with the run.
    this.npcDefinitions = this.createNpcDefinitions();
  }

  getSeeds(): { encounterSeed: number } {
    return { encounterSeed: this.encounterSeed };
  }

  getNpcDefinitions(): NpcDefinitionCollection {
    return this.npcDefinitions;
  }

  resolveHazards(_ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    return [];
  }

  prepareNpcBand(ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): void {
    this.bossAttacksEnabled = mechanics[BANDOS_BOSS_ATTACKS_KEY] !== false;
    if (this.tickAttacks.tick !== ctx.tick) this.tickAttacks = { tick: ctx.tick, boss: [], sergeants: [] };
  }

  processNpcTick(actor: NpcActor, ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): EncounterTickResult {
    if (this.stage === 'defeated') return { environmentalDamages: [] };
    return this.npcDefinitions.tick(actor, this.toDefinitionContext(ctx));
  }

  /**
   * The spawn schedule. Actors added here, after every NPC's turn, are in the tick's snapshot and
   * can be clicked, and take their first turn on the next tick (docs/architecture/encounters.md,
   * Spawning and removing actors). So T0 is the tick the boss is first visible and targetable, a
   * click made on seeing him reaches the engine on T1, and his first step is on T1.
   */
  completeNpcBand(ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    if (this.stage === 'defeated') return [];
    const playerId = ctx.world.getPlayer()?.id ?? null;
    if (ctx.tick === this.bossSpawnTick && !ctx.world.getNpc(GRAARDOR_ACTOR_ID)) {
      ctx.spawnNpc(
        createGraardor({
          id: GRAARDOR_ACTOR_ID,
          position: this.graardorAppearanceTile,
          spawnTick: ctx.tick,
          targetId: playerId,
          passThruNpcs: this.options.graardorPassesThroughNpcs,
        }),
      );
      this.stage = 'fight';
    }
    if (this.sergeantsEnabled && ctx.tick === this.sergeantSpawnTick) {
      // In this order every tick: Strongstack, Steelwill, Grimspike take their turns after Graardor.
      // They are added after this tick's NPC turns, so each takes his first turn, and may first
      // attack, on the next tick (policy 6).
      for (const sergeant of SERGEANT_NAMES) {
        const id = sergeantActorId(sergeant);
        if (ctx.world.getNpc(id)) continue;
        ctx.spawnNpc(
          createSergeant({
            sergeant,
            id,
            position: SERGEANT_SPAWNS[sergeant],
            spawnTick: ctx.tick,
            targetId: playerId,
          }),
        );
      }
    }
    return [];
  }

  processPostTick(ctx: EncounterContext, _mechanics: Partial<MechanicsConfig>): EnvironmentalDamage[] {
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    return [];
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, _ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    if (defeat.npcId !== GRAARDOR_ACTOR_ID || this.stage === 'defeated') return;
    // The kill ends the run; the sergeants are left standing, as they are in the room.
    this.stage = 'defeated';
    if (ownership === 'encounter-owned') {
      this.outcome = {
        phase: 'resolving',
        decisiveTick: defeat.tick,
        completionTick: defeat.tick + BANDOS_VICTORY_DELAY_TICKS,
        primaryActorId: defeat.npcId,
        completionActorIds: [defeat.npcId],
      };
    }
  }

  acceptsInput(input: EncounterInput, _ctx: EncounterEngineContext): boolean {
    return input.kind === 'locInteraction' && BANDOS_LOC_INTERACTIONS.some((target) => target.key === input.key);
  }

  getLocInteractionTargets(): readonly EncounterLocInteractionTarget[] {
    return BANDOS_LOC_INTERACTIONS;
  }

  /**
   * Simulator policy 3: neither object does anything mid-fight. Reaching it ends the interaction,
   * and with it the red-X hold; the chat line is the game's stock line for an action with no effect.
   */
  onLocInteraction(_input: EncounterLocInteraction, ctx: EncounterContext): void {
    ctx.tickEvents.emit({
      type: 'game_message',
      kind: 'game',
      segments: [{ text: 'Nothing interesting happens.' }],
    });
  }

  getSnapshot(): EncounterSnapshot {
    const { leadInTicks } = this.options;
    return {
      kind: BANDOS_KIND,
      state: {
        stage: this.stage,
        bossSpawnTick: this.bossSpawnTick,
        sergeantSpawnTick: this.sergeantsEnabled ? this.sergeantSpawnTick : null,
        respawn: {
          normalRespawnTicks: BANDOS_NORMAL_RESPAWN_TICKS,
          leadInTicks,
          skippedTicks: BANDOS_NORMAL_RESPAWN_TICKS - leadInTicks,
        },
        lastBossAttack: this.lastBossAttack
          ? {
              style: this.lastBossAttack.style,
              launchTick: this.lastBossAttack.launchTick,
              impactTick: this.lastBossAttack.impactTick,
            }
          : null,
        bossAttackCount: this.bossAttackCount,
      },
      visuals: {},
    };
  }

  /** The attacks started on `tick`, for the tick trace. Empty for any other tick than the last one run. */
  getTickAttacks(tick: number): BandosTickAttacks {
    return this.tickAttacks.tick === tick ? this.tickAttacks : { boss: [], sergeants: [] };
  }

  getOutcome(): EncounterOutcome {
    return this.outcome;
  }

  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return buildBandosControls().defaultMechanicsConfig;
  }

  /** One label per attacker, so two of them hitting on one tick stay two rows in the damage log. */
  getNpcDamageSourceLabel(sourceId?: string): string {
    const sergeant = SERGEANT_NAMES.find((name) => sergeantActorId(name) === sourceId);
    return sergeant ? DAMAGE_SOURCE_LABELS[sergeant] : DAMAGE_SOURCE_LABELS.graardor;
  }

  getArenaConfig(): ArenaConfig {
    return bandosPlaceholderArena();
  }

  private createNpcDefinitions(): NpcDefinitionCollection {
    const { graardorStyles } = this.options;
    return new NpcDefinitionCollection([
      graardorDefinition.register({
        attacksEnabled: () => this.bossAttacksEnabled,
        forcedStyle: (index) => graardorStyles[index] ?? null,
        onAttackStarted: (event) => {
          this.lastBossAttack = event;
          this.bossAttackCount += 1;
          this.tickAttacks.boss.push(event);
        },
      }),
      sergeantDefinition.register({
        attacksEnabled: () => true,
        onAttackStarted: (event) => {
          this.tickAttacks.sergeants.push(event);
        },
      }),
    ]);
  }

  private toDefinitionContext(ctx: EncounterContext): NpcDefinitionContext {
    return { ...ctx, random: this.random };
  }
}
