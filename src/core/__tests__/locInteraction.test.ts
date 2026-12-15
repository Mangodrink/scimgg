import { describe, expect, it } from 'vitest';
import { LobbyEncounter } from '../../encounters/lobby/LobbyEncounter';
import { createEmptyInventory } from '../../types/inventory';
import type { Coordinate } from '../../types/simulation';
import type { PlayerActor } from '../actors/PlayerActor';
import type { EncounterContext, EncounterLocInteraction, EncounterLocInteractionTarget } from '../encounters/types';
import { type EngineAction, SimulationEngine } from '../SimulationEngine';

const START: Coordinate = [31, 25];

/** A 3x1 object north of the start, usable from the three tiles along its south face. */
const SHRINE: EncounterLocInteractionTarget = {
  key: 'shrine',
  locId: 1,
  position: [30, 34],
  sizeX: 3,
  sizeY: 1,
  name: 'Shrine',
  option: 'Pray',
  approachTiles: [
    [30, 33],
    [31, 33],
    [32, 33],
  ],
};

/** A 1x1 object west of the start, usable from one tile. */
const GATE: EncounterLocInteractionTarget = {
  key: 'gate',
  locId: 2,
  position: [24, 25],
  sizeX: 1,
  sizeY: 1,
  name: 'Gate',
  option: 'Open',
  approachTiles: [[25, 25]],
};

/**
 * The lobby with no intro, two usable objects, and a record of every object the player used. The
 * red-X hold a pending object click puts on an NPC over the player is covered where the NPC rules
 * are: `npcCombatMovement.test.ts`, and end to end in `BandosEncounter.test.ts`.
 */
class ObjectEncounter extends LobbyEncounter {
  readonly used: { tick: number; key: string; at: Coordinate }[] = [];
  accepts = true;

  override getIntroConfig(): null {
    return null;
  }

  acceptsInput(): boolean {
    return this.accepts;
  }

  getLocInteractionTargets(): readonly EncounterLocInteractionTarget[] {
    return [SHRINE, GATE];
  }

  onLocInteraction(input: EncounterLocInteraction, ctx: EncounterContext): void {
    const at = ctx.world.getPlayer()?.position ?? [0, 0];
    this.used.push({ tick: ctx.tick, key: input.key, at: [at[0], at[1]] });
  }
}

const KARAMBWAN = 3144;
const ABYSSAL_WHIP = 4151;
const SATURATED_HEART = 27641;
const VIAL = 229;

function makeEngine(): { engine: SimulationEngine; encounter: ObjectEncounter } {
  const encounter = new ObjectEncounter();
  const inventory = createEmptyInventory();
  inventory[0] = { id: KARAMBWAN };
  inventory[1] = { id: KARAMBWAN };
  inventory[2] = { id: ABYSSAL_WHIP };
  inventory[3] = { id: SATURATED_HEART };
  inventory[4] = { id: VIAL };
  const engine = new SimulationEngine({ encounter, startPos: START, initialInventory: inventory });
  engine.setMechanicsConfig({ infiniteHealth: true });
  return { engine, encounter };
}

function player(engine: SimulationEngine): PlayerActor {
  const actor = engine['worldState'].getPlayer();
  if (!actor) throw new TypeError('missing player');
  return actor;
}

const tile = (engine: SimulationEngine): Coordinate => [player(engine).position[0], player(engine).position[1]];

/** Advances `ticks` with no fresh walk click, as the client does after an object click. */
function run(engine: SimulationEngine, ticks: number, walkTarget: Coordinate | null = null): void {
  for (let i = 0; i < ticks; i++) engine.advanceTick(walkTarget ?? tile(engine));
}

