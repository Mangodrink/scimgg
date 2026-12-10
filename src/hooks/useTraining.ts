import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReplayFrame } from '../core/ReplayRecorder';
import type { WorldToClient } from '../render/components/worldToClient';
import type { GhostActorInput } from '../render/ghost/ghostActorInput';
import type { StepMarksInput } from '../render/ghost/stepMarksInput';
import type { PlayerSpeechInput } from '../render/overlay/overheadSpeech';
import type { Authoring } from '../training/authoring';
import { TECHS } from '../training/catalog';
import type { Tech } from '../training/model';
import { type TrainingControls, TrainingSession } from '../training/session';
import {
  type PracticeOffer,
  practiceOffers,
  type ResultReceipt,
  type TrainingSessionView,
} from '../training/sessionView';
import type { SimulationState } from '../types/simulation';
import type { TileMarker } from '../types/tileMarkers';
import type { GamePanelTab } from './keybindStore';
import { GhostInputSource } from './trainingGhost';
import { AppTrainingHost, type TrainingRunSeam } from './trainingHost';
import {
  createPointerTargetResolver,
  displayedTickOf,
  type TooltipProbe,
  type TrainingPointerSupport,
} from './trainingPointer';
import { demonstratorSpeech, GUIDED_PAUSE_SPEECH } from './trainingSpeech';
import { stepMarksInput } from './trainingStepMarks';

/**
 * How a Tech opens: `solo` prepares Drill and waits at ready for the learner's Start; `watch` plays
 * the demonstration; `drill` and `guided` start that mode as soon as the preparation succeeds;
 * `preview` loops the demonstration beside a menu that shows the lesson (see {@link UseTrainingReturn.endPreview}).
 */
export type TrainingStartMode = 'solo' | 'watch' | 'drill' | 'guided' | 'preview';

export interface UseTrainingParams {
  /** `useSimulationWiring`'s `training`. */
  readonly seam: TrainingRunSeam;
  /** The encounter the scene has settled on, or null while one loads. */
  readonly settledEncounterKind: string | null;
  /** Enters an encounter the ordinary way (the player's own setup); training prepares it once settled. */
  readonly enterEncounter: (kind: string) => void;
  /** Ends a running tutorial or tour before a session starts: the runners are mutually exclusive. */
  readonly onBeforeStart: () => void;
  /** The render loop's interpolated tick (`TickProgressStore`), for the pointer's sub-tick fraction. */
  readonly tickProgress: { readonly getSnapshot: () => number };
  /**
   * The live fight's state as the app last published it (`useSimulationWiring`'s `simulationState`):
   * what a drill's scene shows, for the pointer's displayed tick and its NPC and ground-item targets.
   */
  readonly liveState: SimulationState;
  /**
   * Shows a side-panel tab with the side panel open, as its keybind does (`GamePanelTabStore.show`):
   * the pointer's press on a tab. Presentation only: nothing reaches input or a recording.
   */
  readonly showGamePanelTab: (tab: GamePanelTab) => void;
  readonly techs?: readonly Tech[];
}

export interface UseTrainingReturn {
  /** The running session's view; null when none runs. */
  readonly view: TrainingSessionView | null;
  readonly controls: TrainingControls | null;
  readonly runningTechId: string | null;
  /** A session runs, or one waits for its encounter to load. */
  readonly active: boolean;
  /** A session waits for its encounter to load. */
  readonly pending: boolean;
  readonly startTech: (techId: string, mode: TrainingStartMode) => void;
  readonly offersFor: (receipt: ResultReceipt) => readonly PracticeOffer[];
  /** Ends the session (or a pending start) and leaves training. A no-op when none. */
  readonly end: () => void;
  /** A preview runs, or waits for its encounter to load. */
  readonly previewing: boolean;
  /** As {@link end}, only for a preview (running or pending): a start that replaced it is left alone. */
  readonly endPreview: () => void;
  /** The frame Watch or Review shows instead of the live fight; null for the fight. */
  readonly presentedFrame: ReplayFrame | null;
  /** The Tech's static places, while the learner's marked-tiles help is on. */
  readonly placeMarkers: TileMarker[];
  /**
   * The renderer's ghost from the running session's example track; null when none runs. One object
   * while nothing in it changes (re-derived as the view publishes, at most once per tick), so the
   * scene rebuilds the ghost only when its source does.
   */
  readonly ghostActor: GhostActorInput | null;
  /** The floor marks where to step, when the session shows them (see `TrainingSessionView.stepMarks`). */
  readonly stepMarks: StepMarksInput | null;
  /**
   * The local player's overhead line: the demonstrator's timed prompts in Watch or a steady state
   * label while Guided waits for the learner. Never a chat message.
   */
  readonly playerSpeech: PlayerSpeechInput | null;
  /** For the pointer presenter: the track, the displayed tick and the target resolver. Stable. */
  readonly pointer: TrainingPointerSupport;
  /** For the world views (`Grid`'s `onWorldToClientChange`): where the pointer's world targets project. Stable. */
  readonly onWorldToClientChange: (project: WorldToClient | null) => void;
  /** For `Grid`'s `onTooltipProbeChange`: the hover text under the pointer. Stable. */
  readonly onTooltipProbeChange: (probe: TooltipProbe | null) => void;
}

