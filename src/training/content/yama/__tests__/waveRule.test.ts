// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getPresetById } from '../../../../data/tilePackPresets';
import { getWaveTiles, isWaveTile } from '../../../../encounters/yamaP3/waves';
import { isTileInYamaMeleeRange } from '../../../../npcs/yama/yama';
import { WaveController } from '../../../../render/effects/controllers/WaveController';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import { runAttempt, scriptedPerformer, TrainingDriver } from '../../../driver';
import type { MissReason, Tech, Tile } from '../../../model';
import { beforeOffset, variationsOf, walkTo } from '../../../tech';
import { phase3 } from '../binding';
import { HOME, MAGE_TILES, WAVE_CUE_TILES } from '../learnerPath';
import mageWaves from '../mage-waves.tech';
import shadowWaves from '../shadow-waves.tech';
import { waveConfigIn } from '../waveAnswers';

/**
 * The certificate for what the lessons say about stepping into a shadow wave. Everything here is the
 * simulator's own behavior, played on the engine and drawn by its own wave renderer: no wording about
 * waves may claim more than this.
 *
 * What a wave is (`waves.ts`). Two diagonal arms in an X, each two tiles deep, sweeping south to north
 * at two tiles a tick. The arms cross on one column (x = 30, the middle mage tile's): there the wave is
 * a single band two rows deep, on rows `[r, r + 1]` on one tick and `[r + 2, r + 3]` on the next, with
 * `r` always even. One column to either side the arms sit one above the other, four rows deep; further
 * out they separate into two bands.
 *
 * When it hits (`YamaEncounter.resolveHazards`). The wave check of tick T runs before the player moves
 * on T, so it reads the tile the player ended tick T - 1 on. A click made while tick T - 1 is on screen
 * moves the player on tick T. Standing still, the wave gains two rows a tick on the player; walking
 * toward it, three; running, four. It is passed only by going from two or more rows ahead of its lower
 * row to behind it in one tick, which standing still never does: every way through is one tick wide.
 *
 * What the learner sees (`WaveController.update`, with the viewports' `tickProgress`). The wave is not
 * slid between tiles: while tick T is on screen it is drawn on the lower of its two rows for the first
 * half of the tick (0.3 s) and on the upper for the second half, one wall one tile deep, stepping a
 * tile each half tick. While the clock is held or paused the viewports leave the tick's progress at
 * its end, and the wave is then drawn where the next tick starts it: one row further on. Distances
 * are counted in empty tiles between the learner's tile and the tile the wave is drawn on.
 *
 * The rule. On the crossing column, on a row the wave's lower row lands on (every second row; the
 * middle mage tile is one), with the wave reaching the learner's tile on tick A:
 * - Any click toward the wave made while tick A - 2 is on screen passes it: one tile or many, walking
 *   or running, with or without Ctrl. As that tick begins there are three empty tiles between the
 *   learner and the wave; half way through, two; as it ends (the wave one empty tile away), it is too
 *   late. The window is that one tick, 0.6 s.
 * - A runner has two more windows, each also one tick: two ticks sooner for a click of three tiles or
 *   more, four ticks sooner for five or more. A walker has one more: three ticks sooner, three tiles
 *   or more. Never two ticks in a row, so no way through is more forgiving than the first.
 * - On the rows between, one step never passes; two tiles or more do, at a run in the same window or
 *   at a walk a tick sooner. Beside the crossing column almost nothing passes (see the last tests).
 */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

type Mode = 'run' | 'run off, Ctrl held (runs)' | 'run on, Ctrl held (walks)' | 'run off (walks)';
const MODES: readonly Mode[] = ['run', 'run off, Ctrl held (runs)', 'run on, Ctrl held (walks)', 'run off (walks)'];
const RUNS: readonly Mode[] = ['run', 'run off, Ctrl held (runs)'];
const WALKS: readonly Mode[] = ['run on, Ctrl held (walks)', 'run off (walks)'];

const [waves] = variationsOf(shadowWaves);
const driver = () => new TrainingDriver(engineFor(waves));

