import { controls } from '../../../controls';
import { beforeOffset, walkTo } from '../../../tech';
import waveLane from './wave-lane.tech';

const [first, ...rest] = waveLane.sections[0].example;
const hitByFirstWave = {
  sectionId: 'cross-and-return',
  evidence: 'shadow wave hit',
  kind: 'hazard',
  cycle: 1,
  tick: 101,
} as const;

/** The example's crossings with the return clicked `offset` ticks into the group. */
const returnBefore = (offset: number) => ({
  'cross-and-return': [...waveLane.sections[0].example.slice(0, 3), beforeOffset(offset, walkTo([30, 40]))],
});

export default controls(waveLane, [
  { name: 'idle', take: {}, failsOn: hitByFirstWave },
  {
    name: 'first crossing a tick late',
    take: { 'cross-and-return': [{ ...first, beforeOffset: first.beforeOffset + 1 }, ...rest] },
    failsOn: hitByFirstWave,
  },
  {
    // Safe, but not the lane: every marker touched before the waves come, then out of the lane.
    name: 'rushed through the markers and out of the lane',
    take: {
      'cross-and-return': [
        beforeOffset(1, walkTo([30, 38])),
        beforeOffset(2, walkTo([30, 36])),
        beforeOffset(3, walkTo([30, 34])),
        beforeOffset(4, walkTo([20, 40])),
        beforeOffset(47, walkTo([30, 40])),
      ],
    },
    failsOn: {
      sectionId: 'cross-and-return',
      evidence: 'crossing 2 onto [30,36]',
      kind: 'checkpoint',
      cycle: 1,
      tick: 114,
    },
  },
  {
    // Also safe: crosses two waves, steps out of the lane before the third and reaches its marker late.
    name: 'third marker visited late from outside the lane',
    take: {
      'cross-and-return': [
        beforeOffset(1, walkTo([30, 38])),
        beforeOffset(14, walkTo([30, 36])),
        beforeOffset(20, walkTo([20, 40])),
        beforeOffset(40, walkTo([30, 34])),
        beforeOffset(48, walkTo([30, 40])),
      ],
    },
    failsOn: {
      sectionId: 'cross-and-return',
      evidence: 'crossing 3 onto [30,34]',
      kind: 'checkpoint',
      cycle: 1,
      tick: 120,
    },
  },
  { name: 'return clicked 23 ticks in', take: returnBefore(23), passes: true },
  { name: 'return clicked 67 ticks in', take: returnBefore(67), passes: true },
  // Home on the next group's first sample, which still belongs to this cycle.
  { name: 'return clicked 68 ticks in', take: returnBefore(68), passes: true },
]);
