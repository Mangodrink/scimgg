import { describe, expect, it } from 'vitest';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { OLM_SPOTANIMS } from '../../../npcs/olm/constants';
import type { Coordinate } from '../../../types/simulation';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { createOlmTestEngine, olmState, restoreArenaGlobalsAfterEach } from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

function runSeededOlm(seed: number, ticks = 60) {
  const engine = new SimulationEngine({
    encounter: new GreatOlmEncounter(seed),
    startPos: [33, 44],
    mechanics: {
      infiniteHealth: true,
      olmAttacks: true,
      olmSpecials: true,
      olmSide: 'random',
      olmElement: 'random',
    },
    combatSeed: seed,
  });

  const frames: unknown[] = [];
  for (let i = 0; i < ticks; i++) {
    const target: Coordinate = i % 8 < 4 ? [33, 48] : [33, 40];
    engine.advanceTick(target);
    const snap = engine.getEncounterSnapshot();
    expect(() => structuredClone(snap)).not.toThrow();
    frames.push(structuredClone(snap));
  }
  return frames;
}

describe('Great Olm snapshot cloneability and seeded determinism', () => {
  it('produces structuredClone-safe snapshots that replay identically on the same seed', () => {
    const runA = runSeededOlm(0x5eed1234, 60);
    const runB = runSeededOlm(0x5eed1234, 60);
    expect(runB).toEqual(runA);
  });

  it('reproduces an identical run when reset with captured encounter seeds', () => {
    const first = new GreatOlmEncounter(0xabcdef01);
    const second = new GreatOlmEncounter(1);
    second.reset(first.getSeeds());

    const engineA = new SimulationEngine({
      encounter: first,
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmSide: 'random', olmElement: 'random' },
      combatSeed: 9001,
    });
    const engineB = new SimulationEngine({
      encounter: second,
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmSide: 'random', olmElement: 'random' },
      combatSeed: 9001,
    });

    for (let i = 0; i < 40; i++) {
      engineA.advanceTick([32, 44]);
      engineB.advanceTick([32, 44]);
      expect(engineB.getEncounterSnapshot()).toEqual(engineA.getEncounterSnapshot());
    }
  });

  it('replays a retry of the same run exactly as the first attempt, hazard ids and crystal drop tiles included', () => {
    // The engine reuses its encounter on a retry, so nothing a run spawns may leak into the next.
    const engine = createOlmTestEngine([33, 44], { olmStartPhase: 'head', olmSpecials: true }, 83);
    const runConfig = engine.getRunConfig();
    const play = () => {
      const frames: unknown[] = [];
      for (let t = 1; t <= 12; t++) {
        engine.advanceTick([33, 44]);
        const crystalSources = engine
          .getLastTickEvents()
          .filter(isEncounterVisualEvent)
          .flatMap((ev) => ev.projectiles)
          .filter((p) => p.spotAnimId === OLM_SPOTANIMS.fallingCrystal)
          .map((p) => p.sourcePosition);
        frames.push(structuredClone({ snapshot: engine.getEncounterSnapshot(), crystalSources }));
      }
      return frames;
    };
    const first = play();
    expect(olmState(engine).fallingCrystals.length).toBeGreaterThan(0);
    engine.reset(undefined, runConfig);
    expect(play()).toEqual(first);
  });
});