/**
 * The waves-only fight with the learner on `start`, played to the `tell` sample; then `click` (a
 * number of tiles straight toward the wave, or a tile), and on until `until`. Returns the tick a wave
 * hit, or null, and each tick's tile from the tell on.
 */
function play(
  on: TrainingDriver,
  options: {
    readonly start: Tile;
    readonly tell: number;
    readonly click: number | Tile | null;
    readonly mode: Mode;
    readonly until: number;
  },
): { readonly hit: number | null; readonly tiles: Tile[] } {
  const { start, tell, click, mode, until } = options;
  const runOff = mode === 'run off, Ctrl held (runs)' || mode === 'run off (walks)';
  const ctrl = mode === 'run off, Ctrl held (runs)' || mode === 'run on, Ctrl held (walks)';
  const situation = phase3.situation({
    loadout: 'learner-mage',
    layers: { waves: true },
    yamaAttacks: false,
    start,
    opener: 'range',
    fireballSeed: 277,
    prefix: runOff ? [{ beforeTick: 1, input: { kind: 'action', action: { type: 'runToggle' } } }] : [],
    throughTick: tell,
  });
  const boundary = on.applySituation({ ...waves, situation } as Tech);
  expect(boundary.sample.tick).toBe(tell);
  expect(boundary.sample.state.isRunEnabled).toBe(!runOff);
  const [x, y] = boundary.sample.state.playerPosition;
  expect([x, y]).toEqual(start);
  if (click !== null) {
    const to: Tile = typeof click === 'number' ? [x, y - click] : click;
    on.apply({ kind: 'walk', to, ...(ctrl ? { ctrl: true as const } : {}) });
  }
  let hit: number | null = null;
  const tiles: Tile[] = [[x, y]];
  for (let tick = tell + 1; tick <= until; tick++) {
    const sample = on.advance();
    if (sample === null) throw new Error(`the fight stopped on tick ${tick}`);
    tiles.push([sample.state.playerPosition[0], sample.state.playerPosition[1]]);
    const struck = sample.state.damageHistory.some(
      (entry) => entry.tick === tick && entry.targetId === 'player' && entry.source === 'Waves',
    );
    if (hit === null && struck) hit = tick;
  }
  return { hit, tiles };
}

/** The first tick a wave is on `tile` at or after `from`: when it hits a player standing there. */
function arrival(tile: Tile, from: number): number {
  for (let tick = from; tick < from + 70; tick++) if (isWaveTile(tile[0], tile[1], tick)) return tick;
  throw new Error(`no wave reaches [${tile}] after tick ${from}`);
}

/** How many tiles in front of a player on `tile` the wave is drawn while `tick` is on screen: first half, then second. */
function drawnAhead(tile: Tile, tick: number): number[] {
  // Both arms draw on the crossing column's tiles; nearer waves only, not the next one entering the arena.
  const nearest = getWaveTiles(tick, tile[0], tile[0], tile[1] - 12, tile[1] - 1);
  return [0, 1].flatMap((layer) => [
    ...new Set(nearest.filter((wave) => wave.layer === layer).map((wave) => tile[1] - wave.y)),
  ]);
}

/** Each trial is played this many ticks past the wave's arrival: the wave is gone, and a later one is another decision. */
const PAST = 3;

/** Every wave of the opening and the first loop, by the tick it reaches the middle tile. */
const ARRIVALS = phase3.waveArrivals(HOME, 140);
/** The rows on the crossing column a learner can stand on near the mage tiles, south to north. */
const COLUMN = HOME[0];
const LOWER_ROWS = [HOME[1] - 2, HOME[1], HOME[1] + 2];
const UPPER_ROWS = [HOME[1] - 1, HOME[1] + 1];

