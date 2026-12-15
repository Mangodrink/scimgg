import { describe, expect, it } from 'vitest';
import type { ActorId } from '../../actors/types';
import type { EncounterVictoryDescriptor } from '../encounterFactory';
import { ACTIVE_ENCOUNTER_OUTCOME as ACTIVE, AllDefeatedVictory, type EncounterOutcome } from '../outcome';

const TEST_ACTOR_ID: ActorId = 'test-boss';

const TEST_DESCRIPTOR = {
  eyebrow: 'Triumphant',
  title: 'VICTORY',
  narrative: 'TEST BOSS DEFEATED',
  accent: 'gold',
} satisfies EncounterVictoryDescriptor;

function summarizeOutcome(outcome: EncounterOutcome): string {
  switch (outcome.phase) {
    case 'active':
      return outcome.phase;
    case 'resolving':
      return `${outcome.phase}:${outcome.decisiveTick}:${outcome.completionTick}`;
    case 'victory':
      return `${outcome.phase}:${outcome.decisiveTick}:${outcome.completionTick}`;
    default:
      return assertNever(outcome);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unexpected outcome: ${JSON.stringify(value)}`);
}

describe('EncounterOutcome contract', () => {
  it.each([
    [{ phase: 'active' }, 'active'],
    [
      {
        phase: 'resolving',
        decisiveTick: 5,
        completionTick: 14,
        primaryActorId: TEST_ACTOR_ID,
        completionActorIds: [TEST_ACTOR_ID],
      },
      'resolving:5:14',
    ],
    [
      {
        phase: 'victory',
        decisiveTick: 5,
        completionTick: 14,
        primaryActorId: TEST_ACTOR_ID,
        completionActorIds: [TEST_ACTOR_ID],
      },
      'victory:5:14',
    ],
  ] satisfies readonly (readonly [EncounterOutcome, string])[])('exhaustively handles %#', (outcome, expected) => {
    expect(summarizeOutcome(outcome)).toBe(expected);
  });

  it('constrains descriptor presentation to typed static metadata', () => {
    expect(TEST_DESCRIPTOR).toEqual({
      eyebrow: 'Triumphant',
      title: 'VICTORY',
      narrative: 'TEST BOSS DEFEATED',
      accent: 'gold',
    });
  });
});

describe('AllDefeatedVictory', () => {
  const BOSS = 'boss';
  const ADDS = ['add-a', 'add-b'];

  function victoryOver(others: () => readonly ActorId[] = () => ADDS) {
    return new AllDefeatedVictory({ primaryActorId: BOSS, otherRequiredActorIds: others, delayTicks: 4 });
  }

  it.each([
    ['the boss first', [BOSS, 'add-a', 'add-b']],
    ['the boss last', ['add-b', 'add-a', BOSS]],
    ['the boss between', ['add-a', BOSS, 'add-b']],
  ])('resolves on the last required defeat, with %s, and wins delayTicks later', (_order, order) => {
    const victory = victoryOver();
    order.forEach((npcId, index) => {
      const decided = victory.recordDefeat({ npcId, tick: 10 + index }, 'encounter-owned');
      expect(decided).toBe(index === order.length - 1);
    });
    expect(victory.getOutcome()).toEqual({
      phase: 'resolving',
      decisiveTick: 12,
      completionTick: 16,
      primaryActorId: BOSS,
      completionActorIds: [BOSS, 'add-a', 'add-b'],
    });
    victory.advance(15);
    expect(victory.getOutcome().phase).toBe('resolving');
    victory.advance(16);
    expect(victory.getOutcome().phase).toBe('victory');
  });

  it('ignores defeats of NPCs outside the set, and a repeated defeat counts once', () => {
    const victory = victoryOver();
    expect(victory.recordDefeat({ npcId: 'bystander', tick: 1 }, 'encounter-owned')).toBe(false);
    expect(victory.recordDefeat({ npcId: BOSS, tick: 2 }, 'encounter-owned')).toBe(false);
    expect(victory.recordDefeat({ npcId: BOSS, tick: 3 }, 'encounter-owned')).toBe(false);
    expect(victory.recordDefeat({ npcId: 'add-a', tick: 4 }, 'encounter-owned')).toBe(false);
    expect(victory.getOutcome()).toBe(ACTIVE);
    expect(victory.isDecided()).toBe(false);
  });

  it('is decided once: later defeats and ticks leave the outcome as it was decided', () => {
    const victory = victoryOver(() => []);
    expect(victory.recordDefeat({ npcId: BOSS, tick: 5 }, 'encounter-owned')).toBe(true);
    const resolving = victory.getOutcome();
    expect(victory.recordDefeat({ npcId: BOSS, tick: 6 }, 'encounter-owned')).toBe(false);
    expect(victory.getOutcome()).toBe(resolving);
    victory.advance(9);
    const won = victory.getOutcome();
    expect(won).toMatchObject({ phase: 'victory', decisiveTick: 5, completionTick: 9 });
    victory.advance(10);
    expect(victory.recordDefeat({ npcId: BOSS, tick: 11 }, 'encounter-owned')).toBe(false);
    expect(victory.getOutcome()).toBe(won);
  });

  it('with no other NPCs required, is won on the boss alone', () => {
    const victory = victoryOver(() => []);
    expect(victory.recordDefeat({ npcId: BOSS, tick: 7 }, 'encounter-owned')).toBe(true);
    expect(victory.getOutcome()).toMatchObject({ phase: 'resolving', decisiveTick: 7, completionActorIds: [BOSS] });
  });

  it('always requires the boss, even if the other list names it or leaves it out', () => {
    const victory = victoryOver(() => [BOSS, 'add-a']);
    expect(victory.recordDefeat({ npcId: 'add-a', tick: 1 }, 'encounter-owned')).toBe(false);
    expect(victory.recordDefeat({ npcId: BOSS, tick: 2 }, 'encounter-owned')).toBe(true);
    expect(victory.getOutcome()).toMatchObject({ completionActorIds: [BOSS, 'add-a'] });
  });

  it('reads the required set at each defeat, so a run-start setup change counts', () => {
    let addsEnabled = true;
    const victory = victoryOver(() => (addsEnabled ? ADDS : []));
    addsEnabled = false;
    expect(victory.recordDefeat({ npcId: BOSS, tick: 3 }, 'encounter-owned')).toBe(true);
  });

  it('decides an externally owned run without taking the outcome out of active', () => {
    const victory = victoryOver(() => []);
    expect(victory.recordDefeat({ npcId: BOSS, tick: 3 }, 'external-owned')).toBe(true);
    expect(victory.isDecided()).toBe(true);
    victory.advance(100);
    expect(victory.getOutcome()).toBe(ACTIVE);
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses a delay of %s ticks', (delayTicks) => {
    expect(() => new AllDefeatedVictory({ primaryActorId: BOSS, otherRequiredActorIds: () => [], delayTicks })).toThrow(
      RangeError,
    );
  });

  it('starts the next run over on reset: no defeats remembered, the outcome active', () => {
    const victory = victoryOver();
    victory.recordDefeat({ npcId: BOSS, tick: 1 }, 'encounter-owned');
    victory.recordDefeat({ npcId: 'add-a', tick: 2 }, 'encounter-owned');
    victory.recordDefeat({ npcId: 'add-b', tick: 3 }, 'encounter-owned');
    victory.advance(7);
    expect(victory.getOutcome().phase).toBe('victory');

    victory.reset();
    expect(victory.getOutcome()).toBe(ACTIVE);
    expect(victory.isDecided()).toBe(false);
    // The last run's defeats do not count towards this one.
    expect(victory.recordDefeat({ npcId: 'add-b', tick: 4 }, 'encounter-owned')).toBe(false);
    expect(victory.getOutcome()).toBe(ACTIVE);
  });
});
