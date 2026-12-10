import type { TooltipContent, TooltipProbe } from '../components/Tooltip/tooltipTypes';
import type { WorldToClient } from '../render/components/worldToClient';
import type { PointerPanel, PointerTarget } from '../training/pointer';
import type { ExampleTrack } from '../training/track';
import {
  attackStyleSelector,
  autocastButtonSelector,
  autocastSpellSelector,
  equipmentSlotSelector,
  inventorySlotSelector,
  orbSelector,
  panelTabSelector,
  prayerSelector,
  spellSelector,
} from '../tutorial/targetSelectors';
import type { SimulationState } from '../types/simulation';

/** A point in CSS client pixels (`clientX`/`clientY` space). */
export interface ClientPoint {
  readonly x: number;
  readonly y: number;
}

/** Where a pointer target is on screen now, or null when it is not visible there. */
export type PointerTargetResolver = (target: PointerTarget) => ClientPoint | null;

/**
 * What a pointer presenter reads (the props of `training/components/TrainingPointer`), each call
 * answering for now. Stable for the app's lifetime.
 */
export interface TrainingPointerSupport {
  /** The running session's example track (see `TrainingSession.getExampleTrack`); null when none. */
  readonly getTrack: () => ExampleTrack | null;
  /**
   * The tick the scene shows plus how far its presentation has moved on toward the next (412.25):
   * the live fight's committed tick in a drill, or the tick of the frame shown in Watch and Review.
   * Always within the shown tick (see `displayedTickOf`). Null when no session runs.
   */
  readonly getDisplayedTick: () => number | null;
  readonly resolve: PointerTargetResolver;
  /** Opens a side-panel tab with its panel shown, as the pointer's press on the tab lands. */
  readonly openPanel: (panel: PointerPanel) => void;
  /**
   * The hover text the player's own mouse would raise resting at a client point (`TooltipProbe`):
   * read, never hovered. Null where it would raise none or no game view is mounted.
   */
  readonly hoverTextAt: (point: ClientPoint) => TooltipContent | null;
  /** Whether the game's own tooltip is on screen now (`TooltipProbe.showing`); false with no game view. */
  readonly gameTooltipShowing: () => boolean;
}

export type { TooltipProbe };

/**
 * The displayed tick from the whole tick shown (null when none) and the render loop's interpolated
 * tick: the fraction past the shown tick, clamped to the tick itself. Once its movement has finished
 * and the next has not come (a Guided hold, a paused or ended transport, or just the wait for the next
 * commit) it stays at the end of the shown tick and never reaches the next one's time, so a held
 * frame never shows the next tick's cue, and a loop a frame behind or ahead never shows another tick's.
 */
export function displayedTickOf(shownTick: number | null, interpolatedTick: number): number | null {
  if (shownTick === null) return null;
  const fraction = interpolatedTick - shownTick;
  return shownTick + (Number.isFinite(fraction) ? Math.min(LAST_FRACTION, Math.max(0, fraction)) : 0);
}

/** The end of a tick that is still that tick: `Math.floor` of the displayed tick stays the shown one. */
const LAST_FRACTION = 0.999;

export interface PointerTargetSources {
  /** The mounted world view's projection, or null while none is mounted. */
  readonly worldToClient: () => WorldToClient | null;
  /** The state the scene shows now: Watch's or Review's frame, else the live fight; null when none. */
  readonly sceneState: () => SimulationState | null;
  /** Where the HUD's controls are looked up. */
  readonly root: ParentNode;
}

/**
 * Resolves pointer targets afresh on every call, so camera moves, resizes, layout changes and panel
 * switches are honored. World targets (tiles, NPCs, ground items) go through the world view's own
 * projection to the center of their footprint on the shown frame; behind the camera or off the canvas
 * is null. HUD targets are the center of their control, found by its `data-*` anchor
 * (`tutorial/targetSelectors`); a control that is not on screen (its panel closed, its tab another,
 * the quick-prayer setup open, scrolled out of its list) is null. Nothing is opened, clicked, scrolled
 * or dispatched.
 *
 * A drag (`inventory-drag`) resolves to the slot it starts from. An autocast choice resolves to the
 * spell in the open autocast picker, else to the (not defensive) Autocast button that opens it.
 */
export function createPointerTargetResolver(sources: PointerTargetSources): PointerTargetResolver {
  const world = (worldX: number, worldY: number): ClientPoint | null =>
    sources.worldToClient()?.(worldX, worldY) ?? null;
  const control = (selector: string): ClientPoint | null => visibleCenter(sources.root, selector);
  return (target) => {
    switch (target.kind) {
      case 'tile':
        return world(target.tile[0] + 0.5, target.tile[1] + 0.5);
      case 'npc': {
        const npc = sources.sceneState()?.npcs.find((candidate) => candidate.id === target.actorId);
        if (npc === undefined || !npc.alive || npc.hidden) return null;
        return world(npc.position[0] + npc.size / 2, npc.position[1] + npc.size / 2);
      }
      case 'ground-item': {
        const item = sources.sceneState()?.groundItems.find((candidate) => candidate.id === target.groundItemId);
        return item === undefined ? null : world(item.position[0] + 0.5, item.position[1] + 0.5);
      }
      case 'prayer':
        return control(prayerSelector(target.prayer));
      case 'quick-prayer-orb':
        return control(orbSelector('prayer'));
      case 'run-orb':
        return control(orbSelector('run'));
      case 'special-attack':
        return control(orbSelector('special'));
      case 'inventory-slot':
        return control(inventorySlotSelector(target.slot));
      case 'inventory-drag':
        return control(inventorySlotSelector(target.from));
      case 'equipment-slot':
        return control(equipmentSlotSelector(target.slot));
      case 'spell':
        return control(spellSelector(target.spell));
      case 'autocast':
        return control(autocastSpellSelector(target.spell)) ?? control(autocastButtonSelector('normal'));
      case 'attack-style':
        return control(attackStyleSelector(target.index));
      case 'panel-tab':
        return control(panelTabSelector(target.panel));
      case 'none':
        return null;
    }
  };
}

/** The center of the first element matching `selector` that is on screen, or null. */
function visibleCenter(root: ParentNode, selector: string): ClientPoint | null {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    const center = centerIfVisible(element);
    if (center !== null) return center;
  }
  return null;
}

function centerIfVisible(element: HTMLElement): ClientPoint | null {
  if (!element.isConnected) return null;
  // Rendered but hidden (a collapsed panel, `visibility: hidden`) is not on screen.
  if (typeof element.checkVisibility === 'function' && !element.checkVisibility({ visibilityProperty: true })) {
    return null;
  }
  const rect = element.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return null;
  const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  return clippedAway(element, center) ? null : center;
}

/** Whether `point` lies outside a clipping ancestor's box on an axis it clips: scrolled out of a list. */
function clippedAway(element: HTMLElement, point: ClientPoint): boolean {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    const clipsX = CLIPPING.has(overflowX);
    const clipsY = CLIPPING.has(overflowY);
    if (!clipsX && !clipsY) continue;
    const clip = parent.getBoundingClientRect();
    if (clipsX && (point.x < clip.left || point.x > clip.right)) return true;
    if (clipsY && (point.y < clip.top || point.y > clip.bottom)) return true;
  }
  return false;
}

const CLIPPING: ReadonlySet<string> = new Set(['hidden', 'clip', 'auto', 'scroll']);
