import { describe, expect, it } from 'vitest';
import { getTutorialById, TUTORIAL_REGISTRY } from '..';

describe('getTutorialById', () => {
  it('returns the matching tutorial for every registered id', () => {
    for (const tutorial of TUTORIAL_REGISTRY) {
      expect(getTutorialById(tutorial.id)).toBe(tutorial);
    }
  });

  it('returns undefined for an unknown id', () => {
    expect(getTutorialById('does-not-exist')).toBeUndefined();
  });
});
