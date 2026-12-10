import { rearmDelayMs } from '../../training/session';
import {
  type AuthoredTake,
  type AuthoringView,
  type BeatView,
  type CycleReportView,
  type CycleView,
  fakeTrainingView,
  type RecentResult,
  type ResultReceipt,
  type TrainingSessionView,
} from '../../training/sessionView';

/**
 * The training strip's states as fake session views, for `?trainingStrip=<name>`
 * (TrainingStripPreview). A strip only shows deep in a drill on the real fight, which the harness
 * must not drive (AGENTS.md, browser reach limit), so these name every face the strip has: a one-off
 * decision, an open-ended cycle with and without an entry, Guided's hold and its other states, an
 * assisted drill, the example out of step, Watch, Review and the error.
 *
 * The copy is the Yama Techs' own (`src/training/content/yama/`), so lengths are realistic.
 */

const DECISION = {
  techId: 'yama-prayer-switch',
  title: 'Switch prayers on the tell',
  summary: 'Yama starts a ranged attack: switch to Protect from Missiles before it lands.',
} as const;

const DECISION_BEATS: readonly BeatView[] = [{ offset: 1, prompt: 'Ranged tell: switch to Protect from Missiles.' }];

const CYCLE = {
  techId: 'yama-wave-lane',
  title: 'Hold the wave lane',
  summary: 'When a wave is four tiles ahead, run to the next marker and let it pass beneath you.',
} as const;

const CYCLE_BEATS: readonly BeatView[] = [
  { offset: 1, prompt: 'Wave four tiles ahead: run to the first marker.' },
  { offset: 14, prompt: 'Next wave: run to the second marker.' },
  { offset: 20, prompt: 'Last wave: run to the third marker.' },
];

const MISS_REASON = "Yama's shadow attack hit you with no protection prayer on.";
const WAVE_MISS_REASON = 'A shadow wave hit you. At two tiles away it is too late.';

/** `+` a pass, `-` a miss; `p` and `m` the same played with the ghost (assisted). */
function results(pattern: string): RecentResult[] {
  return [...pattern].map((mark, index) =>
    mark === 'p' || mark === 'm'
      ? { id: index + 1, passed: mark === 'p', assisted: true as const }
      : { id: index + 1, passed: mark === '+' },
  );
}

function decisionCycle(offset: number, decided = false): CycleView {
  return { sectionId: 'switch', number: 1, offset, length: 7, beats: DECISION_BEATS, repeating: false, decided };
}

function laneCycle(number: number, offset: number, decided = false): CycleView {
  return { sectionId: 'cross-and-return', number, offset, length: 70, beats: CYCLE_BEATS, repeating: true, decided };
}

const DECISION_STATS = { unit: 'attempt', attempts: 14, cleanPasses: 11 } as const;
const CYCLE_STATS = { unit: 'cycle', attempts: 23, cleanPasses: 17 } as const;
const WATCH_ACTIONS = {
  start: false,
  restart: false,
  solo: true,
  guided: true,
  watch: true,
  review: true,
  exit: true,
} as const;
const LIVE_ACTIONS = {
  start: false,
  restart: true,
  solo: true,
  guided: true,
  watch: true,
  review: true,
  exit: true,
} as const;

const WRONG_PRAYER = 'Not that prayer. Ranged tell: switch to Protect from Missiles.';

const OUT_OF_STEP = 'Yama aimed this wave at your tile, so the example is playing a different fight.';

const HOLD = {
  sectionId: 'switch',
  cycle: 1,
  offset: 1,
  tick: 405,
  prompt: DECISION_BEATS[0].prompt,
  steps: [{ text: DECISION_BEATS[0].prompt, done: false }],
  wrong: null,
} as const;

/** A beat of two inputs: the prayer, then the step to the marker. */
const TWO_STEPS = [
  { text: 'Switch to Protect from Magic.', done: true },
  { text: 'Step to the second marker.', done: false },
] as const;

const GUIDED_LIVE = { mode: 'guided', phase: 'live', actions: LIVE_ACTIONS } as const;

/*
 * Authoring (development builds): the wave lane's take as `authorTake` (src/training/authoring.ts)
 * writes it and reports on it, with the Tech's real section, tiles and offsets.
 */
const SNIPPET_HEAD = [
  "// The take recorded for yama-wave-lane. Mark each decision: decision('prompt', beforeOffset(...)).",
  "// section 'cross-and-return'",
  'example: [',
];

function laneSnippet(...inputs: string[]): string {
  return [...SNIPPET_HEAD, ...inputs.map((input) => `  ${input},`), '],'].join('\n');
}

const LANE_TAKE = laneSnippet(
  'beforeOffset(1, walkTo([30, 38]))',
  'beforeOffset(14, walkTo([30, 36]))',
  'beforeOffset(20, walkTo([30, 34]))',
  'beforeOffset(38, walkTo([30, 40]))',
);

/** The learner drills' two fights (`content/yama/learnerPath.ts`). */
const PHASE_WORLDS = ['Yama opens with shadow', 'Yama opens with fire'] as const;

const NOTHING_REJECTED = { rejected: [], disagreements: [], firstDifference: null } as const;

