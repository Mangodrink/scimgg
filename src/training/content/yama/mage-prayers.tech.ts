import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-prayers',
  title: 'Switch prayers',
  goalVersion: 3,
  about: 'Switch prayer each time Yama starts an attack.',
  layers: {},
  evidence: ['docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers'],
  summaries: {
    opening:
      'Flames on you mean a magic attack: Protect from Magic. Shadow on you means ranged: Protect from Missiles. In the real fight his first attack matches the glyphs nearest the throne; here it is random.',
    loop: 'He alternates magic and ranged with each attack. A Shadow Crash with no attack does not count, so go by what you see, not by counting.',
  },
});
