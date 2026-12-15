import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deriveVictoryStats } from '../../../components/VictoryModalStats';
import { npcHitDelayFromEndTime } from '../../../core/combat/hitDelay';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../../core/constants';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { isNpcMovementSuppressed } from '../../../core/npcCombatMovement';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { getPresetsForEncounter } from '../../../data/tilePackPresets';
import {
  BANDOS_SPOTANIMS,
  GRAARDOR_NPC_ID,
  GRAARDOR_SIZE,
  SERGEANT_NAMES,
  SERGEANT_NPC_IDS,
} from '../../../npcs/bandos/constants';
import { graardorSlamSource } from '../../../npcs/bandos/graardor';
import { enqueueEnginePendingHit } from '../../../test/helpers/pendingHits';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { BandosEncounter, GRAARDOR_ACTOR_ID, parseBandosOptions, sergeantActorId } from '../BandosEncounter';
import {
  BANDOS_ALTAR_KEY,
  BANDOS_DOOR_KEY,
  BANDOS_LOC_INTERACTIONS,
  BANDOS_MIDDLE_ROW,
  BANDOS_NORMAL_RESPAWN_TICKS,
  BANDOS_PLAYER_START,
  BANDOS_ROOM,
  BANDOS_SERGEANT_CYCLE_TICKS,
  GRAARDOR_APPEARANCE_CAPTURED_COUNTS,
  GRAARDOR_APPEARANCE_OFFSETS,
  GRAARDOR_SPAWN,
  SERGEANT_SPAWNS,
} from '../constants';
import {
  BANDOS_APPEARANCE_KEY,
  BANDOS_BOSS_ATTACKS_KEY,
  BANDOS_SERGEANTS_KEY,
  buildBandosControls,
  parseBandosAppearance,
} from '../controls';
import { BANDOS_RENDER_CONFIG } from '../renderConfig';
import {
  attack,
  clickObject,
  firstDivergence,
  pray,
  runTrace,
  startTraceRun,
  TRACE_SERGEANT_SPAWN_OFFSET_TICKS,
  type TraceRow,
  type TraceRun,
  traceToCsv,
  walk,
} from '../trace';
import { CAPTURE_K12 } from './fixtures/bandosCaptureK12';
import {
  BOSS_HOLDS,
  CAPTURE_A1461,
  CAPTURE_A3282,
  CLEAN_LAP_PLAYER_TILES,
  CLEAN_LAP_SHOTS,
  GRAARDOR_ATTACK_INTERVAL_TICKS,
  GRAARDOR_SLAM_DAMAGE,
  GRAARDOR_SLAM_IMPACT_TICKS,
  NORMAL_RESPAWN_TICKS,
  REFERENCE_SERGEANT_SPAWN_OFFSET_TICKS,
  ROOM,
  ROOM_SPAWNS,
  SLAM_SPOT_MODEL,
} from './fixtures/bandosReference';
import {
  CLEAN_LAP,
  DOOR_CLICKS_SOUTHBOUND,
  EATING_AT_CROSSING,
  FLOOR_CLICK_AT_CROSSING,
  recovery,
  SKIPPED_TURNAROUND_SHOT,
} from './fixtures/bandosScenarios';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
  // The encounter's own room, never a cache bake another suite left installed.
  clearResolvedArenaConfigs();
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, allowUnbounded);
});

const bossAttacks = (rows: readonly TraceRow[]) =>
  rows.flatMap((row) => row.launches.filter((launch) => launch.source === 'graardor'));
const shots = (rows: readonly TraceRow[]) =>
  rows.filter((row) => row.playerShot).map((row) => ({ tick: row.tick, tile: row.playerTile }));
const at = (rows: readonly TraceRow[], tick: number): TraceRow => {
  const row = rows.find((candidate) => candidate.tick === tick);
  if (!row) throw new Error(`No row for T${tick}`);
  return row;
};

