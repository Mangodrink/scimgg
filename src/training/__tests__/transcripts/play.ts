import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameEvent } from '../../../core/events/types';
import { demonstratorSpeech, promptSpeech } from '../../../hooks/trainingSpeech';
import { stepMarksInput } from '../../../hooks/trainingStepMarks';
import { stepMarkDrawing } from '../../../render/ghost/stepMarks';
import { speechLineAt } from '../../../render/overlay/overheadSpeech';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { PrayerType } from '../../../types/simulation';
import { TECHS } from '../../catalog';
import { pointerFrameAt, pointerSchedule } from '../../components/pointerModel';
import { Results } from '../../components/Results';
import {
  missLine,
  noteLine,
  reportModel,
  showsTrack,
  skipLine,
  stripMessage,
  trackLabel,
} from '../../components/stripModel';
import { TrainingStrip } from '../../components/TrainingStrip';
import { exampleTake, resolveInput } from '../../driver';
import { practicesOpenEnded } from '../../judge';
import type { AuthoredInput, OffsetInput, TakeInput, Tech, Tile, Verdict } from '../../model';
import { performTake } from '../../performance';
import type { PointerTarget } from '../../pointer';
import { REARM_DELAY_MS, type TrainingControls, TrainingSession } from '../../session';
import type { ResultReceipt, TrainingSessionView } from '../../sessionView';
import { attemptTickBound, sectionCycles, variationName, variationsOf, walkTo } from '../../tech';
import { exampleTickAt } from '../../track';
import { type FakeFrame, FakeHost } from '../fakeHost';
import { engineFor, reliesOnItemStats } from '../testEngine';

/**
 * Plays a Tech in the test host as a scripted learner and writes down, tick by tick, what the learner
 * is shown. Everything shown comes from what the app renders from: the session's view, the strip's
 * own component and model, the step-mark and pointer models and the overhead speech timing. Nothing
 * here decides what a lesson teaches; it only reads.
 */

/**
 * - `watch`: the demonstration, start to end.
 * - `guided-perfect`: the example's inputs, each decision answered on its hold, the supporting ones made too.
 * - `guided-bad`: as perfect, but one wrong input first on every hold.
 * - `guided-holds-only`: exactly what each hold asks and nothing else: no supporting input is ever made.
 * - `drill-perfect`: the example's inputs at their offsets, through to Results.
 * - `drill-miss`: as perfect, doing nothing at one decision (the first whose omission is a miss).
 */
export type Persona = 'watch' | 'guided-perfect' | 'guided-bad' | 'guided-holds-only' | 'drill-perfect' | 'drill-miss';

export const PERSONAS: readonly Persona[] = [
  'watch',
  'guided-perfect',
  'guided-bad',
  'guided-holds-only',
  'drill-perfect',
  'drill-miss',
];

/** One line of a transcript: a committed tick, or one thing the learner did while the fight was held. */
export interface Row {
  readonly kind: 'tick' | 'action' | 'state';
  readonly tick: number | null;
  readonly phase: string;
  /** The track label and the offset in the cycle ("Loop 1 +12/70"). */
  readonly cycle: string;
  /** What the scripted learner did before this row. */
  readonly learner: string;
  /** What the fight itself showed on this tick: its events, briefly. */
  readonly fight: string;
  /** Where the player stands, what they pray and what they attack. */
  readonly player: string;
  /** The rail's own text as `TrainingStrip` renders it. */
  readonly rail: string;
  /** `stripMessage(view)`: the cue line's model, whether or not the rail renders it. */
  readonly cue: { readonly tone: string; readonly lead: string | null; readonly text: string };
  /** The rhythm bar's cell for this tick, when the bar shows. */
  readonly bar: string;
  /** The line over the demonstrator's (Watch) or the ghost's head. */
  readonly overhead: string | null;
  /** Step markers drawn on this tick. */
  readonly marks: readonly { readonly tile: Tile; readonly arrow: boolean }[];
  /** Whether Watch's pointer is on screen, and what it presses during this tick. */
  readonly pointer: { readonly shown: boolean; readonly presses: readonly string[] };
  readonly held: {
    readonly prompt: string;
    readonly steps: readonly string[];
    readonly wrong: string | null;
    /** The hold's tip (`HoldView.tip`): in the view, for a designer to place. */
    readonly tip: string | null;
  } | null;
  /** The note's text when the rail renders it (`noteLine`). */
  readonly noteShown: string | null;
  /** `missLine(view)`: a Drill's miss as it happens. A view model; the rail does not draw it yet. */
  readonly missModel: string | null;
  /** `skipLine(view)`: why Guided did not hold a decision. A view model; the rail does not draw it yet. */
  readonly skipModel: string | null;
  /** Everything else the view carries on this row, rendered or not. */
  readonly notes: readonly string[];
}

