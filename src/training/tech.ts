import type { ActorId } from '../core/actors/types';
import type { DamageType } from '../core/combat/attackTypes';
import { PrayerType } from '../types/simulation';
import { canonicalJson } from './canonicalJson';
import {
  type AuthoredInput,
  type Checkpoint,
  type OffsetInput,
  type Section,
  type Situation,
  type SpawnedAction,
  type SpawnedInput,
  type SpawnKind,
  TAKE_ACTION_TYPES,
  type TakeInput,
  TECH_PURPOSES,
  type Tech,
  type TickInput,
  type Tile,
  type Variation,
  WORLD_CLICK_ACTION_TYPES,
  type WorldContext,
} from './model';
import { tipTextProblem } from './tips';

/** The one shape of every training problem: the Tech, where (section, tick), what was expected, what to inspect. */
export function trainingMessage(techId: string, where: string, expected: string, inspect: string): string {
  return `${techId} / ${where}: ${expected}. Inspect ${inspect}.`;
}

export class TrainingError extends Error {
  constructor(techId: string, where: string, expected: string, inspect: string) {
    super(trainingMessage(techId, where, expected, inspect));
    this.name = 'TrainingError';
  }
}

export function beforeTick(tick: number, input: TakeInput): TickInput {
  return { beforeTick: tick, input };
}

export function beforeOffset(offset: number, input: AuthoredInput): OffsetInput {
  return { beforeOffset: offset, input };
}

/**
 * A click on the `index`th (0-based) NPC of spawn kind `spawned` that the cycle produced (see
 * `Tech.spawns`), resolved to that NPC as the cycle is played: attacking it, unless `action` says
 * another world click.
 */
export function clickSpawned(
  spawned: string,
  index: number,
  action: SpawnedAction = { type: 'attackTarget' },
): SpawnedInput {
  return { kind: 'spawned', target: { spawned, index }, action };
}

/**
 * Marks an example input as a decision beat, with the prompt shown for it. `say` is what the
 * example's figure says for it when that is not the prompt: a line shared with the decision after
 * it, or null to say nothing (`OffsetInput.say`).
 */
export function decision(prompt: string, input: OffsetInput, say?: string | null): OffsetInput {
  return say === undefined ? { ...input, decision: prompt } : { ...input, decision: prompt, say };
}

export function walkTo(tile: Tile): TakeInput {
  return { kind: 'walk', to: [tile[0], tile[1]] };
}

const PROTECTION_PRAYERS = {
  magic: PrayerType.ProtectMagic,
  range: PrayerType.ProtectRange,
  melee: PrayerType.ProtectMelee,
} as const;

/** Turn on the protection prayer for `style`, or turn protection off. */
export function protect(style: keyof typeof PROTECTION_PRAYERS | null): TakeInput {
  return {
    kind: 'action',
    action: { type: 'protectionPrayer', prayer: style === null ? null : PROTECTION_PRAYERS[style] },
  };
}

export function onTile(
  tile: Tile,
  window: readonly [number, number],
  miss: string,
  actor: ActorId = 'player',
): Checkpoint {
  return { name: `${actor} on [${tile[0]},${tile[1]}]`, fact: { kind: 'tile', actor, tile }, window, miss };
}

/** The actor arrives on `to` inside the window, straight from `from`. */
export function movedTo(
  from: Tile,
  to: Tile,
  window: readonly [number, number],
  miss: string,
  actor: ActorId = 'player',
): Checkpoint {
  return {
    name: `${actor} from [${from[0]},${from[1]}] to [${to[0]},${to[1]}]`,
    fact: { kind: 'moved', actor, from, to },
    window,
    miss,
  };
}

export function prayerActive(prayer: PrayerType, window: readonly [number, number], miss: string): Checkpoint {
  return { name: `${prayer} active`, fact: { kind: 'prayer', prayer }, window, miss };
}

export function attackStarted(
  attack: { readonly source: ActorId; readonly target?: ActorId; readonly style?: DamageType },
  window: readonly [number, number],
  miss: string,
): Checkpoint {
  const on = attack.target === undefined ? '' : ` on ${attack.target}`;
  const style = attack.style === undefined ? '' : ` (${attack.style})`;
  return {
    name: `${attack.source} attack started${on}${style}`,
    fact: { kind: 'attack-started', ...attack },
    window,
    miss,
  };
}

