import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../../core/constants';
import { isSouthOfArenaEntrance } from '../../../../encounters/yamaP3/constants';
import { getWaveTiles, isWaveTile } from '../../../../encounters/yamaP3/waves';
import type { RenderQueue } from '../../../core/commands';
import { SpotAnimRenderer } from '../../SpotAnimRenderer';
import { WaveController } from '../WaveController';

const BOUNDS = { minX: 0, maxX: 63, minY: 0, maxY: 63, width: 64, height: 64 };

function highlightedTiles(tick: number, progress = 0.25): Set<string> {
  const queue: RenderQueue = { replayPresentationReady: true, commands: [] };
  new WaveController().update(new SpotAnimRenderer(), tick, tick + progress, queue, true);
  const tiles = new Set<string>();
  for (const command of queue.commands) {
    if (command.kind !== 'mesh3d') continue;
    const [, , x, y] = command.meshId.split('-');
    tiles.add(`${x},${y}`);
  }
  return tiles;
}

function inArenaWaveTiles(tick: number): Set<string> {
  return new Set(
    getWaveTiles(tick, BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY)
      .filter((tile) => !isSouthOfArenaEntrance(tile.y))
      .map((tile) => `${tile.x},${tile.y}`),
  );
}

describe('WaveController wave-tile debug overlay', () => {
  let previousArena: ReturnType<typeof getArenaConfig>;
  let previousAllowUnbounded: boolean;

  beforeEach(() => {
    previousArena = getArenaConfig();
    previousAllowUnbounded = getArenaAllowUnboundedFallback();
    setArenaConfig({ bounds: BOUNDS, walkableTiles: null, collisionMap: null }, true);
  });

  afterEach(() => {
    setArenaConfig(previousArena, previousAllowUnbounded);
  });

  it("highlights the tiles that hit a player who ends the shown tick on them (next tick's wave)", () => {
    let checked = 0;
    for (let tick = 0; tick < 200; tick++) {
      const highlighted = highlightedTiles(tick);
      expect(highlighted).toEqual(inArenaWaveTiles(tick + 1));
      for (const key of highlighted) {
        const [x, y] = key.split(',').map(Number);
        expect(isWaveTile(x, y, tick + 1)).toBe(true);
      }
      if (highlighted.size > 0) checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('shows nothing on the last tick a wave is drawn, since it can no longer hit', () => {
    const lastDrawnTick = Array.from({ length: 200 }, (_, tick) => tick).find(
      (tick) => inArenaWaveTiles(tick).size > 0 && inArenaWaveTiles(tick + 1).size === 0,
    );
    if (lastDrawnTick === undefined) throw new Error('Expected a wave to finish within 200 ticks');

    expect(highlightedTiles(lastDrawnTick).size).toBe(0);
  });

  it('keys highlights to the displayed state tick at any interpolation progress, including 1', () => {
    for (let tick = 0; tick < 200; tick++) {
      const expected = inArenaWaveTiles(tick + 1);
      for (const progress of [0, 0.25, 1]) expect(highlightedTiles(tick, progress)).toEqual(expected);
    }
  });
});

describe('WaveController wave drawing against the state tick', () => {
  let previousArena: ReturnType<typeof getArenaConfig>;
  let previousAllowUnbounded: boolean;

  beforeEach(() => {
    previousArena = getArenaConfig();
    previousAllowUnbounded = getArenaAllowUnboundedFallback();
    setArenaConfig({ bounds: BOUNDS, walkableTiles: null, collisionMap: null }, true);
  });

  afterEach(() => {
    setArenaConfig(previousArena, previousAllowUnbounded);
  });

  /** The tiles the wave is drawn on with the state on `tick` and the frame `progress` of the way to the next. */
  function drawnTiles(tick: number, progress: number): string[] {
    const drawn: string[] = [];
    const renderer = {
      upsert: (instance: { transform: { value: { position: readonly number[] } } }) => {
        const [x, y] = instance.transform.value.position;
        drawn.push(`${Math.floor(x)},${Math.floor(y)}`);
      },
      despawn: () => {},
    };
    const queue: RenderQueue = { replayPresentationReady: true, commands: [] };
    new WaveController().update(renderer as unknown as SpotAnimRenderer, tick, tick + progress, queue, false);
    return drawn.sort();
  }

  const layerTiles = (tick: number, layer: 0 | 1) =>
    getWaveTiles(tick, BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY)
      .filter((tile) => tile.layer === layer && !isSouthOfArenaEntrance(tile.y))
      .map((tile) => `${tile.x},${tile.y}`)
      .sort();

  it('draws the lower row for the first half of a tick and the upper for the second, as before', () => {
    let checked = 0;
    for (let tick = 0; tick < 200; tick++) {
      for (const progress of [0, 0.25, 0.49]) expect(drawnTiles(tick, progress)).toEqual(layerTiles(tick, 0));
      for (const progress of [0.5, 0.75, 0.99]) expect(drawnTiles(tick, progress)).toEqual(layerTiles(tick, 1));
      if (layerTiles(tick, 0).length > 0) checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  // A held or paused clock leaves the tick's progress at 1 with the state tick unchanged.
  it('rests on the last frame of the shown tick while the state tick does not advance, never the next tick’s first', () => {
    let moved = 0;
    for (let tick = 0; tick < 200; tick++) {
      for (const progress of [1, 1.5, 3]) expect(drawnTiles(tick, progress)).toEqual(layerTiles(tick, 1));
      if (layerTiles(tick, 1).join() !== layerTiles(tick + 1, 0).join()) moved++;
    }
    // The next tick's first row is a different one: this is what a held frame used to show.
    expect(moved).toBeGreaterThan(0);
  });
});
