import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaConfig, setCollisionMap } from '../../core/constants';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import type { CollisionMap } from '../../rs/collision/WalkabilityAnalyzer';
import { TrainingDriver } from '../driver';
import { type MoveFacts, moveFactsOf, projectGroundClick, projectNoInput, STILL } from '../groundClick';
import type { ProjectedMove, TakeInput, Tile } from '../model';
import lineDodge from './fixtures/lobby/line-dodge.tech';
import { SPOT } from './sessionFixtures';
import { engineFor, saveArena } from './testEngine';

type Ground = Extract<TakeInput, { readonly kind: 'walk' }>;

/** A ground click on `to`. */
function ground(to: Tile): Ground {
  return { kind: 'walk', to };
}

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

/** An open 64x64 map with `blocked` tiles impassable. */
function collisionMap(blocked: readonly Tile[]): CollisionMap {
  const flags = new Int32Array(64 * 64);
  for (const [x, y] of blocked) flags[x + y * 64] |= CollisionFlag.OBJECT;
  const getFlag = (x: number, y: number) => (x < 0 || y < 0 || x >= 64 || y >= 64 ? -1 : flags[x + y * 64]);
  return {
    sizeX: 64,
    sizeY: 64,
    flags,
    getFlag,
    hasFlag: (x, y, flag) => getFlag(x, y) !== -1 && (getFlag(x, y) & flag) !== 0,
    flag: (x, y, flag) => {
      flags[x + y * 64] |= flag;
    },
    unflag: (x, y, flag) => {
      flags[x + y * 64] &= ~flag;
    },
  };
}

/**
 * The lobby on its situation (the player on the spot), with `blocked` installed: the projection of
 * `click` made on that sample after `before`, and the tiles the engine then shows on each next tick.
 */
function projectedAndPlayed(
  click: TakeInput & { kind: 'walk' },
  blocked: readonly Tile[] = [],
  before: TakeInput[] = [],
) {
  const driver = new TrainingDriver(engineFor(lineDodge));
  const { sample } = driver.applySituation(lineDodge);
  setCollisionMap(collisionMap(blocked));
  const move = projectGroundClick(moveFactsOf(sample), click, before);
  for (const input of [...before, click]) driver.apply(input);
  const shown = new Map<number, Tile>();
  for (let ticks = 0; ticks < 12; ticks++) {
    const next = driver.advance()!;
    shown.set(next.tick, [next.state.playerPosition[0], next.state.playerPosition[1]]);
  }
  return { tell: sample, move, shown };
}

function known(move: ProjectedMove | { unknown: string }): ProjectedMove {
  if ('unknown' in move) throw new Error(`unknown: ${move.unknown}`);
  return move;
}

/**
 * Doing nothing after a tell is carrying on, not a click on the tile the player stands on. Each case
 * is the lobby engine advanced with no input, against what the projection said it would show.
 */
