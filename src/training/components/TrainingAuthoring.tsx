import { Fragment, useEffect, useRef, useState } from 'react';
import type { AuthoredTake, AuthoringView, CycleDisagreement, FrameDifference } from '../sessionView';
import { StripGlyphIcon } from './stripGlyphs';
import type { AuthoringControls } from './TrainingStrip';
import './TrainingAuthoring.css';

/**
 * Recording a take by playing, for contributors (development builds only). TrainingStrip loads this
 * module lazily behind `import.meta.env.DEV`, so a production build carries none of it.
 *
 * - `AuthoringOptions`: the Recorder page, only when the contributor opts in at launch.
 * - `AuthoringBar`: once recording starts, a row at the foot of the strip (the drill above it stays
 *   playable), and when the recording is done, the take in a section the strip opens below that row.
 *   Options, a popover under the strip, folds the section away while it is open.
 */

interface AuthoringProps {
  readonly authoring: AuthoringView;
  readonly controls: AuthoringControls;
  /** The world recorded, as an index into `authoring.variations` (0 for a Tech without them). */
  readonly world: number;
}

/** The name of the world recorded, for a Tech with several; null otherwise. */
function worldName(authoring: AuthoringView, world: number): string | null {
  const variations = authoring.variations ?? [];
  return variations.length > 1 ? (variations[world] ?? null) : null;
}

type TakeVerdict = 'checking' | 'usable' | 'not-usable' | 'no-take';

function takeVerdict(take: AuthoredTake | null): TakeVerdict {
  if (take === null) return 'checking';
  if (take.snippet === null) return 'no-take';
  return take.usable ? 'usable' : 'not-usable';
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const ROW_LEADS = {
  checking: 'Take recorded',
  usable: 'Take usable',
  'not-usable': 'Take not usable',
  'no-take': 'No take',
} as const satisfies Record<TakeVerdict, string>;

const VERDICT_GLYPH = {
  checking: 'info',
  usable: 'check',
  'not-usable': 'cross',
  'no-take': 'cross',
} as const;

/** The Options entry: start a recording, stop it, or record again. */
export function AuthoringOptions({
  authoring,
  controls,
  world,
  onWorld,
  onAction,
}: AuthoringProps & { readonly onWorld: (world: number) => void; readonly onAction: () => void }) {
  const recording = authoring.state === 'recording';
  const variations = authoring.variations ?? [];
  return (
    <section className="ts-options__group ts-author" aria-label="Record a take">
      <h3 className="ts-options__heading">Record a take</h3>
      <p className="ts-author__hint">
        {recording
          ? 'Recording. It ends with the attempt, or when you stop it. Restarting or switching mode discards it.'
          : 'Play the situation correctly once. You get its take as TypeScript for the Tech file, checked against the goal.'}
      </p>
      {!recording && variations.length > 1 && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset's UA box fights the stacked choices.
        <div className="ts-author__worlds" role="group" aria-label="Fight to record">
          <span className="ts-author__worlds-label">Fight to record</span>
          {variations.map((name, index) => (
            <button
              tabIndex={-1}
              key={name}
              type="button"
              className="ts-author__world"
              aria-pressed={index === world}
              onClick={() => onWorld(index)}
            >
              <span className="ts-author__world-mark" aria-hidden="true" />
              {name}
            </button>
          ))}
        </div>
      )}
      <button
        tabIndex={-1}
        type="button"
        className="ts-btn ts-author__action"
        onClick={() => {
          if (recording) controls.stopRecording();
          else controls.record(world);
          onAction();
        }}
      >
        <StripGlyphIcon glyph={recording ? 'stop' : 'record'} />
        {recording ? 'Stop recording' : authoring.state === 'done' ? 'Record again' : 'Start recording'}
      </button>
    </section>
  );
}

/** The recording row at the foot of the strip, and the finished take below it. Rendered unless `idle`. */
export function AuthoringBar({
  authoring,
  controls,
  world,
  optionsOpen,
}: AuthoringProps & { readonly optionsOpen: boolean }) {
  const [hidden, setHidden] = useState(false);
  const recording = authoring.state === 'recording';
  useEffect(() => {
    if (recording) setHidden(false);
  }, [recording]);

  const verdict = takeVerdict(authoring.take);
  const inputs = count(authoring.inputs, 'input', 'inputs');
  const name = worldName(authoring, world);
  return (
    <>
      <div className="ts-rec" data-state={recording ? 'recording' : verdict}>
        <span className="ts-rec__mark" aria-hidden="true">
          {recording ? <span className="ts-rec__dot" /> : <StripGlyphIcon glyph={VERDICT_GLYPH[verdict]} />}
        </span>
        <p className="ts-rec__text" role="status">
          <b className="ts-rec__lead">{recording ? 'Recording a take' : ROW_LEADS[verdict]}</b>
          <span className="ts-rec__meta">
            {name !== null && (
              <>
                {' · '}
                <span className="ts-rec__world">{name}</span>
              </>
            )}
            {' · '}
            {inputs}
            {recording && name === null ? ' · ends with the attempt' : null}
          </span>
        </p>
        {recording ? (
          <button tabIndex={-1} type="button" className="ts-btn ts-rec__stop" onClick={() => controls.stopRecording()}>
            <StripGlyphIcon glyph="stop" />
            Stop
          </button>
        ) : (
          <button
            tabIndex={-1}
            type="button"
            className="ts-text-btn"
            aria-expanded={!hidden}
            onClick={() => setHidden((value) => !value)}
          >
            {hidden ? 'Show take' : 'Hide take'}
          </button>
        )}
        <button
          tabIndex={-1}
          type="button"
          className="ts-text-btn ts-rec__discard"
          onClick={() => controls.discardRecording()}
        >
          Discard
        </button>
      </div>
      {!recording && !hidden && !optionsOpen && <TakePanel authoring={authoring} controls={controls} world={world} />}
    </>
  );
}

