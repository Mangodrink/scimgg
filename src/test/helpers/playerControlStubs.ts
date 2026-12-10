import type { EncounterContext } from '../../core/encounters/types';

type PlayerControlOps = Pick<
  EncounterContext,
  'teleportPlayer' | 'pushPlayer' | 'lockPlayerActionsUntil' | 'bindPlayerMovementUntil' | 'releasePlayerMovementBind'
>;

function unexpected(name: keyof PlayerControlOps): never {
  throw new Error(`${name} was called on a hand-built context; drive a real SimulationEngine to test player control`);
}

/**
 * The engine-owned player-control operations, as stubs that throw, for tests that build an
 * `EncounterContext` (or a hook context) by hand and do not exercise player control. Never give
 * them behavior: a teleport, an action lock or a bind is tested against a real `SimulationEngine`.
 */
export function createUnusedPlayerControlOps(): PlayerControlOps {
  return {
    teleportPlayer: () => unexpected('teleportPlayer'),
    pushPlayer: () => unexpected('pushPlayer'),
    lockPlayerActionsUntil: () => unexpected('lockPlayerActionsUntil'),
    bindPlayerMovementUntil: () => unexpected('bindPlayerMovementUntil'),
    releasePlayerMovementBind: () => unexpected('releasePlayerMovementBind'),
  };
}
