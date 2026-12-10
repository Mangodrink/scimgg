import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isCoreEvent } from '../../../../core/events/types';
import { FakeHost } from '../../../__tests__/fakeHost';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, type Performer, runAttempt, scriptedPerformer } from '../../../driver';
import type { TakeInput, Tech } from '../../../model';
import { TrainingSession } from '../../../session';
import type { TrainingSessionView } from '../../../sessionView';
import { variationsOf, walkTo } from '../../../tech';
import { phase3 } from '../binding';
import { HOME } from '../learnerPath';
import magePrayers from '../mage-prayers.tech';

/**
 * Open-ended practice ends when Yama dies (`endsWhen`): the loop he dies in is interrupted, neither
 * passed nor counted, while a miss it already had is kept. On the game's item stats the learner's
 * casts kill him at the 2,500 HP of his whole pool, about 1,700 ticks in.
 */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

const ENDING = 'Yama is dead. Practice starts again.';
const SHADOW = 0;

/** The example's inputs by the tick they land before, through `lastTick`, as a learner would click them. */
async function exampleByTick(world: Tech, lastTick: number): Promise<Map<number, TakeInput[]>> {
  const byTick = new Map<number, TakeInput[]>();
  const scripted = scriptedPerformer(exampleTake(world), world);
  let tick = 0;
  const recording: Performer = (context) => {
    const inputs = scripted(context);
    if (inputs.length > 0) byTick.set(context.nextTick, [...inputs]);
    return inputs;
  };
  runAttempt(
    engineFor(world, await loadItemStats()),
    world,
    recording,
    ({ sample }) => {
      tick = sample.tick;
    },
    { stopWhen: () => tick >= lastTick },
  );
  return byTick;
}

/** Solo practice of `world` with the learner clicking `script`, ticked until `done` or `limit` ticks. */
async function practice(world: Tech, script: ReadonlyMap<number, readonly TakeInput[]>) {
  const host = new FakeHost(engineFor(world, await loadItemStats()));
  for (const [tick, inputs] of script) host.learnerScript.set(tick, [...inputs]);
  const session = new TrainingSession(world, host, 'solo', { pickVariation: () => SHADOW });
  const view = (): TrainingSessionView => session.getSnapshot();
  let yamaDied: number | null = null;
  host.subscribe((event) => {
    if (
      event.type === 'tick' &&
      event.sample.events.some((e) => isCoreEvent(e, 'actor_died') && e.actorId === 'yama')
    ) {
      yamaDied = event.sample.tick;
    }
  });
  await host.settle();
  session.start();
  return { host, view, died: () => yamaDied };
}

/** The latest unit the session counted (`recent`; the stored progress needs browser storage). */
const lastUnit = (view: TrainingSessionView) => view.recent.at(-1);

describe.skipIf(!itemStatsAvailable())('practice on the learner path ends when Yama dies', () => {
  const world = variationsOf(magePrayers)[SHADOW];

  it('interrupts the loop he dies in: no pass, no clean count, the ending shown', async () => {
    const script = await exampleByTick(world, 1800);
    // The reviewer's: the attack canceled before 1693 (a click on the learner's own tile), Yama
    // clicked again before 1699. A loop opens on 1698 and he dies on 1701, before any cast of his lands in it.
    script.set(1693, [...(script.get(1693) ?? []), walkTo(HOME)]);
    script.set(1699, [phase3.attackYama]);
    const { host, view, died } = await practice(world, script);
    host.tickUntil(() => died() !== null, 2000);
    expect(died()).toBe(1701);
    const counted = lastUnit(view());
    expect(counted).toMatchObject({ passed: true });
    host.tickUntil(() => view().phase === 'verdict', 200);
    expect(view().ending).toBe(ENDING);
    // The loop opened on 1698 is not counted.
    expect(lastUnit(view())).toEqual(counted);
    expect(view().tick).toBeLessThan(1768);
  }, 300_000);

  it('keeps a miss the loop already had when he dies in it', async () => {
    const script = await exampleByTick(world, 1800);
    // No switch to Protect from Magic for the fire attack landing on 1695: the loop opened on 1628 misses
    // there, and Yama dies on 1697, in that loop.
    expect(script.get(1693)).toEqual([
      { kind: 'action', action: { type: 'protectionPrayer', prayer: 'ProtectMagic' } },
    ]);
    script.delete(1693);
    const { host, view, died } = await practice(world, script);
    host.tickUntil(() => view().tick === 1694, 2000);
    const before = lastUnit(view())!;
    host.tickUntil(() => view().tick === 1695, 2);
    expect(view().lastVerdict).toMatchObject({ passed: false, tick: 1695, sectionId: 'loop', cycle: 23 });
    host.tickUntil(() => died() !== null, 20);
    expect(died()).toBe(1697);
    host.tickUntil(() => view().phase === 'verdict', 200);
    expect(view().ending).toBe(ENDING);
    // Counted once, as the miss it was.
    expect(lastUnit(view())).toEqual({ id: before.id + 1, passed: false });
    expect(view().reports?.at(-1)).toMatchObject({ sectionId: 'loop', cycle: 23, passed: false });
  }, 300_000);
});
