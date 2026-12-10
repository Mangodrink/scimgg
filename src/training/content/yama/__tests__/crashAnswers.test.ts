import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, type Performer, resolveInput, runAttempt } from '../../../driver';
import { moveFactsOf, projectGroundClick } from '../../../groundClick';
import { applicableBeat, beatAt, respond } from '../../../guided';
import type { Sample, TakeInput, Tech, Tile } from '../../../model';
import { retainSample } from '../../../sample';
import { variationsOf, worldContextOf } from '../../../tech';
import crashRead from '../crash-read.tech';
import {
  type CrashHold,
  type CrashSet,
  type CrashTell,
  crashAim,
  crashAnswer,
  crashFacts,
  crashInstruction,
  crashSetAimedIn,
  crashTicks,
  markUpAtExplosion,
  perfectAnswer,
  perfectInstruction,
} from '../crashAnswers';
import perfectDodge from '../perfect-dodge.tech';

/**
 * The crash answers against the real engine: for a spread of ground clicks at each set's tell, what
 * the classification says equals what the fight then resolves, with no further input until the set
 * has exploded. The classification is given the tiles the engine actually moved the player through,
 * so this pins the danger rules and when they are read; projecting a click onto those tiles is the
 * framework's helper, checked there.
 */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

/** The burst's first line is aimed on 56, the next two on 59 and 62 (`burstDrill.ts`). */
const AIMS = [56, 59, 62];

interface Played {
  readonly tell: Sample;
  readonly set: CrashSet;
  readonly at: (tick: number) => Tile;
  readonly impactHit: boolean;
  readonly explosionHit: boolean;
  readonly perfect: boolean;
}

/** The example up to the tell of the set aimed on `aim`, then `click` (if any), then nothing. */
async function play(world: Tech, aim: number, click: TakeInput | null): Promise<Played> {
  const take = exampleTake(world);
  const declared = world.situation.baseline.reliesOnItemStats === true;
  const samples = new Map<number, Sample>();
  const performer: Performer = ({ position, spawns, nextTick }) => {
    if (position === null) return [];
    if (nextTick === aim + 1) return click === null ? [] : [click];
    if (nextTick > aim) return [];
    return (take[position.sectionId] ?? [])
      .filter((input) => input.beforeOffset === nextTick - position.startTick)
      .flatMap((input) => {
        const resolved = resolveInput(input.input, spawns);
        return resolved === null ? [] : [resolved];
      });
  };
  runAttempt(engineFor(world, declared ? await loadItemStats() : null), world, performer, ({ sample }) => {
    samples.set(sample.tick, retainSample(sample));
  });
  const tell = samples.get(aim)!;
  const set = crashSetAimedIn(tell)!;
  const { impact, explosion } = crashTicks(set);
  const fireballDamage = (tick: number) =>
    samples
      .get(tick)!
      .state.damageHistory.some(
        (entry) => entry.tick === tick && entry.targetId === 'player' && entry.source === 'Fireball',
      );
  return {
    tell,
    set,
    at: (tick) => {
      const [x, y] = samples.get(tick)!.state.playerPosition;
      return [x, y];
    },
    impactHit: fireballDamage(impact),
    explosionHit: fireballDamage(explosion),
    perfect: samples
      .get(explosion)!
      .events.some((event) => event.type === 'yama_perfect_dodge' && event.fireballIndex === set.id),
  };
}

const walk = (to: Tile, ctrl = false): TakeInput => ({ kind: 'walk', to, ...(ctrl ? { ctrl: true as const } : {}) });

/** Every tile within two of the middle, plus farther clicks: along a straight line, Ctrl-walked, and a long run. */
function candidates(center: Tile): { readonly name: string; readonly click: TakeInput | null }[] {
  const near: { name: string; click: TakeInput | null }[] = [{ name: 'no click', click: null }];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if (dx === 0 && dy === 0) continue;
      near.push({ name: `${dx},${dy}`, click: walk([center[0] + dx, center[1] + dy]) });
    }
  }
  const far: [number, number][] = [
    [0, 5],
    [0, -5],
    [5, 0],
    [-5, 0],
    [4, 4],
    [-6, 3],
  ];
  for (const [dx, dy] of far) {
    const to: Tile = [center[0] + dx, center[1] + dy];
    near.push({ name: `${dx},${dy}`, click: walk(to) }, { name: `${dx},${dy} with Ctrl`, click: walk(to, true) });
  }
  return near;
}