describe('General Graardor: the respawn preset', () => {
  it('opens in a cleared room on Shoot-Altar and reports what the preset skipped', () => {
    const run = startTraceRun({ name: 'open', seed: 1 });
    expect(run.world.getNpcs()).toEqual([]);
    expect(run.world.getPlayer()?.position).toEqual(BANDOS_PLAYER_START);
    expect(BANDOS_PLAYER_START).toEqual(BANDOS_MIDDLE_ROW[0].tile);
    const snapshot = run.engine.getEncounterSnapshot();
    if (snapshot.kind !== 'bandos') throw new Error(`Expected a Bandos snapshot, got ${snapshot.kind}`);
    // Simulated lead-in ticks and skipped ticks are separate numbers that add up to the captured timer.
    expect(NORMAL_RESPAWN_TICKS).toBe(
      CAPTURE_K12.graardorRemovedTicksAfterDeathAnimation + CAPTURE_K12.graardorAddedTicksAfterRemoval,
    );
    expect(snapshot.state.respawn).toEqual({
      normalRespawnTicks: NORMAL_RESPAWN_TICKS,
      leadInTicks: 10,
      skippedTicks: 147,
    });
    expect(snapshot.state.stage).toBe('lead_in');
    expect(structuredClone(snapshot)).toEqual(snapshot);
  });

  it('shows the boss on T0 at his spawn, targetable, and steps him first on T1', () => {
    const { rows } = runTrace({ name: 'spawn', seed: 1, inputs: {}, lastTick: 2, firstTick: -1 });
    expect(at(rows, -1).bossAnchor).toBeNull();
    expect(at(rows, 0).bossAnchor).toEqual(ROOM_SPAWNS.graardor);
    expect(GRAARDOR_SPAWN).toEqual(ROOM_SPAWNS.graardor);
    // One naive step a tick toward the player on Shoot-Altar: south-west, then south-west again.
    expect(at(rows, 1).bossAnchor).toEqual([55, 45]);
    expect(at(rows, 2).bossAnchor).toEqual([54, 44]);

    const run = startTraceRun({ name: 'spawn', seed: 1 });
    while (run.nextTick() <= 0) run.step();
    const boss = run.world.getNpc(GRAARDOR_ACTOR_ID);
    expect(boss).toMatchObject({ npcTypeId: GRAARDOR_NPC_ID, size: GRAARDOR_SIZE, role: 'boss', spawnTick: 10 });
    expect(boss?.targetableFromTick ?? 0).toBeLessThanOrEqual(10);
    expect(boss?.combat.targetId).toBe(run.world.getPlayer()?.id);
  });

  it('adds the sergeants four ticks after him at their spawns, by a configurable offset', () => {
    const { rows } = runTrace({ name: 'sergeants', seed: 1, inputs: {}, lastTick: 4 });
    expect(at(rows, 3).sergeantTiles).toEqual({ strongstack: null, steelwill: null, grimspike: null });
    expect(at(rows, REFERENCE_SERGEANT_SPAWN_OFFSET_TICKS).sergeantTiles).toEqual({
      strongstack: ROOM_SPAWNS.strongstack,
      steelwill: ROOM_SPAWNS.steelwill,
      grimspike: ROOM_SPAWNS.grimspike,
    });
    expect(SERGEANT_SPAWNS).toEqual({
      strongstack: ROOM_SPAWNS.strongstack,
      steelwill: ROOM_SPAWNS.steelwill,
      grimspike: ROOM_SPAWNS.grimspike,
    });

    const early = runTrace({
      name: 'sergeants-early',
      seed: 1,
      options: { sergeantSpawnOffsetTicks: 2 },
      inputs: {},
      lastTick: 2,
    });
    expect(at(early.rows, 1).sergeantTiles.strongstack).toBeNull();
    expect(at(early.rows, 2).sergeantTiles.strongstack).toEqual(ROOM_SPAWNS.strongstack);

    const none = runTrace({
      name: 'no-sergeants',
      seed: 1,
      mechanics: { bandosSergeants: false },
      inputs: {},
      lastTick: 8,
    });
    expect(none.rows.every((row) => row.sergeantTiles.strongstack === null)).toBe(true);
  });

  it('lists Sergeants under Mechanics but applies a mid-run change only on restart', () => {
    const controls = buildBandosControls();
    const toggle = controls.mechanicsToggles.find(({ key }) => key === BANDOS_SERGEANTS_KEY);
    expect(toggle).toBeDefined();
    expect(toggle?.setup).not.toBe(true);
    expect(controls.defaultMechanicsConfig[BANDOS_SERGEANTS_KEY]).toBe(true);

    const run = startTraceRun({ name: 'sergeants-next-attempt', seed: 1 });
    run.step();
    run.engine.setMechanicsConfig({ ...run.engine.getMechanicsConfig(), [BANDOS_SERGEANTS_KEY]: false });
    while (run.nextTick() <= REFERENCE_SERGEANT_SPAWN_OFFSET_TICKS) run.step();
    expect(run.world.getNpc(sergeantActorId('strongstack'))).not.toBeNull();
    run.engine.reset([...BANDOS_PLAYER_START] as Coordinate);
    expect(run.engine.getEncounterSnapshot().state).toMatchObject({ sergeantSpawnTick: null });
  });

  it('gives the sergeants their first turn on the tick after they appear', () => {
    // The player stands in Grimspike's and Steelwill's range as they appear on T4; neither has
    // moved or thrown by the end of T4, and both attack on T5.
    const { rows } = runTrace({ name: 'first-turn', seed: 1, inputs: {}, lastTick: 6 });
    const sergeantLaunches = (tick: number) => at(rows, tick).launches.filter((launch) => launch.source !== 'graardor');
    expect(sergeantLaunches(4)).toEqual([]);
    expect(
      sergeantLaunches(5)
        .map((launch) => launch.source)
        .sort(),
    ).toEqual(['grimspike', 'steelwill']);
    expect(at(rows, 5).sergeantTiles.strongstack).not.toEqual(ROOM_SPAWNS.strongstack);
  });

  it('marks the six shooting tiles with the Wiki tile pack, on by default', () => {
    const packs = getPresetsForEncounter('bandos');
    expect(packs.map((pack) => [pack.id, pack.defaultActive])).toEqual([
      ['bandos_altar_door_middle_row', true],
      ['bandos_altar_door', undefined],
    ]);
    // One source for the tiles: the pack, the encounter's row and the reference lap's shots agree.
    expect(packs[0].markers.map(({ x, y, label }) => ({ label, tile: [x, y] }))).toEqual(
      BANDOS_MIDDLE_ROW.map(({ label, tile }) => ({ label, tile })),
    );
    expect(new Set(CLEAN_LAP_SHOTS.map(({ tile }) => tile.join(',')))).toEqual(
      new Set(BANDOS_MIDDLE_ROW.map(({ tile }) => tile.join(','))),
    );
    // The Wiki's colors: red where the next click is the altar, green where it is the door.
    expect(packs[0].markers.map(({ color }) => color)).toEqual([
      '#FF0000',
      '#1DFF00',
      '#FF0000',
      '#1DFF00',
      '#FF0000',
      '#1DFF00',
    ]);
  });

  it("offers the Wiki's whole altar-door module: the west row beside the middle row, inside the room", () => {
    const [middleRow, bothRows] = getPresetsForEncounter('bandos');
    expect(bothRows.markers).toHaveLength(12);
    expect(bothRows.markers.slice(6)).toEqual(middleRow.markers);
    // The west row repeats the middle row's labels and colors six tiles west, along the west wall.
    const byY = (markers: typeof bothRows.markers) => [...markers].sort((a, b) => a.y - b.y);
    expect(byY(bothRows.markers.slice(0, 6))).toEqual(middleRow.markers.map((marker) => ({ ...marker, x: 48 })));
    expect(bothRows.markers.slice(0, 6).every(({ x }) => x === BANDOS_ROOM.minX)).toBe(true);
    for (const { x, y } of bothRows.markers) {
      expect(x >= BANDOS_ROOM.minX && x <= BANDOS_ROOM.maxX && y >= BANDOS_ROOM.minY && y <= BANDOS_ROOM.maxY).toBe(
        true,
      );
    }
  });

  it('gives the four actors their cache NPC types', () => {
    const run = startTraceRun({ name: 'types', seed: 1 });
    while (run.nextTick() <= 4) run.step();
    for (const sergeant of SERGEANT_NAMES) {
      expect(run.world.getNpc(sergeantActorId(sergeant))).toMatchObject({
        npcTypeId: SERGEANT_NPC_IDS[sergeant],
        size: 1,
        role: 'minion',
      });
    }
  });

  it('defaults missing or invalid options and ignores unknown ones', () => {
    expect(parseBandosOptions(undefined)).toEqual({
      leadInTicks: 10,
      sergeantSpawnOffsetTicks: null,
      graardorPassesThroughNpcs: true,
      graardorStyles: [],
    });
    expect(parseBandosOptions({ leadInTicks: 3, sergeantSpawnOffsetTicks: 'soon', unknown: true })).toEqual(
      parseBandosOptions(undefined),
    );
    expect(parseBandosOptions({ leadInTicks: 30, graardorStyles: ['slam'] })).toMatchObject({
      leadInTicks: 30,
      graardorStyles: ['slam'],
    });
  });
});

describe('General Graardor: the clean lap', () => {
  const clean = runTrace(CLEAN_LAP).rows;

  it('fires six shots a lap from the marked tiles, four ticks apart, and the seventh from Shoot-Altar on T25', () => {
    expect(shots(clean).slice(0, 7)).toEqual(CLEAN_LAP_SHOTS.map(({ tick, tile }) => ({ tick, tile })));
    // Lap two repeats lap one 24 ticks later.
    expect(shots(clean).slice(6, 13)).toEqual(CLEAN_LAP_SHOTS.map(({ tick, tile }) => ({ tick: tick + 24, tile })));
  });

  it('stands on the derived tile on every tick from T0 to T25', () => {
    expect(clean.slice(0, 26).map((row) => row.playerTile)).toEqual(CLEAN_LAP_PLAYER_TILES);
  });

  it('takes no swing from Graardor across either crossing, for two laps', () => {
    expect(bossAttacks(clean)).toEqual([]);
  });

  it('holds him at the two captured anchors while the player crosses under him', () => {
    const held = clean.filter((row) => row.bossHeld).map((row) => ({ tick: row.tick, anchor: row.bossAnchor }));
    expect(held).toEqual([
      { tick: 3, anchor: BOSS_HOLDS[0] },
      { tick: 15, anchor: BOSS_HOLDS[1] },
      { tick: 27, anchor: BOSS_HOLDS[0] },
      { tick: 39, anchor: BOSS_HOLDS[1] },
    ]);
    // He stands on each anchor from the tick before the player enters until the player has shot beside him.
    for (const tick of [2, 3, 4, 5, 6]) expect(at(clean, tick).bossAnchor, `T${tick}`).toEqual(BOSS_HOLDS[0]);
    for (const tick of [14, 15, 16, 17, 18]) expect(at(clean, tick).bossAnchor, `T${tick}`).toEqual(BOSS_HOLDS[1]);
    expect([3, 4, 15, 16].map((tick) => at(clean, tick).playerUnderBoss)).toEqual([true, false, true, false]);
  });

  it('lands the two end shots three ticks after they are fired, which flinches him through both exposed ticks', () => {
    // The bow's projectile takes three ticks over three to eight tiles (shared player hit timing).
    expect(at(clean, 1).playerShot?.impactTick).toBe(4);
    expect(at(clean, 13).playerShot?.impactTick).toBe(16);
    expect(at(clean, 4).bossHitsplats).toHaveLength(1);
    expect(at(clean, 16).bossHitsplats).toHaveLength(1);
    // Shared flinch: readiness more than 8 ticks old, delay floor(6 / 2) = 3. Ready again on T7 and T19.
    expect([4, 5, 6, 7].map((tick) => at(clean, tick).bossReadyIn)).toEqual([3, 2, 1, 0]);
    expect([16, 17, 18, 19].map((tick) => at(clean, tick).bossReadyIn)).toEqual([3, 2, 1, 0]);
    // The player stands beside him, not under him, on exactly the ticks the flinch covers.
    for (const tick of [5, 6, 17, 18]) {
      const row = at(clean, tick - 1);
      expect(row.playerUnderBoss, `T${tick - 1}`).toBe(false);
      const [, anchorY] = row.bossAnchor ?? [0, 0];
      const distance =
        row.playerTile[1] > anchorY ? row.playerTile[1] - (anchorY + GRAARDOR_SIZE - 1) : anchorY - row.playerTile[1];
      expect(distance, `beside him going into T${tick}`).toBe(1);
    }
  });

  it('is one tick from failing: a readiness one tick younger at the turnaround is not flinched', () => {
    const drive = (bump: number): TraceRow[] => {
      const run = startTraceRun(CLEAN_LAP);
      const rows: TraceRow[] = [];
      while (run.nextTick() <= 25) {
        const tick = run.nextTick();
        // Otherwise identical: before the Shoot-Door hitsplat lands, age his readiness by `bump`.
        if (tick === 13) {
          const boss = run.world.getNpc(GRAARDOR_ACTOR_ID);
          if (!boss) throw new Error('No boss');
          boss.combat.nextActionTick += bump;
        }
        rows.push(run.step(CLEAN_LAP.inputs[tick] ?? []));
      }
      return rows;
    };
    // Readiness T7: 7 + 8 < 16, flinchable, no swing.
    expect(bossAttacks(drive(0))).toEqual([]);
    // Readiness T8: 8 + 8 is not below 16, so the T16 hitsplat does not flinch him and he is ready as
    // the player steps out beside him.
    expect(bossAttacks(drive(1)).map((launch) => launch.launchTick)).toEqual([17]);
  });
});

