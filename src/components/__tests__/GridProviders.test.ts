import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../core/events/types';
import type { SimulationState } from '../../types/simulation';
import { PrayerType } from '../../types/simulation';
import {
  presentationTimelineKey,
  resolveDisplayLayers,
  resolveFightStartCountdownForDisplay,
  resolveInputPresentationForDisplay,
} from '../GridProviders';

const LIVE_PRESENTATION = {
  armedSpell: 'Ice Barrage',
  inputPresentation: {
    runEnabled: false,
    specialAttackActive: true,
    selectedAttackStyleIndex: 2,
    selectedSpell: 'Wind Strike',
    getTargetTile: () => [32, 37] as [number, number],
    getStartPositionPreparation: () => null,
  },
  prayerPresentation: {
    protection: PrayerType.ProtectMagic,
    boost: [],
    independent: [],
    visualOverrides: { [PrayerType.ProtectMelee]: true },
    anyLit: true,
  },
  quickPrayersActive: true,
  targetTile: [32, 37] as [number, number],
};

describe('resolveInputPresentationForDisplay', () => {
  it('preserves live input presentation during live play', () => {
    expect(resolveInputPresentationForDisplay(false, false, LIVE_PRESENTATION)).toBe(LIVE_PRESENTATION);
  });

  it('isolates a replay from live input presentation', () => {
    expect(resolveInputPresentationForDisplay(true, false, LIVE_PRESENTATION)).toEqual({
      armedSpell: null,
      inputPresentation: undefined,
      prayerPresentation: undefined,
      quickPrayersActive: false,
      targetTile: null,
    });
  });
});

describe('resolveFightStartCountdownForDisplay', () => {
  it('passes the live countdown through during live play', () => {
    expect(resolveFightStartCountdownForDisplay(false, 'holding')).toBe('holding');
    expect(resolveFightStartCountdownForDisplay(false, 'released')).toBe('released');
    expect(resolveFightStartCountdownForDisplay(false, null)).toBeUndefined();
  });

  it('withholds it from replay and training frames', () => {
    expect(resolveFightStartCountdownForDisplay(true, 'holding')).toBeUndefined();
    expect(resolveFightStartCountdownForDisplay(true, 'released')).toBeUndefined();
  });
});

describe('resolveDisplayLayers', () => {
  const frame = (tick: number) => ({
    state: { currentTick: tick } as SimulationState,
    events: [{ eventId: tick, tick, type: 'x' }] as GameEvent[],
  });
  const live = frame(30);

  it('shows the live fight everywhere during live play', () => {
    expect(resolveDisplayLayers(live, null)).toEqual({ hud: live, scene: live });
  });

  it("gives a training frame to the scene alone: inventory, equipment and the HUD's timeline stay live", () => {
    const shown = frame(19);
    expect(resolveDisplayLayers(live, shown)).toEqual({ hud: live, scene: shown });
  });
});

describe('presentationTimelineKey', () => {
  const base = { encounterKind: 'yama_p3', sceneLoadId: 2, engineId: 3, attempt: 4, shown: 'live' } as const;

  it('changes with each real attempt, so a same-tick replacement is a discontinuity', () => {
    expect(presentationTimelineKey(base)).not.toBe(presentationTimelineKey({ ...base, attempt: 5 }));
  });

  it('separates the live fight, a replay and a training frame', () => {
    const keys = new Set(
      (['live', 'replay', 'training-frame'] as const).map((shown) => presentationTimelineKey({ ...base, shown })),
    );
    expect(keys.size).toBe(3);
  });
});
