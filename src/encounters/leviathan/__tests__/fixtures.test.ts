import { describe, expect, it } from 'vitest';
import { LEVIATHAN_WOUND_RANGED_MINIMUM_PERCENT } from '../constants';
import { PATHFINDER_RANGED_MINIMUM_PERCENT } from '../pathfinder';
import {
  LEVIATHAN_AREA_RANGED_HITS,
  LEVIATHAN_AWAKENED_BITE_EXPOSURES,
  LEVIATHAN_LIGHTNING,
  LEVIATHAN_PATHFINDER,
  LEVIATHAN_PLUS,
  LEVIATHAN_SMOKE,
  LEVIATHAN_STUNS,
  LEVIATHAN_TORNADO,
  LEVIATHAN_VOLLEYS,
  LEVIATHAN_WOUND_HITS,
  LEVIATHAN_WOUND_LAUNCHES,
} from './fixtures/leviathanCapture';

const chebyshev = (a: readonly number[], b: readonly number[]) =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

describe('Leviathan recorded facts', () => {
  it('counts the orbs of every volley and spaces them by the step gap', () => {
    for (const volleys of [LEVIATHAN_VOLLEYS.R1, LEVIATHAN_VOLLEYS.R2]) {
      for (const volley of volleys) {
        expect(volley.orbTicks).toHaveLength(volley.orbs);
        expect(volley.orbTicks[0]).toBe(volley.firstOrb);
        expect(volley.orbTicks[volley.orbs - 1]).toBe(volley.lastOrb);
        const cadence = volley.orbTicks.slice(volley.leadOrbs ?? 0);
        for (let i = 1; i < cadence.length; i++) expect(cadence[i] - cadence[i - 1]).toBe(volley.gapTicks);
      }
    }
    expect(LEVIATHAN_VOLLEYS.R1.map((v) => v.orbs)).toEqual([6, 8, 8, 12, 10, 10]);
    expect(LEVIATHAN_VOLLEYS.R1.map((v) => v.gapTicks)).toEqual([3, 2, 2, 1, 1, 1]);
    expect(LEVIATHAN_VOLLEYS.R1.map((v) => v.flightCycles)).toEqual([120, 120, 90, 60, 60, 30]);
  });

  it('drops the debris after each R1 volley and after the R2 step-3 run', () => {
    for (const volley of LEVIATHAN_VOLLEYS.R1) expect(volley.debris).toBeGreaterThan(volley.lastOrb);
    const step3 = LEVIATHAN_VOLLEYS.R2[1];
    expect(step3.debris).toBe(470);
    expect(step3.debris).toBe(step3.lastOrb + 2);
  });

  it('lands each wound hit 9 to 11 ticks after a stun message, specials alternating from Lightning', () => {
    const { stunMessages, woundHits, specials } = LEVIATHAN_STUNS;
    expect(woundHits).toHaveLength(specials.length);
    woundHits.forEach((hit, i) => {
      const delay = hit - Math.max(...stunMessages.filter((tick) => tick < hit));
      expect(delay).toBeGreaterThanOrEqual(9);
      expect(delay).toBeLessThanOrEqual(11);
      expect(specials[i]).toBe(i % 2 === 0 ? 'Lightning' : 'Smoke');
    });
  });

  it('launches every wound attack 4 to 9 ticks after its stun message, 7 of them on the 9th', () => {
    const wounds = LEVIATHAN_WOUND_LAUNCHES.flatMap(({ wound }) => (wound === null ? [] : [wound]));
    expect(wounds).toHaveLength(91);
    expect(Math.min(...wounds)).toBe(4);
    expect(Math.max(...wounds)).toBe(9);
    expect(wounds.filter((offset) => offset === 9)).toHaveLength(7);
    // Every later attack came after a wound had broken the stun, but one unexplained stun with no wound.
    expect(LEVIATHAN_WOUND_LAUNCHES.filter(({ wound }) => wound === null)).toEqual([
      { source: '2026-11-26 15:46', stunTick: 51, wound: null, others: [7] },
    ]);
    for (const { wound, others } of LEVIATHAN_WOUND_LAUNCHES) {
      if (wound !== null) for (const other of others) expect(other).toBeGreaterThan(wound);
    }
  });

  it('records 76 Awakened attacks with the player beside the pool, none of them a bite', () => {
    const attacks = LEVIATHAN_AWAKENED_BITE_EXPOSURES.flatMap(({ attackTicks }) => attackTicks);
    expect(attacks).toHaveLength(76);
    // One in eight (the old fit) would leave none in 76 about once in 26,000 runs.
    expect((7 / 8) ** attacks.length).toBeLessThan(1e-4);
  });

  it('puts almost no wound hit near 65% of the max hit, and none of the ranged hits in the area on 20%', () => {
    const wounds = LEVIATHAN_WOUND_HITS.flatMap(({ hits, maxHit }) => hits.map((hit) => ({ hit, maxHit })));
    expect(wounds).toHaveLength(91);
    // Every hit within its setup's max, and every max-hit splat on it.
    for (const { hits, maxHit, maxHitSplats } of LEVIATHAN_WOUND_HITS) {
      expect(Math.max(...hits)).toBeLessThanOrEqual(maxHit);
      for (const splat of maxHitSplats) expect(splat).toBe(maxHit);
    }
    // floor(max * 0.65), 50 to 57: lifting a 0-to-max roll to it would put about 64% of the hits there. None is under
    // it, and 2 are on it or a point above.
    const woundMinimum = (maxHit: number) => Math.floor((maxHit * LEVIATHAN_WOUND_RANGED_MINIMUM_PERCENT) / 100);
    expect(wounds.filter(({ hit, maxHit }) => hit < woundMinimum(maxHit))).toEqual([]);
    expect(wounds.filter(({ hit, maxHit }) => hit <= woundMinimum(maxHit) + 1)).toEqual([
      { hit: 51, maxHit: 77 },
      { hit: 53, maxHit: 83 },
    ]);
    const { bow, swarm } = LEVIATHAN_AREA_RANGED_HITS;
    expect(bow).toHaveLength(20);
    const swarmHits = swarm.flatMap(({ hits, maxHit }) => hits.map((hit) => ({ hit, maxHit })));
    expect(swarmHits).toHaveLength(44);
    // floor(max * 0.2): 15 to 17 for the bow, 5 to 7 for Swarm. The lowest hits sit well above it.
    const areaMinimum = (maxHit: number) => Math.floor((maxHit * PATHFINDER_RANGED_MINIMUM_PERCENT) / 100);
    for (const { hit, maxHit } of [...bow, ...swarmHits]) {
      expect(hit).toBeLessThanOrEqual(maxHit);
      expect(hit).toBeGreaterThan(areaMinimum(maxHit));
    }
    expect(Math.min(...bow.map(({ hit }) => hit))).toBe(26);
    expect(Math.min(...swarmHits.map(({ hit }) => hit))).toBe(9);
  });

  it('runs the first Lightning clips 3, 7 and 42 ticks after the wound, and fires the next orb 6 later', () => {
    const { wound, clips, bursts, beamEnds } = LEVIATHAN_LIGHTNING;
    expect(wound).toBe(18);
    expect(clips).toEqual({ 10285: 21, 10286: 25, 10287: 60 });
    expect(LEVIATHAN_LIGHTNING.nextOrb).toBe(clips[10287] + 6);
    expect(beamEnds.map((beam) => beam.tick)).toEqual(Array.from({ length: 35 }, (_, i) => 25 + i));
    expect(bursts.map((burst) => burst.orbs)).toEqual([7, 1, 6, 3, 2, 5, 8]);
    for (const burst of bursts) {
      expect(burst.landings).toHaveLength(burst.orbs);
      for (const landing of burst.landings) {
        expect(landing.tick - burst.tick).toBeGreaterThanOrEqual(4);
        expect(landing.tick - burst.tick).toBeLessThanOrEqual(6);
        // "Never on the tiles surrounding the pool": the pool is x 30-36, y 33-39, so its ring is x 29-37, y 32-40.
        const [x, y] = landing.tile;
        expect(x >= 29 && x <= 37 && y >= 32 && y <= 40).toBe(false);
      }
    }
  });

  it("records the Lightning Barrage's player path, orb flights and orb tiles", () => {
    const { player, orbFlights, orbTiles, bursts, beamSpotanimTicks, beamEnds } = LEVIATHAN_LIGHTNING;
    expect(player.map(({ tick }) => tick)).toEqual(Array.from({ length: 37 }, (_, i) => 23 + i));
    // Running: at most 2 tiles a tick.
    for (let i = 1; i < player.length; i++)
      expect(chebyshev(player[i - 1].tile, player[i].tile)).toBeLessThanOrEqual(2);
    expect(beamSpotanimTicks).toEqual([beamEnds[0].tick, beamEnds[beamEnds.length - 1].tick]);
    for (const flight of orbFlights) {
      expect(flight.endCycles).toBe(30 * flight.ticks);
      expect(flight.startCycles).toBe(20 * (flight.ticks - 3));
      expect(flight.markerDelayCycles).toBe(30 * (flight.ticks - 3));
    }
    expect(orbTiles).toHaveLength(28);
    const tiles = new Set(orbTiles.map((tile) => tile.join(',')));
    for (const burst of bursts) for (const landing of burst.landings) expect(tiles).toContain(landing.tile.join(','));
  });

  it('spits Smoke Blast rubble one tile per tick at the player, 2 ticks later, and the blast misses behind it', () => {
    const { wound, clips, spits, rubble, blast, nextOrb } = LEVIATHAN_SMOKE;
    expect(wound).toBe(78);
    expect(clips).toEqual({ 10288: 81, 10289: 82, 10290: 91, 10287: 94 });
    expect(spits.map((spit) => spit.tick)).toEqual([82, 83, 84, 85, 86, 87, 88, 89, 90, 91]);
    for (const spit of spits) expect(spit.from).toEqual([35, 34]);
    expect(rubble.map((r) => r.tick)).toEqual([84, 86, 88, 90, 92]);
    for (const r of rubble) {
      const first = spits.find((spit) => spit.target[0] === r.tile[0] && spit.target[1] === r.tile[1]);
      expect(first && first.tick + 2).toBe(r.tick);
    }
    expect(blast.damage).toBe(0);
    expect(blast.tick).toBe(clips[10287]);
    expect(rubble.some((r) => r.tile[0] === 41 && r.tile[1] === 31)).toBe(true);
    expect(nextOrb).toEqual({ wound: 364, clip10287: 380, orb: 388 });
    expect(nextOrb.orb - nextOrb.clip10287).toBe(8);
  });

  it('moves the tornado one tile per tick towards the player and stops on contact', () => {
    const { spawnTick, despawnTick, path, contact } = LEVIATHAN_TORNADO;
    expect(spawnTick).toBe(281);
    expect(despawnTick).toBe(501);
    expect(path).toHaveLength(despawnTick - spawnTick);
    expect(path[0]).toEqual([34, 41]);
    let moves = 0;
    for (let i = 1; i < path.length; i++) {
      const step = chebyshev(path[i - 1], path[i]);
      expect(step).toBeLessThanOrEqual(1);
      moves += step;
    }
    expect(moves).toBe(212);
    expect(path.length - 1 - moves).toBe(7);
    expect(path[contact.tick - spawnTick]).toEqual(contact.player);
    expect(contact.damage).toBe(44);
    for (let tick = contact.tick; tick <= contact.stationaryUntil; tick++) {
      expect(path[tick - spawnTick]).toEqual(contact.player);
    }
  });

  it('moves the pathfinder east one tile per tick from spawn + 4', () => {
    const { spawnTick, spawnClip, spawn, enrageRoar, firstEnragedOrb, path, despawnTick } = LEVIATHAN_PATHFINDER;
    expect(spawnClip).toBe(10296);
    expect(enrageRoar).toBe(132);
    expect(firstEnragedOrb).toBe(138);
    expect(path[0]).toEqual({ tick: spawnTick, tile: spawn });
    for (const step of path) {
      const moved = Math.max(0, step.tick - (spawnTick + 3));
      expect(step.tile).toEqual([spawn[0] + moved, spawn[1]]);
    }
    expect(path[path.length - 1].tick).toBe(spawnTick + 10);
    expect(despawnTick).toBeGreaterThan(path[path.length - 1].tick);
  });

  it('drops the plus rubble 7 ticks after the roar, centred on the player', () => {
    for (const plus of LEVIATHAN_PLUS) {
      expect(plus.centre).toEqual(plus.player);
      if (plus.rubbleTick === null) {
        expect(plus.rubble).toEqual([]);
        continue;
      }
      expect(plus.rubbleTick - plus.roar).toBe(7);
      const [cx, cy] = plus.centre;
      expect(plus.rubble).toEqual([
        [cx, cy],
        [cx, cy + 1],
        [cx + 1, cy],
        [cx - 1, cy],
        [cx, cy - 1],
      ]);
    }
  });
});
