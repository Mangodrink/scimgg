import type { EncounterControls } from '../../core/encounters/types';
import type { GraardorAppearance } from './constants';

/** Mechanics key: Graardor's attacks. Off leaves him chasing without swinging. */
export const BANDOS_BOSS_ATTACKS_KEY = 'bandosBossAttacks';

/** Mechanics key: the three sergeants. Off, they never appear. A setup choice, read as the run opens. */
export const BANDOS_SERGEANTS_KEY = 'bandosSergeants';

/**
 * Mechanics key: the tile Graardor appears on. A setup choice, read as the run opens. `mixed` draws
 * one of the three captured appearances per run, by their captured counts.
 */
export const BANDOS_APPEARANCE_KEY = 'bandosGraardorAppearance';

const APPEARANCE_CHOICES = [
  { value: 'spawn', label: 'On Tile' },
  { value: 'south_east', label: 'South-East' },
  { value: 'north_west', label: 'North-West' },
  { value: 'mixed', label: 'Mixed' },
] as const satisfies readonly { value: GraardorAppearance | 'mixed'; label: string }[];

/** An unknown or missing value is his spawn tile. */
export function parseBandosAppearance(value: unknown): GraardorAppearance | 'mixed' {
  return APPEARANCE_CHOICES.find((choice) => choice.value === value)?.value ?? 'spawn';
}

export function buildBandosControls(): EncounterControls {
  return {
    defaultMechanicsConfig: {
      infiniteHealth: false,
      [BANDOS_BOSS_ATTACKS_KEY]: true,
      [BANDOS_SERGEANTS_KEY]: true,
      [BANDOS_APPEARANCE_KEY]: 'spawn',
    },
    mechanicsToggles: [
      { key: BANDOS_BOSS_ATTACKS_KEY, label: 'Graardor Attacks' },
      {
        key: BANDOS_SERGEANTS_KEY,
        label: 'Sergeants',
        setup: true,
        info: 'Strongstack, Steelwill and Grimspike appear zero to four ticks after Graardor. Off, the room holds him alone.',
      },
      {
        key: BANDOS_APPEARANCE_KEY,
        label: 'Graardor Appears',
        setup: true,
        info: 'In 3 of 11 captured respawns he appeared one tile off his spawn tile, south-east twice and north-west once, and the same lap took hits. Mixed draws one of the three by those counts.',
        choices: APPEARANCE_CHOICES.map(({ value, label }) => ({ value, label })),
      },
    ],
    debugActions: [],
  };
}
