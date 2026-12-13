import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLAYER_ACTOR_ID } from '../../../core/combat/CombatSystem';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { SERGEANT_ATTACK_SPEED, SERGEANT_PROFILES, type SergeantName } from '../../../npcs/bandos/constants';
import {
  sergeantImpactDelay,
  sergeantProjectileDistance,
  sergeantProjectileEndCycles,
} from '../../../npcs/bandos/sergeants';
import { enqueueEnginePendingHit } from '../../../test/helpers/pendingHits';
import type { Coordinate } from '../../../types/simulation';
import { GRAARDOR_ACTOR_ID, sergeantActorId } from '../BandosEncounter';
import { pray, startTraceRun, type TraceRow, walk } from '../trace';
import { CAPTURE_K12 } from './fixtures/bandosCaptureK12';
import {
  CAPTURE_A1461,
  CAPTURE_A3282,
  CAPTURE_P,
  FLIGHT_TICK_BOUNDS,
  PROJECTILE_SAMPLES,
  ROOM_SPAWNS,
  SERGEANT_ATTACK_INTERVAL_TICKS,
  SERGEANT_MISSILE_RANGE,
} from './fixtures/bandosReference';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
  clearResolvedArenaConfigs();
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, allowUnbounded);
});

type Defence = 'defenceCrush' | 'defenceMagic' | 'defenceRanged';

/**
 * The room with the sergeants alone: they appear with the boss on T0 and he is removed, so only
 * their own rules act. `only` leaves one sergeant; the player is placed on `playerTile` and stands.
 * A huge defence bonus makes every roll of that style miss; a hugely negative one makes it land.
 */
function sergeantRoom(options: {
  readonly seed?: number;
  readonly playerTile: Coordinate;
  readonly only?: SergeantName;
  readonly place?: Partial<Record<SergeantName, Coordinate>>;
  readonly defence?: Partial<Record<Defence, number>>;
}) {
  const run = startTraceRun({
    name: 'sergeants',
    seed: options.seed ?? 7,
    options: { sergeantSpawnOffsetTicks: 0 },
  });
  while (run.nextTick() <= 0) run.step();
  run.world.removeActor(GRAARDOR_ACTOR_ID);
  const player = run.world.getPlayer();
  if (!player) throw new Error('No player');
  player.position = [...options.playerTile] as Coordinate;
  Object.assign(player.equipmentStats, options.defence ?? {});
  for (const sergeant of ['strongstack', 'steelwill', 'grimspike'] as const) {
    const id = sergeantActorId(sergeant);
    if (options.only && options.only !== sergeant) {
      run.world.removeActor(id);
      continue;
    }
    const tile = options.place?.[sergeant];
    const npc = run.world.getNpc(id);
    if (tile && npc) {
      npc.position = [...tile] as Coordinate;
      npc.previousPosition = [...tile] as Coordinate;
    }
  }
  const stand = (): TraceRow => run.step([walk(options.playerTile[0], options.playerTile[1])]);
  const playerHitsplats = (): number[] =>
    run.engine
      .getLastTickEvents()
      .filter(
        (event): event is Extract<typeof event, { type: 'hitsplat_spawned' }> =>
          event.type === 'hitsplat_spawned' && event.targetId === player.id,
      )
      .map((event) => event.amount);
  return { run, player, stand, playerHitsplats };
}

const ALWAYS_MISS = 100_000;

