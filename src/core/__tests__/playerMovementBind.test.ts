import { describe, expect, it } from 'vitest';
import { LobbyEncounter } from '../../encounters/lobby/LobbyEncounter';
import { diffResumableState } from '../../replay/resumableState';
import { createEmptyInventory } from '../../types/inventory';
import { type Coordinate, PrayerType } from '../../types/simulation';
import type { NpcActor } from '../actors/NpcActor';
import type { PlayerActor } from '../actors/PlayerActor';
import type { ActorId } from '../actors/types';
import type { EncounterContext, EncounterEngineRules, EncounterNpcInteraction } from '../encounters/types';
import { SimulationEngine } from '../SimulationEngine';

const START: Coordinate = [31, 25];
const TARGET: Coordinate = [31, 33];
const LANDING: Coordinate = [33, 25];
const KARAMBWAN = 3144;

type BandHook = 'npcBand' | 'postTick';

/**
 * The lobby with no intro, scripted to bind, release, lock and teleport the player from its NPC band
 * (before the movement step) or after movement, and to accept and record every NPC interaction.
 * The bind's core contract (held step, dropped click, kept attack intent) is covered in
 * `SimulationEngine.test.ts`; this file covers the early release and how the bind meets the other
 * player-control primitives.
 */
class BindingEncounter extends LobbyEncounter {
  readonly binds: { tick: number; unbindTick: number; hook?: BandHook }[] = [];
  readonly releases: { tick: number; hook?: BandHook }[] = [];
  readonly locks = new Map<number, number>();
  readonly teleports = new Map<number, Coordinate>();
  readonly interactions: { tick: number; targetId: ActorId }[] = [];
  /** The ticks the player is stunned on (`playerStunned`). */
  readonly stunned = new Set<number>();

  constructor(private readonly npcs: NpcActor[] = []) {
    super();
  }

  override getIntroConfig(): null {
    return null;
  }

  getEngineRules(): EncounterEngineRules {
    return { playerStunned: (ctx) => this.stunned.has(ctx.tick) };
  }

  override createNpcs(): NpcActor[] {
    return this.npcs;
  }

  acceptsInput(): boolean {
    return true;
  }

  onNpcInteraction(input: EncounterNpcInteraction, ctx: EncounterContext): void {
    this.interactions.push({ tick: ctx.tick, targetId: input.targetId });
  }

  private script(hook: BandHook, ctx: EncounterContext): void {
    for (const bind of this.binds) {
      if (bind.tick === ctx.tick && (bind.hook ?? 'npcBand') === hook) ctx.bindPlayerMovementUntil(bind.unbindTick);
    }
    for (const release of this.releases) {
      if (release.tick === ctx.tick && (release.hook ?? 'npcBand') === hook) ctx.releasePlayerMovementBind();
    }
  }

  prepareNpcBand(ctx: EncounterContext): void {
    const teleport = this.teleports.get(ctx.tick);
    if (teleport) ctx.teleportPlayer(teleport, 1024);
    const lock = this.locks.get(ctx.tick);
    if (lock !== undefined) ctx.lockPlayerActionsUntil(lock);
    this.script('npcBand', ctx);
  }

  override processPostTick(...args: Parameters<LobbyEncounter['processPostTick']>) {
    this.script('postTick', args[0]);
    return super.processPostTick(...args);
  }
}

