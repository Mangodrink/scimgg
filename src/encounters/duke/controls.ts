import type { EncounterControls } from '../../core/encounters/types';
import { WARDEN_MAX_HP } from '../../npcs/duke/duke';
import { DUKE_ALWAYS_BILE_KEY, DUKE_START_PHASE_KEY } from '../../types/duke';

// Awakened volleys use four flares below 76% and can lead to bile at 65% or below.
// https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Awakened_mode
export const VENTS_HP = Math.floor(WARDEN_MAX_HP * 0.76);
export const BILE_HP = Math.floor(WARDEN_MAX_HP * 0.65);
// Inclusive cutoff modeled within 558–560 HP. See the HUD HP crossing in
// docs/encounters/duke-capture-analysis.md#trigger-and-selection-samples.
export const ORB_HP = 560;
export const ENRAGE_HP = 440;

/** The phases an attempt can start at, in fight order. */
export const DUKE_START_PHASES = [
  { value: 'opening', label: 'Opening', hp: WARDEN_MAX_HP },
  { value: 'vents', label: 'Vents', hp: VENTS_HP },
  { value: 'bile', label: 'Bile', hp: BILE_HP },
  { value: 'orbs', label: 'Orbs', hp: ORB_HP },
  { value: 'enrage', label: 'Enrage', hp: ENRAGE_HP },
] as const;

export function dukeStartHp(value: unknown): number {
  return DUKE_START_PHASES.find((phase) => phase.value === value)?.hp ?? WARDEN_MAX_HP;
}

export const DUKE_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: { infiniteHealth: false, [DUKE_START_PHASE_KEY]: 'opening', [DUKE_ALWAYS_BILE_KEY]: false },
  mechanicsToggles: [
    {
      key: DUKE_START_PHASE_KEY,
      label: 'Start at',
      setup: true,
      choices: DUKE_START_PHASES.map(({ value, label }) => ({ value, label })),
      info: 'Choose the phase and Hitpoints for the next attempt.',
      visibleInPractice: () => false,
    },
    {
      key: DUKE_ALWAYS_BILE_KEY,
      label: 'Always Bile',
      group: 'aid',
      info: 'Force bile after each Gas Flare volley at 65% Hitpoints or below.',
    },
  ],
  debugActions: [],
  bossHpPresets: DUKE_START_PHASES.map(({ label, hp }) => ({ label, hp })),
};
