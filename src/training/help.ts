/**
 * The learner's help toggles: remembered on/off preferences, changed only by the learner, never
 * faded or switched on their own. Stored through the same settings helper as drill progress.
 */
import { loadSetting, saveSetting } from '../util/storage';

export const TRAINING_HELP_KEY = 'osrs-training-help';

export interface HelpToggles {
  /** The cycle's rhythm bar with its decision beats. */
  readonly rhythmBar: boolean;
  /** The Tech's marked tiles in the scene. */
  readonly markedTiles: boolean;
  /**
   * The example played beside the learner in a drill, in step, with its next footprints marked
   * ahead. Off by default: it changes what a drill is, so the learner opts in, and a unit played
   * with it is assisted (shown, never stored).
   */
  readonly ghost: boolean;
  /**
   * In Watch, a pointer showing which control each of the example's inputs uses. Illustrates only.
   * On by default: showing what the demonstrator's mouse does is what Watch is for.
   */
  readonly pointer: boolean;
  /**
   * Step markers in Watch (and its preview), Guided and Review: on the floor at each ground click a
   * Tech judges by its aim, the tiles that answer it in time, the ones that do not, and the example's.
   * On by default: they show what the moment asks.
   */
  readonly stepMarkers: boolean;
  /**
   * The same step markers in a drill. Off by default, and stored apart from {@link stepMarkers}: like
   * the ghost they change what a drill is, so a unit played with them is assisted (shown, never stored).
   */
  readonly drillStepMarkers: boolean;
}

export type HelpToggle = keyof HelpToggles;

export const DEFAULT_HELP: HelpToggles = Object.freeze({
  rhythmBar: true,
  markedTiles: true,
  ghost: false,
  pointer: true,
  stepMarkers: true,
  drillStepMarkers: false,
});

/** The stored toggles over the defaults; a missing or foreign value keeps its default. */
export function loadHelpToggles(): HelpToggles {
  const stored = loadSetting<unknown>(TRAINING_HELP_KEY);
  const toggles: Record<HelpToggle, boolean> = { ...DEFAULT_HELP };
  if (typeof stored === 'object' && stored !== null) {
    for (const name of Object.keys(DEFAULT_HELP) as HelpToggle[]) {
      const value = (stored as Record<string, unknown>)[name];
      if (typeof value === 'boolean') toggles[name] = value;
    }
  }
  return Object.freeze(toggles);
}

export function saveHelpToggles(toggles: HelpToggles): void {
  saveSetting(TRAINING_HELP_KEY, toggles);
}
