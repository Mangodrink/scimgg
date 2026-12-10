import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-flares',
  title: 'Add void flares',
  goalVersion: 3,
  about: 'Kill each void flare in one cast, on top of everything so far.',
  buildsOn: 'yama-mage-waves',
  layers: { fireballs: true, waves: true, voidFlares: true },
  oneCastPerFlare: true,
  evidence: [
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
    'docs/encounters/yama-facts-spec.md#wave-timing',
    'src/encounters/yamaP3/waves.ts',
    'src/encounters/yamaP3/fireball.ts',
    'src/encounters/yamaP3/voidFlareCoordinator.ts',
    'src/npcs/yama/voidFlare.ts',
    'src/core/combat/player/ordinaryAttackModifiers.ts',
    'src/core/timers.ts',
  ],
  summaries: {
    opening:
      'Cast Mark of Darkness first, then attack Yama. Two void flares appear just over half a minute in. Kill each in one cast, then attack Yama again.',
    loop: 'Each cycle has three Shadow Crashes, three shadow waves and two void flares. One cast per flare, then back to Yama.',
  },
});
