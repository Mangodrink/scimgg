import type { Verdict } from '../../model';
import { READ_TICKS_PER_WORD, readingTicks, wordCount } from '../../reading';
import type { DecisionSeen, Persona, Row, Run } from './play';

/** Transcripts as Markdown, and the summary computed from the same runs. */

export type ExampleVerdict = Verdict | { readonly threw: string };

/** One world of a lesson: its name and what its example's quiet pre-roll came to on each kind of engine. */
export interface WorldFacts {
  readonly world: string | null;
  readonly reliesOnItemStats: boolean;
  readonly withItemStats: ExampleVerdict | null;
  readonly withoutItemStats: ExampleVerdict;
}

export interface LessonRuns {
  readonly lessonId: string;
  readonly title: string;
  readonly encounter: string;
  readonly worlds: readonly WorldFacts[];
  /** Every run, each world of each persona. */
  readonly runs: readonly Run[];
}

const PERSONA_TITLES: Record<Persona, string> = {
  watch: 'Watch: the example take from start to end',
  'guided-perfect': 'Guided, played perfectly: the example’s inputs, each decision answered on its hold',
  'guided-bad': 'Guided, played badly: one wrong answer on every hold, then the right one',
  'guided-holds-only': 'Guided, holds only: exactly what each hold asks and nothing else',
  'drill-perfect': 'Drill, a perfect run: the example’s inputs at their ticks, to Results',
  'drill-miss': 'Drill, a run with a miss: nothing done at one decision, to Results',
};

function cell(text: string): string {
  return text.replace(/[\\|]/g, '\\$&').replace(/\s+/g, ' ').trim();
}

function verdictText(verdict: ExampleVerdict | null): string {
  if (verdict === null) return 'not run (no pinned cache)';
  if ('threw' in verdict) return `threw: ${verdict.threw}`;
  return verdict.passed
    ? `passes its goal (tick ${verdict.tick})`
    : `FAILS its goal: ${verdict.sectionId} cycle ${verdict.cycle}, tick ${verdict.tick}, ${verdict.kind} '${verdict.evidence}': ${verdict.reason}`;
}

function markText(row: Row): string {
  return row.marks
    .map((mark) => `[${mark.tile[0]},${mark.tile[1]}]${mark.arrow ? ' + arrow' : ' (stood on, no arrow)'}`)
    .join(', ');
}

function rowLine(row: Row): string {
  const cue =
    row.cue.lead === null && row.cue.text === '' ? '' : `${row.cue.tone}: ${row.cue.lead ?? ''} ${row.cue.text}`;
  const held =
    row.held === null
      ? ''
      : `${row.held.steps.length > 1 ? row.held.steps.join(' / ') : row.held.prompt}${row.held.wrong === null ? '' : ` ⟶ refused: ${row.held.wrong}`}${row.held.tip === null ? '' : ` [tip, in the view: ${row.held.tip}]`}`;
  const pointer =
    row.pointer.presses.length > 0
      ? `presses ${row.pointer.presses.join(', then ')}`
      : row.pointer.shown
        ? 'on screen'
        : '';
  const notes = [...(row.noteShown === null ? [] : [`note (rendered): ${row.noteShown}`]), ...row.notes].join(' ¶ ');
  const tick = row.kind === 'tick' ? String(row.tick ?? '') : row.kind === 'action' ? '↳' : '·';
  return `| ${[
    tick,
    row.phase,
    `${row.cycle}${row.bar === 'beat now' ? ' ◆' : ''}`,
    row.learner,
    row.fight,
    row.player,
    row.rail,
    cue,
    row.overhead ?? '',
    markText(row),
    pointer,
    held,
    notes,
  ]
    .map(cell)
    .join(' | ')} |`;
}