/** One decision of the example as the learner met it on its tell. */
export interface DecisionSeen {
  readonly sectionId: string;
  readonly cycle: number;
  readonly offset: number;
  readonly tellTick: number;
  /** The example's prompt. */
  readonly prompt: string;
  readonly family: string;
  readonly input: AuthoredInput;
  /** The row of its tell. */
  readonly row: Row;
  /** Guided: the reason the binding gave for not holding it, when it did not. */
  readonly skipped: { readonly kind: string; readonly reason: string } | null;
  /** Guided: the explanations of the wrong answers made on its hold. */
  readonly refusals: string[];
  /** Whether the scripted learner made the input (a hold answered, or the click made live). */
  made: boolean;
  /** Guided: the later tick it was held on, when it waited for its moment in the learner's fight. */
  heldLater: number | null;
}

export interface ResultText {
  readonly receipt: ResultReceipt;
  /** The Results page as rendered, collapsed, line by line. */
  readonly lines: readonly string[];
  /** What its Details disclosure adds. */
  readonly details: readonly string[];
  readonly reviewMiss: boolean;
}

export interface Run {
  readonly lessonId: string;
  readonly title: string;
  readonly world: string | null;
  readonly persona: Persona;
  readonly itemStats: boolean;
  readonly rows: readonly Row[];
  readonly decisions: readonly DecisionSeen[];
  /** The example's supporting inputs met, by what they are. */
  readonly supporting: readonly { readonly offset: number; readonly sectionId: string; readonly what: string }[];
  readonly results: readonly ResultText[];
  readonly problems: readonly string[];
  /** For `drill-miss`: which decision was left out. */
  readonly skippedDecision: string | null;
  /** Watch: each decision's line over the demonstrator's head, said or not (`PointerCue.spoken`), in example ticks. */
  readonly narration: readonly Narrated[];
}

/** One decision's line: what it would say, whether the lesson it builds on already has it, and when it is said. */
export interface Narrated {
  readonly tellTick: number;
  readonly prompt: string;
  readonly say: string | null;
  readonly inherited: boolean;
  readonly spoken: { readonly tick: number; readonly ticks: number } | null;
}

const PRAYER_NAMES: Partial<Record<PrayerType, string>> = {
  [PrayerType.ProtectMagic]: 'Protect from Magic',
  [PrayerType.ProtectRange]: 'Protect from Missiles',
  [PrayerType.ProtectMelee]: 'Protect from Melee',
};

function tileText(tile: readonly number[]): string {
  return `[${tile[0]},${tile[1]}]`;
}

export function describeInput(input: AuthoredInput): string {
  if (input.kind === 'walk') return `click tile ${tileText(input.to)}${input.ctrl ? ' (Ctrl)' : ''}`;
  if (input.kind === 'spawned') return `${input.action.type} ${input.target.spawned} #${input.target.index + 1}`;
  const { action } = input;
  switch (action.type) {
    case 'protectionPrayer':
      return action.prayer === null ? 'protection off' : `prayer ${PRAYER_NAMES[action.prayer] ?? action.prayer}`;
    case 'attackTarget':
      return `attack ${action.targetId ?? 'nothing'}`;
    case 'castMarkOfDarkness':
      return 'cast Mark of Darkness';
    case 'castDeathCharge':
      return 'cast Death Charge';
    default:
      return action.type;
  }
}

/** What kind of control an input is: the decision's family in the summary. */
export function familyOf(input: AuthoredInput): string {
  if (input.kind === 'walk') return 'ground click';
  if (input.kind === 'spawned') return 'NPC click';
  switch (input.action.type) {
    case 'protectionPrayer':
    case 'offensivePrayer':
    case 'independentPrayer':
    case 'quickPrayerToggle':
      return 'prayer';
    case 'attackTarget':
    case 'npcInteraction':
      return 'NPC click';
    case 'manualCast':
    case 'castMarkOfDarkness':
    case 'castDeathCharge':
    case 'castThrall':
      return 'spell';
    default:
      return input.action.type;
  }
}

function describeTarget(target: PointerTarget): string {
  switch (target.kind) {
    case 'tile':
      return `tile ${tileText(target.tile)}`;
    case 'npc':
      return `NPC ${target.actorId}`;
    case 'prayer':
      return `prayer icon ${PRAYER_NAMES[target.prayer] ?? target.prayer}`;
    case 'spell':
      return `spell ${target.spell}`;
    case 'panel-tab':
      return `the ${target.panel} tab`;
    case 'none':
      return 'nothing (no control)';
    default:
      return target.kind;
  }
}

const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
};

