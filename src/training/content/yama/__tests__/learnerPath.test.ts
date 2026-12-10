import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isYamaSnapshot } from '../../../../core/encounters/snapshot';
import { isCoreEvent } from '../../../../core/events/types';
import { GhostInputSource } from '../../../../hooks/trainingGhost';
import { promptSpeech } from '../../../../hooks/trainingSpeech';
import { speechLineAt } from '../../../../render/overlay/overheadSpeech';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { PrayerType } from '../../../../types/simulation';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, type Performer, runAttempt, scriptedPerformer } from '../../../driver';
import type { Sample, Take, TakeInput, Tech } from '../../../model';
import { retainSample } from '../../../sample';
import { TrainingSession } from '../../../session';
import { beforeOffset, protect, variationsOf, walkTo } from '../../../tech';
import { phase3 } from '../binding';
import { HOME, MAGE_TILES } from '../learnerPath';
import mageCrash from '../mage-crash.tech';
import magePhase from '../mage-phase.tech';
import magePrayers from '../mage-prayers.tech';
import mageWaves from '../mage-waves.tech';

/** Engine facts behind "Learn the phase", beyond the verdicts its controls pin. */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

function play(world: Tech, take: Take = exampleTake(world)) {
  const samples: Sample[] = [];
  const attempt = runAttempt(engineFor(world), world, scriptedPerformer(take), ({ sample }) =>
    samples.push(retainSample(sample)),
  );
  return { attempt, samples };
}

const yamaAttacks = (samples: readonly Sample[]) =>
  samples.flatMap((sample) =>
    sample.events.flatMap((event) =>
      event.type === 'attack_started' && event.sourceId === 'yama' ? [[sample.tick, event.attackKind]] : [],
    ),
  );

const damage = (samples: readonly Sample[], source: string) =>
  samples.flatMap((sample) =>
    sample.state.damageHistory.filter(
      (entry) => entry.tick === sample.tick && entry.targetId === 'player' && entry.source === source,
    ),
  );

describe('the loop', () => {
  it('starts on beat 2, so a loop holds every hazard it deals: the opening runs 84 ticks, a loop 70', () => {
    expect([phase3.phaseStartTick, phase3.openingTicks, phase3.firstLoopTick, phase3.loopTicks]).toEqual([
      4, 84, 88, 70,
    ]);
    const [opening, loop] = magePrayers.sections;
    expect(play(magePrayers).attempt.cycles.map((cycle) => [cycle.sectionId, cycle.startTick])).toEqual([
      [opening.id, 4],
      [loop.id, 88],
      [loop.id, 158],
    ]);
  });

  it("keeps Shadow Crash beats free of autos with fireballs off, so the first layer's timeline is the fight's", () => {
    const shadow = yamaAttacks(play(magePrayers).samples);
    // Beats are ticks 4 + 7k; an auto starts the tick after its beat. Beats 0 and 7 never cast, and
    // beat 3 casts only from the second cycle: no attack on 5, 26, 54, 75, 124 or 145, one on 96.
    expect(shadow.map(([tick]) => tick)).toEqual([
      12, 19, 33, 40, 47, 61, 68, 82, 89, 96, 103, 110, 117, 131, 138, 152, 159, 166, 173, 180, 187, 201, 208, 222,
    ]);
    // The style swaps with each cast, across the beats with none.
    expect(shadow.slice(0, 9).map(([, kind]) => kind)).toEqual([
      'range_shadow',
      'magic_fire',
      'range_shadow',
      'magic_fire',
      'range_shadow',
      'magic_fire',
      'range_shadow',
      'magic_fire',
      'range_shadow',
    ]);
  });

  it('opens with the other style in the other world', () => {
    const [, fire] = variationsOf(magePrayers);
    expect(yamaAttacks(play(fire).samples)[0]).toEqual([12, 'magic_fire']);
  });

  it('reads base phase 3 attack pattern from the fight itself', () => {
    const { samples } = play(magePrayers);
    const snapshot = samples[0].state.encounter;
    expect(isYamaSnapshot(snapshot) && snapshot.state.attackPattern.beatStartTick).toBe(phase3.phaseStartTick);
  });
});