describe('General Graardor: induced mistakes', () => {
  const clean = runTrace(CLEAN_LAP).rows;

  it('case A: skipping the Shoot-Door shot lets him swing on T17, and the clean inputs never restore the cadence', () => {
    const rows = runTrace(SKIPPED_TURNAROUND_SHOT).rows;
    expect(firstDivergence(clean, rows)).toEqual({ tick: 13, fields: ['playerShot'] });
    // Pursuit is unchanged: only his readiness differs.
    expect(rows.slice(0, 18).map((row) => row.bossAnchor)).toEqual(clean.slice(0, 18).map((row) => row.bossAnchor));
    // No hitsplat on T16, so no flinch: he is ready on T17, the first tick the player is beside him.
    expect(bossAttacks(rows).map((launch) => launch.launchTick)).toEqual([17, 29, 41]);
    // After his swing his readiness is never more than 8 ticks old at an end shot again.
    expect(GRAARDOR_ATTACK_INTERVAL_TICKS).toBe(6);
    expect([17, 29, 41].every((tick) => at(rows, tick).bossReadyIn === GRAARDOR_ATTACK_INTERVAL_TICKS)).toBe(true);
  });

  it('case B: a floor click at the crossing drops the hold, and he steps out from under the player on T3', () => {
    const rows = runTrace(FLOOR_CLICK_AT_CROSSING).rows;
    expect(firstDivergence(clean, rows)).toEqual({ tick: 3, fields: ['bossAnchor', 'bossHeld'] });
    // The same tiles for the player: a floor click on the altar's approach tile walks the same route.
    expect(rows.slice(0, 12).map((row) => row.playerTile)).toEqual(clean.slice(0, 12).map((row) => row.playerTile));
    expect(at(clean, 3).bossHeld).toBe(true);
    expect(at(rows, 3).bossHeld).toBe(false);
    // One random cardinal step off the tile he was held on.
    const [x, y] = at(rows, 3).bossAnchor ?? [0, 0];
    expect(Math.abs(x - 54) + Math.abs(y - 44)).toBe(1);
  });

  it('case B by food: eating during the crossing calls the altar click off, the hold with it, and the walk goes on', () => {
    const rows = runTrace(EATING_AT_CROSSING).rows;
    expect(firstDivergence(clean, rows)).toEqual({ tick: 3, fields: ['bossAnchor', 'bossHeld'] });
    expect(at(rows, 3).accepted).toBe('walking');
    expect(at(rows, 3).bossHeld).toBe(false);
    // The player keeps to the route the click marked, so the next shot is still from A (54, 48).
    expect(rows.slice(0, 6).map((row) => row.playerTile)).toEqual(clean.slice(0, 6).map((row) => row.playerTile));
  });

  it('routes a door click from D (54, 51) off the row, by the engine own search (open question 2)', () => {
    const rows = runTrace(DOOR_CLICKS_SOUTHBOUND).rows;
    expect(firstDivergence(clean, rows)).toEqual({ tick: 19, fields: ['playerTile'] });
    expect([18, 19, 20].map((tick) => at(rows, tick).playerTile)).toEqual([
      [54, 49],
      [53, 47],
      [51, 45],
    ]);
    // The walk ends on the door's one approach tile, where the interaction resolves.
    expect(at(rows, 23).playerTile).toEqual([48, 42]);
    expect(at(rows, 23).accepted).toBe('object reached');
    expect(
      shots(rows)
        .map((shot) => shot.tile)
        .slice(-2),
    ).toEqual([
      [51, 45],
      [48, 42],
    ]);
  });
});