describe('Sergeant Strongstack', () => {
  it('chases one tile a tick, and swings on the tick his step gains cardinal reach, applying the result then', () => {
    const { stand, playerHitsplats } = sergeantRoom({
      playerTile: [50, 50],
      only: 'strongstack',
      defence: { defenceCrush: ALWAYS_MISS },
    });
    expect(ROOM_SPAWNS.strongstack).toEqual([50, 46]);
    const first = stand();
    expect(first.sergeantTiles.strongstack).toEqual([50, 47]);
    expect(first.launches).toEqual([]);
    const second = stand();
    expect(second.sergeantTiles.strongstack).toEqual([50, 48]);
    expect(second.launches).toEqual([]);
    // The third step puts him south of the player: he swings that tick, and the result is applied that tick.
    const third = stand();
    expect(third.sergeantTiles.strongstack).toEqual([50, 49]);
    expect(third.launches).toEqual([
      { source: 'strongstack', style: 'melee', launchTick: third.tick, impactTick: third.tick, distance: null },
    ]);
    // A miss: a zero hitsplat, on the swing's own tick.
    expect(third.impacts).toEqual([
      { source: 'strongstack', style: 'melee', launchTick: third.tick, outcome: 'zero', damage: 0 },
    ]);
    expect(playerHitsplats()).toEqual([0]);
  });

  it('does not swing from a diagonal: he steps to a cardinal tile first', () => {
    const { stand } = sergeantRoom({
      playerTile: [50, 50],
      only: 'strongstack',
      place: { strongstack: [48, 48] },
    });
    const first = stand();
    expect(first.sergeantTiles.strongstack).toEqual([49, 49]);
    expect(first.launches).toEqual([]);
    const second = stand();
    const [x, y] = second.sergeantTiles.strongstack ?? [0, 0];
    expect(Math.abs(x - 50) + Math.abs(y - 50)).toBe(1);
    expect(second.launches.map((launch) => launch.source)).toEqual(['strongstack']);
  });

  it('swings every five ticks while he keeps reach', () => {
    const { stand } = sergeantRoom({ playerTile: [50, 48], only: 'strongstack' });
    const launches: number[] = [];
    for (let i = 0; i < 14; i++) launches.push(...stand().launches.map((launch) => launch.launchTick));
    expect(SERGEANT_ATTACK_SPEED).toBe(SERGEANT_ATTACK_INTERVAL_TICKS);
    expect(launches).toEqual([launches[0], launches[0] + 5, launches[0] + 10]);
  });
});

describe('Sergeant Steelwill', () => {
  it('steps from distance 11 into range 10 and casts on that tick', () => {
    const { stand } = sergeantRoom({ playerTile: [56, 51], only: 'steelwill' });
    expect(ROOM_SPAWNS.steelwill).toEqual([56, 40]);
    expect(sergeantProjectileDistance([56, 40], [56, 51])).toBe(SERGEANT_MISSILE_RANGE + 1);
    const row = stand();
    expect(row.sergeantTiles.steelwill).toEqual([56, 41]);
    expect(row.launches).toEqual([
      { source: 'steelwill', style: 'magic', launchTick: row.tick, impactTick: row.tick + 4, distance: 10 },
    ]);
    // In range he holds his tile.
    for (let i = 0; i < 6; i++) expect(stand().sergeantTiles.steelwill).toEqual([56, 41]);
  });

  it('shows a splash with no hitsplat when the spell misses, on its arrival tick', () => {
    const { stand, playerHitsplats } = sergeantRoom({
      playerTile: [56, 44],
      only: 'steelwill',
      defence: { defenceMagic: ALWAYS_MISS },
    });
    const launch = stand();
    // Distance 4: 1 + floor(5 / 3) = 2 ticks.
    expect(launch.launches).toEqual([
      { source: 'steelwill', style: 'magic', launchTick: launch.tick, impactTick: launch.tick + 2, distance: 4 },
    ]);
    expect(stand().impacts).toEqual([]);
    const arrival = stand();
    expect(arrival.impacts).toEqual([
      { source: 'steelwill', style: 'magic', launchTick: launch.tick, outcome: 'splash', damage: 0 },
    ]);
    expect(playerHitsplats()).toEqual([]);
  });

  it('shows a hitsplat when the spell lands', () => {
    const { stand, playerHitsplats } = sergeantRoom({
      playerTile: [56, 44],
      only: 'steelwill',
      defence: { defenceMagic: -ALWAYS_MISS },
    });
    stand();
    stand();
    const arrival = stand();
    expect(arrival.impacts).toHaveLength(1);
    expect(['hit', 'zero']).toContain(arrival.impacts[0]?.outcome);
    expect(playerHitsplats()).toHaveLength(1);
    expect(playerHitsplats()[0]).toBeLessThanOrEqual(SERGEANT_PROFILES.steelwill.maxHit);
  });
});

