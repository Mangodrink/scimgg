import type { DebugActionInfo } from '../../core/encounters/types';
import type { OlmPhase, PrayerSphereType } from './constants';

export type GreatOlmEncounterCommand =
  | { readonly encounter: 'great_olm'; readonly type: 'trigger-crystal-burst' }
  | { readonly encounter: 'great_olm'; readonly type: 'trigger-lightning' }
  | { readonly encounter: 'great_olm'; readonly type: 'trigger-portal' }
  | { readonly encounter: 'great_olm'; readonly type: 'trigger-prayer-sphere'; readonly sphere: PrayerSphereType }
  | { readonly encounter: 'great_olm'; readonly type: 'trigger-acid-drip' }
  | { readonly encounter: 'great_olm'; readonly type: 'trigger-life-siphon' }
  | { readonly encounter: 'great_olm'; readonly type: 'jump-phase'; readonly phase: OlmPhase };

export const GREAT_OLM_DEBUG_ACTIONS: readonly DebugActionInfo[] = [
  { command: { encounter: 'great_olm', type: 'trigger-crystal-burst' }, label: 'Crystal Burst' },
  { command: { encounter: 'great_olm', type: 'trigger-lightning' }, label: 'Lightning' },
  { command: { encounter: 'great_olm', type: 'trigger-portal' }, label: 'Teleport Portal' },
  { command: { encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'magic' }, label: 'Magic Sphere' },
  { command: { encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'range' }, label: 'Ranged Sphere' },
  { command: { encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'melee' }, label: 'Melee Sphere' },
  { command: { encounter: 'great_olm', type: 'trigger-acid-drip' }, label: 'Acid Drip' },
  { command: { encounter: 'great_olm', type: 'trigger-life-siphon' }, label: 'Life Siphon' },
  // Phase jumps are the Fight Setup phase chips (`bossHpPresets`); `jump-phase` stays a command for
  // recordings and drivers that issue it.
];
