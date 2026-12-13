import type { EncounterControls } from '../../core/encounters/types';
import { LEVIATHAN_MAX_HP } from '../../npcs/leviathan/leviathan';

export const LEVIATHAN_START_PHASE_KEY = 'leviathanStartPhase';

// Enrage at 20%: 540 of 2,700 in Awakened mode (Strategies, Awakened mode).
export const ENRAGE_HP = Math.floor(LEVIATHAN_MAX_HP * 0.2);

const START_PHASES = [
  { value: 'opening', label: 'Opening', hp: LEVIATHAN_MAX_HP },
  { value: 'enrage', label: 'Enrage', hp: ENRAGE_HP },
];

export function leviathanStartHp(value: unknown): number {
  return START_PHASES.find((phase) => phase.value === value)?.hp ?? LEVIATHAN_MAX_HP;
}

export const LEVIATHAN_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: { infiniteHealth: false, [LEVIATHAN_START_PHASE_KEY]: 'opening' },
  mechanicsToggles: [
    {
      key: LEVIATHAN_START_PHASE_KEY,
      label: 'Start at',
      setup: true,
      choices: START_PHASES.map(({ value, label }) => ({ value, label })),
      info: 'Choose the phase and Hitpoints for the next attempt.',
      visibleInPractice: () => false,
    },
  ],
  debugActions: [],
  bossHpPresets: START_PHASES.map(({ label, hp }) => ({ label, hp })),
};
