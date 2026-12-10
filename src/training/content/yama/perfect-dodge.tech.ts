import { burstTech } from './burstDrill';

export default burstTech({
  id: 'yama-perfect-dodge',
  title: 'Perfect dodge',
  goalVersion: 3,
  about:
    'With Mark of Darkness active, dodge each Shadow Crash by exactly one tile: your next attack comes one tick sooner.',
  buildsOn: 'yama-crash-read',
  perfect: true,
  summary:
    'With Mark of Darkness active, step exactly one tile to the side of the center fireball. That is a perfect dodge: your next attack comes one tick sooner.',
  evidence: ['src/__tests__/perfectDodge.integration.test.ts'],
});