/** How many cycles a section plays: `count`, or unbounded until its `until` signal. */
export function sectionCycles(section: Section): number {
  return section.until === undefined ? (section.count ?? 1) : Number.POSITIVE_INFINITY;
}

/** The most ticks an attempt can take after the seek, if every wait and window runs to its bound. */
export function attemptTickBound(tech: Tech): number {
  let bound = tech.entry?.withinTicks ?? 0;
  for (const section of tech.sections) {
    bound +=
      section.until === undefined
        ? sectionCycles(section) * (section.start.within + section.goal.within)
        : section.until.within + section.goal.within;
  }
  return bound;
}

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VALIDATED = new WeakSet<Tech>();

/** Whether `value` came out of {@link tech}, so it was validated. */
export function isValidatedTech(value: unknown): value is Tech {
  return typeof value === 'object' && value !== null && VALIDATED.has(value as Tech);
}
const TAKE_ACTIONS: ReadonlySet<string> = new Set(TAKE_ACTION_TYPES);

/**
 * The author entry point: validates a Tech and fills its defaults. Throws a
 * {@link TrainingError} naming the Tech, the section, the tick, what was expected and what to
 * inspect.
 */
export function tech(definition: Tech): Tech {
  const id = definition.id;
  const fail = (where: string, expected: string, inspect: string): never => {
    throw new TrainingError(id, where, expected, inspect);
  };
  if (!ID_PATTERN.test(id)) fail('id', `expected a kebab-case id, got '${id}'`, 'the id');
  if (definition.title.trim() === '') fail('title', 'expected a title', 'the title');
  if (!isCount(definition.goalVersion)) {
    fail('goalVersion', `expected a positive integer, got ${definition.goalVersion}`, 'goalVersion');
  }
  if (definition.evidence.length === 0) fail('evidence', 'expected at least one committed source', 'evidence');
  for (const [index, path] of definition.evidence.entries()) {
    if (path.trim() === '' || path.startsWith('/')) {
      fail('evidence', `expected a repository-relative path, got '${path}'`, `evidence[${index}]`);
    }
  }

  if (definition.purpose !== undefined && !(TECH_PURPOSES as readonly string[]).includes(definition.purpose)) {
    fail(
      'purpose',
      `expected one of ${TECH_PURPOSES.map((purpose) => `'${purpose}'`).join(', ')}, got '${definition.purpose}'`,
      'purpose',
    );
  }
  if (definition.topic !== undefined && (definition.topic.trim() === '' || /\n/.test(definition.topic))) {
    fail('topic', 'expected a one-line label for the mechanic or style it is about', 'topic');
  }
  if (definition.about !== undefined && (definition.about.trim() === '' || /\n/.test(definition.about))) {
    fail('about', 'expected one line saying what the learner can do after it', 'about');
  }
  if (definition.buildsOn !== undefined) {
    if (!ID_PATTERN.test(definition.buildsOn)) {
      fail('buildsOn', `expected a Tech id, got '${definition.buildsOn}'`, 'buildsOn');
    }
    if (definition.buildsOn === id) fail('buildsOn', "expected another Tech's id, got its own", 'buildsOn');
  }

  const { situation } = definition;
  if (situation.encounter === '') fail('situation', 'expected an encounter kind', 'situation.encounter');
  checkSituation(situation, '', 'situation', fail);
  checkSpawns(definition.spawns, fail);
  const spawns = definition.spawns ?? {};

  if (definition.entry) {
    const { entry } = definition;
    if (!isCount(entry.withinCycles)) fail('entry', `expected withinCycles >= 1, got ${entry.withinCycles}`, 'entry');
    if (!isCount(entry.withinTicks)) fail('entry', `expected withinTicks >= 1, got ${entry.withinTicks}`, 'entry');
    checkWindow(entry.corroborate, Number.POSITIVE_INFINITY, (expected) =>
      fail('entry', expected, 'entry.corroborate.window'),
    );
    checkExample(entry.example, entry.corroborate.window[1], spawns, (offset, index, expected) =>
      fail(`entry, offset ${offset}`, expected, `entry.example[${index}]`),
    );
  }

  for (const [index, place] of (definition.places ?? []).entries()) {
    if (!Number.isInteger(place[0]) || !Number.isInteger(place[1])) {
      fail('places', `expected whole tiles, got [${place.join(',')}]`, `places[${index}]`);
    }
  }
  for (const [index, tip] of (definition.tips ?? []).entries()) {
    const problem = tipTextProblem(tip.text);
    if (problem !== null) fail('tips', `${problem}: "${tip.text}"`, `tips[${index}].text`);
    const checks = new Set(
      definition.sections.flatMap(({ goal }) =>
        [...goal.avoid, ...goal.expect, ...goal.checkpoints].map((check) => check.name),
      ),
    );
    const prompts = new Set(
      [
        ...(definition.entry?.example ?? []),
        ...definition.sections.flatMap((section) => section.example),
        ...(definition.variations ?? []).flatMap((world) => Object.values(world.example ?? {}).flat()),
      ].flatMap((input) => (input.decision === undefined ? [] : [input.decision])),
    );
    // A binding's tip names every check and prompt of its mechanic; a lesson has some of them.
    if (!tip.checks.some((check) => checks.has(check)) && !tip.decisions.some((prompt) => prompts.has(prompt))) {
      fail(
        'tips',
        `expected the tip "${tip.text}" to belong to one of this lesson's checks or decisions, but it names none of them`,
        `tips[${index}]`,
      );
    }
  }
  for (const [index, cue] of (definition.cuePlaces ?? []).entries()) {
    if (!(definition.places ?? []).some((place) => place[0] === cue[0] && place[1] === cue[1])) {
      fail('cuePlaces', `expected one of its places, got [${cue.join(',')}]`, `cuePlaces[${index}]`);
    }
  }
  if (definition.sections.length === 0) fail('sections', 'expected at least one section', 'sections');
  const sectionIds = new Set<string>();
  const sections = definition.sections.map((section, sectionIndex): Section => {
    const where = section.id;
    const at = `sections[${sectionIndex}]`;
    if (!ID_PATTERN.test(section.id) || section.id === 'entry') {
      fail(at, `expected a kebab-case section id other than 'entry', got '${section.id}'`, `${at}.id`);
    }
    if (sectionIds.has(section.id)) fail(where, 'expected a unique section id', `${at}.id`);
    sectionIds.add(section.id);
    if (section.name !== undefined && (section.name.trim() === '' || section.name.includes('\n'))) {
      fail(where, "expected a one-line name for the learner, like 'Opening' or 'Cycle'", `${at}.name`);
    }
    if (section.count !== undefined && section.until !== undefined) {
      fail(where, 'expected either count or until, not both', at);
    }
    if (section.count !== undefined && !isCount(section.count)) {
      fail(where, `expected count >= 1, got ${section.count}`, `${at}.count`);
    }
    checkSignal(section.start.within, (expected) => fail(where, expected, `${at}.start (${section.start.name})`));
    if (section.until !== undefined && !isCount(section.until.within)) {
      fail(where, `expected until.within >= 1, got ${section.until.within}`, `${at}.until`);
    }
    if (section.endsWhen !== undefined) {
      if (sectionIndex !== definition.sections.length - 1 || section.until !== undefined || (section.count ?? 1) <= 1) {
        fail(
          where,
          'expected endsWhen only on the last section, repeating with count above 1 and no until',
          `${at}.endsWhen`,
        );
      }
      const { ending: practiceEnding } = section.endsWhen;
      if (practiceEnding !== undefined && (practiceEnding.trim() === '' || practiceEnding.includes('\n'))) {
        fail(where, "expected the endsWhen's ending to be one line for the learner", `${at}.endsWhen.ending`);
      }
    }
    const ending = section.until?.ending;
    if (ending !== undefined) {
      if (ending.trim() === '' || ending.includes('\n')) {
        fail(where, "expected the until's ending to be one line for the learner", `${at}.until.ending`);
      }
      if (sectionIndex !== definition.sections.length - 1) {
        fail(
          where,
          'expected an until ending only on the last section, whose signal ends the Tech',
          `${at}.until.ending`,
        );
      }
    }

    const { goal } = section;
    if (!isCount(goal.within)) fail(where, `expected goal.within >= 1, got ${goal.within}`, `${at}.goal`);
    const checks = [
      ...goal.expect.map((check, index) => ({ check, inspect: `${at}.goal.expect[${index}]` })),
      ...goal.avoid.map((check, index) => ({ check, inspect: `${at}.goal.avoid[${index}]` })),
      ...goal.checkpoints.map((check, index) => ({ check, inspect: `${at}.goal.checkpoints[${index}]` })),
    ];
    if (checks.length === 0) {
      fail(where, 'expected the goal to have at least one outcome, hazard or checkpoint', `${at}.goal`);
    }
    // A goal of reminders alone would pass whatever the learner did.
    if (checks.every(({ check }) => check.reminder !== undefined)) {
      fail(where, 'expected the goal to have at least one required outcome, hazard or checkpoint', `${at}.goal`);
    }
    for (const { check, inspect } of checks) {
      const advice = check.reminder?.advice;
      if (advice !== undefined && (advice.trim() === '' || advice.includes('\n'))) {
        fail(`${where}, reminder '${check.name}'`, 'expected one line of advice', inspect);
      }
    }
    const measures = new Set<string>();
    for (const [index, { name }] of (goal.measures ?? []).entries()) {
      const inspect = `${at}.goal.measures[${index}]`;
      if (name.trim() === '' || name.includes('\n'))
        fail(where, 'expected each measure to have a one-line name', inspect);
      if (measures.has(name)) fail(`${where}, measure '${name}'`, 'expected a unique name', inspect);
      measures.add(name);
    }
    for (const [index, checkpoint] of goal.checkpoints.entries()) {
      checkWindow(checkpoint, goal.within, (expected) =>
        fail(`${where}, checkpoint '${checkpoint.name}'`, expected, `${at}.goal.checkpoints[${index}]`),
      );
    }

    checkExample(section.example, goal.within, spawns, (offset, index, expected) =>
      fail(`${where}, offset ${offset}`, expected, `${at}.example[${index}]`),
    );
    return Object.freeze(section.until === undefined ? { ...section, count: section.count ?? 1 } : { ...section });
  });

  if (definition.variations !== undefined) checkVariations(definition, fail);

  // Frozen: a performance is cached per Tech object, so a changed Tech must be a new one. A world's
  // index is `techVariation`'s to set.
  const { variation: _world, ...lesson } = definition;
  const validated: Tech = Object.freeze({ ...lesson, sections: Object.freeze(sections) });
  VALIDATED.add(validated);
  return validated;
}