export const AUTHORED_TAKES = {
  usable: {
    ...NOTHING_REJECTED,
    snippet: LANE_TAKE,
    usable: true,
    goal: { passed: true },
    report: ['Take for yama-wave-lane: usable.', 'It passes the goal.', 'Its frames match what was played.'],
  },
  goalFailed: {
    ...NOTHING_REJECTED,
    snippet: laneSnippet(
      'beforeOffset(1, walkTo([30, 38]))',
      'beforeOffset(16, walkTo([30, 36]))',
      'beforeOffset(20, walkTo([30, 34]))',
      'beforeOffset(38, walkTo([30, 40]))',
    ),
    usable: false,
    goal: { passed: false, tick: 233, reason: WAVE_MISS_REASON },
    firstDifference: { tick: 229, field: 'tile', take: '[30,38]', played: '[30,37]' },
    report: [
      'Take for yama-wave-lane: not usable.',
      `It fails the goal on tick 233: ${WAVE_MISS_REASON}`,
      'Its frames first differ from what was played on tick 229, in tile: take [30,38], played [30,37].',
    ],
  },
  rejected: {
    snippet: null,
    usable: false,
    rejected: [
      {
        tick: 196,
        type: 'walk',
        reason: 'made while no cycle was open: a take only holds inputs inside a cycle',
      },
      {
        tick: 241,
        type: 'debugTeleport',
        reason:
          "expected one of the player's own actions, got 'debugTeleport' (debug, reset and encounter commands are not inputs)",
      },
    ],
    disagreements: [],
    goal: null,
    firstDifference: null,
    report: [
      'No take for yama-wave-lane: 2 recorded input(s) cannot be part of one.',
      'Tick 196, walk: made while no cycle was open: a take only holds inputs inside a cycle.',
      "Tick 241, debugTeleport: expected one of the player's own actions, got 'debugTeleport' (debug, reset and encounter commands are not inputs).",
      'The recording was stopped before the attempt ended.',
    ],
  },
  disagreements: {
    snippet: LANE_TAKE,
    usable: true,
    rejected: [],
    disagreements: [
      {
        spanId: 'cross-and-return',
        cycle: 3,
        onlyFirst: ['beforeOffset(38, walkTo([30, 40]))'],
        onlyThis: ['beforeOffset(37, walkTo([30, 40]))', 'beforeOffset(39, protect(null))'],
        reordered: [],
      },
    ],
    goal: { passed: true },
    firstDifference: null,
    report: [
      'Take for yama-wave-lane: usable.',
      'It passes the goal.',
      'Its frames match what was played.',
      "section 'cross-and-return', cycle 3 was played differently from cycle 1 (the one taken). Only cycle 1: beforeOffset(38, walkTo([30, 40])). Only cycle 3: beforeOffset(37, walkTo([30, 40])), beforeOffset(39, protect(null)).",
    ],
  },
} as const satisfies Record<string, AuthoredTake>;

/** The wave lane prepared again after a recording, with the authoring state given. */
function authored(authoring: AuthoringView): TrainingSessionView {
  return fakeTrainingView({
    ...CYCLE,
    prompt: { text: CYCLE_BEATS[0].prompt, offset: 1, now: false },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    authoring,
  });
}

/*
 * A whole-phase drill: Yama's real 70-tick loop, judged on what the fight resolved, one hazard per
 * mechanic. Names, prompts and reasons are the Yama binding's (`content/yama/binding.ts`); the fourth
 * learner drill (the void flares) is assumed to add `void flare exploded` the same way.
 */
const PHASE = {
  techId: 'yama-mage-waves',
  title: 'Add shadow waves',
  summary:
    'Each cycle has three shadow waves. The first arrives with a Shadow Crash: skip the wave first, then step to the side of the fireballs.',
  // As the whole-phase drills name their sections: an opening that plays once, then the loop.
  sectionNames: { opening: { name: 'Opening', repeats: false }, loop: { name: 'Cycle', repeats: true } },
} as const;

const PHASE_ALL = { ...PHASE, techId: 'yama-mage-flares', title: 'Add void flares' } as const;

const PHASE_BEATS: readonly BeatView[] = [
  { offset: 4, prompt: 'Fire: Protect from Magic.' },
  { offset: 12, prompt: 'Wave: step into it.' },
  { offset: 15, prompt: 'Fireballs north–south: step east.' },
  { offset: 24, prompt: 'Shadow: Protect from Missiles.' },
  { offset: 37, prompt: 'Wave: step into it.' },
  { offset: 44, prompt: 'Fireballs east–west: step north.' },
  { offset: 52, prompt: 'Fire: Protect from Magic.' },
  { offset: 60, prompt: 'Wave: step into it.' },
];

function phaseLoop(number: number, offset: number, decided = false): CycleView {
  return { sectionId: 'loop', number, offset, length: 70, beats: PHASE_BEATS, repeating: true, decided };
}

const PHASE_STATS = { unit: 'cycle', attempts: 9, cleanPasses: 4 } as const;

const PHASE_REASONS = {
  'unprotected attack': "Yama's fire attack hit you through Protect from Missiles.",
  'Shadow Crash hit': 'A Shadow Crash fireball landed on you.',
  'shadow wave hit': WAVE_MISS_REASON,
  'void flare exploded':
    'A void flare exploded: that hits you and heals Yama. Attack each flare as soon as you can click it.',
} as const;

type PhaseHazard = keyof typeof PHASE_REASONS;

const WAVES_HAZARDS: readonly PhaseHazard[] = ['unprotected attack', 'Shadow Crash hit', 'shadow wave hit'];

/** The learner path's one reminder, as the binding declares it: advice, never a miss. */
const KEEP_ATTACKING = 'A step cancels your attack. Click Yama again after each step.';
const ALL_HAZARDS: readonly PhaseHazard[] = [...WAVES_HAZARDS, 'void flare exploded'];

/**
 * A settled loop of the whole-phase drill: each hazard's count (absent: 0), with the binding's reason,
 * and how often the learner stopped attacking, its reminder.
 */
function phaseReport(
  cycle: number,
  fired: Partial<Record<PhaseHazard | 'stopped attacking', number>>,
  change: Partial<CycleReportView> = {},
  hazards: readonly PhaseHazard[] = WAVES_HAZARDS,
): CycleReportView {
  const tallies = hazards.map((name) => {
    const count = fired[name] ?? 0;
    return { name, count, reasons: count === 0 ? [] : [PHASE_REASONS[name]] };
  });
  return {
    sectionId: 'loop',
    cycle,
    passed: tallies.every((tally) => tally.count === 0),
    complete: true,
    hazards: tallies,
    missed: [],
    reminders: [
      { kind: 'hazard', name: 'stopped attacking', advice: KEEP_ATTACKING, count: fired['stopped attacking'] ?? 0 },
    ],
    ended: null,
    measures: [],
    ...change,
  };
}

