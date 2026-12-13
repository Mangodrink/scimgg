import type { LeviathanAudioCue } from '../encounters/leviathan/audioCues';
import { LEVIATHAN_AUDIO_EVENT } from '../types/leviathan';
import { coordinateFrom, play, type SoundRule, silent, type TimedSound } from './EventAudioPlayer';

/**
 * The Awakened Leviathan's server-played sounds. Each cue's ids, delays and ranges are read off two Awakened packet logs (P1, a full kill, and P2), a normal-mode one (N) and community recordings (derivation in docs/architecture/audio-sound-ids.md, Leviathan, and the facts in the `leviathanSoundCapture.ts` fixture). Names are RuneLite's gameval `SoundEffectID` (BSD-2-Clause, commit 5d515bc6bc2dc3b1d79629088858ecb48b5a3ae4).
 *
 * The sounds on its clips are frame sounds that `FrameSoundTracker` plays from the cache, so none of them is here: adding one would play it twice.
 */
const CUE_SOUNDS: Record<LeviathanAudioCue, readonly TimedSound[]> = {
  // DT2_LEVBOSS_SPAWN_03, with its spawn clip.
  spawn: [{ id: 7037 }],
  // DT2_LEVBOSS_*_LAUNCH_SOUND_01, on each orb's launch tick.
  magicLaunch: [{ id: 7030 }],
  rangedLaunch: [{ id: 7041 }],
  meleeLaunch: [{ id: 7040 }],
  // DT2_LEVBOSS_MAGIC_IMPACT_SOUND_01, _RANGED_ and _MELEE_, on an orb that hurts the player.
  magicImpact: [{ id: 7023 }],
  rangedImpact: [{ id: 7026 }],
  meleeImpact: [{ id: 7025 }],
  // DT2_LEVBOSS_HIT_IMPACT_01, once on any tick it takes a hit, on its centre.
  bossHit: [{ id: 7031, range: 10 }],
  // DT2_LEVBOSS_DEATH_02, on its centre as it dies.
  death: [{ id: 7034, delayCycles: 9, range: 15 }],
  // DT2_LEVBOSS_STUN_CRY_01, with every roar clip (10282): a volley's roar, a wound's and the enrage roar.
  stunCry: [{ id: 7043, delayCycles: 5 }],
  // DT2_LEVBOSS_LIGHTNING_START_01 on the wound that starts a Lightning Barrage, DT2_LEVBOSS_360_START_01 with its spin.
  lightningStart: [{ id: 7486, delayCycles: 10 }],
  spinStart: [{ id: 7051, delayCycles: 41 }],
  // DT2_LEVBOSS_LIGHTNING_ATTACK_01 on each beam tick, DT2_LEVBOSS_LIGHTNING_IMPACT_02 on each orb's tile as it lands.
  beam: [{ id: 7050, delayCycles: 4 }],
  orbLanding: [{ id: 7039, range: 3 }],
  // The Smoke Blast: DT2_LEVBOSS_SPIT_START_01 with its spit clip, DT2_LEVBOSS_SPIT_SINGLESHOT_04 on each spit,
  // DT2_LEVBOSS_EXPLOSION_START_01 with its explosion clip and DT2_LEVBOSS_EXPLOSION_01 on the blast.
  spitStart: [{ id: 7032, delayCycles: 9 }],
  spit: [{ id: 7028, delayCycles: 2 }],
  explosionStart: [{ id: 7044, delayCycles: 17 }],
  explosion: [{ id: 7045 }],
  // BARBASSAULT_SPLAT and DT2_LEVBOSS_BRAIN_IMPACT_01 on a rock's or a spit's tile as it lands.
  rockLanding: [
    { id: 3308, range: 5 },
    { id: 7035, range: 5 },
  ],
  // RUMBLING on every roar's debris tick, the enrage roar's included. The game loops it 5 times; it plays once here.
  roarRumble: [{ id: 1678 }],
};

function isCue(value: unknown): value is LeviathanAudioCue {
  return typeof value === 'string' && Object.hasOwn(CUE_SOUNDS, value);
}

export const leviathanAudioRules: Record<string, SoundRule> = {
  [LEVIATHAN_AUDIO_EVENT]: {
    resolve: (event) => {
      if (event.type !== LEVIATHAN_AUDIO_EVENT || !isCue(event.cue)) return silent;
      const sounds = CUE_SOUNDS[event.cue];
      // Only a sound with a range is an area sound; the bare ones never take the cue's position.
      const position = coordinateFrom(event.position);
      return play(
        sounds.map((sound) => (sound.range === undefined ? { ...sound, position: null } : sound)),
        position ? { position } : undefined,
      );
    },
    preloadIds: [...new Set(Object.values(CUE_SOUNDS).flatMap((sounds) => sounds.map(({ id }) => id)))],
  },
};
