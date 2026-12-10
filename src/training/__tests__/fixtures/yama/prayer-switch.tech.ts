import { beforeOffset, beforeTick, decision, protect, tech } from '../../../tech';
import { yama } from './binding';

export default tech({
  id: 'yama-prayer-switch',
  title: 'Switch prayers on the tell',
  goalVersion: 1,
  evidence: [
    'docs/encounters/yama-facts-spec.md#1-shared-sigil-baseline',
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
  ],
  situation: yama.basicAttacks({
    opener: 'magic',
    start: [31, 37],
    prefix: [beforeTick(11, protect('magic'))],
    throughTick: 18,
  }),
  guidance: yama.prayerSwitchGuidance(),
  sections: [
    {
      id: 'switch',
      start: yama.tell('range'),
      example: [decision('Ranged tell: switch to Protect from Missiles.', beforeOffset(1, protect('range')))],
      summary: 'Yama starts a ranged attack: switch to Protect from Missiles before it lands.',
      goal: yama.nextHitPrayedAgainst('range'),
    },
  ],
});