/** The neutral counts a whole-phase drill might declare (the brief's examples). */
const PHASE_MEASURES = [
  { name: 'casts on Yama', count: 31 },
  { name: 'perfect dodges (of 3)', count: 2 },
] as const;

function phaseVerdict(cycle: number, hazard: PhaseHazard | null, tick: number) {
  return hazard === null
    ? { passed: true, tick, sectionId: 'loop', cycle, evidence: null, reason: null }
    : { passed: false, tick, sectionId: 'loop', cycle, evidence: hazard, reason: PHASE_REASONS[hazard] };
}

/** The whole phase rests on the kill until the learner chooses Play again. */
function phaseEnding(change: Partial<TrainingSessionView>): TrainingSessionView {
  return fakeTrainingView({
    ...PHASE,
    techId: 'yama-mage-phase',
    title: 'The whole phase',
    summary:
      'Each cycle has three Shadow Crashes, three shadow waves and two void flares. The cycle repeats until Yama dies.',
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    ending: 'Yama is dead. Phase 3 is done.',
    awaitsRestart: true,
    stats: { unit: 'attempt', attempts: 4, cleanPasses: 2 },
    recent: results('-+-+'),
    reports: [phaseReport(7, {}, { measures: PHASE_MEASURES }, ALL_HAZARDS)],
    tick: 914,
    ...change,
  });
}

/** The whole-phase drill playing loop 6, with loop 5's verdict and report. */
function phaseDrill(change: Partial<TrainingSessionView>): TrainingSessionView {
  return fakeTrainingView({
    ...PHASE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: phaseLoop(6, 3),
    prompt: { text: PHASE_BEATS[0].prompt, offset: 4, now: false },
    stats: PHASE_STATS,
    recent: results('-+-++-+--+'),
    tick: 535,
    ...change,
  });
}