describe('what a shadow wave is, on the grid', () => {
  it('reaches the middle tile once in the opening and three times a loop, as the lessons say', () => {
    expect(ARRIVALS).toEqual([43, 99, 113, 120]);
    expect(phase3.waveArrivals(HOME, 210).slice(4)).toEqual([169, 183, 190]);
  });

  it('is one band two rows deep on the crossing column, moving two rows a tick, its lower row always even', () => {
    for (const hits of ARRIVALS) {
      for (let tick = hits - 3; tick <= hits + 1; tick++) {
        // Around the mage tiles: a wave seven ticks behind is fourteen rows south.
        const rows = [
          ...new Set(getWaveTiles(tick, COLUMN, COLUMN, HOME[1] - 8, HOME[1] + 4).map((wave) => wave.y)),
        ].sort((a, b) => a - b);
        const lower = HOME[1] + 2 * (tick - hits);
        expect(rows, `tick ${tick}`).toEqual([lower, lower + 1]);
        expect(lower % 2).toBe(0);
      }
    }
  });

  it('is four rows deep one column to either side, and two bands further out', () => {
    const rowsOn = (x: number) =>
      [...new Set(getWaveTiles(ARRIVALS[0], x, x, 0, 63).map((wave) => wave.y))].sort((a, b) => a - b);
    for (const side of [-1, 1]) {
      expect(rowsOn(COLUMN + side)).toEqual([HOME[1] - 1, HOME[1], HOME[1] + 1, HOME[1] + 2]);
      expect(rowsOn(COLUMN + 2 * side)).toEqual([HOME[1] - 2, HOME[1] - 1, HOME[1] + 2, HOME[1] + 3]);
    }
  });

  it('runs the same with only the waves on as in the layered lesson, and hits a player standing still as it arrives', () => {
    const alone = driver().applySituation(waves);
    const [layered] = variationsOf(mageWaves);
    const full = new TrainingDriver(engineFor(layered)).applySituation(layered);
    expect(waveConfigIn(alone.sample)).toEqual(waveConfigIn(full.sample));
    const on = driver();
    for (const hits of ARRIVALS) {
      expect(play(on, { start: HOME, tell: hits - 3, click: null, mode: 'run', until: hits + 1 }).hit).toBe(hits);
    }
  });
});

