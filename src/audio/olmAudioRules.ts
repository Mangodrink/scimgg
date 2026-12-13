import { isEncounterVisualEvent } from '../core/events/encounterVisual';
import {
  OLM_ACID_SPLASH_EVENT,
  OLM_AUTO_HEAL_END_EVENT,
  OLM_CLAW_SPECIAL_EVENT,
  OLM_CRYSTAL_BURST_EVENT,
  OLM_EXIT_CRYSTAL_EVENT,
  OLM_LIFE_SIPHON_HIT_EVENT,
  OLM_MAGIC_SPLASH_EVENT,
  OLM_PHASE_ANIM_EVENT,
  OLM_PORTAL_WARP_EVENT,
  OLM_TRANSITION_WAVE_EVENT,
} from '../encounters/greatOlm/constants';
import { OLM_SPOTANIMS } from '../npcs/olm/constants';
import { coordinateFrom, play, type SoundRule, silent, type TimedSound } from './EventAudioPlayer';

const OLM_SPHERE_PROJECTILES = new Set<number>([
  OLM_SPOTANIMS.magicSphere,
  OLM_SPOTANIMS.rangeSphere,
  OLM_SPOTANIMS.meleeSphere,
]);

/** Sound `id` from the event's `position`, heard within `range` tiles (unplaced without a position). */
function areaSoundRule(type: string, id: number, range: number): SoundRule {
  return {
    resolve: (event) => {
      if (event.type !== type) return silent;
      const position = coordinateFrom('position' in event ? event.position : undefined);
      return play({ id, ...(position ? { position, range, channel: 'area' as const } : {}) });
    },
    preloadIds: [id],
  };
}

/**
 * Great Olm audio layer, mapped 1:1 from verified RSProx packet captures (`sub-843`,
 * `sub-3282`, `sub-3285`, `sub-3389`, `sub-820`) and OpenRS2 cache 2772 synth patches. Delays and
 * ranges follow the outside.wiki encounter recordings (local archive, revisions 242/243; each sound's
 * evidence in great-olm-facts-spec.md). Each event carries the position the game plays its sound from
 * (`OLM_SOUND_ORIGINS`), not necessarily an NPC's tile.
 */
