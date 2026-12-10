import { describe, expect, it, vi } from 'vitest';
import type { TrainingCourse, Tutorial } from '../../types';
import { assertCoursesAreValid, getStartableTutorials, TRAINING_COURSES, TUTORIAL_REGISTRY } from '..';

describe('TRAINING_COURSES manifest', () => {
  it('passes assertCoursesAreValid() — every tutorial claimed by exactly one course', () => {
    // Duplicates the dev-only auto-call in content/index.ts so a renamed id fails in `npm test` too.
    expect(() => assertCoursesAreValid()).not.toThrow();
  });

  it('every tutorial id in TUTORIAL_REGISTRY is referenced by exactly one course', () => {
    const claimed = new Set<string>();
    for (const course of TRAINING_COURSES) {
      for (const id of course.tutorialIds) {
        expect(claimed.has(id), `tutorial '${id}' is claimed by multiple courses`).toBe(false);
        claimed.add(id);
      }
    }
    for (const tutorial of TUTORIAL_REGISTRY) {
      expect(claimed.has(tutorial.id), `tutorial '${tutorial.id}' is not assigned to any course`).toBe(true);
    }
  });

  // The picker hides 'wip' lessons, so a course must never lead only to them.
  it('gives every course a startable lesson', () => {
    for (const course of TRAINING_COURSES) {
      expect(getStartableTutorials(course).length, `course '${course.id}' has no startable lesson`).toBeGreaterThan(0);
    }
  });
});

// The single list of a course's tours: the picker lists and counts from here.
describe('getStartableTutorials', () => {
  const courseWith = (tutorialIds: string[]): TrainingCourse => ({
    id: 'test-course',
    title: 'Test Course',
    description: 'd',
    surface: 'app',
    tutorialIds,
  });

  it('resolves every id to its Tutorial and preserves manifest order', () => {
    for (const course of TRAINING_COURSES) {
      const startable = getStartableTutorials(course);
      const ordered = course.tutorialIds;
      let cursor = -1;
      for (const tutorial of startable) {
        const at = ordered.indexOf(tutorial.id);
        expect(at, `'${tutorial.id}' is not in course '${course.id}'`).toBeGreaterThan(cursor);
        cursor = at;
      }
    }
  });

  it('drops work-in-progress lessons', async () => {
    // No registered lesson is a draft now, so one stands in for it through the registry.
    vi.resetModules();
    vi.doMock('../registry', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../registry')>();
      const draft: Tutorial = { ...actual.TUTORIAL_REGISTRY[0], id: 'a-draft', availability: 'wip' };
      return { ...actual, getTutorialById: (id: string) => (id === draft.id ? draft : actual.getTutorialById(id)) };
    });
    try {
      const courses = await import('../courses');
      const real = TUTORIAL_REGISTRY[0];
      expect(courses.getStartableTutorials(courseWith(['a-draft', real.id])).map((t) => t.id)).toEqual([real.id]);
    } finally {
      vi.doUnmock('../registry');
      vi.resetModules();
    }
  });

  it('drops ids that resolve to no tutorial', () => {
    // Filtering on availability alone keeps unknown ids because undefined !== 'wip'.
    const real = TUTORIAL_REGISTRY[0];
    expect(real).toBeDefined();
    const startable = getStartableTutorials(courseWith([real.id, 'no-such-tutorial-id']));
    expect(startable.map((t) => t.id)).toEqual([real.id]);
  });

  it('equals the full ordered list when nothing is filtered out', () => {
    const startableOnly = TUTORIAL_REGISTRY.filter((t) => t.availability !== 'wip').slice(0, 2);
    expect(startableOnly.length).toBe(2);
    const course = courseWith(startableOnly.map((t) => t.id));
    expect(getStartableTutorials(course).map((t) => t.id)).toEqual([...course.tutorialIds]);
  });

  it('returns an empty list for a course whose lessons are all unstartable', () => {
    expect(getStartableTutorials(courseWith(['nope-a', 'nope-b']))).toEqual([]);
  });
});
