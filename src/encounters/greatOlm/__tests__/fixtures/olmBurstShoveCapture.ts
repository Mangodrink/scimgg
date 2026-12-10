import type { Coordinate } from '../../../../types/simulation';

// Reduced timing facts from the Crystal Burst cases collected in #91.
// The test's lance, east-wall tiles and RNG seeds are simulator setup, not capture data.
export const OLM_BURST_SHOVE_ATTACKS: readonly {
  name: string;
  attackDueOnShove: boolean;
  staysInRange: boolean;
  animationId: number;
  seed: number;
  landing: Coordinate;
}[] = [
  // sub-820@8499: in range after the shove. Due at 8499, launches at 8500.
  // https://github.com/scimgg/scimgg/issues/91#issuecomment-7591696311
  {
    name: 'in range, due on shove tick',
    attackDueOnShove: true,
    staysInRange: true,
    animationId: 1114,
    seed: 96,
    landing: [37, 41],
  },
  // sub-820@8020: steps back into range and launches on schedule at 8021.
  // https://github.com/scimgg/scimgg/issues/91#issuecomment-7591008745
  {
    name: 'out of range, due following tick',
    attackDueOnShove: false,
    staysInRange: false,
    animationId: 1114,
    seed: 1,
    landing: [36, 40],
  },
];
