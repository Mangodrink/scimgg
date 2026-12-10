import { controls } from '../../controls';
import { walkTo } from '../../tech';
import { burstControls, VERTICAL } from './burstDrill';
import { crashStepControls } from './crashStepControls';
import perfectDodge from './perfect-dodge.tech';

/** Written for the first line running north–south; a perfect dodge is decided on each line's explosion (tick 60 for the first). */
const { firstStep } = burstControls(perfectDodge);

export default controls(perfectDodge, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'burst', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 59 },
  },
  {
    name: 'dodges two tiles across the first line',
    variation: VERTICAL,
    take: firstStep({ input: walkTo([32, 36]) }),
    failsOn: { sectionId: 'burst', evidence: 'perfect dodge, first Shadow Crash', kind: 'outcome', cycle: 1, tick: 60 },
  },
  {
    name: 'first step a tick later, still before it lands',
    variation: VERTICAL,
    take: firstStep({ delay: 1 }),
    passes: true,
  },
  ...crashStepControls(perfectDodge, { sectionId: 'burst' }, 'perfect'),
]);
