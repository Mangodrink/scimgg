/** Replays the 11 respawn kills of capture K12 through the simulator, tick for tick (`captureReplay.ts`). */
import { describe, expect, it } from 'vitest';
import { replayCapturedKill } from './captureReplay';
import { CAPTURE_K12, type CapturedKill } from './fixtures/bandosCaptureK12';

describe('General Graardor against capture K12', () => {
  const kills: readonly CapturedKill[] = CAPTURE_K12.replays;

  it('holds the facts its replays are read from', () => {
    expect(kills).toHaveLength(CAPTURE_K12.respawns);
    expect(kills.map((kill) => kill.sergeantsAppear)).toEqual(CAPTURE_K12.sergeantsAppearTicksAfterGraardor);
    for (const offset of CAPTURE_K12.sergeantsAppearTicksAfterGraardor) {
      expect(offset).toBeLessThan(CAPTURE_K12.sergeantCycleTicks);
    }
    const appearances = { spawn: 0, south_east: 0, north_west: 0 };
    for (const kill of kills) appearances[kill.appearance] += 1;
    expect(appearances).toEqual(CAPTURE_K12.appearances);
    // Graardor attacks in exactly four of them: the three off his spawn tile and the late opening.
    const attacked = kills.filter((kill) => kill.graardorAttacks !== '');
    expect(attacked.map((kill) => kill.appearance).sort()).toEqual(['north_west', 'south_east', 'south_east', 'spawn']);
    expect(attacked.find((kill) => kill.appearance === 'spawn')?.shots.startsWith('10@')).toBe(true);
    expect(kills.reduce((ticks, kill) => ticks + kill.killTick + 1, 0)).toBe(838);
  });

  it.each(
    kills.map((kill) => [kill.captureTick, kill] as const),
  )('replays the kill at capture tick %i tick for tick, from his appearance to the killing hit', (_captureTick, kill) => {
    const { simulated, captured, ledger } = replayCapturedKill(kill);
    // Where Graardor and each sergeant stand, which attacks start, and the player's shot: every tick.
    expect(simulated).toEqual(captured);
    // Every captured step off the player was drawn, and each was a step the rules allowed.
    expect(ledger.unused()).toEqual([]);
    expect(ledger.violations()).toEqual([]);
  });

  it('replays the same whatever the seed: nothing compared is left to a roll', () => {
    const kill = kills[3];
    if (!kill) throw new Error('No fourth kill');
    expect(replayCapturedKill(kill, 23).simulated).toEqual(replayCapturedKill(kill, 1).simulated);
  });
});