describe('the rule: on the crossing column, click toward the wave when it is four tiles away', () => {
  it('the window is the one tick the wave is drawn four, then three tiles away: every wave, every way of moving', () => {
    const on = driver();
    for (const hits of ARRIVALS) {
      // What is on screen on each tick a learner might click.
      expect(drawnAhead(HOME, hits - 3)).toEqual([6, 5]);
      expect(drawnAhead(HOME, hits - 2)).toEqual([4, 3]);
      expect(drawnAhead(HOME, hits - 1)).toEqual([2, 1]);
      for (const mode of MODES) {
        const at = `wave on tick ${hits}, ${mode}`;
        const step = (tell: number, click = 1) => play(on, { start: HOME, tell, click, mode, until: hits + PAST });
        const inTime = step(hits - 2);
        expect(inTime.hit, at).toBeNull();
        // One tile toward it, under it as it passes.
        expect(inTime.tiles[1], at).toEqual([HOME[0], HOME[1] - 1]);
        // Too early: the step lands in it. Too late: still on the tile as it arrives.
        expect(step(hits - 3).hit, `${at}, a tick early`).toBe(hits - 1);
        expect(step(hits - 1).hit, `${at}, a tick late`).toBe(hits);
        // A longer click straight toward it, in the same window.
        for (const tiles of [2, 3, 4]) expect(step(hits - 2, tiles).hit, `${at}, ${tiles} tiles`).toBeNull();
      }
    }
  });

  it('holds on every row the wave lands its lower row on, and for Ctrl-clicks and run off alike', () => {
    const on = driver();
    for (const row of LOWER_ROWS) {
      const tile: Tile = [COLUMN, row];
      const hits = arrival(tile, 30);
      expect(drawnAhead(tile, hits - 2)).toEqual([4, 3]);
      for (const mode of MODES) {
        const step = (tell: number) => play(on, { start: tile, tell, click: 1, mode, until: hits + PAST }).hit;
        expect(step(hits - 2), `row ${row}, ${mode}`).toBeNull();
        expect(step(hits - 3), `row ${row}, ${mode}, early`).toBe(hits - 1);
        expect(step(hits - 1), `row ${row}, ${mode}, late`).toBe(hits);
      }
    }
  });

  /**
   * Every way through, on every tick: a click of `tiles` toward the wave made `back` ticks before it
   * reaches the learner. "Well past it" is eight tiles. Only the clicks listed pass.
   */
  const LENGTHS = [1, 2, 3, 4, 5, 6, 8];
  const BACKS = [7, 6, 5, 4, 3, 2, 1];
  const passes = {
    'lower row': {
      runs: (back: number, tiles: number) => back === 2 || (back === 4 && tiles >= 3) || (back === 6 && tiles >= 5),
      walks: (back: number, tiles: number) => back === 2 || (back === 5 && tiles >= 3),
    },
    'upper row': {
      runs: (back: number, tiles: number) =>
        (back === 2 && tiles >= 2) || (back === 4 && tiles >= 4) || (back === 6 && tiles >= 6),
      walks: (back: number, tiles: number) => (back === 3 && tiles >= 2) || (back === 6 && tiles >= 4),
    },
  } as const;

  it.each([
    { name: 'the middle mage tile', tile: HOME, row: 'lower row', modes: MODES },
    {
      name: 'four tiles north of it',
      tile: [COLUMN, HOME[1] + 4] as Tile,
      row: 'lower row',
      modes: ['run', 'run on, Ctrl held (walks)'],
    },
    {
      name: 'one tile south of it',
      tile: [COLUMN, HOME[1] - 1] as Tile,
      row: 'upper row',
      modes: ['run', 'run on, Ctrl held (walks)'],
    },
  ] as const)('every click length on every tick, from $name: each way through is one tick wide', ({
    tile,
    row,
    modes,
  }) => {
    const on = driver();
    const hits = arrival(tile, 30);
    const wrong: string[] = [];
    for (const mode of modes) {
      const expected = RUNS.includes(mode) ? passes[row].runs : passes[row].walks;
      for (const tiles of LENGTHS) {
        const passed = BACKS.filter(
          (back) => play(on, { start: tile, tell: hits - back, click: tiles, mode, until: hits + PAST }).hit === null,
        );
        const should = BACKS.filter((back) => expected(back, tiles));
        if (passed.join() !== should.join())
          wrong.push(`${mode}, ${tiles} tiles: passed ${passed}, expected ${should}`);
        // Never two ticks in a row.
        expect(
          passed.some((back) => passed.includes(back - 1)),
          `${mode}, ${tiles} tiles`,
        ).toBe(false);
      }
    }
    expect(wrong).toEqual([]);
  });

  // In the full phase a run of three tiles from the middle tile ends beside Yama, who swings at a
  // player there: the earlier windows cost a hit of their own.
  it('from the middle tile, a click of three tiles or more ends in Yama’s reach', () => {
    const { sample } = driver().applySituation(waves);
    const yama = sample.state.npcs.find((npc) => npc.id === 'yama')!;
    const stands: Tile = [yama.position[0], yama.position[1]];
    expect(isTileInYamaMeleeRange([HOME[0], HOME[1] - 2], stands)).toBe(false);
    expect(isTileInYamaMeleeRange([HOME[0], HOME[1] - 3], stands)).toBe(true);
  });
});

/** The rows the wave renderer draws on column `x` at `tick` plus `progress` of the way to the next. */
function drawnRows(x: number, tick: number, progress: number): number[] {
  const rows = new Set<number>();
  const renderer = {
    upsert: (instance: { transform: { value: { position: readonly number[] } } }) => {
      const [at, y] = instance.transform.value.position;
      if (Math.floor(at) === x) rows.add(Math.floor(y));
    },
    despawn: () => {},
  };
  new WaveController().update(renderer as never, tick, tick + progress, { commands: [] } as never, false, undefined);
  return [...rows].sort((a, b) => a - b);
}