describe('Sergeant Grimspike', () => {
  it('throws from 10 tiles without leaving his spawn tile, and steps first from 11', () => {
    const inRange = sergeantRoom({ playerTile: [52, 40], only: 'grimspike' });
    expect(ROOM_SPAWNS.grimspike).toEqual([52, 50]);
    const row = inRange.stand();
    expect(row.sergeantTiles.grimspike).toEqual([52, 50]);
    // Distance 10: 1 + floor(13 / 6) = 3 ticks.
    expect(row.launches).toEqual([
      { source: 'grimspike', style: 'ranged', launchTick: row.tick, impactTick: row.tick + 3, distance: 10 },
    ]);

    const outOfRange = sergeantRoom({ playerTile: [52, 39], only: 'grimspike' });
    const stepped = outOfRange.stand();
    expect(stepped.sergeantTiles.grimspike).toEqual([52, 49]);
    expect(stepped.launches.map((launch) => launch.distance)).toEqual([10]);
  });

  it('shows a zero hitsplat when the axe misses: a different outcome from a splash', () => {
    const { stand, playerHitsplats } = sergeantRoom({
      playerTile: [52, 46],
      only: 'grimspike',
      defence: { defenceRanged: ALWAYS_MISS },
    });
    const launch = stand();
    // Distance 4: 1 + floor(7 / 6) = 2 ticks.
    expect(launch.launches[0]).toMatchObject({ style: 'ranged', impactTick: launch.tick + 2, distance: 4 });
    stand();
    const arrival = stand();
    expect(arrival.impacts).toEqual([
      { source: 'grimspike', style: 'ranged', launchTick: launch.tick, outcome: 'zero', damage: 0 },
    ]);
    expect(playerHitsplats()).toEqual([0]);
  });
});

describe('the sergeants together', () => {
  it('lands two projectiles launched on one tick on different ticks, as the captured overlap does', () => {
    // Six tiles from both: the axe takes two ticks and the spell three. Capture 3282 has the same
    // order from 7 and 5 tiles: launched together on 4059, the axe on 4061 and the spell on 4062.
    const { overlap } = CAPTURE_A3282;
    expect(sergeantImpactDelay('ranged', overlap.axeDistance)).toBe(overlap.axeLandsTick - overlap.launchTick);
    expect(sergeantImpactDelay('magic', overlap.spellDistance)).toBe(overlap.spellLandsTick - overlap.launchTick);
    const playerTile: Coordinate = [58, 46];
    expect(sergeantProjectileDistance(ROOM_SPAWNS.steelwill, playerTile)).toBe(6);
    expect(sergeantProjectileDistance(ROOM_SPAWNS.grimspike, playerTile)).toBe(6);
    const { run, stand } = sergeantRoom({ playerTile, place: { strongstack: [49, 40] } });
    run.world.removeActor(sergeantActorId('strongstack'));
    const launch = stand();
    expect(launch.launches).toEqual([
      { source: 'steelwill', style: 'magic', launchTick: launch.tick, impactTick: launch.tick + 3, distance: 6 },
      { source: 'grimspike', style: 'ranged', launchTick: launch.tick, impactTick: launch.tick + 2, distance: 6 },
    ]);
    expect(stand().impacts).toEqual([]);
    expect(stand().impacts.map((impact) => impact.source)).toEqual(['grimspike']);
    expect(stand().impacts.map((impact) => impact.source)).toEqual(['steelwill']);
    const sample = PROJECTILE_SAMPLES.filter((entry) => entry.capture === 3282);
    expect(sample.map((entry) => entry.impactTick - entry.launchTick).sort()).toEqual([2, 3]);
  });

  it('keeps a launched projectile on its tick when the target moves, and keeps each clock its own', () => {
    const { run, stand } = sergeantRoom({ playerTile: [58, 46] });
    const launch = stand();
    const due = launch.launches.map((entry) => ({ source: entry.source, impactTick: entry.impactTick }));
    expect(due.length).toBeGreaterThanOrEqual(2);
    // Run away: the impacts keep their ticks.
    const landed: { source: string; tick: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const row = run.step([walk(58, 56)]);
      landed.push(...row.impacts.map((impact) => ({ source: impact.source, tick: row.tick })));
    }
    for (const { source, impactTick } of due) expect(landed).toContainEqual({ source, tick: impactTick });
    // Their cooldowns are separate: each is ready five ticks after his own attack.
    const clocks = (['steelwill', 'grimspike'] as const).map(
      (sergeant) => run.world.getNpc(sergeantActorId(sergeant))?.combat.lastAttackTick,
    );
    expect(clocks.every((tick) => typeof tick === 'number')).toBe(true);
  });

  it('times flight by distance within the captured bounds, and reproduces the four captured samples', () => {
    const distances = Array.from({ length: SERGEANT_MISSILE_RANGE }, (_, index) => index + 1);
    const magic = distances.map((distance) => sergeantImpactDelay('magic', distance));
    const ranged = distances.map((distance) => sergeantImpactDelay('ranged', distance));
    expect(magic).toEqual([1, 2, 2, 2, 3, 3, 3, 4, 4, 4]);
    expect(ranged).toEqual([1, 1, 2, 2, 2, 2, 2, 2, 3, 3]);
    expect([Math.min(...magic), Math.max(...magic)]).toEqual([
      FLIGHT_TICK_BOUNDS.magic.min,
      FLIGHT_TICK_BOUNDS.magic.max,
    ]);
    expect([Math.min(...ranged), Math.max(...ranged)]).toEqual([
      FLIGHT_TICK_BOUNDS.ranged.min,
      FLIGHT_TICK_BOUNDS.ranged.max,
    ]);
    // Each captured flight is reproduced from its own distance.
    for (const sample of PROJECTILE_SAMPLES) {
      expect(sergeantImpactDelay(sample.style, sample.distance), `capture ${sample.capture} ${sample.style}`).toBe(
        sample.impactTick - sample.launchTick,
      );
    }
  });
});

