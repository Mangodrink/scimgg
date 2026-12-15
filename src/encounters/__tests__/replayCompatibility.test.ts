import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
  setResolvedArenaConfig,
} from '../../core/constants';
import { ENGINE_RUN_BOOTSTRAP_VERSION } from '../../core/engineRunConfig';
import { type GameEvent, isCoreEvent } from '../../core/events/types';
import { VENOM_THRESHOLD } from '../../core/poison';
import type { ReplayFrame } from '../../core/ReplayRecorder';
import type { EngineAction, SimulationEngine } from '../../core/SimulationEngine';
import { BOOK_OF_THE_DEAD_ITEM_ID } from '../../core/thralls/thrallData';
import { WorldState } from '../../core/WorldState';
import { ARDER_MUSCA_POISON_ITEM_ID } from '../../data/itemIds';
import { RUNE } from '../../data/spellRunes';
import { DUKE_NPC_ID, WARDEN_ID } from '../../npcs/duke/duke';
import { LEVIATHAN_ID } from '../../npcs/leviathan/leviathan';
import { OLM_LEFT_CLAW_ACTOR_ID } from '../../npcs/olm/constants';
import { VARDORVIS_ID } from '../../npcs/vardorvis/vardorvis';
import type { PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import { DUKE_START_PHASE_KEY } from '../../types/duke';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { createDefaultStats } from '../../types/playerState';
import {
  type Coordinate,
  type DamageHistoryEntry,
  type MechanicsConfig,
  PrayerType,
  type SimulationState,
} from '../../types/simulation';
import { DEFAULT_SPELLBOOK, type SpellbookType } from '../../types/spellbook';
import { VARDORVIS_AUDIO_EVENT, VARDORVIS_SEED_KEY, VARDORVIS_START_PHASE_KEY } from '../../types/vardorvis';
import { GRAARDOR_ACTOR_ID } from '../bandos/BandosEncounter';
import { BANDOS_ALTAR_KEY, BANDOS_DOOR_KEY, BANDOS_PLAYER_START } from '../bandos/constants';
import { BANDOS_APPEARANCE_KEY } from '../bandos/controls';
import { baseEncounterKind, ENCOUNTER_CATALOG, encounterReplayVersion, REGISTERED_CATALOG_KINDS } from '../catalog';
import { LEVIATHAN_STUN_TICKS } from '../leviathan/constants';
import { LEVIATHAN_START_PHASE_KEY } from '../leviathan/controls';
import { PATHFINDER_NPC_ID } from '../leviathan/pathfinder';
import { SPECIAL_MESSAGES } from '../leviathan/specials';
import { TORNADO_DAMAGE_SOURCE, TORNADO_NPC_ID, TORNADO_SPAWN_HP, tornadoSpawnTile } from '../leviathan/tornado';
import {
  createSimulationEngineForNewRun,
  createSimulationEngineFromRunConfig,
  reconstructReplayPrefix,
} from '../simulationEngineFactory';
import { BESIDE_BOSS_TILE as VARDORVIS_START } from '../vardorvis/arena';
import { VARDORVIS_NPC_IDS } from '../vardorvis/constants';
import type { VardorvisState } from '../vardorvis/snapshot';
import { SPIKE_DAMAGE_SOURCE } from '../vardorvis/spikes';
import { STRANGLE_DAMAGE_SOURCE } from '../vardorvis/strangle';
import { AXE_BLEED_SOURCE, AXE_DAMAGE_SOURCE, HEAD_DAMAGE_SOURCE } from '../vardorvis/VardorvisEncounter';
import { ZULRAH_ROTATION_KEY } from '../zulrah/controls';
import { ZULRAH_ACTOR_ID, ZULRAH_PLAYER_START } from '../zulrah/ZulrahEncounter';
import { REPLAY_COMPATIBILITY_DIGESTS } from './fixtures/replayCompatibilityDigests';

/**
 * Cross-release replay behavior lock.
 *
 * A recording is a run's bootstrap plus its inputs, and takeover rebuilds the fight by re-simulating
 * those inputs. A recording made under one `(engine, encounter)` replay epoch pair therefore only
 * takes over correctly while the same inputs still produce the same fight. Each scenario below pins
 * every input (encounter and combat seeds, start tile, loadout, and a scripted input sequence),
 * runs through the same rebuild path takeover uses, and digests the gameplay outcome of every tick.
 * The digest is compared with the reviewed baseline for the current pair, so changing what a pinned
 * run does without bumping the epoch that owns the change fails here.
 *
 * Runs without the game cache: equipment carries no bonuses or weapon ranges (most weapons attack
 * from melee distance), and arenas are each encounter's own unless a scenario supplies the floor.
 */

const FIXTURE_PATH = 'src/encounters/__tests__/fixtures/replayCompatibilityDigests.ts';

/** One tick's inputs, applied before that tick advances. */
interface ScriptStep {
  /** A ground click: drops the attack target and walks there, as a click on a tile does. */
  readonly walk?: Coordinate;
  /**
   * A click on a usable object, as the viewport records it (`handleLocInteraction`): the walk click,
   * the attack clear and the object, with the walk input held on the object's approach tile.
   */
  readonly object?: string;
  readonly actions?: readonly EngineAction[];
}

/** The object the player is walking to use, if any. */
function pendingObjectClick(engine: SimulationEngine): string | null {
  const world: unknown = Reflect.get(engine, 'worldState');
  if (!(world instanceof WorldState)) throw new Error('Expected world');
  return world.getPlayer()?.pendingLocInteraction ?? null;
}

/** Applies a scripted object click as the viewport does, returning the walk input it marks. */
function clickObject(engine: SimulationEngine, key: string, apply: (action: EngineAction) => void): Coordinate {
  const destination = engine.getLocInteractionDestination(key);
  if (!destination) throw new Error(`no destination for ${key}`);
  apply({ type: 'ctrlClick', ctrlKey: false });
  apply({ type: 'attackTarget', targetId: null });
  apply({ type: 'locInteraction', key });
  return destination;
}

interface Scenario {
  /** `<base kind>/<path>`: the fixture key. */
  readonly id: string;
  readonly kind: string;
  readonly options?: Record<string, unknown>;
  readonly mechanics: Partial<MechanicsConfig>;
  readonly seeds: Record<string, unknown>;
  readonly combatSeed: number;
  /** The cache-resolved arena the app would install; omitted, the encounter's own. */
  readonly arena?: () => ArenaConfig;
  readonly startPosition: Coordinate;
  readonly startHp?: number;
  readonly equipment: PlayerEquipment;
  /** Item ids from slot 0. */
  readonly inventory?: readonly number[];
  readonly spellbook?: SpellbookType;
  readonly ticks: number;
  readonly script: Readonly<Record<number, ScriptStep>>;
  /** Asserts the interactions the scenario exists to cover really happened. */
  readonly verify: (run: ScenarioRun) => void;
}

interface ScenarioRun {
  /** The opening state, then one per advanced tick. */
  readonly states: readonly SimulationState[];
  /** Every damage entry the run produced, in tick order. */
  readonly hits: readonly DamageHistoryEntry[];
  /** Each state's tick events, in step with `states` (none for the opening state). Not part of the digest. */
  readonly events: readonly (readonly GameEvent[])[];
  /** Each attack the player's thrall started, by tick and target. */
  readonly thrallAttacks: readonly { readonly tick: number; readonly targetId: string }[];
  readonly digest: string;
}

// ---- Canonical digest ----

/** Key-sorted at every depth, so property order can never move a digest. */
function canonical(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value instanceof Map) return canonical([...value.entries()].sort(([a], [b]) => compare(String(a), String(b))));
  if (value instanceof Set) return canonical([...value].map(canonical).sort(compare));
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => compare(a, b));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** FNV-1a, hex. Stable across platforms; only has to notice that a pinned run changed. */
function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * The gameplay a tick produced, and nothing presentational: facing, animation, projectiles and
 * events are left out, so a visual change never asks for a replay bump.
 */