describe('what the learner sees at the moment of the click', () => {
  /** Empty tiles between a learner on `tile` and the nearest row the wave is drawn on, south of them. */
  const emptyTiles = (tile: Tile, tick: number, progress: number) => {
    const rows = drawnRows(tile[0], tick, progress).filter((row) => row < tile[1] && row > tile[1] - 12);
    return rows.length === 0 ? null : tile[1] - Math.max(...rows) - 1;
  };

  it('is drawn on one row at a time, stepping a tile each half tick: never slid between tiles', () => {
    // The arena the renderer reads is the fight's.
    driver().applySituation(waves);
    const [hits] = ARRIVALS;
    for (const progress of [0, 0.25, 0.49]) expect(drawnRows(COLUMN, hits - 2, progress)).toEqual([HOME[1] - 4]);
    for (const progress of [0.5, 0.75, 0.99]) expect(drawnRows(COLUMN, hits - 2, progress)).toEqual([HOME[1] - 3]);
  });

  it('three empty tiles as the click tick begins, two half way through, one as it ends: every wave', () => {
    driver().applySituation(waves);
    for (const hits of ARRIVALS) {
      expect(emptyTiles(HOME, hits - 3, 0)).toBe(5);
      expect(emptyTiles(HOME, hits - 2, 0)).toBe(3);
      expect(emptyTiles(HOME, hits - 2, 0.5)).toBe(2);
      // The next tick's first frame: the first frame on which a click is too late.
      expect(emptyTiles(HOME, hits - 1, 0)).toBe(1);
      expect(emptyTiles(HOME, hits - 1, 0.5)).toBe(0);
    }
  });

  // The viewports leave a tick's progress at its end while nothing advances (`Math.min(elapsed /
  // tickIntervalMs, 1.0)`): a Guided hold on the wave step, or a paused Watch. The wave then rests on
  // the last frame of the click tick, as live play shows it at the end of the window.
  it('a held frame of the click tick shows the wave two empty tiles away: the last frame inside the window', () => {
    driver().applySituation(waves);
    for (const hits of ARRIVALS) {
      expect(emptyTiles(HOME, hits - 2, 1)).toBe(2);
      expect(drawnRows(COLUMN, hits - 2, 1)).toEqual(drawnRows(COLUMN, hits - 2, 0.99));
      // Never the picture of the next tick, which is the first frame of "too late".
      expect(drawnRows(COLUMN, hits - 2, 1)).not.toEqual(drawnRows(COLUMN, hits - 1, 0));
    }
  });
});

