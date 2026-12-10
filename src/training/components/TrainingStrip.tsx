import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { LauncherIcon } from '../../components/launcher/launcherIcons';
import { CloseButton } from '../../components/ui/CloseButton';
import { HoverHintButton } from '../../components/ui/HoverHintControl';
import { MOBILE_UI_ATTRIBUTE } from '../../components/ui/mobileSheet';
import { OsrsToggle } from '../../components/ui/OsrsToggle';
import { ESC_PRIORITY, useEscapeLayer } from '../../hooks/useEscapeLayer';
import type { TrainingControls } from '../session';

export type { AuthoringControls, TrainingControls } from '../session';

import type { PracticeOffer, ResultReceipt, SkippedBeatView, TrainingSessionView } from '../sessionView';
import { CycleBar } from './CycleBar';
import { Results, receiptTitle } from './Results';
import { StripGlyphIcon } from './stripGlyphs';
import {
  assistedTag,
  cycleVerdict,
  HELP_LABELS,
  heldSkip,
  helpOrder,
  holdWrong,
  missLine,
  noteLine,
  showsTrack,
  skipLine,
  stripMessage,
  syncNote,
  variationLabel,
  watchAgainLabel,
} from './stripModel';
import { TrainingChevron } from './TrainingChevron';
import { Transport } from './Transport';
import { useCueDock } from './useCueDock';
import './TrainingStrip.css';

// Recording a take (development builds only). The leading `import.meta.env.DEV` makes a production
// build drop both, and with them the module and its stylesheet (see src/main.tsx's debug tools).
const AuthoringOptions = import.meta.env.DEV
  ? lazy(() => import('./TrainingAuthoring').then((module) => ({ default: module.AuthoringOptions })))
  : null;
const AuthoringBar = import.meta.env.DEV
  ? lazy(() => import('./TrainingAuthoring').then((module) => ({ default: module.AuthoringBar })))
  : null;

export interface TrainingStripProps {
  view: TrainingSessionView;
  controls: TrainingControls;
  onLessons: () => void;
  authorTools?: boolean;
  offersFor?: (receipt: ResultReceipt) => readonly PracticeOffer[];
  onWatchLesson?: (id: string) => void;
}

const MODE_HINTS = {
  watch: 'Watch the example.',
  guided: 'Play with pauses at each decision.',
  solo: 'Play at full speed. Repeats automatically.',
};

/** Whether the app is in its Mobile layout (`data-mobile-ui` on the root), followed live. */
function useMobileLayout(): boolean {
  const read = () => typeof document !== 'undefined' && document.documentElement.hasAttribute(MOBILE_UI_ATTRIBUTE);
  const [mobile, setMobile] = useState(read);
  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setMobile(root.hasAttribute(MOBILE_UI_ATTRIBUTE)));
    observer.observe(root, { attributes: true, attributeFilter: [MOBILE_UI_ATTRIBUTE] });
    setMobile(root.hasAttribute(MOBILE_UI_ATTRIBUTE));
    return () => observer.disconnect();
  }, []);
  return mobile;
}

function SkipMark({ kind }: { readonly kind: SkippedBeatView['kind'] }) {
  return <StripGlyphIcon glyph={kind === 'satisfied' ? 'check' : 'info'} />;
}

/**
 * A held beat's steps, inline after its lead: done ones checked, the one it waits for numbered in the
 * accent. The part of the beat that needed no answer (`skipped`) leads them, with why.
 */
