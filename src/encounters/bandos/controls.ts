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
  { value: 'spawn', label: 'Usual' },
  { value: 'mixed', label: 'Random' },
  { value: 'south_east', label: 'SE' },
  { value: 'north_west', label: 'NW' },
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
      [BANDOS_APPEARANCE_KEY]: 'mixed',
    },
    mechanicsToggles: [
      { key: BANDOS_BOSS_ATTACKS_KEY, label: 'Graardor attacks' },
      {
        key: BANDOS_SERGEANTS_KEY,
        label: 'Sergeants',
        info: 'Turn off to face Graardor alone on your next attempt.',
      },
      {
        key: BANDOS_APPEARANCE_KEY,
        label: "Graardor's spawn",
        setup: true,
        info: 'Random picks the usual tile or one tile SE or NW.',
        choices: APPEARANCE_CHOICES.map(({ value, label }) => ({ value, label })),
      },
    ],
    debugActions: [],
  };
}