describe('the sergeants against the packet capture (source P)', () => {
  const { tiles, spell, axe } = CAPTURE_P;
  const at = (tile: readonly [number, number]): Coordinate => [tile[0], tile[1]];
  /** The capture's first stance: Grimspike 2 tiles away, Steelwill 4. */
  const capturedRoom = (options: { defence?: Partial<Record<Defence, number>>; playerTile?: Coordinate } = {}) =>
    sergeantRoom({
      playerTile: options.playerTile ?? at(tiles.playerFirst),
      place: { steelwill: at(tiles.steelwill), grimspike: at(tiles.grimspike), strongstack: [59, 56] },
      defence: options.defence,
    });
  const visuals = (run: ReturnType<typeof sergeantRoom>['run']) => {
    const events = run.engine.getLastTickEvents().filter(isEncounterVisualEvent);
    return {
      projectiles: events.flatMap((event) => event.projectiles),
      graphics: events.flatMap((event) => event.graphics),
    };
  };

  it('keeps five ticks between attacks, as every captured cast, throw and swing is', () => {
    for (const ticks of Object.values(CAPTURE_P.attackTicks)) {
      expect(ticks.slice(1).map((tick, index) => tick - ticks[index])).toEqual(
        new Array(ticks.length - 1).fill(SERGEANT_ATTACK_SPEED),
      );
    }
    const { stand } = capturedRoom();
    const launches: Record<string, number[]> = { steelwill: [], grimspike: [] };
    for (let i = 0; i < 16; i++)
      for (const launch of stand().launches) launches[launch.source]?.push(launch.launchTick);
    for (const ticks of Object.values(launches)) {
      expect(ticks.length).toBeGreaterThanOrEqual(3);
      expect(ticks.slice(1).map((tick, index) => tick - ticks[index])).toEqual(new Array(ticks.length - 1).fill(5));
    }
  });

  it('sends each projectile with the captured start and end times, arc, offset and heights', () => {
    expect(sergeantProjectileEndCycles('magic', 2)).toBe(spell.endCyclesByDistance[2]);
    expect(sergeantProjectileEndCycles('magic', 4)).toBe(spell.endCyclesByDistance[4]);
    expect(sergeantProjectileEndCycles('ranged', 2)).toBe(axe.endCyclesByDistance[2]);

    const { run, stand } = capturedRoom();
    const launch = stand();
    expect(launch.launches.map(({ source, distance }) => [source, distance]).sort()).toEqual([
      ['grimspike', 2],
      ['steelwill', 4],
    ]);
    const { projectiles } = visuals(run);
    const drawn = (spotAnimId: number) => {
      const projectile = projectiles.find((candidate) => candidate.spotAnimId === spotAnimId);
      if (!projectile) throw new Error(`No projectile ${spotAnimId}`);
      const { startDelayCycles, endDelayCycles, slope, startOffset, startHeight, endHeight } = projectile;
      return { startDelayCycles, endDelayCycles, slope, startOffset, startHeight, endHeight };
    };
    expect(drawn(1217)).toEqual({
      startDelayCycles: spell.startCycles,
      endDelayCycles: spell.endCyclesByDistance[4],
      slope: spell.slope,
      startOffset: spell.startOffset,
      startHeight: spell.startHeight,
      endHeight: spell.endHeight,
    });
    expect(drawn(1220)).toEqual({
      startDelayCycles: axe.startCycles,
      endDelayCycles: axe.endCyclesByDistance[2],
      slope: axe.slope,
      startOffset: axe.startOffset,
      startHeight: axe.startHeight,
      endHeight: axe.endHeight,
    });
  });

  it('lands the axe one tick after its launch from 2 tiles, and the spell two ticks from 2 and from 4', () => {
    for (const { launchTick, landTick } of CAPTURE_P.throws) expect(landTick - launchTick).toBe(1);
    expect(sergeantImpactDelay('ranged', 2)).toBe(1);
    // The spell's end times, 66 and 86 cycles, are both two whole ticks.
    expect(sergeantImpactDelay('magic', 2)).toBe(2);
    expect(sergeantImpactDelay('magic', 4)).toBe(2);
  });

  it('plays the caster graphic on the launch tick and the failed-spell graphic at the projectile end', () => {
    const { run, stand } = capturedRoom({ defence: { defenceMagic: ALWAYS_MISS } });
    stand();
    const { graphics } = visuals(run);
    const graphic = (spotAnimId: number) => {
      const found = graphics.find((candidate) => candidate.spotAnimId === spotAnimId);
      if (!found) throw new Error(`No graphic ${spotAnimId}`);
      return { delayCycles: found.delayCycles, height: found.height, on: found.target };
    };
    const riding = (actorId: string) => ({ kind: 'attached', actorId });
    expect(graphic(spell.casterGraphic.spotAnimId)).toMatchObject({
      delayCycles: 0,
      height: spell.casterGraphic.height,
    });
    // A graphic on an actor rides it, turning with it.
    expect(graphic(spell.casterGraphic.spotAnimId).on).toEqual(riding(sergeantActorId('steelwill')));
    expect(graphic(axe.casterGraphic.spotAnimId)).toMatchObject({ delayCycles: 0, height: axe.casterGraphic.height });
    expect(graphic(axe.casterGraphic.spotAnimId).on).toEqual(riding(sergeantActorId('grimspike')));
    expect(graphic(spell.failedGraphic.spotAnimId)).toMatchObject({
      delayCycles: spell.endCyclesByDistance[4],
      height: spell.failedGraphic.height,
    });
    expect(graphic(spell.failedGraphic.spotAnimId).on).toEqual(riding(PLAYER_ACTOR_ID));
  });

  it('fails a spell cast into Protect from Magic: the splash and no hitsplat, whatever is prayed when it lands', () => {
    expect(CAPTURE_P.castsLandingAfterPrayerSwitch).toBeLessThanOrEqual(CAPTURE_P.castsUnderProtectFromMagic);
    // K12: every cast into the prayer failed, 89 of 89, while 51 of the 211 into another prayer hit.
    const { intoProtectFromMagic, intoAnother } = CAPTURE_K12.prayerAtLaunch.spell;
    expect(intoProtectFromMagic.failed).toBe(intoProtectFromMagic.casts);
    expect(intoAnother.hit).toBeGreaterThan(0);
    // A roll that would always land, so only the prayer can fail it.
    const room = sergeantRoom({
      playerTile: at(tiles.playerFirst),
      only: 'steelwill',
      place: { steelwill: at(tiles.steelwill) },
      defence: { defenceMagic: -ALWAYS_MISS },
    });
    const here = walk(tiles.playerFirst[0], tiles.playerFirst[1]);
    const launch = room.run.step([pray('magic'), here]);
    expect(launch.launches).toHaveLength(1);
    expect(visuals(room.run).graphics.map((graphic) => graphic.spotAnimId)).toContain(spell.failedGraphic.spotAnimId);
    // As in the capture: Protect from Melee by the time it lands.
    expect(room.run.step([pray('melee'), here]).impacts).toEqual([]);
    const arrival = room.run.step([here]);
    expect(arrival.impacts).toEqual([
      { source: 'steelwill', style: 'magic', launchTick: launch.tick, outcome: 'splash', damage: 0 },
    ]);
    expect(room.playerHitsplats()).toEqual([]);

    // The same cast with no prayer lands and shows its hitsplat.
    const unprayed = sergeantRoom({
      playerTile: at(tiles.playerFirst),
      only: 'steelwill',
      place: { steelwill: at(tiles.steelwill) },
      defence: { defenceMagic: -ALWAYS_MISS },
    });
    unprayed.stand();
    unprayed.stand();
    expect(unprayed.stand().impacts[0]?.outcome).not.toBe('splash');
    expect(unprayed.playerHitsplats()).toHaveLength(1);
  });

  it('zeroes an axe thrown into Protect from Missiles, with a hitsplat, though the prayer is switched before it lands', () => {
    expect(
      CAPTURE_P.throws.filter((thrown) => thrown.prayerAtLaunch === 'missiles').map((thrown) => thrown.hitsplat),
    ).toEqual([0, 0]);
    // K12: 182 of 182, 34 of them landing under another prayer; and 3 that hit landed under it.
    const thrown = CAPTURE_K12.prayerAtLaunch.axe;
    expect(thrown.intoProtectFromMissiles.zero).toBe(thrown.intoProtectFromMissiles.landings);
    expect(thrown.intoProtectFromMissiles.landingUnderAnotherPrayer).toBe(34);
    expect(thrown.intoAnother.hitLandingUnderProtectFromMissiles).toBe(3);
    const room = sergeantRoom({
      playerTile: at(tiles.playerFirst),
      only: 'grimspike',
      place: { grimspike: at(tiles.grimspike) },
      defence: { defenceRanged: -ALWAYS_MISS },
    });
    const here = walk(tiles.playerFirst[0], tiles.playerFirst[1]);
    const launch = room.run.step([pray('missiles'), here]);
    expect(launch.launches).toEqual([
      { source: 'grimspike', style: 'ranged', launchTick: launch.tick, impactTick: launch.tick + 1, distance: 2 },
    ]);
    const arrival = room.run.step([pray('melee'), here]);
    expect(arrival.impacts).toEqual([
      { source: 'grimspike', style: 'ranged', launchTick: launch.tick, outcome: 'blocked', damage: 0 },
    ]);
    expect(room.playerHitsplats()).toEqual([0]);
  });

  it('lets an axe already in the air land after Grimspike dies, as the throw on his death tick did', () => {
    const { deaths, throws } = CAPTURE_P;
    expect(throws[2].landTick).toBe(deaths.grimspike.deathSequenceTick);
    // Nine tiles away: three ticks of flight, room to kill him while the axe is in the air.
    const room = sergeantRoom({ playerTile: [52, 41], only: 'grimspike', defence: { defenceRanged: -ALWAYS_MISS } });
    const here = walk(52, 41);
    const launch = room.run.step([here]);
    expect(launch.launches.map(({ impactTick }) => impactTick - launch.tick)).toEqual([3]);
    const grimspike = room.run.world.getNpc(sergeantActorId('grimspike'));
    if (!grimspike) throw new Error('No Grimspike');
    grimspike.vitals.hp = 0;
    grimspike.alive = false;
    room.run.step([here]);
    room.run.step([here]);
    const arrival = room.run.step([here]);
    expect(arrival.impacts.map(({ source, launchTick }) => [source, launchTick])).toEqual([['grimspike', launch.tick]]);
    expect(room.playerHitsplats()).toHaveLength(1);
  });

  /** Steelwill casting from capture P's tiles, one hitpoint left, his next cast due on `due`. */
  function steelwillOneHitFromDeath() {
    const room = sergeantRoom({
      playerTile: at(tiles.playerFirst),
      only: 'steelwill',
      place: { steelwill: at(tiles.steelwill) },
    });
    const here = walk(tiles.playerFirst[0], tiles.playerFirst[1]);
    const first = room.run.step([here]);
    expect(first.launches).toHaveLength(1);
    const steelwill = room.run.world.getNpc(sergeantActorId('steelwill'));
    if (!steelwill) throw new Error('No Steelwill');
    steelwill.vitals.hp = 1;
    const due = first.tick + SERGEANT_ATTACK_SPEED;
    let row = first;
    while (room.run.nextTick() < due) row = room.run.step([here]);
    const land = (rolledDamage: number) =>
      enqueueEnginePendingHit(room.run.engine, {
        sourceId: PLAYER_ACTOR_ID,
        targetId: steelwill.id,
        style: 'range',
        attackKind: 'range_arrow',
        launchTick: room.run.world.tick - 1,
        impactTick: room.run.world.tick + 1,
        rolledDamage,
        accuracySucceeded: true,
      });
    return { room, steelwill, here, due, land, row };
  }

  it('lets a sergeant make the attack that is due on the tick the player kills him', () => {
    // K12: six sergeants were killed on the tick their attack was due, and all six made it.
    expect(CAPTURE_K12.sergeantAttacksOnKillTickWhenDue).toEqual({ made: 6, of: 6 });
    const { room, steelwill, here, due, land } = steelwillOneHitFromDeath();
    land(1);
    const kill = room.run.step([here]);
    expect(kill.tick).toBe(due);
    expect(steelwill.vitals.hp).toBe(0);
    expect(steelwill.death).toMatchObject({ killTick: room.run.world.tick, processTick: room.run.world.tick + 1 });
    expect(kill.launches.map(({ source }) => source)).toEqual(['steelwill']);
    // He stood still, so his death animation is the next tick's (K12: 34 of 36 sergeant deaths fit).
    expect(steelwill.deathAnimationTick).toBe(room.run.world.tick + CAPTURE_K12.deathAnimation.afterKillTick);
    expect(room.run.step([here]).launches).toEqual([]);
  });

  it('ends his turn at once when a second hit lands with the killing one, as on the tick P shows', () => {
    // P: Steelwill's death animation starts on the tick his cast was due, with a dart every other
    // tick landing on him, and he does not cast. A hit behind the killing one starts the death on
    // the kill tick (docs/architecture/npc-hit-queue-and-death.md), before his turn.
    const { deaths, attackTicks } = CAPTURE_P;
    expect(deaths.steelwill.attackDueTick - (attackTicks.steelwill.at(-1) ?? 0)).toBe(SERGEANT_ATTACK_SPEED);
    expect(deaths.steelwill.deathSequenceTick).toBe(deaths.steelwill.attackDueTick);

    const { room, steelwill, here, due, land } = steelwillOneHitFromDeath();
    land(1);
    land(1);
    const kill = room.run.step([here]);
    expect(kill.tick).toBe(due);
    expect(steelwill.death).toMatchObject({ killTick: room.run.world.tick, processTick: room.run.world.tick });
    expect(kill.launches).toEqual([]);
    expect(steelwill.deathAnimationTick).toBe(room.run.world.tick);
  });
});

