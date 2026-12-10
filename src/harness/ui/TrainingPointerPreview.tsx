import { useCallback, useMemo, useRef } from 'react';
import type { TooltipContent } from '../../components/Tooltip/tooltipTypes';
import { createPointerTargetResolver } from '../../hooks/trainingPointer';
import { TrainingPointer } from '../../training/components/TrainingPointer';
import type { PointerCue, PointerPanel, PointerTarget } from '../../training/pointer';
import type { ExampleTrack } from '../../training/track';
import { OSRS_TICK_MS, PrayerType } from '../../types/simulation';
import { TRAINING_POINTER_SCENARIOS, type TrainingPointerScenario } from './trainingPointerScenarios';

/**
 * Fake cues in example ticks, one per kind of placement: a prayer icon (the pointer clicks the prayer
 * tab first when the harness opens on another, `tab=inventory` by default), a world tile, a tile off
 * screen (the edge marker) and an NPC this preview cannot place (hidden).
 */
const CUES: readonly PointerCue[] = [
  {
    tick: 4,
    tellTick: 3,
    input: { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectRange } },
    target: { kind: 'prayer', panel: 'prayer', prayer: PrayerType.ProtectRange },
    prompt: 'Ranged tell: switch to Protect from Missiles.',
  },
  {
    tick: 7,
    tellTick: 6,
    input: { kind: 'walk', to: [9, 11] },
    target: { kind: 'tile', tile: [9, 11] },
    prompt: 'Wave four tiles ahead: run to the first marker.',
  },
  {
    tick: 10,
    tellTick: 9,
    input: { kind: 'walk', to: [-14, 12] },
    target: { kind: 'tile', tile: [-14, 12] },
    prompt: 'Run to the far marker.',
  },
  {
    tick: 13,
    tellTick: 12,
    input: { kind: 'action', action: { type: 'attackTarget', targetId: 'npc-1' } },
    target: { kind: 'npc', actorId: 'npc-1' },
    prompt: null,
  },
];

const LOOP_TICKS = 15;

const TRACK: ExampleTrack = Object.freeze({
  attempt: 1,
  frames: [],
  cues: CUES,
  alignment: { learnerTick: 0, exampleTick: 0, sectionId: null, cycle: null },
  leadTicks: 2,
  comparable: true,
  reason: null,
  ghost: false,
  pointer: true,
});

/**
 * The preview's camera: tile `[x, y]` at a fixed spot in the window (x across, y up), so a tile far
 * to the west lands off screen. The app resolves tiles through the real camera instead.
 */
function tilePoint([x, y]: readonly [number, number]): { x: number; y: number } {
  return { x: window.innerWidth * (0.2 + x * 0.025), y: window.innerHeight * (1.1 - y * 0.05) };
}

/** The harness's real HUD controls (its tabs, its prayer book while open), as the app resolves them. */
const resolveControl = createPointerTargetResolver({
  worldToClient: () => null,
  sceneState: () => null,
  root: document,
});

function resolveTarget(target: PointerTarget): { x: number; y: number } | null {
  return target.kind === 'tile' ? tilePoint(target.tile) : resolveControl(target);
}

/**
 * Dev-only preview of the demonstrator's pointer (`?trainingPointer=<scenario>`): the real
 * `TrainingPointer` over a fake track, with fake tiles but the harness's real HUD controls, its real
 * tab switch and the app's real hover text. `loop` runs the clock over the cues (so it opens the
 * prayer tab as it plays through the click); the other scenarios hold one moment for a capture.
 */
export function TrainingPointerPreview({
  scenario,
  uiScale = 1,
  openPanel,
  hoverTextAt,
  gameTooltipShowing,
}: {
  scenario: TrainingPointerScenario;
  uiScale?: number;
  openPanel?: (panel: PointerPanel) => void;
  hoverTextAt?: (point: { readonly x: number; readonly y: number }) => TooltipContent | null;
  gameTooltipShowing?: () => boolean;
}) {
  const startedAt = useRef<number | null>(null);
  const fixed = TRAINING_POINTER_SCENARIOS[scenario];
  const getTrack = useCallback(() => TRACK, []);
  const getDisplayedTick = useCallback(() => {
    if (fixed !== null) return fixed;
    startedAt.current ??= performance.now();
    return ((performance.now() - startedAt.current) / OSRS_TICK_MS) % LOOP_TICKS;
  }, [fixed]);
  const resolve = useMemo(() => resolveTarget, []);
  return (
    <TrainingPointer
      uiScale={uiScale}
      getTrack={getTrack}
      getDisplayedTick={getDisplayedTick}
      resolve={resolve}
      openPanel={openPanel}
      hoverTextAt={hoverTextAt}
      gameTooltipShowing={gameTooltipShowing}
    />
  );
}