describe('the example', () => {
  it.each([
    magePrayers,
    mageCrash,
    mageWaves,
  ])('$id takes no hit in either world and never lets a ready attack wait a beat', (tech) => {
    for (const world of variationsOf(tech)) {
      const { samples } = play(world);
      expect(damage(samples, 'Fireball'), world.id).toEqual([]);
      expect(damage(samples, 'Waves'), world.id).toEqual([]);
      const unprayed = samples.flatMap((sample) =>
        sample.events.filter(
          (event) => event.type === 'hit_applied' && event.targetId === 'player' && event.prayedCorrectly === false,
        ),
      );
      expect(unprayed).toEqual([]);
      const idle = samples.map((sample) =>
        sample.state.playerNextAttackTick < 0 ? 0 : sample.tick - sample.state.playerNextAttackTick,
      );
      expect(Math.max(...idle)).toBeLessThanOrEqual(7);
    }
  });

  it('stands on the wiki mage tiles and comes back to the middle one after every crash and wave', () => {
    expect(MAGE_TILES).toEqual([
      [31, 35],
      [29, 35],
      [31, 36],
      [29, 36],
      [30, 36],
    ]);
    const { samples } = play(mageWaves);
    for (const tick of [88, 158, 228]) {
      expect(samples.find((sample) => sample.tick === tick)?.state.playerPosition).toEqual(HOME);
    }
  });

  it('is aimed at where the comparability expects, set by set, in both worlds', () => {
    for (const world of variationsOf(mageWaves)) {
      const { samples } = play(world);
      const index = world.variation ?? 0;
      const playing = { variation: { name: mageWaves.variations?.[index]?.name ?? '', index } };
      const diverged = samples
        .map((sample) => world.comparability?.diverged(sample, playing))
        .filter((reason) => reason !== null);
      expect(diverged, world.id).toEqual([]);
    }
  });

  it('steps through the loop’s first wave the tick before the crash it comes with is dodged', () => {
    const { samples } = play(mageWaves);
    const at = (tick: number) => samples.find((sample) => sample.tick === tick)?.state.playerPosition;
    // Aimed at home on 98 (an east-west line), the wave reaches home on 99: the step through the wave
    // lands on the tile straight across the line, so it dodges the crash too.
    expect([at(97), at(98), at(99), at(105)]).toEqual([HOME, [30, 35], [30, 35], HOME]);
  });
});

describe('open-ended practice', () => {
  it("starts Yama on his whole pool, so practice runs on past the phase's own HP, and never runs the player dry", () => {
    for (const lesson of [magePrayers, mageCrash, mageWaves]) {
      for (const world of variationsOf(lesson)) {
        expect(world.situation.baseline.bossHp, world.id).toBe(2500);
        expect(world.situation.baseline.mechanics.infinitePrayer, world.id).toBe(true);
        expect(world.situation.baseline.reliesOnItemStats, world.id).toBeUndefined();
      }
    }
  });
});

describe('copy in player terms', () => {
  it('names every hazard once, by mechanic', () => {
    expect(mageWaves.sections[1].goal.avoid.map((hazard) => hazard.name)).toEqual([
      'unprotected attack',
      'stopped attacking',
      'Shadow Crash hit',
      'shadow wave hit',
    ]);
  });

  it('prompts every decision in the words the ghost says, and asks for the first click on Yama only', () => {
    const prompts = new Set(
      variationsOf(mageWaves).flatMap((world) =>
        world.sections.flatMap((section) =>
          section.example.flatMap((input) => (input.decision ? [input.decision] : [])),
        ),
      ),
    );
    expect([...prompts].sort()).toEqual([
      'Attack Yama.',
      'Back to your tile.',
      'Fire: Protect from Magic.',
      'Fireballs diagonal: step north-east.',
      'Fireballs diagonal: step south-west.',
      'Fireballs east–west: step north.',
      'Fireballs north–south: step east.',
      'Fireballs north–south: step west.',
      'Shadow: Protect from Missiles.',
      'Wave: step into it.',
    ]);
    for (const prompt of prompts) expect(prompt.split(' ').length, prompt).toBeLessThanOrEqual(4);
    const phasePrompts = new Set(
      variationsOf(magePhase).flatMap((world) =>
        world.sections.flatMap((section) =>
          section.example.flatMap((input) => (input.decision ? [input.decision] : [])),
        ),
      ),
    );
    for (const prompt of ['Start: Mark of Darkness.', 'Flare: attack it.', 'Other flare: attack it.']) {
      expect(phasePrompts, prompt).toContain(prompt);
    }
    for (const prompt of phasePrompts) expect(prompt.split(' ').length, prompt).toBeLessThanOrEqual(4);
    const clicks = mageWaves.sections.flatMap((section) =>
      section.example.filter((input) => input.input.kind === 'action' && input.input.action.type === 'attackTarget'),
    );
    // The first attack is asked for, so a learner who does only what is asked is attacking; clicking him
    // again after a step is the reminder's.
    expect(clicks.length).toBeGreaterThan(1);
    expect(clicks.map((input) => input.decision)).toEqual(['Attack Yama.', ...clicks.slice(1).map(() => undefined)]);
  });
});