function tickRecord(state: SimulationState, hits: readonly DamageHistoryEntry[]): Record<string, unknown> {
  return {
    tick: state.currentTick,
    player: {
      position: state.playerPosition,
      hp: state.playerHP,
      maxHp: state.maxHP,
      alive: state.isAlive,
      poison: state.poisonVarp,
      runEnabled: state.isRunEnabled,
      runEnergy: state.runEnergy.energy,
      specialEnergy: state.specialAttack.energy,
      attackTarget: state.attackTarget,
      nextAttackTick: state.playerNextAttackTick,
      attackSpeed: state.playerAttackSpeed,
    },
    prayer: {
      points: state.prayerState.points,
      protection: state.activePrayer,
      boosts: state.boostPrayers,
      independent: state.independentPrayers,
    },
    stats: state.stats,
    inventory: state.inventory,
    groundItems: state.groundItems.map(({ itemId, quantity, position }) => ({ itemId, quantity, position })),
    npcs: state.npcs.map((npc) => ({
      id: npc.id,
      alive: npc.alive,
      position: npc.position,
      hp: npc.hp,
      nextAttackTick: npc.attackTimer?.nextAttackTick,
    })),
    hits: hits.map((hit) => ({
      source: hit.source,
      target: hit.targetId,
      type: hit.attackType,
      base: hit.baseDamage,
      dealt: hit.effectiveDamage,
      prayedCorrectly: hit.prayedCorrectly,
      hpAfter: hit.hpAfter,
    })),
    outcome: state.encounterOutcome.phase,
    failed: state.failedCondition,
    encounter: state.encounter.state,
  };
}

// ---- Running a scenario ----

/**
 * Builds the run a recording of this scenario would rebuild: a fresh run's bootstrap with the
 * scenario's encounter seeds, through the takeover factory.
 */
function build(scenario: Scenario): SimulationEngine {
  if (scenario.arena) setResolvedArenaConfig(familyOf(scenario), scenario.arena());
  const inventory = createEmptyInventory();
  for (const [slot, id] of (scenario.inventory ?? []).entries()) inventory[slot] = { id };
  const fresh = createSimulationEngineForNewRun({
    encounterConfig: {
      kind: scenario.kind,
      mechanics: scenario.mechanics,
      ...(scenario.options ? { options: scenario.options } : {}),
    },
    enableIntro: false,
    stats: createDefaultStats(),
    ...(scenario.startHp === undefined ? {} : { startHp: scenario.startHp }),
    inventory,
    equipment: scenario.equipment,
    combatSupplies: { ...createEmptyCombatSupplies(), spellbook: scenario.spellbook ?? DEFAULT_SPELLBOOK },
    attackStylePerCategory: {},
    combatSeed: scenario.combatSeed,
    startPosition: scenario.startPosition,
  });
  const recorded = fresh.getRunConfig();
  const engine = createSimulationEngineFromRunConfig(
    { ...recorded, encounter: { ...recorded.encounter, seeds: scenario.seeds } },
    null,
  );
  if (!engine) throw new Error(`${scenario.id}: the pinned run could not be rebuilt`);
  return engine;
}

function runScenario(scenario: Scenario): ScenarioRun {
  const engine = build(scenario);
  // From here on the run must depend only on its pinned inputs.
  const random = vi.spyOn(Math, 'random');
  const states: SimulationState[] = [engine.getState()];
  const hits: DamageHistoryEntry[] = [];
  const events: GameEvent[][] = [[]];
  const thrallAttacks: { tick: number; targetId: string }[] = [];
  const records: string[] = [canonical(tickRecord(states[0], []))];
  // Null: no walk in progress, so the click target is wherever the player stands.
  let walkTarget: Coordinate | null = null;
  for (let tick = 1; tick <= scenario.ticks; tick++) {
    const step = scenario.script[tick];
    if (step?.walk) {
      engine.applyAction({ type: 'ctrlClick', ctrlKey: false });
      engine.applyAction({ type: 'attackTarget', targetId: null });
      walkTarget = step.walk;
    }
    if (step?.object) walkTarget = clickObject(engine, step.object, (action) => engine.applyAction(action));
    for (const action of step?.actions ?? []) {
      // An attack, a talk or an object click replaces the ground walk; the engine routes each itself.
      if (action.type === 'attackTarget' || action.type === 'npcInteraction' || action.type === 'locInteraction') {
        walkTarget = null;
      }
      engine.applyAction(action);
    }
    const before = engine.currentTick;
    engine.advanceTick(walkTarget ?? engine.getState().playerPosition);
    // The run ended (a death or a failed contract): nothing further can happen.
    if (engine.currentTick === before) break;
    if (engine.didLastTickDiscardWalkTarget()) walkTarget = null;
    const state = engine.getState();
    const tickHits = state.damageHistory.filter((hit) => hit.tick === state.currentTick);
    states.push(state);
    events.push(engine.getLastTickEvents());
    hits.push(...tickHits);
    for (const event of engine.getLastTickEvents()) {
      if (isCoreEvent(event, 'thrall_attack'))
        thrallAttacks.push({ tick: state.currentTick, targetId: event.targetId });
    }
    records.push(canonical(tickRecord(state, tickHits)));
  }
  expect(random, `${scenario.id}: a tick read Math.random, so the run is not pinned by its inputs`).not.toBeCalled();
  random.mockRestore();
  return { states, hits, events, thrallAttacks, digest: fnv1a(records.join('\n')) };
}

/**
 * Records a run, then rebuilds it through the production takeover path (`reconstructReplayPrefix`: the run config, then the recorded inputs through frame `handoff`) and plays the rest live from the same script. Returns both runs' per-tick records.
 */
function runThroughTakeover(
  scenario: Scenario,
  handoff: number,
): { recorded: string[]; takenOver: string[]; takenOverState: SimulationState } {
  interface Step {
    readonly input: Coordinate;
    readonly actions: EngineAction[];
  }
  let walkTarget: Coordinate | null = null;
  /** Applies this tick's scripted inputs and advances once, keeping what a recording would keep. */
  const play = (engine: SimulationEngine, tick: number): Step => {
    const script = scenario.script[tick];
    const actions: EngineAction[] = [];
    const apply = (action: EngineAction): void => {
      actions.push(action);
      engine.applyAction(action);
    };
    if (script?.walk) {
      apply({ type: 'ctrlClick', ctrlKey: false });
      apply({ type: 'attackTarget', targetId: null });
      walkTarget = script.walk;
    }
    if (script?.object) walkTarget = clickObject(engine, script.object, apply);
    for (const action of script?.actions ?? []) {
      // An attack, a talk or an object click replaces the ground walk; the engine routes each itself.
      if (action.type === 'attackTarget' || action.type === 'npcInteraction' || action.type === 'locInteraction') {
        walkTarget = null;
      }
      apply(action);
    }
    const input = walkTarget ?? engine.getState().playerPosition;
    engine.advanceTick(input);
    if (engine.didLastTickDiscardWalkTarget()) walkTarget = null;
    return { input, actions };
  };
  const record = (engine: SimulationEngine): string => {
    const state = engine.getState();
    return canonical({
      ...tickRecord(
        state,
        state.damageHistory.filter((hit) => hit.tick === state.currentTick),
      ),
      // Not in the snapshot, and what decides whether an NPC over the player is held.
      objectClick: pendingObjectClick(engine),
    });
  };

  const live = build(scenario);
  const runConfig = live.getRunConfig();
  const frames: Pick<ReplayFrame, 'input' | 'actions' | 'events' | 'state'>[] = [
    { input: live.getState().playerPosition, actions: [], events: [], state: live.getState() },
  ];
  const recorded: string[] = [record(live)];
  for (let tick = 1; tick <= scenario.ticks; tick++) {
    const { input, actions } = play(live, tick);
    frames.push({ input, actions, events: [], state: live.getState() });
    recorded.push(record(live));
  }

  const rebuilt = reconstructReplayPrefix(runConfig, frames as ReplayFrame[], handoff, null);
  if (!rebuilt) throw new Error(`${scenario.id}: the recorded run could not be taken over`);
  // The takeover continues from the handoff frame's walk input, as production does (`useReplay.ts`).
  walkTarget = rebuilt.didLastTickDiscardWalkTarget() ? null : frames[handoff].input;
  // The rebuilt engine already stands on the handoff tick: it must match the recording there.
  const takenOver: string[] = recorded.slice(0, handoff);
  takenOver.push(record(rebuilt));
  for (let tick = handoff + 1; tick <= scenario.ticks; tick++) {
    play(rebuilt, tick);
    takenOver.push(record(rebuilt));
  }
  return { recorded, takenOver, takenOverState: rebuilt.getState() };
}

