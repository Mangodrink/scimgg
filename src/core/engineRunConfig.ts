import { z } from 'zod';
import { encounterReplayVersion } from '../encounters/catalog';
import type { PlayerEquipment } from '../rs/model/PlayerModelLoader';
import type { CombatSupplies } from '../types/encounterLoadout';
import type { Inventory } from '../types/inventory';
import { INVENTORY_SIZE } from '../types/inventory';
import type { PlayerStats } from '../types/playerState';
import type { Coordinate, MechanicsConfig } from '../types/simulation';
import type { EncounterCompletionOwnership } from './encounters/types';
import { MAX_REPLAY_BOOTSTRAP_ATTACK_STYLES, ReplaySafetyError } from './replaySafety';

/**
 * Everything a run cannot re-derive from its own recording.
 *
 * Replay takeover rebuilds a live engine by re-simulating the recorded prefix, because the
 * encounter's state machine (wave schedules, flare/fireball sets, attack-policy cursors, RNG
 * stream positions) exists only inside the `Encounter` and is absent from `SimulationState`.
 * That re-simulation is only sound if every input to the original run is reproduced exactly:
 * anything re-rolled, defaulted, or read from the VIEWER's live settings at takeover silently
 * produces a different fight.
 */
export interface EngineRunBootstrap {
  /**
   * Guards a reconstruction against a bootstrap written by a different engine. Bump it when a
   * field below changes meaning, or when re-simulating recorded inputs would no longer reproduce
   * the recorded state: a recording with any other version then fails the parse and plays back
   * without takeover rather than reconstructing a fight that never happened.
   */
  readonly version: number;
  /**
   * The recorded encounter's `replayVersion` (`encounters/catalog.ts`), the same guard for a change
   * to that one fight. Absent before version 17, and for a kind outside the catalog; either way the
   * recording cannot be taken over.
   */
  readonly encounterVersion?: number;
  /** The tile the run actually started on. Encounters randomize this and it is not in `seeds`. */
  readonly startPosition: Coordinate;
  /**
   * Unboosted levels, as configured. A recorded frame's `stats` carry drained/boosted CURRENT
   * values, so feeding one back into the constructor bakes a mid-fight state in as the baseline.
   */
  readonly baseStats: PlayerStats;
  readonly startHp?: number;
  readonly enableIntro: boolean;
  /** Encounter constructor config (invocations). Dropping it rebuilds a different encounter. */
  readonly encounterConfig?: Record<string, unknown>;
  /** Applied before `applyPrepotEffects`, which reads `autoPrepot` from it. */
  readonly mechanicsConfig: Partial<MechanicsConfig>;
  readonly inventory: Inventory;
  readonly equipment: PlayerEquipment;
  readonly combatSupplies: CombatSupplies;
  readonly attackStylePerCategory: Record<string, number>;
  /** Whether the run start applied Auto-Prepot. Reproduced rather than assumed. */
  readonly prepotApplied: boolean;
  /** Seeds every combat roll for the run. See `SimulationEngine.rollCombat`. */
  readonly combatSeed: number;
}

// Version 11 is the bootstrap of a recording under the retired `zuk` kind (`encounterSeed`), where
// TzKal-Zuk is his own encounter rather than the Inferno's wave 69 (`inferno`, `runSeed`, the run
// setup applied before the world is built). Such a recording is never re-read as an Inferno run: it
// plays back as recorded, without takeover.
// Version 15 floors prayer-boosted levels and sums magic damage in whole steps, so 100 × 1.15 is
// 115 rather than 114 and a recorded max hit can now come out one higher; 14 plays back only.
// Version 16: poison, venom and both immunities share one counter (`core/poison.ts`); 15 plays back only.
// Version 17: each encounter's own replay epoch (`encounterVersion`) joins this one; recoil rings (#9)
// changed shared combat under 16, so 16 plays back only.
// Version 18: recoil lands the tick after the hit, as a queued player hit, and a tail slam recoils; 17
// plays back only.
// Version 19: a Red-X interaction on another NPC no longer holds the NPC the player stands under,
// so an NPC over a player attacking another one now steps off; 18 plays back only.
// Version 20: the elder maul's special lands two ticks after the swing, and the dragon claws' last two
// special hits a tick after the first two, landed hits first; 19 plays back only.
// Version 21: a thrall is a player-owned NPC whose hits are credited to the player, cast by the recorded `castThrall` action; 20 plays back only.
// Version 22: Healing Blade restores from the uncapped roll on the swing tick, and its roll on a
// bee swarm is always the special's maximum. Version 21 plays back only.
// Version 23: Scythe swings can divide their hits among multiple NPCs. Version 22 plays back only.
// Version 24: Revitalisation (+), Prayer enhance (+) (a new timed prayer restore) and Xeric's aid (+)
// take effect when drunk, and their last dose leaves no vial; an imported setup could already carry
// these ids, which did nothing before. Overload (+) is unchanged. Version 23 plays back only.
// Version 25: a blowpipe fires the dart its supplies hold (`combatSupplies.blowpipe`), adding that
// dart's ranged strength, rather than always dragon darts; recordings already carried the dart
// (the amethyst-dart presets among them), which was ignored before. Version 24 plays back only.
// Version 26: NPC registration starts natural HP regeneration, using the NPC's interval or the
// shared default. Version 25 plays back only.
// Version 27: the charged Webweaver bow (27655) fires and has Swarm; an imported setup could already
// carry it, which attacked as if unarmed before. Version 26 plays back only.
// Version 28: a charged Dizana's quiver adds its Sunfire bonus to arrows and bolts fired from the
// ammunition slot too, not only from the quiver's own slot. Version 27 plays back only.
// Version 29: a drain on one of the player's skills (a brew, Xeric's aid (+), an encounter drain)
// stops at level 1 instead of 0. Version 28 plays back only.
// Version 30: the Blue Moon spear (28988) attacks with Bladed Staff styles and has Break Shackles,
// and its Last Man Standing copy (29849) takes the styles without the special; an imported setup
// could already carry either, which attacked as if unarmed before. Version 29 plays back only.
// Version 31: a red-X interaction holds the NPC the player stands under only if it is the NPC the
// player last attacked or clicked an option on, so a pending Take no longer holds any NPC, and a
// scenery-object click joins the red-X interactions. Version 30 plays back only.
export const ENGINE_RUN_BOOTSTRAP_VERSION = 31;

