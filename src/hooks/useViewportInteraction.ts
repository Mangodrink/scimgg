import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { NpcClickAction } from '../components/npcInteraction';
import type { ReplayUiState } from '../core/ReplayRecorder';
import type { SimulationEngine } from '../core/SimulationEngine';
import { LOBBY_NPC_ENCOUNTERS, LOBBY_PORTALS, type LobbyEncounterCard } from '../encounters/lobby/metadata';
import { tickBus } from '../tutorial/runtime/tickBus';
import type { Coordinate, SimulationState } from '../types/simulation';
import type { LearnerIntentAdmission } from './trainingHost';
import type { UseReplayReturn } from './useReplay';
import type { SceneState } from './useSimulationWiring';

interface UseViewportInteractionArgs {
  autoAdvance: boolean;
  /**
   * The 3D view cannot draw (see useSimulationWiring's `graphicsHeld`). The world is invisible, so
   * clicks into it (walks, attacks, takes, portals) and the manual step they make are refused.
   */
  graphicsHeld: boolean;
  engineRef: MutableRefObject<SimulationEngine>;
  dispatchInput: (apply: () => void) => void;
  onEnterEncounter: (encounterKind: string) => void;
  onSelectLobbyEncounter: (card: LobbyEncounterCard) => void;
  replay: UseReplayReturn;
  getReplayUiState: () => ReplayUiState;
  sceneState: SceneState;
  /** Publishes a post-`advanceTick()` engine state to React (state + live equipment). Owned by useSimulationWiring. */
  publishEngineState: (state: SimulationState) => void;
  setSimulationState: Dispatch<SetStateAction<SimulationState>>;
  setTargetTile: Dispatch<SetStateAction<Coordinate | null>>;
  simulationState: SimulationState;
  targetTileRef: MutableRefObject<Coordinate | null>;
  armedSpell: string | null;
  setArmedSpell: Dispatch<SetStateAction<string | null>>;
  previewTargetTile: (target: Coordinate | null) => () => void;
  /** Training has blocked the learner's own input (`useSimulationWiring`'s `isLearnerInputBlocked`). */
  isLearnerInputBlocked?: () => boolean;
  /**
   * Gameplay intent ingress (`useSimulationWiring`'s `admitLearnerIntent`): how each click is
   * dispatched, or null to drop it. Absent, a click is dropped only while input is blocked.
   */
  admitLearnerIntent?: LearnerIntentAdmission;
  /**
   * The attempt this render shows, and the attempt now (`useSimulationWiring`'s): a click rendered
   * against a replaced attempt is refused, and a spell armed against it never lands.
   */
  presentationAttempt?: number;
  getPresentationAttempt?: () => number;
}

interface UseViewportInteractionReturn {
  handleTileClick: (
    coord: Coordinate,
    ctrlKey?: boolean,
    hoveredNpcActorId?: string | null,
    npcAction?: NpcClickAction,
  ) => void;
  handleTakeGroundItem: (groundItemId: string) => void;
  /** A click on one of the encounter's usable scenery objects (`EncounterLocInteractionTarget.key`). */
  handleLocInteraction: (key: string) => void;
  /** Arms (or disarms, with null) a manual spell; refused while gameplay input is closed. */
  armSpell: (spellName: string | null) => void;
  introFadeFading: boolean;
}

/** A world click's Ctrl for its intent, in the take's shape: present only when it was held. */
function ctrlOf(ctrlKey: boolean | undefined): { readonly ctrl?: true } {
  return ctrlKey ? { ctrl: true } : {};
}