// ---- Baselines ----

function pairKey(family: string, engineVersion: number, encounterVersion: number): string {
  return `engine=${engineVersion},${family}=${encounterVersion}`;
}

/** Null when `digest` is the reviewed baseline for the pair; otherwise what to do about it. */
function checkBaseline(
  baselines: Readonly<Record<string, Readonly<Record<string, string>>>>,
  scenarioId: string,
  family: string,
  engineVersion: number,
  encounterVersion: number,
  digest: string,
): string | null {
  const pair = pairKey(family, engineVersion, encounterVersion);
  const label = `${scenarioId}, (engine=${engineVersion}, ${family}=${encounterVersion})`;
  const recorded = baselines[scenarioId]?.[pair];
  if (recorded === undefined) {
    return (
      `${label}: no reviewed baseline for this pair (this run's digest is ${digest}). ` +
      `A pair is new after a replay version bump or for a new scenario. Review the behavior the run ` +
      `now produces, then add '${pair}': '${digest}' under '${scenarioId}' in ${FIXTURE_PATH}. ` +
      `Keep the entries for earlier pairs.`
    );
  }
  if (recorded === digest) return null;
  return (
    `${label}: recorded behavior changed (baseline ${recorded}, now ${digest}). ` +
    `If unintended, fix the regression. If confined to the '${family}' encounter, increment the ` +
    `replayVersion of the '${family}' row in src/encounters/catalog.ts; if shared or uncertain, ` +
    `increment ENGINE_RUN_BOOTSTRAP_VERSION in src/core/engineRunConfig.ts. Then add a baseline for ` +
    `the new pair in ${FIXTURE_PATH}; do not overwrite this pair.`
  );
}

function familyOf(scenario: Scenario): string {
  return baseEncounterKind(scenario.kind);
}

function currentEncounterVersion(scenario: Scenario): number {
  const version = encounterReplayVersion(scenario.kind);
  if (version === null) throw new Error(`${scenario.id}: '${scenario.kind}' has no replay version in the catalog`);
  return version;
}

// ---- Scenario helpers ----

const BOW_OF_FAERDHINEN = 25865;
const GHRAZI_RAPIER = 22324;
const DRAGON_HUNTER_LANCE = 22978;
const TUMEKENS_SHADOW = 27275;
const SARADOMIN_GODSWORD = 11806;
const SUPER_RESTORE_4 = 3024;
const SUPER_RESTORE_3 = 3026;
const SARADOMIN_BREW_4 = 6685;
const SARADOMIN_BREW_3 = 6687;
const PRAYER_POTION_4 = 2434;
const PRAYER_POTION_3 = 139;
const ANGLERFISH = 13441;
const COOKED_KARAMBWAN = 3144;
const ANTI_VENOM_PLUS_4 = 12913;
const ANTI_VENOM_PLUS_3 = 12915;
const RING_OF_RECOIL = 2550;
const RING_OF_SUFFERING_RI = 20657;
const SCYTHE_OF_VITUR = 22325;

const attack = (targetId: string): EngineAction => ({ type: 'attackTarget', targetId });
const protect = (prayer: PrayerType | null): EngineAction => ({ type: 'protectionPrayer', prayer });
const use = (inventoryIndex: number): EngineAction => ({ type: 'itemAction', inventoryIndex });
const clickLoc = (key: string): EngineAction => ({ type: 'locInteraction', key });

function dealtTo(run: ScenarioRun, target: string | RegExp): DamageHistoryEntry[] {
  return run.hits.filter(
    (hit) =>
      hit.source === 'PlayerAttack' &&
      (typeof target === 'string' ? hit.targetId === target : target.test(hit.targetId)),
  );
}

function taken(run: ScenarioRun): DamageHistoryEntry[] {
  return run.hits.filter((hit) => hit.targetId === 'player');
}

/** The player's attacks on `target` resolved, and the player took damage. */
function expectExchange(run: ScenarioRun, target: string | RegExp): void {
  expect(dealtTo(run, target).length, 'player attacks resolved on the target').toBeGreaterThan(0);
  expect(
    taken(run).some((hit) => hit.effectiveDamage > 0),
    'the player took damage',
  ).toBe(true);
}

function last(run: ScenarioRun): SimulationState {
  return run.states[run.states.length - 1];
}

/** The Inferno floor, open everywhere; the encounter adds its pillars. */
function infernoFloor(): ArenaConfig {
  const walkableTiles = new Set<string>();
  for (let x = 17; x <= 45; x++) for (let y = 17; y <= 46; y++) walkableTiles.add(`${x},${y}`);
  return {
    bounds: { minX: 17, maxX: 45, minY: 17, maxY: 46, width: 29, height: 30 },
    walkableTiles,
    collisionMap: null,
  };
}

const YAMA_START: Coordinate = [31, 37];
/** Where the Leviathan scenarios were recorded, not its own start (`arena.ts`). */
const LEVIATHAN_START: Coordinate = [33, 28];
/** Its tornado rises on (25, 35) (`tornadoSpawnTile`). */
const LEVIATHAN_STUN_SEED = 0x1e55;

/** One Yama run per contract: each changes the fight's rules, not only its numbers. */
function yamaScenario(
  path: string,
  kind: string,
  encounterSeed: number,
  extra: Pick<Scenario, 'verify'> & Partial<Scenario>,
): Scenario {
  return {
    id: `yama_p3/${path}`,
    kind,
    mechanics: { infiniteHealth: true },
    // The whole payload a recording carries, so none is derived from another.
    seeds: {
      encounterSeed,
      fireballSeed: encounterSeed ^ 0x5f1e0000,
      voidFlareSeed: encounterSeed ^ 0x0f1a0000,
      firstRangeMageType: encounterSeed % 2 === 0 ? 'magic' : 'range',
    },
    combatSeed: 0x7a3a0000 + encounterSeed,
    startPosition: YAMA_START,
    equipment: { weapon: TUMEKENS_SHADOW },
    inventory: [PRAYER_POTION_4],
    ticks: 60,
    script: {
      1: { actions: [attack('yama'), protect(PrayerType.ProtectMagic)] },
      20: { walk: [33, 39] },
      23: { actions: [attack('yama')] },
      30: { actions: [use(0)] },
    },
    ...extra,
  };
}

/** Per landing tick, how many of Vardorvis' heads landed (their impact sound, one per head) and how many of them hit (a blocked head leaves no hit). */
function vardorvisHeadLandings(
  run: ScenarioRun,
): { tick: number; landed: number; hit: number; prayer: PrayerType | null }[] {
  const landings = [];
  for (let index = 1; index < run.states.length; index++) {
    const landed = run.events[index].filter(
      (event) => event.type === VARDORVIS_AUDIO_EVENT && (event as { cue?: unknown }).cue === 'headImpact',
    ).length;
    if (landed === 0) continue;
    const tick = run.states[index].currentTick;
    const hit = run.hits.filter((entry) => entry.tick === tick && entry.source === HEAD_DAMAGE_SOURCE).length;
    landings.push({ tick, landed, hit, prayer: run.states[index].activePrayer });
  }
  return landings;
}

/** The fight's core interactions, in any Vardorvis run: his melee, an axe hit and its bleed, a dash's cracks and a Strangle. */
function expectVardorvisCore(run: ScenarioRun): void {
  expectExchange(run, VARDORVIS_ID);
  const sources = new Set(taken(run).map((hit) => hit.source));
  expect(
    taken(run).some((hit) => hit.source === 'Vardorvis' && hit.attackType === 'melee'),
    'his melee',
  ).toBe(true);
  const firstAxe = taken(run).find((hit) => hit.source === AXE_DAMAGE_SOURCE && hit.effectiveDamage > 0);
  expect(firstAxe, 'an axe hit').toBeDefined();
  expect(
    taken(run).some((hit) => hit.source === AXE_BLEED_SOURCE && hit.tick > (firstAxe?.tick ?? Infinity)),
    'the bleed after it',
  ).toBe(true);
  expect(sources.has(SPIKE_DAMAGE_SOURCE), "a dash's cracks").toBe(true);
  expect(
    run.states.some((state) => (state.encounter.state as VardorvisState | undefined)?.strangle),
    'a Strangle opened',
  ).toBe(true);
  expect(sources.has(STRANGLE_DAMAGE_SOURCE), 'the unanswered Strangle hit').toBe(true);
}