describe('projecting no input at all', () => {
  /** A click `first` made on the situation, `after` ticks played on with nothing more: that sample, and the ticks then played with no input. */
  function leftAlone(first: TakeInput, after = 1, blocked: readonly Tile[] = []) {
    const driver = new TrainingDriver(engineFor(lineDodge));
    driver.applySituation(lineDodge);
    setCollisionMap(collisionMap(blocked));
    driver.apply(first);
    let tell = driver.advance()!;
    for (let ticks = 1; ticks < after; ticks++) tell = driver.advance()!;
    const facts = moveFactsOf(tell);
    const shown = new Map<number, Tile>();
    for (let ticks = 0; ticks < 8; ticks++) {
      const next = driver.advance()!;
      shown.set(next.tick, [next.state.playerPosition[0], next.state.playerPosition[1]]);
    }
    return { tell, facts, shown };
  }

  it.each([
    ['a run under way goes on to where it was clicked', ground([39, 25]), 1, []],
    ['a walk under way, Ctrl held against run, goes on at a walk', { kind: 'walk', to: [36, 25], ctrl: true }, 2, []],
    [
      'around a wall in the way',
      ground([36, 25]),
      1,
      [
        [34, 24],
        [34, 25],
        [34, 26],
      ],
    ],
    ['a walk that has arrived stays', ground([33, 25]), 1, []],
    ['one that arrived ticks ago stays', ground([32, 25]), 3, []],
  ] as const)('shows the tiles the engine moves the player on: %s', (_case, first, after, blocked) => {
    const { tell, facts, shown } = leftAlone(first as TakeInput, after, blocked as readonly Tile[]);
    const projected = known(projectNoInput(facts));
    for (const [tick, tile] of shown) expect(projected.at(tick), `tick ${tick}`).toEqual(tile);
    expect(projected.at(tell.tick)).toEqual(tell.state.playerPosition);
  });

  it('is not a click on the tile the player stands on, which stops them there', () => {
    const { tell, facts, shown } = leftAlone(ground([39, 25]));
    expect(tell.state.playerPosition).toEqual([33, 25]);
    expect(facts.onward).toEqual({ kind: 'walking', to: [39, 25], running: true });
    // With no input the engine has them on (35, 25) a tick on; the click on their own tile keeps them on (33, 25).
    expect(shown.get(tell.tick + 1)).toEqual([35, 25]);
    expect(known(projectNoInput(facts)).at(tell.tick + 1)).toEqual([35, 25]);
    expect(known(projectGroundClick(facts, ground([33, 25]))).at(tell.tick + 1)).toEqual([33, 25]);
  });

  it('says nothing of a player following a target, or whose walk did not move them on the tell', () => {
    const { tell } = leftAlone(ground([39, 25]));
    const chasing = { ...tell, walkTarget: null, state: { ...tell.state, attackTarget: 'boss' } };
    expect(projectNoInput(moveFactsOf(chasing))).toEqual({ unknown: 'You are following your target.' });
    // Attacking from where they stand: nothing moves them.
    const inReach = { ...chasing, state: { ...chasing.state, playerIsMoving: false } };
    expect(moveFactsOf(inReach).onward).toEqual(STILL);
    const held = { ...tell, state: { ...tell.state, playerIsMoving: false } };
    expect(projectNoInput(moveFactsOf(held))).toEqual({ unknown: 'Your walk is held up.' });
    expect(projectNoInput(moveFactsOf({ ...tell, walkHeld: true }))).toEqual({ unknown: 'Your walk is held up.' });
  });
});