describe('General Graardor: recovery', () => {
  it.each(['melee', 'slam'] as const)('after a %s opening, the altar click on the attack restores the lap', (style) => {
    const rows = runTrace(recovery(style, 0, 3)).rows;
    // He reaches the player on Shoot-Altar and attacks on T3; nothing after it.
    expect(bossAttacks(rows).map((launch) => [launch.launchTick, launch.style])).toEqual([[3, style]]);
    // The first shot is from the first A tile four ticks after the attack, then the lap's tiles in order.
    expect(shots(rows).map((shot) => [shot.tick, shot.tile])).toEqual([
      [7, [54, 48]],
      [11, [54, 54]],
      [15, [54, 57]],
      [19, [54, 51]],
      [23, [54, 45]],
      [27, [54, 42]],
      [31, [54, 48]],
      [35, [54, 54]],
      [39, [54, 57]],
    ]);
  });

  it('does not hold him in that recovery, where the player has not shot: his steps off the player decide it', () => {
    const step = (rows: readonly TraceRow[], tick: number): Coordinate => {
      const [fromX, fromY] = at(rows, tick - 1).bossAnchor ?? [0, 0];
      const [toX, toY] = at(rows, tick).bossAnchor ?? [0, 0];
      return [toX - fromX, toY - fromY];
    };
    // Seed 7: he steps south off the player on T5, and the lap resumes with no further attack.
    const clean = runTrace({ ...recovery('melee', 0, 3), seed: 7 }).rows;
    // Seed 14: north on T5 and again on T6, which keeps him beside the player's run, and he swings on.
    const unlucky = runTrace({ ...recovery('melee', 0, 3), seed: 14 }).rows;
    for (const rows of [clean, unlucky]) {
      expect(at(rows, 4).playerUnderBoss).toBe(true);
      // Before the player's first shot, on T7, nothing holds him.
      expect(rows.filter((row) => row.tick < 7 && row.bossHeld)).toEqual([]);
    }
    expect(step(clean, 5)).toEqual([0, -1]);
    expect(bossAttacks(clean).map(({ launchTick }) => launchTick)).toEqual([3]);
    expect([step(unlucky, 5), step(unlucky, 6)]).toEqual([
      [0, 1],
      [0, 1],
    ]);
    expect(bossAttacks(unlucky).map(({ launchTick }) => launchTick)).toEqual([3, 9, 16, 31]);
  });

  it('applies the punch on its tick and lands the slam two ticks after its launch, for 15 to 35', () => {
    const melee = runTrace(recovery('melee', 0, 3)).rows;
    expect(bossAttacks(melee)[0]).toMatchObject({ launchTick: 3, impactTick: 3 });
    // Protect from Melee is up: the punch is blocked.
    expect(at(melee, 3).impacts).toContainEqual(expect.objectContaining({ source: 'graardor', outcome: 'blocked' }));

    const slam = runTrace(recovery('slam', 0, 3)).rows;
    expect(bossAttacks(slam)[0]).toMatchObject({ launchTick: 3, impactTick: 3 + GRAARDOR_SLAM_IMPACT_TICKS });
    expect(at(slam, 4).impacts.filter((impact) => impact.source === 'graardor')).toEqual([]);
    const landed = at(slam, 5).impacts.find((impact) => impact.source === 'graardor');
    expect(landed?.style).toBe('slam');
    // Protect from Melee does not stop the ranged slam. Across seeds every slam that lands is 15 to 35.
    const damages = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((seed) =>
      runTrace({ ...recovery('slam', 0, 3), seed })
        .rows.flatMap((row) => row.impacts)
        .filter((impact) => impact.source === 'graardor' && impact.outcome === 'hit')
        .map((impact) => impact.damage),
    );
    expect(damages.length).toBeGreaterThan(0);
    expect(Math.min(...damages)).toBeGreaterThanOrEqual(GRAARDOR_SLAM_DAMAGE.min);
    expect(Math.max(...damages)).toBeLessThanOrEqual(GRAARDOR_SLAM_DAMAGE.max);
  });

  it('sends the slam as captured: his graphic on him, the projectile, and the result on the player', () => {
    const { slam } = CAPTURE_A3282;
    // Its end time is what puts the hit two ticks out.
    expect(npcHitDelayFromEndTime(slam.endCycles)).toBe(slam.landsTicksAfterLaunch);
    expect(slam.landsTicksAfterLaunch).toBe(GRAARDOR_SLAM_IMPACT_TICKS);
    const outcomes: string[] = [];
    // The slam rolls to hit (10 of 24 captured slams failed). A huge ranged defence makes it fail.
    for (const defenceRanged of [undefined, 100_000]) {
      const scenario = recovery('slam', 0, 3);
      const run = startTraceRun(scenario);
      const defender = run.world.getPlayer();
      if (defender && defenceRanged !== undefined)
        defender.equipmentStats = { ...defender.equipmentStats, defenceRanged };
      let cues: EncounterVisualEvent[] = [];
      let launch: TraceRow | undefined;
      let landed: TraceRow | undefined;
      while (run.nextTick() <= 3 + slam.landsTicksAfterLaunch) {
        const tick = run.nextTick();
        const row = run.step(scenario.inputs[tick] ?? []);
        if (tick === 3) {
          cues = run.engine.getLastTickEvents().filter(isEncounterVisualEvent);
          launch = row;
        }
        if (tick === 3 + slam.landsTicksAfterLaunch) landed = row;
      }
      const player = run.world.getPlayer();
      if (!launch?.bossAnchor || !player) throw new Error('No boss or no player');
      const outcome = landed?.impacts.find((impact) => impact.source === 'graardor')?.outcome;
      if (!outcome) throw new Error('The slam did not land');
      outcomes.push(outcome);
      expect(cues).toHaveLength(1);
      expect(cues[0].animations).toEqual([{ actorId: GRAARDOR_ACTOR_ID, clipId: 'slam', delayCycles: 0 }]);
      // The player is to his south-west: the projectile leaves the tile one in from his south-west
      // tile, one tick after the launch.
      expect(cues[0].projectiles).toEqual([
        {
          spotAnimId: BANDOS_SPOTANIMS.slamProjectile,
          sourcePosition: [
            launch.bossAnchor[0] + slam.sourceTileFromSouthWest[0] + 0.5,
            launch.bossAnchor[1] + slam.sourceTileFromSouthWest[1] + 0.5,
          ],
          target: { kind: 'actor', actorId: player.id, size: 1, position: launch.playerTile },
          startDelayCycles: slam.startCycles,
          endDelayCycles: slam.endCycles,
          slope: slam.slopeRange.median,
          startOffset: slam.startOffset,
          startHeight: slam.startHeight,
          endHeight: slam.endHeight,
        },
      ]);
      // His graphic rides him (its model lies at his front edge: SLAM_SPOT_MODEL). The result on the
      // player is chosen on the launch tick and delayed to the projectile's end: a zero hitsplat
      // goes with the failed graphic, damage with the other.
      const result = outcome === 'hit' ? slam.hitGraphic : slam.failedGraphic;
      expect(cues[0].graphics).toEqual([
        {
          spotAnimId: SLAM_SPOT_MODEL.spotAnimId,
          target: { kind: 'attached', actorId: GRAARDOR_ACTOR_ID },
          delayCycles: 0,
          height: slam.ownGraphic.height,
        },
        {
          spotAnimId: result.spotAnimId,
          target: { kind: 'attached', actorId: player.id },
          delayCycles: slam.endCycles,
          height: result.height,
        },
      ]);
    }
    expect(outcomes).toEqual(['hit', 'zero']);
  });

  it('costs two more attacks in the next lap when the altar click waits for the slam to land', () => {
    const rows = runTrace(recovery('slam', 2, 3)).rows;
    // Clicked two ticks late, the player is still beside him when his next attack is due six ticks
    // after the slam, and each later crossing meets him ready again.
    expect(bossAttacks(rows).map((launch) => launch.launchTick)).toEqual([3, 9, 21, 33]);
    expect(bossAttacks(rows).filter((launch) => launch.launchTick > 3 && launch.launchTick <= 3 + 24)).toHaveLength(2);
    // The prompt click has none.
    expect(bossAttacks(runTrace(recovery('slam', 0, 3)).rows)).toHaveLength(1);
  });
});

describe('General Graardor: the altar and the door', () => {
  const world = (run: ReturnType<typeof startTraceRun>): WorldState => run.world;

  it('declares both objects where the cache places them', () => {
    const [altar, door] = BANDOS_LOC_INTERACTIONS;
    expect(altar).toMatchObject({
      key: BANDOS_ALTAR_KEY,
      locId: ROOM.altar.locId,
      position: ROOM.altar.southWest,
      sizeX: 3,
      sizeY: 3,
      name: ROOM.altar.name,
      option: ROOM.altar.option,
    });
    expect(door).toMatchObject({
      key: BANDOS_DOOR_KEY,
      locId: ROOM.door.locId,
      position: ROOM.door.southWest,
      name: ROOM.door.name,
      option: ROOM.door.option,
    });
    // Every approach tile is a floor tile beside its object.
    for (const target of BANDOS_LOC_INTERACTIONS) {
      for (const [x, y] of target.approachTiles) {
        expect(x >= BANDOS_ROOM.minX && x <= BANDOS_ROOM.maxX && y >= BANDOS_ROOM.minY && y <= BANDOS_ROOM.maxY).toBe(
          true,
        );
      }
    }
  });

  it.each([
    [[54, 42], BANDOS_ALTAR_KEY, [54, 57]],
    [[50, 45], BANDOS_ALTAR_KEY, [53, 57]],
    [[58, 45], BANDOS_ALTAR_KEY, [55, 57]],
    [[54, 57], BANDOS_DOOR_KEY, [48, 42]],
  ] as const)('routes from %j to %s by the first approach tile the search reaches: %j', (from, key, destination) => {
    const run = startTraceRun({ name: 'route', seed: 1, mechanics: { bandosSergeants: false } });
    const player = world(run).getPlayer();
    if (!player) throw new Error('No player');
    player.position = [...from] as Coordinate;
    expect(run.engine.getLocInteractionDestination(key)).toEqual(destination);
  });

  it('resolves on the tick the player arrives, says so, and ends the interaction', () => {
    const run = startTraceRun({ name: 'arrive', seed: 1, mechanics: { bandosSergeants: false } });
    const player = world(run).getPlayer();
    if (!player) throw new Error('No player');
    player.position = [54, 53];
    const first = run.step([clickObject('altar')]);
    expect(first.playerTile).toEqual([54, 55]);
    expect(player.pendingLocInteraction).toBe(BANDOS_ALTAR_KEY);
    const second = run.step();
    expect(second.playerTile).toEqual([54, 57]);
    expect(second.accepted).toBe('object reached');
    expect(player.pendingLocInteraction).toBeUndefined();
    expect(run.engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'game_message', segments: [{ text: 'Nothing interesting happens.' }] }),
    );
    // A click made while already standing there resolves on the next tick without a step.
    const again = run.step([clickObject('altar')]);
    expect(again.playerTile).toEqual([54, 57]);
    expect(again.accepted).toBe('object reached');
  });

  it('is replaced by a walk click and by an attack click', () => {
    const run = startTraceRun({ name: 'replace', seed: 1, mechanics: { bandosSergeants: false } });
    const player = world(run).getPlayer();
    if (!player) throw new Error('No player');
    run.step([clickObject('altar')]);
    expect(player.pendingLocInteraction).toBe(BANDOS_ALTAR_KEY);
    run.step([walk(54, 42)]);
    expect(player.pendingLocInteraction).toBeUndefined();

    while (run.nextTick() <= 0) run.step();
    run.step([clickObject('door')]);
    expect(player.pendingLocInteraction).toBe(BANDOS_DOOR_KEY);
    run.step([attack()]);
    expect(player.pendingLocInteraction).toBeUndefined();
    expect(player.attackTarget).toBe(GRAARDOR_ACTOR_ID);
  });

  it('walks a floor click to the same tile along the same route, without the hold', () => {
    const object = runTrace({
      name: 'object',
      seed: 5,
      mechanics: { bandosSergeants: false },
      inputs: { 1: [attack()], 2: [clickObject('altar')] },
      lastTick: 9,
    });
    const floor = runTrace({
      name: 'floor',
      seed: 5,
      mechanics: { bandosSergeants: false },
      inputs: { 1: [attack()], 2: [walk(54, 57)] },
      lastTick: 9,
    });
    expect(floor.rows.map((row) => row.playerTile)).toEqual(object.rows.map((row) => row.playerTile));
    // Held on T3, with the player under him at the end of the tick; on T4 the player has stepped out.
    expect(object.rows.filter((row) => row.bossHeld).map((row) => row.tick)).toEqual([3]);
    expect([3, 4].map((tick) => at(object.rows, tick).bossAnchor)).toEqual([
      [54, 44],
      [54, 44],
    ]);
    expect(floor.rows.filter((row) => row.bossHeld)).toEqual([]);
    expect(at(floor.rows, 3).bossAnchor).not.toEqual(at(object.rows, 3).bossAnchor);
  });

  it('does not hold a Graardor the player has not shot: the altar click alone lets him step off', () => {
    // K12: the click held him on 136 of 136 ticks, each two to six ticks after a shot; it never held
    // a sergeant, whom the player had not attacked (44 of 44).
    expect(CAPTURE_K12.objectClickHold).toMatchObject({ graardorStayed: 136, sergeantSteppedOff: 44 });
    const unshot = runTrace({
      name: 'object-unshot',
      seed: 5,
      mechanics: { bandosSergeants: false },
      inputs: { 2: [clickObject('altar')] },
      lastTick: 4,
    });
    expect(at(unshot.rows, 2).playerUnderBoss).toBe(true);
    expect(unshot.rows.filter((row) => row.bossHeld)).toEqual([]);
    const [fromX, fromY] = at(unshot.rows, 2).bossAnchor ?? [0, 0];
    const [toX, toY] = at(unshot.rows, 3).bossAnchor ?? [0, 0];
    // One tile north, south, east or west, off the player under him.
    expect(Math.abs(toX - fromX) + Math.abs(toY - fromY)).toBe(1);
  });

  it('holds him for as long as he is the NPC the player last interacted with, however old the shot', () => {
    // K12's holds came two to six ticks after a shot, so the capture cannot tell a window from the
    // pointer. Mod Kieren's rule (npc-combat-movement.md) has no window: what ends the hold is an
    // interaction with another NPC.
    expect(CAPTURE_K12.objectClickHold.longestTicksSinceTheShot).toBe(6);
    const run = startTraceRun({ name: 'object-pointer', seed: 5 });
    while (run.nextTick() <= 0) run.step();
    run.step([attack()]);
    while (run.nextTick() <= 6) run.step();
    const boss = run.world.getNpc(GRAARDOR_ACTOR_ID);
    const player = run.world.getPlayer();
    if (!boss || !player) throw new Error('No fight');
    const holdsUnder = (): boolean => {
      boss.combat.targetId = player.id;
      player.attackTarget = null;
      player.attackInteractionActive = false;
      player.pendingLocInteraction = BANDOS_ALTAR_KEY;
      player.position = [boss.position[0] + 1, boss.position[1] + 1];
      return isNpcMovementSuppressed(boss, player, run.world.tick + 100);
    };
    expect(player.lastInteractedNpcId).toBe(GRAARDOR_ACTOR_ID);
    expect(holdsUnder()).toBe(true);

    player.position = [...BANDOS_PLAYER_START] as Coordinate;
    player.pendingLocInteraction = undefined;
    run.step([attack('steelwill')]);
    expect(player.lastInteractedNpcId).toBe(sergeantActorId('steelwill'));
    expect(holdsUnder()).toBe(false);
  });
});