const SCENARIOS: readonly Scenario[] = [
  {
    // A player-owned NPC: a greater ghost thrall is cast, follows and attacks the player's target, and its credited hits land.
    id: 'inferno/wave1-greater-ghost-thrall',
    kind: 'inferno',
    mechanics: { infernoStartWave: '1', infiniteHealth: true },
    seeds: { runSeed: 0x1f201 },
    combatSeed: 0x1f301,
    arena: infernoFloor,
    spellbook: 'arceuus',
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    inventory: [RUNE.fire, RUNE.blood, RUNE.cosmic, BOOK_OF_THE_DEAD_ITEM_ID],
    ticks: 60,
    script: {
      2: { actions: [{ type: 'castThrall', spellName: 'Resurrect Greater Ghost' }] },
      10: { actions: [attack('inferno_bat_0')] },
      40: { walk: [28, 30] },
      44: { actions: [attack('inferno_nibbler_1')] },
    },
    verify(run) {
      const thrall = last(run).npcs.find((npc) => npc.ownerId === 'player');
      expect(thrall, 'the thrall stands in the world').toBeDefined();
      expect(run.thrallAttacks.length, 'the thrall attacked').toBeGreaterThan(0);
      // Its damage is credited to the player, so it is logged as a player attack, via the thrall, on the target a tick or more later.
      expect(
        run.thrallAttacks.some((attack) =>
          run.hits.some(
            (hit) =>
              hit.source === 'PlayerAttack' &&
              hit.via === 'thrall' &&
              hit.creditedToId === 'player' &&
              hit.targetId === attack.targetId &&
              hit.tick > attack.tick,
          ),
        ),
        'a credited thrall hit followed the thrall attack on its target',
      ).toBe(true);
    },
  },
  {
    // Not a fight: walking, running, prayer drain and supplies, the lobby's own gameplay.
    id: 'lobby/walk-pray-and-drink',
    kind: 'lobby',
    mechanics: {},
    seeds: {},
    combatSeed: 0x10bb1,
    startPosition: [31, 25],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    inventory: [SUPER_RESTORE_4, SARADOMIN_BREW_4, ANGLERFISH],
    ticks: 40,
    script: {
      1: {
        walk: [36, 30],
        actions: [protect(PrayerType.ProtectMagic), { type: 'offensivePrayer', prayer: PrayerType.Rigour }],
      },
      6: { actions: [use(1)] },
      10: { walk: [26, 20], actions: [{ type: 'runToggle' }] },
      16: { actions: [protect(null)] },
      20: { actions: [use(0)] },
      24: { actions: [use(2)] },
      30: { walk: [31, 25] },
    },
    verify(run) {
      const positions = run.states.map((state) => state.playerPosition.join(','));
      expect(positions).toContain('36,30');
      expect(positions).toContain('26,20');
      expect(run.states.some((state) => state.prayerState.points < 99)).toBe(true);
      expect(run.states.some((state) => state.stats.defence.current > state.stats.defence.max)).toBe(true);
      expect(last(run).inventory.slice(0, 3)).toEqual([{ id: SUPER_RESTORE_3 }, { id: SARADOMIN_BREW_3 }, null]);
      expect(last(run).isRunEnabled).toBe(!run.states[0].isRunEnabled);
    },
  },
  {
    id: 'inferno/wave1',
    kind: 'inferno',
    mechanics: { infernoStartWave: '1' },
    seeds: { runSeed: 0x1f001 },
    combatSeed: 0x1f101,
    arena: infernoFloor,
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    inventory: [PRAYER_POTION_4, ANGLERFISH, ANGLERFISH],
    ticks: 80,
    script: {
      12: { actions: [attack('inferno_bat_0')] },
      30: { actions: [protect(PrayerType.ProtectRange)] },
      40: { actions: [use(1)] },
      50: { actions: [use(0)] },
      55: { walk: [28, 30] },
      58: { actions: [attack('inferno_nibbler_1')] },
    },
    verify(run) {
      expectExchange(run, 'inferno_bat_0');
      expect(last(run).inventory.slice(0, 2)).toEqual([{ id: PRAYER_POTION_3 }, null]);
    },
  },
  {
    // Every species at once: meleer, ranger, mager, blob, bat and nibblers.
    id: 'inferno/wave61',
    kind: 'inferno',
    mechanics: { infernoStartWave: '61', infiniteHealth: true },
    seeds: { runSeed: 0x1f061 },
    combatSeed: 0x1f161,
    arena: infernoFloor,
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 80,
    script: {
      2: { actions: [protect(PrayerType.ProtectMagic), attack('inferno_blob_3')] },
      30: { actions: [protect(PrayerType.ProtectRange), attack('inferno_bat_4')] },
      50: { walk: [32, 26] },
      54: { actions: [attack('inferno_meleer_2')] },
    },
    verify(run) {
      expectExchange(run, /^inferno_/);
      expect(dealtTo(run, 'inferno_blob_3').length).toBeGreaterThan(0);
    },
  },
  {
    id: 'inferno/wave67-jad',
    kind: 'inferno',
    mechanics: { infernoStartWave: '67', infiniteHealth: true },
    seeds: { runSeed: 0x1f067 },
    combatSeed: 0x1f167,
    arena: infernoFloor,
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 70,
    script: {
      1: { actions: [protect(PrayerType.ProtectRange)] },
      10: { actions: [attack('inferno_jad_0')] },
      30: { actions: [protect(PrayerType.ProtectMagic)] },
    },
    verify(run) {
      expectExchange(run, 'inferno_jad_0');
    },
  },
  {
    id: 'inferno/wave69',
    kind: 'inferno',
    mechanics: { infernoStartWave: '69', zukShieldStart: 'left', infiniteHealth: true },
    seeds: { runSeed: 0x1f069 },
    combatSeed: 0x1f169,
    arena: infernoFloor,
    startPosition: [31, 44],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 130,
    // Zuk out of reach of an unbonused weapon: hide behind the shield, then fight the set he summons.
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic)] },
      12: { walk: [28, 44] },
      40: { walk: [32, 44] },
      85: { actions: [attack('zuk_mager_0')] },
      110: { actions: [protect(PrayerType.ProtectRange), attack('zuk_ranger_1')] },
    },
    verify(run) {
      expectExchange(run, /^zuk_(mager|ranger)_/);
      expect(taken(run).some((hit) => hit.source === 'ZukAttack')).toBe(true);
      expect(run.hits.some((hit) => hit.source === 'ZukAttack' && hit.targetId === 'zuk_shield')).toBe(true);
    },
  },
  yamaScenario('no-contract', 'yama_p3', 0x3a01, {
    verify(run) {
      expectExchange(run, 'yama');
      expect(taken(run).some((hit) => hit.source === 'Fireball')).toBe(true);
    },
  }),
  yamaScenario('divine-severance', 'yama_p3_divine', 0x3a02, {
    verify(run) {
      expectExchange(run, 'yama');
      // The contract turns the protection prayer off, though the script never does.
      expect(run.states[1]?.activePrayer).toBe(PrayerType.ProtectMagic);
      expect(last(run).activePrayer).toBeNull();
    },
  }),
  yamaScenario('forfeit-breath', 'yama_p3_forfeit_breath', 0x3a03, {
    verify(run) {
      expectExchange(run, 'yama');
      // Yama's damage drains run energy, and the contract is lost when it runs out.
      expect(last(run).runEnergy.energy).toBeLessThan(100);
      expect(last(run).isAlive).toBe(false);
      expect(last(run).currentTick).toBeLessThan(60);
    },
  }),
  yamaScenario('sensory-clouding', 'yama_p3_sensory', 0x3a04, {
    verify(run) {
      expectExchange(run, 'yama');
      // Yama pursues under this contract.
      const yama = (state: SimulationState) => state.npcs.find((npc) => npc.id === 'yama')?.position.join(',');
      expect(new Set(run.states.map(yama)).size).toBeGreaterThan(1);
    },
  }),
  yamaScenario('bloodied-blows', 'yama_p3_bloodied', 0x3a05, {
    startHp: 10,
    verify(run) {
      expectExchange(run, 'yama');
      expect(run.states[0].playerHP).toBe(10);
    },
  }),
  yamaScenario('glyphic-attenuation', 'yama_p3_glyphic', 0x3a06, {
    verify(run) {
      expect(taken(run).some((hit) => hit.effectiveDamage > 0)).toBe(true);
      expect(dealtTo(run, 'yama').length).toBeGreaterThan(0);
    },
  }),
  {
    id: 'sol_heredit/no-modifiers',
    kind: 'sol_heredit',
    mechanics: { infiniteHealth: true },
    seeds: { encounterSeed: 0x5011 },
    combatSeed: 0x5111,
    startPosition: [33, 31],
    equipment: { weapon: GHRAZI_RAPIER },
    ticks: 70,
    script: {
      1: { actions: [attack('sol_heredit')] },
      10: { actions: [protect(PrayerType.ProtectMelee)] },
      30: { walk: [37, 33] },
      34: { actions: [attack('sol_heredit')] },
    },
    verify(run) {
      expectExchange(run, 'sol_heredit');
    },
  },
  {
    // Colosseum modifiers add their own actors and hazards to the same fight.
    id: 'sol_heredit/colosseum-modifiers',
    kind: 'sol_heredit',
    options: { modifiers: { bees: 1, doom: 1, blasphemy: 1, quartet: 1, solarflare: 1 } },
    mechanics: { infiniteHealth: true },
    seeds: { encounterSeed: 0x5012 },
    combatSeed: 0x5112,
    startPosition: [33, 31],
    equipment: { weapon: GHRAZI_RAPIER },
    ticks: 70,
    script: {
      1: { actions: [attack('sol_heredit')] },
      10: { actions: [protect(PrayerType.ProtectMelee)] },
      30: { walk: [37, 33] },
      34: { actions: [attack('sol_heredit')] },
    },
    verify(run) {
      expectExchange(run, 'sol_heredit');
      expect(taken(run).some((hit) => !/^Sol/.test(hit.source))).toBe(true);
      expect(last(run).npcs.length).toBeGreaterThan(
        run.states[0].npcs.filter((npc) => npc.id === 'sol_heredit').length,
      );
    },
  },
  {
    // Feeding the poison wakes Duke; the fight then runs its opening rotation.
    id: 'duke/feed-and-opening',
    kind: 'duke',
    mechanics: {},
    seeds: { dukeSeed: 0xd0c0 },
    combatSeed: 0xd1c0,
    startPosition: [31, 50],
    equipment: { weapon: SARADOMIN_GODSWORD },
    inventory: [ARDER_MUSCA_POISON_ITEM_ID, ANGLERFISH, ANGLERFISH],
    ticks: 40,
    script: {
      1: { walk: [28, 51] },
      3: { actions: [{ type: 'npcInteraction', targetId: WARDEN_ID }] },
      4: { actions: [{ type: 'npcInteraction', targetId: WARDEN_ID }] },
      5: { actions: [{ type: 'npcInteraction', targetId: WARDEN_ID }] },
      6: { actions: [{ type: 'npcInteraction', targetId: WARDEN_ID }] },
      8: { actions: [attack(WARDEN_ID)] },
      11: { walk: [27, 51] },
      14: { actions: [attack(WARDEN_ID)] },
      17: { actions: [use(1)] },
      21: { actions: [attack(WARDEN_ID)] },
      24: { actions: [use(2)] },
      27: { actions: [attack(WARDEN_ID)] },
    },
    verify(run) {
      expect(last(run).inventory.slice(1, 3)).toEqual([null, null]);
      expect(run.states[0].npcs[0]?.npcTypeId).not.toBe(DUKE_NPC_ID);
      expect(last(run).npcs.find((npc) => npc.id === WARDEN_ID)?.npcTypeId).toBe(DUKE_NPC_ID);
      expectExchange(run, WARDEN_ID);
    },
  },
  {
    // A full volley lands, then the roar drops a "+" of blockers where the player stood.
    id: 'leviathan/volley-and-debris',
    kind: 'leviathan',
    mechanics: { infiniteHealth: true },
    seeds: { leviathanSeed: 0x1e51 },
    combatSeed: 0x1e52,
    startPosition: LEVIATHAN_START,
    equipment: { weapon: TUMEKENS_SHADOW },
    ticks: 50,
    script: {
      1: { actions: [attack(LEVIATHAN_ID)] },
      12: { actions: [protect(PrayerType.ProtectRange)] },
      40: { walk: [LEVIATHAN_START[0] + 3, LEVIATHAN_START[1]] },
    },
    verify(run) {
      expectExchange(run, LEVIATHAN_ID);
      const encounter = last(run).encounter;
      expect(encounter?.kind).toBe('leviathan');
      if (encounter?.kind === 'leviathan') expect(encounter.visuals.blockers.length).toBeGreaterThan(0);
    },
  },
  {
    // Started at the enrage: the tornado walks in, the pathfinder is up, its orbs pierce the prayer outside its
    // area, and the continual debris drops every 8 ticks.
    id: 'leviathan/enrage-start',
    kind: 'leviathan',
    mechanics: { infiniteHealth: true, [LEVIATHAN_START_PHASE_KEY]: 'enrage' },
    seeds: { leviathanSeed: 0x1e53 },
    combatSeed: 0x1e54,
    startPosition: LEVIATHAN_START,
    equipment: { weapon: TUMEKENS_SHADOW },
    ticks: 30,
    script: {
      1: { actions: [attack(LEVIATHAN_ID), protect(PrayerType.ProtectMagic)] },
    },
    verify(run) {
      expectExchange(run, LEVIATHAN_ID);
      const npcTypes = new Set(last(run).npcs.map((npc) => npc.npcTypeId));
      expect(npcTypes.has(PATHFINDER_NPC_ID), 'the pathfinder is up').toBe(true);
      expect(npcTypes.has(TORNADO_NPC_ID), 'the tornado is up').toBe(true);
      expect(
        taken(run).some((hit) => hit.source === 'Leviathan orb' && hit.prayedCorrectly && hit.effectiveDamage > 0),
        'an orb pierced the prayer',
      ).toBe(true);
      expect(
        taken(run).some((hit) => hit.source === TORNADO_DAMAGE_SOURCE),
        'the tornado hit',
      ).toBe(true);
      expect(
        taken(run).some((hit) => hit.source === 'Falling debris'),
        'the continual debris landed',
      ).toBe(true);
    },
  },
  {
    // A Shadow Barrage stuns it from the south; the player runs round to the north-east and starts an attack on the
    // wound's late tick, which the boss waits out; the wound starts a special; then, standing on the tornado's spawn
    // tile as the HP is set to half, the player is caught on the spawn tick. Swarm needs a bow's range, which a run
    // without the cache does not have, so it is not covered here.
    id: 'leviathan/stun-wound-special',
    kind: 'leviathan',
    mechanics: { infiniteHealth: true },
    seeds: { leviathanSeed: LEVIATHAN_STUN_SEED },
    combatSeed: 0x1e56,
    startPosition: LEVIATHAN_START,
    equipment: { weapon: TUMEKENS_SHADOW },
    inventory: [RUNE.air, RUNE.blood, RUNE.death, RUNE.soul],
    spellbook: 'ancient',
    ticks: 30,
    script: {
      1: { actions: [{ type: 'manualCast', spellName: 'Shadow Barrage', targetId: LEVIATHAN_ID }] },
      2: { walk: [40, 42] },
      12: { actions: [attack(LEVIATHAN_ID)] },
      17: { walk: tornadoSpawnTile(LEVIATHAN_STUN_SEED) },
      27: { actions: [{ type: 'setBossHp', hp: TORNADO_SPAWN_HP }] },
    },
    verify(run) {
      const ticksWhere = (test: (event: GameEvent) => boolean) =>
        run.events.flatMap((events, index) => (events.some(test) ? [run.states[index].currentTick] : []));
      const said = (text: string) => (event: GameEvent) =>
        isCoreEvent(event, 'game_message') && event.segments.map((segment) => segment.text).join('') === text;
      const started = (sourceId: string, spellId?: string) => (event: GameEvent) =>
        isCoreEvent(event, 'attack_started') &&
        event.sourceId === sourceId &&
        (spellId === undefined || event.spellId === spellId);
      // The stun: the cast, and its chat as it lands 2 ticks later.
      const [cast] = ticksWhere(started('player', 'Shadow Barrage'));
      const stun = ticksWhere(said('Your spell stuns the Leviathan!'));
      expect(cast, 'the Shadow Barrage was cast').toBe(1);
      expect(stun, 'the stun took hold').toEqual([cast + 2]);
      // The late tick: the wound attack starts on the 9th tick after the stun's chat, and the boss started nothing
      // from the stun through it.
      const lateTick = stun[0] + 1 + LEVIATHAN_STUN_TICKS;
      expect(ticksWhere(started('player')).filter((tick) => tick > cast)[0], 'the wound attack').toBe(lateTick);
      expect(
        ticksWhere(started(LEVIATHAN_ID)).filter((tick) => tick >= stun[0] && tick <= lateTick),
        'the boss held through the late tick',
      ).toEqual([]);
      // The wound, and the special it starts.
      const [wound] = ticksWhere(said('You hit the Leviathan right in its weak spot!'));
      expect(wound, 'the wound was hit').toBeGreaterThan(lateTick);
      expect(ticksWhere(said(SPECIAL_MESSAGES.lightning)), 'the Lightning Barrage began').toEqual([wound]);
      expect(
        taken(run).some((hit) => hit.source === 'Lightning Barrage' && hit.tick > wound),
        'the Lightning Barrage hit',
      ).toBe(true);
      // The tornado rises on the player's tile as the HP reaches half, and catches them on the next tick.
      const spawn = run.states.find((state) => state.npcs.some((npc) => npc.npcTypeId === TORNADO_NPC_ID));
      expect(spawn?.currentTick, 'the tornado spawned').toBe(27);
      expect(spawn?.npcs.find((npc) => npc.npcTypeId === TORNADO_NPC_ID)?.position).toEqual(spawn?.playerPosition);
      expect(
        taken(run)
          .filter((hit) => hit.source === TORNADO_DAMAGE_SOURCE)
          .map((hit) => hit.tick),
        'the tornado caught the player on its spawn tick',
      ).toEqual([28]);
    },
  },
  {
    // Off the melee row Duke picks a basic at random, rolls each bolt at its windup, and picks each
    // orb's side when its warning starts: the player stands off the row, then on the orb lane.
    id: 'duke/off-row-bolts-and-orbs',
    kind: 'duke',
    mechanics: { infiniteHealth: true, [DUKE_START_PHASE_KEY]: 'orbs' },
    seeds: { dukeSeed: 0xd0c2 },
    combatSeed: 0xd1c2,
    startPosition: [31, 47],
    equipment: { weapon: SARADOMIN_GODSWORD },
    ticks: 60,
    script: {
      1: { walk: [31, 47] },
      30: { walk: [27, 51] },
    },
    verify(run) {
      const fromDuke = taken(run).filter((hit) => hit.source !== 'Orb of Darkness');
      expect(
        fromDuke.some((hit) => hit.attackType === 'magic'),
        'a bolt',
      ).toBe(true);
      expect(
        taken(run).some((hit) => hit.source === 'Orb of Darkness'),
        'an orb contact',
      ).toBe(true);
    },
  },
  {
    // Recoil is the only way the player hits a snakeling here: the script only ever targets Zulrah.
    id: 'zulrah/rotation4-recoil-and-anti-venom',
    kind: 'zulrah',
    mechanics: { infiniteHealth: true, [ZULRAH_ROTATION_KEY]: '4' },
    seeds: { encounterSeed: 0x2a1a },
    combatSeed: 0x2b1a,
    startPosition: ZULRAH_PLAYER_START,
    equipment: { weapon: TUMEKENS_SHADOW, ring: RING_OF_RECOIL },
    inventory: [ANTI_VENOM_PLUS_4],
    ticks: 120,
    script: {
      // Clicked again after each dive, which drops the target.
      ...Object.fromEntries(
        [1, 11, 21, 31, 41, 51, 61, 71, 81, 91, 101, 111].map((tick) => [tick, { actions: [attack(ZULRAH_ACTOR_ID)] }]),
      ),
      55: { actions: [use(0)] },
    },
    verify(run) {
      expectExchange(run, ZULRAH_ACTOR_ID);
      const recoiled = dealtTo(run, /^zulrah-snakeling-/);
      expect(recoiled.length, 'recoil hit a snakeling').toBeGreaterThan(0);
      expect(last(run).npcs.find((npc) => npc.id === recoiled[0]?.targetId)?.alive ?? false).toBe(false);
      // Envenomed by Zulrah, then cured by the dose, which holds venom off for the rest of the run.
      const drunk = run.states.findIndex((state) => state.inventory[0]?.id === ANTI_VENOM_PLUS_3);
      expect(run.states.slice(0, drunk).some((state) => state.poisonVarp >= VENOM_THRESHOLD)).toBe(true);
      expect(drunk).toBeGreaterThan(0);
      expect(run.states.slice(drunk).every((state) => state.poisonVarp <= 0)).toBe(true);
    },
  },
  {
    // The player never attacks, so every player hit on Zulrah is the ring's recoil.
    id: 'zulrah/rotation1-suffering-and-venom',
    kind: 'zulrah',
    mechanics: { infiniteHealth: true, [ZULRAH_ROTATION_KEY]: '1' },
    seeds: { encounterSeed: 0x2a1b },
    combatSeed: 0x2b1b,
    startPosition: ZULRAH_PLAYER_START,
    equipment: { ring: RING_OF_SUFFERING_RI },
    ticks: 150,
    script: {
      30: { walk: [26, 61] },
      60: { walk: [30, 61] },
      90: { walk: [28, 62] },
    },
    verify(run) {
      expect(run.states.every((state) => state.attackTarget === null)).toBe(true);
      expect(run.states.map((state) => state.playerPosition.join(','))).toContain('26,61');
      expect(
        dealtTo(run, ZULRAH_ACTOR_ID).some((hit) => hit.effectiveDamage > 0),
        'recoil hit Zulrah',
      ).toBe(true);
      expect(
        taken(run).some((hit) => hit.source === 'Venom' && hit.effectiveDamage > 0),
        'venom ticked',
      ).toBe(true);
    },
  },
  {
    // A 60% start (the `?hp=` practice start) is below his heads and Strangle threshold with room for his heals,
    // which an unbonused weapon cannot outpace. Standing still takes his melee, axes, bleeds and dash cracks.
    id: 'vardorvis/heads-start',
    kind: 'vardorvis',
    mechanics: { infiniteHealth: true, [VARDORVIS_START_PHASE_KEY]: '60%' },
    seeds: { [VARDORVIS_SEED_KEY]: 0x7a4d0001 },
    combatSeed: 0x7b4d0001,
    startPosition: VARDORVIS_START,
    equipment: { weapon: SCYTHE_OF_VITUR },
    inventory: [PRAYER_POTION_4],
    ticks: 100,
    script: {
      1: { actions: [attack(VARDORVIS_ID), protect(PrayerType.ProtectMelee)] },
      6: { actions: [protect(PrayerType.ProtectRange)] },
      7: { actions: [protect(PrayerType.ProtectMelee)] },
      21: { actions: [protect(PrayerType.ProtectRange)] },
      22: { actions: [protect(PrayerType.ProtectMelee)] },
      62: { actions: [protect(PrayerType.ProtectMelee)] },
      73: { actions: [protect(PrayerType.ProtectRange)] },
      74: { actions: [protect(PrayerType.ProtectMelee)] },
    },
    verify(run) {
      expect(run.states[0].npcs.find((npc) => npc.id === VARDORVIS_ID)?.hp).toBe(840);
      expectVardorvisCore(run);
      // Single heads: the ones the script prays against leave no hit; the one it does not lands and drops the overhead.
      const landings = vardorvisHeadLandings(run);
      expect(landings.every(({ landed }) => landed === 1)).toBe(true);
      const blocked = landings.filter(({ hit }) => hit === 0);
      expect(blocked.map(({ prayer }) => prayer)).toEqual([
        PrayerType.ProtectRange,
        PrayerType.ProtectRange,
        PrayerType.ProtectRange,
      ]);
      const unblocked = landings.find(({ hit }) => hit === 1);
      expect(unblocked?.prayer, 'an unblocked head drops the protection prayer').toBeNull();
      expect(
        run.states.some(
          (state) =>
            state.currentTick > (unblocked?.tick ?? Infinity) && state.activePrayer === PrayerType.ProtectMelee,
        ),
        'Protect from Melee back on after the lockout',
      ).toBe(true);
    },
  },
  {
    // The Enrage practice start: pairs on his swings, then a Strangle.
    id: 'vardorvis/enrage-start',
    kind: 'vardorvis',
    mechanics: { infiniteHealth: true, [VARDORVIS_START_PHASE_KEY]: 'enrage' },
    seeds: { [VARDORVIS_SEED_KEY]: 0x7a4d0002 },
    combatSeed: 0x7b4d0002,
    startPosition: VARDORVIS_START,
    equipment: { weapon: SCYTHE_OF_VITUR },
    ticks: 80,
    script: {
      1: { actions: [attack(VARDORVIS_ID), protect(PrayerType.ProtectMelee)] },
      6: { actions: [protect(PrayerType.ProtectMagic)] },
      7: { actions: [protect(PrayerType.ProtectRange)] },
      8: { actions: [protect(PrayerType.ProtectMelee)] },
    },
    verify(run) {
      expect(run.states[0].npcs.find((npc) => npc.id === VARDORVIS_ID)?.hp).toBe(279);
      expectVardorvisCore(run);
      // Enraged swings carry pairs, one of each style a tick apart. The script blocks the first pair by switching
      // prayer between them and leaves the rest unanswered.
      const landings = vardorvisHeadLandings(run);
      expect(landings.slice(0, 2)).toEqual([
        { tick: 6, landed: 1, hit: 0, prayer: PrayerType.ProtectMagic },
        { tick: 7, landed: 1, hit: 0, prayer: PrayerType.ProtectRange },
      ]);
      const headHits = taken(run).filter((hit) => hit.source === HEAD_DAMAGE_SOURCE);
      expect(new Set(headHits.map((hit) => hit.attackType))).toEqual(new Set(['magic', 'range']));
      expect(
        run.states.some((state) => state.npcs.filter((npc) => npc.npcTypeId === VARDORVIS_NPC_IDS.head).length === 2),
        'a pair in flight',
      ).toBe(true);
    },
  },
  {
    // Attacks Left Claw from Thumb, crosses to LHS to turn Olm's head, eats, and moves to Pinky.
    id: 'great_olm/opening-and-turn',
    kind: 'great_olm',
    mechanics: { olmSide: 'east', olmStartPhase: '1', olmElement: 'acid', olmAttacks: true, olmSpecials: true },
    seeds: { encounterSeed: 0x0110 },
    combatSeed: 0x0111,
    startPosition: [37, 41],
    equipment: { weapon: DRAGON_HUNTER_LANCE },
    inventory: [ANGLERFISH, ANGLERFISH],
    ticks: 40,
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic), attack(OLM_LEFT_CLAW_ACTOR_ID)] },
      12: { walk: [37, 45] },
      16: { actions: [attack(OLM_LEFT_CLAW_ACTOR_ID)] },
      24: { actions: [use(0)] },
      28: { walk: [37, 38] },
      33: { actions: [attack(OLM_LEFT_CLAW_ACTOR_ID)] },
    },
    verify(run) {
      expectExchange(run, OLM_LEFT_CLAW_ACTOR_ID);
      const headDirections = new Set(
        run.states.map((state) => (state.encounter.kind === 'great_olm' ? state.encounter.state.headDirection : null)),
      );
      expect(headDirections.size, 'Olm turned its head during the run').toBeGreaterThan(1);
      expect(last(run).inventory[0]).toBeNull();
      expect(run.states.map((state) => state.playerPosition.join(','))).toContain('37,45');
    },
  },
  {
    // Stands mid-room through an Acid Spray (31) and an Acid Drip (55), then runs off the drip's pool.
    id: 'great_olm/acid-spray-and-drip',
    kind: 'great_olm',
    mechanics: {
      infiniteHealth: true,
      olmSide: 'east',
      olmStartPhase: '1',
      olmElement: 'acid',
      olmAttacks: true,
      olmSpecials: true,
    },
    seeds: { encounterSeed: 0x0122 },
    combatSeed: 0x0123,
    startPosition: [33, 44],
    equipment: { weapon: DRAGON_HUNTER_LANCE },
    ticks: 80,
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic)] },
      // Back from the tick-23 Crystal Burst shove; off the drip's first pool two ticks after it lands.
      24: { walk: [33, 44] },
      57: { walk: [33, 46] },
    },
    verify(run) {
      const olm = (state: SimulationState) => (state.encounter.kind === 'great_olm' ? state.encounter.state : null);
      expect(
        run.states.some((state) => (olm(state)?.acidDripTicks ?? 0) > 0),
        'an Acid Drip',
      ).toBe(true);
      expect(
        run.states.some((state) => (olm(state)?.acidPools?.length ?? 0) >= 7),
        'an Acid Spray landed',
      ).toBe(true);
      expect(taken(run).some((hit) => hit.source === 'OlmAcidPool')).toBe(true);
    },
  },
  {
    // One altar-door lap from an in-room respawn (Graardor appears on tick 10): shots, both object
    // clicks, a ground walk, and then a door click left to finish, with the sergeants attacking.
    id: 'bandos/altar-door-lap',
    kind: 'bandos',
    mechanics: { infiniteHealth: true, [BANDOS_APPEARANCE_KEY]: 'spawn' },
    seeds: { encounterSeed: 0x6a0d0001 },
    combatSeed: 0x6b0d0001,
    startPosition: BANDOS_PLAYER_START,
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 50,
    script: {
      11: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      12: { actions: [clickLoc(BANDOS_ALTAR_KEY)] },
      15: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      16: { actions: [clickLoc(BANDOS_ALTAR_KEY)] },
      23: { actions: [protect(PrayerType.ProtectRange), attack(GRAARDOR_ACTOR_ID)] },
      24: { actions: [clickLoc(BANDOS_DOOR_KEY)] },
      27: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      28: { walk: [54, 45] },
      31: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      33: { actions: [clickLoc(BANDOS_DOOR_KEY)] },
    },
    verify(run) {
      expectExchange(run, GRAARDOR_ACTOR_ID);
      const tiles = run.states.map((state) => state.playerPosition.join(','));
      // One of the altar's approach tiles, the ground walk's tile, and the door's approach tile. The
      // bow has no cache stats here, so its shots are taken from beside him and the row is not kept.
      expect(tiles.some((tile) => ['53,57', '54,57', '55,57'].includes(tile))).toBe(true);
      expect(tiles).toContain('54,45');
      expect(last(run).playerPosition).toEqual([48, 42]);
      // Both objects were reached: each says so once.
      const reached = run.events.flat().filter((event) => isCoreEvent(event, 'game_message'));
      expect(reached.length, 'the altar and the door were both reached').toBeGreaterThanOrEqual(2);
      expect(last(run).encounter.kind).toBe('bandos');
      expect(
        last(run)
          .npcs.map((npc) => npc.id)
          .sort(),
      ).toEqual([GRAARDOR_ACTOR_ID, 'bandos-grimspike', 'bandos-steelwill', 'bandos-strongstack']);
    },
  },
];

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
  // Each encounter's own arena, never a cache bake another suite left installed.
  clearResolvedArenaConfigs();
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, allowUnbounded);
  vi.restoreAllMocks();
});

