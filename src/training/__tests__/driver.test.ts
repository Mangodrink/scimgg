import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyInventory } from '../../types/inventory';
import {
  exampleTake,
  runAttempt,
  scriptedPerformer,
  TRAINING_COMPLETION_OWNERSHIP,
  TrainingDriver,
  unclickableTarget,
} from '../driver';
import type { Sample, TakeInput, Tech, Tile } from '../model';
import { performanceKey } from '../performance';
import { beforeOffset, beforeTick, clickSpawned, tech, walkTo } from '../tech';
import { clickMarkers, fakeNpc, prayerSwitch, waveLane } from './sessionFixtures';
import { engineFor, saveArena } from './testEngine';

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

function withSeeds(base: Tech, seeds: Record<string, unknown>): Tech {
  return tech({ ...base, situation: { ...base.situation, baseline: { ...base.situation.baseline, seeds } } });
}

describe('TrainingDriver.applySituation', () => {
  it('refuses a baseline that leaves any of the encounter seeds to chance', () => {
    const unpinned = withSeeds(prayerSwitch, {});
    expect(() => new TrainingDriver(engineFor(unpinned)).applySituation(unpinned)).toThrow(
      /yama-prayer-switch \/ situation baseline, tick 0: expected the baseline to pin the encounter's whole seed payload: it gave \{\}, the encounter runs on \{"encounterSeed":/,
    );
    const partly = withSeeds(prayerSwitch, { encounterSeed: 123 });
    expect(() => new TrainingDriver(engineFor(partly)).applySituation(partly)).toThrow(/whole seed payload/);
  });

  it('accepts no seeds for an encounter that has none', () => {
    const lobby = tech({
      ...prayerSwitch,
      id: 'seedless',
      situation: {
        ...prayerSwitch.situation,
        encounter: 'lobby',
        baseline: { ...prayerSwitch.situation.baseline, mechanics: {}, seeds: {}, openingCommands: [] },
        prefix: [],
        throughTick: 2,
      },
    });
    expect(new TrainingDriver(engineFor(lobby)).applySituation(lobby).sample.tick).toBe(2);
  });

  it('sets completion ownership as training policy, whatever the engine had', () => {
    for (const before of ['encounter-owned', 'external-owned'] as const) {
      const engine = engineFor(prayerSwitch);
      engine.setCompletionOwnership(before);
      new TrainingDriver(engine).applySituation(prayerSwitch);
      expect(engine.getRunConfig().completionOwnership).toBe(TRAINING_COMPLETION_OWNERSHIP);
    }
  });

  it('hands over a walk the prefix left unfinished at the seek boundary', () => {
    const walking = tech({
      ...waveLane,
      situation: { ...waveLane.situation, prefix: [beforeTick(96, walkTo([30, 30]))] },
    });
    const boundary = new TrainingDriver(engineFor(walking)).applySituation(walking);
    expect(boundary.sample.tick).toBe(97);
    expect(boundary.sample.state.playerPosition).not.toEqual([30, 30]);
    expect(boundary.walkTarget).toEqual([30, 30]);
    expect(new TrainingDriver(engineFor(waveLane)).applySituation(waveLane).walkTarget).toBeNull();
  });
});

describe("the boss's HP in the baseline", () => {
  const bossOf = (state: {
    readonly npcs: readonly { readonly role: string; readonly hp: number; readonly maxHp: number }[];
  }) => state.npcs.find((npc) => npc.role === 'boss')!;
  const withBossHp = (hp: number) =>
    tech({
      ...prayerSwitch,
      situation: { ...prayerSwitch.situation, baseline: { ...prayerSwitch.situation.baseline, bossHp: hp } },
    });

  it('starts the boss on it at tick zero, through the engine, every time the situation is applied', () => {
    const plain = bossOf(new TrainingDriver(engineFor(prayerSwitch)).applySituation(prayerSwitch).sample.state);
    expect(plain.hp).toBeLessThan(plain.maxHp);
    const full = withBossHp(plain.maxHp);
    const engine = engineFor(full);
    const driver = new TrainingDriver(engine);
    expect(bossOf(driver.applySituation(full).sample.state).hp).toBe(plain.maxHp);
    // Again on the same engine, as a retry is: the same start.
    expect(bossOf(driver.applySituation(full).sample.state).hp).toBe(plain.maxHp);
    // Part of the pinned situation, so a performance cached for one is not served for the other.
    expect(performanceKey(engine, full, exampleTake(full))).not.toBe(
      performanceKey(engine, prayerSwitch, exampleTake(prayerSwitch)),
    );
  });

  it('refuses an HP the engine would not set', () => {
    const plain = bossOf(new TrainingDriver(engineFor(prayerSwitch)).applySituation(prayerSwitch).sample.state);
    const over = withBossHp(plain.maxHp + 1);
    expect(() => new TrainingDriver(engineFor(over)).applySituation(over)).toThrow(
      `yama-prayer-switch / situation baseline, tick 0: expected the boss to start on ${plain.maxHp + 1} HP, but the engine set ${plain.maxHp} (the boss's max HP, or no boss). Inspect baseline.bossHp.`,
    );
    expect(() => withBossHp(0)).toThrow(
      'yama-prayer-switch / situation baseline: expected bossHp to be a whole HP >= 1, got 0. Inspect situation.baseline.bossHp.',
    );
  });
});