interface Running {
  readonly tech: Tech;
  readonly session: TrainingSession<ReplayFrame>;
  readonly host: AppTrainingHost;
  readonly ghost: GhostInputSource;
  /** Opened as a preview (`startTech(id, 'preview')`). */
  readonly preview: boolean;
}

/** Numbers sessions, so one session's ghost identities never repeat another's. */
let sessionSerial = 0;

const NO_VIEW = (): TrainingSessionView | null => null;
const NO_SUBSCRIPTION = (): (() => void) => () => {};
export function lessonPlaceMarkers(lesson?: Pick<Tech, 'places' | 'cuePlaces'>): TileMarker[] {
  return (lesson?.places ?? []).map(([x, y]) => {
    const cue = lesson?.cuePlaces?.some(([cx, cy]) => x === cx && y === cy);
    // The picker's Rose is distinct from gold step marks, cyan actor outlines and the pale wave.
    return { x, y, color: cue ? '#FF6BAE' : '#FFD700', opacity: 0.9, ...(cue && { fillOpacity: 0.2 }) };
  });
}

/**
 * At most one training session over the mounted fight. A Tech whose encounter is not the settled
 * scene enters it first, as encounter tutorials do, and starts once it has settled. Leaving the
 * Tech's encounter by any route ends the session.
 */
