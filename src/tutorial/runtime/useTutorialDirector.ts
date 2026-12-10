import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { EncounterCompletionOwnership } from '../../core/encounters/types';
import type { SimulationEngine } from '../../core/SimulationEngine';
import type { Coordinate } from '../../types/simulation';
import { getTutorialById } from '../content';
import { loadTutorialProgress, resetTutorialProgress, saveTutorialProgress } from '../persistence';
import { SpotlightRunner } from './SpotlightRunner';

/** What the host (App.tsx) gives the tours, and the completion owner Tutorial Mode implies. */
export interface UseTutorialDirectorParams {
  isTouchOnly: boolean;
  engineRef: React.MutableRefObject<SimulationEngine>;
  completionOwnership: EncounterCompletionOwnership;
  /** The wiring's tutorial hold, which freezes the running tick at the moment it is set. */
  setTutorialPaused: (paused: boolean) => void;
  setTargetTile: (tile: Coordinate | null) => void;
  /** Called first whenever a tour starts, so another runner (training) can end. */
  onStart?: () => void;
  /** Whether another runner (training) holds `engine`'s completion owner; the hook then never writes it. */
  holdsCompletion?: (engine: SimulationEngine) => boolean;
}

/** The completion owner the host gives an engine: Tutorial Mode's run, or the encounter's own. */
export function tutorialCompletionOwnership(tutorialMode: boolean): EncounterCompletionOwnership {
  return tutorialMode ? 'external-owned' : 'encounter-owned';
}

export interface UseTutorialDirectorReturn {
  isActive: boolean;
  /** The tour that is running or suspended now, or null: the host uses it to resume, not restart, the same one. */
  activeTutorialId: string | null;
  spotlightActive: boolean;
  /**
   * The element the running spotlight step points at, or null. The host keeps it on screen:
   * the Mobile pop-out opens for a step that points into it (mobileMenuState).
   */
  spotlightTarget: Element | null;
  startTutorial: (tutorialId: string, opts?: { forceRestart?: boolean }) => void;
  exitTutorial: () => void;
}