type Fail = (where: string, expected: string, inspect: string) => never;

/** The seek: a tick to stop on, and prefix inputs in tick order inside it. `where` prefixes the location. */
function checkSituation(situation: Situation, where: string, at: string, fail: Fail): void {
  if (!Number.isInteger(situation.throughTick) || situation.throughTick < 0) {
    fail(
      `${where}situation`,
      `expected throughTick to be a tick >= 0, got ${situation.throughTick}`,
      `${at}.throughTick`,
    );
  }
  let previousTick = 0;
  for (const [index, { beforeTick: tick, input }] of situation.prefix.entries()) {
    const location = `${where}situation prefix, tick ${tick}`;
    const inspect = `${at}.prefix[${index}]`;
    if (!Number.isInteger(tick) || tick < 1 || tick > situation.throughTick) {
      fail(
        location,
        `expected beforeTick between 1 and the seek's last tick ${situation.throughTick}; later inputs belong to a section`,
        inspect,
      );
    }
    if (tick < previousTick) {
      fail(location, `expected inputs in tick order, but tick ${previousTick} came first`, inspect);
    }
    previousTick = tick;
    checkInput(input, {}, (expected) => fail(location, expected, inspect));
  }
  const { bossHp, reliesOnItemStats } = situation.baseline;
  if (reliesOnItemStats !== undefined && reliesOnItemStats !== true) {
    fail(
      `${where}situation baseline`,
      `expected reliesOnItemStats to be true when present, got ${reliesOnItemStats}`,
      `${at}.baseline.reliesOnItemStats`,
    );
  }
  if (bossHp !== undefined && (!Number.isInteger(bossHp) || bossHp < 1)) {
    fail(`${where}situation baseline`, `expected bossHp to be a whole HP >= 1, got ${bossHp}`, `${at}.baseline.bossHp`);
  }
}