function decode(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

/**
 * Removes markup tags in one pass: everything from a `<` to the next `>` is dropped, and so is every bracket. Static
 * markup escapes `<` and `>` in text as entities, so no text is lost, and a single scan leaves no tag behind for a
 * second one to find.
 */
function stripTags(html: string): string {
  let text = '';
  let inTag = false;
  for (const char of html) {
    if (char === '<') inTag = true;
    else if (char === '>') inTag = false;
    else if (!inTag) text += char;
  }
  return text;
}

/** Static markup as its text, one entry per block element. */
function textBlocks(html: string): string[] {
  return decode(
    stripTags(
      html
        .replace(/<svg[\s\S]*?<\/svg>/g, '')
        .replace(/<button[^>]*>([\s\S]*?)<\/button>/g, (_, inner: string) => {
          const label = stripTags(inner).trim();
          return label === '' ? '' : `\n[${label}]\n`;
        })
        .replace(/<\/?(h2|h3|h4|p|div|small|section|header|pre)[^>]*>/g, '\n'),
    ),
  )
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '');
}

function between(html: string, open: RegExp, close: string): string {
  const start = html.search(open);
  if (start < 0) return '';
  const end = html.indexOf(close, start);
  return end < 0 ? html.slice(start) : html.slice(start, end);
}

/** Brief, generic words for a tick's events: what the fight showed. */
function fightText(events: readonly GameEvent[]): string {
  const seen: string[] = [];
  for (const event of events) {
    const fields = event as unknown as Record<string, unknown>;
    let text: string | null = null;
    switch (event.type) {
      case 'attack_started':
        text = `${fields.sourceId} starts ${fields.attackKind} on ${fields.targetId}`;
        break;
      case 'hit_applied':
        text = `hit on ${fields.targetId}: ${fields.damage}${fields.prayedCorrectly === true ? ' (prayed)' : fields.prayedCorrectly === false ? ' (not prayed)' : ''}`;
        break;
      case 'actor_died':
        text = `${fields.actorId} dies`;
        break;
      case 'movement':
      case 'prayer_changed':
      case 'overhead_text':
      case 'player_graphic_applied':
      case 'item_equipped':
      case 'item_consumed':
        break;
      default:
        text = event.type;
    }
    if (text !== null && !seen.includes(text)) seen.push(text);
  }
  return seen.join('; ');
}

class Stage {
  readonly host: FakeHost;
  readonly session: TrainingSession<FakeFrame>;
  readonly world: Tech;
  readonly rows: Row[] = [];
  readonly decisions: DecisionSeen[] = [];
  readonly supporting: { offset: number; sectionId: string; what: string }[] = [];
  readonly problems: string[] = [];
  private spawns: Record<string, string[]> = {};
  private spawnKey: string | null = null;
  private events: readonly GameEvent[] = [];
  private receiptsSeen = 0;
  private lastVerdict: TrainingSessionView['lastVerdict'] = null;
  private lastMissKey: string | null = null;
  private lastSkipKey: string | null = null;
  private readonly seenDecisions = new Set<string>();

  constructor(
    readonly lesson: Tech,
    readonly worldIndex: number,
    mode: 'solo' | 'guided' | 'watch',
    itemStats: ObjTypeLoader | null,
  ) {
    this.world = variationsOf(lesson)[worldIndex];
    this.host = new FakeHost(engineFor(lesson, itemStats));
    this.session = new TrainingSession<FakeFrame>(lesson, this.host, mode, {
      pickVariation: () => worldIndex,
      // As the app starts it: with the lesson it builds on, from the catalog.
      builtOn: TECHS.find((candidate) => candidate.id === lesson.buildsOn) ?? null,
    });
    // After the session's own listener: its view already shows this tick.
    this.host.subscribe((event) => {
      if (event.type !== 'tick') return;
      this.events = [...event.sample.events];
      const cycle = this.view().cycle;
      const key = cycle === null ? null : `${cycle.sectionId}:${cycle.number}`;
      if (key !== this.spawnKey) {
        this.spawnKey = key;
        this.spawns = {};
      }
      for (const [kind, spawn] of Object.entries(this.world.spawns ?? {})) {
        const ids = spawn.spawnedIn(event.sample);
        if (ids.length > 0) this.spawns[kind] = [...(this.spawns[kind] ?? []), ...ids];
      }
    });
  }

  view(): TrainingSessionView {
    return this.session.getSnapshot();
  }

  /** The session as the strip's components take it. */
  private get controls(): TrainingControls {
    return this.session as unknown as TrainingControls;
  }

  example(sectionId: string): readonly OffsetInput[] {
    if (sectionId === 'entry') return this.world.entry?.example ?? [];
    return this.world.sections.find((section) => section.id === sectionId)?.example ?? [];
  }

