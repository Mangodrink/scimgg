import { describe, expect, it } from 'vitest';
import type { NpcActor } from '../../actors/NpcActor';
import { WorldState } from '../../WorldState';
import { advanceNpcHitpointRegen } from '../npcRegeneration';

function makeNpc(hp: number, hitpointRegenIntervalTicks?: number | false): NpcActor {
  return {
    id: 'target',
    kind: 'npc',
    alive: true,
    position: [10, 10],
    previousPosition: [10, 10],
    facing: 0,
    size: 1,
    vitals: { hp, maxHp: 500 },
    npcTypeId: 1,
    archetypeId: 'test',
    history: new Map(),
    ...(hitpointRegenIntervalTicks === undefined ? {} : { hitpointRegenIntervalTicks }),
    combat: {
      attackSpeed: 4,
      attackRange: 1,
      attackStyle: 'melee',
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

function register(npc: NpcActor, tick: number): WorldState {
  const world = new WorldState();
  world.tick = tick;
  world.registerNpc(npc);
  return world;
}

/** HP after each tick from `from` through `to`, running the clock every tick like the engine. */
function hpTrace(npc: NpcActor, from: number, to: number): Map<number, number> {
  const trace = new Map<number, number>();
  for (let tick = from; tick <= to; tick++) {
    advanceNpcHitpointRegen(npc, tick);
    trace.set(tick, npc.vitals.hp);
  }
  return trace;
}

describe('NPC hitpoint regeneration', () => {
  it('heals 1 HP one hundred ticks after the tick following its addition, then every 100 ticks', () => {
    const npc = makeNpc(400);
    register(npc, 7);
    const trace = hpTrace(npc, 7, 7 + 201);
    expect([107, 108, 207, 208].map((tick) => trace.get(tick))).toEqual([400, 401, 401, 402]);
  });

  it('keeps its cadence at full HP, so the heal due then is lost rather than deferred', () => {
    const npc = makeNpc(500);
    register(npc, 0);
    hpTrace(npc, 0, 150);
    npc.vitals.hp = 450;
    const trace = hpTrace(npc, 151, 201);
    expect([200, 201].map((tick) => trace.get(tick))).toEqual([450, 451]);
  });

  it('honors a custom interval and starts a fresh clock when the same actor is added again', () => {
    const npc = makeNpc(400, 20);
    const world = register(npc, 7);
    const trace = hpTrace(npc, 7, 48);
    expect([27, 28, 47, 48].map((tick) => trace.get(tick))).toEqual([400, 401, 401, 402]);

    world.removeActor(npc.id);
    world.tick = 55;
    world.registerNpc(npc);
    const reAdded = hpTrace(npc, 55, 76);
    expect([68, 75, 76].map((tick) => reAdded.get(tick))).toEqual([402, 402, 403]);
  });

  it('counts from the game add tick when the simulator registers the NPC later', () => {
    const npc: NpcActor = { ...makeNpc(400), hitpointRegenAddedTick: -8 };
    register(npc, 0);
    const trace = hpTrace(npc, 0, 93);
    expect([92, 93].map((tick) => trace.get(tick))).toEqual([400, 401]);
  });

  it('skips expired pulses when a turn resumes between scheduled opportunities', () => {
    const npc = makeNpc(400);
    register(npc, 0);
    const trace = hpTrace(npc, 302, 401);
    expect([302, 303, 400, 401].map((tick) => trace.get(tick))).toEqual([400, 400, 400, 401]);
  });

  it('allows a configured NPC to opt out and cannot heal the dead', () => {
    const plain = makeNpc(400, false);
    register(plain, 0);
    expect(hpTrace(plain, 0, 300).get(300)).toBe(400);
    const dead = makeNpc(400);
    register(dead, 0);
    dead.alive = false;
    expect(hpTrace(dead, 0, 300).get(300)).toBe(400);
  });
});
