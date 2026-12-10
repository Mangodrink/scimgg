import { controls } from '../../controls';
import { walkTo } from '../../tech';
import { burstControls, VERTICAL } from './burstDrill';
import crashRead from './crash-read.tech';
import { crashStepControls } from './crashStepControls';

/**
 * The first line is aimed on tick 56 (offset 0): its fireball lands on 59 and explodes on 60, so a
 * step landing on 58 is the last in time. Off the middle tile but still on the line, the explosion
 * catches it. Each control but the idle one is written for the first line running north–south.
 */
const { own, firstStep, otherWorld } = burstControls(crashRead);

export default controls(crashRead, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'burst', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 59 },
  },
  {
    name: 'steps along the first line',
    variation: VERTICAL,
    take: firstStep({ input: walkTo([30, 37]) }),
    failsOn: { sectionId: 'burst', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 60 },
  },
  {
    name: 'plays the north–south dodges against an east–west line',
    variation: otherWorld.name,
    take: own,
    failsOn: { sectionId: 'burst', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 60 },
  },
  {
    name: 'first step a tick later, still before it lands',
    variation: VERTICAL,
    take: firstStep({ delay: 1 }),
    passes: true,
  },
  {
    name: 'first step on the tick it lands',
    variation: VERTICAL,
    take: firstStep({ delay: 2 }),
    failsOn: { sectionId: 'burst', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 59 },
  },
  {
    name: 'dodges two tiles across the first line',
    variation: VERTICAL,
    take: firstStep({ input: walkTo([32, 36]) }),
    passes: true,
  },
  {
    // Ten tiles east, running: it clears the set by its explosion, whatever the run does after.
    name: 'a long run off the first line is taken',
    variation: VERTICAL,
    take: own,
    guidedAnswer: { sectionId: 'burst', offset: 1, click: walkTo([40, 36]), expect: 'accepted' },
  },
  ...crashStepControls(crashRead, { sectionId: 'burst' }, 'ordinary'),
]);
