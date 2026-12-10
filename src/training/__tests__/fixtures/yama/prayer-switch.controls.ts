import { controls } from '../../../controls';
import { beforeOffset, protect } from '../../../tech';
import prayerSwitch from './prayer-switch.tech';

/** The tell shows on tick 19 and the hit lands on tick 22: any switch before it passes. */
const switchBefore = (tick: number) => ({ switch: [beforeOffset(tick - 19, protect('range'))] });
const missedHit = { sectionId: 'switch', evidence: "Yama's ranged hit", kind: 'outcome', cycle: 1, tick: 22 } as const;

export default controls(prayerSwitch, [
  { name: 'switch before tick 20', take: switchBefore(20), passes: true },
  { name: 'switch before tick 22', take: switchBefore(22), passes: true },
  { name: 'switch before tick 23, after the hit', take: switchBefore(23), failsOn: missedHit },
  { name: 'idle', take: {}, failsOn: missedHit },
]);