const LEGEND = [
  'How to read a row. One row per committed tick (`↳` rows are things the learner did while the fight was held; `·` rows are states between runs).',
  '',
  '- **Cycle**: the strip’s track label and the tick in the cycle. `◆` marks a decision cell on the rhythm bar: the bar shows *when*, never what.',
  '- **Learner does**: what the scripted learner clicked before this tick.',
  '- **Fight shows**: the tick’s own events, for reading the tell the lesson is about. The learner sees these as the fight’s animations, not as text.',
  '- **Rail (rendered)**: the text of the strip’s header exactly as `TrainingStrip` renders it for this view.',
  '- **Cue model**: `stripMessage(view)`. The strip renders it only while preparing or on an error, so during play it is a model the learner does not see.',
  '- **Overhead**: the line over the demonstrator’s head in Watch (the ghost’s in a drill with the ghost on; off by default).',
  '- **Step mark**: the marked tile and its arrow, as the scene draws them for this tick.',
  '- **Pointer**: Watch’s demonstration mouse: on screen, and what it presses during this tick.',
  '- **Held**: Guided’s hold: what the rail asks, and the explanation of a wrong answer.',
  '- **Notes**: a rendered note is marked so; everything else (`view only`) is in the session’s view but is not drawn anywhere.',
  '',
];

