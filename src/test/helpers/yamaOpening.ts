import type { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';

/**
 * Pins the style Yama opens on through the encounter's own seed payload, keeping every other seed
 * it already rolled. Call it before building the engine, which creates Yama from these seeds.
 */
export function withYamaOpening<T extends YamaEncounter>(encounter: T, style: 'magic' | 'range'): T {
  encounter.reset({ ...encounter.getSeeds(), firstRangeMageType: style });
  return encounter;
}