function makeNpc(id: string, position: Coordinate): NpcActor {
  return {
    id,
    kind: 'npc',
    role: 'boss',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size: 1,
    vitals: { hp: 100, maxHp: 100 },
    npcTypeId: 1,
    archetypeId: 'test-bind-target',
    history: new Map(),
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

function makeEngine(npcs: NpcActor[] = []): { engine: SimulationEngine; encounter: BindingEncounter } {
  const inventory = createEmptyInventory();
  inventory[0] = { id: KARAMBWAN };
  const encounter = new BindingEncounter(npcs);
  const engine = new SimulationEngine({ encounter, startPos: START, initialInventory: inventory });
  engine.setMechanicsConfig({ infiniteHealth: true });
  return { engine, encounter };
}

function player(engine: SimulationEngine): PlayerActor {
  const actor = engine['worldState'].getPlayer();
  if (!actor) throw new TypeError('missing player');
  return actor;
}

function position(engine: SimulationEngine): Coordinate {
  return [...player(engine).position] as Coordinate;
}

/**
 * Advances to `toTick` clicking `target` afresh every tick, returning the ticks the player changed
 * tile. A bound tick discards its walk target, so the fresh click is what walks once the bind ends.
 */
function movingTicks(engine: SimulationEngine, toTick: number, target: Coordinate = TARGET): number[] {
  const ticks: number[] = [];
  while (engine.currentTick < toTick) {
    const before = position(engine);
    engine.advanceTick(target);
    const after = position(engine);
    if (after[0] !== before[0] || after[1] !== before[1]) ticks.push(engine.currentTick);
  }
  return ticks;
}

function playerAttackTicks(engine: SimulationEngine, toTick: number, target: Coordinate): number[] {
  const ticks: number[] = [];
  while (engine.currentTick < toTick) {
    engine.advanceTick(target);
    for (const event of engine.getLastTickEvents()) {
      if (event.type === 'attack_started' && event.sourceId === 'player') ticks.push(engine.currentTick);
    }
  }
  return ticks;
}

describe('player movement bind', () => {
  it("holds the player on their tile before the unbind tick, discarding each bound tick's walk target", () => {
    const { engine, encounter } = makeEngine();
    encounter.binds.push({ tick: 2, unbindTick: 5 });
    expect(movingTicks(engine, 1)).toEqual([1]);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(false);
    const held = position(engine);

    for (let tick = 2; tick <= 4; tick++) {
      engine.advanceTick(TARGET);
      expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
    }
    expect(position(engine)).toEqual(held);
    expect(player(engine).isMoving).toBe(false);
    expect(engine.getLastTickEvents().some((event) => event.type === 'movement')).toBe(false);

    // A fresh click walks on from the held tile.
    expect(movingTicks(engine, 5)).toEqual([5]);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(false);
    expect(movingTicks(engine, 20)).not.toEqual([]);
    expect(position(engine)).toEqual(TARGET);
  });

  it('applies prayer and eating inputs during the bind', () => {
    const { engine, encounter } = makeEngine();
    encounter.binds.push({ tick: 1, unbindTick: 10 });
    engine.advanceTick(START);
    player(engine).vitals.hp = 50;

    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    engine.applyAction({ type: 'itemAction', inventoryIndex: 0 });
    engine.advanceTick(TARGET);

    expect(position(engine)).toEqual(START);
    expect(player(engine).activePrayer).toBe(PrayerType.ProtectMagic);
    expect(player(engine).vitals.hp).toBeGreaterThan(50);
    expect(engine.getState().inventory[0]).toBeNull();
  });

  it('starts an attack on an NPC already in range, and holds one out of range in place with its intent', () => {
    const adjacent = makeEngine([makeNpc('near', [31, 26])]);
    adjacent.encounter.binds.push({ tick: 1, unbindTick: 10 });
    adjacent.engine.applyAction({ type: 'attackTarget', targetId: 'near' });
    expect(playerAttackTicks(adjacent.engine, 3, START)).toEqual([1]);
    expect(position(adjacent.engine)).toEqual(START);

    const distant = makeEngine([makeNpc('far', [31, 29])]);
    distant.encounter.binds.push({ tick: 1, unbindTick: 4 });
    distant.engine.applyAction({ type: 'attackTarget', targetId: 'far' });
    expect(playerAttackTicks(distant.engine, 3, START)).toEqual([]);
    expect(position(distant.engine)).toEqual(START);
    expect(player(distant.engine).attackTarget).toBe('far');
    // Unbound at 4, the player walks into reach and swings.
    expect(playerAttackTicks(distant.engine, 8, START).length).toBeGreaterThan(0);
    expect(position(distant.engine)).not.toEqual(START);
  });

  it('frees movement on the tick after a release, whichever band releases it', () => {
    for (const hook of ['npcBand', 'postTick'] as const) {
      const { engine, encounter } = makeEngine();
      encounter.binds.push({ tick: 1, unbindTick: 50 });
      encounter.releases.push({ tick: 3, hook });
      expect(movingTicks(engine, 3)).toEqual([]);
      expect(movingTicks(engine, 4)).toEqual([4]);
    }
  });

  it('binds the tick it is called before movement, but not the step a post-movement bind follows', () => {
    const before = makeEngine();
    before.encounter.binds.push({ tick: 2, unbindTick: 4 });
    expect(movingTicks(before.engine, 5)).toEqual([1, 4, 5]);

    const after = makeEngine();
    after.encounter.binds.push({ tick: 2, unbindTick: 4, hook: 'postTick' });
    expect(movingTicks(after.engine, 5)).toEqual([1, 2, 4, 5]);
  });

  it('extends a bind but never shortens it, and ignores an unbind tick that has already come', () => {
    const { engine, encounter } = makeEngine();
    encounter.binds.push(
      { tick: 1, unbindTick: 5 },
      { tick: 2, unbindTick: 3 },
      { tick: 4, unbindTick: 7 },
      { tick: 8, unbindTick: 8 },
      { tick: 8, unbindTick: -1 },
    );
    expect(movingTicks(engine, 9)).toEqual([7, 8, 9]);
  });

  it('rejects an unbind tick that is not a safe integer', () => {
    for (const unbindTick of [2.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      const { engine, encounter } = makeEngine();
      encounter.binds.push({ tick: 1, unbindTick });
      expect(() => engine.advanceTick(START)).toThrow(RangeError);
    }
  });

  it('clears a live bind when the run restarts', () => {
    const { engine, encounter } = makeEngine();
    encounter.binds.push({ tick: 1, unbindTick: 50 });
    expect(movingTicks(engine, 2)).toEqual([]);
    encounter.binds.length = 0;
    engine.reset(START);
    expect(movingTicks(engine, 1)).toEqual([1]);
  });

  it('stacks with an action lock: the lock drops inputs, the bind alone only holds the step and the walk', () => {
    const { engine, encounter } = makeEngine();
    encounter.binds.push({ tick: 2, unbindTick: 6 });
    encounter.locks.set(2, 4);
    engine.advanceTick(TARGET);
    engine.advanceTick(TARGET);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
    const held = position(engine);

    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    engine.advanceTick(TARGET);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
    expect(player(engine).activePrayer).toBeNull();

    // Unlocked at 4, still bound: the prayer applies, but no step.
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    expect(movingTicks(engine, 5)).toEqual([]);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
    expect(player(engine).activePrayer).toBe(PrayerType.ProtectMagic);
    expect(position(engine)).toEqual(held);
    expect(movingTicks(engine, 6)).toEqual([6]);
  });

  it('keeps a bind across a teleport', () => {
    const { engine, encounter } = makeEngine();
    encounter.binds.push({ tick: 1, unbindTick: 6 });
    encounter.teleports.set(3, LANDING);
    expect(movingTicks(engine, 2)).toEqual([]);
    engine.advanceTick(TARGET);
    expect(position(engine)).toEqual(LANDING);
    expect(movingTicks(engine, 5)).toEqual([]);
    expect(position(engine)).toEqual(LANDING);
    expect(movingTicks(engine, 6)).toEqual([6]);
  });

  it('holds an NPC interaction until the bind ends, even one already in reach', () => {
    const { engine, encounter } = makeEngine([makeNpc('near', [31, 26])]);
    encounter.binds.push({ tick: 1, unbindTick: 4 });
    engine.applyAction({ type: 'npcInteraction', targetId: 'near' });
    engine.advanceTick(START);
    engine.advanceTick(START);
    expect(encounter.interactions).toEqual([]);
    expect(player(engine).pendingNpcInteraction).toBe('near');
    engine.advanceTick(START);
    engine.advanceTick(START);
    expect(encounter.interactions).toEqual([{ tick: 4, targetId: 'near' }]);

    const distant = makeEngine([makeNpc('far', [31, 29])]);
    distant.encounter.binds.push({ tick: 1, unbindTick: 4 });
    distant.engine.applyAction({ type: 'npcInteraction', targetId: 'far' });
    for (let tick = 1; tick <= 3; tick++) distant.engine.advanceTick(START);
    expect(position(distant.engine)).toEqual(START);
    expect(player(distant.engine).pendingNpcInteraction).toBe('far');
    for (let tick = 4; tick <= 8; tick++) distant.engine.advanceTick(START);
    expect(distant.encounter.interactions.map((entry) => entry.targetId)).toEqual(['far']);
  });

  it('holds a pickup that needs walking until the bind ends', () => {
    const { engine, encounter } = makeEngine();
    const pile: Coordinate = [31, 27];
    const world = engine['worldState'];
    const id = world.nextGroundItemId();
    world.groundItems.push({ id, itemId: 995, quantity: 10, position: pile, droppedTick: 0 });
    encounter.binds.push({ tick: 1, unbindTick: 4 });

    engine.applyAction({ type: 'pickupGroundItem', groundItemId: id });
    expect(movingTicks(engine, 3, pile)).toEqual([]);
    expect(player(engine).pendingItemPickup).not.toBeNull();
    expect(engine.getState().groundItems).toHaveLength(1);
    for (let tick = 4; tick <= 8; tick++) engine.advanceTick(pile);
    expect(engine.getState().groundItems).toHaveLength(0);
  });

  it('is reproduced by re-simulating the same ticks, with nothing to serialise', () => {
    const run = (): SimulationEngine => {
      const { engine, encounter } = makeEngine();
      encounter.binds.push({ tick: 2, unbindTick: 5 });
      for (let tick = 1; tick <= 3; tick++) engine.advanceTick(TARGET);
      return engine;
    };
    const live = run();
    const rebuilt = run();
    expect(diffResumableState(live.getState(), rebuilt.getState())).toEqual([]);
    // The rebuilt engine is still bound, exactly as the live one.
    expect(movingTicks(live, 5)).toEqual([5]);
    expect(movingTicks(rebuilt, 5)).toEqual([5]);
  });
});

describe('whether a walk clicked now is held on the next tick', () => {
  /**
   * From the first tick to `toTick`: what `isWalkHeldNextTick` says after each tick, and whether the
   * player then moved on the next one, clicking a far tile afresh every tick.
   */
  function heldAndMoved(engine: SimulationEngine, toTick: number) {
    const said: number[] = [];
    const stood: number[] = [];
    while (engine.currentTick < toTick) {
      const tick = engine.currentTick;
      const held = engine.isWalkHeldNextTick();
      if (held) said.push(tick);
      const before = position(engine);
      engine.advanceTick(TARGET);
      const after = position(engine);
      if (after[0] === before[0] && after[1] === before[1]) stood.push(tick + 1);
      // Held means the next tick does not move the player.
      if (held) expect(stood, `after tick ${tick}`).toContain(tick + 1);
    }
    return { said, stood };
  }

  it('is held through a movement bind, from the tick after it is laid', () => {
    const { engine, encounter } = makeEngine();
    encounter.binds.push({ tick: 2, unbindTick: 5 });
    // Laid during tick 2 itself, which nothing on tick 1 foresees.
    expect(heldAndMoved(engine, 6)).toEqual({ said: [2, 3], stood: [2, 3, 4] });
  });

  it('is held through an action lock', () => {
    const { engine, encounter } = makeEngine();
    encounter.locks.set(2, 5);
    expect(heldAndMoved(engine, 6)).toEqual({ said: [2, 3], stood: [2, 3, 4] });
  });

  it('is held exactly on the ticks a stun covers', () => {
    const { engine, encounter } = makeEngine();
    encounter.stunned.add(3).add(4);
    expect(heldAndMoved(engine, 6)).toEqual({ said: [2, 3], stood: [3, 4] });
  });

  it('reads nothing into the engine: asking changes no state', () => {
    const { engine, encounter } = makeEngine();
    encounter.binds.push({ tick: 1, unbindTick: 3 });
    engine.advanceTick(TARGET);
    const before = engine.getState();
    expect(engine.isWalkHeldNextTick()).toBe(true);
    expect(diffResumableState(before, engine.getState())).toEqual([]);
  });
});
