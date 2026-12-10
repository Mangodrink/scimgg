import { controls } from '../../../controls';
import { exampleTake } from '../../../driver';
import { beforeOffset, walkTo } from '../../../tech';
import columnDodge from './column-dodge.tech';

export default controls(columnDodge, [
  {
    name: 'stays on the column',
    take: {},
    failsOn: { sectionId: 'first', evidence: 'clear of the column', kind: 'outcome' },
  },
  {
    name: 'west, then nothing: clear of the second column already',
    take: { first: [beforeOffset(1, walkTo([30, 25]))] },
    passes: true,
  },
  {
    name: 'Guided takes a step west',
    take: exampleTake(columnDodge),
    guidedAnswer: { sectionId: 'first', offset: 1, click: walkTo([30, 25]), expect: 'accepted' },
  },
  {
    name: 'Guided holds the second beat from another tile on its column, and takes any click off it',
    take: { first: [beforeOffset(1, walkTo([32, 29]))] },
    guidedAnswer: { sectionId: 'second', offset: 1, click: walkTo([31, 29]), expect: 'accepted' },
  },
  {
    name: 'Guided refuses staying on the column from another tile',
    take: { first: [beforeOffset(1, walkTo([32, 29]))] },
    guidedAnswer: { sectionId: 'second', offset: 1, click: walkTo([32, 27]), expect: { refused: /on the column/ } },
  },
]);
