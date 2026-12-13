import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EncounterVisualEvent } from '../../core/events/encounterVisual';
import {
  OLM_ACID_SPLASH_EVENT,
  OLM_AUTO_HEAL_END_EVENT,
  OLM_CLAW_SPECIAL,
  OLM_CLAW_SPECIAL_EVENT,
  OLM_CRYSTAL_BURST_EVENT,
  OLM_EXIT_CRYSTAL_EVENT,
  OLM_LIFE_SIPHON_HIT_EVENT,
  OLM_PHASE_ANIM_EVENT,
  OLM_PORTAL_WARP_EVENT,
  OLM_TRANSITION_WAVE_EVENT,
} from '../../encounters/greatOlm/constants';
import { OLM_SPOTANIMS } from '../../npcs/olm/constants';
import { AudioEngine } from '../AudioEngine';
import { EventAudioPlayer } from '../EventAudioPlayer';
import { olmAudioRules } from '../olmAudioRules';

afterEach(() => vi.restoreAllMocks());

function createPlayer() {
  const engine = new AudioEngine();
  const playSpy = vi.spyOn(engine, 'play').mockImplementation(() => undefined);
  const player = new EventAudioPlayer(engine, olmAudioRules);
  return { player, playSpy };
}

describe('olmAudioRules', () => {
  it('plays area sounds for head projectiles and deduplicates multi-projectile launches', () => {
    const { player, playSpy } = createPlayer();

    // Magic auto (1339) -> 3749 delayed 12 cycles (240ms) at area range 13
    const magicEvent: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 1,
      tick: 10,
      animations: [],
      graphics: [],
      projectiles: [
        {
          spotAnimId: OLM_SPOTANIMS.magicAuto,
          sourcePosition: [40.5, 44.5],
          target: { kind: 'tile', position: [35, 44] },
          startDelayCycles: 32,
          endDelayCycles: 66,
          slope: 5,
          startOffset: 0,
          startHeight: 340,
          endHeight: 160,
        },
      ],
    };
    player.onEvents([magicEvent], [35, 44]);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(
      3749,
      expect.objectContaining({ channel: 'area', delayMs: 240 }),
      'event:encounter_visual',
    );

    // Ranged auto (1340) -> 1784 delayed 12 cycles (240ms).
    playSpy.mockClear();
    const rangedEvent: EncounterVisualEvent = {
      ...magicEvent,
      eventId: 3,
      projectiles: [{ ...magicEvent.projectiles[0], spotAnimId: OLM_SPOTANIMS.rangeAuto }],
    };
    player.onEvents([rangedEvent], [35, 44]);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(
      1784,
      expect.objectContaining({ channel: 'area', delayMs: 240 }),
      'event:encounter_visual',
    );

    // Prayer Spheres (1341/1343/1345) -> 1784 delayed 10 cycles (200ms).
    playSpy.mockClear();
    const sphereEvent: EncounterVisualEvent = {
      ...magicEvent,
      eventId: 4,
      projectiles: [{ ...magicEvent.projectiles[0], spotAnimId: OLM_SPOTANIMS.magicSphere }],
    };
    player.onEvents([sphereEvent], [35, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([[1784, 'area', 200]]);

    // Life Siphon emits 2 healSpit projectiles on one tick -> single deduplicated 1784 sound (12 cycles, 240ms).
    playSpy.mockClear();
    const siphonEvent: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 2,
      tick: 14,
      animations: [],
      graphics: [],
      projectiles: [
        [30, 40],
        [31, 41],
      ].map((pos) => ({
        spotAnimId: OLM_SPOTANIMS.healSpit,
        sourcePosition: [40.5, 44.5],
        target: { kind: 'tile', position: pos as [number, number] },
        startDelayCycles: 32,
        endDelayCycles: 81,
        slope: 5,
        startOffset: 0,
        startHeight: 340,
        endHeight: 0,
      })),
    };
    player.onEvents([siphonEvent], [35, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([[1784, 'area', 240]]);

    // Acid Spray emits its acidSpit projectiles on one tick -> single deduplicated 1784 sound (12 cycles, 240ms).
    playSpy.mockClear();
    const acidEvent: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 5,
      tick: 16,
      animations: [],
      graphics: [],
      projectiles: [
        [30, 40],
        [31, 41],
        [32, 42],
      ].map((pos) => ({
        spotAnimId: OLM_SPOTANIMS.acidSpit,
        // From the east wall's middle mouth tile (38, 44), with the spray's `46 + 10 * d` flight.
        sourcePosition: [38.5, 44.5],
        target: { kind: 'tile', position: pos as [number, number] },
        startDelayCycles: 32,
        endDelayCycles: 46 + 10 * Math.max(Math.abs(pos[0] - 38), Math.abs(pos[1] - 44)),
        slope: 5,
        startOffset: 0,
        startHeight: 340,
        endHeight: 0,
      })),
    };
    player.onEvents([acidEvent], [35, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([[1784, 'area', 240]]);
  });

  it("hears Acid Spray's launch within 15 tiles and Acid Drip's within 13, both 12 cycles late", () => {
    const resolve = olmAudioRules.encounter_visual.resolve;
    if (typeof resolve !== 'function') throw new Error('expected a resolver');
    const spit = (target: EncounterVisualEvent['projectiles'][number]['target']): EncounterVisualEvent => ({
      type: 'encounter_visual',
      eventId: 1,
      tick: 1,
      animations: [],
      graphics: [],
      projectiles: [
        {
          spotAnimId: OLM_SPOTANIMS.acidSpit,
          sourcePosition: [38.5, 44.5],
          target,
          startDelayCycles: 32,
          endDelayCycles: 96,
          slope: 5,
          startOffset: 0,
          startHeight: 340,
          endHeight: 0,
        },
      ],
    });
    const sounds = (event: EncounterVisualEvent) => {
      const result = resolve(event);
      return result.kind === 'play' ? result.sound : null;
    };
    expect(sounds(spit({ kind: 'tile', position: [33, 44] }))).toEqual([
      { id: 1784, delayCycles: 12, position: [38.5, 44.5], range: 15, channel: 'area' },
    ]);
    expect(sounds(spit({ kind: 'actor', actorId: 'player', size: 1, position: [33, 44] }))).toEqual([
      { id: 1784, delayCycles: 12, position: [38.5, 44.5], range: 13, channel: 'area' },
    ]);
  });

  it('plays the acid splash 3308 on each landed Acid Spray pool, heard within 3 tiles', () => {
    const { player, playSpy } = createPlayer();
    player.onEvents(
      [
        { eventId: 1, tick: 5, type: OLM_ACID_SPLASH_EVENT, position: [35, 44] },
        { eventId: 2, tick: 5, type: OLM_ACID_SPLASH_EVENT, position: [37, 44] },
      ],
      [33, 44],
    );
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [3308, 'area', undefined],
    ]);
  });

  it('plays the Falling Crystal shatter sound on its graphic and the Crystal Burst sound a tick after the eruption', () => {
    const { player, playSpy } = createPlayer();
    const event: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 10,
      tick: 30,
      animations: [],
      projectiles: [],
      graphics: [
        {
          spotAnimId: OLM_SPOTANIMS.fallingCrystalShatter,
          target: { kind: 'tile', position: [35, 44] },
          delayCycles: 0,
          height: 0,
        },
      ],
    };
    player.onEvents([event, { eventId: 11, tick: 30, type: OLM_CRYSTAL_BURST_EVENT, position: [34, 44] }], [34, 44]);
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [1021, 'area', undefined],
      [3821, 'area', 600],
    ]);
  });

  it('plays Left Claw special, Auto-Heal end and phase rise/fall sounds, the rise delayed 15 cycles and without a 1021', () => {
    const { player, playSpy } = createPlayer();

    player.onEvents(
      [
        {
          eventId: 20,
          tick: 40,
          type: OLM_CLAW_SPECIAL_EVENT,
          special: OLM_CLAW_SPECIAL.LIGHTNING,
          position: [38, 38],
        },
        { eventId: 21, tick: 41, type: OLM_PHASE_ANIM_EVENT, kind: 'fall', position: [38, 44] },
        { eventId: 22, tick: 76, type: OLM_PHASE_ANIM_EVENT, kind: 'rise', position: [25, 44] },
        { eventId: 23, tick: 92, type: OLM_AUTO_HEAL_END_EVENT, position: [38, 38] },
      ],
      [33, 44],
    );

    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [1551, 'area', undefined],
      [3405, 'area', undefined],
      [3405, 'area', 300],
      [1551, 'area', undefined],
    ]);
  });

  it('plays lightning on each bolt tile, the portal warp, a landed Life Siphon, the exit crystal and a transition wave', () => {
    const { player, playSpy } = createPlayer();
    const lightning: EncounterVisualEvent = {
      type: 'encounter_visual',
      eventId: 30,
      tick: 50,
      animations: [],
      projectiles: [],
      graphics: [
        {
          spotAnimId: OLM_SPOTANIMS.lightning,
          target: { kind: 'tile', position: [33, 44] },
          delayCycles: 0,
          height: 0,
        },
        {
          spotAnimId: OLM_SPOTANIMS.lightning,
          target: { kind: 'tile', position: [34, 45] },
          delayCycles: 0,
          height: 0,
        },
      ],
    };
    player.onEvents(
      [
        lightning,
        { eventId: 31, tick: 51, type: OLM_PORTAL_WARP_EVENT, position: [33, 44] },
        { eventId: 32, tick: 52, type: OLM_LIFE_SIPHON_HIT_EVENT, position: [39, 42] },
        { eventId: 33, tick: 53, type: OLM_EXIT_CRYSTAL_EVENT, position: [32, 50] },
        { eventId: 34, tick: 54, type: OLM_TRANSITION_WAVE_EVENT, position: [33, 43] },
      ],
      [33, 44],
    );
    expect(playSpy.mock.calls.map(([id, opts]) => [id, opts?.channel, opts?.delayMs])).toEqual([
      [3887, 'area', undefined],
      [3887, 'area', undefined],
      [200, 'area', undefined],
      [124, 'area', undefined],
      [1021, 'area', undefined],
      [3821, 'area', 100],
      [3834, 'area', undefined],
    ]);
  });
});