const FIXTURES = {
  preparing: fakeTrainingView({ ...DECISION, phase: 'preparing', actions: { ...LIVE_ACTIONS, review: false } }),
  ready: fakeTrainingView({
    ...DECISION,
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: false },
    stats: { unit: 'attempt', attempts: 0, cleanPasses: 0 },
  }),
  waiting: fakeTrainingView({
    ...DECISION,
    phase: 'live',
    actions: LIVE_ACTIONS,
    waitingFor: "Yama's ranged tell",
    lastVerdict: { passed: true, tick: 398, sectionId: null, cycle: null, evidence: null, reason: null },
    stats: DECISION_STATS,
    recent: results('++-+++-+++'),
    tick: 401,
  }),
  tell: fakeTrainingView({
    ...DECISION,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: decisionCycle(0),
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: true },
    stats: DECISION_STATS,
    recent: results('++-+++-+++'),
    tick: 405,
  }),
  'verdict-pass': fakeTrainingView({
    ...DECISION,
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    lastVerdict: { passed: true, tick: 412, sectionId: null, cycle: null, evidence: null, reason: null },
    stats: { ...DECISION_STATS, attempts: 15, cleanPasses: 12 },
    recent: results('+-+++-++++'),
    tick: 412,
  }),
  'verdict-miss': fakeTrainingView({
    ...DECISION,
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    lastVerdict: {
      passed: false,
      tick: 412,
      sectionId: 'switch',
      cycle: 1,
      evidence: "Yama's ranged hit",
      reason: MISS_REASON,
    },
    review: { tick: 412, sectionId: 'switch', cycle: 1, evidence: "Yama's ranged hit", reason: MISS_REASON },
    stats: { ...DECISION_STATS, attempts: 15 },
    recent: results('-+++-+++-'),
    tick: 412,
  }),
  'cycle-ready': fakeTrainingView({
    ...CYCLE,
    prompt: { text: CYCLE_BEATS[0].prompt, offset: 1, now: false },
    stats: { ...CYCLE_STATS },
  }),
  'cycle-live': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(4, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    lastVerdict: { passed: true, tick: 302, sectionId: 'cross-and-return', cycle: 3, evidence: null, reason: null },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    tick: 311,
  }),
  'cycle-beat': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(4, 13),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: true },
    lastVerdict: { passed: true, tick: 302, sectionId: 'cross-and-return', cycle: 3, evidence: null, reason: null },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    tick: 315,
  }),
  'cycle-miss': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    slip: { tick: 388, sectionId: 'cross-and-return', cycle: 5, name: 'shadow wave hit', reason: WAVE_MISS_REASON },
    actions: LIVE_ACTIONS,
    cycle: laneCycle(5, 31, true),
    prompt: null,
    lastVerdict: {
      passed: false,
      tick: 388,
      sectionId: 'cross-and-return',
      cycle: 5,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    review: {
      tick: 388,
      sectionId: 'cross-and-return',
      cycle: 5,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    stats: { ...CYCLE_STATS, attempts: 24 },
    recent: results('+-++++-++-'),
    tick: 390,
  }),
  // The whole-phase drill's settled loop under the next one: clean, slips, every hazard, measures.
  'report-clean': phaseDrill({
    lastVerdict: phaseVerdict(5, null, 532),
    reports: [phaseReport(5, {})],
  }),
  'report-slips': phaseDrill({
    lastVerdict: phaseVerdict(5, 'Shadow Crash hit', 481),
    reports: [phaseReport(5, { 'Shadow Crash hit': 2, 'stopped attacking': 1 })],
  }),
  // A clean loop the learner stopped attacking in twice: clean, with the reminder under its own heading.
  'report-reminders': phaseDrill({
    lastVerdict: phaseVerdict(5, null, 532),
    reports: [phaseReport(5, { 'stopped attacking': 2 }, { measures: PHASE_MEASURES })],
  }),
  // The drill says the reminder as it happens, in the line between decisions; the loop stays clean.
  'drill-reminder': phaseDrill({
    cycle: phaseLoop(6, 19),
    prompt: null,
    lastVerdict: phaseVerdict(5, null, 532),
    reports: [phaseReport(5, {})],
    note: { kind: 'reminder', text: KEEP_ATTACKING },
    tick: 551,
  }),
  // The fourth drill, every mechanic in: four of five hazards fired, and the measures.
  'report-many': phaseDrill({
    ...PHASE_ALL,
    lastVerdict: phaseVerdict(5, 'unprotected attack', 470),
    reports: [
      phaseReport(
        5,
        { 'unprotected attack': 1, 'stopped attacking': 3, 'Shadow Crash hit': 2, 'void flare exploded': 1 },
        { measures: PHASE_MEASURES },
        ALL_HAZARDS,
      ),
    ],
  }),
  // A clean loop with measures: the line says it was clean, the row carries only the measures.
  'report-measures': phaseDrill({
    lastVerdict: phaseVerdict(5, null, 532),
    reports: [phaseReport(5, {}, { measures: PHASE_MEASURES })],
  }),
  // Loop 6 has a slip on the line already; loop 5's clean report stays in full until loop 6 settles.
  'report-clean-then-miss': phaseDrill({
    slip: { tick: 548, sectionId: 'loop', cycle: 6, name: 'shadow wave hit', reason: PHASE_REASONS['shadow wave hit'] },
    cycle: phaseLoop(6, 16, true),
    prompt: { text: PHASE_BEATS[2].prompt, offset: 15, now: false },
    lastVerdict: phaseVerdict(6, 'shadow wave hit', 548),
    reports: [phaseReport(5, {}, { measures: PHASE_MEASURES })],
    tick: 551,
  }),
  // A new decision arrives while the previous loop's slips are still available to inspect.
  'report-next-tell': phaseDrill({
    cycle: phaseLoop(6, 11),
    prompt: { offset: PHASE_BEATS[1].offset, now: true, text: PHASE_BEATS[1].prompt },
    lastVerdict: phaseVerdict(5, 'Shadow Crash hit', 481),
    reports: [phaseReport(5, { 'Shadow Crash hit': 2 }, { measures: PHASE_MEASURES })],
    tick: 543,
  }),
  'slip-first': phaseDrill({
    cycle: phaseLoop(6, 4, true),
    prompt: null,
    lastVerdict: phaseVerdict(6, 'unprotected attack', 536),
    missed: {
      tick: 536,
      sectionId: 'loop',
      cycle: 6,
      name: 'unprotected attack',
      reason: PHASE_REASONS['unprotected attack'],
    },
    review: {
      tick: 536,
      sectionId: 'loop',
      cycle: 6,
      evidence: 'unprotected attack',
      reason: PHASE_REASONS['unprotected attack'],
    },
    slip: {
      tick: 536,
      sectionId: 'loop',
      cycle: 6,
      name: 'unprotected attack',
      reason: PHASE_REASONS['unprotected attack'],
    },
    reports: [phaseReport(5, {})],
    tick: 536,
  }),
  'slip-later': phaseDrill({
    cycle: phaseLoop(6, 34, true),
    prompt: null,
    lastVerdict: phaseVerdict(6, 'unprotected attack', 536),
    missed: {
      tick: 566,
      sectionId: 'loop',
      cycle: 6,
      name: 'shadow wave hit',
      reason: PHASE_REASONS['shadow wave hit'],
    },
    slip: { tick: 566, sectionId: 'loop', cycle: 6, name: 'shadow wave hit', reason: PHASE_REASONS['shadow wave hit'] },
    reports: [phaseReport(5, {})],
    tick: 566,
  }),
  // "The whole phase" ends on the kill: the attempt's pass says why, beside the last loop's measures.
  'report-ending': phaseEnding({
    lastVerdict: { passed: true, tick: 912, sectionId: null, cycle: null, evidence: null, reason: null },
  }),
  // The kill after a missed attempt: the miss as ever, then why the fight stopped.
  'report-ending-after-miss': phaseEnding({
    lastVerdict: {
      passed: false,
      tick: 911,
      sectionId: 'loop',
      cycle: 7,
      evidence: 'Shadow Crash hit',
      reason: PHASE_REASONS['Shadow Crash hit'],
    },
    stats: { unit: 'attempt', attempts: 4, cleanPasses: 1 },
    recent: results('-+--'),
    reports: [phaseReport(7, { 'Shadow Crash hit': 1 }, { measures: PHASE_MEASURES }, ALL_HAZARDS)],
  }),
  // Open-ended practice ended by the kill before it decided a loop: only the ending is said.
  'report-ending-undecided': phaseEnding({
    techId: PHASE.techId,
    title: PHASE.title,
    summary: PHASE.summary,
    lastVerdict: null,
    stats: { unit: 'cycle', attempts: 12, cleanPasses: 8 },
    recent: results('-+-++-+-++++'),
    reports: [],
  }),
  // Review of a missed loop: the line has the miss, the row the rest of that loop.
  'report-review': fakeTrainingView({
    ...PHASE,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: {
      tick: 481,
      sectionId: 'loop',
      cycle: 5,
      evidence: 'Shadow Crash hit',
      reason: PHASE_REASONS['Shadow Crash hit'],
    },
    lastVerdict: phaseVerdict(5, 'Shadow Crash hit', 481),
    reports: [phaseReport(5, { 'Shadow Crash hit': 2, 'stopped attacking': 1 })],
    transport: { position: 31, captured: 70, length: 70, playing: false, ended: false },
    variation: { name: 'Yama opens with fire', index: 1, count: 2 },
    stats: PHASE_STATS,
    recent: results('-+-++-+--+'),
    tick: 481,
  }),
  // Guided keeps the Drill's report out: it is not judged.
  'report-guided': fakeTrainingView({
    ...PHASE,
    ...GUIDED_LIVE,
    cycle: phaseLoop(2, 10),
    prompt: { text: PHASE_BEATS[1].prompt, offset: 12, now: false },
    reports: [phaseReport(5, { 'Shadow Crash hit': 2 })],
    stats: PHASE_STATS,
    guided: { state: 'between', hold: null },
    tick: 300,
  }),
  'entry-finding': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    entry: 'finding',
    cycle: {
      sectionId: 'entry',
      number: 2,
      offset: 3,
      length: 9,
      beats: [CYCLE_BEATS[0]],
      repeating: true,
      decided: false,
    },
    prompt: null,
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    tick: 121,
  }),
  'entry-in-cycle': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    entry: 'in-cycle',
    cycle: laneCycle(2, 40),
    prompt: null,
    lastVerdict: { passed: true, tick: 210, sectionId: 'cross-and-return', cycle: 1, evidence: null, reason: null },
    stats: { ...CYCLE_STATS },
    recent: results('-++++-++++'),
    tick: 250,
  }),
  'entry-lost': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    entry: 'lost',
    waitingFor: 'the lead shadow wave reaching the second marker',
    lastVerdict: {
      passed: false,
      tick: 288,
      sectionId: 'cross-and-return',
      cycle: 3,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    review: {
      tick: 288,
      sectionId: 'cross-and-return',
      cycle: 3,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    stats: { ...CYCLE_STATS },
    recent: results('++++-++++-'),
    tick: 291,
  }),
  'help-off': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(4, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    help: {
      rhythmBar: false,
      markedTiles: false,
      ghost: false,
      pointer: false,
      stepMarkers: false,
      drillStepMarkers: false,
    },
    tick: 311,
  }),
  'watch-playing': fakeTrainingView({
    ...CYCLE,
    mode: 'watch',
    phase: 'watching',
    actions: WATCH_ACTIONS,
    cycle: laneCycle(1, 13),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: true },
    transport: { position: 40, captured: 41, length: 238, playing: true, ended: false },
    stats: CYCLE_STATS,
    tick: 138,
  }),
  // Watch on a Tech with variations: the world it shows is named, and which of how many.
  'watch-variation': fakeTrainingView({
    ...PHASE,
    mode: 'watch',
    phase: 'watching',
    actions: WATCH_ACTIONS,
    cycle: phaseLoop(1, 11),
    prompt: { text: PHASE_BEATS[1].prompt, offset: 12, now: true },
    transport: { position: 58, captured: 59, length: 210, playing: true, ended: false },
    stats: PHASE_STATS,
    variation: { name: 'Yama opens with fire', index: 1, count: 2 },
    tick: 158,
  }),
  // The end of a viewing: playing it again shows the other fight.
  'watch-variation-ended': fakeTrainingView({
    ...PHASE,
    mode: 'watch',
    phase: 'paused',
    actions: WATCH_ACTIONS,
    prompt: null,
    transport: { position: 209, captured: 210, length: 210, playing: false, ended: true },
    stats: PHASE_STATS,
    variation: { name: 'Yama opens with shadow', index: 0, count: 2 },
    tick: 309,
  }),
  'watch-paused': fakeTrainingView({
    ...CYCLE,
    mode: 'watch',
    phase: 'paused',
    actions: WATCH_ACTIONS,
    cycle: laneCycle(1, 19),
    prompt: { text: CYCLE_BEATS[2].prompt, offset: 20, now: true },
    transport: { position: 46, captured: 52, length: 238, playing: false, ended: false },
    stats: CYCLE_STATS,
    tick: 144,
  }),
  'watch-ended': fakeTrainingView({
    ...DECISION,
    mode: 'watch',
    phase: 'paused',
    actions: WATCH_ACTIONS,
    prompt: null,
    transport: { position: 8, captured: 9, length: 9, playing: false, ended: true },
    stats: DECISION_STATS,
    tick: 413,
  }),
  review: fakeTrainingView({
    ...DECISION,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: { tick: 412, sectionId: 'switch', cycle: 1, evidence: "Yama's ranged hit", reason: MISS_REASON },
    lastVerdict: {
      passed: false,
      tick: 412,
      sectionId: 'switch',
      cycle: 1,
      evidence: "Yama's ranged hit",
      reason: MISS_REASON,
    },
    transport: { position: 5, captured: 9, length: 9, playing: false, ended: false },
    stats: { ...DECISION_STATS },
    recent: results('-+++-+++-'),
    tick: 409,
  }),
  'review-ended': fakeTrainingView({
    ...DECISION,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: { tick: 412, sectionId: 'switch', cycle: 1, evidence: 'hit', reason: MISS_REASON },
    transport: { position: 8, captured: 9, length: 9, playing: false, ended: true },
    stats: DECISION_STATS,
  }),
  'watch-error': fakeTrainingView({
    ...DECISION,
    mode: 'watch',
    phase: 'error',
    actions: { ...WATCH_ACTIONS, watch: false, restart: false },
    error: {
      message: 'This lesson could not be set up, so nothing was counted. Try again, or pick another lesson.',
      detail: 'The example could not be prepared.',
    },
  }),
  error: fakeTrainingView({
    ...DECISION,
    phase: 'error',
    actions: { start: false, restart: true, solo: true, guided: true, watch: false, review: false, exit: true },
    prompt: null,
    error: {
      message: 'This lesson could not be set up, so nothing was counted. Try again, or pick another lesson.',
      detail: 'yama-prayer-switch, tick 18: expected the seek to stop on tick 18, but it stopped on tick 17.',
    },
  }),
  'guided-ready': fakeTrainingView({
    ...DECISION,
    mode: 'guided',
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: false },
    stats: DECISION_STATS,
    guided: { state: 'between', hold: null },
  }),
  'guided-between': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    cycle: laneCycle(2, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    // A Drill verdict from before stays out of Guided.
    lastVerdict: { passed: true, tick: 302, sectionId: 'cross-and-return', cycle: 3, evidence: null, reason: null },
    stats: CYCLE_STATS,
    guided: { state: 'between', hold: null },
    tick: 220,
  }),
  'guided-holding': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: decisionCycle(0),
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: true },
    stats: DECISION_STATS,
    guided: { state: 'holding', hold: HOLD },
    tick: 405,
  }),
  'guided-wrong': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: decisionCycle(0),
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: true },
    stats: DECISION_STATS,
    guided: { state: 'holding', hold: { ...HOLD, wrong: WRONG_PRAYER } },
    tick: 405,
  }),
  'guided-refusal': fakeTrainingView({
    ...PHASE,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: phaseLoop(6, 14),
    guided: {
      state: 'holding',
      hold: {
        sectionId: 'loop',
        cycle: 6,
        offset: 15,
        tick: 546,
        prompt: 'Fireballs north–south: step to either side.',
        steps: [{ text: 'Fireballs north–south: step to either side.', done: false }],
        wrong: 'That step: caught by the explosion along the line.',
      },
    },
    tick: 546,
  }),
  'guided-steps': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: laneCycle(2, 13),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: true },
    stats: CYCLE_STATS,
    guided: {
      state: 'holding',
      hold: {
        sectionId: 'cross-and-return',
        cycle: 2,
        offset: 14,
        tick: 233,
        prompt: TWO_STEPS.map((step) => step.text).join(' '),
        steps: TWO_STEPS,
        wrong: null,
      },
    },
    tick: 233,
  }),
  // Guided did not hold on a tell the learner had already answered: the prayer was on.
  'guided-skip-satisfied': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    cycle: decisionCycle(2),
    prompt: null,
    stats: DECISION_STATS,
    guided: {
      state: 'between',
      hold: null,
      skipped: {
        tick: 405,
        prompt: DECISION_BEATS[0].prompt,
        kind: 'satisfied',
        reason: 'Protect from Missiles is already on.',
      },
    },
    tick: 407,
  }),
  // A decision that did not arise: nothing to turn off.
  'guided-skip-not-applicable': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    cycle: laneCycle(2, 22),
    prompt: { text: CYCLE_BEATS[2].prompt, offset: 20, now: false },
    stats: CYCLE_STATS,
    guided: {
      state: 'between',
      hold: null,
      skipped: {
        tick: 239,
        prompt: 'Wave four tiles ahead: run to the first marker.',
        kind: 'not-applicable',
        reason: 'This crossing starts from the home tile, and you are not on it.',
      },
    },
    tick: 241,
  }),
  // A beat of two inputs, the first already done: held for the second only.
  'guided-skip-partial': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: laneCycle(2, 13),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: true },
    stats: CYCLE_STATS,
    guided: {
      state: 'holding',
      hold: {
        sectionId: 'cross-and-return',
        cycle: 2,
        offset: 14,
        tick: 233,
        prompt: TWO_STEPS[1].text,
        steps: [{ text: TWO_STEPS[1].text, done: false }],
        wrong: null,
      },
      skipped: {
        tick: 233,
        prompt: TWO_STEPS[0].text,
        kind: 'satisfied',
        reason: 'Protect from Missiles is already on.',
      },
    },
    tick: 233,
  }),
  // The wrong-answer text for a click made with Ctrl held when the example made it without.
  'guided-wrong-ctrl': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: decisionCycle(0),
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: true },
    stats: DECISION_STATS,
    guided: {
      state: 'holding',
      hold: { ...HOLD, wrong: `Without Ctrl: the example clicked with no key held. ${DECISION_BEATS[0].prompt}` },
    },
    tick: 405,
  }),
  // Between holds, the learner has not clicked Yama again after a step: advice, and Guided goes on.
  'guided-reminder': fakeTrainingView({
    ...PHASE,
    ...GUIDED_LIVE,
    cycle: phaseLoop(6, 19),
    prompt: null,
    stats: PHASE_STATS,
    guided: { state: 'between', hold: null },
    note: { kind: 'reminder', text: KEEP_ATTACKING },
    tick: 551,
  }),
  // A required check went against the learner: said aside, and the next decision is held as ever.
  'guided-miss': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    cycle: laneCycle(3, 31),
    prompt: null,
    stats: CYCLE_STATS,
    guided: { state: 'between', hold: null },
    note: { kind: 'miss', text: WAVE_MISS_REASON },
    tick: 301,
  }),
  // The run ended before its authored end: set up again, guided from its first decision.
  'guided-restarted': fakeTrainingView({
    ...DECISION,
    mode: 'guided',
    phase: 'preparing',
    actions: { ...LIVE_ACTIONS, review: false },
    stats: DECISION_STATS,
    guided: { state: 'between', hold: null },
    note: {
      kind: 'restarted',
      text: 'The fight ended at tick 409 before the lesson was complete. The fight is set up again from the start.',
    },
  }),
  'guided-done': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    prompt: null,
    stats: DECISION_STATS,
    guided: { state: 'done', hold: null, playedThrough: true },
    tick: 412,
  }),
  // The fight set up again after it: Guided waits here for the learner's choice.
  'guided-played-through-ready': fakeTrainingView({
    ...DECISION,
    mode: 'guided',
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: false },
    stats: DECISION_STATS,
    guided: { state: 'between', hold: null, playedThrough: true },
  }),
  assisted: fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(6, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    lastVerdict: { passed: true, tick: 402, sectionId: 'cross-and-return', cycle: 5, evidence: null, reason: null },
    stats: CYCLE_STATS,
    recent: results('++-++++pmp'),
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    assisted: true,
    tick: 411,
  }),
  'assisted-ready': fakeTrainingView({
    ...DECISION,
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: false },
    stats: DECISION_STATS,
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    assisted: true,
  }),
  'out-of-step': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(6, 22),
    prompt: null,
    stats: CYCLE_STATS,
    recent: results('++-++++ppp'),
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    assisted: true,
    outOfSync: { reason: OUT_OF_STEP },
    tick: 424,
  }),
  // The same drill out of step with the ghost off: nothing of the example is shown, so no note.
  'out-of-step-ghost-off': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(6, 22),
    prompt: null,
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    outOfSync: { reason: OUT_OF_STEP },
    tick: 424,
  }),
  'out-of-step-review': fakeTrainingView({
    ...CYCLE,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: {
      tick: 388,
      sectionId: 'cross-and-return',
      cycle: 5,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    transport: { position: 21, captured: 40, length: 40, playing: false, ended: false },
    stats: { ...CYCLE_STATS },
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    outOfSync: { reason: OUT_OF_STEP },
    tick: 381,
  }),
  // Review compares the frame shown with the example, so it notes it with the ghost off too.
  'out-of-step-review-ghost-off': fakeTrainingView({
    ...CYCLE,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: {
      tick: 388,
      sectionId: 'cross-and-return',
      cycle: 5,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    transport: { position: 21, captured: 40, length: 40, playing: false, ended: false },
    stats: { ...CYCLE_STATS },
    outOfSync: { reason: OUT_OF_STEP },
    tick: 381,
  }),
  // Authoring: the Options entry (open Options to see it), a recording, and each finished take.
  'authoring-idle': authored({ state: 'idle', inputs: 0, take: null }),
  'authoring-recording': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(1, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    authoring: { state: 'recording', inputs: 2, take: null },
    tick: 216,
  }),
  'authoring-checking': authored({ state: 'done', inputs: 12, take: null }),
  // A Tech with two fights: the author picks one in Options; the recording names it.
  'authoring-variations': fakeTrainingView({
    ...PHASE,
    prompt: { text: PHASE_BEATS[0].prompt, offset: 4, now: false },
    stats: PHASE_STATS,
    authoring: { state: 'idle', inputs: 0, take: null, variations: PHASE_WORLDS },
  }),
  'authoring-recording-variation': fakeTrainingView({
    ...PHASE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: phaseLoop(1, 20),
    prompt: { text: PHASE_BEATS[3].prompt, offset: 24, now: false },
    stats: PHASE_STATS,
    authoring: { state: 'recording', inputs: 6, take: null, variations: PHASE_WORLDS },
    variation: { name: PHASE_WORLDS[1], index: 1, count: 2 },
    tick: 140,
  }),
  'authoring-usable': authored({ state: 'done', inputs: 12, take: AUTHORED_TAKES.usable }),
  'authoring-goal-failed': authored({ state: 'done', inputs: 12, take: AUTHORED_TAKES.goalFailed }),
  'authoring-rejected': authored({ state: 'done', inputs: 9, take: AUTHORED_TAKES.rejected }),
  'authoring-disagreements': authored({ state: 'done', inputs: 13, take: AUTHORED_TAKES.disagreements }),
  'toggles-on': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(4, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    stats: CYCLE_STATS,
    recent: results('++-++++pmp'),
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    assisted: true,
    tick: 311,
  }),
} satisfies Record<string, TrainingSessionView>;