export function transcriptMarkdown(lesson: LessonRuns, persona: Persona): string {
  const out: string[] = [`# ${lesson.title} (\`${lesson.lessonId}\`)`, '', `## ${PERSONA_TITLES[persona]}`, ''];
  out.push(
    'Played in the test host (a headless engine behind `FakeHost`) with the default help toggles: rhythm bar, marked tiles, pointer and step markers on; ghost and the drill’s step markers off.',
    '',
    ...LEGEND,
  );
  for (const run of lesson.runs.filter((each) => each.persona === persona)) {
    const facts = lesson.worlds.find((world) => world.world === run.world);
    out.push(`### ${run.world ?? 'Its one world'}`, '');
    out.push(
      `- Engine: ${run.itemStats ? 'with the game’s item stats (the pinned cache), as the app plays' : 'without item stats'}.`,
    );
    if (facts !== undefined) {
      out.push(`- The example’s own pre-roll, with item stats: ${verdictText(facts.withItemStats)}.`);
      out.push(`- The example’s own pre-roll, without item stats: ${verdictText(facts.withoutItemStats)}.`);
    }
    if (run.skippedDecision !== null) out.push(`- The decision left out: ${run.skippedDecision}.`);
    for (const problem of run.problems) out.push(`- **Driver note:** ${problem}`);
    out.push('');
    out.push(
      '| Tick | Mode/phase | Cycle | Learner does | Fight shows | Player | Rail (rendered) | Cue model (not rendered in play) | Overhead | Step mark | Pointer | Held | Notes |',
      '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    );
    for (const row of run.rows) out.push(rowLine(row));
    out.push('');
    if (run.results.length > 0) {
      out.push('#### Results, as the Results page renders each settled unit', '');
      for (const result of run.results) {
        out.push(`**Receipt ${result.receipt.id}** (settled on tick ${result.receipt.tick})`, '');
        for (const line of result.lines) out.push(`- ${line}`);
        if (result.details.length > 0) {
          out.push('- Behind [Details]:');
          for (const line of result.details) out.push(`  - ${line}`);
        }
        out.push(`- Review miss offered: ${result.reviewMiss ? 'yes' : 'no'}`, '');
      }
    } else if (persona.startsWith('drill')) {
      out.push('No unit settled, so Results has nothing to show.', '');
    }
  }
  return `${out.join('\n')}\n`;
}

/* ------------------------------------------------------------------------------------------------
 * The summary.
 * --------------------------------------------------------------------------------------------- */

/**
 * The summary's rule for text that goes too fast: the bare reading time of the framework's own rule
 * (`reading.ts`: three ticks for ten words), without its two ticks to notice the line or its minimum.
 * The framework's notes are held to the stricter `readingTicks`; this lists what even the bare rule fails.
 */
export const TICKS_PER_WORD = READ_TICKS_PER_WORD;

/** How long a line is up once said: the framework's own reading time. */
function ticksShown(text: string): number {
  return readingTicks(text);
}

export function ticksToRead(text: string): number {
  return Math.max(1, Math.ceil(wordCount(text) * TICKS_PER_WORD));
}

interface Segment {
  readonly text: string;
  readonly tick: number;
  readonly ticks: number;
  readonly next: string | null;
  readonly cut: boolean;
}

/**
 * A channel's text as runs of ticks showing the same line. With `rail`, a hold's rows are passed over:
 * the fight waits there and the rail shows the hold instead, so a line the hold interrupts counts the
 * ticks on both sides of it as one showing. A run the transcript's end (or the end of live play) cut
 * short is `cut`: nothing replaced it.
 */
function segments(rows: readonly Row[], read: (row: Row) => string | null, rail: boolean): Segment[] {
  const found: { text: string; tick: number; ticks: number; next: string | null; cut: boolean }[] = [];
  let open: (typeof found)[number] | null = null;
  for (const row of rows) {
    if (row.kind !== 'tick' || row.tick === null) continue;
    if (rail && row.held !== null) continue;
    if (rail && !row.phase.endsWith('/live')) {
      if (open !== null) open.cut = true;
      open = null;
      continue;
    }
    const text = read(row);
    if (open !== null && text === open.text) {
      open.ticks += 1;
      continue;
    }
    if (open !== null) open.next = text;
    open = text === null ? null : { text, tick: row.tick, ticks: 1, next: null, cut: false };
    if (open !== null) found.push(open);
  }
  if (open !== null) open.cut = true;
  return found;
}

const CHANNELS: readonly {
  readonly name: string;
  readonly rail: boolean;
  readonly read: (row: Row) => string | null;
}[] = [
  { name: 'overhead', rail: false, read: (row) => row.overhead },
  { name: 'rail note', rail: true, read: (row) => row.noteShown },
  { name: 'miss line (model)', rail: true, read: (row) => row.missModel },
  { name: 'skip line (model)', rail: true, read: (row) => row.skipModel },
];

const DIRECTIONS: Readonly<Record<string, readonly [number, number]>> = {
  'north-east': [1, 1],
  'north-west': [-1, 1],
  'south-east': [1, -1],
  'south-west': [-1, -1],
  north: [0, 1],
  south: [0, -1],
  east: [1, 0],
  west: [-1, 0],
};

/** The compass direction a prompt tells the learner to step, if it names one ("step east"). */
function steppedDirection(text: string): readonly [number, number] | null {
  const match = /step (north-east|north-west|south-east|south-west|north|south|east|west)\b/i.exec(text);
  return match === null ? null : DIRECTIONS[match[1].toLowerCase()];
}

function playerTile(row: Row): readonly [number, number] | null {
  const match = /^\[(-?\d+),(-?\d+)\]/.exec(row.player);
  return match === null ? null : [Number(match[1]), Number(match[2])];
}

const PLACE_WORDS =
  /\b(north|south|east|west|either side|into it|run through|behind|your spot|out of|back|off it|across)\b/i;
const ACTION_WORDS = /\b(attack|click|cast|switch|turn on|pray|step|run|walk)\b/i;
const CONTROL_NAMES = /(Protect from (Magic|Missiles|Melee)|Mark of Darkness|Death Charge)/;

/** Why a hold's instruction does not say what to press or where, or null when it does. */
function unclearInstruction(family: string, instruction: string, marked: boolean): string | null {
  if (family === 'ground click') {
    if (marked) return null;
    return PLACE_WORDS.test(instruction)
      ? 'no marked tile; the words are the only guide to where'
      : 'no marked tile and no place named';
  }
  if (family === 'prayer' || family === 'spell') {
    return CONTROL_NAMES.test(instruction) ? null : 'does not name the prayer or spell to press';
  }
  if (family === 'NPC click') {
    return ACTION_WORDS.test(instruction) ? null : 'names a target but not what to do to it';
  }
  return ACTION_WORDS.test(instruction) ? null : 'names no action';
}

function shownNothing(seen: DecisionSeen): boolean {
  const { row } = seen;
  // Nothing was due on this tell: Guided found it already done or not arising, or it waited for its moment.
  if (seen.skipped !== null || seen.heldLater !== null) return false;
  return (
    row.held === null &&
    row.overhead === null &&
    row.marks.length === 0 &&
    row.pointer.presses.length === 0 &&
    row.noteShown === null
  );
}

function count<T>(items: readonly T[], key: (item: T) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts.entries()];
}

function where(seen: DecisionSeen): string {
  return `${seen.sectionId} ${seen.cycle} +${seen.offset} (tell tick ${seen.tellTick})`;
}