  resolve(input: AuthoredInput): TakeInput | null {
    return resolveInput(input, this.spawns);
  }

  /** The example's inputs that land before the next tick of the open cycle. */
  due(): readonly OffsetInput[] {
    const cycle = this.view().cycle;
    if (cycle === null) return [];
    return this.example(cycle.sectionId).filter((input) => input.beforeOffset === cycle.offset + 1);
  }

  capture(kind: Row['kind'], learner = ''): Row {
    const view = this.view();
    const track = this.session.getExampleTrack();
    const tick = view.tick;
    const state = this.host.engine.getState();
    const [x, y] = state.playerPosition;

    const strip = renderToStaticMarkup(
      createElement(TrainingStrip, { view, controls: this.controls, onLessons: () => {} }),
    );
    const rail = textBlocks(between(strip, /<header class="ts-identity"/, '</header>')).join(' ¦ ');
    const message = stripMessage(view);

    let overhead: string | null = null;
    if (track !== null && tick !== null) {
      if (view.mode === 'watch') {
        const speech = demonstratorSpeech(track, true);
        overhead = speech === null ? null : speechLineAt(speech.lines, tick + speech.tickOffset);
      } else if (track.ghost && track.comparable) {
        const line = speechLineAt(promptSpeech(track.cues), exampleTickAt(track, tick));
        overhead = line === null ? null : `(ghost) ${line}`;
      }
    }

    const drawing =
      tick === null
        ? { tiles: [], arrows: [] }
        : stepMarkDrawing(stepMarksInput(view.stepMarks) ?? { marks: [] }, tick, [x, y]);
    const marks = drawing.tiles.map(({ tile }) => ({
      tile: [tile[0], tile[1]] as Tile,
      arrow: drawing.arrows.some((arrow) => arrow[0] === tile[0] && arrow[1] === tile[1]),
    }));

    let pointer: Row['pointer'] = { shown: false, presses: [] };
    if (track !== null && tick !== null && track.pointer && track.comparable) {
      const schedule = pointerSchedule(track.cues);
      const frame = pointerFrameAt({
        track,
        tickTime: tick + 0.5,
        schedule,
        resolve: () => ({ x: 400, y: 300 }),
        viewport: { width: 800, height: 600 },
        clicksTab: () => true,
      });
      const exampleTick = exampleTickAt(track, tick);
      pointer = {
        shown: frame.placement !== 'hidden',
        presses: schedule
          .filter((step) => Math.floor(step.pressAt) === exampleTick)
          .map((step) =>
            step.tab === null ? describeTarget(step.target) : `${describeTarget(step.target)} (if it is not open)`,
          ),
      };
    }

    const hold = view.phase === 'holding' ? (view.guided?.hold ?? null) : null;
    const notes: string[] = [];
    const shownNote = noteLine(view);
    if (view.note !== null && shownNote === null)
      notes.push(`note not rendered (${view.note.kind}): ${view.note.text}`);
    const skipped = view.guided?.skipped ?? null;
    const miss = missLine(view);
    const skip = skipLine(view);
    const missText = miss === null ? null : `${miss.lead} ${miss.text}`;
    const skipText = skip === null ? null : `${skip.lead} ${skip.text}`;
    if (missText !== null && miss?.flashKey !== this.lastMissKey) {
      const tip = view.missed?.tip ?? null;
      notes.push(
        `miss line (model, not on the rail yet): ${missText}${tip === null ? '' : ` [tip, in the view: ${tip}]`}`,
      );
    }
    this.lastMissKey = miss?.flashKey ?? null;
    if (skipText !== null && skip?.flashKey !== this.lastSkipKey) {
      notes.push(`skip line (model, not on the rail yet): ${skipText} [for: ${skipped?.prompt ?? ''}]`);
    }
    this.lastSkipKey = skip?.flashKey ?? null;
    if (view.outOfSync !== null) notes.push(`example out of step: ${view.outOfSync.reason}`);
    if (view.lastVerdict !== null && view.lastVerdict !== this.lastVerdict) {
      const verdict = view.lastVerdict;
      const where = verdict.sectionId === null ? 'attempt' : `${verdict.sectionId} ${verdict.cycle}`;
      notes.push(
        verdict.passed
          ? `verdict (view only): ${where} clean`
          : `verdict (view only): ${where} missed: ${verdict.evidence}: ${verdict.reason}`,
      );
    }
    this.lastVerdict = view.lastVerdict;
    if (view.ending !== null) notes.push(`ending: ${view.ending}`);
    for (const receipt of view.receipts.slice(this.receiptsSeen)) {
      notes.push(`Results key now: ${receipt.outcome ?? 'ending'} (receipt ${receipt.id})`);
    }
    this.receiptsSeen = view.receipts.length;
    if (view.error !== null) notes.push(`error: ${view.error.message} (${view.error.detail})`);
    if (view.assisted) notes.push('assisted');

    const cycle = view.cycle;
    const label = trackLabel(view);
    const beatNow =
      cycle !== null && view.help.rhythmBar && showsTrack(view)
        ? cycle.beats.some((beat) => beat.offset === cycle.offset + 1)
          ? 'beat now'
          : 'bar'
        : '';

    const row: Row = {
      kind,
      tick,
      phase: `${view.mode}/${view.phase}`,
      cycle:
        cycle === null ? (label?.text ?? '') : `${label?.text ?? cycle.sectionId} +${cycle.offset}/${cycle.length}`,
      learner,
      fight: kind === 'tick' ? fightText(this.events) : '',
      player: `${tileText([x, y])}${state.activePrayer === null ? '' : ` ${PRAYER_NAMES[state.activePrayer] ?? state.activePrayer}`}${state.attackTarget === null ? '' : ` →${state.attackTarget}`}`,
      rail,
      cue: { tone: message.tone, lead: message.lead, text: message.text },
      bar: beatNow,
      overhead,
      marks,
      pointer,
      held:
        hold === null
          ? null
          : {
              prompt: hold.prompt,
              steps: hold.steps.map((step) => `${step.done ? '✓' : '·'} ${step.text}`),
              wrong: hold.wrong,
              tip: hold.tip ?? null,
            },
      noteShown: shownNote === null ? null : shownNote.text,
      missModel: missText,
      skipModel: skipText,
      notes,
    };
    this.rows.push(row);

    // Each decision whose tell this tick shows, once.
    if (kind === 'tick' && cycle !== null && tick !== null) {
      this.due().forEach((input, index) => {
        const key = `${cycle.sectionId}:${cycle.number}:${input.beforeOffset}:${index}`;
        if (this.seenDecisions.has(key)) return;
        this.seenDecisions.add(key);
        if (input.decision === undefined) {
          this.supporting.push({
            offset: input.beforeOffset,
            sectionId: cycle.sectionId,
            what: describeInput(input.input),
          });
          return;
        }
        const declined =
          skipped !== null && skipped.tick === tick && skipped.prompt.includes(input.decision) ? skipped : null;
        this.decisions.push({
          sectionId: cycle.sectionId,
          cycle: cycle.number,
          offset: input.beforeOffset,
          tellTick: tick,
          prompt: input.decision,
          family: familyOf(input.input),
          input: input.input,
          row,
          skipped: declined === null ? null : { kind: declined.kind, reason: declined.reason },
          refusals: [],
          made: false,
          heldLater: null,
        });
      });
    }
    return row;
  }