describe('General Graardor: pursuit through the sergeants', () => {
  it('shares the row with the sergeants rather than wedging behind them', () => {
    const through = runTrace(CLEAN_LAP).rows;
    const blocked = runTrace({ ...CLEAN_LAP, options: { graardorPassesThroughNpcs: false } }).rows;
    // The room's NPCs share tiles (A-3282, A-1461). On T22 Steelwill and Strongstack both stand
    // inside Graardor's four tiles as he walks back down the row to his south anchor.
    expect(at(through, 22).bossAnchor).toEqual([54, 48]);
    expect(at(through, 22).sergeantTiles).toMatchObject({ steelwill: [54, 48], strongstack: [54, 49] });
    expect(at(through, 26).bossAnchor).toEqual([54, 44]);
    expect(bossAttacks(through)).toEqual([]);
    // Made to respect other NPCs' tiles, he is first held up on T9 by Strongstack crossing ahead of
    // him, falls behind the lap and gets his attacks.
    expect(firstDivergence(through, blocked)).toEqual({ tick: 9, fields: ['bossAnchor'] });
    expect([at(through, 9).bossAnchor, at(blocked, 9).bossAnchor]).toEqual([
      [54, 47],
      [54, 46],
    ]);
    expect(bossAttacks(blocked).map((attack) => attack.launchTick)).toEqual([15, 30, 39]);
  });
});

describe('General Graardor: reset and determinism', () => {
  it('replays a scenario tick for tick from its seed, and differs under another', () => {
    expect(runTrace(CLEAN_LAP).rows).toEqual(runTrace(CLEAN_LAP).rows);
    expect(traceToCsv([runTrace(CLEAN_LAP)])).toBe(traceToCsv([runTrace(CLEAN_LAP)]));
    const other = runTrace({ ...CLEAN_LAP, seed: CLEAN_LAP.seed + 1 }).rows;
    // The lap itself is seed-independent; the sergeants' rolls are not.
    expect(shots(other)).toEqual(shots(runTrace(CLEAN_LAP).rows));
    expect(other.map((row) => row.impacts)).not.toEqual(runTrace(CLEAN_LAP).rows.map((row) => row.impacts));
  });

  it('restarts mid-projectile with fresh actors, cooldowns, inputs and no pending impacts', () => {
    const run = startTraceRun(CLEAN_LAP);
    // Run into the fight until a sergeant projectile is in the air, with an object click pending.
    while (run.nextTick() <= 5) run.step(CLEAN_LAP.inputs[run.nextTick()] ?? []);
    const pendingRow = run.step([clickObject('altar')]);
    expect(run.world.pendingHits.length).toBeGreaterThan(0);
    expect(run.world.getNpcs().length).toBe(4);
    expect(pendingRow.accepted).toContain('walking to object');

    run.engine.reset([...BANDOS_PLAYER_START] as Coordinate);
    const fresh = (run.engine as unknown as { worldState: WorldState }).worldState;
    const player = fresh.getPlayer();
    expect(fresh.tick).toBe(0);
    expect(fresh.getNpcs()).toEqual([]);
    expect(fresh.pendingHits).toEqual([]);
    expect(player?.position).toEqual(BANDOS_PLAYER_START);
    expect(player?.pendingLocInteraction).toBeUndefined();
    expect(player?.pendingInputOps).toEqual([]);
    expect(player?.attackTarget).toBeNull();
    const snapshot = run.engine.getEncounterSnapshot();
    if (snapshot.kind !== 'bandos') throw new Error('Expected a Bandos snapshot');
    expect(snapshot.state).toMatchObject({ stage: 'lead_in', lastBossAttack: null, bossAttackCount: 0 });

    // The next run opens the same way: nothing until T0, then the boss alone with a fresh clock.
    for (let tick = 1; tick <= 10; tick++) run.engine.advanceTick([...BANDOS_PLAYER_START] as Coordinate);
    const boss = fresh.getNpc(GRAARDOR_ACTOR_ID);
    expect(fresh.getNpcs().map((npc) => npc.id)).toEqual([GRAARDOR_ACTOR_ID]);
    expect(boss).toMatchObject({ position: GRAARDOR_SPAWN, vitals: { hp: 255, maxHp: 255 } });
    expect(boss?.combat).toMatchObject({ nextActionTick: 0, lastAttackTick: null });
  });

  it('labels damage by attacker, so two hitting on one tick are two rows of the damage log', () => {
    const encounter = new BandosEncounter();
    const labels = [GRAARDOR_ACTOR_ID, ...SERGEANT_NAMES.map(sergeantActorId)].map((id) =>
      encounter.getNpcDamageSourceLabel(id),
    );
    expect(labels).toEqual(['GeneralGraardor', 'SergeantStrongstack', 'SergeantSteelwill', 'SergeantGrimspike']);
    expect(encounter.getNpcDamageSourceLabel()).toBe('GeneralGraardor');
  });
});

