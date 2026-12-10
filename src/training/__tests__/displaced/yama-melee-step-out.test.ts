// @vitest-environment happy-dom

import { TECHS } from '../../catalog';
import { displacedContract } from '../displacedContract';

displacedContract(TECHS.filter((lesson) => lesson.id === 'yama-melee-step-out'));
