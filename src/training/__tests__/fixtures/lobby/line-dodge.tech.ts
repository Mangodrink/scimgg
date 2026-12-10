import type { Guidance, Outcome, Section } from '../../../model';
import { beforeOffset, decision } from '../../../tech';
import { lobbyTech } from '../../sessionFixtures';

/**
 * The framework's ground-click aim, on the lobby: on each beat a line runs north-south through the
 * player's tile and hits it three ticks later. Either side is safe; along the line is not.
 */

/** When the line hits, after the beat's tell (its cycle's start). */
const HITS_AFTER = 3;

/** The column the line runs along: the player's on the tell. */
function lineOf(start: { readonly state: { readonly playerPosition: readonly [number, number] } }): number {
  return start.state.playerPosition[0];
}

const clearOfTheLine: Outcome = {
  name: 'clear of the line',
  observe: (sample, { start, offset }) => {
    if (offset < HITS_AFTER) return null;
    return sample.state.playerPosition[0] === lineOf(start)
      ? { passed: false, reason: 'The line hit you: step off it to either side.' }
      : { passed: true };
  },
};

const lineGuidance: Guidance = {
  groundClickAim: ({ sample }) => {
    // Read now: the sample is only the call's.
    const line = lineOf(sample);
    const hitTick = sample.tick + HITS_AFTER;
    return {
      instruction: 'North-south line: get clear to either side.',
      // The hit reads the tile its own tick's sample shows: nothing after it matters.
      readsThrough: hitTick,
      checks: [clearOfTheLine.name],
      answeredBy: (move) =>
        move.at(hitTick)[0] === line
          ? { accepted: false, reason: 'That keeps you on the line: step to either side.' }
          : { accepted: true },
    };
  },
};

function beat(id: string, tick: number, east: number): Section {
  return {
    id,
    start: { name: `tick ${tick}`, within: 5, matches: (sample) => sample.tick === tick },
    example: [decision('Step east off the line.', beforeOffset(1, { kind: 'walk', to: [east, 25] }))],
    summary: 'A line through your tile: step off it to either side.',
    goal: { expect: [clearOfTheLine], avoid: [], checkpoints: [], within: HITS_AFTER + 1, timeout: '' },
  };
}

export default lobbyTech({
  id: 'line-dodge',
  guidance: lineGuidance,
  // The example steps east each time, from the spot (31, 25).
  sections: [beat('first', 3, 32), beat('second', 9, 33)],
});