  decisionAt(sectionId: string, cycle: number, offset: number, prompt: string): DecisionSeen | undefined {
    return this.decisions.find(
      (seen) =>
        seen.sectionId === sectionId && seen.cycle === cycle && seen.offset === offset && seen.prompt === prompt,
    );
  }

  results(): ResultText[] {
    const view = this.view();
    return view.receipts.map((receipt) => {
      const html = renderToStaticMarkup(
        createElement(Results, { receipt, view, controls: this.controls, select: () => {}, close: () => {} }),
      );
      const lines = textBlocks(html);
      const models = receipt.reports.map((report) =>
        reportModel(report, view.stats.unit, receipt.reports.length > 1, view.sectionNames),
      );
      // As Results computes them for its Details disclosure.
      const reasons = [
        ...new Set([
          ...receipt.slips.map((slip) => slip.reason),
          ...models.flatMap((model) => model.slips.flatMap((slip) => slip.reasons)),
        ]),
      ].filter((text) => text !== receipt.reason);
      const details = [
        ...(receipt.ending !== null && receipt.reason !== null ? [receipt.reason] : []),
        ...models.flatMap((model) => model.clean.map((name) => `${model.lead}: ${name}: None`)),
        ...reasons,
      ];
      return {
        receipt,
        lines,
        details,
        reviewMiss: receipt.outcome === 'miss' && view.reviewableReceipt === receipt.id,
      };
    });
  }

  finish(persona: Persona, skippedDecision: string | null, itemStats: boolean): Run {
    const run: Run = {
      lessonId: this.lesson.id,
      title: this.lesson.title,
      world: variationName(this.world),
      persona,
      itemStats,
      rows: this.rows,
      decisions: this.decisions,
      supporting: this.supporting,
      results: this.results(),
      problems: this.problems,
      skippedDecision,
      narration:
        persona !== 'watch'
          ? []
          : (this.session.getExampleTrack()?.cues ?? []).flatMap((cue) =>
              cue.prompt === null
                ? []
                : [
                    {
                      tellTick: cue.tellTick,
                      prompt: cue.prompt,
                      say: cue.say ?? null,
                      inherited: cue.inherited === true,
                      spoken: cue.spoken ?? null,
                    },
                  ],
            ),
    };
    this.session.exit();
    return run;
  }
}