describe('using a scenery object', () => {
  it('lists what the encounter declares and nothing for an encounter that declares none', () => {
    expect(makeEngine().engine.getLocInteractionTargets()).toEqual([SHRINE, GATE]);
    const lobby = new SimulationEngine({ encounter: new LobbyEncounter(), startPos: START });
    expect(lobby.getLocInteractionTargets()).toEqual([]);
    expect(lobby.getLocInteractionDestination('shrine')).toBeNull();
  });

  it('walks the player to the nearest approach tile and uses the object on arriving, once', () => {
    const { engine, encounter } = makeEngine();
    expect(engine.getLocInteractionDestination('shrine')).toEqual([31, 33]);

    engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    // Eight tiles north at a run: two tiles a tick, arriving on the fourth tick.
    run(engine, 3);
    expect(tile(engine)).toEqual([31, 31]);
    expect(encounter.used).toEqual([]);
    expect(player(engine).pendingLocInteraction).toBe('shrine');

    run(engine, 1);
    expect(tile(engine)).toEqual([31, 33]);
    expect(encounter.used).toEqual([{ tick: 4, key: 'shrine', at: [31, 33] }]);
    expect(player(engine).pendingLocInteraction).toBeUndefined();

    run(engine, 3);
    expect(encounter.used).toHaveLength(1);
  });

  it('routes by the object, not by a clicked tile: the approach tile depends on where the player stands', () => {
    const { engine, encounter } = makeEngine();
    player(engine).position = [35, 27];
    expect(engine.getLocInteractionDestination('shrine')).toEqual([32, 33]);
    engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(engine, 6);
    expect(encounter.used).toEqual([{ tick: 3, key: 'shrine', at: [32, 33] }]);
  });

  it('uses the object on the next tick when the click is made already standing at it', () => {
    const { engine, encounter } = makeEngine();
    player(engine).position = [25, 25];
    engine.applyAction({ type: 'locInteraction', key: 'gate' });
    run(engine, 1);
    expect(encounter.used).toEqual([{ tick: 1, key: 'gate', at: [25, 25] }]);
    expect(tile(engine)).toEqual([25, 25]);
  });

  it('does nothing for a floor click on the same tile: walking there is not using the object', () => {
    const { engine, encounter } = makeEngine();
    run(engine, 6, [31, 33]);
    expect(tile(engine)).toEqual([31, 33]);
    expect(encounter.used).toEqual([]);
  });

  it('is dropped by a later walk click, an attack click, and a click on another object', () => {
    const walked = makeEngine();
    walked.engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(walked.engine, 1);
    // The client's floor click: drop the attack target, then walk.
    walked.engine.applyAction({ type: 'attackTarget', targetId: null });
    run(walked.engine, 6, [31, 33]);
    expect(tile(walked.engine)).toEqual([31, 33]);
    expect(walked.encounter.used).toEqual([]);

    const switched = makeEngine();
    switched.engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(switched.engine, 1);
    switched.engine.applyAction({ type: 'locInteraction', key: 'gate' });
    run(switched.engine, 8);
    expect(switched.encounter.used.map(({ key }) => key)).toEqual(['gate']);
  });

  it('is called off by eating on a later tick, and the walk the client asked for goes on', () => {
    const { engine, encounter } = makeEngine();
    const destination = engine.getLocInteractionDestination('shrine');
    if (!destination) throw new Error('No destination');
    engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(engine, 1, destination);
    expect(player(engine).pendingLocInteraction).toBe('shrine');

    engine.applyAction({ type: 'itemAction', inventoryIndex: 0 });
    run(engine, 5, destination);
    // The player still arrives on the tile the click marked, but the object is not used.
    expect(tile(engine)).toEqual(destination);
    expect(player(engine).pendingLocInteraction).toBeUndefined();
    expect(encounter.used).toEqual([]);
  });

  it('is called off by wielding on a later tick', () => {
    const { engine, encounter } = makeEngine();
    engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(engine, 1);
    engine.applyAction({ type: 'equipFromInventory', inventoryIndex: 2, itemId: ABYSSAL_WHIP, slot: 'weapon' });
    run(engine, 5);
    expect(player(engine).equipment.weapon).toBe(ABYSSAL_WHIP);
    expect(player(engine).pendingLocInteraction).toBeUndefined();
    expect(encounter.used).toEqual([]);
  });

  // osrs-docs (Entity Interactions, community research): every inventory item click hard-cancels the
  // interaction, whether or not the item then does anything. Each case's item is used once first, in
  // the click's own tick and before it, so the second use does nothing.
  it.each([
    {
      name: "a karambwan refused by the first one's cooldown",
      first: { type: 'itemAction', inventoryIndex: 0 },
      noOp: { type: 'itemAction', inventoryIndex: 1 },
    },
    {
      name: 'a saturated heart on its own cooldown',
      first: { type: 'itemAction', inventoryIndex: 3 },
      noOp: { type: 'itemAction', inventoryIndex: 3 },
    },
    { name: 'an empty vial', first: null, noOp: { type: 'itemAction', inventoryIndex: 4 } },
    {
      name: 'a wield click on an item no longer in the pack',
      first: null,
      noOp: { type: 'equipFromInventory', inventoryIndex: 0, itemId: 4587, slot: 'weapon' },
    },
  ] satisfies {
    name: string;
    first: EngineAction | null;
    noOp: EngineAction;
  }[])('is called off by an inventory click that does nothing: $name', ({ first, noOp }) => {
    const { engine, encounter } = makeEngine();
    if (first) engine.applyAction(first);
    engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(engine, 1);
    expect(player(engine).pendingLocInteraction).toBe('shrine');
    const before = structuredClone({ inventory: player(engine).inventory, equipment: player(engine).equipment });

    engine.applyAction(noOp);
    run(engine, 1);
    expect({ inventory: player(engine).inventory, equipment: player(engine).equipment }).toEqual(before);
    expect(player(engine).pendingLocInteraction).toBeUndefined();
    run(engine, 4);
    expect(encounter.used).toEqual([]);
  });

  it('is not called off by unequipping from the equipment tab', () => {
    const { engine, encounter } = makeEngine();
    engine.applyAction({ type: 'equipFromInventory', inventoryIndex: 2, itemId: ABYSSAL_WHIP, slot: 'weapon' });
    engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(engine, 1);
    expect(player(engine).equipment.weapon).toBe(ABYSSAL_WHIP);

    engine.applyAction({ type: 'unequip', slot: 'weapon' });
    run(engine, 1);
    expect(player(engine).equipment.weapon).toBeUndefined();
    expect(player(engine).pendingLocInteraction).toBe('shrine');
    run(engine, 3);
    expect(encounter.used.map(({ key }) => key)).toEqual(['shrine']);
  });

  it('is called off by dropping an item, and the walk the client asked for goes on', () => {
    const { engine, encounter } = makeEngine();
    const destination = engine.getLocInteractionDestination('shrine');
    if (!destination) throw new Error('No destination');
    engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(engine, 1, destination);
    expect(player(engine).pendingLocInteraction).toBe('shrine');

    engine.applyAction({ type: 'dropItem', inventoryIndex: 4 });
    run(engine, 5, destination);
    expect(engine.getState().groundItems.map(({ itemId }) => itemId)).toEqual([VIAL]);
    expect(tile(engine)).toEqual(destination);
    expect(player(engine).pendingLocInteraction).toBeUndefined();
    expect(encounter.used).toEqual([]);
  });

  it('stands when the object is clicked after a drop in the same tick', () => {
    const { engine, encounter } = makeEngine();
    engine.applyAction({ type: 'dropItem', inventoryIndex: 4 });
    engine.applyAction({ type: 'locInteraction', key: 'gate' });
    run(engine, 8);
    expect(engine.getState().groundItems.map(({ itemId }) => itemId)).toEqual([VIAL]);
    expect(encounter.used.map(({ key }) => key)).toEqual(['gate']);
  });

  it('stands when the object is clicked after eating in the same tick', () => {
    const { engine, encounter } = makeEngine();
    engine.applyAction({ type: 'itemAction', inventoryIndex: 0 });
    engine.applyAction({ type: 'locInteraction', key: 'gate' });
    run(engine, 5);
    expect(encounter.used.map(({ key }) => key)).toEqual(['gate']);
  });

  it('ignores a key the encounter does not declare', () => {
    const { engine } = makeEngine();
    engine.applyAction({ type: 'locInteraction', key: 'no-such-object' });
    run(engine, 2);
    expect(player(engine).pendingLocInteraction).toBeUndefined();
    expect(tile(engine)).toEqual(START);
  });

  it('drops a click the encounter refuses, leaving the interaction the player had in hand', () => {
    const { engine, encounter } = makeEngine();
    engine.applyAction({ type: 'locInteraction', key: 'gate' });
    run(engine, 1);
    expect(player(engine).pendingLocInteraction).toBe('gate');

    encounter.accepts = false;
    expect(engine.acceptsEncounterInput({ kind: 'locInteraction', key: 'shrine' })).toBe(false);
    engine.applyAction({ type: 'locInteraction', key: 'shrine' });
    run(engine, 1);
    expect(player(engine).pendingLocInteraction).toBe('gate');
    run(engine, 5);
    expect(encounter.used.map(({ key }) => key)).toEqual(['gate']);
  });

  it('replays: the same clicks rebuild the same run', () => {
    const play = (): { used: ObjectEncounter['used']; at: Coordinate } => {
      const { engine, encounter } = makeEngine();
      engine.applyAction({ type: 'locInteraction', key: 'gate' });
      run(engine, 5);
      return { used: encounter.used, at: tile(engine) };
    };
    expect(play()).toEqual(play());
    expect(play().used).toEqual([{ tick: 3, key: 'gate', at: [25, 25] }]);
  });
});