const readLines = {
  techId: 'yama-crash-read',
  title: 'Dodge the fireballs',
  help: {
    rhythmBar: false,
    ghost: false,
    markedTiles: true,
    pointer: true,
    stepMarkers: true,
    drillStepMarkers: false,
  },
} as const;
const crashMiss = 'A Shadow Crash explosion caught you: it spreads along the line of fireballs.';
const crashTip = 'Step one tile to the side of the line of fireballs.';
const miss: ResultReceipt = {
  id: 4,
  unit: 4,
  techId: readLines.techId,
  mode: 'solo',
  outcome: 'miss',
  sectionId: null,
  cycle: null,
  tick: 66,
  assisted: false,
  evidence: 'Shadow Crash hit',
  reason: crashMiss,
  tip: crashTip,
  slips: [],
  reports: [],
  ending: null,
};
const clean: ResultReceipt = { ...miss, id: 3, unit: 3, outcome: 'clean', evidence: null, reason: null, tip: null };
const readResults = { ...readLines, receipts: [clean, miss], reviewableReceipt: 4, actions: LIVE_ACTIONS };
function exampleHold(prompt: string) {
  return fakeTrainingView({
    ...FIXTURES['guided-holding'],
    techId: 'yama-mage-phase',
    title: 'The whole phase',
    guided: { state: 'holding', hold: { ...HOLD, prompt, steps: [{ text: prompt, done: false }], tip: null } },
  });
}
/** A deciding miss published during its full reading interval. The check supplies the advice or declines it. */
function exampleVerdict(
  techId: string,
  title: string,
  sectionId: string,
  name: string,
  reason: string,
  tip: string | null,
) {
  const slip = { tick: 66, sectionId, cycle: 1, name, reason, tip };
  const receipt = { ...miss, techId, evidence: name, reason, tip, slips: [slip] };
  return fakeTrainingView({
    ...readResults,
    techId,
    title,
    phase: 'verdict',
    receipts: [receipt],
    missed: slip,
    verdictWaitMs: rearmDelayMs(slip),
  });
}
const consoleStates = {
  'console-first-attack': exampleHold('Attack Yama.'),
  'console-back-to-attack': exampleHold('Attack Yama again.'),
  'console-perfect-miss': exampleVerdict(
    'yama-perfect-dodge',
    'Perfect dodge',
    'burst',
    'perfect dodge, first Shadow Crash',
    'No perfect dodge on the first Shadow Crash. Only the tile exactly one step to the side of the center fireball counts. Two steps away does not.',
    null,
  ),
  'console-wave-miss': exampleVerdict(
    'yama-shadow-waves',
    'Skip the waves',
    'waves',
    'shadow wave hit',
    WAVE_MISS_REASON,
    'Four tiles away: click toward it.',
  ),
  'console-wave-off-middle': exampleVerdict(
    'yama-shadow-waves',
    'Skip the waves',
    'waves',
    'shadow wave hit',
    'A shadow wave hit you. Stand on the middle tile, where its two arms cross: one step works there.',
    null,
  ),
  // Both the cause and the correction must fit in Fixed's narrow Results reader.
  'console-melee-result': fakeTrainingView({
    techId: 'yama-melee-step-out',
    title: 'Step out before he attacks',
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    receipts: [
      {
        ...miss,
        techId: 'yama-melee-step-out',
        evidence: 'Melee hit',
        tip: 'Next to him, Yama swings every 7 ticks: step out 2 ticks before.',
        reason: 'Yama hit you with his axe: you were in melee range when he picked his attack.',
      },
    ],
    reviewableReceipt: miss.id,
  }),
  'console-prayer-hold': fakeTrainingView({
    ...FIXTURES['guided-holding'],
    techId: 'yama-mage-prayers',
    title: 'Switch prayers',
    guided: {
      state: 'holding',
      hold: {
        ...HOLD,
        prompt: 'Shadow: Protect from Missiles.',
        tip: 'Flames: Protect from Magic. Shadow: Protect from Missiles.',
        steps: [{ text: 'Shadow: Protect from Missiles.', done: false }],
      },
    },
  }),
  // A long lesson title (the framework's Duke fixture's; no shipped lesson) and a settled result for Fixed's narrow rail.
  'console-long': fakeTrainingView({
    phase: 'live',
    techId: 'duke-gaze-cover',
    title: 'Take cover from Freezing Gaze',
    actions: LIVE_ACTIONS,
    cycle: decisionCycle(2),
    receipts: [{ ...clean, techId: 'duke-gaze-cover' }],
  }),
  'console-ready': fakeTrainingView({ ...readLines }),
  'console-watch': fakeTrainingView({ ...FIXTURES['watch-playing'], ...readLines }),
  'console-watch-ended': fakeTrainingView({
    ...FIXTURES['watch-ended'],
    ...readLines,
    variation: { name: 'First fireballs north–south', index: 0, count: 2 },
  }),
  'console-held': fakeTrainingView({
    ...FIXTURES['guided-holding'],
    ...readLines,
    guided: {
      state: 'holding',
      hold: {
        ...HOLD,
        prompt: 'Fireballs north–south: step to either side.',
        steps: [{ text: 'Fireballs north–south: step to either side.', done: false }],
      },
    },
  }),
  'console-guided-done': fakeTrainingView({ ...FIXTURES['guided-played-through-ready'], ...readLines }),
  'console-live': fakeTrainingView({ ...readLines, phase: 'live', actions: LIVE_ACTIONS }),
  'console-miss': exampleVerdict(readLines.techId, readLines.title, 'burst', 'Shadow Crash hit', crashMiss, crashTip),
  'console-rearmed': fakeTrainingView({ ...readResults, phase: 'live' }),
  'console-review': fakeTrainingView({
    ...FIXTURES.review,
    ...readResults,
    mode: 'review',
    review: { sectionId: 'burst', cycle: 1, tick: 66, reason: crashMiss, evidence: 'Shadow Crash hit' },
  }),
};