export interface EngineRunConfig {
  completionOwnership: EncounterCompletionOwnership;
  encounter: {
    kind: string;
    seeds: Record<string, unknown>;
  };
  /**
   * Without a bootstrap the recording still plays back — the frames are all playback needs — but
   * it cannot be taken over, because reconstructing it means guessing at the inputs above.
   */
  bootstrap?: EngineRunBootstrap;
}

/**
 * A recording's bootstrap may come from another engine version or be malformed, and
 * reconstruction feeds it straight into a live engine, so it is parsed here instead of being
 * asserted: a malformed `combatSeed` would otherwise poison every roll of the resumed fight.
 *
 * Leaf shapes (stats, inventory, equipment, supplies) are passed through rather than
 * re-declared: they are the engine's own types, and a second declaration here would be a
 * second place to update every time one of them gains a field.
 */
const engineRunBootstrapSchema = z.object({
  version: z.number().int(),
  encounterVersion: z.number().int().positive().optional(),
  startPosition: z.tuple([z.number().finite(), z.number().finite()]),
  baseStats: z.object({}).passthrough(),
  startHp: z.number().finite().optional(),
  enableIntro: z.boolean(),
  encounterConfig: z.record(z.string(), z.unknown()).optional(),
  mechanicsConfig: z.record(z.string(), z.unknown()),
  inventory: z.array(z.unknown()),
  equipment: z.object({}).passthrough(),
  combatSupplies: z.object({}).passthrough(),
  attackStylePerCategory: z.record(z.string(), z.number()),
  prepotApplied: z.boolean(),
  combatSeed: z.number().int().nonnegative(),
});

/**
 * The bootstrap with the encounter epoch it was recorded under, when it is present, parseable, and
 * written under this engine's epoch. Nothing is defaulted: without an `encounterVersion` there is no
 * epoch to compare.
 */
function parseCurrentEngineBootstrap(
  raw: unknown,
): { readonly bootstrap: EngineRunBootstrap; readonly encounterVersion: number } | null {
  try {
    assertReplayTakeoverBootstrap(raw);
  } catch (error) {
    if (error instanceof ReplaySafetyError) return null;
    throw error;
  }
  const parsed = engineRunBootstrapSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { version, encounterVersion } = parsed.data;
  if (version !== ENGINE_RUN_BOOTSTRAP_VERSION || encounterVersion === undefined) return null;
  return { bootstrap: parsed.data as unknown as EngineRunBootstrap, encounterVersion };
}

/**
 * Returns the bootstrap only when it is present, parseable, and written under this engine's epoch.
 * It does not know the encounter, so {@link resolveRunBootstrap} is what a takeover asks. Every
 * other case is the same outcome for the caller — no takeover — so they are not distinguished here.
 */
export function parseEngineRunBootstrap(raw: unknown): EngineRunBootstrap | null {
  return parseCurrentEngineBootstrap(raw)?.bootstrap ?? null;
}

export function assertReplayTakeoverBootstrap(raw: unknown): void {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return;
  if ('inventory' in raw && Array.isArray(raw.inventory) && raw.inventory.length > INVENTORY_SIZE)
    throw new ReplaySafetyError('takeover-work-limit', { actual: raw.inventory.length, limit: INVENTORY_SIZE });
  if (
    'attackStylePerCategory' in raw &&
    typeof raw.attackStylePerCategory === 'object' &&
    raw.attackStylePerCategory !== null
  ) {
    const actual = Object.keys(raw.attackStylePerCategory).length;
    if (actual > MAX_REPLAY_BOOTSTRAP_ATTACK_STYLES)
      throw new ReplaySafetyError('takeover-work-limit', { actual, limit: MAX_REPLAY_BOOTSTRAP_ATTACK_STYLES });
  }
}

/**
 * Null when the recording has no bootstrap or carries one this engine cannot use: written under
 * another engine epoch, or under another epoch of its encounter, or for a retired or unknown kind.
 */
export function resolveRunBootstrap(runConfig: EngineRunConfig | null): EngineRunBootstrap | null {
  if (!runConfig) return null;
  const parsed = parseCurrentEngineBootstrap(runConfig.bootstrap);
  if (!parsed) return null;
  // Untrusted input: a hand-edited recording can drop the encounter the type promises.
  const kind: unknown = runConfig.encounter?.kind;
  if (typeof kind !== 'string' || parsed.encounterVersion !== encounterReplayVersion(kind)) return null;
  return parsed.bootstrap;
}
