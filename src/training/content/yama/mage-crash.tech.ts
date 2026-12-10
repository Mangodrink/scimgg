import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-crash',
  title: 'Add Shadow Crash',
  goalVersion: 3,
  about: 'Dodge the Shadow Crash fireballs while you keep switching prayers.',
  buildsOn: 'yama-mage-prayers',
  layers: { fireballs: true },
  evidence: [
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
    'src/encounters/yamaP3/fireball.ts',
    'src/encounters/yamaP3/fireballHazards.ts',
    'src/encounters/yamaP3/constants.ts',
  ],
  summaries: {
    opening:
      'Shadow Crash drops three fireballs in a line on your tile. Step one tile to the side of the line. It comes three times in a row.',
    loop: 'Each cycle has three Shadow Crashes, one of them with an attack. Step to the side, attack Yama again, and keep switching prayers.',
  },
});
