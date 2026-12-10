import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaConfig, setArenaConfig } from '../../../../core/constants';
import type { FireballAngle } from '../../../../encounters/yamaP3/constants';
import { open } from '../../../__tests__/sessionFixtures';
import { saveArena } from '../../../__tests__/testEngine';
import { projectGroundClick, STILL } from '../../../groundClick';
import type { Tile } from '../../../model';
import { walkTo } from '../../../tech';
import { type CrashTell, crashAim, crashAnswer, lastRead } from '../crashAnswers';
import perfectDodge from '../perfect-dodge.tech';
import { bakeYamaArena, installYamaArena, yamaArenaAvailable } from './yamaArena';

/**
 * On the arena the app bakes from the cache, walls and all, Guided never holds a crash step that no
 * click can answer: where neither perfect tile can be reached it guides ordinary avoidance instead.
 */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

const ATTACK_YAMA = { kind: 'action', action: { type: 'attackTarget', targetId: 'yama' } } as const;

describe.skipIf(!yamaArenaAvailable())("Guided's crash holds on Yama's real arena", () => {
  it('guides ordinary avoidance when both perfect tiles are out of reach, and moves on once answered', async () => {
    const arena = await installYamaArena();
    // The first line north–south; the learner walks to the west wall before the burst.
    const { host, session, view } = open(perfectDodge, 'guided', { pickVariation: () => 0 });
    await host.settle();
    host.learnerScript.set(51, [walkTo([20, 38])]);
    host.learnerScript.set(56, [ATTACK_YAMA]);
    host.learnerScript.set(58, [walkTo([18, 37])]);
    host.learnerScript.set(59, [walkTo([19, 37])]);
    session.start();
    host.tickUntil(() => view().guided?.state === 'holding');
    expect(view().guided?.hold).toMatchObject({ tick: 56, prompt: 'One tile east or west of the center fireball.' });
    host.learner(walkTo([19, 37]));
    host.tickUntil(() => view().guided?.state !== 'between');
    // The diagonal set aimed on 59 at [18,37]: its perfect tiles [19,38] and [17,36] are walls.
    expect(arena.walkableTiles?.has('19,38')).toBe(false);
    expect(arena.walkableTiles?.has('17,36')).toBe(false);
    expect(view().guided?.hold).toMatchObject({ tick: 59, prompt: 'No perfect tile reachable: step to either side.' });
    // Some click clears it: the learner tries tiles nearby until one is taken.
    const tried: string[] = [];
    for (let dx = -2; dx <= 2 && view().guided?.state === 'holding'; dx++) {
      for (let dy = -2; dy <= 2 && view().guided?.state === 'holding'; dy++) {
        const to: Tile = [19 + dx, 37 + dy];
        tried.push(`${to}`);
        host.learner(walkTo(to));
      }
    }
    expect(view().guided?.state, `tried ${tried.join(' ')}`).not.toBe('holding');
    expect(host.tick()).toBe(true);
    expect(view().tick).toBe(60);
  }, 120_000);

  it('holds no crash step that no click can answer: a horizontal line on the east wall', async () => {
    const arena = await bakeYamaArena();
    setArenaConfig(arena, false);
    const tell = (from: Tile, angle: FireballAngle): CrashTell => ({
      set: { id: 0, center: from, angle, aimedTick: 100 },
      facts: {
        tick: 100,
        from,
        runEnabled: true,
        energy: 100,
        walkHeld: false,
        onward: STILL,
        arena: getArenaConfig(),
        unbounded: false,
      },
      markUp: true,
    });
    const corner = tell([44, 26], 'horizontal');
    expect(crashAim(corner, 'ordinary')).toEqual({ reason: 'No tile you can reach in time clears these fireballs.' });
    expect(crashAim(corner, 'perfect')).toEqual({ reason: 'No tile you can reach in time clears these fireballs.' });
    // Rightly: no walkable tile of the arena, clicked walking or running, clears it.
    for (const ctrl of [false, true]) {
      const cleared = [...arena.walkableTiles!].filter((key) => {
        const [x, y] = key.split(',').map(Number);
        const move = projectGroundClick(corner.facts, { to: [x, y], ctrl }, [], lastRead(corner.set));
        return !('unknown' in move) && crashAnswer(corner.set, move.at).accepted;
      });
      expect(cleared, `ctrl ${ctrl}`).toEqual([]);
    }
    // The other lines there are held.
    expect(crashAim(tell([44, 26], 'vertical'), 'ordinary')).toMatchObject({
      instruction: 'Fireballs north–south: step to either side.',
    });
  }, 120_000);
});