/** Give the older report previews the settled receipt they stand for, not a live result feed. */
function receiptFixture(v: TrainingSessionView): TrainingSessionView {
  if ((!v.reports?.length && !v.ending) || (v.mode === 'guided' && !v.ending)) return v;
  const report = v.reports?.at(-1);
  const outcome = v.ending && !v.lastVerdict ? null : report?.passed ? 'clean' : 'miss';
  const r: ResultReceipt = {
    id: 1,
    unit: outcome ? (v.recent.at(-1)?.id ?? 1) : null,
    techId: v.techId,
    mode: v.mode === 'guided' ? 'guided' : 'solo',
    outcome,
    sectionId: v.stats.unit === 'cycle' ? (report?.sectionId ?? null) : null,
    cycle: v.stats.unit === 'cycle' ? (report?.cycle ?? null) : null,
    tick: v.tick ?? 0,
    assisted: v.assisted,
    evidence: outcome === 'miss' ? (v.lastVerdict?.evidence ?? null) : null,
    reason: outcome === 'miss' ? (v.lastVerdict?.reason ?? null) : null,
    slips: [],
    reports: v.reports ?? [],
    ending: v.ending,
    practice:
      v === FIXTURES['report-many']
        ? [
            { check: 'unprotected attack', techId: 'yama-mage-prayers' },
            { check: 'Shadow Crash hit', techId: 'yama-crash-read' },
            { check: 'void flare exploded', techId: 'yama-flare-pair' },
          ]
        : [],
  };
  return fakeTrainingView({ ...v, receipts: [r], reviewableReceipt: outcome === 'miss' ? 1 : null });
}
export type TrainingStripFixture = keyof typeof FIXTURES | keyof typeof consoleStates;
export const TRAINING_STRIP_FIXTURES = {
  ...Object.fromEntries(Object.entries(FIXTURES).map(([key, v]) => [key, receiptFixture(v)])),
  ...consoleStates,
} as Record<TrainingStripFixture, TrainingSessionView>;

export function isTrainingStripFixture(value: string | null): value is TrainingStripFixture {
  return value !== null && Object.hasOwn(TRAINING_STRIP_FIXTURES, value);
}