export function useTraining({
  seam,
  settledEncounterKind,
  enterEncounter,
  onBeforeStart,
  tickProgress,
  liveState,
  showGamePanelTab,
  techs = TECHS,
}: UseTrainingParams): UseTrainingReturn {
  const [running, setRunning] = useState<Running | null>(null);
  const runningRef = useRef<Running | null>(null);
  const [pending, setPendingState] = useState<{ readonly tech: Tech; readonly mode: TrainingStartMode } | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  /** Kept in the ref at once, so a later call in the same handler sees it (`endPreview` after a start). */
  const setPending = useCallback((next: { readonly tech: Tech; readonly mode: TrainingStartMode } | null) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);
  /** Whether the pending Tech's encounter has started loading, so settling elsewhere drops the start. */
  const loadingSeenRef = useRef(false);
  const [presentedFrame, setPresentedFrame] = useState<ReplayFrame | null>(null);
  // Read by the pointer's accessors between renders.
  const presentedFrameRef = useRef(presentedFrame);
  presentedFrameRef.current = presentedFrame;
  const tickProgressRef = useRef(tickProgress);
  tickProgressRef.current = tickProgress;
  const liveStateRef = useRef(liveState);
  liveStateRef.current = liveState;
  const showGamePanelTabRef = useRef(showGamePanelTab);
  showGamePanelTabRef.current = showGamePanelTab;
  const worldToClientRef = useRef<WorldToClient | null>(null);
  /** Development builds: authoring by playing, loaded on mount and lent to each session made after. */
  const authoringRef = useRef<Authoring | undefined>(undefined);
  useEffect(() => {
    // A block under the literal guard, so a production build drops the module and its chunk.
    if (import.meta.env.DEV) {
      let mounted = true;
      void import('../training/authoring').then(({ createAuthoring }) => {
        if (mounted) authoringRef.current = createAuthoring((play) => seam.preRoll(play));
      });
      return () => {
        mounted = false;
      };
    }
  }, [seam]);
  const onWorldToClientChange = useCallback((project: WorldToClient | null) => {
    worldToClientRef.current = project;
  }, []);
  const tooltipProbeRef = useRef<TooltipProbe | null>(null);
  const onTooltipProbeChange = useCallback((probe: TooltipProbe | null) => {
    tooltipProbeRef.current = probe;
  }, []);

  /** Cuts the current session off without leaving: the next one takes the run over, or the app is going. */
  const retire = useCallback(() => {
    const current = runningRef.current;
    runningRef.current = null;
    if (current === null) return;
    current.host.retire();
    current.session.exit();
  }, []);

  const begin = useCallback(
    (tech: Tech, mode: TrainingStartMode) => {
      retire();
      // Any tutorial has ended and the ordinary setup is back (onBeforeStart): capture it now.
      seam.claim();
      const host: AppTrainingHost = new AppTrainingHost(seam, setPresentedFrame, () => {
        if (runningRef.current?.host !== host) return;
        runningRef.current = null;
        setRunning(null);
      });
      const next: Running = {
        tech,
        host,
        session: new TrainingSession(tech, host, mode === 'drill' ? 'solo' : mode === 'preview' ? 'watch' : mode, {
          authoring: authoringRef.current,
          start: mode === 'drill' || mode === 'guided',
          preview: mode === 'preview',
          builtOn: techs.find((candidate) => candidate.id === tech.buildsOn) ?? null,
        }),
        preview: mode === 'preview',
        ghost: new GhostInputSource(`training-${++sessionSerial}`),
      };
      seam.setRestart(() => next.session.restart());
      runningRef.current = next;
      setRunning(next);
      setPresentedFrame(null);
    },
    [retire, seam, techs],
  );

  const offersFor = useCallback((receipt: ResultReceipt) => practiceOffers(receipt, techs), [techs]);
  const startTech = useCallback(
    (techId: string, mode: TrainingStartMode) => {
      const tech = techs.find((candidate) => candidate.id === techId);
      if (tech === undefined) return;
      onBeforeStart();
      if (settledEncounterKind === tech.situation.encounter) {
        setPending(null);
        begin(tech, mode);
        return;
      }
      // The old session's run is about to be replaced: drop it without restoring; the new one claims the next.
      retire();
      seam.release();
      setRunning(null);
      setPresentedFrame(null);
      loadingSeenRef.current = false;
      setPending({ tech, mode });
      enterEncounter(tech.situation.encounter);
    },
    [techs, onBeforeStart, settledEncounterKind, begin, retire, enterEncounter, seam, setPending],
  );

  const end = useCallback(() => {
    if (pendingRef.current !== null) setPending(null);
    // Exiting leaves through the host, which clears `running`.
    runningRef.current?.session.exit();
  }, [setPending]);

  const endPreview = useCallback(() => {
    // Read now, not from a render: a start made in the same handler has already replaced it.
    if (pendingRef.current !== null) {
      if (pendingRef.current.mode === 'preview') setPending(null);
      return;
    }
    if (runningRef.current?.preview) runningRef.current.session.exit();
  }, [setPending]);

  // The pending Tech starts once its encounter has settled; settling anywhere else after loading drops it.
  useEffect(() => {
    if (pending === null) return;
    if (settledEncounterKind === null) {
      loadingSeenRef.current = true;
      return;
    }
    if (settledEncounterKind === pending.tech.situation.encounter) {
      setPending(null);
      begin(pending.tech, pending.mode);
    } else if (loadingSeenRef.current) {
      setPending(null);
    }
  }, [pending, settledEncounterKind, begin, setPending]);

  // Any scene load (another encounter, the lobby, this encounter entered afresh) replaces the run, so
  // training ends; the entry builds the player's own setup, so nothing is restored.
  useEffect(() => {
    const current = running;
    if (current === null || settledEncounterKind === current.tech.situation.encounter) return;
    if (runningRef.current === current) {
      retire();
      seam.release();
      setRunning(null);
      setPresentedFrame(null);
    }
  }, [running, settledEncounterKind, retire, seam]);

  // Unmounting cuts the session off; the app is going, so there is no run to restore.
  useEffect(() => retire, [retire]);

  const session = running?.session ?? null;
  const view = useSyncExternalStore(
    session?.subscribe ?? NO_SUBSCRIPTION,
    session?.getSnapshot ?? NO_VIEW,
    session?.getSnapshot ?? NO_VIEW,
  );

  const controls = useMemo<TrainingControls | null>(() => {
    if (session === null) return null;
    const authoring =
      !import.meta.env.DEV || session.getSnapshot().authoring == null
        ? {}
        : {
            authoring: {
              record: (variation?: number) => session.record(variation),
              stopRecording: () => session.stopRecording(),
              discardRecording: () => session.discardRecording(),
            },
          };
    return {
      ...authoring,
      start: () => session.start(),
      startDrill: () => session.startDrill(),
      startGuided: () => session.startGuided(),
      restart: () => session.restart(),
      solo: () => session.solo(),
      guided: () => session.guided(),
      watch: () => session.watch(),
      review: (receiptId) => session.review(receiptId),
      canReview: (receiptId) => session.canReview(receiptId),
      play: () => session.play(),
      pause: () => session.pause(),
      step: (delta) => session.step(delta),
      seek: (position) => session.seek(position),
      replay: () => session.replay(),
      setHelp: (toggle, on) => session.setHelp(toggle, on),
      exit: () => session.exit(),
    };
  }, [session]);

  // Development builds: recording a take from the browser console until the strip has its own
  // controls. `__trainingAuthoring.record()` (or `.record(n)` for variation n), then play; `.stop()`;
  // `.result()` has the take.
  useEffect(() => {
    if (import.meta.env.DEV && controls?.authoring !== undefined && session !== null) {
      const { authoring } = controls;
      const target = window as unknown as { __trainingAuthoring?: unknown };
      target.__trainingAuthoring = {
        record: (variation?: number) => authoring.record(variation),
        stop: () => authoring.stopRecording(),
        discard: () => authoring.discardRecording(),
        result: () => session.getSnapshot().authoring ?? null,
      };
      return () => {
        delete target.__trainingAuthoring;
      };
    }
  }, [controls, session]);

  const markedLesson = view?.help.markedTiles ? running?.tech : undefined;
  const placeMarkers = useMemo(() => lessonPlaceMarkers(markedLesson), [markedLesson]);

  // The track changes only when the session publishes, so it is read again with each view.
  const ghostActor = useMemo(
    () => (running === null || view === null ? null : running.ghost.next(running.session.getExampleTrack(), view.tick)),
    [running, view],
  );

  // The view is new each tick; the marks only change on a tell or a toggle.
  const shownMarks = view?.stepMarks ?? null;
  const stepMarks = useMemo(() => stepMarksInput(shownMarks), [shownMarks]);

  // The pause names the state, not the answer; it belongs to the learner even with every aid off.
  const playerSpeech =
    running === null || view === null
      ? null
      : view.mode === 'guided' && view.phase === 'holding' && view.guided?.state === 'holding'
        ? GUIDED_PAUSE_SPEECH
        : demonstratorSpeech(running.session.getExampleTrack(), view.mode === 'watch');

  const pointer = useMemo<TrainingPointerSupport>(() => {
    const sceneState = () => {
      const frame = presentedFrameRef.current;
      if (frame !== null) return frame.state;
      // Already published once per tick: asking the engine would clone its state every frame.
      return seam.ownsRun() ? liveStateRef.current : null;
    };
    return {
      getTrack: () => runningRef.current?.session.getExampleTrack() ?? null,
      getDisplayedTick: () => {
        if (runningRef.current === null) return null;
        // Watch and Review show a frame; a drill shows the live fight.
        const frame = presentedFrameRef.current;
        const shown =
          frame !== null ? frame.state.currentTick : seam.ownsRun() ? liveStateRef.current.currentTick : null;
        return displayedTickOf(shown, tickProgressRef.current.getSnapshot());
      },
      resolve: createPointerTargetResolver({
        worldToClient: () => worldToClientRef.current,
        sceneState,
        root: document,
      }),
      openPanel: (panel) => showGamePanelTabRef.current(panel),
      hoverTextAt: ({ x, y }) => tooltipProbeRef.current?.textAt(x, y) ?? null,
      gameTooltipShowing: () => tooltipProbeRef.current?.showing() === true,
    };
  }, [seam]);

  return {
    view,
    controls,
    runningTechId: running?.tech.id ?? pending?.tech.id ?? null,
    active: running !== null || pending !== null,
    pending: pending !== null,
    startTech,
    offersFor,
    end,
    previewing: running?.preview === true || pending?.mode === 'preview',
    endPreview,
    presentedFrame,
    placeMarkers,
    ghostActor,
    stepMarks,
    playerSpeech,
    pointer,
    onWorldToClientChange,
    onTooltipProbeChange,
  };
}
