import { canonicalJson } from './canonicalJson';
import type { TrainingEngine } from './driver';
import { sameInput, takeInputOf } from './guided';
import type { LearnerIntent } from './host';
import type { CyclePosition, CycleSpawns, JudgeUpdate } from './judge';
import {
  type AuthoredInput,
  type OffsetInput,
  type Sample,
  type SpawnedAction,
  type Take,
  type TakeInput,
  type Tech,
  WORLD_CLICK_ACTION_TYPES,
} from './model';
import { type ActorFrame, actorFrameOf, type ExampleCycle, type Performance, performTake } from './performance';
import type { AuthoredTake, CycleDisagreement, FrameDifference, RejectedInput } from './sessionView';
import { authoredInputProblem, protect, variationName } from './tech';

/**
 * Authoring by playing: an author plays a Tech's prepared situation once, every input is kept as it
 * reaches the engine, and the recording becomes the Tech's take, certified by playing it quietly
 * through the same driver and judge as any example. Development builds only: the app loads this
 * module behind `import.meta.env.DEV` and hands it to the session (`TrainingSession.record`).
 */

/** One learner input as it reached the engine. */
export interface RecordedInput {
  /** Applied before advancing this tick: after input lag, not when it was clicked. */
  readonly beforeTick: number;
  /**
   * The input as a take holds it: a click on an NPC the cycle produced (of a kind the Tech declares in
   * `spawns`) names it by what the cycle produced, not by its id, so the take plays in every cycle.
   */
  readonly intent: AuthoredInput | Extract<LearnerIntent, { readonly kind: 'other' }>;
  /** The cycle (or entry candidate) the judge had open for that advance; null while none was. */
  readonly position: CyclePosition | null;
}

export interface Recording {
  /** In application order. */
  readonly inputs: readonly RecordedInput[];
  /** The player's frame after each committed tick from the seek on, as an example's are captured. */
  readonly frames: readonly ActorFrame[];
  /** Every cycle and entry candidate the judge opened, in order. */
  readonly cycles: readonly ExampleCycle[];
  /** The attempt ran to its end (the judge finished) rather than being stopped. */
  readonly complete: boolean;
}

/** Keeps one recording: the inputs as the host applies them, and the judge's view of each tick. */
export class TakeRecorder {
  private readonly inputs: RecordedInput[] = [];
  private readonly frames: ActorFrame[] = [];
  private readonly cycles: ExampleCycle[] = [];
  /** Take inputs applied before the tick the next `observe` reports. */
  private pending: TakeInput[] = [];

  get count(): number {
    return this.inputs.length;
  }

  /**
   * One input reaching the engine before advancing `beforeTick`, in the judge's `position` for that
   * advance, whose cycle had produced `spawns` so far.
   */
  applied(intent: LearnerIntent, beforeTick: number, position: CyclePosition | null, spawns: CycleSpawns = {}): void {
    const kept = intent.kind === 'other' ? { kind: 'other' as const, type: intent.type } : takeInputOf(intent);
    const held = kept.kind === 'other' ? kept : asSpawned(kept, spawns);
    this.inputs.push({ beforeTick, intent: held, position: position === null ? null : { ...position } });
    if (kept.kind !== 'other') this.pending.push(kept);
  }

  /** One committed tick, after the judge observed it. `sample` is only read during the call. */
  observe(sample: Sample, update: JudgeUpdate): void {
    this.frames.push(actorFrameOf(sample, this.pending));
    this.pending = [];
    if (update.opened !== null) {
      const { sectionId, cycle, startTick } = update.opened;
      this.cycles.push({ sectionId, cycle, startTick });
    }
  }

  finish(complete: boolean): Recording {
    return { inputs: [...this.inputs], frames: [...this.frames], cycles: [...this.cycles], complete };
  }
}

/** A recording as the Tech's take: one cycle of each span, and what kept it from being one. */
export interface ExtractedTake {
  /** Every span of the Tech, by id (`entry` first when it has one); one cycle's inputs each. */
  readonly take: Take;
  readonly rejected: readonly RejectedInput[];
  readonly disagreements: readonly CycleDisagreement[];
}

/**
 * Turns the recorded inputs into section-relative `beforeOffset` inputs, using the cycle starts the
 * judge observed. Each span's first cycle is the take; every later cycle of it is compared with that
 * one, and any difference is reported rather than chosen between. Inputs keep their order within a
 * tick, and none is dropped for not mattering. An input a take cannot hold (one that is not a player
 * input in the take's shape, or one made while no cycle was open) is rejected by tick and type.
 */
