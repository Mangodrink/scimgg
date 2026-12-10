import { assertCoursesAreValid } from './courses';

export { assertCoursesAreValid, getStartableTutorials, TRAINING_COURSES } from './courses';
export { getTutorialById, TUTORIAL_REGISTRY } from './registry';

if (import.meta.env?.DEV) {
  // Direct call — Vite statically replaces import.meta.env.DEV with false in
  // prod, allowing dead-code elimination so this never ships to users.
  assertCoursesAreValid();
}
