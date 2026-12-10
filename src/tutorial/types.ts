import type { Alignment, Side } from 'driver.js';

export interface TutorialAction {
  event: string;
  waitingText: string;
  /**
   * Replaces the waiting line once the player has acted. Leave it out where `autoAdvance` moves the
   * tour on at once: the line would show for one frame, and text that cannot be read is not shown
   * (docs/design/training-guidelines.md, Reading). The strip then shows nothing once the step is done.
   */
  completedText?: string;
  validate?: (detail: unknown) => boolean;
  autoAdvance?: boolean;
}

export interface ResumeGuard {
  isReady: () => boolean;
  /** Index in the ORIGINAL (pre-filter) step array to jump to if isReady() fails */
  fallbackStep: number;
}

export interface SpotlightStep {
  kind: 'spotlight';
  /** CSS selector or function returning an element. Omit for centered modal. */
  element?: string | (() => Element | null);
  popover: {
    title: string;
    description: string;
    side?: Side;
    align?: Alignment;
  };
  skipIfMissing?: boolean;
  /**
   * The target exists only in some runs (an encounter-only plugin row, say), so the Training picker
   * leaves the step out of the tour's step count. Pair with `skipIfMissing`.
   */
  conditional?: boolean;
  /**
   * Dropped on a touch-only device: the step needs a mouse or keyboard, or points at desktop chrome
   * the Mobile layout (which every touch device uses) does not have.
   */
  desktopOnly?: boolean;
  /**
   * Copy shown instead on a touch-only device (the same test as `desktopOnly`), where the default
   * names a mouse or keyboard: a right-click, a key, a shortcut. Prefer wording that suits both;
   * use this only where the instructions really differ.
   */
  touch?: {
    title?: string;
    description?: string;
    waitingText?: string;
    completedText?: string;
  };
  action?: TutorialAction;
  /**
   * The step tells the player to open something that takes over the screen (pick a fight). When
   * they do, the tour is over: it ends as a modal, menu or sheet opens over this step, where any
   * other step only steps aside and comes back. For a tour's last step.
   */
  endsWhenLayerOpens?: boolean;
  resumeGuard?: ResumeGuard;
  onEnter?: () => void;
  onExit?: () => void;
}

/** A spotlight tour of the simulator's own interface, run in the lobby. */
export interface Tutorial {
  id: string;
  title: string;
  description: string;
  /**
   * Publication state. 'wip' tutorials are omitted from the Training picker
   * and its completion counts, so players cannot start them; the UI harness
   * can still open one by id. Defaults to 'available'.
   */
  availability?: 'available' | 'wip';
  steps: SpotlightStep[];
}

/** A group of tours in the Training chooser's simulator list, in order. */
export interface TrainingCourse {
  id: string;
  title: string;
  /** Optional short description shown beneath the curriculum title. */
  description?: string;
  /** Every course is the simulator's own: the chooser lists the tours of the `app` courses. */
  surface: 'app';
  tutorialIds: readonly string[];
}