export function useViewportInteraction({
  autoAdvance,
  graphicsHeld,
  engineRef,
  dispatchInput,
  onEnterEncounter,
  onSelectLobbyEncounter,
  replay,
  getReplayUiState,
  sceneState,
  publishEngineState,
  setSimulationState,
  setTargetTile,
  simulationState,
  targetTileRef,
  armedSpell,
  setArmedSpell,
  previewTargetTile,
  isLearnerInputBlocked,
  admitLearnerIntent = () => (isLearnerInputBlocked?.() ? null : dispatchInput),
  presentationAttempt,
  getPresentationAttempt,
}: UseViewportInteractionArgs): UseViewportInteractionReturn {
  const [introFadeFading, setIntroFadeFading] = useState(false);
  // Read when a dispatched input is applied, which can be after the render that sent it.
  const graphicsHeldRef = useRef(graphicsHeld);
  graphicsHeldRef.current = graphicsHeld;

  const advanceManualTick = (moveTarget: Coordinate) => {
    if (
      autoAdvance ||
      graphicsHeldRef.current ||
      !engineRef.current.canAdvance() ||
      engineRef.current.isTutorialPaused()
    )
      return;
    engineRef.current.advanceTick(moveTarget);
    // As in the live loop: a click dropped by an action lock (or ended by a teleport) must not stay
    // queued (and marked) for the next step or for auto-advance to walk to.
    if (engineRef.current.didLastTickDiscardWalkTarget()) {
      setTargetTile(null);
      targetTileRef.current = null;
    }
    const newState = engineRef.current.getState();
    const tickEvents = engineRef.current.getLastTickEvents();
    replay.recordFrame(newState.currentTick, moveTarget, newState, tickEvents, getReplayUiState());
    // Manual (auto-advance off) ticks land queued gear swaps just like the RAF
    // loop, so they publish through the same path — otherwise the player model
    // keeps showing the pre-swap gear.
    publishEngineState(newState);
    tickBus.publish(newState.currentTick, tickEvents);
  };

  /**
   * A click Guided's gate dropped (a repeat of an answer already staged) still steps a fight the
   * player steps by hand, walking on to the target it had: with auto-advance off a click is also the
   * step, and the step is not the input. While the fight is held, no step happens.
   */
  const stepPastDroppedClick = () => advanceManualTick(targetTileRef.current ?? simulationState.playerPosition);

  useEffect(() => {
    if (!simulationState.introActive) {
      setIntroFadeFading(false);
      return;
    }

    setIntroFadeFading(false);
    const frameId = requestAnimationFrame(() => {
      setIntroFadeFading(true);
    });

    const fallbackTimeout = window.setTimeout(() => {
      if (engineRef.current.getIntroActive()) {
        engineRef.current.completeIntro();
        setSimulationState(engineRef.current.getState());
      }
    }, 5000);

    return () => {
      cancelAnimationFrame(frameId);
      window.clearTimeout(fallbackTimeout);
    };
  }, [engineRef, setSimulationState, simulationState.introActive]);

  // A new attempt replaces the run the spell was armed against.
  const shownAttemptRef = useRef(presentationAttempt);
  useEffect(() => {
    if (shownAttemptRef.current === presentationAttempt) return;
    shownAttemptRef.current = presentationAttempt;
    setArmedSpell(null);
  }, [presentationAttempt, setArmedSpell]);
  /** This render shows an attempt that has since been replaced (the state above lags a render). */
  const attemptReplaced = (): boolean =>
    getPresentationAttempt !== undefined &&
    presentationAttempt !== undefined &&
    getPresentationAttempt() !== presentationAttempt;

  // Stable while its inputs are: the grid's context holds it.
  const armSpell = useCallback(
    (spellName: string | null) => {
      if (spellName !== null && (replay.replayMode || isLearnerInputBlocked?.())) return;
      setArmedSpell(spellName);
    },
    [replay.replayMode, isLearnerInputBlocked, setArmedSpell],
  );

  const handleTileClick = (
    coord: Coordinate,
    ctrlKey?: boolean,
    hoveredNpcActorId?: string | null,
    npcAction?: NpcClickAction,
  ) => {
    if (replay.replayMode || graphicsHeld || isLearnerInputBlocked?.()) return;
    if (attemptReplaced()) {
      if (armedSpell) setArmedSpell(null);
      return;
    }

    if (hoveredNpcActorId) {
      if (sceneState.kind === 'lobby') {
        const encounter = LOBBY_NPC_ENCOUNTERS[hoveredNpcActorId];
        if (encounter) {
          onSelectLobbyEncounter(encounter);
        }
        // A lobby statue with no encounter card is scenery: swallow the click rather than
        // letting it fall through and queue an attack on it.
        return;
      }

      const interaction = { kind: 'npcInteraction', targetId: hoveredNpcActorId } as const;
      const npcInteraction = engineRef.current.acceptsEncounterInput(interaction);
      if (npcAction === 'Feed' && !npcInteraction) return;
      if (npcAction === 'Attack' && npcInteraction) return;
      const manualSpell = npcAction === 'Feed' ? null : armedSpell;
      // Keep the spell armed when the clicked NPC only offers Feed.
      if (manualSpell && npcInteraction) return;
      const dispatch = admitLearnerIntent(() => ({
        kind: 'action',
        action: npcInteraction
          ? { type: 'npcInteraction', targetId: hoveredNpcActorId }
          : manualSpell
            ? { type: 'manualCast', spellName: manualSpell, targetId: hoveredNpcActorId }
            : { type: 'attackTarget', targetId: hoveredNpcActorId },
        ...ctrlOf(ctrlKey),
      }));
      if (!dispatch) {
        stepPastDroppedClick();
        return;
      }
      if (manualSpell) setArmedSpell(null);
      const retireTargetPreview = previewTargetTile(null);

      // Lag-buffer the whole click (run/walk override + target/attack) so it
      // reaches the engine together at the tick boundary after it "arrives".
      dispatch(() => {
        if (npcInteraction && !engineRef.current.acceptsEncounterInput(interaction)) {
          retireTargetPreview();
          return;
        }
        replay.recordAction({ type: 'ctrlClick', ctrlKey: ctrlKey ?? false });
        engineRef.current.setCtrlClickOverride(ctrlKey ?? false);
        setTargetTile(null);
        targetTileRef.current = null;
        retireTargetPreview();
        if (npcInteraction) {
          const action = { type: 'npcInteraction', targetId: hoveredNpcActorId } as const;
          replay.recordAction(action);
          engineRef.current.applyAction(action);
        } else if (manualSpell) {
          // Manual cast: the armed spell is spent on this one target and put away,
          // matching OSRS where casting again needs another spell + target click.
          replay.recordAction({ type: 'manualCast', spellName: manualSpell, targetId: hoveredNpcActorId });
          engineRef.current.applyAction({
            type: 'manualCast',
            spellName: manualSpell,
            targetId: hoveredNpcActorId,
          });
        } else {
          replay.recordAction({ type: 'attackTarget', targetId: hoveredNpcActorId });
          engineRef.current.applyAction({ type: 'attackTarget', targetId: hoveredNpcActorId });
        }
        advanceManualTick(simulationState.playerPosition);
      });

      return;
    }

    // One walk to the clicked tile: the ctrl-click run override and the dropped attack target go with it.
    const dispatch = admitLearnerIntent(() => ({ kind: 'walk', to: [coord[0], coord[1]], ...ctrlOf(ctrlKey) }));
    if (!dispatch) {
      stepPastDroppedClick();
      return;
    }
    // Clicking the ground is a walk action, which replaces an armed spell.
    if (armedSpell) setArmedSpell(null);

    if (sceneState.kind === 'lobby') {
      const clickedPortal = LOBBY_PORTALS.find(
        (portal) => portal.position[0] === coord[0] && portal.position[1] === coord[1],
      );

      if (clickedPortal) {
        const encounterMeta = Object.values(LOBBY_NPC_ENCOUNTERS).find(
          (encounter) => encounter.encounterKind === clickedPortal.encounterKind,
        );

        if (encounterMeta) {
          onSelectLobbyEncounter(encounterMeta);
        } else {
          onEnterEncounter(clickedPortal.encounterKind);
        }
        return;
      }
    }

    const retireTargetPreview = previewTargetTile(coord);
    dispatch(() => {
      replay.recordAction({ type: 'ctrlClick', ctrlKey: ctrlKey ?? false });
      engineRef.current.setCtrlClickOverride(ctrlKey ?? false);
      // React paints the destination immediately; this ref drives movement and
      // must not change until the click reaches the fake server. Re-tapping the same tile keeps
      // the committed array, so a destination that did not move is not published again.
      setTargetTile((prev) => (prev && prev[0] === coord[0] && prev[1] === coord[1] ? prev : coord));
      targetTileRef.current = coord;
      retireTargetPreview();
      replay.recordAction({ type: 'attackTarget', targetId: null });
      engineRef.current.applyAction({ type: 'attackTarget', targetId: null });
      advanceManualTick(coord);
    });
  };

  /**
   * OSRS "Take": walk to the pile's tile, then pick it up on the tick after arrival
   * (the engine resolves pickups before movement). The walk target and the pickup
   * interaction are queued together so a single lag-buffered click reaches the
   * engine as one input, exactly like a walk click.
   */
  const handleTakeGroundItem = (groundItemId: string) => {
    if (replay.replayMode || graphicsHeld || isLearnerInputBlocked?.() || attemptReplaced()) return;
    const target = simulationState.groundItems.find((item) => item.id === groundItemId);
    if (!target) return;
    const tile: Coordinate = [target.position[0], target.position[1]];
    const dispatch = admitLearnerIntent(() => ({ kind: 'action', action: { type: 'pickupGroundItem', groundItemId } }));
    if (!dispatch) {
      stepPastDroppedClick();
      return;
    }

    if (armedSpell) setArmedSpell(null);

    const retireTargetPreview = previewTargetTile(tile);
    dispatch(() => {
      replay.recordAction({ type: 'ctrlClick', ctrlKey: false });
      engineRef.current.setCtrlClickOverride(false);
      setTargetTile(tile);
      targetTileRef.current = tile;
      retireTargetPreview();
      // Clearing the attack target also drops any pickup already in flight, so the
      // new take has to be queued after it, not before.
      replay.recordAction({ type: 'attackTarget', targetId: null });
      engineRef.current.applyAction({ type: 'attackTarget', targetId: null });
      replay.recordAction({ type: 'pickupGroundItem', groundItemId });
      engineRef.current.applyAction({ type: 'pickupGroundItem', groundItemId });
      advanceManualTick(tile);
    });
  };

  /**
   * A click on a usable scenery object: the player walks to the nearest tile it can be used from,
   * and uses it on arriving. Queued like a Take: the walk click that drops whatever the player was
   * doing, then the interaction, so one lag-buffered click reaches the engine as one input. The
   * engine routes the walk; the destination here is only what the viewport marks.
   */
  const handleLocInteraction = (key: string) => {
    if (replay.replayMode || graphicsHeld || isLearnerInputBlocked?.() || attemptReplaced()) return;
    const interaction = { kind: 'locInteraction', key } as const;
    const clickedDestination = engineRef.current.getLocInteractionDestination(key);
    if (!clickedDestination || !engineRef.current.acceptsEncounterInput(interaction)) return;
    // Training has no object click of its own yet: a lesson judges this as the walk it causes.
    const dispatch = admitLearnerIntent(() => ({ kind: 'walk', to: [clickedDestination[0], clickedDestination[1]] }));
    if (!dispatch) {
      stepPastDroppedClick();
      return;
    }

    if (armedSpell) setArmedSpell(null);

    const retireTargetPreview = previewTargetTile(clickedDestination);
    dispatch(() => {
      // Where the walk ends is the engine's answer when the click arrives, not when it was made.
      const destination = engineRef.current.getLocInteractionDestination(key);
      if (!destination || !engineRef.current.acceptsEncounterInput(interaction)) {
        retireTargetPreview();
        return;
      }
      replay.recordAction({ type: 'ctrlClick', ctrlKey: false });
      engineRef.current.setCtrlClickOverride(false);
      setTargetTile(destination);
      targetTileRef.current = destination;
      retireTargetPreview();
      // Clearing the attack target also drops an interaction already in flight, so the new one is
      // queued after it, not before.
      replay.recordAction({ type: 'attackTarget', targetId: null });
      engineRef.current.applyAction({ type: 'attackTarget', targetId: null });
      replay.recordAction({ type: 'locInteraction', key });
      engineRef.current.applyAction({ type: 'locInteraction', key });
      advanceManualTick(destination);
    });
  };

  return {
    handleTileClick,
    handleTakeGroundItem,
    handleLocInteraction,
    armSpell,
    introFadeFading,
  };
}
