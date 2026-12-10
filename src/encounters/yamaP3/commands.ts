export type YamaEncounterCommand =
  | { readonly encounter: 'yama_p3'; readonly type: 'spawn-fireball' }
  | { readonly encounter: 'yama_p3'; readonly type: 'spawn-void-flare' };

export const YAMA_SPAWN_FIREBALL_COMMAND = {
  encounter: 'yama_p3',
  type: 'spawn-fireball',
} as const satisfies YamaEncounterCommand;

export const YAMA_SPAWN_VOID_FLARE_COMMAND = {
  encounter: 'yama_p3',
  type: 'spawn-void-flare',
} as const satisfies YamaEncounterCommand;