export function useTutorialDirector(params: UseTutorialDirectorParams): UseTutorialDirectorReturn {
  const { isTouchOnly, engineRef, completionOwnership } = params;

  const onStartRef = useRef(params.onStart);
  onStartRef.current = params.onStart;
  const [spotlightActive, setSpotlightActive] = useState(false);
  const [spotlightTarget, setSpotlightTarget] = useState<Element | null>(null);
  const [activeTutorialId, setActiveTutorialIdState] = useState<string | null>(null);
  // Ref mirror of activeTutorialId so the spotlight runner's persistent
  // onStepHighlighted / onDestroyed callbacks (built once at runner
  // construction) can read the current id even after subsequent re-renders.
  // Closing over the React state would freeze the id at runner-construction
  // time, leaking progress into the wrong tutorial when the user switches.
  const activeTutorialIdRef = useRef<string | null>(null);
  const setActiveTutorialId = useCallback((id: string | null) => {
    activeTutorialIdRef.current = id;
    setActiveTutorialIdState(id);
  }, []);

  // Every start and exit (and unmount) lifts the tutorial hold and drops a queued walk: a tour
  // started from Settings over Tutorial Mode runs the sim, and leaving Tutorial Mode (App's
  // `exitTutorialMode` ends any tour first) keeps no walk clicked inside it.
  const hostRef = useRef({ setTutorialPaused: params.setTutorialPaused, setTargetTile: params.setTargetTile });
  hostRef.current = { setTutorialPaused: params.setTutorialPaused, setTargetTile: params.setTargetTile };
  const releaseHostRun = useCallback(() => {
    hostRef.current.setTutorialPaused(false);
    hostRef.current.setTargetTile(null);
  }, []);

  const currentEngine = engineRef.current;
  const holdsCompletionRef = useRef(params.holdsCompletion);
  holdsCompletionRef.current = params.holdsCompletion;
  useLayoutEffect(() => {
    if (holdsCompletionRef.current?.(currentEngine)) return;
    currentEngine.setCompletionOwnership(completionOwnership);
  }, [completionOwnership, currentEngine]);

  useEffect(() => releaseHostRun, [releaseHostRun]);

  const spotlightRunnerRef = useRef<SpotlightRunner | null>(null);

  const ensureSpotlightRunner = useCallback((): SpotlightRunner => {
    if (!spotlightRunnerRef.current) {
      spotlightRunnerRef.current = new SpotlightRunner({
        onStepHighlighted: (step, visitedSteps, element) => {
          setSpotlightTarget(element);
          const id = activeTutorialIdRef.current;
          if (id) {
            saveTutorialProgress(id, { lastStep: step, completed: false, completedSteps: visitedSteps });
          }
        },
        onDestroyed: ({ reachedLastStep, lastStep, visitedSteps }) => {
          setSpotlightActive(false);
          setSpotlightTarget(null);
          const id = activeTutorialIdRef.current;
          if (id) {
            saveTutorialProgress(id, {
              lastStep,
              completed: reachedLastStep,
              completedSteps: visitedSteps,
            });
          }
          setActiveTutorialId(null);
        },
        commitSync: flushSync,
      });
    }
    return spotlightRunnerRef.current;
  }, [setActiveTutorialId]);

  useEffect(() => {
    return () => {
      spotlightRunnerRef.current?.destroy();
      spotlightRunnerRef.current = null;
    };
  }, []);

  const startTutorial = useCallback(
    (tutorialId: string, opts?: { forceRestart?: boolean }) => {
      const tutorial = getTutorialById(tutorialId);
      if (!tutorial) return;
      // The runners are mutually exclusive.
      onStartRef.current?.();
      releaseHostRun();
      // Tear down any prior runtime BEFORE flipping the active id. The
      // spotlight runner's onDestroyed runs synchronously inside .destroy()
      // / .start(), so updating the id first would cause the old runner's
      // last persisted progress to be saved against the NEW tutorial's id
      // (and to clear the new id back to null).
      spotlightRunnerRef.current?.destroy();
      setSpotlightActive(false);
      setActiveTutorialId(tutorialId);

      const forceRestart = opts?.forceRestart ?? false;
      if (forceRestart) resetTutorialProgress(tutorialId);
      const savedProgress = forceRestart ? null : loadTutorialProgress(tutorialId);
      const isReplay = savedProgress?.completed ?? false;
      const resumeFromStep = !isReplay && savedProgress ? Math.max(0, savedProgress.lastStep) : 0;

      const runner = ensureSpotlightRunner();
      // The chrome a tour pins must be on screen before the runner filters the steps against the
      // live DOM: the desktop menu shows only while a tour is up (TopChrome `menu.pinned`), and
      // its entries' skipIfMissing steps would otherwise be dropped for the whole run.
      flushSync(() => setSpotlightActive(true));
      const started = runner.start({
        steps: tutorial.steps,
        resumeFromStep,
        isReplay,
        isTouchOnly,
        visitedSteps: forceRestart ? undefined : savedProgress?.completedSteps,
      });
      if (!started) {
        // Every step was filtered out (e.g. all desktopOnly on a touch
        // device) — no Driver.js UI mounted. Don't leave the chrome thinking
        // a tutorial is active; clear what we optimistically set above.
        setSpotlightActive(false);
        setActiveTutorialId(null);
      }
    },
    [ensureSpotlightRunner, isTouchOnly, releaseHostRun, setActiveTutorialId],
  );

  const exitTutorial = useCallback(() => {
    spotlightRunnerRef.current?.destroy();
    setSpotlightActive(false);
    releaseHostRun();
    setActiveTutorialId(null);
  }, [releaseHostRun, setActiveTutorialId]);

  return {
    isActive: spotlightActive,
    activeTutorialId: spotlightActive ? activeTutorialId : null,
    spotlightActive,
    spotlightTarget: spotlightActive ? spotlightTarget : null,
    startTutorial,
    exitTutorial,
  };
}