describe('replay compatibility lock', () => {
  it.each(SCENARIOS)('$id reproduces its reviewed behavior for the current replay versions', (scenario) => {
    const run = runScenario(scenario);
    scenario.verify(run);
    const failure = checkBaseline(
      REPLAY_COMPATIBILITY_DIGESTS,
      scenario.id,
      familyOf(scenario),
      ENGINE_RUN_BOOTSTRAP_VERSION,
      currentEncounterVersion(scenario),
      run.digest,
    );
    if (failure !== null) throw new Error(failure);
  });

  it('covers every registered encounter kind with a scenario', () => {
    const covered = new Set(SCENARIOS.map((scenario) => scenario.kind));
    const missing = REGISTERED_CATALOG_KINDS.filter((kind) => !covered.has(kind));
    expect(
      missing,
      `Add a scenario to src/encounters/__tests__/replayCompatibility.test.ts for: ${missing.join(', ')}. ` +
        'Drive the fight with real inputs and verify they connect; a new encounter starts at replayVersion 1.',
    ).toEqual([]);
    for (const entry of ENCOUNTER_CATALOG.filter((candidate) => candidate.registered)) {
      expect(
        SCENARIOS.some((scenario) => familyOf(scenario) === entry.kind),
        `no scenario covers the '${entry.kind}' family`,
      ).toBe(true);
    }
  });

  it('names scenarios by their family and keeps the fixture to known scenarios and real pairs', () => {
    const ids = new Set<string>();
    for (const scenario of SCENARIOS) {
      expect(scenario.id.startsWith(`${familyOf(scenario)}/`), scenario.id).toBe(true);
      expect(ids.has(scenario.id), `duplicate scenario ${scenario.id}`).toBe(false);
      ids.add(scenario.id);
    }
    for (const [id, pairs] of Object.entries(REPLAY_COMPATIBILITY_DIGESTS)) {
      const scenario = SCENARIOS.find((candidate) => candidate.id === id);
      expect(scenario, `${FIXTURE_PATH} has baselines for unknown scenario ${id}`).toBeDefined();
      if (!scenario) continue;
      const family = familyOf(scenario);
      for (const [pair, digest] of Object.entries(pairs)) {
        const match = new RegExp(`^engine=(\\d+),${family}=(\\d+)$`).exec(pair);
        expect(match, `${id}: malformed pair '${pair}'`).not.toBeNull();
        // A pair beyond the current versions was never produced by any release.
        expect(Number(match?.[1]), `${id}: '${pair}'`).toBeLessThanOrEqual(ENGINE_RUN_BOOTSTRAP_VERSION);
        expect(Number(match?.[2]), `${id}: '${pair}'`).toBeLessThanOrEqual(currentEncounterVersion(scenario));
        expect(digest, `${id}: '${pair}'`).toMatch(/^[0-9a-f]{8}$/);
      }
    }
  });
});