describe('cues on the floor that need no counting, for a learner on the middle mage tile', () => {
  it('as the click tick begins the wave’s point is on Yama’s front row, and half way through on the first tile in front of him', () => {
    const { sample } = driver().applySituation(waves);
    const yama = sample.state.npcs.find((npc) => npc.id === 'yama')!;
    const frontRow = yama.position[1] + yama.size - 1;
    expect(COLUMN).toBeGreaterThanOrEqual(yama.position[0]);
    expect(COLUMN).toBeLessThan(yama.position[0] + yama.size);
    // Three free tiles lie between him and the middle mage tile.
    expect(HOME[1] - frontRow - 1).toBe(3);
    // The wave coming at the learner: one seven ticks ahead of it is already far to the north.
    const coming = (tick: number, progress: number) =>
      drawnRows(COLUMN, tick, progress).filter((row) => row <= HOME[1]);
    for (const hits of ARRIVALS) {
      expect(coming(hits - 2, 0)).toEqual([frontRow]);
      expect(coming(hits - 2, 0.5)).toEqual([frontRow + 1]);
      // A tick sooner it is still two rows inside him.
      expect(coming(hits - 3, 0.5)).toEqual([frontRow - 1]);
    }
  });

  // The lessons mark these (`Tech.cuePlaces`), derived from the wave geometry and the home tile.
  it('the cue tiles the lessons mark are exactly where the arms land nearest the learner as the window opens: every wave', () => {
    driver().applySituation(waves);
    const [x, y] = HOME;
    expect([...WAVE_CUE_TILES].sort((a, b) => a[0] - b[0])).toEqual([
      [x - 2, y - 2],
      [x + 2, y - 2],
    ]);
    expect(phase3.waveCueTiles(HOME)).toEqual(WAVE_CUE_TILES);
    /** The tiles within three of the learner the wave is drawn on, by `tick` and `progress`. */
    const drawnNear = (tick: number, progress: number) => {
      const near: Tile[] = [];
      for (let dx = -3; dx <= 3; dx++) {
        for (const row of drawnRows(x + dx, tick, progress)) if (Math.abs(row - y) <= 3) near.push([x + dx, row]);
      }
      return near;
    };
    const distance = (tile: Tile) => Math.max(Math.abs(tile[0] - x), Math.abs(tile[1] - y));
    for (const hits of [...ARRIVALS, ...phase3.waveArrivals(HOME, 210).slice(4)]) {
      const opens = drawnNear(hits - 2, 0);
      // As the window opens the nearest tiles the wave is on are the two cue tiles, and no others that near.
      const nearest = Math.min(...opens.map(distance));
      expect(opens.filter((tile) => distance(tile) === nearest).sort((a, b) => a[0] - b[0])).toEqual(
        [...WAVE_CUE_TILES].sort((a, b) => a[0] - b[0]),
      );
      // Half a tick sooner the wave has not reached them; half a tick later it has moved off them.
      for (const cue of WAVE_CUE_TILES) {
        expect(drawnRows(cue[0], hits - 3, 0.5)).not.toContain(cue[1]);
        expect(drawnRows(cue[0], hits - 2, 0)).toContain(cue[1]);
        expect(drawnRows(cue[0], hits - 2, 0.5)).not.toContain(cue[1]);
      }
    }
    // Every lesson with waves live marks them, with the tiles to stand on, and says which they are.
    for (const lesson of [shadowWaves, mageWaves]) {
      expect(lesson.cuePlaces).toEqual(WAVE_CUE_TILES);
      for (const cue of WAVE_CUE_TILES) expect(lesson.places).toContainEqual(cue);
      expect(lesson.places).toContainEqual(HOME);
    }
  });

  it('the arms reach the tiles two columns to either side, two rows ahead, as the click tick begins; the wiki’s green tile half way through', () => {
    driver().applySituation(waves);
    const [x, y] = HOME;
    const pack = getPresetById('yama_p3_mage_contract')!;
    const green: Tile = [x - 1, y - 2];
    expect(pack.markers.some((marker) => marker.x === green[0] && marker.y === green[1])).toBe(true);
    for (const hits of ARRIVALS) {
      for (const side of [-2, 2]) {
        expect(drawnRows(x + side, hits - 3, 0.5)).not.toContain(y - 2);
        expect(drawnRows(x + side, hits - 2, 0)).toContain(y - 2);
        expect(drawnRows(x + side, hits - 2, 0.5)).not.toContain(y - 2);
      }
      expect(drawnRows(green[0], hits - 2, 0)).not.toContain(green[1]);
      expect(drawnRows(green[0], hits - 2, 0.5)).toContain(green[1]);
    }
  });
});