const WORLDS = [crashRead, perfectDodge].flatMap((tech) => variationsOf(tech).map((world) => ({ tech, world })));

describe('ordinary avoidance and the perfect dodge agree with what the fight resolves', () => {
  for (const { tech, world } of WORLDS) {
    for (const [index, aim] of AIMS.entries()) {
      const declared = world.situation.baseline.reliesOnItemStats === true;
      it.skipIf(declared && !itemStatsAvailable())(
        `${tech.id}, world ${world.variation ?? 0}, line ${index + 1}`,
        async () => {
          const { set: own } = await play(world, aim, null);
          const mismatches: string[] = [];
          const seen = new Set<string>();
          const ctrlChanged: string[] = [];
          const reads = new Map<string, string>();
          for (const { name, click } of candidates(own.center)) {
            const played = await play(world, aim, click);
            const { impact, explosion } = crashTicks(played.set);
            const read = JSON.stringify([played.at(impact - 1), played.at(explosion - 1)]);
            const plain = reads.get(name.replace(' with Ctrl', ''));
            if (name.endsWith('with Ctrl') && plain !== read) ctrlChanged.push(name);
            reads.set(name, read);
            seen.add(
              played.impactHit ? 'impact' : played.explosionHit ? 'explosion' : played.perfect ? 'perfect' : 'clear',
            );
            const facts = crashFacts(played.set, played.at);
            const resolved = {
              impact: played.impactHit,
              explosion: played.explosionHit,
              perfect: played.perfect,
            };
            const classified = {
              impact: facts.impact,
              explosion: facts.explosion,
              perfect: !facts.impact && !facts.explosion && facts.perfectTile,
            };
            if (JSON.stringify(resolved) !== JSON.stringify(classified)) {
              mismatches.push(
                `${name} (${played.set.angle}): fight ${JSON.stringify(resolved)}, rule ${JSON.stringify(classified)}`,
              );
            }
            expect(crashAnswer(played.set, played.at).accepted).toBe(!played.impactHit && !played.explosionHit);
            expect(markUpAtExplosion(played.set, played.tell) && perfectAnswer(played.set, played.at).accepted).toBe(
              played.perfect,
            );
          }
          expect(mismatches).toEqual([]);
          // The spread meets every result the fight gives (both Techs have Mark of Darkness up), and
          // Ctrl's walk changes where some clicks are read.
          expect([...seen].sort()).toEqual(['clear', 'explosion', 'impact', 'perfect']);
          expect(ctrlChanged.length).toBeGreaterThan(0);
        },
        60_000,
      );
    }
  }
});