const OTHER_PROTECTION: Partial<Record<PrayerType, PrayerType>> = {
  [PrayerType.ProtectMagic]: PrayerType.ProtectRange,
  [PrayerType.ProtectRange]: PrayerType.ProtectMagic,
  [PrayerType.ProtectMelee]: PrayerType.ProtectMagic,
};

/** A wrong answer of the same kind as `expected`: what a learner who misread the moment would press. */
function wrongInputFor(expected: TakeInput, stage: Stage): TakeInput {
  const state = stage.host.engine.getState();
  if (expected.kind === 'walk') return walkTo([state.playerPosition[0], state.playerPosition[1]]);
  const { action } = expected;
  switch (action.type) {
    case 'protectionPrayer':
      return {
        kind: 'action',
        action: {
          type: 'protectionPrayer',
          prayer: (action.prayer === null ? undefined : OTHER_PROTECTION[action.prayer]) ?? PrayerType.ProtectMagic,
        },
      };
    case 'attackTarget':
    case 'npcInteraction':
    case 'manualCast': {
      const target = state.npcs.find((npc) => npc.id === action.targetId);
      const other = state.npcs.find(
        (npc) => npc.alive && npc.id !== action.targetId && npc.archetypeId !== target?.archetypeId,
      );
      if (other !== undefined) return { kind: 'action', action: { type: 'attackTarget', targetId: other.id } };
      return { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectMelee } };
    }
    case 'castDeathCharge':
      return { kind: 'action', action: { type: 'castMarkOfDarkness' } };
    case 'castMarkOfDarkness':
    case 'castThrall':
      return { kind: 'action', action: { type: 'castDeathCharge' } };
    default:
      return { kind: 'action', action: { type: 'runToggle' } };
  }
}

/** Ticks a run may take past its attempt's own bound before the driver gives up on it. */
const SLACK_TICKS = 40;
/** Loops of open-ended practice a `guided-holds-only` learner is followed for when nothing ends the run. */
const HOLDS_ONLY_TICKS = 260;

export async function playWatch(lesson: Tech, worldIndex: number, itemStats: ObjTypeLoader | null): Promise<Run> {
  const stage = new Stage(lesson, worldIndex, 'watch', itemStats);
  await stage.host.settle();
  for (let shown = 0; shown < worldIndex; shown++) {
    stage.session.watch();
    await stage.host.settle();
  }
  stage.capture('state', 'opens Watch');
  const limit = attemptTickBound(stage.world) + SLACK_TICKS;
  for (let ran = 0; ran < limit && stage.host.tick(); ran++) stage.capture('tick');
  if (stage.view().transport?.ended !== true) {
    stage.problems.push(`the demonstration had not ended after ${limit} ticks (phase ${stage.view().phase})`);
  }
  // Every decision of the demonstration was made by the demonstrator.
  for (const seen of stage.decisions) seen.made = true;
  return stage.finish('watch', null, itemStats !== null);
}

interface LiveOptions {
  /** `drill-miss`: the 0-based decision, in the order met, at which the learner does nothing. */
  readonly skip?: number;
}

