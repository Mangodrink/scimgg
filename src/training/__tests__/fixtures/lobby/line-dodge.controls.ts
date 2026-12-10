import { controls } from '../../../controls';
import { exampleTake } from '../../../driver';
import { beforeOffset, walkTo } from '../../../tech';
import lineDodge from './line-dodge.tech';

export default controls(lineDodge, [
  {
    name: 'stays on the line',
    take: {},
    failsOn: { sectionId: 'first', evidence: 'clear of the line', kind: 'outcome' },
  },
  {
    name: 'west each time',
    take: { first: [beforeOffset(1, walkTo([30, 25]))], second: [beforeOffset(1, walkTo([29, 25]))] },
    passes: true,
  },
  {
    name: 'Guided takes a step west',
    take: exampleTake(lineDodge),
    guidedAnswer: { sectionId: 'first', offset: 1, click: walkTo([30, 25]), expect: 'accepted' },
  },
  {
    name: 'Guided refuses a step along the line',
    take: exampleTake(lineDodge),
    guidedAnswer: { sectionId: 'first', offset: 1, click: walkTo([31, 27]), expect: { refused: /on the line/ } },
  },
  {
    name: "Guided judges the example's own tile from where the learner stands",
    // Two tiles east in the first beat: the second beat's line is then the column the example steps to.
    take: { first: [beforeOffset(1, walkTo([33, 25]))] },
    guidedAnswer: { sectionId: 'second', offset: 1, click: walkTo([33, 25]), expect: { refused: /on the line/ } },
  },
]);
