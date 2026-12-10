import type { AudioChannel, AudioEngine } from './AudioEngine';

export interface SoundPlayOptions {
  volume?: number; // multiplier 0-1, default 1.0
  channel?: AudioChannel; // 'sfx' (default) or 'area' for positional/environment sounds
  delayMs?: number;
  /**
   * The client's own feedback for a press or hover on an interface, not a sound of the fight: it
   * plays through {@link AudioEngine.setFightSuspended}.
   */
  interfaceSound?: boolean;
}