/** The finished take: whether it is usable and why, what was rejected, the snippet, and the report. */
function TakePanel({ authoring, controls, world }: AuthoringProps) {
  const take = authoring.take;
  const verdict = takeVerdict(take);
  const goalFailure = take?.goal?.passed === false ? take.goal : null;
  const difference = take?.firstDifference ?? null;
  const reasons = [
    goalFailure && `It fails the goal on tick ${goalFailure.tick}: ${goalFailure.reason}`,
    difference && differenceSentence(difference),
  ].filter((reason): reason is string => reason !== null);
  // A take that is not usable for a reason the fields do not carry (it could not be performed, say):
  // the report says why, so it leads instead of closing the panel.
  const reportLeads = verdict === 'not-usable' && reasons.length === 0;

  return (
    <section className="ts-take" data-verdict={verdict} aria-label="Recorded take">
      <div className="ts-take__verdict">
        <span className="ts-take__icon" aria-hidden="true">
          <StripGlyphIcon glyph={VERDICT_GLYPH[verdict]} />
        </span>
        <div className="ts-take__summary" aria-live="polite">
          <p className="ts-take__headline">
            <b className="ts-take__lead">{HEADLINE_LEADS[verdict]}</b> {headlineText(verdict, take, reasons)}
          </p>
          {difference !== null && (
            <>
              {reasons.length > 1 && <p className="ts-take__reason">{reasons[1]}</p>}
              <DifferenceValues difference={difference} />
            </>
          )}
          {reportLeads && take !== null && <ReportLines lines={take.report} />}
        </div>
      </div>

      {take !== null && take.rejected.length > 0 && (
        <section className="ts-take__section" aria-label="Rejected inputs">
          <h4 className="ts-take__heading">Rejected inputs</h4>
          <ul className="ts-take__rejected">
            {take.rejected.map((input, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two inputs of one type can be rejected on one tick.
              <li key={index} className="ts-take__reject">
                <span className="ts-take__tick">Tick {input.tick}</span>
                <code className="ts-take__mono">{input.type}</code>
                <span className="ts-take__why">{input.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {take !== null && take.disagreements.length > 0 && (
        <section className="ts-take__section" aria-label="Cycles played differently">
          <h4 className="ts-take__heading">Cycles played differently</h4>
          <p className="ts-take__note">
            The take uses the first cycle of each section. Check that the later ones were not slips.
          </p>
          {take.disagreements.map((disagreement) => (
            <Disagreement key={`${disagreement.spanId}-${disagreement.cycle}`} disagreement={disagreement} />
          ))}
        </section>
      )}

      {take?.snippet != null && <Snippet key={take.snippet} snippet={take.snippet} usable={take.usable} />}

      {take !== null && !reportLeads && (
        <section className="ts-take__section" aria-label="Report">
          <h4 className="ts-take__heading">Report</h4>
          <ReportLines lines={take.report} />
        </section>
      )}

      <div className="ts-take__foot">
        <button tabIndex={-1} type="button" className="ts-btn" onClick={() => controls.record(world)}>
          <StripGlyphIcon glyph="record" />
          Record again
        </button>
        <button
          tabIndex={-1}
          type="button"
          className="ts-text-btn ts-rec__discard"
          onClick={() => controls.discardRecording()}
        >
          Discard
        </button>
      </div>
    </section>
  );
}

const HEADLINE_LEADS = {
  checking: 'Checking the take.',
  usable: 'Usable.',
  'not-usable': 'Not usable.',
  'no-take': 'No take.',
} as const satisfies Record<TakeVerdict, string>;

function headlineText(verdict: TakeVerdict, take: AuthoredTake | null, reasons: readonly string[]): string {
  switch (verdict) {
    case 'checking':
      return 'It is played back against the goal and compared with what you played.';
    case 'usable':
      return take !== null && take.disagreements.length > 0
        ? 'It passes the goal and plays back exactly as you played, but later cycles went differently: check them before you paste it.'
        : 'It passes the goal and plays back exactly as you played. Paste it into the Tech file, then mark each decision.';
    case 'no-take': {
      const rejected = take?.rejected.length ?? 0;
      return `${rejected === 1 ? '1 recorded input cannot' : `${rejected} recorded inputs cannot`} be part of a take, so there is no snippet. Record it again without them.`;
    }
    case 'not-usable':
      return reasons[0] ?? 'Why is in the report below.';
  }
}

function differenceSentence(difference: FrameDifference): string {
  return difference.field === 'recording'
    ? `It does not play back as you played: they part on tick ${difference.tick}.`
    : `It does not play back as you played: from tick ${difference.tick}, its ${difference.field} differs.`;
}

/** The two sides of the first frame difference, as the take performed it and as it was played. */
function DifferenceValues({ difference }: { readonly difference: FrameDifference }) {
  // `recording` carries words ("the attempt had ended"); every other field, a frame value.
  const Value = difference.field === 'recording' ? 'span' : 'code';
  return (
    <dl className="ts-take__diff">
      <dt>Take</dt>
      <dd>
        <Value className={Value === 'code' ? 'ts-take__mono' : undefined}>{difference.take}</Value>
      </dd>
      <dt>Played</dt>
      <dd>
        <Value className={Value === 'code' ? 'ts-take__mono' : undefined}>{difference.played}</Value>
      </dd>
    </dl>
  );
}

function Disagreement({ disagreement }: { readonly disagreement: CycleDisagreement }) {
  const { spanId, cycle, onlyFirst, onlyThis, reordered } = disagreement;
  const inputs = (list: readonly string[]) =>
    list.length === 0 ? (
      <span className="ts-take__why">nothing</span>
    ) : (
      list.map((input, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the same input can repeat in one cycle.
        <code key={index} className="ts-take__mono ts-take__input">
          {input}
        </code>
      ))
    );
  return (
    <div className="ts-take__cycle">
      <p className="ts-take__cycle-name">
        {spanId === 'entry' ? (
          'Entry'
        ) : (
          <>
            Section <code className="ts-take__mono">{spanId}</code>
          </>
        )}
        , cycle {cycle}
      </p>
      <dl className="ts-take__diff">
        {onlyFirst.length + onlyThis.length > 0 && (
          <>
            <dt>Only cycle 1</dt>
            <dd>{inputs(onlyFirst)}</dd>
            <dt>Only cycle {cycle}</dt>
            <dd>{inputs(onlyThis)}</dd>
          </>
        )}
        {reordered.map(({ offset, first, played }) => (
          <Fragment key={offset}>
            <dt>Cycle 1, offset {offset}, in order</dt>
            <dd>{inputs(first)}</dd>
            <dt>
              Cycle {cycle}, offset {offset}, in order
            </dt>
            <dd>{inputs(played)}</dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

function ReportLines({ lines }: { readonly lines: readonly string[] }) {
  return (
    <ul className="ts-take__report">
      {lines.map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: report lines are positional and can repeat.
        <li key={index}>{line}</li>
      ))}
    </ul>
  );
}

/** The take's source, selectable as text, with a one-press copy. */
function Snippet({ snippet, usable }: { readonly snippet: string; readonly usable: boolean }) {
  const codeRef = useRef<HTMLPreElement>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (copy !== 'copied') return;
    const timer = window.setTimeout(() => setCopy('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [copy]);

  const selectCode = () => {
    const code = codeRef.current;
    const selection = window.getSelection();
    if (code === null || selection === null) return;
    selection.selectAllChildren(code);
  };
  const onCopy = () => {
    const clipboard = navigator.clipboard;
    if (clipboard === undefined) {
      selectCode();
      setCopy('failed');
      return;
    }
    clipboard.writeText(snippet).then(
      () => setCopy('copied'),
      () => {
        selectCode();
        setCopy('failed');
      },
    );
  };

  return (
    <section className="ts-take__section" aria-label="Snippet">
      <div className="ts-take__snippet-head">
        <h4 className="ts-take__heading">{usable ? 'Snippet' : 'Snippet, not ready to paste'}</h4>
        <button tabIndex={-1} type="button" className="ts-btn ts-take__copy" data-copy={copy} onClick={onCopy}>
          <StripGlyphIcon glyph={copy === 'copied' ? 'check' : 'copy'} />
          {copy === 'copied' ? 'Copied' : 'Copy'}
        </button>
      </div>
      {copy === 'failed' && (
        <p className="ts-take__note" role="status">
          The clipboard could not be reached, so the snippet is selected: copy it from there.
        </p>
      )}
      <pre ref={codeRef} className="ts-take__code" data-usable={usable ? 'true' : 'false'}>
        {snippet}
      </pre>
    </section>
  );
}
