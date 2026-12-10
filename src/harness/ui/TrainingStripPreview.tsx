import { useEffect, useMemo, useRef, useState } from 'react';
import { TECHS } from '../../training/catalog';
import { type TrainingControls, TrainingStrip } from '../../training/components/TrainingStrip';
import type { HelpToggle } from '../../training/help';
import { deepFreeze, practiceOffers, type TrainingSessionView } from '../../training/sessionView';
import { OSRS_TICK_MS } from '../../types/simulation';
import { AUTHORED_TAKES, TRAINING_STRIP_FIXTURES, type TrainingStripFixture } from './trainingStripFixtures';

declare global {
  interface Window {
    /** Every control the previewed strip called, in order, for scripted checks. */
    __trainingStripCalls?: string[];
  }
}

/** The fixture one tick on, as a session would publish it: the cycle advances and wraps, the beat prompt follows. */
function advance(view: TrainingSessionView): TrainingSessionView {
  const cycle = view.cycle;
  if (cycle === null) return view;
  const wraps = cycle.offset + 1 >= cycle.length;
  const offset = wraps ? 0 : cycle.offset + 1;
  const next = cycle.beats.find((beat) => beat.offset >= offset + 1);
  const transport = view.transport;
  return deepFreeze({
    ...view,
    slip: wraps ? null : view.slip,
    cycle: {
      ...cycle,
      offset,
      number: wraps ? cycle.number + 1 : cycle.number,
      decided: wraps ? false : cycle.decided,
    },
    prompt: next ? { text: next.prompt, offset: next.offset, now: next.offset === offset + 1 } : null,
    transport:
      transport === null
        ? null
        : {
            ...transport,
            position: Math.min(transport.position + 1, transport.length - 1),
            captured: Math.min(transport.captured + 1, transport.length),
          },
    tick: view.tick === null ? null : view.tick + 1,
  });
}

/**
 * Dev-only preview of the training strip (`?trainingStrip=<state>`, `&trainingStripTicks=1` to run
 * the clock). Like `StranglePreview`, it mounts the real component over a view of its own: a drill
 * only reaches these states deep in a fight, which the harness must not drive. Help toggles apply,
 * and where the fixture can record (`authoring-*`), so do recording, stopping (a short check, then a
 * usable take) and discarding; every other control is recorded in `window.__trainingStripCalls` and
 * logged.
 */
export function TrainingStripPreview({ fixture, ticks }: { fixture: TrainingStripFixture; ticks: boolean }) {
  const [view, setView] = useState<TrainingSessionView>(TRAINING_STRIP_FIXTURES[fixture]);

  const running = view.phase === 'live' || (view.phase === 'watching' && view.transport?.playing !== false);
  const clockRuns = ticks && running && view.cycle !== null;
  useEffect(() => {
    if (!clockRuns) return;
    const timer = window.setInterval(() => setView((current) => advance(current)), OSRS_TICK_MS);
    return () => window.clearInterval(timer);
  }, [clockRuns]);

  const canRecord = TRAINING_STRIP_FIXTURES[fixture].authoring != null;
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!checking) return;
    const timer = window.setTimeout(() => {
      setChecking(false);
      setView((current) =>
        current.authoring?.state === 'done' && current.authoring.take === null
          ? deepFreeze({ ...current, authoring: { ...current.authoring, take: AUTHORED_TAKES.usable } })
          : current,
      );
    }, 800);
    return () => window.clearTimeout(timer);
  }, [checking]);

  const controls = useMemo<TrainingControls>(() => {
    const record =
      (name: string) =>
      (...args: unknown[]) => {
        const call = args.length > 0 ? `${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})` : `${name}()`;
        window.__trainingStripCalls = [...(window.__trainingStripCalls ?? []), call];
        console.info(`[training strip preview] ${call}`);
      };
    const authoring: TrainingControls['authoring'] = canRecord
      ? {
          record: (world = 0) => {
            record('record')(world);
            setView((current) => {
              const variations = current.authoring?.variations ?? [];
              const name = variations.length > 1 ? variations[world] : undefined;
              return deepFreeze({
                ...current,
                authoring: { state: 'recording', inputs: 0, take: null, variations },
                variation: name === undefined ? null : { name, index: world, count: variations.length },
              });
            });
          },
          stopRecording: () => {
            record('stopRecording')();
            setView((current) =>
              deepFreeze({
                ...current,
                authoring: { ...current.authoring, state: 'done', inputs: 12, take: null },
                variation: null,
              }),
            );
            setChecking(true);
          },
          discardRecording: () => {
            record('discardRecording')();
            setView((current) =>
              deepFreeze({
                ...current,
                authoring: { ...current.authoring, state: 'idle', inputs: 0, take: null },
                variation: null,
              }),
            );
          },
        }
      : undefined;
    return {
      authoring,
      start: record('start'),
      startDrill: record('startDrill'),
      startGuided: record('startGuided'),
      canReview: (id) => TRAINING_STRIP_FIXTURES[fixture].reviewableReceipt === id,
      restart: record('restart'),
      solo: record('solo'),
      guided: record('guided'),
      watch: record('watch'),
      review: record('review'),
      play: record('play'),
      pause: record('pause'),
      step: record('step'),
      seek: record('seek'),
      replay: record('replay'),
      exit: record('exit'),
      setHelp: (toggle: HelpToggle, on: boolean) => {
        record('setHelp')(toggle, on);
        setView((current) =>
          deepFreeze({
            ...current,
            help: { ...current.help, [toggle]: on },
            // As the session does: a drill unit played with the ghost stays assisted after it is turned off.
            assisted: current.mode === 'solo' && ((toggle === 'ghost' && on) || current.assisted),
          }),
        );
      },
    };
  }, [canRecord, fixture]);

  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = new URLSearchParams(window.location.search).get('trainingStripPage');
    const opener =
      page === 'report' || page === 'reasons' || page === 'results'
        ? '.ts-result-key'
        : page === 'options' || page === 'aids'
          ? '[aria-label="Visual aids"]'
          : page === 'recorder'
            ? '.ts-session-nav [aria-expanded]'
            : page === 'error'
              ? '.ts-identity [aria-expanded]'
              : null;
    if (opener) host.current?.querySelector<HTMLButtonElement>(`${opener}[aria-expanded="false"]`)?.click();
    if (page === 'reasons') {
      const frame = requestAnimationFrame(() =>
        host.current?.querySelector<HTMLButtonElement>('.ts-reader [aria-expanded="false"]')?.click(),
      );
      return () => cancelAnimationFrame(frame);
    }
  }, []);
  return (
    <div ref={host} style={{ display: 'contents' }}>
      <TrainingStrip
        view={view}
        controls={controls}
        offersFor={(receipt) => practiceOffers(receipt, TECHS)}
        onWatchLesson={(id) => {
          window.__trainingStripCalls = [...(window.__trainingStripCalls ?? []), `watchLesson(${JSON.stringify(id)})`];
        }}
        authorTools={new URLSearchParams(window.location.search).get('trainingAuthoring') === '1'}
        onLessons={() => window.uiHarness?.open('training')}
      />
    </div>
  );
}
