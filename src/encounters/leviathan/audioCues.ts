import type { TickEvents } from '../../core/events/TickEvents';
import { LEVIATHAN_AUDIO_EVENT } from '../../types/leviathan';
import type { Coordinate } from '../../types/simulation';

/**
 * The sounds the server plays in the fight, each on the tick of its cause (docs/architecture/audio-sound-ids.md, Leviathan). The crumble's 7035 rides on graphic 2474's own clip, a frame sound the cache plays, so it is not here.
 */
export type LeviathanAudioCue =
  | 'spawn'
  | 'magicLaunch'
  | 'rangedLaunch'
  | 'meleeLaunch'
  | 'magicImpact'
  | 'rangedImpact'
  | 'meleeImpact'
  | 'bossHit'
  | 'death'
  | 'stunCry'
  | 'lightningStart'
  | 'spinStart'
  | 'beam'
  | 'orbLanding'
  | 'spitStart'
  | 'spit'
  | 'explosionStart'
  | 'explosion'
  | 'rockLanding'
  | 'roarRumble';

/** The event that plays `cue`. `position` places the cue's area sounds; the bare sounds ignore it. */
function leviathanAudioEvent(cue: LeviathanAudioCue, position?: Readonly<Coordinate>) {
  return {
    type: LEVIATHAN_AUDIO_EVENT,
    cue,
    ...(position ? { position: [position[0], position[1]] as Coordinate } : {}),
  };
}

export function emitLeviathanAudio(
  tickEvents: TickEvents,
  cue: LeviathanAudioCue,
  position?: Readonly<Coordinate>,
): void {
  tickEvents.emit(leviathanAudioEvent(cue, position));
}