describe('General Graardor: victory after the clean-up (policy 11)', () => {
  const SERGEANT_IDS = SERGEANT_NAMES.map(sergeantActorId);
  const EVERY_ENEMY = [GRAARDOR_ACTOR_ID, ...SERGEANT_IDS];
  const worldOf = (engine: SimulationEngine) => Reflect.get(engine, 'worldState') as WorldState;
  const phase = (engine: SimulationEngine) => engine.getEncounterOutcome().phase;
  const stage = (engine: SimulationEngine) => {
    const snapshot = engine.getEncounterSnapshot();
    if (snapshot.kind !== 'bandos') throw new Error(`Expected a Bandos snapshot, got ${snapshot.kind}`);
    return snapshot.state.stage;
  };
  const living = (world: WorldState) =>
    world
      .getNpcs()
      .filter((npc) => npc.alive)
      .map((npc) => npc.id);

  /** Queues a hit for all of `npcId`'s hitpoints, landing on the next tick, as a shot in the air would. */
  function queueKill(engine: SimulationEngine, npcId: string): void {
    const world = worldOf(engine);
    const player = world.getPlayer();
    const npc = world.getNpc(npcId);
    if (!player || !npc) throw new Error(`No player or no ${npcId}`);
    enqueueEnginePendingHit(engine, {
      sourceId: player.id,
      targetId: npc.id,
      style: 'range',
      attackKind: 'range_arrow',
      launchTick: world.tick - 1,
      impactTick: world.tick + 1,
      rolledDamage: npc.vitals.hp,
      accuracySucceeded: true,
    });
  }

  /** A run with every enemy out: the sergeants appear on T4 and act from T5. */
  function intoTheFight(mechanics: Partial<MechanicsConfig> = {}): TraceRun {
    const run = startTraceRun({ name: 'clean-up', seed: 1, mechanics });
    while (run.nextTick() <= TRACE_SERGEANT_SPAWN_OFFSET_TICKS + 1) run.step();
    return run;
  }

  it.each([
    ['Graardor first', EVERY_ENEMY],
    ['the sergeants first', [...SERGEANT_IDS, GRAARDOR_ACTOR_ID]],
  ])('is won once, four ticks after the last enemy dies, with %s (Infinite Health on)', (_order, order) => {
    const run = intoTheFight();
    expect(living(run.world)).toEqual(EVERY_ENEMY);
    const phases: string[] = [];
    const step = () => {
      run.step();
      phases.push(phase(run.engine));
    };
    for (const npcId of order.slice(0, -1)) {
      queueKill(run.engine, npcId);
      step();
      expect(run.world.getNpc(npcId)?.alive ?? false).toBe(false);
    }
    // Not won while one of them lives, however long it takes.
    for (let tick = 0; tick < 20; tick++) step();
    expect(living(run.world)).toEqual([order.at(-1)]);
    expect(phases.every((value) => value === 'active')).toBe(true);
    expect(stage(run.engine)).toBe('fight');

    queueKill(run.engine, order.at(-1) as string);
    step();
    const decisiveTick = run.world.tick;
    expect(run.engine.getEncounterOutcome()).toEqual({
      phase: 'resolving',
      decisiveTick,
      completionTick: decisiveTick + 4,
      primaryActorId: GRAARDOR_ACTOR_ID,
      completionActorIds: EVERY_ENEMY,
    });
    expect(stage(run.engine)).toBe('defeated');
    for (let tick = 0; tick < 6; tick++) step();
    // The engine stops on the victory: one transition into it, on the fourth tick, and no tick after.
    expect(run.world.tick).toBe(decisiveTick + 4);
    expect(run.engine.canAdvance()).toBe(false);
    expect(phases.filter((value, index) => value !== phases[index - 1])).toEqual(['active', 'resolving', 'victory']);
    expect(run.engine.getEncounterOutcome()).toMatchObject({ phase: 'victory', decisiveTick });
  });

  it('times the victory screen to the full clear and counts the damage on every enemy', () => {
    const run = intoTheFight();
    const totalHp = EVERY_ENEMY.reduce((sum, id) => sum + (run.world.getNpc(id)?.vitals.maxHp ?? 0), 0);
    queueKill(run.engine, GRAARDOR_ACTOR_ID);
    run.step();
    for (let tick = 0; tick < 30; tick++) run.step();
    for (const id of SERGEANT_IDS) queueKill(run.engine, id);
    run.step();
    const decisiveTick = run.world.tick;
    for (let tick = 0; tick < 4; tick++) run.step();
    const stats = deriveVictoryStats(run.engine.getState());
    const seconds = Math.floor((decisiveTick * 600) / 1000);
    expect(stats).toMatchObject({
      killTime: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
      damageDealt: totalHp,
    });
  });

  it.each([true, false])('keeps the sergeants attacking after Graardor dies (Graardor attacks %s)', (bossAttacks) => {
    const run = intoTheFight({ [BANDOS_BOSS_ATTACKS_KEY]: bossAttacks });
    queueKill(run.engine, GRAARDOR_ACTOR_ID);
    run.step();
    expect(run.world.getNpc(GRAARDOR_ACTOR_ID)?.alive).toBe(false);
    const rows = Array.from({ length: 20 }, () => run.step());
    const attackers = new Set(rows.flatMap((row) => row.launches.map((launch) => launch.source)));
    expect([...attackers].sort()).toEqual([...SERGEANT_NAMES].sort());
    expect(rows.flatMap((row) => row.impacts).length).toBeGreaterThan(0);
    expect(phase(run.engine)).toBe('active');
  });

  it('with Sergeants off, is won four ticks after Graardor dies', () => {
    const run = intoTheFight({ [BANDOS_SERGEANTS_KEY]: false });
    expect(living(run.world)).toEqual([GRAARDOR_ACTOR_ID]);
    queueKill(run.engine, GRAARDOR_ACTOR_ID);
    run.step();
    const decisiveTick = run.world.tick;
    expect(run.engine.getEncounterOutcome()).toMatchObject({
      phase: 'resolving',
      completionTick: decisiveTick + 4,
      completionActorIds: [GRAARDOR_ACTOR_ID],
    });
    for (let tick = 0; tick < 4; tick++) run.step();
    expect(phase(run.engine)).toBe('victory');
    expect(run.world.tick).toBe(decisiveTick + 4);
  });

  it('brings nothing back during a clean-up longer than the respawn timer', () => {
    const run = intoTheFight();
    for (const id of [GRAARDOR_ACTOR_ID, sergeantActorId('strongstack'), sergeantActorId('steelwill')]) {
      queueKill(run.engine, id);
    }
    run.step();
    const grimspike = sergeantActorId('grimspike');
    for (let tick = 0; tick < BANDOS_NORMAL_RESPAWN_TICKS + 20; tick++) {
      run.step();
      expect(living(run.world)).toEqual([grimspike]);
    }
    expect(phase(run.engine)).toBe('active');
    queueKill(run.engine, grimspike);
    run.step();
    expect(phase(run.engine)).toBe('resolving');
  });

  it('restarts mid-clean-up into a clean attempt, with the setup chosen for it', () => {
    const run = intoTheFight();
    queueKill(run.engine, GRAARDOR_ACTOR_ID);
    run.step();
    // Into the clean-up until a sergeant's attack is in the air and Graardor's death is playing.
    for (let tick = 0; tick < 10 && run.world.pendingHits.length === 0; tick++) run.step();
    expect(run.world.pendingHits.length).toBeGreaterThan(0);
    expect(run.world.getNpc(GRAARDOR_ACTOR_ID)?.alive).toBe(false);

    run.engine.setMechanicsConfig({
      ...run.engine.getMechanicsConfig(),
      [BANDOS_SERGEANTS_KEY]: false,
      [BANDOS_APPEARANCE_KEY]: 'south_east',
    });
    run.engine.reset([...BANDOS_PLAYER_START] as Coordinate);
    const fresh = worldOf(run.engine);
    expect(fresh.tick).toBe(0);
    expect(fresh.getNpcs()).toEqual([]);
    expect(fresh.pendingHits).toEqual([]);
    expect(run.engine.getEncounterOutcome()).toEqual({ phase: 'active' });
    expect(stage(run.engine)).toBe('lead_in');

    const t0 = run.encounter.bossSpawnTick;
    const advance = () => run.engine.advanceTick([...BANDOS_PLAYER_START] as Coordinate);
    while (fresh.tick < t0) advance();
    const [eastX, eastY] = GRAARDOR_APPEARANCE_OFFSETS.south_east;
    expect(fresh.getNpc(GRAARDOR_ACTOR_ID)?.position).toEqual([GRAARDOR_SPAWN[0] + eastX, GRAARDOR_SPAWN[1] + eastY]);
    while (fresh.tick < t0 + TRACE_SERGEANT_SPAWN_OFFSET_TICKS + 1) advance();
    expect(fresh.getNpcs().map((npc) => npc.id)).toEqual([GRAARDOR_ACTOR_ID]);
    queueKill(run.engine, GRAARDOR_ACTOR_ID);
    advance();
    expect(run.engine.getEncounterOutcome()).toMatchObject({
      phase: 'resolving',
      decisiveTick: fresh.tick,
      completionActorIds: [GRAARDOR_ACTOR_ID],
    });
  });

  it('ends the attempt if the player dies in the clean-up, even on the tick the last sergeant falls', () => {
    const run = intoTheFight({ infiniteHealth: false });
    for (const id of [GRAARDOR_ACTOR_ID, sergeantActorId('strongstack'), sergeantActorId('steelwill')]) {
      queueKill(run.engine, id);
    }
    run.step();
    const grimspike = sergeantActorId('grimspike');
    const player = run.world.getPlayer();
    if (!player) throw new Error('No player');
    queueKill(run.engine, grimspike);
    enqueueEnginePendingHit(run.engine, {
      sourceId: grimspike,
      targetId: player.id,
      style: 'range',
      attackKind: 'range_arrow',
      launchTick: run.world.tick - 1,
      impactTick: run.world.tick + 1,
      rolledDamage: player.vitals.hp,
      accuracySucceeded: true,
      sourceDeathPolicy: 'persist',
    });
    run.step();
    expect(player.alive).toBe(false);
    expect(run.world.getNpc(grimspike)?.alive).toBe(false);
    expect(phase(run.engine)).toBe('active');
    expect(run.engine.canAdvance()).toBe(false);
  });
});

