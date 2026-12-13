import { describe, expect, it, vi } from 'vitest';
import {
  LEVIATHAN_SERVER_SOUND_SHAPES,
  type LeviathanServerSoundId,
} from '../../encounters/leviathan/__tests__/fixtures/leviathanSoundCapture';
import type { LeviathanAudioCue } from '../../encounters/leviathan/audioCues';
import { encounterAudioRules } from '../../encounters/presentationModules';
import { LEVIATHAN_AUDIO_EVENT } from '../../types/leviathan';
import type { AudioEngine } from '../AudioEngine';
import { EventAudioPlayer } from '../EventAudioPlayer';
import { FRAME_SOUND_IDS } from '../frameSoundManifest';
import { leviathanAudioRules } from '../leviathanAudioRules';

// The recorded cause of each server sound (docs/architecture/audio-sound-ids.md, Leviathan), in record order.
const CUE_IDS: Record<LeviathanAudioCue, readonly LeviathanServerSoundId[]> = {
  spawn: [7037],
  magicLaunch: [7030],
  rangedLaunch: [7041],
  meleeLaunch: [7040],
  magicImpact: [7023],
  rangedImpact: [7026],
  meleeImpact: [7025],
  bossHit: [7031],
  death: [7034],
  stunCry: [7043],
  lightningStart: [7486],
  spinStart: [7051],
  beam: [7050],
  orbLanding: [7039],
  spitStart: [7032],
  spit: [7028],
  explosionStart: [7044],
  explosion: [7045],
  rockLanding: [3308, 7035],
  roarRumble: [1678],
};

const PLAYER: [number, number] = [33, 30];

function played(cue: LeviathanAudioCue, position?: [number, number]) {
  const play = vi.fn();
  const player = new EventAudioPlayer({ play } as unknown as AudioEngine, leviathanAudioRules);
  player.onEvents(
    [{ type: LEVIATHAN_AUDIO_EVENT, eventId: 1, tick: 10, cue, ...(position ? { position } : {}) }],
    PLAYER,
  );
  return play.mock.calls.map(([id, options]) => ({
    id: id as number,
    channel: options.channel as string,
    delayMs: (options.delayMs ?? 0) as number,
    volume: options.volume as number,
  }));
}

describe('Leviathan audio', () => {
  it('plays the recorded ids for each cue, bare or positioned with the recorded delay', () => {
    for (const [cue, ids] of Object.entries(CUE_IDS) as [LeviathanAudioCue, LeviathanServerSoundId[]][]) {
      const sounds = played(cue, PLAYER);
      expect(
        sounds.map(({ id }) => id),
        cue,
      ).toEqual(ids);
      for (const sound of sounds) {
        const shape = LEVIATHAN_SERVER_SOUND_SHAPES[sound.id as LeviathanServerSoundId];
        expect(sound.channel, `${cue} ${sound.id}`).toBe(shape.kind === 'area' ? 'area' : 'sfx');
        expect(sound.delayMs, `${cue} ${sound.id}`).toBe(shape.delayCycles * 20);
        expect(sound.volume, `${cue} ${sound.id}`).toBe(1);
      }
    }
  });

  it('attenuates each area sound over its recorded range, and plays the bare ones at full volume anywhere', () => {
    for (const [cue, ids] of Object.entries(CUE_IDS) as [LeviathanAudioCue, LeviathanServerSoundId[]][]) {
      const shape = LEVIATHAN_SERVER_SOUND_SHAPES[ids[0]];
      if (shape.kind !== 'area') {
        expect(
          played(cue, [PLAYER[0] + 40, PLAYER[1]]).map(({ volume }) => volume),
          cue,
        ).toEqual(ids.map(() => 1));
        continue;
      }
      const [inside] = played(cue, [PLAYER[0] + shape.range - 1, PLAYER[1]]);
      expect(inside.volume, cue).toBeGreaterThan(0);
      expect(inside.volume, cue).toBeLessThan(1);
      expect(played(cue, [PLAYER[0] + shape.range + 1, PLAYER[1]]), cue).toEqual([]);
    }
  });

  it('covers every recorded server sound; only 7035 is also a frame sound, on the crumble graphic and not a landing', () => {
    const ruleIds = new Set(Object.values(CUE_IDS).flat());
    expect([...ruleIds].sort()).toEqual(Object.keys(LEVIATHAN_SERVER_SOUND_SHAPES).map(Number).sort());
    expect([...ruleIds].filter((id) => FRAME_SOUND_IDS.includes(id))).toEqual([7035]);
  });

  it('is in the encounter rules the app preloads', () => {
    expect(encounterAudioRules()).toContain(leviathanAudioRules);
    const player = new EventAudioPlayer(null as never, leviathanAudioRules);
    expect(player.getAllSoundIds().sort()).toEqual(Object.keys(LEVIATHAN_SERVER_SOUND_SHAPES).map(Number).sort());
  });

  it('ignores an unknown cue', () => {
    expect(played('nope' as LeviathanAudioCue)).toEqual([]);
  });
});
