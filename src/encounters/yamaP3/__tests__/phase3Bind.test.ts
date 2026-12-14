import { describe, expect, it } from 'vitest';
import { isNpcBound, releaseNpcBinding, remainingNpcBindingTicks } from '../../../core/actors/NpcActor';
import { isCoreEvent } from '../../../core/events/types';
import { npcPursuitPath } from '../../../core/npcPursuit';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { getYamaState } from '../../../npcs/yama/yama';
import { withYamaOpening } from '../../../test/helpers/yamaOpening';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { VOID_FLARE_NPC_ID, VOID_FLARE_SPAWN_POSITIONS, YAMA_SIZE, YAMA_START_POS } from '../constants';
import {
  BASE_YAMA_CONFIG,
  DIVINE_SEVERANCE_CONFIG,
  resolveEncounterConfig,
  SENSORY_CLOUDING_CONFIG,
  type YamaContractConfig,
} from '../contractConfig';
import { YamaEncounter } from '../YamaEncounter';
import {
  BLUE_MOON_ATTACKS,
  BLUE_MOON_CONTROL_TICK,
  BLUE_MOON_FLARE,
  BLUE_MOON_PURSUIT_TRACE,
  BLUE_MOON_SPECIAL,
  BLUE_MOON_START,
} from './fixtures/blueMoonSpearPursuit';

/**
 * Phase-3 Yama's open-ended bind (/w/Blue_Moon_spear § Changes, 29 October 2025: he is "internally
 * considered bound to prevent moving") and the pursuit a release hands him to.
 */

/** Out of melee reach of Yama on his spawn tile, so he casts rather than swings. */
const FAR_PLAYER_POS: Coordinate = [31, 37];

const MOVEMENT_ONLY: Partial<MechanicsConfig> = {
  yamaMageRange: true,
  yamaMelee: true,
  waves: false,
  fireballs: false,
  voidFlares: false,
  infiniteHealth: true,
  infiniteStamina: true,
};

function createEngine(config: YamaContractConfig, startPos: Coordinate = FAR_PLAYER_POS) {
  const engine = new SimulationEngine({ encounter: new YamaEncounter(config, 1), startPos, combatSeed: 1 });
  engine.setMechanicsConfig(MOVEMENT_ONLY);
  const world = Reflect.get(engine, 'worldState') as WorldState;
  const yama = () => {
    const npc = world.getNpc('yama');
    if (!npc) throw new Error('no Yama in the world');
    return npc;
  };
  return { engine, world, yama };
}