const SPAWN_KEY = /^[A-Za-z][\w-]*$/;

/** Each spawn kind: a key a take can name, a one-line name and its reading of a sample. */
function checkSpawns(spawns: Tech['spawns'], fail: Fail): void {
  for (const [key, kind] of Object.entries(spawns ?? {})) {
    const inspect = `spawns.${key}`;
    if (!SPAWN_KEY.test(key))
      fail('spawns', `expected a spawn kind key of letters, digits, '-' or '_', got '${key}'`, inspect);
    if (kind.name.trim() === '' || kind.name.includes('\n')) {
      fail(`spawns '${key}'`, 'expected a one-line name', `${inspect}.name`);
    }
    if (typeof kind.spawnedIn !== 'function') fail(`spawns '${key}'`, 'expected spawnedIn to read a sample', inspect);
  }
}

/** Each world: a unique one-line name, the lesson's encounter, a valid seek, and examples for the lesson's spans. */
function checkVariations(definition: Tech, fail: Fail): void {
  const variations = definition.variations ?? [];
  if (variations.length < 2) fail('variations', 'expected at least two variations, or none', 'variations');
  const names = new Set<string>();
  const windows = new Map(definition.sections.map((section) => [section.id, section.goal.within]));
  if (definition.entry) windows.set('entry', definition.entry.corroborate.window[1]);
  for (const [index, variation] of variations.entries()) {
    const at = `variations[${index}]`;
    if (variation.name.trim() === '' || variation.name.includes('\n')) {
      fail(at, 'expected a one-line name', `${at}.name`);
    }
    const where = `variation '${variation.name}'`;
    if (names.has(variation.name)) fail(where, 'expected a unique name', `${at}.name`);
    names.add(variation.name);
    if (variation.situation !== undefined) {
      if (variation.situation.encounter !== definition.situation.encounter) {
        fail(
          where,
          `expected the lesson's encounter ${definition.situation.encounter}, got '${variation.situation.encounter}'`,
          `${at}.situation.encounter`,
        );
      }
      // The app plays every world on the one engine it built for the lesson, and the driver refuses a
      // situation whose constructor options are not that engine's (`applySituation`). Seeds, mechanics
      // and opening commands are applied per run and may differ.
      const own = canonicalJson(definition.situation.options ?? null);
      const other = canonicalJson(variation.situation.options ?? null);
      if (other !== own) {
        fail(
          where,
          `expected the lesson's encounter options ${own}, got ${other}: every world is played on the one engine built for the lesson`,
          `${at}.situation.options`,
        );
      }
      checkSituation(variation.situation, `${where}, `, `${at}.situation`, fail);
    }
    for (const [spanId, example] of Object.entries(variation.example ?? {})) {
      const within = windows.get(spanId);
      if (within === undefined) {
        fail(where, `expected examples only for the lesson's sections, got '${spanId}'`, `${at}.example`);
      }
      checkExample(example, within, definition.spawns ?? {}, (offset, inputIndex, expected) =>
        fail(`${where}, ${spanId}, offset ${offset}`, expected, `${at}.example.${spanId}[${inputIndex}]`),
      );
    }
  }
}

