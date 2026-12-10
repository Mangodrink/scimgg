import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-waves',
  title: 'Add shadow waves',
  goalVersion: 3,
  about: 'Skip each shadow wave by stepping into it, with Shadow Crash and prayers still going.',
  buildsOn: 'yama-mage-crash',
  layers: { fireballs: true, waves: true },
  evidence: [
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
    'docs/encounters/yama-facts-spec.md#wave-timing',
    'src/encounters/yamaP3/waves.ts',
    'src/encounters/yamaP3/fireball.ts',
  ],
  summaries: {
    opening:
      'Stand on the middle tile. It starts fast: the first Shadow Crash comes seven ticks in. Then one shadow wave comes. Click toward it when it is four tiles away, then step back to your tile.',
    loop: 'Each cycle has three shadow waves. The first arrives with a Shadow Crash: skip the wave first, then step to the side of the fireballs.',
  },
});