function HoldSteps({
  steps,
  skipped,
}: {
  readonly steps: readonly { readonly text: string; readonly done: boolean }[];
  readonly skipped: SkippedBeatView | null;
}) {
  const next = steps.findIndex((step) => !step.done);
  const first = skipped === null ? 1 : 2;
  return (
    <span className="ts-steps">
      {skipped !== null && (
        <span className="ts-step" data-state="skipped" data-kind={skipped.kind}>
          <span className="ts-step__mark" aria-hidden="true">
            <SkipMark kind={skipped.kind} />
          </span>
          <span className="ts-step__text">{skipped.reason}</span>
        </span>
      )}
      {steps.map((step, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a beat's steps are fixed for the hold, in order.
          key={index}
          className="ts-step"
          data-state={step.done ? 'done' : index === next ? 'next' : 'later'}
        >
          <span className="ts-step__mark" aria-hidden="true">
            {step.done ? <StripGlyphIcon glyph="check" /> : first + index}
          </span>
          <span className="ts-step__text">
            {step.text}
            {step.done ? <span className="ts-sr"> (done)</span> : null}
          </span>
        </span>
      ))}
    </span>
  );
}

/** The session rail stays anchored; decisions appear only when the clock is waiting.
 * The opened reader holds its receipt object, never a moving index in the session buffer. */
