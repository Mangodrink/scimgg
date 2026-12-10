import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-phase',
  title: 'The whole phase',
  goalVersion: 3,
  about: 'Play all of phase 3 with everything on, until Yama dies.',
  buildsOn: 'yama-mage-flares',
  layers: { fireballs: true, waves: true, voidFlares: true },
  untilKill: true,
  evidence: [
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
    'docs/encounters/yama-facts-spec.md#wave-timing',
    'src/encounters/yamaP3/waves.ts',
    'src/encounters/yamaP3/fireball.ts',
    'src/encounters/yamaP3/contractConfig.ts',
    'src/encounters/yamaP3/voidFlareCoordinator.ts',
    'src/npcs/yama/voidFlare.ts',
    'src/core/combat/player/ordinaryAttackModifiers.ts',
    'src/core/timers.ts',
  ],
  summaries: {
    opening:
      'It starts fast: cast Mark of Darkness, then attack Yama. Two void flares appear just over half a minute in. Kill each in one cast, then attack Yama again.',
    loop: 'Each cycle has three Shadow Crashes, three shadow waves and two void flares. The cycle repeats until Yama dies.',
  },
});