describe('General Graardor against the archive captures (A-3282, A-1461)', () => {
  it('declares every graphic its cues send, so the scene and the trimmed cache carry them', () => {
    const sent = Object.values(BANDOS_SPOTANIMS).sort((a, b) => a - b);
    expect(sent).toEqual([85, 160, 166, 1202, 1203, 1216, 1217, 1219, 1220]);
    expect([...(BANDOS_RENDER_CONFIG.spotAnimIds ?? [])].sort((a, b) => a - b)).toEqual(sent);
  });

  it('reproduces a captured room entry tick for tick: his steps, his first attack, the sergeants', () => {
    const capture = CAPTURE_A3282;
    const run = startTraceRun({
      name: 'a3282-entry',
      seed: 1,
      options: { sergeantSpawnOffsetTicks: capture.sergeantsAddedTicksAfterGraardor, graardorStyles: ['melee'] },
    });
    while (run.nextTick() < 0) run.step(run.nextTick() === -2 ? [pray('melee')] : []);
    // The capture's player arrives on the tile inside the door on the tick Graardor is added, stands
    // a tick, then runs to the tile west of where Graardor stops. Tiles are region-local.
    const player = run.world.getPlayer();
    if (!player) throw new Error('No player');
    player.position = [48, 42];
    const rows: TraceRow[] = [];
    while (run.nextTick() <= 8) rows.push(run.step([run.nextTick() < 2 ? walk(48, 42) : walk(52, 43)]));

    // Added on his spawn tile; first step on the next tick; one tile a tick, diagonally (62 of 62).
    expect(rows.slice(0, 5).map((row) => row.bossAnchor)).toEqual([
      [56, 46],
      [55, 45],
      [54, 44],
      [53, 43],
      [53, 43],
    ]);
    expect(rows.slice(0, 4).map((row) => row.playerTile)).toEqual([
      [48, 42],
      [48, 42],
      [50, 42],
      [52, 43],
    ]);
    // He and the player arrive beside each other on the same tick; he attacks on the next (57 of 62).
    expect(rows.flatMap((row) => row.launches).filter((launch) => launch.source === 'graardor')[0]).toMatchObject({
      launchTick: 4,
      style: 'melee',
    });
    // The sergeants are added on their spawn tiles; the two with missiles attack on the next tick,
    // from the capture's own distances, and Strongstack steps and swings two ticks after he is added.
    const added = capture.sergeantsAddedTicksAfterGraardor;
    expect(at(rows, added - 1).sergeantTiles).toEqual({ strongstack: null, steelwill: null, grimspike: null });
    expect(at(rows, added).sergeantTiles).toEqual({
      strongstack: ROOM_SPAWNS.strongstack,
      steelwill: ROOM_SPAWNS.steelwill,
      grimspike: ROOM_SPAWNS.grimspike,
    });
    const first = added + capture.missileFirstAttackTicksAfterAdd;
    expect(at(rows, first).launches).toEqual([
      { source: 'steelwill', style: 'magic', launchTick: first, impactTick: first + 2, distance: 4 },
      { source: 'grimspike', style: 'ranged', launchTick: first, impactTick: first + 2, distance: 7 },
    ]);
    expect(at(rows, first).sergeantTiles.strongstack).toEqual([51, 45]);
    const swing = added + capture.strongstackFirstSwingTicksAfterAdd;
    expect(at(rows, swing).sergeantTiles.strongstack).toEqual([52, 44]);
    expect(at(rows, swing).launches).toContainEqual({
      source: 'strongstack',
      style: 'melee',
      launchTick: swing,
      impactTick: swing,
      distance: null,
    });
  });

  it('lets him step onto a sergeant in his way, as he does onto Strongstack in the normal-mode capture', () => {
    const { graardorStepsOntoStrongstack: step, playerTile } = CAPTURE_A1461;
    expect(step.graardorSouthWest).toEqual(step.strongstack);
    // The capture's last three ticks: the player on the tile inside the door, Strongstack beside
    // them to the north, Graardor coming down the west wall behind him.
    const run = startTraceRun({ name: 'a1461-overlap', seed: 1, options: { sergeantSpawnOffsetTicks: 0 } });
    while (run.nextTick() <= 0) run.step();
    const player = run.world.getPlayer();
    const boss = run.world.getNpc(GRAARDOR_ACTOR_ID);
    const strongstack = run.world.getNpc(sergeantActorId('strongstack'));
    if (!player || !boss || !strongstack) throw new Error('Missing actor');
    run.world.removeActor(sergeantActorId('steelwill'));
    run.world.removeActor(sergeantActorId('grimspike'));
    player.position = [playerTile[0], playerTile[1]];
    strongstack.position = [step.strongstack[0], step.strongstack[1]];
    strongstack.previousPosition = [step.strongstack[0], step.strongstack[1]];
    boss.position = [48, 45];
    boss.previousPosition = [48, 45];
    const here = walk(playerTile[0], playerTile[1]);
    expect(run.step([here]).bossAnchor).toEqual([48, 44]);
    const arrived = run.step([here]);
    // His south-west tile is Strongstack's tile, and he is beside the player.
    expect(arrived.bossAnchor).toEqual(step.graardorSouthWest);
    expect(arrived.sergeantTiles.strongstack).toEqual(step.strongstack);
  });
});

