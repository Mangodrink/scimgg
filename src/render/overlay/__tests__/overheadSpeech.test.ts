import { describe, expect, it } from 'vitest';
import { speechLineAt } from '../overheadSpeech';

describe('speechLineAt', () => {
  const line = (tick: number, ticks: number, text: string) => ({ tick, ticks, text });

  it('shows a line over [tick, tick + ticks), the latest started winning and the later on a tie', () => {
    const lines = [line(10, 5, 'long'), line(12, 1, 'short'), line(12, 1, 'tied, later')];
    expect([9, 10, 11, 12, 13, 14, 15].map((tick) => speechLineAt(lines, tick))).toEqual([
      null,
      'long',
      'long',
      'tied, later',
      'long',
      'long',
      null,
    ]);
  });

  it('lets an empty line end an earlier one, and says nothing with no lines', () => {
    expect(speechLineAt([line(10, 5, 'long'), line(12, 2, '')], 12)).toBeNull();
    expect(speechLineAt([line(10, 5, 'long'), line(12, 2, '')], 14)).toBe('long');
    expect(speechLineAt(undefined, 12)).toBeNull();
    expect(speechLineAt([line(10, 0, 'never')], 10)).toBeNull();
  });
});
