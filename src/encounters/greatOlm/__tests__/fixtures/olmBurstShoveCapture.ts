// Reduced melee timing observations from RSProx sub-820. The issue comments record the
// prior swing cadence, shove tick, tile/range checks and lack of a fresh NPC click.
export const OLM_BURST_SHOVE_ATTACKS = [
  {
    // https://github.com/scimgg/scimgg/issues/91#issuecomment-7591696311
    name: 'in range with a swing due on the shove tick',
    shoveTick: 8499,
    dueTick: 8499,
    swingTick: 8500,
    stepBack: false,
    sequenceId: 1114,
  },
  {
    // https://github.com/scimgg/scimgg/issues/91#issuecomment-7591008745
    name: 'out of range with a swing already due the following tick',
    shoveTick: 8020,
    dueTick: 8021,
    swingTick: 8021,
    stepBack: true,
    sequenceId: 1114,
  },
] as const;