export function extractTake(tech: Tech, recording: Recording): ExtractedTake {
  const rejected: RejectedInput[] = [];
  const byCycle = new Map<string, OffsetInput[]>();
  for (const { beforeTick: tick, intent, position } of recording.inputs) {
    if (intent.kind === 'other') {
      rejected.push({ tick, type: intent.type, reason: 'not a player input a take can hold' });
      continue;
    }
    const type = intent.kind === 'walk' ? 'walk' : intent.action.type;
    const problem = authoredInputProblem(intent, tech.spawns ?? {});
    if (problem !== null) {
      rejected.push({ tick, type, reason: problem });
      continue;
    }
    if (position === null) {
      rejected.push({ tick, type, reason: 'made while no cycle was open: a take only holds inputs inside a cycle' });
      continue;
    }
    const key = cycleKey(position.sectionId, position.cycle);
    const inputs = byCycle.get(key) ?? [];
    inputs.push({ beforeOffset: tick - position.startTick, input: intent });
    byCycle.set(key, inputs);
  }

  const take: Record<string, readonly OffsetInput[]> = {};
  const disagreements: CycleDisagreement[] = [];
  for (const spanId of spanIds(tech)) {
    const [first, ...later] = recording.cycles.filter((cycle) => cycle.sectionId === spanId);
    const extracted = first === undefined ? [] : (byCycle.get(cycleKey(spanId, first.cycle)) ?? []);
    take[spanId] = extracted;
    for (const { cycle } of later) {
      const played = byCycle.get(cycleKey(spanId, cycle)) ?? [];
      const onlyFirst = unmatched(extracted, played);
      const onlyThis = unmatched(played, extracted);
      const reordered = reorderedOffsets(extracted, played);
      if (onlyFirst.length + onlyThis.length + reordered.length > 0) {
        disagreements.push({ spanId, cycle, onlyFirst, onlyThis, reordered });
      }
    }
  }
  return { take, rejected, disagreements };
}

/** Each of `inputs`, as the snippet writes it, that `others` has no copy of (counting repeats). */
function unmatched(inputs: readonly OffsetInput[], others: readonly OffsetInput[]): string[] {
  return unmatchedSources(inputs.map(offsetInputSource), others.map(offsetInputSource));
}

function unmatchedSources(sources: readonly string[], others: readonly string[]): string[] {
  const remaining = [...others];
  return sources.filter((source) => {
    const index = remaining.indexOf(source);
    if (index < 0) return true;
    remaining.splice(index, 1);
    return false;
  });
}

/**
 * The offsets where both cycles made the same inputs but in another order: inputs at one offset are
 * applied in order, so their order is part of the take.
 */
function reorderedOffsets(
  first: readonly OffsetInput[],
  played: readonly OffsetInput[],
): CycleDisagreement['reordered'] {
  const at = (inputs: readonly OffsetInput[], offset: number) =>
    inputs.filter((input) => input.beforeOffset === offset).map(offsetInputSource);
  const offsets = [...new Set(first.map((input) => input.beforeOffset))].sort((a, b) => a - b);
  return offsets.flatMap((offset) => {
    const a = at(first, offset);
    const b = at(played, offset);
    const sameInputs = a.length === b.length && unmatchedSources(a, b).length === 0;
    return sameInputs && a.some((source, index) => source !== b[index]) ? [{ offset, first: a, played: b }] : [];
  });
}

/** The player frame's fields, in the order a difference is looked for: the inputs first, as the likeliest cause. */
const FRAME_FIELDS = [
  'tick',
  'intents',
  'tile',
  'previousTile',
  'path',
  'facing',
  'moving',
  'running',
  'runEnabled',
  'target',
  'prayers',
  'equipment',
  'inventory',
  'cues',
] as const satisfies readonly (keyof ActorFrame)[];

/** Where the take's performed frames first differ from the played ones, tick by tick; null when they all match. */
export function firstFrameDifference(
  take: readonly ActorFrame[],
  played: readonly ActorFrame[],
): FrameDifference | null {
  for (let index = 0; index < Math.max(take.length, played.length); index++) {
    const performed = take[index];
    const actual = played[index];
    if (performed === undefined) {
      return { tick: actual.tick, field: 'recording', take: 'the attempt had ended', played: 'play went on' };
    }
    if (actual === undefined) {
      return {
        tick: performed.tick,
        field: 'recording',
        take: 'the attempt went on',
        played: 'the recording had stopped',
      };
    }
    for (const field of FRAME_FIELDS) {
      const a = canonicalJson(performed[field]);
      const b = canonicalJson(actual[field]);
      if (a !== b) return { tick: performed.tick, field, take: shorten(a), played: shorten(b) };
    }
  }
  return null;
}

