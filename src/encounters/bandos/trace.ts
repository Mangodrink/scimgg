/**
 * A scripted General Graardor run, tick by tick: the driver behind the encounter's regression tests
 * and the machine-readable traces (`scripts/bandos-trace.mts`).
 *
 * Inputs go through the engine's own action path (`SimulationEngine.applyAction` and the tick's walk
 * target), exactly as a click does once it has reached the engine, so the simulation owns the result
 * of each one. Nothing here moves an actor or decides an outcome.
 *
 * Node-safe: no render or UI import.
 */
import type { NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import { isNpcMovementSuppressed } from '../../core/npcCombatMovement';
import { SimulationEngine, type SimulationEngineOptions } from '../../core/SimulationEngine';
import type { WorldState } from '../../core/WorldState';
import { SERGEANT_NAMES, type SergeantName } from '../../npcs/bandos/constants';
import { createEmptyStats } from '../../types/equipmentStats';
import { createEmptyInventory } from '../../types/inventory';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../types/simulation';
import { BandosEncounter, type BandosEncounterOptions, GRAARDOR_ACTOR_ID, sergeantActorId } from './BandosEncounter';
import {
  BANDOS_ALTAR_KEY,
  BANDOS_DOOR_KEY,
  BANDOS_MAP_LEVEL,
  BANDOS_MAP_SQUARE,
  BANDOS_PLAYER_START,
} from './constants';
import { BANDOS_APPEARANCE_KEY } from './controls';

/** One input, as the engine receives it. */
export type TraceInput =
  | { readonly kind: 'attack'; readonly target: 'graardor' | SergeantName }
  | { readonly kind: 'object'; readonly object: 'altar' | 'door' }
  | { readonly kind: 'walk'; readonly to: Coordinate }
  | { readonly kind: 'prayer'; readonly prayer: 'melee' | 'missiles' | 'magic' | 'off' }
  /** Eats the fixture's one food item. */
  | { readonly kind: 'eat' };

export const attack = (target: 'graardor' | SergeantName = 'graardor'): TraceInput => ({ kind: 'attack', target });
export const clickObject = (object: 'altar' | 'door'): TraceInput => ({ kind: 'object', object });
export const walk = (x: number, y: number): TraceInput => ({ kind: 'walk', to: [x, y] });
export const pray = (prayer: 'melee' | 'missiles' | 'magic' | 'off'): TraceInput => ({ kind: 'prayer', prayer });
export const eat = (): TraceInput => ({ kind: 'eat' });

export interface TraceScenario {
  readonly name: string;
  readonly seed: number;
  /**
   * Over the driver's own: the sergeants four ticks after Graardor, as in the first captured kill
   * (capture K12), so a scenario's sergeants do not move with its seed.
   */
  readonly options?: Partial<BandosEncounterOptions>;
  readonly mechanics?: Partial<MechanicsConfig>;
  /**
   * Capture replays only: labels the engine's combat stream, which the NPCs' steps off a player
   * standing under them draw from, so a replay can force the directions the capture shows.
   */
  readonly combatDecisions?: SimulationEngineOptions['combatDecisions'];
  /**
   * Inputs keyed by the tick the engine applies them on, relative to T0 (the tick Graardor
   * appears). An input applied on T was clicked during T - 1: the simulator's zero-lag click reaches
   * the engine at the next tick boundary.
   */
  readonly inputs: Readonly<Record<number, readonly TraceInput[]>>;
  /** Last relative tick to run. */
  readonly lastTick: number;
  /** First relative tick to record; defaults to 0. */
  readonly firstTick?: number;
}

export interface TraceAttack {
  readonly source: 'graardor' | SergeantName;
  readonly style: 'melee' | 'slam' | 'magic' | 'ranged';
  /** Relative ticks. */
  readonly launchTick: number;
  readonly impactTick: number;
  /** Tiles from source to player at launch, for a projectile; null for a melee swing or the slam. */
  readonly distance: number | null;
}

export interface TraceImpact {
  readonly source: 'graardor' | SergeantName;
  readonly style: TraceAttack['style'];
  readonly launchTick: number;
  /**
   * `hit`: damage shown. `zero`: a zero hitsplat (a miss, or a hit that rolled 0). `splash`: a magic
   * miss, which shows no hitsplat. `blocked`: a zero under the matching protection prayer.
   */
  readonly outcome: 'hit' | 'zero' | 'splash' | 'blocked';
  readonly damage: number;
}

export interface TraceRow {
  readonly scenario: string;
  readonly seed: number;
  /** Tick relative to T0. */
  readonly tick: number;
  readonly engineTick: number;
  /** Inputs applied this tick, in order, as written in the scenario. */
  readonly inputs: readonly string[];
  /** What the simulation did with the player's turn. */
  readonly accepted: string;
  readonly playerTile: Coordinate;
  readonly playerHp: number;
  readonly playerPrayer: string | null;
  /** Whether the player fired this tick, and the tick that shot's hitsplat is due on Graardor. */
  readonly playerShot: { readonly target: string; readonly impactTick: number } | null;
  /** Graardor's south-west tile and facing; his footprint is this tile plus 3 east and north. */
  readonly bossAnchor: Coordinate | null;
  readonly bossFacing: number | null;
  /** Whether the red-X hold kept him from moving this tick. */
  readonly bossHeld: boolean;
  /** Whether the player ended the tick inside his footprint. */
  readonly playerUnderBoss: boolean;
  /** Ticks until he may next start an attack, by his own clock (0: ready). */
  readonly bossReadyIn: number | null;
  readonly bossHp: number | null;
  /** Hitsplats on Graardor this tick. */
  readonly bossHitsplats: readonly number[];
  readonly sergeantTiles: Readonly<Record<SergeantName, Coordinate | null>>;
  /** Attacks started this tick. */
  readonly launches: readonly TraceAttack[];
  /** Attacks on the player resolved this tick. */
  readonly impacts: readonly TraceImpact[];
}

export interface TraceResult {
  readonly scenario: TraceScenario;
  readonly meta: {
    readonly coordinateOrigin: string;
    readonly plane: number;
    readonly t0EngineTick: number;
    readonly tickSeconds: number;
  };
  readonly rows: readonly TraceRow[];
}

const OBJECT_KEYS = { altar: BANDOS_ALTAR_KEY, door: BANDOS_DOOR_KEY } as const;
const PRAYERS = {
  melee: PrayerType.ProtectMelee,
  missiles: PrayerType.ProtectRange,
  magic: PrayerType.ProtectMagic,
  off: null,
} as const;

/**
 * The fixture loadout: a bow of Faerdhinen on Rapid with flat bonuses. The bow's speed (5, Rapid 4)
 * and range (10) are its published ones; the attack bonuses are round fixture numbers, not the
 * preset's, because item bonuses come from the cache and these runs are cache-free. Damage numbers
 * are therefore not comparable with the game's; event order, tiles and timing are.
 */
const BOW_OF_FAERDHINEN = 25865;
const FIXTURE_EQUIPMENT_STATS = {
  ...createEmptyStats(),
  attackSpeed: 5,
  attackRange: 10,
  attackRanged: 150,
  rangedStrength: 110,
};
/** Rapid is the second style of a bow. */
const RAPID_STYLE_INDEX = 1;
/** One cooked karambwan in the first slot, for the runs that eat. */
const COOKED_KARAMBWAN = 3144;
const FOOD_SLOT = 0;

function describe(input: TraceInput): string {
  switch (input.kind) {
    case 'attack':
      return `attack ${input.target}`;
    case 'object':
      return `${input.object === 'altar' ? 'Pray Bandos altar' : 'Open Big door'} (object)`;
    case 'walk':
      return `walk ${input.to[0]},${input.to[1]} (floor)`;
    case 'prayer':
      return input.prayer === 'off' ? 'prayer off' : `Protect from ${input.prayer}`;
    case 'eat':
      return 'eat';
  }
}

function npcTile(world: Readonly<WorldState>, id: string): Coordinate | null {
  const npc = world.getNpc(id);
  return npc ? ([...npc.position] as Coordinate) : null;
}

function isUnder(player: PlayerActor, npc: NpcActor): boolean {
  const [px, py] = player.position;
  const [nx, ny] = npc.position;
  return px >= nx && px < nx + npc.size && py >= ny && py < ny + npc.size;
}

/** The first captured kill's (capture K12): the sergeants appear four ticks after Graardor. */
export const TRACE_SERGEANT_SPAWN_OFFSET_TICKS = 4;

export interface TraceRun {
  readonly engine: SimulationEngine;
  readonly encounter: BandosEncounter;
  readonly world: WorldState;
  /** Applies the tick's inputs, advances one tick, and returns its row. */
  step(inputs?: readonly TraceInput[]): TraceRow;
  /** The tick about to run, relative to T0. */
  nextTick(): number;
}

/** A live run of `scenario`'s setup, for tests that need to step it themselves. */
export function startTraceRun(
  scenario: Pick<TraceScenario, 'name' | 'seed' | 'options' | 'mechanics' | 'combatDecisions'>,
): TraceRun {
  const encounter = new BandosEncounter(
    { sergeantSpawnOffsetTicks: TRACE_SERGEANT_SPAWN_OFFSET_TICKS, ...scenario.options },
    scenario.seed,
  );
  // Both streams are pinned by the scenario's seed: the encounter's (NPC rolls) and the engine's
  // (the player's own rolls), so a scenario replays tick for tick.
  const inventory = createEmptyInventory();
  inventory[FOOD_SLOT] = { id: COOKED_KARAMBWAN };
  const engine = new SimulationEngine({
    encounter,
    startPos: [...BANDOS_PLAYER_START] as Coordinate,
    combatSeed: scenario.seed,
    combatDecisions: scenario.combatDecisions,
    initialInventory: inventory,
  });
  // Compare lap inputs from the same tile unless the scenario specifies another start.
  engine.setMechanicsConfig({ infiniteHealth: true, [BANDOS_APPEARANCE_KEY]: 'spawn', ...scenario.mechanics });
  engine.setEquipment({ weapon: BOW_OF_FAERDHINEN });
  // The engine exposes no world accessor; tests and this driver read it the same way.
  const world = (engine as unknown as { worldState: WorldState }).worldState;
  const player = world.getPlayer();
  if (!player) throw new Error('The run has no player');
  player.equipmentStats = { ...FIXTURE_EQUIPMENT_STATS };
  engine.setSelectedAttackStyleIndex(RAPID_STYLE_INDEX);

  const t0 = encounter.bossSpawnTick;
  let walkTarget: Coordinate = [...BANDOS_PLAYER_START] as Coordinate;
  const pending: (TraceAttack & { readonly accuracySucceeded: boolean })[] = [];

  const step = (inputs: readonly TraceInput[] = []): TraceRow => {
    for (const input of inputs) {
      switch (input.kind) {
        case 'attack':
          engine.applyAction({
            type: 'attackTarget',
            targetId: input.target === 'graardor' ? GRAARDOR_ACTOR_ID : sergeantActorId(input.target),
          });
          break;
        case 'object': {
          // As the viewport sends it: the walk click that drops the old interaction, then the object.
          const key = OBJECT_KEYS[input.object];
          engine.applyAction({ type: 'attackTarget', targetId: null });
          engine.applyAction({ type: 'locInteraction', key });
          walkTarget = engine.getLocInteractionDestination(key) ?? walkTarget;
          break;
        }
        case 'walk':
          engine.applyAction({ type: 'attackTarget', targetId: null });
          walkTarget = [...input.to] as Coordinate;
          break;
        case 'prayer':
          engine.applyAction({ type: 'protectionPrayer', prayer: PRAYERS[input.prayer] });
          break;
        case 'eat':
          engine.applyAction({ type: 'itemAction', inventoryIndex: FOOD_SLOT });
          break;
      }
    }

    const bossBefore = world.getNpc(GRAARDOR_ACTOR_ID);
    const anchorBefore = bossBefore ? ([...bossBefore.position] as Coordinate) : null;
    engine.advanceTick(walkTarget);
    const engineTick = world.tick;
    const tick = engineTick - t0;
    const events = engine.getLastTickEvents();
    const boss = world.getNpc(GRAARDOR_ACTOR_ID);

    const tickAttacks = encounter.getTickAttacks(engineTick);
    const launches: (TraceAttack & { readonly accuracySucceeded: boolean })[] = [
      ...tickAttacks.boss.map((event) => ({
        source: 'graardor' as const,
        style: event.style,
        launchTick: event.launchTick - t0,
        impactTick: event.impactTick - t0,
        distance: null,
        accuracySucceeded: true,
      })),
      ...tickAttacks.sergeants.map((event) => ({
        source: event.sergeant,
        style: event.style,
        launchTick: event.launchTick - t0,
        impactTick: event.impactTick - t0,
        distance: event.style === 'melee' ? null : event.distance,
        accuracySucceeded: event.accuracySucceeded,
      })),
    ];
    pending.push(...launches);

    // Hits on the player arrive in launch order within a tick; pair them with the attacks due now.
    const playerHits = events.filter(
      (event): event is Extract<typeof event, { type: 'hit_applied' }> =>
        event.type === 'hit_applied' && event.targetId === player.id,
    );
    const due = pending.filter((entry) => entry.impactTick === tick);
    for (const entry of due) pending.splice(pending.indexOf(entry), 1);
    const impacts: TraceImpact[] = due.map((entry, index) => {
      const hit = playerHits[index];
      const damage = hit?.damage ?? 0;
      const splashed = entry.style === 'magic' && !entry.accuracySucceeded;
      // `prayedCorrectly`: the matching protection prayer was up, which stops these attacks outright.
      const outcome: TraceImpact['outcome'] = splashed
        ? 'splash'
        : damage > 0
          ? 'hit'
          : hit?.prayedCorrectly === true
            ? 'blocked'
            : 'zero';
      return { source: entry.source, style: entry.style, launchTick: entry.launchTick, outcome, damage };
    });

    const shot = events.find(
      (event): event is Extract<typeof event, { type: 'attack_started' }> =>
        event.type === 'attack_started' && event.sourceId === player.id,
    );
    const resolvedObject = events.some((event) => event.type === 'game_message');
    const moved = events.some((event) => event.type === 'movement' && event.actorId === player.id);
    const accepted = shot
      ? `shot ${shot.targetId}`
      : player.pendingLocInteraction !== undefined
        ? `walking to object ${player.pendingLocInteraction}`
        : resolvedObject
          ? 'object reached'
          : moved
            ? 'walking'
            : player.attackTarget !== null
              ? `waiting on ${player.attackTarget}`
              : 'idle';

    return {
      scenario: scenario.name,
      seed: scenario.seed,
      tick,
      engineTick,
      inputs: inputs.map(describe),
      accepted,
      playerTile: [...player.position] as Coordinate,
      playerHp: player.vitals.hp,
      playerPrayer: player.activePrayer,
      playerShot: shot ? { target: shot.targetId, impactTick: tick + (shot.impactDelayTicks ?? 0) } : null,
      bossAnchor: boss ? ([...boss.position] as Coordinate) : null,
      bossFacing: boss ? boss.facing : null,
      // Held: he had a target out of reach or under him, the hold applied, and he did not move.
      bossHeld:
        boss != null &&
        anchorBefore !== null &&
        anchorBefore[0] === boss.position[0] &&
        anchorBefore[1] === boss.position[1] &&
        isNpcMovementSuppressed(boss, player, engineTick),
      playerUnderBoss: boss != null && isUnder(player, boss),
      bossReadyIn: boss ? Math.max(0, boss.combat.nextActionTick - engineTick) : null,
      bossHp: boss ? boss.vitals.hp : null,
      bossHitsplats: events
        .filter(
          (event): event is Extract<typeof event, { type: 'hitsplat_spawned' }> =>
            event.type === 'hitsplat_spawned' && event.targetId === GRAARDOR_ACTOR_ID,
        )
        .map((event) => event.amount),
      sergeantTiles: Object.fromEntries(
        SERGEANT_NAMES.map((sergeant) => [sergeant, npcTile(world, sergeantActorId(sergeant))]),
      ) as Record<SergeantName, Coordinate | null>,
      launches: launches.map(({ accuracySucceeded: _accuracy, ...launch }) => launch),
      impacts,
    };
  };

  return { engine, encounter, world, step, nextTick: () => world.tick + 1 - t0 };
}

/** Runs `scenario` from the start of the run and returns every tick from `firstTick` on. */
export function runTrace(scenario: TraceScenario): TraceResult {
  const run = startTraceRun(scenario);
  const rows: TraceRow[] = [];
  const firstTick = scenario.firstTick ?? 0;
  while (run.nextTick() <= scenario.lastTick) {
    const row = run.step(scenario.inputs[run.nextTick()] ?? []);
    if (row.tick >= firstTick) rows.push(row);
  }
  return {
    scenario,
    meta: {
      coordinateOrigin: `region-local tiles of map square ${BANDOS_MAP_SQUARE.x}_${BANDOS_MAP_SQUARE.y} (region ${(BANDOS_MAP_SQUARE.x << 8) | BANDOS_MAP_SQUARE.y}): world tile minus (${BANDOS_MAP_SQUARE.x * 64}, ${BANDOS_MAP_SQUARE.y * 64})`,
      plane: BANDOS_MAP_LEVEL,
      t0EngineTick: run.encounter.bossSpawnTick,
      tickSeconds: 0.6,
    },
    rows,
  };
}

const CSV_COLUMNS = [
  'scenario',
  'seed',
  'tick',
  'plane',
  'world_origin_x',
  'world_origin_y',
  'inputs',
  'accepted',
  'player_x',
  'player_y',
  'player_hp',
  'player_prayer',
  'shot_impact_tick',
  'boss_x',
  'boss_y',
  'boss_facing',
  'boss_held',
  'player_under_boss',
  'boss_ready_in',
  'boss_hitsplats',
  'strongstack_x',
  'strongstack_y',
  'steelwill_x',
  'steelwill_y',
  'grimspike_x',
  'grimspike_y',
  'launches',
  'impacts',
] as const;

const cell = (value: string | number | boolean | null): string => {
  const text = value === null ? 'unknown' : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/**
 * One CSV row per tick. Tiles are region-local on `plane`; add `world_origin_x` and `world_origin_y`
 * for world tiles. A field the simulation has no value for (an NPC not yet in the room) reads
 * `unknown`, never an invented zero. Attacks are `source:style:launch>impact[:dN]`; impacts are
 * `source:style:outcome[:damage]`.
 */
export function traceToCsv(results: readonly TraceResult[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const { rows } of results) {
    for (const row of rows) {
      const tile = (coordinate: Coordinate | null, axis: 0 | 1) => (coordinate ? coordinate[axis] : null);
      lines.push(
        [
          row.scenario,
          row.seed,
          row.tick,
          BANDOS_MAP_LEVEL,
          BANDOS_MAP_SQUARE.x * 64,
          BANDOS_MAP_SQUARE.y * 64,
          row.inputs.join('; '),
          row.accepted,
          row.playerTile[0],
          row.playerTile[1],
          row.playerHp,
          row.playerPrayer ?? 'none',
          row.playerShot ? row.playerShot.impactTick : 'none',
          tile(row.bossAnchor, 0),
          tile(row.bossAnchor, 1),
          row.bossFacing,
          row.bossAnchor ? row.bossHeld : null,
          row.bossAnchor ? row.playerUnderBoss : null,
          row.bossReadyIn,
          row.bossHitsplats.join('|') || 'none',
          tile(row.sergeantTiles.strongstack, 0),
          tile(row.sergeantTiles.strongstack, 1),
          tile(row.sergeantTiles.steelwill, 0),
          tile(row.sergeantTiles.steelwill, 1),
          tile(row.sergeantTiles.grimspike, 0),
          tile(row.sergeantTiles.grimspike, 1),
          row.launches
            .map(
              (launch) =>
                `${launch.source}:${launch.style}:${launch.launchTick}>${launch.impactTick}` +
                (launch.distance === null ? '' : `:d${launch.distance}`),
            )
            .join('|') || 'none',
          row.impacts
            .map(
              (impact) =>
                `${impact.source}:${impact.style}:${impact.outcome}` +
                (impact.outcome === 'hit' ? `:${impact.damage}` : ''),
            )
            .join('|') || 'none',
        ]
          .map(cell)
          .join(','),
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

/** The first tick on which two traces differ in what a viewer could see, or null when they agree. */
export function firstDivergence(
  reference: readonly TraceRow[],
  candidate: readonly TraceRow[],
): { readonly tick: number; readonly fields: readonly string[] } | null {
  const byTick = new Map(candidate.map((row) => [row.tick, row]));
  for (const expected of reference) {
    const actual = byTick.get(expected.tick);
    if (!actual) return { tick: expected.tick, fields: ['missing tick'] };
    const fields: string[] = [];
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
    if (!same(expected.playerTile, actual.playerTile)) fields.push('playerTile');
    if (!same(expected.bossAnchor, actual.bossAnchor)) fields.push('bossAnchor');
    if (!same(expected.playerShot?.target ?? null, actual.playerShot?.target ?? null)) fields.push('playerShot');
    if (!same(expected.bossHeld, actual.bossHeld)) fields.push('bossHeld');
    const bossLaunches = (row: TraceRow) => row.launches.filter((launch) => launch.source === 'graardor');
    if (!same(bossLaunches(expected), bossLaunches(actual))) fields.push('bossAttack');
    if (fields.length > 0) return { tick: expected.tick, fields };
  }
  return null;
}
