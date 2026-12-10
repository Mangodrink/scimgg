import type { Guidance, Outcome, Section, Tile } from '../../../model';
import { beforeOffset, decision } from '../../../tech';
import { lobbyTech } from '../../sessionFixtures';

/**
 * A ground-click aim whose hazard stays put, on the lobby: on each beat a line runs north-south along
 * a fixed column (the one the example stands on at the tell) and hits it three ticks later. Off that
 * column is safe, so a learner who is elsewhere may already be clear of it, or on it at another tile.
 */

/** When the line hits, after the beat's tell (its cycle's start). */
const HITS_AFTER = 3;

/** The example's steps: east off each column in turn, from the spot (31, 25). */
export const COLUMN_STEPS: Readonly<Record<'first' | 'second', { readonly column: number; readonly to: Tile }>> = {
  first: { column: 31, to: [32, 25] },
  second: { column: 32, to: [33, 25] },
};

export const COLUMN_INSTRUCTION = 'Line along the column: get off it.';
export const ON_THE_COLUMN = 'That leaves you on the column.';

function clearOf(column: number): Outcome {
  return {
    name: 'clear of the column',
    observe: (sample, { offset }) => {
      if (offset < HITS_AFTER) return null;
      return sample.state.playerPosition[0] === column
        ? { passed: false, reason: 'The line hit you: get off its column.' }
        : { passed: true };
    },
  };
}

const columnGuidance: Guidance = {
  groundClickAim: ({ sectionId, sample }) => {
    const { column } = COLUMN_STEPS[sectionId as keyof typeof COLUMN_STEPS];
    const hitTick = sample.tick + HITS_AFTER;
    return {
      instruction: COLUMN_INSTRUCTION,
      readsThrough: hitTick,
      checks: [clearOf(column).name],
      answeredBy: (move) =>
        move.at(hitTick)[0] === column ? { accepted: false, reason: ON_THE_COLUMN } : { accepted: true },
    };
  },
};

function beat(id: 'first' | 'second', tick: number): Section {
  const { column, to } = COLUMN_STEPS[id];
  return {
    id,
    start: { name: `tick ${tick}`, within: 5, matches: (sample) => sample.tick === tick },
    example: [decision('Step east off the column.', beforeOffset(1, { kind: 'walk', to }))],
    summary: 'A line along a column: get off it.',
    goal: { expect: [clearOf(column)], avoid: [], checkpoints: [], within: HITS_AFTER + 1, timeout: '' },
  };
}

export default lobbyTech({
  id: 'column-dodge',
  guidance: columnGuidance,
  sections: [beat('first', 3), beat('second', 9)],
});
