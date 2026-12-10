import { exampleTake, type Performer, runAttempt, scriptedPerformer, type TrainingEngine } from './driver';
import { resolveTell, respond, type Tell, type WaitingInputs } from './guided';
import type { FailureKind, Take, TakeInput, Tech } from './model';
import { authoredInputProblem, TrainingError, variationName, variationsOf, worldContextOf } from './tech';

/**
 * A Tech's named controls: takes other than the example, with the verdict each must get. They live
 * beside the Tech as `content/<encounter>/<name>.controls.ts` and only CI reads them; the runtime
 * catalog never loads them.
 */
export type Control = (
  | {
      readonly name: string;
      readonly take: Take;
      readonly passes: true;
      /**
       * Reminder checks (by name) the take must be reminded of at least once: a shortfall that
       * passes is still seen. Absent, no reminder is pinned.
       */
      readonly reminds?: readonly string[];
    }
  | { readonly name: string; readonly take: Take; readonly failsOn: ExpectedFailure }
  | {
      readonly name: string;
      /** Played up to the decision's tell (`exampleTake(tech)` for the example's way there). */
      readonly take: Take;
      readonly guidedAnswer: GuidedAnswerCheck;
    }
) & {
  /** The variation it runs on, by name; absent, it runs on every one and must get its verdict on each. */
  readonly variation?: string;
};

/** What a failing control must fail on; the optional fields pin it further. */
export interface ExpectedFailure {
  readonly sectionId: string;
  readonly evidence: string;
  readonly kind?: FailureKind;
  readonly cycle?: number;
  readonly tick?: number;
}

/**
 * Guided's answer to one click on one decision's tell, as the learner's Guided would give it (the
 * binding's `guidance` included): pins which clicks a ground-click aim takes and which it refuses.
 */
export interface GuidedAnswerCheck {
  readonly sectionId: string;
  /** The decision's `beforeOffset` in the section's example. */
  readonly offset: number;
  /** The cycle of the section; absent, the first. */
  readonly cycle?: number;
  /** The learner's click, on the tell. */
  readonly click: TakeInput;
  /** Accepted, or refused with an explanation matching. */
  readonly expect: 'accepted' | { readonly refused: string | RegExp };
}

/** What Guided did with a check's click on its tell, or why it held for nothing there. */
export type GuidedAnswer =
  | { readonly kind: 'accepted' }
  | { readonly kind: 'refused'; readonly explanation: string }
  | { readonly kind: 'not-held'; readonly reason: string };

export interface TechControls {
  readonly tech: Tech;
  readonly controls: readonly Control[];
}

/** At least one control must fail: a Tech that nothing fails is not judging anything. */
export function controls(tech: Tech, list: readonly Control[]): TechControls {
  const names = new Set<string>();
  for (const [index, control] of list.entries()) {
    if (control.name.trim() === '' || names.has(control.name)) {
      throw new TrainingError(
        tech.id,
        'controls',
        `expected a unique control name, got '${control.name}'`,
        `controls[${index}]`,
      );
    }
    names.add(control.name);
    if (control.variation !== undefined) {
      const known = (tech.variations ?? []).map((variation) => variation.name);
      if (!known.includes(control.variation)) {
        throw new TrainingError(
          tech.id,
          `control '${control.name}'`,
          known.length === 0
            ? `expected no variation: the Tech has none, got '${control.variation}'`
            : `expected one of the variations ${known.map((name) => `'${name}'`).join(', ')}, got '${control.variation}'`,
          'its variation',
        );
      }
    }
    if ('passes' in control) {
      const reminders = new Set(
        tech.sections.flatMap(({ goal }) =>
          [...goal.expect, ...goal.avoid, ...goal.checkpoints].flatMap((check) =>
            check.reminder === undefined ? [] : [check.name],
          ),
        ),
      );
      for (const name of control.reminds ?? []) {
        if (!reminders.has(name)) {
          throw new TrainingError(
            tech.id,
            `control '${control.name}'`,
            `expected the name of a reminder check, got '${name}'`,
            'its reminds',
          );
        }
      }
    }
    if ('guidedAnswer' in control) {
      const { sectionId, offset, cycle, click } = control.guidedAnswer;
      const where = `control '${control.name}'`;
      if (!tech.sections.some((section) => section.id === sectionId)) {
        throw new TrainingError(tech.id, where, `expected a section, got '${sectionId}'`, 'its guidedAnswer.sectionId');
      }
      if (!Number.isInteger(offset) || offset < 1 || (cycle !== undefined && (!Number.isInteger(cycle) || cycle < 1))) {
        throw new TrainingError(tech.id, where, 'expected an offset and cycle >= 1', 'its guidedAnswer');
      }
      const problem = authoredInputProblem(click, tech.spawns ?? {});
      if (problem !== null) throw new TrainingError(tech.id, where, problem, 'its guidedAnswer.click');
    }
    for (const [sectionId, inputs] of Object.entries(control.take)) {
      if (sectionId !== 'entry' && !tech.sections.some((section) => section.id === sectionId)) {
        throw new TrainingError(
          tech.id,
          `control '${control.name}'`,
          `expected a take for a section, got '${sectionId}'`,
          'its take',
        );
      }
      if (inputs.some((input) => !Number.isInteger(input.beforeOffset) || input.beforeOffset < 1)) {
        throw new TrainingError(tech.id, `control '${control.name}'`, 'expected every beforeOffset >= 1', 'its take');
      }
      for (const [inputIndex, { input }] of inputs.entries()) {
        const problem = authoredInputProblem(input, tech.spawns ?? {});
        if (problem !== null) {
          throw new TrainingError(
            tech.id,
            `control '${control.name}'`,
            problem,
            `its take.${sectionId}[${inputIndex}]`,
          );
        }
      }
    }
  }
  if (!list.some((control) => 'failsOn' in control)) {
    throw new TrainingError(tech.id, 'controls', 'expected at least one control that fails', 'the controls file');
  }
  return { tech, controls: list };
}