describe('taking over a run with a thrall out', () => {
  const thrallScenario = SCENARIOS.find((scenario) => scenario.id === 'inferno/wave1-greater-ghost-thrall')!;
  // The player walks before and after the handoff at tick 20, and casts after the first walk, out of the thrall's range of the bat, so the thrall walks to it in the rebuilt run.
  const moving: Scenario = {
    ...thrallScenario,
    script: {
      ...thrallScenario.script,
      2: { actions: [] },
      10: { actions: [] },
      9: { actions: [{ type: 'castThrall', spellName: 'Resurrect Greater Ghost' }] },
      14: { actions: [attack('inferno_bat_0')] },
      6: { walk: [34, 36] },
      30: { walk: [24, 28] },
    },
  };

  it('continues the recorded fight through the production rebuild, thrall position and hits included', () => {
    const { recorded, takenOver, takenOverState } = runThroughTakeover(moving, 20);
    expect(takenOver).toEqual(recorded);
    const thrallId = takenOverState.npcs.find((npc) => npc.ownerId === 'player')?.id;
    expect(thrallId, 'the rebuilt run still has the thrall out').toBeDefined();
    const thrallTiles = new Set(
      recorded.flatMap((record) => {
        const thrall = JSON.parse(record).npcs.find((npc: { id: string }) => npc.id === thrallId);
        return thrall ? [JSON.stringify(thrall.position)] : [];
      }),
    );
    expect(thrallTiles.size, 'the thrall walked toward its target').toBeGreaterThan(1);
    expect(
      takenOverState.damageHistory.some(
        (hit) =>
          hit.tick > 20 && hit.source === 'PlayerAttack' && hit.via === 'thrall' && hit.creditedToId === 'player',
      ),
      'the rebuilt thrall landed a credited hit after the handoff',
    ).toBe(true);
  });
});