function shorten(text: string): string {
  return text.length <= 160 ? text : `${text.slice(0, 157)}...`;
}

/** Plays a take quietly on the mounted engine (`performTake`), leaving it on the situation. */
export type Rehearsal = (tech: Tech, take: Take) => Performance;

/**
 * Extracts the take, certifies it (performed quietly against the Tech's goal, and its frames compared
 * with the played ones) and writes it as source. Usable only when it passes and reproduces the play
 * exactly; with any input rejected there is no take at all.
 */
export function authorTake(tech: Tech, recording: Recording, rehearse: Rehearsal): AuthoredTake {
  const { take, rejected, disagreements } = extractTake(tech, recording);
  const lines: string[] = [];
  const unfinished = recording.complete ? [] : ['The recording was stopped before the attempt ended.'];
  const cycleLines = disagreements.map(({ spanId, cycle, onlyFirst, onlyThis, reordered }) =>
    [
      `${spanName(spanId)}, cycle ${cycle} was played differently from cycle 1 (the one taken).`,
      ...(onlyFirst.length + onlyThis.length === 0
        ? []
        : [
            `Only cycle 1: ${onlyFirst.join(', ') || 'nothing'}. Only cycle ${cycle}: ${onlyThis.join(', ') || 'nothing'}.`,
          ]),
      ...reordered.map(
        ({ offset, first, played }) =>
          `In another order on offset ${offset}: cycle 1 ${first.join(', ')}; cycle ${cycle} ${played.join(', ')}.`,
      ),
    ].join(' '),
  );
  if (rejected.length > 0) {
    lines.push(`No take for ${tech.id}: ${rejected.length} recorded input(s) cannot be part of one.`);
    for (const { tick, type, reason } of rejected) lines.push(`Tick ${tick}, ${type}: ${reason}.`);
    lines.push(...cycleLines, ...unfinished);
    return { snippet: null, usable: false, rejected, disagreements, goal: null, firstDifference: null, report: lines };
  }

  const snippet = takeSnippet(tech, take);
  let performance: Performance;
  try {
    performance = rehearse(tech, take);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    lines.push(`Take for ${tech.id}: not usable. It could not be performed: ${message}`, ...cycleLines, ...unfinished);
    return { snippet, usable: false, rejected, disagreements, goal: null, firstDifference: null, report: lines };
  }
  const { verdict } = performance;
  const goal = verdict.passed
    ? ({ passed: true } as const)
    : { passed: false as const, tick: verdict.tick, reason: verdict.reason };
  const firstDifference = firstFrameDifference(performance.frames, recording.frames);
  const usable = goal.passed && firstDifference === null;
  lines.push(`Take for ${tech.id}: ${usable ? 'usable' : 'not usable'}.`);
  lines.push(
    goal.passed ? 'It passes the goal.' : `It fails the goal on tick ${goal.tick}: ${goal.reason}`,
    firstDifference === null
      ? 'Its frames match what was played.'
      : `Its frames first differ from what was played on tick ${firstDifference.tick}, in ${firstDifference.field}: take ${firstDifference.take}, played ${firstDifference.played}.`,
    ...cycleLines,
    ...unfinished,
  );
  return { snippet, usable, rejected, disagreements, goal, firstDifference, report: lines };
}

/** What a development build lends a session to record takes: see `TrainingSession.record`. */
export interface Authoring {
  readonly recorder: () => TakeRecorder;
  readonly author: (tech: Tech, recording: Recording) => AuthoredTake;
}

/**
 * Authoring over the mounted engine: `preRoll` runs a quiet pre-roll on it (the live seam's, or a test
 * engine), in which a take is performed.
 */
export function createAuthoring(preRoll: (play: (engine: TrainingEngine) => Performance) => Performance): Authoring {
  return {
    recorder: () => new TakeRecorder(),
    author: (tech, recording) =>
      authorTake(tech, recording, (subject, take) => preRoll((engine) => performTake(engine, subject, take))),
  };
}

/**
 * The take as TypeScript for the Tech file: each span's `example`, using the author helpers where one
 * fits. Decisions are not inferred: nothing is marked, and the first line says so.
 */
