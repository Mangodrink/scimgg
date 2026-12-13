import { type EncounterMapFootprint, resolveEncounterMapFootprint } from '../core/encounters/mapFootprint';
import type { EncounterLocInteractionTarget } from '../core/encounters/types';
import { encounterRegistry } from '../encounters/registry';

/**
 * The displayed encounter's map footprint, a variant kind resolved through its parent descriptor.
 * Undefined for a kind with no descriptor.
 */
export function getEncounterMapFootprint(encounterKind: string): EncounterMapFootprint | undefined {
  const descriptor = encounterRegistry.getDescriptorForKind(encounterKind);
  return descriptor ? resolveEncounterMapFootprint(descriptor) : undefined;
}

const NO_LOC_INTERACTIONS: readonly EncounterLocInteractionTarget[] = [];

/** The scenery objects the displayed encounter lets the player use (`EncounterDescriptor.locInteractions`). */
export function getEncounterLocInteractions(encounterKind: string): readonly EncounterLocInteractionTarget[] {
  return encounterRegistry.getDescriptorForKind(encounterKind)?.locInteractions ?? NO_LOC_INTERACTIONS;
}