describe('phase-3 Yama open-ended bind', () => {
  it.each([BASE_YAMA_CONFIG, DIVINE_SEVERANCE_CONFIG])('$kind spawns Yama bound with no end', (config) => {
    const { world, yama } = createEngine(config);
    expect(yama().indefinitelyBound).toBe(true);
    expect(isNpcBound(yama(), world.tick)).toBe(true);
    expect(remainingNpcBindingTicks(yama(), world.tick)).toBe(Number.POSITIVE_INFINITY);
  });

  it('sensory clouding starts unbound: he already pursues', () => {
    expect(resolveEncounterConfig(SENSORY_CLOUDING_CONFIG.encounter).pursuit).toBe(true);
    const { world, yama } = createEngine(SENSORY_CLOUDING_CONFIG);
    expect(yama().indefinitelyBound).toBeUndefined();
    expect(isNpcBound(yama(), world.tick)).toBe(false);
    expect(remainingNpcBindingTicks(yama(), world.tick)).toBe(0);
  });

  it('a bound Yama never leaves his spawn tile, whatever the player does', () => {
    const { engine, world, yama } = createEngine(BASE_YAMA_CONFIG);
    // Out of reach, then walking around and under him: none of it moves him.
    const targets: Coordinate[] = [FAR_PLAYER_POS, [24, 34], [20, 26], [31, 30], [36, 24]];
    for (const target of targets) {
      for (let i = 0; i < 30; i++) {
        engine.advanceTick(target);
        expect(yama().position, `tick ${world.tick}`).toEqual(YAMA_START_POS);
      }
    }
    expect(yama().indefinitelyBound).toBe(true);
  });

  it('a released Yama walks after the player, one tile per tick', () => {
    const { engine, world, yama } = createEngine(BASE_YAMA_CONFIG);
    for (let i = 0; i < 3; i++) engine.advanceTick(FAR_PLAYER_POS);
    releaseNpcBinding(yama(), world.tick);
    expect(isNpcBound(yama(), world.tick)).toBe(false);

    let previous = yama().position;
    let steps = 0;
    for (let i = 0; i < 12; i++) {
      engine.advanceTick(FAR_PLAYER_POS);
      const here = yama().position;
      const step = Math.max(Math.abs(here[0] - previous[0]), Math.abs(here[1] - previous[1]));
      expect(step, `tick ${world.tick}`).toBeLessThanOrEqual(1);
      if (step === 1) steps++;
      previous = here;
    }
    // From (29, 28) to touching a player on (31, 37) is four tiles north.
    expect(steps).toBe(4);
    expect(yama().position).toEqual([YAMA_START_POS[0], YAMA_START_POS[1] + 4]);
  });

  it('releasing again is a no-op and never re-binds him', () => {
    const { engine, world, yama } = createEngine(BASE_YAMA_CONFIG);
    engine.advanceTick(FAR_PLAYER_POS);
    releaseNpcBinding(yama(), world.tick);
    const debuffs = structuredClone(yama().debuffs);
    releaseNpcBinding(yama(), world.tick);
    expect(yama().indefinitelyBound).toBe(false);
    expect(yama().debuffs).toEqual(debuffs);
    expect(remainingNpcBindingTicks(yama(), world.tick)).toBe(0);
  });

  it('a timed bind still holds a released Yama, and releasing cuts it short', () => {
    const { engine, world, yama } = createEngine(BASE_YAMA_CONFIG);
    engine.advanceTick(FAR_PLAYER_POS);
    releaseNpcBinding(yama(), world.tick);
    yama().debuffs = { boundFromTick: world.tick + 1, boundUntilTick: world.tick + 6 };
    for (let i = 0; i < 3; i++) {
      engine.advanceTick(FAR_PLAYER_POS);
      expect(yama().position, `tick ${world.tick}`).toEqual(YAMA_START_POS);
    }
    releaseNpcBinding(yama(), world.tick);
    expect(yama().debuffs?.boundUntilTick).toBe(world.tick);
    engine.advanceTick(FAR_PLAYER_POS);
    expect(yama().position).not.toEqual(YAMA_START_POS);
  });

  it('an Ice freeze on the open-ended bind ends with it on release', () => {
    const { engine, world, yama } = createEngine(BASE_YAMA_CONFIG);
    engine.advanceTick(FAR_PLAYER_POS);
    // As `postHitEffects`' freeze writes it: the open-ended bind runs no immunity clock to refuse it.
    yama().debuffs = { boundFromTick: world.tick + 1, boundUntilTick: world.tick + 33 };
    engine.advanceTick(FAR_PLAYER_POS);
    expect(remainingNpcBindingTicks(yama(), world.tick)).toBe(Number.POSITIVE_INFINITY);
    releaseNpcBinding(yama(), world.tick);
    expect(isNpcBound(yama(), world.tick)).toBe(false);
    engine.advanceTick(FAR_PLAYER_POS);
    expect(yama().position).not.toEqual(YAMA_START_POS);
  });

  it('a reset run spawns him bound again', () => {
    const { engine, world, yama } = createEngine(BASE_YAMA_CONFIG);
    engine.advanceTick(FAR_PLAYER_POS);
    releaseNpcBinding(yama(), world.tick);
    engine.reset(FAR_PLAYER_POS);
    const fresh = Reflect.get(engine, 'worldState') as WorldState;
    expect(fresh.getNpc('yama')?.indefinitelyBound).toBe(true);
  });
});

