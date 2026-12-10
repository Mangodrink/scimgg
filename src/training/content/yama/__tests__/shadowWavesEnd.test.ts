// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isWaveTile } from '../../../../encounters/yamaP3/waves';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import type { Sample, Take, Tech } from '../../../model';
import { retainSample } from '../../../sample';
import { beforeOffset, variationName, variationsOf, walkTo } from '../../../tech';
import { HOME } from '../learnerPath';
import shadowWaves from '../shadow-waves.tech';

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

/** Larger than the arena: the fight confines each wave to its own band of it. */
const FIELD = 64;
/** Whether any tile of the arena is a wave tile on `tick`, asked of the fight tile by tile. */
function waveAnywhere(tick: number): boolean {
  for (let x = 0; x < FIELD; x++) {
    for (let y = 0; y < FIELD; y++) if (isWaveTile(x, y, tick)) return true;
  }
  return false;
}

function played(world: Tech, take: Take) {
  const samples: Sample[] = [];
  const attempt = runAttempt(engineFor(world), world, scriptedPerformer(take, world), ({ sample }) =>
    samples.push(retainSample(sample)),
  );
  const waveHits = [
    ...new Set(
      samples.flatMap((sample) =>
        sample.state.damageHistory.flatMap((entry) =>
          entry.targetId === 'player' && entry.source === 'Waves' ? [entry.tick] : [],
        ),
      ),
    ),
  ];
  return { attempt, samples, waveHits };
}

const [lone, pair] = variationsOf(shadowWaves);
const [x, y] = HOME;

/**
 * The skip is earned when the danger is over, not when the wave has gone by the middle tile: a wave
 * is in the arena, and can hit a learner who walks to one of its arms, for ticks after that. Each
 * end is read off the fight: the last tick any tile of the arena is a wave tile.
 */
describe('the waves drill ends when its waves are over', () => {
  it.each([
    [lone, 43, 50],
    [pair, 120, 127],
  ] as const)('%#: the example passes on the last tick its waves are in the arena, and ends on the signal the tick after', (world, lastArrival, gone) => {
    expect(isWaveTile(x, y, lastArrival)).toBe(true);
    expect(waveAnywhere(gone)).toBe(true);
    expect(waveAnywhere(gone + 1)).toBe(false);
    const { attempt, samples, waveHits } = played(world, exampleTake(world));
    expect(waveHits).toEqual([]);
    expect(attempt.verdict, variationName(world) ?? '').toEqual({ passed: true, tick: gone });
    // Ended by its signal, on the tick after: not by the bound, which the signal always beats.
    const { until } = world.sections[0];
    const seek = world.situation.throughTick;
    expect(attempt.endTick).toBe(gone + 1);
    expect(until!.signal.matches(samples.at(-1)!)).toBe(true);
    expect(samples.slice(0, -1).some((sample) => until!.signal.matches(sample))).toBe(false);
    expect(attempt.endTick - seek).toBeLessThan(until!.within);
  });

  it('a hit after the wave has gone by the middle tile is still a miss, and nothing passes before it', () => {
    // Into the wave as it comes (it is past the middle tile on 43), then to the side, under its other arm.
    const take: Take = { waves: [beforeOffset(3, walkTo([x, y - 1])), beforeOffset(4, walkTo([x + 2, y + 1]))] };
    const { attempt, waveHits } = played(lone, take);
    expect(waveHits).toEqual([44]);
    expect(attempt.verdict).toMatchObject({ passed: false, tick: 44, evidence: 'shadow wave skip', kind: 'outcome' });
  });

  it('the goal’s window and the section’s bound are long enough for the longest group', () => {
    const [section] = shadowWaves.sections;
    // From the cycle's start (four ticks before the first wave) to the pair's end, and a tick to judge it.
    expect(section.goal.within).toBe(127 - (113 - 4) + 1);
    expect(section.until!.within).toBeGreaterThan(section.goal.within);
  });
});
