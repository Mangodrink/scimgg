import type { EncounterControls } from '../../core/encounters/types';
import { getMonsterHp } from '../../data/monsterData';
import { OLM_HEAD_NPC_ID } from '../../npcs/olm/constants';
import { GREAT_OLM_DEBUG_ACTIONS } from './commands';
import { OLM_ELEMENTS, type OlmElement } from './constants';

export const OLM_START_PHASE_KEY = 'olmStartPhase';
export const OLM_SIDE_KEY = 'olmSide';
export const OLM_ELEMENT_KEY = 'olmElement';

const OLM_ELEMENT_LABELS: Readonly<Record<OlmElement, string>> = { acid: 'Acid' };

/** Olm's phases, as the `Start Phase` setup choice and the phase chips name them. */
const OLM_PHASE_CHOICES = [
  { value: '1', label: 'P1', hint: 'Restarts Phase 1 on this wall with both claws up.' },
  { value: '2', label: 'P2', hint: 'Restarts Phase 2 on this wall with both claws up.' },
  { value: '3', label: 'P3', hint: 'Restarts Phase 3 on this wall with both claws up.' },
  { value: 'head', label: 'Head', hint: 'Restarts the Head Phase on this wall with the head at full HP.' },
] as const;

export function buildGreatOlmControls(): EncounterControls {
  const headHp = getMonsterHp(OLM_HEAD_NPC_ID) ?? 800;
  return {
    // The head is full in every phase before the Head Phase (it heals every hit), so the chips name
    // their phase rather than relying on HP.
    bossHpPresets: [
      ...OLM_PHASE_CHOICES.map(({ value, label, hint }) => ({ label, hp: headHp, phase: value, hint })),
      {
        label: 'Head 50%',
        hp: Math.floor(headHp * 0.5),
        phase: 'head',
        hint: 'Restarts the Head Phase on this wall with the head at half HP.',
      },
    ],
    defaultMechanicsConfig: {
      infiniteHealth: false,
      olmAttacks: true,
      olmSpecials: true,
      olmMageHandDead: false,
      olmShowFov: false,
      [OLM_START_PHASE_KEY]: '1',
      [OLM_SIDE_KEY]: 'east',
      [OLM_ELEMENT_KEY]: 'random',
    },
    mechanicsToggles: [
      {
        key: OLM_START_PHASE_KEY,
        label: 'Start Phase',
        setup: true,
        choices: OLM_PHASE_CHOICES.map(({ value, label }) => ({ value, label })),
      },
      {
        key: OLM_SIDE_KEY,
        label: 'Olm Wall',
        setup: true,
        choices: [
          { value: 'east', label: 'East' },
          { value: 'west', label: 'West' },
          { value: 'random', label: 'Random' },
        ],
      },
      {
        key: OLM_ELEMENT_KEY,
        label: 'Element',
        setup: true,
        choices: [
          { value: 'random', label: 'Random' },
          ...OLM_ELEMENTS.map((element) => ({ value: element, label: OLM_ELEMENT_LABELS[element] })),
        ],
      },
      { key: 'olmAttacks', label: 'Olm Attacks' },
      { key: 'olmSpecials', label: 'Specials & Elements', dependsOn: 'olmAttacks' },
      {
        key: 'olmMageHandDead',
        label: 'Start 4:1 (Mage Dead)',
        group: 'aid',
        setup: true,
        info: 'Starts with the Right Claw defeated so you can drill 4:1 Melee immediately.',
      },
      {
        key: 'olmShowFov',
        label: 'Head FOV Overlay',
        group: 'aid',
        info: 'Highlights the tiles currently inside Great Olm’s head vision cone.',
      },
    ],
    debugActions: GREAT_OLM_DEBUG_ACTIONS,
  };
}