describe('Guided', () => {
  const [, loop] = mageWaves.sections;
  const firstStep = loop.example.find((input) => input.input.kind === 'walk')!;
  const tell = (position: readonly [number, number]) => {
    const { samples } = play(mageWaves);
    const sample = samples.find((candidate) => candidate.tick === phase3.firstLoopTick + firstStep.beforeOffset - 1)!;
    return { ...sample, state: { ...sample.state, playerPosition: position } } as Sample;
  };

  it('leaves a wave step to its aim from any tile, not only the one the example took it from', () => {
    const context = (position: readonly [number, number]) => ({
      sectionId: loop.id,
      cycle: 1,
      offset: firstStep.beforeOffset,
      input: firstStep,
      resolved: firstStep.input as TakeInput,
      variation: { name: 'Yama opens with shadow', index: 0 },
      sample: tell(position),
    });
    expect(firstStep.decision).toBe('Wave: step into it.');
    for (const position of [HOME, [31, 37] as const]) {
      expect(mageWaves.guidance?.applies?.(context(position))).toBeUndefined();
      expect(mageWaves.guidance?.groundClickAim?.(context(position))).toMatchObject({
        instruction: 'Wave: step into it, or run through.',
      });
    }
  });
});

/**
 * Yama's style swaps only when he actually casts (facts spec §1): a beat he spends swinging at a
 * learner in his reach does not advance it, so the example's prayer for a tell can be the wrong one.
 * Guided reads the attack he started on the tell sample before it holds for a prayer.
 */