describe('where the rule stops', () => {
  it('on the rows between, one step never passes; two tiles do, at a run in the same window or at a walk a tick sooner', () => {
    const on = driver();
    for (const row of UPPER_ROWS) {
      const tile: Tile = [COLUMN, row];
      const hits = arrival(tile, 30);
      for (const mode of MODES) {
        for (let tell = hits - 5; tell < hits; tell++) {
          expect(
            play(on, { start: tile, tell, click: 1, mode, until: hits + PAST }).hit,
            `row ${row}, ${mode}, tell ${tell}`,
          ).not.toBeNull();
        }
      }
      for (const mode of RUNS) {
        expect(play(on, { start: tile, tell: hits - 2, click: 2, mode, until: hits + PAST }).hit).toBeNull();
      }
      for (const mode of WALKS) {
        expect(play(on, { start: tile, tell: hits - 3, click: 2, mode, until: hits + PAST }).hit).toBeNull();
        expect(play(on, { start: tile, tell: hits - 2, click: 2, mode, until: hits + PAST }).hit).not.toBeNull();
      }
    }
  });

  // After one step into a wave the learner is on such a row: why the step back comes before a close second wave.
  it('so from one tile into the waves a second wave seven ticks behind cannot be stepped into', () => {
    const on = driver();
    const [, , second, third] = ARRIVALS;
    expect(third - second).toBe(7);
    const stepped: Tile = [HOME[0], HOME[1] - 1];
    const hits = arrival(stepped, second + 1);
    for (let tell = hits - 5; tell < hits; tell++) {
      expect(play(on, { start: stepped, tell, click: 1, mode: 'run', until: hits + PAST }).hit).not.toBeNull();
    }
  });

  /** Every click within four tiles of `tile` on each of the six ticks before a wave reaches it: the ones that pass. */
  function passingClicks(on: TrainingDriver, tile: Tile, mode: Mode): string[] {
    const hits = arrival(tile, 30);
    const passing: string[] = [];
    for (let back = 6; back >= 1; back--) {
      for (let dx = -4; dx <= 4; dx++) {
        for (let dy = -4; dy <= 4; dy++) {
          if (dx === 0 && dy === 0) continue;
          const click: Tile = [tile[0] + dx, tile[1] + dy];
          if (play(on, { start: tile, tell: hits - back, click, mode, until: hits + PAST + 1 }).hit === null) {
            passing.push(`${back} ticks before, to [${click}]`);
          }
        }
      }
    }
    return passing;
  }

  // The other four mage tiles are not for these waves: in the base phase both arms arrive together and
  // cross on the middle tile's column.
  it('beside the crossing column on the middle tile’s row, no click within four tiles passes, on any tick', () => {
    const on = driver();
    const tile: Tile = [COLUMN + 1, HOME[1]];
    expect(MAGE_TILES).toContainEqual(tile);
    expect(passingClicks(on, tile, 'run')).toEqual([]);
    expect(passingClicks(on, tile, 'run on, Ctrl held (walks)')).toEqual([]);
    // Its mirror image: one step in each direction, and the diagonal run in, checked the same.
    const mirror: Tile = [COLUMN - 1, HOME[1]];
    const hits = arrival(mirror, 30);
    for (const [dx, dy] of [...NEIGHBORS, [1, -2], [2, -3]] as const) {
      const click: Tile = [mirror[0] + dx, mirror[1] + dy];
      expect(play(on, { start: mirror, tell: hits - 2, click, mode: 'run', until: hits + PAST }).hit).not.toBeNull();
    }
  }, 120_000);

  it('beside it one row south, only a run diagonally onto the crossing column passes: no walk, no single step', () => {
    const on = driver();
    const [x, y] = [COLUMN + 1, HOME[1] - 1];
    expect(MAGE_TILES).toContainEqual([x, y]);
    expect(passingClicks(on, [x, y], 'run')).toEqual([
      `4 ticks before, to [${[x - 1, y - 4]}]`,
      `2 ticks before, to [${[x - 3, y - 4]}]`,
      `2 ticks before, to [${[x - 2, y - 3]}]`,
      `2 ticks before, to [${[x - 1, y - 2]}]`,
    ]);
    expect(passingClicks(on, [x, y], 'run on, Ctrl held (walks)')).toEqual([]);
    // Its mirror image passes the mirrored run, and no single step.
    const mirror: Tile = [COLUMN - 1, y];
    const hits = arrival(mirror, 30);
    const run = (click: Tile) => play(on, { start: mirror, tell: hits - 2, click, mode: 'run', until: hits + PAST });
    expect(run([mirror[0] + 1, y - 2]).hit).toBeNull();
    for (const [dx, dy] of NEIGHBORS) expect(run([mirror[0] + dx, y + dy]).hit).not.toBeNull();
  }, 120_000);
});

const NEIGHBORS: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

/**
 * What a wave hit says. A learner who stood where one step works is told the timing; one who stood
 * anywhere else is told where to stand, since no timing of a single step would have helped there.
 */