describe('taking over a run mid object click', () => {
  const lap = SCENARIOS.find((scenario) => scenario.id === 'bandos/altar-door-lap')!;
  // Graardor appears on tick 10. The player shoots him on 11 and clicks the altar on 12, walking
  // north under him; the handoff is on 12, and a karambwan eaten on 14 calls the click off.
  const midClick: Scenario = {
    ...lap,
    ticks: 24,
    inventory: [COOKED_KARAMBWAN],
    script: {
      11: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      12: { object: BANDOS_ALTAR_KEY },
      14: { actions: [use(0)] },
    },
  };

  it('continues the walk, the hold and its cancellation as the recorded run did', () => {
    const { recorded, takenOver } = runThroughTakeover(midClick, 12);
    expect(takenOver).toEqual(recorded);

    const at = (tick: number) => {
      const record = JSON.parse(takenOver[tick]);
      const boss = record.npcs.find((npc: { id: string }) => npc.id === GRAARDOR_ACTOR_ID);
      return { player: record.player.position, boss: boss?.position, objectClick: record.objectClick };
    };
    // Under his four tiles at the handoff and on the first live tick, and he stays put: the hold.
    expect([11, 12, 13].map(at)).toEqual([
      { player: [55, 44], boss: [55, 45], objectClick: null },
      { player: [55, 46], boss: [55, 45], objectClick: BANDOS_ALTAR_KEY },
      { player: [55, 48], boss: [55, 45], objectClick: BANDOS_ALTAR_KEY },
    ]);
    // The eat calls the click off, so he steps off the player that tick; the walk goes on to the
    // altar's approach tile without using it.
    expect(at(14)).toEqual({ player: [55, 50], boss: [54, 45], objectClick: null });
    expect(at(18)).toMatchObject({ player: [55, 57], objectClick: null });
  });
});