const WORLDS = new WeakMap<Tech, readonly Tech[]>();

/**
 * Every world of a lesson, in `variations` order: each the Tech with that variation's situation and
 * examples, and its index in `variation`. A Tech without variations is its only world. The same
 * objects each time, so anything cached per Tech (a performance) is cached per world.
 */
export function variationsOf(tech: Tech): readonly Tech[] {
  if (tech.variations === undefined || tech.variation !== undefined) return [tech];
  let worlds = WORLDS.get(tech);
  if (worlds === undefined) {
    worlds = Object.freeze(tech.variations.map((variation, index) => world(tech, variation, index)));
    WORLDS.set(tech, worlds);
  }
  return worlds;
}

/** World `index` of a lesson; see {@link variationsOf}. */
export function techVariation(tech: Tech, index: number): Tech {
  const worlds = variationsOf(tech);
  const found = worlds[index];
  if (found === undefined)
    throw new TrainingError(
      tech.id,
      'variation',
      `expected a world 0..${worlds.length - 1}, got ${index}`,
      'variations',
    );
  return found;
}

/** The name of the world a Tech is; null for a Tech without variations. */
export function variationName(tech: Tech): string | null {
  return tech.variations?.[tech.variation ?? 0]?.name ?? null;
}

/** Which world `tech` is, for its binding code. */
export function worldContextOf(tech: Tech): WorldContext {
  const name = variationName(tech);
  return { variation: name === null ? null : { name, index: tech.variation ?? 0 } };
}

function world(lesson: Tech, variation: Variation, index: number): Tech {
  const example = variation.example ?? {};
  const made: Tech = Object.freeze({
    ...lesson,
    situation: variation.situation ?? lesson.situation,
    entry: lesson.entry && Object.freeze({ ...lesson.entry, example: example.entry ?? lesson.entry.example }),
    sections: Object.freeze(
      lesson.sections.map((section) => Object.freeze({ ...section, example: example[section.id] ?? section.example })),
    ),
    variation: index,
  });
  VALIDATED.add(made);
  return made;
}