describe('a click on an NPC the cycle produced', () => {
  it("resolves to that cycle's own NPC, in every cycle", () => {
    const clicks: string[] = [];
    runAttempt(
      engineFor(clickMarkers),
      clickMarkers,
      scriptedPerformer(exampleTake(clickMarkers), clickMarkers),
      ({ inputs }) => {
        for (const input of inputs) {
          if (input.kind === 'action' && input.action.type === 'attackTarget')
            clicks.push(String(input.action.targetId));
        }
      },
    );
    expect(clicks).toEqual(['marker-6-a', 'marker-6-b', 'marker-12-a', 'marker-12-b']);
  });

  it('fails by name when the cycle has not produced it', () => {
    const third = { click: [beforeOffset(1, clickSpawned('marker', 2))] };
    expect(() => runAttempt(engineFor(clickMarkers), clickMarkers, scriptedPerformer(third, clickMarkers))).toThrow(
      "click-markers / click, cycle 1, offset 1: expected marker 3 of this cycle (spawn kind 'marker', index 2), but the cycle has produced 2 so far. Inspect the take's input at click, offset 1, and the binding's spawn kind.",
    );
  });

  it('is refused by tech() for a kind the Tech does not declare, or a bad index', () => {
    const example = (input: ReturnType<typeof clickSpawned>) =>
      tech({ ...clickMarkers, sections: [{ ...clickMarkers.sections[0], example: [beforeOffset(1, input)] }] });
    expect(() => example(clickSpawned('flare', 0))).toThrow(
      "click-markers / click, offset 1: expected one of the Tech's spawn kinds 'marker', got 'flare'. Inspect sections[0].example[0].",
    );
    expect(() => example(clickSpawned('marker', -1))).toThrow(
      'click-markers / click, offset 1: expected a whole spawn index >= 0, got -1. Inspect sections[0].example[0].',
    );
    expect(() => tech({ ...clickMarkers, spawns: { 'a b': clickMarkers.spawns!.marker } })).toThrow(
      "click-markers / spawns: expected a spawn kind key of letters, digits, '-' or '_', got 'a b'. Inspect spawns.a b.",
    );
  });
});

describe('a decision that clicks an NPC', () => {
  const sampleWith = (npcs: ReturnType<typeof fakeNpc>[], tick = 10): Sample =>
    ({ tick, events: [], state: { currentTick: tick, npcs } }) as unknown as Sample;
  const attack = (targetId: string): TakeInput => ({ kind: 'action', action: { type: 'attackTarget', targetId } });

  it("reads whether the player could click it on a sample by the engine's own rule", () => {
    expect(unclickableTarget(attack('flare'), sampleWith([fakeNpc('flare')]))).toBeNull();
    expect(unclickableTarget(attack('flare'), sampleWith([]))).toBe('gone');
    expect(unclickableTarget(attack('flare'), sampleWith([fakeNpc('flare', { alive: false, hp: 0 })]))).toBe('dead');
    expect(unclickableTarget(attack('flare'), sampleWith([fakeNpc('flare', { targetableFromTick: 11 })]))).toBe(
      'not-yet',
    );
    expect(unclickableTarget(attack('flare'), sampleWith([fakeNpc('flare', { targetableFromTick: 10 })]))).toBeNull();
    expect(unclickableTarget(attack('flare'), sampleWith([fakeNpc('flare', { untargetable: true })]))).toBe('never');
    // Anything but a click on an NPC is not its question.
    expect(unclickableTarget(walkTo([1, 1]), sampleWith([]))).toBeNull();
    expect(
      unclickableTarget({ kind: 'action', action: { type: 'attackTarget', targetId: null } }, sampleWith([])),
    ).toBeNull();
  });

  it('fails the example by name when certified on a sample where its target cannot be clicked', () => {
    // The lobby has no NPCs, so the fixture's markers are never there to click.
    const run = (check: boolean) =>
      runAttempt(
        engineFor(clickMarkers),
        clickMarkers,
        scriptedPerformer(exampleTake(clickMarkers), clickMarkers, check ? { clickableDecisions: true } : {}),
      );
    expect(() => run(false)).not.toThrow();
    expect(() => run(true)).toThrow(
      "click-markers / click, cycle 1, offset 1: expected the decision's target to be clickable on its tell sample (tick 6), but that marker is not in the fight. Inspect the take's input at click, offset 1: a decision clicks what the player can click on the sample that shows its tell.",
    );
  });
});