describe('replay compatibility baseline check', () => {
  const baselines = { 'inferno/wave69': { 'engine=17,inferno=1': '0123abcd' } };

  it('accepts the reviewed digest for the current pair', () => {
    expect(checkBaseline(baselines, 'inferno/wave69', 'inferno', 17, 1, '0123abcd')).toBeNull();
  });

  it('fails a changed digest under an existing pair with the bump instructions', () => {
    const failure = checkBaseline(baselines, 'inferno/wave69', 'inferno', 17, 1, 'ffff0000');
    expect(failure).toContain('inferno/wave69, (engine=17, inferno=1): recorded behavior changed');
    expect(failure).toContain('baseline 0123abcd, now ffff0000');
    expect(failure).toContain("increment the replayVersion of the 'inferno' row in src/encounters/catalog.ts");
    expect(failure).toContain('increment ENGINE_RUN_BOOTSTRAP_VERSION in src/core/engineRunConfig.ts');
    expect(failure).toContain('do not overwrite this pair');
  });

  it('asks for a reviewed baseline once a bump makes a new pair', () => {
    for (const [engineVersion, encounterVersion] of [
      [17, 2],
      [18, 1],
    ]) {
      const failure = checkBaseline(
        baselines,
        'inferno/wave69',
        'inferno',
        engineVersion,
        encounterVersion,
        'ffff0000',
      );
      expect(failure).toContain('no reviewed baseline for this pair');
      expect(failure).toContain(`'engine=${engineVersion},inferno=${encounterVersion}': 'ffff0000'`);
      expect(failure).toContain(FIXTURE_PATH);
    }
    expect(checkBaseline(baselines, 'duke/feed-and-opening', 'duke', 17, 1, 'ffff0000')).toContain(
      'no reviewed baseline',
    );
  });

  it('fails a real scenario whose behavior changed without a bump', () => {
    // Stands in for a mechanic change: the same scenario with one combat roll stream changed.
    const scenario = SCENARIOS.find((candidate) => candidate.id === 'inferno/wave69');
    if (!scenario) throw new Error('missing inferno/wave69');
    const recorded = runScenario(scenario);
    const changed = runScenario({ ...scenario, combatSeed: scenario.combatSeed + 1 });
    expect(changed.digest).not.toBe(recorded.digest);
    const pinned = { [scenario.id]: { [pairKey('inferno', 17, 1)]: recorded.digest } };
    expect(checkBaseline(pinned, scenario.id, 'inferno', 17, 1, recorded.digest)).toBeNull();
    expect(checkBaseline(pinned, scenario.id, 'inferno', 17, 1, changed.digest)).toContain('recorded behavior changed');
  });
});