describe('the answers a learner meets', () => {
  /** The first line of `crash-read`'s north-south world is aimed at [30,36] on 56. */
  const northSouth = async (to: Tile | null, ctrl = false) => play(crashRead, 56, to === null ? null : walk(to, ctrl));

  it('accepts either side, and two tiles across, for ordinary avoidance; refuses a step along the line', async () => {
    const answer = async (to: Tile) => {
      const played = await northSouth(to);
      return crashAnswer(played.set, played.at);
    };
    expect((await northSouth(null)).set).toMatchObject({ center: [30, 36], angle: 'vertical' });
    for (const to of [
      [31, 36],
      [29, 36],
      [32, 36],
      [28, 36],
    ] as Tile[]) {
      expect(await answer(to), to.join(',')).toEqual({ accepted: true });
    }
    expect(await answer([30, 37])).toEqual({
      accepted: false,
      reason: 'The explosion spreads along the line and would catch you there. Step to the side, east or west.',
    });
  });

  it('tells the impact from the explosion: no failure on the impact for [30,37], the explosion catches it', async () => {
    const along = await northSouth([30, 37]);
    expect([along.impactHit, along.explosionHit]).toEqual([false, true]);
    const stay = await northSouth(null);
    expect(crashAnswer(stay.set, stay.at)).toEqual({
      accepted: false,
      reason: 'You would still be on the line of fireballs when they land. Step to the side, east or west.',
    });
  });

  it('for a perfect dodge, takes both one-tile sides and refuses two tiles across', async () => {
    const answer = async (to: Tile) => {
      const played = await play(perfectDodge, 56, walk(to));
      return perfectAnswer(played.set, played.at);
    };
    expect(await answer([31, 36])).toEqual({ accepted: true });
    expect(await answer([29, 36])).toEqual({ accepted: true });
    expect(await answer([32, 36])).toEqual({
      accepted: false,
      reason: 'Not a perfect dodge. Only the tile exactly one step to the side of the center fireball counts.',
    });
  });

  it('without Mark of Darkness, takes any clearing answer and says why there is no perfect dodge', async () => {
    const played = await play(perfectDodge, 56, walk([32, 36]));
    const tell = (markUp: boolean): CrashTell => ({
      set: played.set,
      facts: moveFactsOf(played.tell),
      markUp,
    });
    expect(markUpAtExplosion(played.set, played.tell)).toBe(true);
    const noMark = crashAim(tell(false), 'perfect') as CrashHold;
    expect(noMark.instruction).toBe('No Mark of Darkness: step to either side.');
    expect(noMark.answer(played.at)).toEqual({ accepted: true });
    const marked = crashAim(tell(true), 'perfect') as CrashHold;
    expect(marked.instruction).toBe('One tile east or west of the center fireball.');
    expect(marked.answer(played.at)).toMatchObject({ accepted: false });
    // The tell's own Mark: with a tick left after the one before the explosion, it is up.
    const lapsing = (ticks: number) =>
      markUpAtExplosion(played.set, {
        ...played.tell,
        state: { ...played.tell.state, markOfDarknessTicksRemaining: ticks },
      } as Sample);
    expect([lapsing(0), lapsing(3), lapsing(4)]).toEqual([false, false, true]);
  });

  it('holds with an instruction for either side, in a few words', async () => {
    const sets: CrashSet[] = [
      { id: 0, center: [30, 36], angle: 'vertical', aimedTick: 56 },
      { id: 0, center: [30, 36], angle: 'horizontal', aimedTick: 56 },
      { id: 0, center: [30, 36], angle: 'diagonal', aimedTick: 56 },
      { id: 0, center: [30, 36], angle: 'diagonal-alt', aimedTick: 56 },
    ];
    expect(sets.map(crashInstruction)).toEqual([
      'Fireballs north–south: step to either side.',
      'Fireballs east–west: step to either side.',
      'Fireballs diagonal: step to either side.',
      'Fireballs diagonal: step to either side.',
    ]);
    expect(sets.map(perfectInstruction)).toEqual([
      'One tile east or west of the center fireball.',
      'One tile north or south of the center fireball.',
      'One tile north-east or south-west of the center fireball.',
      'One tile north-west or south-east of the center fireball.',
    ]);
    const fallbacks = ['No Mark of Darkness: step to either side.', 'No perfect tile reachable: step to either side.'];
    for (const text of [...sets.map(crashInstruction), ...sets.map(perfectInstruction), ...fallbacks]) {
      expect(text.split(' ').length, text).toBeLessThanOrEqual(9);
    }
  });

  it('reads a long click only as far as the set: a run that clears it is taken however low the energy after', async () => {
    const { tell } = await play(crashRead, 56, null);
    const low = { ...tell, state: { ...tell.state, runEnergy: { energy: 300 } } } as Sample;
    const far = walk([40, 36]);
    // Projected to its end, the run could run out of energy on the way.
    expect(projectGroundClick(moveFactsOf(low), { to: [40, 36] })).toEqual({
      unknown: 'Your run energy could run out on the way.',
    });
    const [section] = crashRead.sections;
    const beat = beatAt(section.example, { sectionId: section.id, cycle: 1, offset: 1, tick: 56 });
    if (beat === null || 'unresolved' in beat) throw new Error('expected the first crash step');
    const { held } = applicableBeat(beat, low, crashRead.guidance, worldContextOf(crashRead));
    expect(respond({ beat: held!, staged: [], next: 0 }, far)).toEqual({ kind: 'stage', complete: true });
  });
});
