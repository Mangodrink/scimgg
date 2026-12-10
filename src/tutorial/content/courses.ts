import type { TrainingCourse, Tutorial } from '../types';
import { getTutorialById, TUTORIAL_REGISTRY } from './registry';

export const TRAINING_COURSES: readonly TrainingCourse[] = Object.freeze([
  {
    id: 'app-getting-started',
    title: 'Getting Started',
    description: 'A guided tour of the simulator interface.',
    surface: 'app',
    tutorialIds: ['main'],
  },
  {
    id: 'app-advanced',
    title: 'Advanced Tools',
    description: 'Replays, prayer and spell filtering, mechanics toggles, and the plugin panel.',
    surface: 'app',
    tutorialIds: ['advanced', 'plugins'],
  },
]);

/**
 * The tours the Training picker lists and counts; 'wip' tours are omitted everywhere. Unknown ids
 * are dropped too: filtering on availability alone would keep them, because undefined !== 'wip'.
 */
export function getStartableTutorials(course: TrainingCourse): Tutorial[] {
  return course.tutorialIds
    .map((id) => getTutorialById(id))
    .filter((tutorial): tutorial is Tutorial => tutorial !== undefined && tutorial.availability !== 'wip');
}

export function assertCoursesAreValid(): void {
  const knownIds = new Set(TUTORIAL_REGISTRY.map((t) => t.id));
  const claimed = new Set<string>();
  for (const course of TRAINING_COURSES) {
    for (const id of course.tutorialIds) {
      if (!knownIds.has(id)) {
        throw new Error(`TRAINING_COURSES: course '${course.id}' references unknown tutorial id '${id}'.`);
      }
      if (claimed.has(id)) {
        throw new Error(`TRAINING_COURSES: tutorial id '${id}' is claimed by multiple courses.`);
      }
      claimed.add(id);
    }
  }
  for (const tutorial of TUTORIAL_REGISTRY) {
    if (!claimed.has(tutorial.id)) {
      throw new Error(`TRAINING_COURSES: tutorial '${tutorial.id}' is not assigned to any course.`);
    }
  }
}