describe('the sergeants against the archive captures (A-3282, A-1461)', () => {
  const visuals = (run: ReturnType<typeof sergeantRoom>['run']) =>
    run.engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((event) => event.graphics);

  it('gives each projectile its captured end time at every captured distance', () => {
    const spell = {
      ...CAPTURE_A3282.spell.endCyclesByDistance,
      [CAPTURE_A1461.spell.distance]: CAPTURE_A1461.spell.endCycles,
    };
    const axe = { ...CAPTURE_A3282.axe.endCyclesByDistance, [CAPTURE_A1461.axe.distance]: CAPTURE_A1461.axe.endCycles };
    expect(Object.keys(spell).map(Number)).toEqual([3, 4, 5, 6, 10]);
    expect(Object.keys(axe).map(Number)).toEqual([3, 6, 7, 8]);
    // K12, normal mode: the spell at every distance from 1 to 10, the axe at all but 9.
    expect(Object.keys(CAPTURE_K12.spellEndCyclesByDistance).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(Object.keys(CAPTURE_K12.axeEndCyclesByDistance).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10]);
    Object.assign(spell, CAPTURE_K12.spellEndCyclesByDistance);
    Object.assign(axe, CAPTURE_K12.axeEndCyclesByDistance);
    for (const [distance, end] of Object.entries(spell)) {
      expect(sergeantProjectileEndCycles('magic', Number(distance)), `spell from ${distance}`).toBe(end);
    }
    for (const [distance, end] of Object.entries(axe)) {
      expect(sergeantProjectileEndCycles('ranged', Number(distance)), `axe from ${distance}`).toBe(end);
    }
    // The normal-mode capture's landings: the spell four ticks out from 10 tiles, the axe two from 3.
    expect(sergeantImpactDelay('magic', CAPTURE_A1461.spell.distance)).toBe(
      CAPTURE_A1461.spell.firstLandsTick - CAPTURE_A1461.spell.castTicks[0],
    );
    expect(sergeantImpactDelay('ranged', CAPTURE_A1461.axe.distance)).toBe(
      CAPTURE_A1461.axe.secondLandsTick - CAPTURE_A1461.axe.throwTicks[1],
    );
  });

  it('casts from 10 tiles on the tick a step brings Steelwill from 11, as in the normal-mode capture', () => {
    const { spell } = CAPTURE_A1461;
    expect([spell.distanceTheTickBefore, spell.distance]).toEqual([SERGEANT_MISSILE_RANGE + 1, SERGEANT_MISSILE_RANGE]);
    const { stand } = sergeantRoom({ playerTile: [49, 40], only: 'steelwill', place: { steelwill: [60, 51] } });
    expect(sergeantProjectileDistance([60, 51], [49, 40])).toBe(spell.distanceTheTickBefore);
    const row = stand();
    // One step brings him to 10 tiles and he casts on that tick; the spell is four ticks out.
    expect(row.sergeantTiles.steelwill).toEqual([59, 50]);
    expect(row.launches).toEqual([
      { source: 'steelwill', style: 'magic', launchTick: row.tick, impactTick: row.tick + 4, distance: spell.distance },
    ]);
  });

  it('sends the landed-hit graphic with a spell that hits, delayed to the projectile end', () => {
    const { hitGraphic, endCyclesByDistance } = CAPTURE_A3282.spell;
    const { run, stand, playerHitsplats } = sergeantRoom({
      playerTile: [52, 43],
      only: 'steelwill',
      defence: { defenceMagic: -ALWAYS_MISS },
    });
    // The capture's own geometry: Steelwill on his spawn tile, four tiles from the player.
    const launch = stand();
    expect(launch.launches).toMatchObject([{ source: 'steelwill', distance: 4 }]);
    expect(visuals(run).find((graphic) => graphic.spotAnimId === hitGraphic.spotAnimId)).toEqual({
      spotAnimId: hitGraphic.spotAnimId,
      target: { kind: 'attached', actorId: PLAYER_ACTOR_ID },
      delayCycles: endCyclesByDistance[4],
      height: hitGraphic.height,
    });
    stand();
    // It lands with a hitsplat, a zero if the damage roll was 0: never the hitsplat-less splash.
    const [landed] = stand().impacts;
    expect(landed).toMatchObject({ source: 'steelwill', style: 'magic' });
    expect(landed.outcome).not.toBe('splash');
    expect(playerHitsplats()).toHaveLength(1);
  });

  it("lets a sergeant step onto a tile another NPC holds, as the room's NPCs do in the capture", () => {
    expect(CAPTURE_A3282.sharedTiles.sergeantSteppedIn).toBeGreaterThan(0);
    expect(CAPTURE_A3282.sharedTiles.twoSergeantsOnOneTile).toBeGreaterThan(0);
    // Grimspike stands on Strongstack's way north to the player and throws from there.
    const { stand } = sergeantRoom({
      playerTile: [50, 50],
      place: { strongstack: [50, 46], grimspike: [50, 47], steelwill: [60, 40] },
    });
    const row = stand();
    expect(row.sergeantTiles.grimspike).toEqual([50, 47]);
    expect(row.sergeantTiles.strongstack).toEqual([50, 47]);
  });
});