export function takeSnippet(tech: Tech, take: Take): string {
  const variation = variationName(tech);
  if (variation !== null) return variationSnippet(tech, variation, take);
  const lines = [`// The take recorded for ${tech.id}. Mark each decision: decision('prompt', beforeOffset(...)).`];
  for (const spanId of spanIds(tech)) {
    lines.push(`// ${spanName(spanId)}`);
    const inputs = take[spanId] ?? [];
    if (inputs.length === 0) {
      lines.push('example: [],');
      continue;
    }
    lines.push('example: [');
    for (const input of inputs) lines.push(`  ${offsetInputSource(input)},`);
    lines.push('],');
  }
  return lines.join('\n');
}

/** A world's take as the `example` of its variation: one object keyed by span. */
function variationSnippet(tech: Tech, variation: string, take: Take): string {
  const lines = [
    `// The take recorded for ${tech.id}, variation ${literal(variation)}. Paste it as that variation's example, then mark each decision: decision('prompt', beforeOffset(...)).`,
    'example: {',
  ];
  for (const spanId of spanIds(tech)) {
    const key = IDENTIFIER.test(spanId) ? spanId : literal(spanId);
    const inputs = take[spanId] ?? [];
    if (inputs.length === 0) {
      lines.push(`  ${key}: [],`);
      continue;
    }
    lines.push(`  ${key}: [`);
    for (const input of inputs) lines.push(`    ${offsetInputSource(input)},`);
    lines.push('  ],');
  }
  lines.push('},');
  return lines.join('\n');
}

function offsetInputSource({ beforeOffset, input }: OffsetInput): string {
  return `beforeOffset(${beforeOffset}, ${inputSource(input)})`;
}

const PROTECTION_STYLES = ['magic', 'range', 'melee', null] as const;
const WORLD_CLICKS: ReadonlySet<string> = new Set(WORLD_CLICK_ACTION_TYPES);

/** A click on an NPC the cycle produced, as the take holds it; any other input as it is. */
function asSpawned(input: TakeInput, spawns: CycleSpawns): AuthoredInput {
  if (input.kind !== 'action' || !WORLD_CLICKS.has(input.action.type)) return input;
  const targetId = (input.action as { readonly targetId: string | null }).targetId;
  if (targetId === null) return input;
  for (const [spawned, ids] of Object.entries(spawns)) {
    const index = ids.indexOf(targetId);
    if (index < 0) continue;
    const { targetId: _id, ...action } = input.action as typeof input.action & { readonly targetId: string };
    const ctrl = input.ctrl === true ? { ctrl: true as const } : {};
    return { kind: 'spawned', target: { spawned, index }, action: action as SpawnedAction, ...ctrl };
  }
  return input;
}

/**
 * One take input as source: `walkTo`, `protect` and `clickSpawned` where they fit, otherwise the
 * literal.
 */
export function inputSource(input: AuthoredInput): string {
  if (input.kind === 'spawned') {
    const { spawned, index } = input.target;
    const attack = input.action.type === 'attackTarget';
    if (input.ctrl !== true) {
      return `clickSpawned(${literal(spawned)}, ${index}${attack ? '' : `, ${literal(input.action)}`})`;
    }
    return `{ kind: 'spawned', target: ${literal(input.target)}, action: ${literal(input.action)}, ctrl: true }`;
  }
  if (input.ctrl !== true) {
    if (input.kind === 'walk') return `walkTo([${input.to[0]}, ${input.to[1]}])`;
    const style = PROTECTION_STYLES.find((candidate) => sameInput(input, protect(candidate)));
    if (style !== undefined) return `protect(${style === null ? 'null' : `'${style}'`})`;
  }
  const ctrl = input.ctrl === true ? ', ctrl: true' : '';
  return input.kind === 'walk'
    ? `{ kind: 'walk', to: [${input.to[0]}, ${input.to[1]}]${ctrl} }`
    : `{ kind: 'action', action: ${literal(input.action)}${ctrl} }`;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function literal(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `[${value.map(literal).join(', ')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
    if (entries.length === 0) return '{}';
    return `{ ${entries.map(([key, entry]) => `${IDENTIFIER.test(key) ? key : literal(key)}: ${literal(entry)}`).join(', ')} }`;
  }
  throw new Error(`a take input cannot hold ${typeof value}`);
}

function spanIds(tech: Tech): string[] {
  return [...(tech.entry ? ['entry'] : []), ...tech.sections.map((section) => section.id)];
}

function spanName(spanId: string): string {
  return spanId === 'entry' ? 'entry' : `section '${spanId}'`;
}

function cycleKey(spanId: string, cycle: number): string {
  return `${spanId}:${cycle}`;
}