describe('why a wave hit: the timing, or where the learner stood', () => {
  // The timing is what the waves tip answers; where they stood is not, so that reason declines the tip.
  const TIMING: MissReason = { reason: 'A shadow wave hit you. At two tiles away it is too late.' };
  const PLACE: MissReason = {
    reason: 'A shadow wave hit you. Stand on the middle tile, where its two arms cross: one step works there.',
    untipped: true,
  };
  const [check] = shadowWaves.sections[0].goal.expect;
  const [layered] = variationsOf(mageWaves);
  const hazard = layered.sections[0].goal.avoid.find((each) => each.name === 'shadow wave hit')!;

  /** The reason the wave check gives on the tick it hits a learner who starts on `start` and clicks as given. */
  function reasons(start: Tile, back: number | null, click: number | Tile = 1): MissReason[] {
    const on = driver();
    const hits = arrival(start, 30);
    const situation = phase3.situation({
      loadout: 'learner-mage',
      layers: { waves: true },
      yamaAttacks: false,
      start,
      opener: 'range',
      fireballSeed: 277,
      throughTick: hits - 6,
    });
    const boundary = on.applySituation({ ...waves, situation } as Tech);
    const found: MissReason[] = [];
    for (let tick = boundary.sample.tick + 1; tick <= hits + PAST; tick++) {
      if (back !== null && tick === hits - back + 1) {
        const [x, y] = start;
        on.apply({ kind: 'walk', to: typeof click === 'number' ? [x, y - click] : click });
      }
      const sample = on.advance()!;
      const context = { start: boundary.sample, offset: sample.tick - boundary.sample.tick };
      const said = check.observe(sample, context);
      const hazardSaid = hazard.observe(sample, context);
      if (said !== null && !said.passed) {
        const { passed: _passed, ...why } = said;
        found.push(why);
        // The layered lessons' wave hazard says the same on the same sample.
        expect(hazardSaid).toStrictEqual(why);
      }
    }
    return found;
  }

  it('says the timing to a learner on the middle tile who stood still, clicked a tick late or a tick early', () => {
    expect(reasons(HOME, null)[0]).toStrictEqual(TIMING);
    expect(reasons(HOME, 1)[0]).toStrictEqual(TIMING);
    expect(reasons(HOME, 3)[0]).toStrictEqual(TIMING);
    // And on the other tiles of that column where one step works.
    expect(reasons([COLUMN, HOME[1] + 2], null)[0]).toStrictEqual(TIMING);
  });

  it('says where to stand to a learner hit anywhere one step does not work, whenever they clicked', () => {
    for (const tile of MAGE_TILES.filter((each) => each[0] !== COLUMN)) {
      expect(reasons(tile, null)[0], `[${tile}]`).toStrictEqual(PLACE);
      expect(reasons(tile, 2)[0], `[${tile}], a step two ticks before`).toStrictEqual(PLACE);
    }
    // One tile into the waves on the crossing column: the row between.
    expect(reasons([COLUMN, HOME[1] - 1], null)[0]).toStrictEqual(PLACE);
    // A step from there lands on a tile where one step works, with the wave already on it: the timing again.
    expect(reasons([COLUMN, HOME[1] - 1], 2)[0]).toStrictEqual(TIMING);
  });

  it('says nothing when the step was right', () => {
    expect(reasons(HOME, 2)).toEqual([]);
  });

  // Out of the waves' path the tip's timing was not what was missed: no tip beside it.
  it('says the waves never reached a learner who left their path, without the tip, once the wave is gone', () => {
    const [world] = variationsOf(shadowWaves);
    // North, ahead of the wave and out of the band it is confined to: it never gets there.
    const away = { waves: [beforeOffset(1, walkTo([HOME[0], HOME[1] + 14]))] };
    expect(runAttempt(engineFor(world), world, scriptedPerformer(away, world)).verdict).toMatchObject({
      passed: false,
      // The last tick the wave is anywhere in the arena: until then it could still reach them.
      tick: 50,
      evidence: 'shadow wave skip',
      reason: 'The waves never reached you. Stay in their path and step into each one.',
      untipped: true,
    });
  });

  it('says the wave hit a learner who ran off to the side, where one of its arms then arrives', () => {
    const [world] = variationsOf(shadowWaves);
    // Ten tiles east the wave is past the middle tile for five ticks before its arm gets there.
    const aside = { waves: [beforeOffset(1, walkTo([HOME[0] + 10, HOME[1]]))] };
    expect(runAttempt(engineFor(world), world, scriptedPerformer(aside, world)).verdict).toMatchObject({
      passed: false,
      tick: 48,
      evidence: 'shadow wave skip',
      ...PLACE,
    });
  });
});