describe('projecting a ground click', () => {
  it.each([
    ['running in a straight line', ground([36, 25]), []],
    ['walking, with Ctrl held against run', { kind: 'walk', to: [34, 25], ctrl: true } as const, []],
    [
      'around a wall in the way',
      ground([34, 25]),
      [
        [32, 24],
        [32, 25],
        [32, 26],
      ] as Tile[],
    ],
    ['to a blocked tile, as near as the path gets', ground([33, 25]), [[33, 25]] as Tile[]],
    ['to its own tile, staying put', ground(SPOT), []],
  ] as const)('shows the tiles the engine moves the player on, %s', (_case, click, blocked) => {
    const { tell, move, shown } = projectedAndPlayed(click, blocked);
    const projected = known(move);
    expect(projected).toMatchObject({ tellTick: tell.tick, from: SPOT, to: click.to });
    for (const [tick, tile] of shown) expect(projected.at(tick), `tick ${tick}`).toEqual(tile);
    // Through the tell, the tile the tell showed.
    expect(projected.at(tell.tick)).toEqual(SPOT);
  });

  it('runs two tiles a tick on the run setting, and walks one with Ctrl held against it', () => {
    const run = known(projectedAndPlayed(ground([36, 25])).move);
    expect(run.ticks.map((tick) => tick.steps.length)).toEqual([2, 2, 1]);
    const walk = known(projectedAndPlayed({ kind: 'walk', to: [34, 25], ctrl: true }).move);
    expect(walk.ticks.map((tick) => tick.position)).toEqual([
      [32, 25],
      [33, 25],
      [34, 25],
    ]);
  });

  it('takes the walls into account: a blocked line is walked around, never through', () => {
    const { move } = projectedAndPlayed(ground([34, 25]), [
      [32, 24],
      [32, 25],
      [32, 26],
    ]);
    const steps = known(move).ticks.flatMap((tick) => tick.steps);
    expect(steps.some(([x, y]) => x === 32 && y >= 24 && y <= 26)).toBe(false);
  });

  it('projects a run-orb click staged before it, and refuses to guess past any input that could change the walk', () => {
    const toggled = projectedAndPlayed(ground([36, 25]), [], [{ kind: 'action', action: { type: 'runToggle' } }]);
    const projected = known(toggled.move);
    for (const [tick, tile] of toggled.shown) expect(projected.at(tick), `tick ${tick}`).toEqual(tile);
    const prayer: TakeInput = { kind: 'action', action: { type: 'protectionPrayer', prayer: null } };
    expect('unknown' in projectedAndPlayed(ground([36, 25]), [], [prayer]).move).toBe(false);
    const { sample } = new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge);
    const eat: TakeInput = { kind: 'action', action: { type: 'itemAction', slot: 0, option: 'Eat' } as never };
    expect(projectGroundClick(moveFactsOf(sample), ground([36, 25]), [eat])).toEqual({
      unknown: 'An input before the click could change where it goes.',
    });
  });

  it('lets a staged run-orb click clear the Ctrl override, as draining it does in the engine', () => {
    const ctrlClick: Ground = { kind: 'walk', to: [32, 31], ctrl: true };
    const { move, shown } = projectedAndPlayed(ctrlClick, [], [{ kind: 'action', action: { type: 'runToggle' } }]);
    const projected = known(move);
    for (const [tick, tile] of shown) expect(projected.at(tick), `tick ${tick}`).toEqual(tile);
  });

  describe('only as far as the mechanic reads', () => {
    const facts = (energy: number): MoveFacts => ({
      tick: 10,
      from: SPOT,
      runEnabled: true,
      energy,
      walkHeld: false,
      onward: STILL,
      arena: getArenaConfig(),
      unbounded: true,
    });

    it('judges a long click on the ticks read, where run energy is still known', () => {
      expect(projectGroundClick(facts(300), ground([41, 25]))).toEqual({
        unknown: 'Your run energy could run out on the way.',
      });
      // Read through tick 12: two running ticks, both on known energy.
      const move = known(projectGroundClick(facts(300), ground([41, 25]), [], 12));
      expect(move.ticks.map((tick) => tick.position)).toEqual([
        [33, 25],
        [35, 25],
      ]);
      expect(move.at(12)).toEqual([35, 25]);
      expect(() => move.at(13)).toThrow("past the aim's readsThrough (12)");
    });

    it('still refuses a position it cannot know within the ticks read', () => {
      expect(projectGroundClick(facts(100), ground([41, 25]), [], 12)).toEqual({
        unknown: 'Your run energy could run out on the way.',
      });
    });

    it('reads on past the interval once the click has arrived', () => {
      const move = known(projectGroundClick(facts(300), ground([33, 25]), [], 12));
      expect(move.at(20)).toEqual([33, 25]);
    });
  });

  describe('when it cannot be known', () => {
    const facts = (change: Partial<MoveFacts>): MoveFacts => ({
      tick: 10,
      from: SPOT,
      runEnabled: true,
      energy: 10_000,
      walkHeld: false,
      onward: STILL,
      arena: getArenaConfig(),
      unbounded: true,
      ...change,
    });

    it('says the player cannot move when the walk is held', () => {
      expect(projectGroundClick(facts({ walkHeld: true }), ground([33, 25]))).toEqual({
        unknown: 'You cannot move on this tick.',
      });
    });

    it('runs only while energy surely lasts', () => {
      // Enough for the first tick's two steps, not surely for the second's.
      expect(projectGroundClick(facts({ energy: 100 }), ground([36, 25]))).toEqual({
        unknown: 'Your run energy could run out on the way.',
      });
      // One run tick is exact on the tell's energy.
      expect(known(projectGroundClick(facts({ energy: 1 }), ground([33, 25]))).ticks).toHaveLength(1);
      // Walking does not depend on it.
      expect(known(projectGroundClick(facts({ energy: 0, runEnabled: false }), ground([36, 25]))).ticks).toHaveLength(
        5,
      );
    });

    it("says so once the arena is no longer the tell's", () => {
      const tell = facts({});
      setCollisionMap(collisionMap([]));
      expect(projectGroundClick(tell, ground([33, 25]))).toEqual({ unknown: 'The arena changed since the tell.' });
    });
  });

  it('captures what it needs from the tell, so the sample is not kept past its tick', () => {
    const { sample } = new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge);
    const { proxy, revoke } = Proxy.revocable(sample, {});
    const facts = moveFactsOf(proxy);
    // The host's sample is gone after its tick: reading it now would throw.
    revoke();
    expect(known(projectGroundClick(facts, ground([33, 25]))).ticks.length).toBeGreaterThan(0);
  });
});