describe('General Graardor against capture K12: appearance, cycle and death', () => {
  const sergeantsAppearOn = (seed: number, options?: Parameters<typeof parseBandosOptions>[0]): number => {
    const encounter = new BandosEncounter(options ? parseBandosOptions(options) : undefined, seed);
    return encounter.sergeantSpawnTick - encounter.bossSpawnTick;
  };

  it('draws the sergeants zero to four ticks after Graardor from the seed, unless the options pin it', () => {
    const { sergeantCycleTicks, sergeantsAppearTicksAfterGraardor } = CAPTURE_K12;
    expect(BANDOS_SERGEANT_CYCLE_TICKS).toBe(sergeantCycleTicks);
    expect([...new Set(sergeantsAppearTicksAfterGraardor)].sort()).toEqual([0, 1, 3, 4]);
    const offsets = Array.from({ length: 200 }, (_, seed) => sergeantsAppearOn(seed));
    expect([...new Set(offsets)].sort()).toEqual([0, 1, 2, 3, 4]);
    // The seed decides it, and a reset to the same seed keeps it.
    expect(Array.from({ length: 200 }, (_, seed) => sergeantsAppearOn(seed))).toEqual(offsets);
    const encounter = new BandosEncounter(undefined, 11);
    const before = encounter.sergeantSpawnTick;
    encounter.reset({ encounterSeed: 12 });
    encounter.reset({ encounterSeed: 11 });
    expect(encounter.sergeantSpawnTick).toBe(before);
    expect(sergeantsAppearOn(11, { sergeantSpawnOffsetTicks: 3 })).toBe(3);
    // Grid Master's instanced room, five ticks every time (A-3282), stays reachable through the option.
    expect(sergeantsAppearOn(11, { sergeantSpawnOffsetTicks: CAPTURE_A3282.sergeantsAddedTicksAfterGraardor })).toBe(5);
  });

  it('adds the three sergeants together on the drawn tick', () => {
    const run = startTraceRun({ name: 'cycle', seed: 3, options: { sergeantSpawnOffsetTicks: null } });
    const offset = run.encounter.sergeantSpawnTick - run.encounter.bossSpawnTick;
    const rows: TraceRow[] = [];
    while (run.nextTick() <= 5) rows.push(run.step());
    for (const row of rows.filter(({ tick }) => tick >= 0)) {
      const present = SERGEANT_NAMES.filter((sergeant) => row.sergeantTiles[sergeant] !== null);
      expect(present).toEqual(row.tick >= offset ? [...SERGEANT_NAMES] : []);
    }
  });

  it.each([
    { choice: 'spawn', tile: [56, 46], firstSwing: null },
    { choice: 'south_east', tile: [57, 45], firstSwing: 6 },
    { choice: 'north_west', tile: [55, 47], firstSwing: 3 },
  ] as const)('appears $choice by the setup choice, and the same lap then takes a swing on $firstSwing', (testCase) => {
    const { choice, tile, firstSwing } = testCase;
    expect(GRAARDOR_APPEARANCE_OFFSETS[choice]).toEqual([tile[0] - GRAARDOR_SPAWN[0], tile[1] - GRAARDOR_SPAWN[1]]);
    const { rows } = runTrace({ ...CLEAN_LAP, mechanics: { [BANDOS_APPEARANCE_KEY]: choice }, lastTick: 12 });
    expect(at(rows, 0).bossAnchor).toEqual(tile);
    // He first steps on T1 wherever he appears (K12, 11 of 11).
    expect(at(rows, CAPTURE_K12.graardorFirstStepTick).bossAnchor).not.toEqual(tile);
    const swings = rows.flatMap((row) => row.launches).filter(({ source }) => source === 'graardor');
    // K12: T6 in both kills where he appeared south-east, T3 in the one where he appeared north-west.
    expect(swings[0]?.launchTick ?? null).toBe(firstSwing);
    const captured = CAPTURE_K12.replays.filter((kill) => kill.appearance === choice && kill.shots.startsWith('1@'));
    expect(captured.map((kill) => Number.parseInt(kill.graardorAttacks, 10) || null)).toEqual(
      captured.map(() => firstSwing),
    );
  });

  it('defaults to Random and draws the spawn tile by the captured counts', () => {
    const controls = buildBandosControls();
    const toggle = controls.mechanicsToggles.find(({ key }) => key === BANDOS_APPEARANCE_KEY);
    expect(toggle).toMatchObject({ setup: true });
    expect(toggle?.choices?.map(({ value }) => value)).toEqual(['spawn', 'mixed', 'south_east', 'north_west']);
    expect(controls.defaultMechanicsConfig[BANDOS_APPEARANCE_KEY]).toBe('mixed');
    expect(parseBandosAppearance('north_west')).toBe('north_west');
    expect(parseBandosAppearance('elsewhere')).toBe('spawn');
    expect(parseBandosAppearance(undefined)).toBe('spawn');
    expect(new BandosEncounter(undefined, 1).runStartMechanicsKeys).toContain(BANDOS_APPEARANCE_KEY);

    expect(GRAARDOR_APPEARANCE_CAPTURED_COUNTS).toEqual(CAPTURE_K12.appearances);
    const counts = { spawn: 0, south_east: 0, north_west: 0 };
    for (let seed = 0; seed < 1100; seed++) {
      const encounter = new BandosEncounter(undefined, seed);
      encounter.configureRunStart(controls.defaultMechanicsConfig);
      const [x, y] = encounter.graardorAppearanceTile;
      const name = (Object.keys(GRAARDOR_APPEARANCE_OFFSETS) as (keyof typeof counts)[]).find(
        (key) =>
          GRAARDOR_APPEARANCE_OFFSETS[key][0] === x - GRAARDOR_SPAWN[0] &&
          GRAARDOR_APPEARANCE_OFFSETS[key][1] === y - GRAARDOR_SPAWN[1],
      );
      if (!name) throw new Error(`Not a captured appearance: ${x},${y}`);
      counts[name] += 1;
    }
    // 8, 2 and 1 in 11, within sampling noise over 1,100 seeds.
    expect(counts.spawn).toBeGreaterThan(740);
    expect(counts.spawn).toBeLessThan(860);
    expect(counts.south_east).toBeGreaterThan(150);
    expect(counts.south_east).toBeLessThan(250);
    expect(counts.north_west).toBeGreaterThan(65);
    expect(counts.north_west).toBeLessThan(135);
  });

  it.each([
    { name: 'south-west of his centre', player: [54, 42], fromSouthWest: [1, 1] },
    { name: 'north-west of his centre', player: [54, 57], fromSouthWest: [1, 2] },
    { name: 'north-east of his centre, by the same rule', player: [58, 57], fromSouthWest: [2, 2] },
  ] as const)('starts the slam on his middle tile nearest a player $name', ({ player, fromSouthWest }) => {
    const { sourceTileFromSouthWest } = CAPTURE_K12.slam;
    expect(sourceTileFromSouthWest).toEqual({ playerSouthWest: [1, 1], playerNorthWest: [1, 2] });
    expect(CAPTURE_A3282.slam.sourceTileFromSouthWest).toEqual(sourceTileFromSouthWest.playerSouthWest);
    const southWest: Coordinate = [54, 47];
    expect(graardorSlamSource({ position: southWest, size: GRAARDOR_SIZE }, [...player])).toEqual([
      southWest[0] + fromSouthWest[0] + 0.5,
      southWest[1] + fromSouthWest[1] + 0.5,
    ]);
  });

  it.each([
    { name: 'three ticks after a kill on a tick he stepped', killTick: 2, steppedOnKill: true, afterKill: 3 },
    { name: 'the tick after a kill two ticks after his last step', killTick: 5, steppedOnKill: false, afterKill: 1 },
  ])('starts his death animation $name', ({ killTick, steppedOnKill, afterKill }) => {
    // K12: 10 deaths with a step on the kill tick, 2 with the last step two ticks before it.
    const { deathAnimation } = CAPTURE_K12;
    expect([deathAnimation.afterLastStep, deathAnimation.afterKillTick]).toEqual([3, 1]);
    // The player stands on Shoot-Altar: Graardor steps on T1, T2 and T3 and then stands beside him.
    const run = startTraceRun({
      name: 'death',
      seed: 2,
      mechanics: { bandosSergeants: false, bandosBossAttacks: false },
    });
    while (run.nextTick() < killTick) run.step();
    const boss = run.world.getNpc(GRAARDOR_ACTOR_ID);
    const player = run.world.getPlayer();
    if (!boss || !player) throw new Error('No fight');
    const [beforeX, beforeY] = boss.position;
    enqueueEnginePendingHit(run.engine, {
      sourceId: player.id,
      targetId: boss.id,
      style: 'range',
      attackKind: 'range_arrow',
      launchTick: run.world.tick - 1,
      impactTick: run.world.tick + 1,
      rolledDamage: boss.vitals.hp,
      accuracySucceeded: true,
    });
    expect(run.step().tick).toBe(killTick);
    expect(boss.vitals.hp).toBe(0);
    expect(boss.death).toMatchObject({ killTick: run.world.tick, processTick: run.world.tick + 1 });
    // Killed in his own hit pass, he keeps that turn: the step he was due is still taken.
    expect(boss.position[0] !== beforeX || boss.position[1] !== beforeY).toBe(steppedOnKill);
    expect(boss.deathAnimationTick).toBe(run.world.tick + afterKill);
  });
});
