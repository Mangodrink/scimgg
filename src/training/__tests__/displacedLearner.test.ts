import { describe, expect, it } from 'vitest';
import { TECHS } from '../catalog';
import { asksForGroundClick } from './displaced';

/**
 * The displaced-learner contract (`displacedContract.ts`) is played lesson by lesson, one file each
 * under `displaced/`, so the lessons run side by side. This is what keeps "every lesson, present and
 * future" true of that: a shipped lesson that asks for a ground click and has no file fails here.
 */
const FILES = Object.keys(import.meta.glob('./displaced/*.test.ts')).map((path) =>
  path.replace('./displaced/', '').replace('.test.ts', ''),
);

describe('the displaced-learner contract covers every lesson that asks for a ground click', () => {
  const lessons = TECHS.filter(asksForGroundClick);

  it('has a file for each shipped lesson that asks for one, and none for a lesson that does not exist', () => {
    expect(lessons.length).toBeGreaterThan(0);
    expect(FILES.filter((name) => name !== 'fixtures').sort()).toEqual(lessons.map((lesson) => lesson.id).sort());
    // The framework's own fixtures that judge a ground click by an aim have theirs.
    expect(FILES).toContain('fixtures');
  });

  it('judges every such ground click by an aim: an exact tile cannot follow the learner', () => {
    for (const lesson of lessons) expect(lesson.guidance?.groundClickAim, lesson.id).toBeDefined();
  });
});