export async function playLive(
  lesson: Tech,
  worldIndex: number,
  persona: Exclude<Persona, 'watch'>,
  itemStats: ObjTypeLoader | null,
  options: LiveOptions = {},
): Promise<Run> {
  const guided = persona.startsWith('guided');
  const stage = new Stage(lesson, worldIndex, guided ? 'guided' : 'solo', itemStats);
  const { host, session, world } = stage;
  const last = world.sections[world.sections.length - 1];
  const openEnded = practicesOpenEnded(world);
  await host.settle();
  stage.capture('state', guided ? 'opens Guided' : 'opens Drill');
  let skippedDecision: string | null = null;
  if (stage.view().phase !== 'ready') {
    stage.problems.push(`not ready to start: phase ${stage.view().phase}`);
    return stage.finish(persona, skippedDecision, itemStats !== null);
  }
  session.start();
  stage.capture('state', 'presses Start');

  const authoredEnd = (): boolean => {
    const view = stage.view();
    if (view.phase === 'error' || view.phase === 'verdict') return true;
    if (guided) {
      if (view.guided?.state === 'done') return true;
      return openEnded && view.cycle?.sectionId === last.id && view.cycle.number > sectionCycles(last);
    }
    return (
      openEnded &&
      view.receipts.some((receipt) => receipt.sectionId === last.id && (receipt.cycle ?? 0) >= sectionCycles(last))
    );
  };

  const limit =
    persona === 'guided-holds-only'
      ? Math.min(attemptTickBound(world) + SLACK_TICKS, HOLDS_ONLY_TICKS)
      : attemptTickBound(world) + phaseSlack(world) + SLACK_TICKS;
  let decisionOrdinal = 0;
  let ticks = 0;
  while (!authoredEnd()) {
    if (ticks >= limit) {
      stage.problems.push(`stopped after ${limit} ticks with the run still going (phase ${stage.view().phase})`);
      break;
    }
    const made: string[] = [];
    if (stage.view().phase === 'holding') {
      answerHold(stage, persona);
      if (stage.view().phase === 'holding') {
        stage.problems.push(
          `the hold on tick ${stage.view().tick} was never answered: ${stage.view().guided?.hold?.prompt}`,
        );
        break;
      }
    } else {
      const view = stage.view();
      const cycle = view.cycle;
      for (const input of stage.due()) {
        if (persona === 'guided-holds-only') continue;
        if (input.decision !== undefined && cycle !== null) {
          const seen = stage.decisionAt(cycle.sectionId, cycle.number, input.beforeOffset, input.decision);
          if (persona === 'drill-miss' && decisionOrdinal++ === options.skip) {
            skippedDecision = `${cycle.sectionId} ${cycle.number}, offset ${input.beforeOffset}: "${input.decision}" (${describeInput(input.input)})`;
            made.push(`DOES NOTHING at "${input.decision}"`);
            continue;
          }
          // A decision Guided did not hold for because it is already done needs no click.
          if (seen?.skipped?.kind === 'satisfied') continue;
          if (seen !== undefined) seen.made = true;
        }
        const resolved = stage.resolve(input.input);
        if (resolved === null) {
          stage.problems.push(`tick ${view.tick}: the fight had not produced ${describeInput(input.input)}`);
          continue;
        }
        host.learner(resolved);
        made.push(describeInput(resolved));
      }
    }
    if (!host.tick()) {
      stage.problems.push(`the clock stopped at tick ${stage.view().tick} (phase ${stage.view().phase})`);
      break;
    }
    ticks += 1;
    stage.capture('tick', made.join('; '));
  }

  // What follows the end: the verdict's delay, then whatever the session sets up.
  const ended = stage.view().phase;
  if (ended === 'verdict' || stage.view().guided?.state === 'done') {
    host.elapse(REARM_DELAY_MS);
    await host.settle();
    stage.capture('state', `${REARM_DELAY_MS} ms later`);
  }
  return stage.finish(persona, skippedDecision, itemStats !== null);
}

/** A section that repeats until a signal runs to that signal's bound, which `attemptTickBound` already counts. */
function phaseSlack(world: Tech): number {
  // Open-ended practice needs one more start to settle its last authored loop.
  const last = world.sections[world.sections.length - 1];
  return practicesOpenEnded(world) ? last.goal.within : 0;
}