export function TrainingStrip(props: TrainingStripProps) {
  return <Console key={props.view.techId} {...props} />;
}
function Console({ view, controls, onLessons, authorTools, offersFor, onWatchLesson }: TrainingStripProps) {
  const mobile = useMobileLayout();
  const ref = useRef<HTMLElement>(null);
  useCueDock(ref, mobile);
  const [page, setPage] = useState<'aids' | 'recorder' | ResultReceipt | null>(null);
  const [inspectedEnding, setInspectedEnding] = useState(0);
  const [pendingEnding, setPendingEnding] = useState<ResultReceipt | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [authorWorld, setAuthorWorld] = useState(0);
  const latest = view.receipts.at(-1);
  // Retain the unread flag even if its receipt ages out of the rolling results window.
  useEffect(() => {
    const receipt = [...view.receipts].reverse().find((r) => r.ending !== null);
    if (receipt) setPendingEnding(receipt);
  }, [view.receipts]);
  const ending = pendingEnding && pendingEnding.id > inspectedEnding ? pendingEnding : null;
  function select(r: ResultReceipt) {
    setPage(r);
    if (r.ending) setInspectedEnding((id) => Math.max(id, r.id));
  }
  const closePage = useCallback(() => setPage(null), []);
  useEscapeLayer(ESC_PRIORITY.LAUNCHER_MENU, page !== null, () => {
    if (ref.current?.hidden) return false;
    closePage();
  });
  const { phase, mode, actions, transport } = view;
  const aidsOpen = page === 'aids';
  const authoringView = view.authoring ?? null;
  const authoring =
    import.meta.env.DEV && authorTools && !mobile && authoringView && controls.authoring
      ? { authoring: authoringView, controls: controls.authoring }
      : null;
  const assist = assistedTag(view);
  const sync = syncNote(view);
  const variation = variationLabel(view);
  const hold = phase === 'holding' ? view.guided?.hold : null;
  const skipped = heldSkip(view);
  const steps = hold && (skipped || hold.steps.length > 1) ? hold.steps : null;
  const wrong = holdWrong(view);
  const guidedDone = mode === 'guided' && (view.guided?.playedThrough || view.guided?.state === 'done');
  // A reminder's advice, or what Guided says between decisions, in the line an issue takes.
  const miss = missLine(view);
  const note = miss ?? (view.awaitsRestart ? null : (skipLine(view) ?? noteLine(view)));
  const finished = !!transport?.ended && !transport.playing;
  const watchEnded = mode === 'watch' && finished;
  const ready = phase === 'ready' && !guidedDone;
  const isDrill = mode === 'solo';
  const running = phase === 'live' || (phase === 'watching' && !!transport?.playing);
  const repeat = isDrill && (phase === 'live' || phase === 'verdict' || (phase === 'preparing' && !!latest));
  function command(text: string, run: () => void, enabled: boolean, primary = false) {
    return enabled ? (
      <button
        type="button"
        tabIndex={-1}
        className={primary ? 'ts-btn ts-btn--primary' : 'ts-action-key'}
        onClick={() => {
          closePage();
          run();
        }}
      >
        {primary && <StripGlyphIcon glyph="play" />}
        {text}
      </button>
    ) : null;
  }
  const modes = [
    ['watch', 'Watch', controls.watch, actions.watch],
    ['guided', 'Guided', controls.startGuided, actions.guided],
    ['solo', 'Drill', controls.startDrill, actions.solo],
  ] as const;
  const actionsRow =
    phase === 'error'
      ? command('Try again', actions.restart ? controls.restart : controls.solo, actions.restart || actions.solo, true)
      : finished
        ? command(mode === 'watch' ? (watchAgainLabel(view) ?? 'Watch again') : 'Replay miss', controls.play, true)
        : null;
  const verdictMiss = isDrill && phase === 'verdict' && latest?.outcome === 'miss' ? latest : null;
  const issue = phase === 'error' || (phase === 'preparing' && !repeat && !note) ? stripMessage(view) : note;
  // An open unit need not have a receipt yet. Never attach a later slip to the first slip's replay.
  const liveAnchor =
    view.missed &&
    view.review &&
    view.review.tick === view.missed.tick &&
    view.review.sectionId === view.missed.sectionId &&
    view.review.cycle === view.missed.cycle &&
    view.review.reason === view.missed.reason;
  const reviewMiss =
    miss && actions.review && (!!liveAnchor || (verdictMiss && view.reviewableReceipt === verdictMiss.id));
  const next =
    watchEnded && actions.guided
      ? 'guided'
      : ((guidedDone && !view.awaitsRestart) || (mode === 'review' && finished)) && actions.solo
        ? 'solo'
        : null;
  const endingText = view.ending ?? ending?.ending;
  const reviewed = mode === 'review' ? view.receipts.find((r) => r.id === view.reviewableReceipt) : undefined;
  const reader = typeof page === 'object' && page !== null ? page : null;
  const readTarget = ending ?? latest;
  const resultLabel = ending ? 'Phase ended, open results' : latest?.outcome ? `Results, ${latest.outcome}` : 'Results';
  const recorderOpen = !!authoring && page === 'recorder';
  return (
    <section
      ref={ref}
      className="training-strip"
      data-mode={mode}
      data-phase={phase}
      data-layout={mobile ? 'mobile' : 'desktop'}
      data-page={reader ? 'results' : aidsOpen ? 'aids' : recorderOpen ? 'recorder' : undefined}
      data-authoring={authoring?.authoring.state === 'recording' ? 'recording' : undefined}
      aria-label={`Training: ${view.title}`}
      onMouseDown={(e) => {
        if ((e.target as Element).closest('button,[role="slider"]')) e.preventDefault();
      }}
    >
      <nav className="ts-session-nav" aria-label="Training navigation">
        <HoverHintButton
          type="button"
          tabIndex={-1}
          className="ts-text-btn ts-lessons"
          aria-label="Lessons"
          hint={`Change lesson: ${view.title}`}
          onClick={onLessons}
        >
          <span className="ts-lessons__label">
            <TrainingChevron back /> Lessons
          </span>
          <span className="ts-lessons__title">{view.title}</span>
          <svg
            className="ts-lessons__arrow"
            width="9"
            height="6"
            viewBox="0 0 9 6"
            aria-hidden="true"
            focusable="false"
          >
            <path fill="currentColor" d="M0 0h2v1h1v1h1v1h1V2h1V1h1V0h2v2H8v1H7v1H6v1H5v1H4V5H3V4H2V3H1V2H0z" />
          </svg>
        </HoverHintButton>
        {authoring && (
          <button
            type="button"
            tabIndex={-1}
            className="ts-text-btn"
            aria-expanded={recorderOpen}
            onClick={() => setPage(recorderOpen ? null : 'recorder')}
          >
            Recorder
          </button>
        )}
        {(actions.restart || transport) && !view.awaitsRestart && !ready && !finished && phase !== 'error' && (
          <HoverHintButton
            type="button"
            tabIndex={-1}
            className="ts-icon-btn ts-restart-key"
            aria-label={transport ? 'Play from the start' : 'Restart'}
            onClick={() => {
              closePage();
              if (transport) controls.replay();
              else controls.restart();
            }}
          >
            <StripGlyphIcon glyph="restart" />
          </HoverHintButton>
        )}
        <HoverHintButton
          type="button"
          tabIndex={-1}
          className="ts-text-btn ts-exit"
          aria-label="Exit training"
          disabled={!actions.exit}
          onClick={controls.exit}
        >
          <span>
            Exit<span className="ts-exit__context"> training</span>
          </span>
        </HoverHintButton>
      </nav>
      <div className="ts-content">
        {reader ? (
          <Results
            key={reader.id}
            receipt={reader}
            view={view}
            controls={controls}
            select={select}
            close={closePage}
            offers={offersFor?.(reader)}
            onWatchLesson={onWatchLesson}
          />
        ) : aidsOpen ? (
          <div className="ts-options" role="dialog" aria-label="Visual aids">
            <div className="ts-page-head">
              <h3>Visual aids</h3>
              <CloseButton tabIndex={-1} aria-label="Close visual aids" onClick={closePage} />
            </div>
            <div className="ts-options__group">
              {helpOrder(view.mode).map((toggle) => (
                // biome-ignore lint/a11y/noLabelWithoutControl: OsrsToggle renders the labelable switch button.
                <label key={toggle} className="ts-options__row">
                  <span>{HELP_LABELS[toggle]}</span>
                  <OsrsToggle
                    tabIndex={-1}
                    checked={view.help[toggle]}
                    accessibleLabel={HELP_LABELS[toggle]}
                    onChange={(on) => controls.setHelp(toggle, on)}
                  />
                </label>
              ))}
              {isDrill && <p className="ts-options__note">With step markers or the ghost on, a Drill isn't counted.</p>}
              {sync && (
                <p className="ts-options__note">
                  {sync.lead} {sync.text}
                </p>
              )}
            </div>
          </div>
        ) : recorderOpen && AuthoringOptions ? (
          <div role="dialog" aria-label="Recorder">
            <Suspense fallback={null}>
              <AuthoringOptions {...authoring} world={authorWorld} onWorld={setAuthorWorld} onAction={closePage} />
            </Suspense>
          </div>
        ) : (
          <>
            <header
              className="ts-identity"
              key={hold ? stripMessage(view).flashKey : null}
              data-held={!!hold || undefined}
            >
              {hold ? (
                <>
                  <small>Paused</small>
                  {steps ? <HoldSteps steps={steps} skipped={skipped} /> : <h2>{hold.prompt}</h2>}
                  {wrong && <p>{wrong}</p>}
                  {hold.tip && <small className="ts-tip">{hold.tip}</small>}
                </>
              ) : (
                <>
                  {(watchEnded || guidedDone) && <small>{watchEnded ? 'Example finished' : 'Guided finished'}</small>}
                  {mode === 'review' && (
                    <small>
                      {finished ? 'Review finished' : 'Review'}
                      {reviewed && ` · ${receiptTitle(reviewed, view.sectionNames)}`}
                    </small>
                  )}
                  {mode === 'review' && view.review?.evidence ? (
                    <h2>{view.review.evidence}</h2>
                  ) : (
                    <h2 className="ts-lesson-title">{view.title}</h2>
                  )}
                  {ready && <small>Choose a mode</small>}
                  {repeat && phase !== 'verdict' && <small className="ts-repeat">Auto-repeat</small>}
                  {assist && <small>{assist.text}</small>}
                  {mode === 'review' && view.review && !finished && <p>{view.review.reason}</p>}
                  {variation && <small data-testid="training-variation">{variation}</small>}
                  {endingText && (isDrill || view.awaitsRestart) && (
                    <p className="ts-ending">
                      {!view.ending && 'Last fight: '}
                      {endingText}
                    </p>
                  )}
                  {issue && (
                    <p className="ts-message" data-tone={issue.tone}>
                      {issue.lead && <b>{issue.lead} </b>}
                      {issue.text}
                    </p>
                  )}
                  {miss && view.missed?.tip && <small className="ts-tip">{view.missed.tip}</small>}
                  <div className="ts-verdict-keys">
                    {reviewMiss &&
                      command(
                        'Review miss',
                        () => {
                          if (verdictMiss) {
                            if (controls.canReview(verdictMiss.id)) controls.review(verdictMiss.id);
                          } else controls.review();
                        },
                        true,
                      )}
                    {view.awaitsRestart
                      ? command('Play again', controls.restart, actions.restart, true)
                      : repeat &&
                        phase === 'verdict' && (
                          <small className="ts-rearm">
                            Repeats soon<span className="ts-rearm-extra">, or restart now</span>.
                          </small>
                        )}
                  </div>
                  {phase === 'error' && view.error?.detail && (
                    <>
                      <button
                        type="button"
                        tabIndex={-1}
                        className="ts-action-key"
                        aria-expanded={detailsOpen}
                        onClick={() => setDetailsOpen(!detailsOpen)}
                      >
                        Details
                      </button>
                      {detailsOpen && <pre className="ts-detail">{view.error.detail}</pre>}
                    </>
                  )}
                </>
              )}
            </header>
            {view.cycle && view.help.rhythmBar && showsTrack(view) && (
              <div className="ts-rhythm">
                <CycleBar
                  cycle={view.cycle}
                  prompt={view.prompt}
                  verdict={cycleVerdict(view, view.cycle)}
                  running={running}
                  tickMs={view.tickMs}
                />
              </div>
            )}
            {next && (
              <div className="ts-next">
                {command(
                  next === 'guided' ? 'Start Guided' : mode === 'review' ? 'Back to Drill' : 'Start Drill',
                  next === 'guided' ? controls.startGuided : controls.startDrill,
                  true,
                  true,
                )}
                <p>{MODE_HINTS[next]}</p>
                {guidedDone && <small>Try it without help, or turn on Step markers in Visual aids.</small>}
              </div>
            )}
            {actionsRow && <div className="ts-actions">{actionsRow}</div>}
            {AuthoringBar && authoring && authoring.authoring.state !== 'idle' && (
              <Suspense fallback={null}>
                <AuthoringBar {...authoring} optionsOpen={false} world={authorWorld} />
              </Suspense>
            )}
          </>
        )}
      </div>
      {!page && transport && !finished && <Transport transport={transport} controls={controls} />}
      <footer className="ts-rail ts-tools">
        <fieldset className="ts-mode-switch" aria-label="Training mode">
          {modes.map(([key, label, run, enabled]) => {
            const selected = mode === key && !ready && !guidedDone;
            return (
              <HoverHintButton
                key={key}
                type="button"
                tabIndex={-1}
                aria-pressed={selected}
                aria-label={label}
                hint={view.awaitsRestart && key === 'solo' ? 'Play at full speed.' : MODE_HINTS[key]}
                disabled={!enabled || selected}
                onClick={() => {
                  closePage();
                  run();
                }}
              >
                {label}
              </HoverHintButton>
            );
          })}
        </fieldset>
        {(readTarget || (isDrill && !ready)) && (
          <HoverHintButton
            type="button"
            tabIndex={-1}
            className="ts-result-key"
            aria-label={resultLabel}
            aria-expanded={!!reader}
            disabled={!readTarget}
            onClick={() => (reader ? closePage() : readTarget && select(readTarget))}
          >
            <span data-outcome={ending ? 'ending' : latest?.outcome}>
              <StripGlyphIcon glyph="results" />
            </span>
            <span className="ts-tool-label">Results</span>
          </HoverHintButton>
        )}
        <HoverHintButton
          type="button"
          tabIndex={-1}
          className="ts-text-btn ts-aids-key"
          aria-label="Visual aids"
          aria-expanded={aidsOpen}
          onClick={() => setPage(aidsOpen ? null : 'aids')}
        >
          <LauncherIcon glyph="modifiers" />
          <span className="ts-tool-label">Visual aids</span>
        </HoverHintButton>
      </footer>
    </section>
  );
}
