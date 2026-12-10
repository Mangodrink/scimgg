// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStorageNamespace } from '../../util/storage';
import { runAttempt, takeWithoutTip, tipPerformer } from '../driver';
import type { Tech, Tip } from '../model';
import { readingTicks } from '../reading';
import { rearmDelayMs } from '../session';
import { protect, tech } from '../tech';
import { TIP_READ_TICKS, tipForCheck, tipForDecision, tipTextProblem } from '../tips';
import { open, prayerSwitch } from './sessionFixtures';
import { engineFor, saveArena } from './testEngine';

/**
 * Tips: a rule of thumb with the rule as something to do. The contract (`contract.test.ts`) plays every
 * shipped lesson's tips; this is the mechanism on the framework's own fixture.
 */

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

const [section] = prayerSwitch.sections;
const PROMPT = section.example[0].decision!;
const CHECK = [...section.goal.expect, ...section.goal.avoid][0].name;

/** The fixture's rule, as a player would say it: when he starts a ranged attack, switch. */
const switchOnTheTell: Tip = {
  text: 'Shadow: Protect from Missiles.',
  checks: [CHECK],
  decisions: [PROMPT],
  follow: (sample) =>
    sample.events.some((event) => event.type === 'attack_started' && 'sourceId' in event && event.sourceId === 'yama')
      ? [protect('range')]
      : [],
};
const withTip = (tip: Tip): Tech => tech({ ...prayerSwitch, tips: [tip] });

describe('a tip', () => {
  it('is one line that reads in six ticks: thirteen words at most', () => {
    expect(TIP_READ_TICKS).toBe(6);
    const words = (count: number) => `${Array.from({ length: count }, () => 'word').join(' ')}.`;
    expect(readingTicks(words(13))).toBe(TIP_READ_TICKS);
    expect(tipTextProblem(words(13))).toBeNull();
    expect(tipTextProblem(words(14))).toBe(
      'expected a tip short enough to read in 6 ticks (thirteen words), got 14 words',
    );
    expect(tipTextProblem('Two\nlines.')).toBe('expected a tip to be one line');
    expect(tipTextProblem(' ')).toBe('expected a tip to be one line');
    expect(() => withTip({ ...switchOnTheTell, text: words(14) })).toThrow(
      /yama-prayer-switch \/ tips: expected a tip short enough to read in 6 ticks \(thirteen words\), got 14 words/,
    );
  });

  it('belongs to a check or a decision of its lesson, by name', () => {
    const lesson = withTip(switchOnTheTell);
    expect(tipForCheck(lesson, CHECK)).toBe(lesson.tips![0]);
    expect(tipForDecision(lesson, PROMPT)).toBe(lesson.tips![0]);
    expect(tipForCheck(lesson, 'another check')).toBeNull();
    expect(tipForCheck(lesson, null)).toBeNull();
    expect(tipForDecision(lesson, undefined)).toBeNull();
    expect(tipForCheck(prayerSwitch, CHECK)).toBeNull();
    // A binding's tip may name more than a lesson has; one that names nothing of the lesson's is a mistake.
    expect(() => withTip({ ...switchOnTheTell, checks: [CHECK, 'elsewhere'], decisions: [] })).not.toThrow();
    expect(() => withTip({ ...switchOnTheTell, checks: ['elsewhere'], decisions: ['Another prompt.'] })).toThrow(
      /to belong to one of this lesson's checks or decisions/,
    );
  });

  it('is certified by playing its rule in place of its decisions: a true rule is clean, a false one is not', () => {
    const lesson = withTip(switchOnTheTell);
    // Its decision is taken out of the example: only the rule answers it.
    expect(takeWithoutTip(lesson, lesson.tips![0])).toEqual({ [section.id]: [] });
    const followed = runAttempt(engineFor(lesson), lesson, tipPerformer(lesson, lesson.tips![0]));
    expect(followed.verdict).toMatchObject({ passed: true });
    // A rule that says nothing, or the wrong thing, leaves the decision unanswered: the lesson is missed.
    for (const follow of [() => [], () => [protect('magic')]] as Tip['follow'][]) {
      const wrong = withTip({ ...switchOnTheTell, follow });
      expect(runAttempt(engineFor(wrong), wrong, tipPerformer(wrong, wrong.tips![0])).verdict.passed).toBe(false);
    }
  });
});