/** The instruction a hold gave for one decision: its own step of the held beat. */
function heldInstruction(run: Run, seen: DecisionSeen): string | null {
  const { held } = seen.row;
  if (held === null || seen.skipped !== null) return null;
  if (held.steps.length <= 1) return held.prompt;
  const together = run.decisions.filter(
    (other) => other.row === seen.row && other.skipped === null && other.offset === seen.offset,
  );
  return held.steps[together.indexOf(seen)]?.replace(/^[✓·] /, '') ?? held.prompt;
}

export interface Headline {
  readonly lessons: number;
  readonly transcripts: number;
  readonly decisions: number;
  readonly groundDecisions: number;
  readonly unmarkedGround: number;
  readonly fastTexts: number;
  /** Of those, the lines the framework times itself (the rail's note, a Drill's miss, a skipped decision). */
  readonly fastRailLines: number;
  readonly unclearHolds: number;
  readonly nothingShownGuided: number;
  readonly failingExamples: number;
  readonly holdsOnlyMisses: number;
  readonly saidPrompts: number;
  readonly unsaidInherited: number;
  readonly unsaidNew: number;
  /** Of the too-fast lines, the overhead prompts: none, since a line is said only if it can be read. */
  readonly fastOverhead: number;
}

export function summaryMarkdown(
  lessons: readonly LessonRuns[],
  observations: string | null,
): { text: string; headline: Headline } {
  const out: string[] = ['# Lesson transcripts: summary', ''];
  out.push(
    'Computed from the transcripts in this folder (the same runs, not a second reading of the lessons). Counts are per world of a lesson where the worlds differ.',
    '',
    `**The reading rule.** A line needs about three ticks for ten words (${TICKS_PER_WORD} tick a word, rounded up, at least one tick): at 0.6 s a tick that is roughly 330 words a minute, already a fast reader’s pace. A line on screen for fewer ticks than that is listed as too fast. A hold’s text is never listed: the fight waits for the learner there.`,
    '',
    '**What "shown" means.** In play the rail draws the lesson title, a hold’s instruction and wrong-answer explanation, and one note line (a reminder, or Guided’s aside). It does not draw the decision prompt ("Now: …"). A drill’s miss (`missLine`) and the reason Guided gave for not holding a decision (`skipLine`) are view models the rail does not draw yet (`model, not on the rail yet` in the transcripts); until they are placed, a Drill’s miss reaches the learner only through Results. So in a Drill with the default toggles a decision shows nothing but the rhythm bar’s cell.',
    '',
  );

  const headline = {
    lessons: lessons.length,
    transcripts: 0,
    decisions: 0,
    groundDecisions: 0,
    unmarkedGround: 0,
    fastTexts: 0,
    fastRailLines: 0,
    unclearHolds: 0,
    nothingShownGuided: 0,
    failingExamples: 0,
    holdsOnlyMisses: 0,
    saidPrompts: 0,
    unsaidInherited: 0,
    unsaidNew: 0,
    fastOverhead: 0,
  };
  const body: string[] = [];

  for (const lesson of lessons) {
    body.push(`## ${lesson.title} (\`${lesson.lessonId}\`)`, '');
    const of = (persona: Persona) => lesson.runs.filter((run) => run.persona === persona);
    headline.transcripts += new Set(lesson.runs.map((run) => run.persona)).size;

    // 1 and 2: decisions and markers, from Watch.
    body.push('**Decisions and markers (Watch).**', '');
    for (const run of of('watch')) {
      const ground = run.decisions.filter((seen) => seen.family === 'ground click');
      const unmarked = ground.filter((seen) => seen.row.marks.length === 0);
      headline.decisions += run.decisions.length;
      headline.groundDecisions += ground.length;
      headline.unmarkedGround += unmarked.length;
      const families = count(run.decisions, (seen) => seen.family)
        .map(([family, total]) => `${total} ${family}`)
        .join(', ');
      body.push(
        `- ${run.world ?? 'Its world'}: ${run.decisions.length} decisions (${families}). Movement decisions with no step marker: ${unmarked.length} of ${ground.length}.`,
      );
      for (const [prompt, total] of count(unmarked, (seen) => seen.prompt)) {
        body.push(
          `  - no marker ×${total}: "${prompt}" (first at ${where(unmarked.find((seen) => seen.prompt === prompt)!)})`,
        );
      }
      const supporting = count(run.supporting, (input) => input.what)
        .map(([what, total]) => `${what} ×${total}`)
        .join('; ');
      body.push(
        `  - supporting inputs the example makes that no mode ever asks for: ${run.supporting.length}${supporting === '' ? '' : ` (${supporting})`}`,
      );
    }
    body.push('');

    // Guided: held, marked, declined.
    body.push('**Guided, played perfectly: what each decision got.**', '');
    for (const run of of('guided-perfect')) {
      const waited = run.decisions.filter((seen) => seen.heldLater !== null);
      const held = run.decisions.filter(
        (seen) => (seen.row.held !== null || seen.heldLater !== null) && seen.skipped === null,
      );
      const declined = run.decisions.filter((seen) => seen.skipped !== null);
      const neither = run.decisions.filter(
        (seen) => seen.row.held === null && seen.skipped === null && seen.heldLater === null,
      );
      const ground = held.filter((seen) => seen.family === 'ground click');
      const unmarkedHeld = ground.filter((seen) => seen.row.marks.length === 0);
      body.push(
        `- ${run.world ?? 'Its world'}: ${run.decisions.length} decisions met: ${held.length} held, ${declined.length} declined by the binding, ${neither.length} neither. Held movement decisions with no marker: ${unmarkedHeld.length} of ${ground.length}.`,
      );
      for (const [reason, total] of count(declined, (seen) => `${seen.skipped!.kind}: ${seen.skipped!.reason}`)) {
        body.push(`  - declined ×${total} (said by \`skipLine\`, a view model the rail does not draw yet): ${reason}`);
      }
      for (const [text, total] of count(
        waited,
        (seen) => `"${seen.prompt}", held ${seen.heldLater! - seen.tellTick} tick(s) after the example's tell`,
      )) {
        body.push(`  - waited for its moment in the learner's fight ×${total}: ${text}`);
      }
      for (const seen of neither.slice(0, 6))
        body.push(`  - neither held nor declined: "${seen.prompt}" at ${where(seen)}`);
      for (const problem of run.problems) body.push(`  - driver note: ${problem}`);
    }
    body.push('');

    // 4: unclear holds.
    const unclear = new Map<string, { why: string; total: number; first: string }>();
    for (const run of of('guided-perfect')) {
      for (const seen of run.decisions) {
        const instruction = heldInstruction(run, seen);
        if (instruction === null) continue;
        const why = unclearInstruction(seen.family, instruction, seen.row.marks.length > 0);
        if (why === null) continue;
        const key = `"${instruction}" (${seen.family})`;
        const entry = unclear.get(key) ?? { why, total: 0, first: where(seen) };
        entry.total += 1;
        unclear.set(key, entry);
      }
    }
    body.push('**Holds whose instruction does not say what to press or where.**', '');
    if (unclear.size === 0)
      body.push(
        '- None by the rule (a prayer or spell is named; an NPC click has a verb; a ground click has a marked tile).',
      );
    for (const [key, entry] of unclear) {
      headline.unclearHolds += entry.total;
      body.push(`- ${key} ×${entry.total}: ${entry.why} (first at ${entry.first})`);
    }
    body.push('');

    // 3: text replaced too fast.
    body.push('**Text on screen for fewer ticks than it takes to read.**', '');
    let fast = 0;
    for (const run of lesson.runs) {
      for (const channel of CHANNELS) {
        const short = segments(run.rows, channel.read, channel.rail).filter(
          (segment) => !segment.cut && segment.ticks < ticksToRead(segment.text),
        );
        for (const [text, total] of count(short, (segment) => segment.text)) {
          const first = short.find((segment) => segment.text === text)!;
          fast += total;
          if (channel.rail) headline.fastRailLines += total;
          else headline.fastOverhead += total;
          body.push(
            `- ${run.persona}, ${run.world ?? 'its world'}, ${channel.name}: "${text}" (${wordCount(text)} words) shown ${first.ticks} tick${first.ticks === 1 ? '' : 's'}, needs ${ticksToRead(text)} ×${total} (first on tick ${first.tick}; then ${first.next === null ? 'nothing' : `"${first.next}"`})`,
          );
        }
      }
    }
    if (fast === 0) body.push('- None.');
    headline.fastTexts += fast;
    body.push('');

    // 5: nothing shown at a decision.
    body.push('**Decisions where nothing at all was shown on the tell.**', '');
    for (const persona of ['watch', 'guided-perfect', 'guided-holds-only', 'drill-perfect'] as const) {
      for (const run of of(persona)) {
        const blank = run.decisions.filter(shownNothing);
        if (persona.startsWith('guided'))
          headline.nothingShownGuided += persona === 'guided-perfect' ? blank.length : 0;
        const prompts = count(blank, (seen) => seen.prompt)
          .map(([prompt, total]) => `"${prompt}" ×${total}`)
          .join('; ');
        body.push(
          `- ${persona}, ${run.world ?? 'its world'}: ${blank.length} of ${run.decisions.length}${prompts === '' ? '' : `: ${prompts}`}`,
        );
      }
    }
    body.push('');

    // 6: the example against its own goals.
    body.push('**The example against its own goal.**', '');
    for (const facts of lesson.worlds) {
      const failing =
        (facts.withItemStats !== null && !('threw' in facts.withItemStats) && !facts.withItemStats.passed) ||
        (facts.withItemStats !== null && 'threw' in facts.withItemStats);
      if (failing) headline.failingExamples += 1;
      body.push(
        `- ${facts.world ?? 'Its world'}${facts.reliesOnItemStats ? ' (declares `reliesOnItemStats`)' : ''}: with the game’s item stats: ${verdictText(facts.withItemStats)}; without: ${verdictText(facts.withoutItemStats)}.`,
      );
    }
    for (const run of of('drill-perfect')) {
      const outcomes = run.results.map((result) => result.receipt.outcome ?? 'ending').join(', ');
      body.push(
        `- Drill played with the example’s inputs, ${run.world ?? 'its world'}: ${outcomes === '' ? 'nothing settled' : outcomes}.`,
      );
      for (const result of run.results.filter((each) => each.receipt.outcome === 'miss')) {
        body.push(`  - miss: ${result.receipt.evidence}: ${result.receipt.reason}`);
      }
      for (const problem of run.problems) body.push(`  - driver note: ${problem}`);
    }
    for (const run of of('guided-holds-only')) {
      // Each time a note was said: one showing of it, however long it stayed and whatever holds interrupted it.
      const shown = segments(run.rows, (row) => row.noteShown, true);
      const distinct = count(shown, (segment) => segment.text).map(([text, total]) => `"${text}" ×${total}`);
      const stops = run.problems.length > 0 ? ` Driver notes: ${run.problems.join(' ')}` : '';
      if (distinct.length > 0) headline.holdsOnlyMisses += 1;
      body.push(
        `- Guided, holds only, ${run.world ?? 'its world'}: notes said: ${distinct.length === 0 ? 'none' : distinct.join('; ')}.${stops}`,
      );
    }
    body.push('');

    // 7: repeats and contradictions.
    body.push('**Lines said identically twice in a row, and lines that contradict the marker.**', '');
    let odd = 0;
    for (const run of lesson.runs) {
      for (const channel of CHANNELS) {
        const all = segments(run.rows, channel.read, channel.rail);
        const repeats = all.filter((segment, index) => index > 0 && all[index - 1].text === segment.text);
        for (const [text, total] of count(repeats, (segment) => segment.text)) {
          odd += 1;
          body.push(
            `- ${run.persona}, ${run.world ?? 'its world'}, ${channel.name}: "${text}" followed by itself ×${total}`,
          );
        }
      }
    }
    for (const run of of('watch')) {
      for (const seen of run.decisions.filter((each) => each.family === 'ground click')) {
        const from = playerTile(seen.row);
        const mark = seen.row.marks[0]?.tile;
        if (mark === undefined || from === null) continue;
        const clicked = seen.input.kind === 'walk' ? seen.input.to : null;
        if (clicked !== null && (clicked[0] !== mark[0] || clicked[1] !== mark[1])) {
          odd += 1;
          body.push(
            `- watch, ${run.world ?? 'its world'}, ${where(seen)}: the pointer clicks [${clicked[0]},${clicked[1]}] but the marker is on [${mark[0]},${mark[1]}] ("${seen.prompt}")`,
          );
        }
        const said = steppedDirection(seen.row.overhead ?? seen.prompt);
        if (said !== null && (Math.sign(mark[0] - from[0]) !== said[0] || Math.sign(mark[1] - from[1]) !== said[1])) {
          odd += 1;
          body.push(
            `- watch, ${run.world ?? 'its world'}, ${where(seen)}: "${seen.prompt}" but the marker is on [${mark[0]},${mark[1]}] from [${from[0]},${from[1]}]`,
          );
        }
      }
    }
    if (odd === 0) body.push('- None.');
    body.push('');

    // The lines said over the demonstrator's head: only those that can be read, one at a time.
    body.push(
      '**Prompts over the demonstrator’s head (Watch): said, and not said because another line had the time.**',
      '',
    );
    for (const run of of('watch')) {
      const lines = run.narration.filter((line) => line.say !== null);
      const said = lines.filter((line) => line.spoken !== null);
      const unsaid = lines.filter((line) => line.spoken === null);
      const inherited = unsaid.filter((line) => line.inherited);
      const fresh = unsaid.filter((line) => !line.inherited);
      headline.saidPrompts += said.length;
      headline.unsaidInherited += inherited.length;
      headline.unsaidNew += fresh.length;
      body.push(
        `- ${run.world ?? 'Its world'}: ${lines.length} decisions with a line: ${said.length} said, ${inherited.length} not said (inherited from the lesson it builds on), ${fresh.length} not said (new in this lesson).`,
      );
      const winnerOf = (loser: (typeof lines)[number]) =>
        said.find(
          (line) =>
            line.spoken !== null &&
            line.spoken.tick < loser.tellTick + ticksShown(loser.say ?? '') &&
            loser.tellTick < line.spoken.tick + line.spoken.ticks,
        );
      for (const [text, total] of count(fresh, (loser) => {
        const winner = winnerOf(loser);
        const apart = winner === undefined ? '?' : String(Math.abs(loser.tellTick - winner.tellTick));
        return `"${loser.say}" (${wordCount(loser.say ?? '')} words) gave way to "${winner?.say ?? '?'}" (${wordCount(winner?.say ?? '')} words), ${apart} tick(s) apart`;
      })) {
        const first = fresh.find((loser) => text.startsWith(`"${loser.say}"`));
        body.push(`  - new, not said ×${total}: ${text} (first on tick ${first?.tellTick})`);
      }
      for (const [text, total] of count(
        inherited,
        (loser) => `"${loser.say}" gave way to "${winnerOf(loser)?.say ?? '?'}"`,
      )) {
        body.push(`  - inherited, not said ×${total}: ${text}`);
      }
    }
    body.push('');
  }

  out.push('## Headline numbers', '');
  out.push(
    `- Lessons: ${headline.lessons}; transcript files: ${headline.transcripts}.`,
    `- Decisions in the demonstrations (all worlds): ${headline.decisions}, of which ${headline.groundDecisions} are movement decisions; ${headline.unmarkedGround} of those have no step marker.`,
    `- Lines on screen for fewer ticks than they take to read: ${headline.fastTexts} (the rail’s note, a Drill’s miss, a skipped decision: ${headline.fastRailLines}; overhead prompts: ${headline.fastOverhead}).`,
    `- Held decisions whose instruction does not say what to press or where: ${headline.unclearHolds}.`,
    `- Guided played perfectly: decisions where nothing was shown on the tell: ${headline.nothingShownGuided}.`,
    `- Worlds whose example fails its own goal on the engine the app plays (with item stats): ${headline.failingExamples}.`,
    `- Lessons in which a learner who does only what the holds ask is told of a miss or a reminder: ${headline.holdsOnlyMisses}.`,
    `- Watch: overhead prompts shown for less than their reading time: ${headline.fastOverhead}. Prompts said: ${headline.saidPrompts}. Not said because another line had the time: ${headline.unsaidInherited} inherited from the lesson built on, ${headline.unsaidNew} new in their lesson (each listed with the line it gave way to).`,
    '',
  );
  out.push(...body);
  if (observations !== null) out.push(observations.trim(), '');
  return { text: `${out.join('\n')}\n`, headline };
}