/** Ends the attempt once the check's tell has been answered. */
const ANSWERED = Symbol('answered');

/**
 * Guided's answer to `check.click` on its decision's tell in `world`, played on `engine` with `take`
 * (the example by default) up to that tell: what Guided would hold for there and its answer to the
 * click, by the resolution Guided itself installs (`resolveTell`), advanced tell by tell from the
 * cycle's start. So a decision that waited comes on the tell it is due on, a ground click the
 * learner's fight alone asks for is answered, and every way a tell holds for nothing has its reason.
 * Where the hold asks for other inputs first, they are made as asked before the click.
 */
export function guidedAnswerOf(
  engine: TrainingEngine,
  world: Tech,
  check: GuidedAnswerCheck,
  take: Take = exampleTake(world),
): GuidedAnswer {
  const play = scriptedPerformer(take, world);
  const cycle = check.cycle ?? 1;
  const example = world.sections.find((section) => section.id === check.sectionId)!.example;
  let answer: GuidedAnswer | null = null;
  let waiting: WaitingInputs | null = null;
  const performer: Performer = (context) => {
    const { position, sample, spawns, nextTick } = context;
    if (position?.sectionId === check.sectionId && position.cycle === cycle) {
      const offset = nextTick - position.startTick;
      const tell = resolveTell({
        example,
        where: { sectionId: check.sectionId, cycle, offset, tick: sample.tick },
        sample,
        spawns,
        waiting,
        guidance: world.guidance,
        world: worldContextOf(world),
        tips: world.tips,
      });
      waiting = tell.waiting;
      if (offset === check.offset) {
        answer = answerOn(tell, check);
        throw ANSWERED;
      }
    }
    return play(context);
  };
  try {
    runAttempt(engine, world, performer);
  } catch (error) {
    if (error !== ANSWERED) throw error;
  }
  return answer ?? { kind: 'not-held', reason: `the take never reached cycle ${cycle} of '${check.sectionId}'` };
}

/** Guided's answer to the check's click on the resolved `tell`: the hold's, or why it holds for nothing there. */
function answerOn(tell: Tell, check: GuidedAnswerCheck): GuidedAnswer {
  const { held } = tell;
  if (held === null) {
    const [skipped] = tell.skipped;
    const reason =
      tell.unresolved !== null
        ? "the cycle did not produce the example's target"
        : tell.unclickable !== null
          ? `the target cannot be clicked on that tell (${tell.unclickable.why})`
          : skipped !== undefined
            ? skipped.applicability.reason
            : tell.clear.length > 0
              ? 'making no input already answers it'
              : (tell.waiting?.inputs.some((input) => input.authored.beforeOffset === check.offset) ?? false)
                ? 'the decision waits for a later tell in this fight'
                : 'the example marks no decision on that offset';
    return { kind: 'not-held', reason };
  }
  const answer = { beat: held, staged: [], next: 0 };
  // The inputs the hold asks for ahead of the decision this offset marks, made as asked.
  const marked = held.required.findIndex((input) => input.authored.beforeOffset === check.offset);
  for (let before = 0; before < marked; before++) {
    const made = respond(answer, answer.beat.required[answer.next].input);
    if (made.kind !== 'stage') return { kind: 'not-held', reason: `an input before it was not taken (${made.kind})` };
  }
  const response = respond(answer, check.click);
  return response.kind === 'wrong'
    ? { kind: 'refused', explanation: response.explanation }
    : response.kind === 'decline'
      ? { kind: 'not-held', reason: `declined: ${response.reason}` }
      : response.kind === 'stage'
        ? { kind: 'accepted' }
        : { kind: 'refused', explanation: 'a repeat of an input already staged' };
}

/** Whether `answer` is the one `check` expects; null when it is, else what differed. */
export function guidedAnswerMiss(check: GuidedAnswerCheck, answer: GuidedAnswer): string | null {
  const { expect } = check;
  if (expect === 'accepted') {
    return answer.kind === 'accepted' ? null : `expected the click accepted, got ${describeAnswer(answer)}`;
  }
  const matches =
    answer.kind === 'refused' &&
    (typeof expect.refused === 'string'
      ? answer.explanation.includes(expect.refused)
      : expect.refused.test(answer.explanation));
  return matches ? null : `expected the click refused with ${String(expect.refused)}, got ${describeAnswer(answer)}`;
}

function describeAnswer(answer: GuidedAnswer): string {
  if (answer.kind === 'accepted') return 'it accepted';
  if (answer.kind === 'refused') return `refused: "${answer.explanation}"`;
  return `no hold: ${answer.reason}`;
}

/** The worlds a control runs on: the variation it names, or every one. */
export function controlWorlds(set: TechControls, control: Control): readonly Tech[] {
  const worlds = variationsOf(set.tech);
  return control.variation === undefined
    ? worlds
    : worlds.filter((world) => variationName(world) === control.variation);
}