function checkExample(
  example: readonly OffsetInput[],
  within: number,
  spawns: Readonly<Record<string, SpawnKind>>,
  fail: (offset: number, index: number, expected: string) => never,
): void {
  let previousOffset = 1;
  for (const [index, { beforeOffset: offset, input }] of example.entries()) {
    if (!Number.isInteger(offset) || offset < 1) {
      fail(
        offset,
        index,
        'expected beforeOffset >= 1: the start sample is already committed when its signal is seen, so the first input lands before the next tick',
      );
    }
    if (offset > within) fail(offset, index, `expected the input inside the cycle's ${within} ticks`);
    if (offset < previousOffset) {
      fail(offset, index, `expected inputs in offset order, but offset ${previousOffset} came first`);
    }
    previousOffset = offset;
    checkInput(input, spawns, (expected) => fail(offset, index, expected));
    const { say } = example[index];
    if (say !== undefined && example[index].decision === undefined) {
      fail(offset, index, 'expected only a decision beat to say a line');
    }
    if (typeof say === 'string' && (say.trim() === '' || say.includes('\n'))) {
      fail(offset, index, 'expected the line a decision says to be one line, or null for none');
    }
    if (example[index].decision !== undefined && example[index].decision.trim() === '') {
      fail(offset, index, 'expected a decision beat to carry a prompt');
    }
  }
}

function isCount(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

function checkSignal(within: number, fail: (expected: string) => never): void {
  if (!isCount(within)) fail(`expected a signal bound of at least 1 tick, got ${within}`);
}

function checkWindow(checkpoint: Checkpoint, within: number, fail: (expected: string) => never): void {
  const [from, to] = checkpoint.window;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > within) {
    fail(
      `expected an inclusive window of offsets inside 1..${within}, got [${from}, ${to}]; offset 0 is the start sample, which no input can change`,
    );
  }
}

function checkInput(
  input: AuthoredInput,
  spawns: Readonly<Record<string, SpawnKind>>,
  fail: (expected: string) => never,
): void {
  const problem = authoredInputProblem(input, spawns);
  if (problem !== null) fail(problem);
}

/**
 * What makes an authored input something a take cannot hold, as an expectation; null when it is valid.
 * A click on a cycle-produced NPC must name one of `spawns`, by a whole index, with a world click.
 */
export function authoredInputProblem(input: AuthoredInput, spawns: Readonly<Record<string, SpawnKind>>): string | null {
  if (input.kind !== 'spawned') return takeInputProblem(input);
  if (input.ctrl !== undefined && input.ctrl !== true)
    return `expected ctrl to be true when present, got ${input.ctrl}`;
  const { spawned, index } = input.target;
  if (!Object.hasOwn(spawns, spawned)) {
    const known = Object.keys(spawns);
    return known.length === 0
      ? `expected the Tech to declare spawn kind '${spawned}' in its spawns, but it declares none`
      : `expected one of the Tech's spawn kinds ${known.map((key) => `'${key}'`).join(', ')}, got '${spawned}'`;
  }
  if (!Number.isInteger(index) || index < 0) return `expected a whole spawn index >= 0, got ${index}`;
  if (!WORLD_CLICKS.has(input.action.type)) {
    return `expected a click on an NPC (${WORLD_CLICK_ACTION_TYPES.join(', ')}), got '${input.action.type}'`;
  }
  return null;
}

/** What makes `input` something a take cannot hold, as an expectation; null when it is a valid take input. */
export function takeInputProblem(input: TakeInput): string | null {
  if (input.ctrl !== undefined && input.ctrl !== true)
    return `expected ctrl to be true when present, got ${input.ctrl}`;
  if (input.kind === 'walk') {
    if (!Number.isInteger(input.to[0]) || !Number.isInteger(input.to[1])) {
      return `expected a walk to a whole tile, got [${input.to.join(',')}]`;
    }
    return null;
  }
  if (!TAKE_ACTIONS.has(input.action.type)) {
    return `expected one of the player's own actions, got '${input.action.type}' (debug, reset and encounter commands are not inputs)`;
  }
  if (input.ctrl === true && !WORLD_CLICKS.has(input.action.type)) {
    return `expected ctrl only on a walk or a click on an NPC, got it on '${input.action.type}'`;
  }
  return null;
}

const WORLD_CLICKS: ReadonlySet<string> = new Set(WORLD_CLICK_ACTION_TYPES);