describe('a take input with Ctrl', () => {
  /** The player's tile after the first wave's tell with `input` applied before tick 100. */
  function tileAfter(input: TakeInput): readonly number[] {
    const driver = new TrainingDriver(engineFor(waveLane));
    driver.applySituation(waveLane);
    driver.advance();
    driver.advance();
    driver.apply(input);
    return driver.advance()!.state.playerPosition;
  }

  it('applies the run override as the live click does: a Ctrl-click walks where a plain one runs', () => {
    expect(tileAfter(walkTo([30, 38]))).toEqual([30, 38]);
    expect(tileAfter({ kind: 'walk', to: [30, 38], ctrl: true })).toEqual([30, 39]);
  });

  it('refuses Ctrl on anything but a world click', () => {
    const driver = new TrainingDriver(engineFor(waveLane));
    driver.applySituation(waveLane);
    expect(() => driver.apply({ kind: 'action', action: { type: 'runToggle' }, ctrl: true })).toThrow(
      "'runToggle' is not a world click; it cannot carry ctrl",
    );
  });
});

describe('a take that picks up an item', () => {
  const SHARK = 385;
  const PILE: Tile = [31, 25];
  const carrying = (() => {
    const inventory = createEmptyInventory();
    inventory[0] = { id: SHARK };
    return tech({
      ...prayerSwitch,
      id: 'drop-and-take',
      situation: {
        encounter: 'lobby',
        baseline: {
          ...prayerSwitch.situation.baseline,
          mechanics: {},
          seeds: {},
          openingCommands: [],
          inventory,
          start: PILE,
        },
        // The shark dropped on the start tile, then a walk two tiles away from it.
        prefix: [
          beforeTick(1, { kind: 'action', action: { type: 'dropItem', inventoryIndex: 0 } }),
          beforeTick(3, walkTo([31, 27])),
        ],
        throughTick: 6,
      },
    });
  })();

  function droppedAway() {
    const engine = engineFor(carrying);
    const driver = new TrainingDriver(engine);
    const { sample } = driver.applySituation(carrying);
    expect(sample.state.playerPosition).toEqual([31, 27]);
    const [pile] = sample.state.groundItems;
    expect(pile.position).toEqual(PILE);
    return { engine, driver, pile };
  }

  it('walks to the pile and takes it, as the live Take click does', () => {
    const { driver, pile } = droppedAway();
    driver.apply({ kind: 'action', action: { type: 'pickupGroundItem', groundItemId: pile.id } });
    const taken = [driver.advance()!, driver.advance()!];
    expect(taken.map((sample) => sample.state.playerPosition)).toEqual([PILE, PILE]);
    expect(taken[1].state.groundItems).toEqual([]);
    expect(taken[1].state.inventory[0]).toMatchObject({ id: SHARK });

    // The live handler (`handleTakeGroundItem`): no run override, the pile's tile as the walk target,
    // the attack target dropped, then the Take.
    const live = droppedAway();
    live.engine.setCtrlClickOverride(false);
    live.engine.applyAction({ type: 'attackTarget', targetId: null });
    live.engine.applyAction({ type: 'pickupGroundItem', groundItemId: live.pile.id });
    const played = [0, 1].map(() => {
      live.engine.advanceTick([PILE[0], PILE[1]]);
      return live.engine.getState();
    });
    expect(taken.map(({ state }) => [state.playerPosition, state.inventory, state.groundItems])).toEqual(
      played.map((state) => [state.playerPosition, state.inventory, state.groundItems]),
    );
  });

  it('names the pile when it is no longer on the ground', () => {
    const { driver } = droppedAway();
    expect(() => driver.apply({ kind: 'action', action: { type: 'pickupGroundItem', groundItemId: 'gone' } })).toThrow(
      "no ground item 'gone' to take",
    );
  });
});