/**
 * Capture yama-bluemoonspear-full-session-packet-data.txt, packet ticks 885-925
 * (`fixtures/blueMoonSpearPursuit.ts`), end to end: the run opens on the capture's control tick with
 * the player where it landed, wearing the Robospear preset (the full Blue Moon set and the spear),
 * walks it along the captured tiles, and throws a real Break Shackles at the bound Yama on the
 * captured tick. Sim tick 0 is the capture's control tick, as in every Yama capture, so the beat grid
 * is the model's own, not an alignment. Only the opener (shadow, read off the 897 cast) and the
 * player's tiles come from the capture; every Yama tile, the release, and each attack's tick and kind
 * are the model's.
 */
describe('capture conformance: Break Shackles frees phase-3 Yama', () => {
  const simTick = (packetTick: number) => packetTick - BLUE_MOON_CONTROL_TICK;
  const ROBOSPEAR = EQUIPMENT_PRESETS.yama_p3.robospear;

  function runCapturedSession() {
    const encounter = withYamaOpening(new YamaEncounter(BASE_YAMA_CONFIG, 1), 'range');
    const engine = new SimulationEngine({ encounter, startPos: [...BLUE_MOON_START.player], combatSeed: 1 });
    engine.setMechanicsConfig({ ...MOVEMENT_ONLY, fireballs: true, voidFlares: true });
    engine.setEquipment({ ...ROBOSPEAR.equipment });
    const world = Reflect.get(engine, 'worldState') as WorldState;
    const boss = world.getNpc('yama');
    const player = world.getPlayer();
    if (!boss || !player) throw new Error('no Yama or no player');
    expect(world.tick).toBe(simTick(BLUE_MOON_CONTROL_TICK));
    expect(boss.position).toEqual(BLUE_MOON_START.yama);

    const ticks: Array<{
      tick: number;
      yama: Coordinate;
      player: Coordinate;
      bound: boolean;
      attack: string | null;
      hitsOnYama: number[];
    }> = [];
    const flares: Array<{ tick: number; position: Coordinate }> = [];
    const seenFlares = new Set<string>();
    let specialEnergyBefore = 0;
    let specialEnergyAfter = 0;
    for (const { tick, player: tile } of BLUE_MOON_PURSUIT_TRACE) {
      if (tick === BLUE_MOON_SPECIAL.launchTick) {
        // The click that throws the special: the player paths to Yama and swings on arrival.
        engine.applyAction({ type: 'specialAttackToggle' });
        engine.applyAction({ type: 'attackTarget', targetId: 'yama' });
        specialEnergyBefore = player.specialAttack.energy;
        engine.advanceTick([...tile]);
        specialEnergyAfter = player.specialAttack.energy;
      } else {
        // A ground click on the captured tile, which also drops any attack.
        engine.applyAction({ type: 'attackTarget', targetId: null });
        engine.advanceTick([...tile]);
      }
      expect(world.tick).toBe(simTick(tick));
      const state = getYamaState(boss);
      ticks.push({
        tick,
        yama: [...boss.position],
        player: [...player.position],
        bound: isNpcBound(boss, world.tick),
        attack: state?.latestAttackTick === world.tick ? (state.latestAttackKind ?? null) : null,
        hitsOnYama: engine
          .getLastTickEvents()
          .flatMap((event) => (isCoreEvent(event, 'hit_applied') && event.targetId === 'yama' ? [event.damage] : [])),
      });
      for (const npc of world.getNpcs()) {
        if (npc.npcTypeId !== VOID_FLARE_NPC_ID || seenFlares.has(npc.id)) continue;
        seenFlares.add(npc.id);
        flares.push({ tick, position: [...npc.position] });
      }
    }
    return { ticks, flares, specialEnergyBefore, specialEnergyAfter };
  }

  it('throws the special on the captured tick, from the captured tile, for 50% energy', () => {
    const { ticks, specialEnergyBefore, specialEnergyAfter } = runCapturedSession();
    const launch = ticks.find(({ tick }) => tick === BLUE_MOON_SPECIAL.launchTick);
    expect(launch?.player).toEqual([32, 33]);
    // `sa_energy` 600 -> 100 in the capture: a bar the sim starts full spends the same 50.
    expect(specialEnergyBefore - specialEnergyAfter).toBe(50);
  });

  it('the player follows the captured tiles, so every Yama decision sees the captured player', () => {
    const { ticks } = runCapturedSession();
    expect(ticks.map(({ tick, player }) => ({ tick, player }))).toEqual(
      BLUE_MOON_PURSUIT_TRACE.map(({ tick, player }) => ({ tick, player: [...player] })),
    );
  });

  it('releases Yama on the hitsplat tick and not before', () => {
    const { ticks } = runCapturedSession();
    const hits = ticks.filter(({ hitsOnYama }) => hitsOnYama.length > 0);
    // The first player hit on Yama is the special's, on the captured hitsplat tick (its 74 rolls).
    expect(hits[0]?.tick).toBe(BLUE_MOON_SPECIAL.impactTick);
    expect(ticks.filter(({ bound }) => bound).map(({ tick }) => tick)).toEqual(
      BLUE_MOON_PURSUIT_TRACE.filter(({ tick }) => tick < BLUE_MOON_SPECIAL.impactTick).map(({ tick }) => tick),
    );
  });

  it('reproduces every captured Yama tile: no step on the hitsplat tick, the first on the next', () => {
    const { ticks } = runCapturedSession();
    // Why 889 has no step although he is free by then: the hit resolves before his movement, but
    // that movement reads the player's tile from the end of 888, which touches his north edge. So
    // these tiles cannot tell when the release took effect: one at launch (888, after that tick's NPC
    // turn), on the hitsplat or from the tick after would all show this trace. The model releases on
    // the hit, which the bound-state test above pins.
    const beforeImpact = BLUE_MOON_PURSUIT_TRACE.find(({ tick }) => tick === BLUE_MOON_SPECIAL.impactTick - 1);
    if (!beforeImpact) throw new Error('no trace tick before the impact');
    const pursue = (player: Coordinate) =>
      npcPursuitPath({
        bossSW: [...BLUE_MOON_START.yama],
        size: YAMA_SIZE,
        player,
        rng: () => 0,
        maxSpeed: 1,
        canOccupy: () => true,
        underFootprint: 'random-cardinal',
        unreachable: 'nearest-reachable',
      });
    expect(pursue([...beforeImpact.player])).toEqual([]);

    expect(ticks.map(({ tick, yama }) => ({ tick, yama }))).toEqual(
      BLUE_MOON_PURSUIT_TRACE.map(({ tick, yama }) => ({ tick, yama: [...yama] })),
    );
  });

  it("attacks on the captured ticks with the captured kinds, the first crash on the first step's tick", () => {
    const { ticks } = runCapturedSession();
    const KIND = {
      fireball: 'shadow-crash',
      range_shadow: 'range',
      magic_fire: 'magic',
      melee_crush: 'melee',
    } as const;
    // A Shadow Crash is recorded on its beat, the tick before the captured animation; a cast or
    // swing on the tick after the beat that decides it, which is the animation's own tick.
    const attacks = ticks.flatMap(({ tick, attack }) => {
      if (attack === null) return [];
      const kind = KIND[attack as keyof typeof KIND];
      return [{ tick: kind === 'shadow-crash' ? tick + 1 : tick, kind }];
    });
    expect(attacks).toEqual(BLUE_MOON_ATTACKS);
  });

  it("drops the melee swing's void flare on its tick, at a spawn corner", () => {
    const { flares } = runCapturedSession();
    expect(flares.map(({ tick }) => tick)).toEqual([BLUE_MOON_FLARE.tick]);
    expect(VOID_FLARE_SPAWN_POSITIONS).toContainEqual(BLUE_MOON_FLARE.position);
    expect(VOID_FLARE_SPAWN_POSITIONS).toContainEqual(flares[0]?.position);
  });
});
