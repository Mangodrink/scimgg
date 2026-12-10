// @vitest-environment happy-dom

import { asksForGroundClick } from '../displaced';
import { displacedContract } from '../displacedContract';
import { FIXTURE_TECHS } from '../fixtures';

// The framework's own fixtures that judge a ground click by an aim.
displacedContract(
  FIXTURE_TECHS.filter((lesson) => asksForGroundClick(lesson) && lesson.guidance?.groundClickAim !== undefined),
);