/** Answers the hold as the persona does: each input of the held beat, in the example's order. */
function answerHold(stage: Stage, persona: Exclude<Persona, 'watch'>): void {
  const { host } = stage;
  const hold = stage.view().guided?.hold;
  if (hold === null || hold === undefined) return;
  const done = () => stage.view().guided?.hold?.steps.filter((step) => step.done).length ?? 0;
  const example = stage.example(hold.sectionId);
  const here = example.filter((each) => each.beforeOffset === hold.offset);
  // A decision that waited for its moment in this fight is held on a later tell than the example's.
  const waited = hold.steps.flatMap((step) => {
    if (here.some((input) => input.decision === step.text)) return [];
    const earlier = example.filter((input) => input.decision === step.text && input.beforeOffset < hold.offset).at(-1);
    return earlier === undefined ? [] : [earlier];
  });
  for (const input of [...waited, ...here]) {
    const holding = stage.view().phase === 'holding';
    const resolved = stage.resolve(input.input);
    if (input.decision === undefined) {
      // A supporting input on the same tick: the learner's to make, never asked for.
      if (persona === 'guided-holds-only' || resolved === null) continue;
      host.learner(resolved);
      stage.capture('action', `${describeInput(resolved)} (supporting)`);
      continue;
    }
    const seen = stage.decisionAt(hold.sectionId, hold.cycle, input.beforeOffset, input.decision);
    if (seen !== undefined && input.beforeOffset !== hold.offset) seen.heldLater = hold.tick;
    // The part of the beat the binding declined is not asked for.
    if (seen?.skipped != null) continue;
    if (!holding) continue;
    if (resolved === null) {
      stage.problems.push(`tick ${hold.tick}: the fight had not produced ${describeInput(input.input)}`);
      continue;
    }
    if (persona === 'guided-bad') {
      const wrong = wrongInputFor(resolved, stage);
      host.learner(wrong);
      const explanation = stage.view().guided?.hold?.wrong ?? null;
      if (stage.view().phase !== 'holding' || explanation === null) {
        stage.capture('action', `WRONG ON PURPOSE: ${describeInput(wrong)}, and it was taken`);
        stage.problems.push(`tick ${hold.tick}: the deliberately wrong answer (${describeInput(wrong)}) was taken`);
        if (seen !== undefined) seen.made = true;
        if (stage.view().phase !== 'holding') return;
        continue;
      }
      seen?.refusals.push(explanation);
      stage.capture('action', `WRONG ON PURPOSE: ${describeInput(wrong)}`);
    }
    const before = done();
    const answered = () => stage.view().phase !== 'holding' || done() > before;
    host.learner(resolved);
    if (!answered() && resolved.kind === 'walk') {
      // The example's own click does not answer from here: the learner takes the marked tile.
      const refused = stage.view().guided?.hold?.wrong ?? '';
      stage.capture('action', `${describeInput(resolved)}, refused: ${refused}`);
      const mark = stage.view().stepMarks?.[0];
      if (mark !== undefined) host.learner(walkTo(mark.step));
      stage.capture(
        'action',
        mark === undefined ? 'no marked tile to take' : `click the marked tile ${tileText(mark.step)}`,
      );
    } else if (!answered() && prayerNamed(stage.view().guided?.hold?.steps[done()]?.text ?? '') !== null) {
      // The hold asks for another prayer than the example's: the learner reads it and presses that one.
      const refused = stage.view().guided?.hold?.wrong ?? '';
      stage.capture('action', `${describeInput(resolved)}, refused: ${refused}`);
      const asked = prayerNamed(stage.view().guided?.hold?.steps[done()]?.text ?? '')!;
      host.learner(asked);
      stage.capture('action', `${describeInput(asked)} (as the hold asks)`);
    } else {
      stage.capture('action', describeInput(resolved));
    }
    if (answered() && seen !== undefined) seen.made = true;
  }
  // A ground click the learner's own fight asks for where the example marks none (a Shadow Crash set
  // the example's earlier step had cleared, a step back before a wave): the marked tile.
  const due = stage.view().stepMarks?.[0];
  if (stage.view().phase === 'holding' && due !== undefined) {
    host.learner(walkTo(due.step));
    stage.capture(
      'action',
      `click the marked tile ${tileText(due.step)} (asked of this fight; the example makes no input here)`,
    );
  }
}

/** The protection prayer a hold's instruction names, as the input that turns it on. */
function prayerNamed(text: string): TakeInput | null {
  for (const [prayer, name] of Object.entries(PRAYER_NAMES)) {
    if (name !== undefined && text.includes(name)) {
      return { kind: 'action', action: { type: 'protectionPrayer', prayer: prayer as PrayerType } };
    }
  }
  return null;
}

/** The run in which the learner does nothing at one decision and misses: the first such decision. */
export async function playDrillMiss(lesson: Tech, worldIndex: number, itemStats: ObjTypeLoader | null): Promise<Run> {
  const tries = 12;
  let run: Run | null = null;
  for (let skip = 0; skip < tries; skip++) {
    run = await playLive(lesson, worldIndex, 'drill-miss', itemStats, { skip });
    if (run.skippedDecision === null) break;
    if (run.results.some((result) => result.receipt.outcome === 'miss')) return run;
  }
  if (run === null) throw new Error('no run');
  return {
    ...run,
    problems: [...run.problems, `doing nothing at any one of the first ${tries} decisions was never a miss`],
  };
}

export function play(
  lesson: Tech,
  worldIndex: number,
  persona: Persona,
  itemStats: ObjTypeLoader | null,
): Promise<Run> {
  if (persona === 'watch') return playWatch(lesson, worldIndex, itemStats);
  if (persona === 'drill-miss') return playDrillMiss(lesson, worldIndex, itemStats);
  return playLive(lesson, worldIndex, persona, itemStats);
}

/** The example's own verdict from a quiet pre-roll on an engine with the game's item stats, or without. */
export function exampleVerdict(world: Tech, itemStats: ObjTypeLoader | null): Verdict | { readonly threw: string } {
  try {
    return performTake(engineFor(world, itemStats), world, exampleTake(world)).verdict;
  } catch (error) {
    return { threw: error instanceof Error ? error.message : String(error) };
  }
}

export { reliesOnItemStats };