export const olmAudioRules: Record<string, SoundRule> = {
  encounter_visual: {
    resolve: (event) => {
      if (!isEncounterVisualEvent(event)) return silent;
      const sounds: TimedSound[] = [];
      const emittedLaunchSounds = new Set<number>();

      const pushLaunchOnce = (sound: TimedSound): void => {
        if (emittedLaunchSounds.has(sound.id)) return;
        emittedLaunchSounds.add(sound.id);
        sounds.push(sound);
      };

      for (const proj of event.projectiles) {
        if (proj.spotAnimId === OLM_SPOTANIMS.magicAuto) {
          pushLaunchOnce({
            id: 3749,
            delayCycles: 12,
            position: proj.sourcePosition,
            range: 13,
            channel: 'area',
          });
        } else if (proj.spotAnimId === OLM_SPOTANIMS.rangeAuto) {
          pushLaunchOnce({
            id: 1784,
            delayCycles: 12,
            position: proj.sourcePosition,
            range: 15,
            channel: 'area',
          });
        } else if (OLM_SPHERE_PROJECTILES.has(proj.spotAnimId)) {
          pushLaunchOnce({
            id: 1784,
            delayCycles: 10,
            position: proj.sourcePosition,
            range: 15,
            channel: 'area',
          });
        } else if (proj.spotAnimId === OLM_SPOTANIMS.acidSpit) {
          // Acid Spray's spits to tiles: range 15; Acid Drip's at the player: range 13 (RSProx; live kills).
          pushLaunchOnce({
            id: 1784,
            delayCycles: 12,
            position: proj.sourcePosition,
            range: proj.target.kind === 'tile' ? 15 : 13,
            channel: 'area',
          });
        } else if (proj.spotAnimId === OLM_SPOTANIMS.healSpit) {
          pushLaunchOnce({
            id: 1784,
            delayCycles: 12,
            position: proj.sourcePosition,
            range: 15,
            channel: 'area',
          });
        }
      }

      for (const graphic of event.graphics) {
        const position = graphic.target.kind === 'tile' ? graphic.target.position : undefined;
        if (graphic.spotAnimId === OLM_SPOTANIMS.fallingCrystalShatter) {
          sounds.push({
            id: 1021,
            ...(graphic.delayCycles > 0 ? { delayCycles: graphic.delayCycles } : {}),
            ...(position ? { position, range: 4, channel: 'area' as const } : {}),
          });
        } else if (graphic.spotAnimId === OLM_SPOTANIMS.lightning) {
          // Every fresh bolt tile sounds on it (13,327/13,327 recorded, `LkQFdwRQ@3452`).
          sounds.push({ id: 3887, ...(position ? { position, range: 3, channel: 'area' as const } : {}) });
        }
      }

      return sounds.length > 0 ? play(sounds) : silent;
    },
    preloadIds: [1021, 1784, 3749, 3887],
  },
  [OLM_CRYSTAL_BURST_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_CRYSTAL_BURST_EVENT) return silent;
      const position = coordinateFrom(event.position);
      // A tick after the eruption, as its large crystals go.
      return play({
        id: 3821,
        delayCycles: 30,
        ...(position ? { position, range: 2, channel: 'area' as const } : {}),
      });
    },
    preloadIds: [3821],
  },
  [OLM_CLAW_SPECIAL_EVENT]: areaSoundRule(OLM_CLAW_SPECIAL_EVENT, 1551, 15),
  [OLM_MAGIC_SPLASH_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_MAGIC_SPLASH_EVENT) return silent;
      const position = coordinateFrom(event.position);
      const delayCycles = typeof event.delayCycles === 'number' && event.delayCycles > 0 ? event.delayCycles : 0;
      return play({
        id: 227,
        ...(delayCycles > 0 ? { delayCycles } : {}),
        ...(position ? { position, range: 2, channel: 'area' as const } : {}),
      });
    },
    preloadIds: [227],
  },
  [OLM_TRANSITION_WAVE_EVENT]: areaSoundRule(OLM_TRANSITION_WAVE_EVENT, 3834, 15),
  [OLM_PORTAL_WARP_EVENT]: areaSoundRule(OLM_PORTAL_WARP_EVENT, 200, 3),
  // Every Acid Spray pool as it lands; a drip's pools are silent (RSProx).
  [OLM_ACID_SPLASH_EVENT]: areaSoundRule(OLM_ACID_SPLASH_EVENT, 3308, 3),
  [OLM_LIFE_SIPHON_HIT_EVENT]: areaSoundRule(OLM_LIFE_SIPHON_HIT_EVENT, 124, 10),
  [OLM_EXIT_CRYSTAL_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_EXIT_CRYSTAL_EVENT) return silent;
      const position = coordinateFrom(event.position);
      const area = position ? { position, range: 10, channel: 'area' as const } : {};
      return play([
        { id: 1021, ...area },
        { id: 3821, delayCycles: 5, ...area },
      ]);
    },
    preloadIds: [1021, 3821],
  },
  [OLM_AUTO_HEAL_END_EVENT]: areaSoundRule(OLM_AUTO_HEAL_END_EVENT, 1551, 15),
  [OLM_PHASE_ANIM_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_PHASE_ANIM_EVENT) return silent;
      const position = coordinateFrom(event.position);
      const areaOpts = position ? { position, range: 15, channel: 'area' as const } : {};
      // No 1021 on a rise: in the recordings a 1021 there is always a coincident falling-crystal shatter.
      if (event.kind === 'rise') {
        return play({ id: 3405, delayCycles: 15, ...areaOpts });
      }
      if (event.kind === 'fall') {
        return play({ id: 3405, ...areaOpts });
      }
      return silent;
    },
    preloadIds: [3405],
  },
};