describe('where a tip is shown: the view', () => {
  it('comes with Guided’s hold on the decision it belongs to', async () => {
    const { host, session, view } = open(withTip(switchOnTheTell), 'guided');
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided?.hold).toMatchObject({ prompt: PROMPT, tip: 'Shadow: Protect from Missiles.' });
    session.exit();
    // A lesson without one says null.
    const plain = open(prayerSwitch, 'guided');
    await plain.host.settle();
    plain.session.start();
    plain.host.tickUntil(() => plain.view().phase === 'holding');
    expect(plain.view().guided?.hold?.tip).toBeNull();
    plain.session.exit();
  });

  it('comes with the miss of the check it belongs to: on the line the Drill says, and on the result', async () => {
    const { host, session, view } = open(withTip(switchOnTheTell));
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: false, evidence: CHECK });
    expect(view().missed).toMatchObject({ name: CHECK, tip: 'Shadow: Protect from Missiles.' });
    const [receipt] = view().receipts;
    expect(receipt).toMatchObject({ outcome: 'miss', evidence: CHECK, tip: 'Shadow: Protect from Missiles.' });
    expect(receipt.slips[0]).toMatchObject({ name: CHECK, tip: 'Shadow: Protect from Missiles.' });
    session.exit();
  });

  // A check can miss for a cause its tip does not answer: that reason says so, and the tip stays away.
  it('is declined by a reason it does not answer: the slip, the miss, the result and the wait all follow', async () => {
    const declining = (lesson: Tech): Tech =>
      tech({
        ...lesson,
        id: `${lesson.id}-declined`,
        sections: lesson.sections.map((each) => ({
          ...each,
          goal: {
            ...each.goal,
            expect: each.goal.expect.map((outcome) => ({
              ...outcome,
              observe: (...seen: Parameters<typeof outcome.observe>) => {
                const observed = outcome.observe(...seen);
                return observed === null || observed.passed ? observed : { ...observed, untipped: true as const };
              },
            })),
            avoid: each.goal.avoid.map((hazard) => ({
              ...hazard,
              observe: (...seen: Parameters<typeof hazard.observe>) => {
                const observed = hazard.observe(...seen);
                if (observed === null) return null;
                return { reason: typeof observed === 'string' ? observed : observed.reason, untipped: true as const };
              },
            })),
          },
        })),
      });
    const played = async (lesson: Tech) => {
      const { host, session, view } = open(lesson);
      await host.settle();
      session.start();
      const slips: (string | null | undefined)[] = [];
      session.subscribe(() => {
        const { slip } = view();
        if (slip !== null) slips.push(slip.tip);
      });
      host.tickUntil(() => view().phase === 'verdict');
      const seen = { view: view(), slips };
      session.exit();
      return seen;
    };
    const tipped = await played(withTip(switchOnTheTell));
    const declined = await played(declining(withTip(switchOnTheTell)));
    const TIP = 'Shadow: Protect from Missiles.';
    const { reason } = tipped.view.missed!;
    // The same check and the same words, with and without the tip.
    expect(tipForCheck(declining(withTip(switchOnTheTell)), CHECK)?.text).toBe(TIP);
    expect(declined.view.lastVerdict).toMatchObject({ passed: false, evidence: CHECK, reason });
    expect(tipped.slips.length).toBeGreaterThan(0);
    expect(new Set(tipped.slips)).toEqual(new Set([TIP]));
    expect(new Set(declined.slips)).toEqual(new Set([null]));
    expect(tipped.view.missed).toMatchObject({ name: CHECK, tip: TIP });
    expect(declined.view.missed).toMatchObject({ name: CHECK, reason, tip: null });
    expect(declined.view.missed).not.toHaveProperty('untipped');
    expect(tipped.view.receipts[0]).toMatchObject({ outcome: 'miss', tip: TIP });
    expect(declined.view.receipts[0]).toMatchObject({ outcome: 'miss', evidence: CHECK, tip: null });
    expect(declined.view.receipts[0].slips.map((slip) => slip.tip)).toEqual(
      tipped.view.receipts[0].slips.map(() => null),
    );
    // The wait is the reading time of what is shown: shorter without the tip.
    expect(tipped.view.verdictWaitMs).toBe(rearmDelayMs({ reason, tip: TIP }));
    expect(declined.view.verdictWaitMs).toBe(rearmDelayMs({ reason, tip: null }));
    expect(declined.view.verdictWaitMs!).toBeLessThan(tipped.view.verdictWaitMs!);
  });

  it('is null on a clean result and on a miss of a check with no tip', async () => {
    const lesson = withTip({ ...switchOnTheTell, checks: [], decisions: [PROMPT] });
    const { host, session, view } = open(lesson);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().missed).toMatchObject({ name: CHECK, tip: null });
    expect(view().receipts[0]).toMatchObject({ outcome: 'miss', tip: null });
    session.exit();
  });
});