describe('Guided prayer switches, against the attack Yama actually started', () => {
  const [opening] = magePrayers.sections;
  const shadowWorld = { variation: { name: 'Yama opens with shadow', index: 0 } };
  // In his reach for the beat on 11 (he swings on 12), back at range for the beat on 18 (he casts on 19).
  const take: Take = {
    opening: [
      ...opening.example.filter(
        (input) => input.input.kind !== 'action' || input.input.action.type !== 'protectionPrayer',
      ),
      beforeOffset(5, walkTo([31, 33])),
      beforeOffset(9, walkTo([30, 36])),
      beforeOffset(10, phase3.attackYama),
    ].sort((a, b) => a.beforeOffset - b.beforeOffset),
  };
  const switchFor = (tell: number) =>
    opening.example.find((input) => input.decision !== undefined && input.beforeOffset === tell + 1 - 4)!;
  const applies = (tell: number, activePrayer?: PrayerType) => {
    const { samples } = play(magePrayers, take);
    const input = switchFor(tell);
    const sample = samples.find((candidate) => candidate.tick === tell)!;
    return magePrayers.guidance?.applies?.({
      sectionId: opening.id,
      cycle: 1,
      offset: input.beforeOffset,
      input,
      resolved: input.input as TakeInput,
      sample: activePrayer === undefined ? sample : ({ ...sample, state: { ...sample.state, activePrayer } } as Sample),
      ...shadowWorld,
    });
  };

  // The prayers tip answers a magic or ranged attack met without its prayer, not his axe: that reason declines it.
  it('says an axe hit without the prayers tip, and an unprayed magic or ranged attack with it', () => {
    const hazard = opening.goal.avoid.find((each) => each.name === 'unprotected attack')!;
    expect(magePrayers.tips?.find((tip) => tip.checks.includes(hazard.name))?.text).toBe(
      'Flames: Protect from Magic. Shadow: Protect from Missiles.',
    );
    // In melee range for the beat on 11, back for the beat on 18, and no prayer switched at all.
    const { samples } = play(magePrayers, take);
    const start = samples.find((sample) => sample.tick === 4)!;
    const said = samples.flatMap((sample) => {
      const reason = hazard.observe(sample, { start, offset: sample.tick - start.tick });
      return reason === null ? [] : [reason];
    });
    expect(said.slice(0, 2)).toStrictEqual([
      {
        reason: 'Yama hit you with his axe because you were in melee range. Keep at least one tile between you.',
        untipped: true,
      },
      "Yama's shadow attack hit you with no protection prayer on.",
    ]);
  });

  it('does not hold for a prayer on a beat he swung instead of casting', () => {
    expect(switchFor(12).decision).toBe('Shadow: Protect from Missiles.');
    expect(applies(12)).toEqual({
      kind: 'not-applicable',
      reason: 'Yama swung his axe because you are in melee range. Step out of it.',
    });
  });

  it('on a tell where he started the other style, asks for that style’s prayer instead', () => {
    expect(switchFor(19).decision).toBe('Fire: Protect from Magic.');
    // The tell on 19 as it is, with no protection on: the switch his shadow attack needs.
    expect(applies(19)).toEqual({
      kind: 'instead',
      input: protect('range'),
      prompt: 'Shadow: Protect from Missiles.',
    });
    // With the wrong protection up it is asked for just the same; with the right one, nothing is.
    expect(applies(19, PrayerType.ProtectMagic)).toMatchObject({ kind: 'instead', input: protect('range') });
    expect(applies(19, PrayerType.ProtectRange)).toEqual({
      kind: 'satisfied',
      reason: 'Protect from Missiles is already on.',
    });
  });

  /** The same fight through a session: the learner stands in his reach for the beat on 11, then steps back. */
  function inSession(mode: 'guided' | 'solo') {
    const host = new FakeHost(engineFor(magePrayers));
    const session = new TrainingSession<FakeFrame>(magePrayers, host, mode, { pickVariation: () => 0 });
    for (const input of take.opening) {
      if (input.input.kind === 'spawned') continue;
      const tick = 4 + input.beforeOffset;
      host.learnerScript.set(tick, [...(host.learnerScript.get(tick) ?? []), input.input]);
    }
    return { host, session, view: () => session.getSnapshot() };
  }

  it('Guided holds the tick-19 tell for Protect from Missiles: Magic refused, Missiles taken, the run goes on', async () => {
    const { host, session, view } = inSession('guided');
    await host.settle();
    session.start();
    // The first thing asked is the attack on Yama.
    host.tickUntil(() => view().phase === 'holding', 40);
    expect(view().guided?.hold).toMatchObject({ tick: 4, prompt: 'Attack Yama.' });
    host.learner(phase3.attackYama);
    expect(view().phase).toBe('live');
    // The swing on 12 leaves no cast to pray against: nothing is held there.
    host.tickUntil(() => view().phase === 'holding', 40);
    expect(view().tick).toBe(19);
    expect(view().guided?.hold).toMatchObject({ prompt: 'Shadow: Protect from Missiles.', wrong: null });
    expect(view().prompt).toMatchObject({ now: true, text: 'Shadow: Protect from Missiles.' });
    host.learner(protect('magic'));
    expect(view().phase).toBe('holding');
    expect(view().guided?.hold?.wrong).toBe('Not that prayer. Shadow: Protect from Missiles.');
    host.learner(protect('range'));
    expect(view().phase).toBe('live');
    expect(host.tick()).toBe(true);
    expect(view().tick).toBe(20);
    expect(host.engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
    // His shadow attack lands on the prayer the hold asked for: nothing is said against the learner.
    host.ticks(3);
    expect(view().note?.kind).not.toBe('miss');
    session.exit();
  });

  // The ghost goes on doing what the example did in its own fight, which is no longer the learner's:
  // it hides, with the reason, rather than say the other prayer beside the Drill's prompt.
  it('with the ghost on, the example is out of step from the swing: the ghost and its line are hidden when the Drill asks for Missiles', async () => {
    const { host, session, view } = inSession('solo');
    await host.settle();
    session.setHelp('ghost', true);
    session.start();
    const ghost = new GhostInputSource('test');
    const said = () => {
      const track = session.getExampleTrack();
      const input = ghost.next(track, view().tick);
      return input?.visible === true ? speechLineAt(input.speech, view().tick! + input.tickOffset) : null;
    };
    host.tickUntil(() => view().tick === 11, 40);
    expect(view().outOfSync).toBeNull();
    expect(session.getExampleTrack()).toMatchObject({ ghost: true, comparable: true });
    host.tick();
    // He swung where the example's fight had a cast.
    expect(view().outOfSync).toEqual({
      reason:
        "Yama swung his axe at you, so his magic and ranged attacks now come in the other order from the example's.",
    });
    expect(session.getExampleTrack()).toMatchObject({ ghost: true, comparable: false });
    expect(said()).toBeNull();
    host.tickUntil(() => view().tick === 19, 40);
    expect(view().prompt).toMatchObject({ now: true, text: 'Shadow: Protect from Missiles.' });
    // The example's line for this tick is the other prayer; it is not on screen.
    expect(speechLineAt(promptSpeech(session.getExampleTrack()!.cues), 19)).toBe('Fire: Protect from Magic.');
    expect(session.getExampleTrack()!.comparable).toBe(false);
    expect(said()).toBeNull();
    session.exit();
  });

  it('is back in step only once a cast of his lands in the example’s order again: a second swing, not a new loop alone', () => {
    const world = { variation: { name: 'Yama opens with shadow', index: 0 } };
    const comparability = magePrayers.comparability!;
    /** What the comparability says on each live sample of `played`: the reason it diverged, and whether a start there realigns. */
    const follow = (played: Take) => {
      const diverged = new Map<number, string | null>();
      const realigns = new Map<number, boolean>();
      runAttempt(engineFor(magePrayers), magePrayers, scriptedPerformer(played), ({ sample }) => {
        diverged.set(sample.tick, comparability.diverged(sample, world));
        realigns.set(sample.tick, comparability.realigns!({ sectionId: 'loop', cycle: 1, sample, ...world }));
      });
      return { diverged, realigns };
    };
    // One swing (on 12): every later cast is the other style, at any later start.
    const once = follow(take);
    expect(once.diverged.get(5)).toBeNull();
    expect(once.diverged.get(12)).toMatch(/^Yama swung his axe at you/);
    expect(once.diverged.get(19)).toMatch(/^Yama's magic and ranged attacks come in the other order/);
    expect(once.realigns.get(11)).toBe(true);
    expect(once.realigns.get(24)).toBe(false);
    expect(once.realigns.get(31)).toBe(false);
    expect(once.realigns.get(60)).toBe(false);
    // Two swings (on 12 and 19; the beat on 25 casts nothing): the cast on 33 is the example's again,
    // and it has landed by 38.
    const twice = follow({
      opening: take.opening.map((input) =>
        input.beforeOffset === 9 || input.beforeOffset === 10
          ? { ...input, beforeOffset: input.beforeOffset + 7 }
          : input,
      ),
    });
    expect(twice.diverged.get(19)).toMatch(/^Yama swung his axe at you/);
    expect(twice.diverged.get(33)).toBeNull();
    expect(twice.realigns.get(24)).toBe(false);
    expect(twice.realigns.get(31)).toBe(false);
    expect(twice.realigns.get(38)).toBe(true);
    // The example itself never leaves its own order.
    const example = follow(exampleTake(magePrayers));
    expect([...example.diverged.values()].filter((reason) => reason !== null)).toEqual([]);
    expect([...example.realigns.values()].every(Boolean)).toBe(true);
  });

  it('a Drill asks the same on that tell, never the example’s other prayer', async () => {
    const { host, session, view } = inSession('solo');
    await host.settle();
    session.start();
    host.tickUntil(() => view().tick === 12, 40);
    // He swung: there is no cast, so no prayer is asked for.
    expect(view().prompt?.now === true ? view().prompt?.text : null).toBeNull();
    host.tickUntil(() => view().tick === 19, 40);
    expect(view().prompt).toMatchObject({ now: true, text: 'Shadow: Protect from Missiles.' });
    session.exit();
  });
});

/**
 * The reviewer's probes, on the game's item stats: one protected swing anywhere in an attempt, every
 * cast of Yama's prayed against by watching what he starts. The prayer lesson is met when both styles
 * landed on their prayers in a cycle, whatever else the cycle held, so each passes. A take cannot
 * hold these (one swing shifts his alternation for every later loop, which replay the one loop take;
 * the swing on 5 needs the learner in his reach before the opening's first input), so a performer
 * plays them.
 */
describe.skipIf(!itemStatsAvailable())(
  "one protected swing, every cast prayed against, on the game's item stats",
  () => {
    function watching(swing: number): Performer {
      const at = (tick: number): TakeInput[] => {
        if (tick === 1) return [phase3.attackYama];
        if (tick === Math.max(1, swing - 3)) {
          return [
            walkTo([31, 33]),
            { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectMelee } },
          ];
        }
        if (tick === swing - 1 || tick === swing + 4) return [phase3.attackYama];
        if (tick === swing + 1) return [walkTo(HOME)];
        return [];
      };
      return ({ sample, nextTick }) => {
        const started = sample.events.find(
          (event) =>
            isCoreEvent(event, 'attack_started') && event.sourceId === 'yama' && event.attackKind !== 'melee_crush',
        );
        const pray =
          started !== undefined && isCoreEvent(started, 'attack_started')
            ? [protect(started.attackKind === 'magic_fire' ? 'magic' : 'range')]
            : [];
        return [...at(nextTick), ...pray];
      };
    }

    for (const swing of [5, 26, 89, 103]) {
      it(
        `passes with the swing on ${swing}`,
        async () => {
          const attempt = runAttempt(
            engineFor(magePrayers, await loadItemStats()),
            magePrayers,
            watching(swing),
            ({ sample }) => {
              if (sample.tick === swing) {
                expect(
                  sample.events.some(
                    (event) => isCoreEvent(event, 'attack_started') && event.attackKind === 'melee_crush',
                  ),
                ).toBe(true);
              }
            },
          );
          expect(attempt.verdict).toMatchObject({ passed: true });
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    }
  },
);

describe('a loop Yama dies in', () => {
  // His death is no evidence: the kill ends practice instead (`endsWhen`, `practiceEnds.test.ts`).
  it("still needs the lesson's evidence: a dead Yama does not pass the loop", () => {
    const { samples } = play(magePrayers);
    const [opening] = magePrayers.sections;
    const evidence = opening.goal.expect[0];
    const start = samples.find((sample) => sample.tick === 4)!;
    const early = samples.find((sample) => sample.tick === 10)!;
    const dead = {
      ...early,
      state: {
        ...early.state,
        npcs: early.state.npcs.map((npc) => (npc.id === 'yama' ? { ...npc, alive: false } : npc)),
      },
    } as Sample;
    const atDeadline = { start, offset: opening.goal.within };
    expect(evidence.name).toBe('right prayer for magic and ranged');
    expect(evidence.observe(early, { start, offset: 6 })).toBeNull();
    expect(evidence.observe(early, atDeadline)).toMatchObject({ passed: false });
    expect(evidence.observe(dead, atDeadline)).toMatchObject({ passed: false });
    expect(magePrayers.sections[1].endsWhen?.ending).toBe('Yama is dead. Practice starts again.');
  });

  // The reason says what happened, and only what did: he did not use both styles, or he did and one was not prayed.
  it('says he did not use both styles only when he did not', () => {
    const { samples } = play(magePrayers);
    const [opening] = magePrayers.sections;
    const evidence = opening.goal.expect[0];
    const start = samples.find((sample) => sample.tick === 4)!;
    const atDeadline = { start, offset: opening.goal.within };
    // A retained sample keeps its own tick's damage only: the record as the fight had it, built back up.
    const landed = damage(samples, 'YamaAttack').filter((entry) => entry.tick <= 22);
    expect(landed.map((entry) => [entry.tick, entry.attackType, entry.prayedCorrectly])).toEqual([
      [15, 'range', true],
      [22, 'magic', true],
    ]);
    const on = (tick: number, damageHistory: typeof landed) => {
      const sample = samples.find((candidate) => candidate.tick === tick)!;
      return { ...sample, state: { ...sample.state, damageHistory } } as Sample;
    };
    expect(evidence.observe(on(22, landed), atDeadline)).toEqual({ passed: true });
    // His shadow attack alone has landed: one style only.
    expect(evidence.observe(on(15, landed.slice(0, 1)), atDeadline)).toEqual({
      passed: false,
      reason:
        'Yama did not use both a magic and a ranged attack. In melee range he swings his axe instead: stay out of it.',
    });
    // Both landed, the shadow one off its prayer.
    const unprayed = on(
      22,
      landed.map((entry) => (entry.attackType === 'range' ? { ...entry, prayedCorrectly: false } : entry)),
    );
    expect(evidence.observe(unprayed, atDeadline)).toEqual({
      passed: false,
      reason: 'You did not pray against both a magic and a ranged attack.',
    });
  });
});
