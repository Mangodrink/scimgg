import { closeGlyphMarkup } from '../../components/ui/closeGlyph';
import { TUTORIAL_CLOSE_PANE_EVENT, TUTORIAL_HUD_OPENED_EVENT, TUTORIAL_QUICK_SEARCH_OPENED_EVENT } from '../events';
import { panelTabSelector, settingsButtonSelector } from '../targetSelectors';
import type { SpotlightStep, Tutorial } from '../types';
import { pluginsOpenTarget } from './plugins';

/**
 * Where the fight's stats and setup are shown: the desktop Practice pane, or the Mobile tool
 * window's Practice pane, which a step pointing at it holds open.
 */
const STATS_BODY = '[data-tutorial="practice-pane"], [data-tutorial="mobile-practice"]';

/** The Settings panel's close button, drawn as it looks: the app's one close X (tutorial.css places it in the line). */
const CLOSE_GLYPH = `<span class="tutorial-inline-glyph">${closeGlyphMarkup()}</span>`;

/** Index of the step that opens Practice: where the step inside it sends a resume that finds it closed. */
const PRACTICE_OPEN_STEP = 2;
/** Index of the step that opens Settings: where a Settings step sends a resume that finds it closed. */
const SETTINGS_OPEN_STEP = 6;
/** Index of the step after Close Settings: where that step sends a resume that finds Settings closed already. */
const AFTER_SETTINGS_STEP = 9;

const settingsOpen = () => !!document.querySelector('.controls-overlay.open');

// A gate that moves on by itself has no completed line: it would show for one frame
// (docs/design/training-guidelines.md, Reading).
const STEPS: SpotlightStep[] = [
  {
    kind: 'spotlight',
    element: '.grid-panel',
    popover: {
      title: 'The lobby',
      description: 'This is the lobby. <b>Select an NPC</b> to set up its fight.',
      side: 'over',
      align: 'center',
    },
  },
  {
    kind: 'spotlight',
    element: '[data-tutorial="encounters-button"]',
    popover: {
      title: 'Encounters',
      description: '<b>Encounters</b> lists every fight. Open it any time to start one or switch.',
      side: 'right',
      align: 'start',
    },
    skipIfMissing: true,
  },
  {
    kind: 'spotlight',
    // What opens the stats: the desktop Practice launcher. The Mobile layout has no launcher row,
    // and its next step brings the Practice pane up by pointing into it. desktopOnly too, so a
    // touch device (always Mobile) does not count a step it never shows.
    element: '[data-tutorial="practice-launcher"]',
    popover: {
      title: 'Practice',
      description: "<b>Practice</b> holds a fight's setup and its stats.",
      side: 'bottom',
      align: 'start',
    },
    skipIfMissing: true,
    desktopOnly: true,
    action: {
      event: TUTORIAL_HUD_OPENED_EVENT,
      // The launcher is an icon in Fixed, so the line also says which button.
      waitingText: 'Open <b>Practice</b>, the highlighted button',
      autoAdvance: true,
    },
  },
  {
    kind: 'spotlight',
    element: STATS_BODY,
    popover: {
      title: 'Setup and stats',
      // Practice opens on whichever tab the player last chose, so the copy names both rather than
      // switching tabs for them.
      description:
        "<b>Setup</b> sets the boss's health and phase, turns mechanics on or off, " +
        'and holds aids such as <b>Infinite Health</b>.<br><br>' +
        '<b>Stats</b> shows your DPS, max hit and the tick as you fight.',
      side: 'right',
      align: 'start',
    },
    // The Mobile Practice tab is the setup alone; the boss bar and orbs show the fight.
    touch: {
      title: 'Practice',
      description:
        "<b>Practice</b> sets the boss's health and phase, turns mechanics on or off, " +
        'and holds aids such as <b>Infinite Health</b>. Tap <b>Practice</b> at the top for the other groups.<br><br>' +
        '<b>Tools</b> folds this panel away and brings it back.',
    },
    resumeGuard: {
      isReady: () => !!document.querySelector(STATS_BODY),
      fallbackStep: PRACTICE_OPEN_STEP,
    },
    // On desktop the Practice pane took the pinned menu's place: leaving this step closes it, so the
    // menu (with Training and its Exit) is back before the steps that point into it. A drawer jump
    // leaves the step, with the host committing the change, before it moves on, so a jump straight
    // into the menu finds it too.
    onExit: () => window.dispatchEvent(new CustomEvent(TUTORIAL_CLOSE_PANE_EVENT)),
  },
  {
    kind: 'spotlight',
    // The wrench itself: in Fixed and Classic the `tab-bar` target is only the upper tab row, and
    // the wrench sits in the lower one. On the Mobile layout's rail it can be folded away behind
    // "Show more", so the rail (which holds that button) stands in.
    element: () =>
      document.querySelector(panelTabSelector('settings')) ?? document.querySelector('[data-tutorial="tab-bar"]'),
    popover: {
      title: 'Keybindings and audio',
      description:
        'The <b>wrench tab</b> holds <b>Keybindings</b> and <b>Audio</b>. Set your keys before your first fight.',
      side: 'left',
      align: 'center',
    },
    desktopOnly: true,
  },
  {
    kind: 'spotlight',
    popover: {
      title: 'Back to the lobby',
      description: 'In a fight, cast <b>Home Teleport</b> from the spellbook to come back to the lobby.',
    },
  },
  {
    kind: 'spotlight',
    // The menu's Settings row: the desktop Menu pane (the tour pins it open) or the Mobile Menu tab.
    element: settingsButtonSelector(),
    popover: {
      title: 'Open Settings',
      description: '<b>Settings</b> is the first row of the Menu.',
      side: 'right',
      align: 'start',
    },
    skipIfMissing: true,
    // The Mobile Menu is a grid of entries, not rows.
    touch: { description: '<b>Settings</b> is in the Menu.' },
    action: {
      event: 'tutorial:settings-opened',
      waitingText: 'Open <b>Settings</b>',
      autoAdvance: true,
      validate: (detail: unknown) => detail !== undefined || settingsOpen(),
    },
  },
  {
    kind: 'spotlight',
    element: () => document.querySelector('.controls-overlay'),
    popover: {
      title: 'Settings',
      description:
        "Game speed, graphics and the interface's layout are here, saved in this browser. " +
        'The <b>magnifier</b> searches every setting and plugin.<br><br>' +
        'Under <b>Interface</b>, <b>Game window</b> sets the resolution to match your own client.',
      side: 'left',
      align: 'start',
    },
    // No Game window: Controls hides it on phones and tablets (useIsMobileDevice), which are always
    // touch-only devices here (isTouchOnlyDevice includes the device check).
    touch: {
      description:
        "Game speed, graphics and the interface's layout are here, saved in this browser. " +
        'The <b>magnifier</b> searches every setting and plugin.',
    },
    resumeGuard: { isReady: settingsOpen, fallbackStep: SETTINGS_OPEN_STEP },
  },
  {
    kind: 'spotlight',
    element: () => document.querySelector('.controls-overlay'),
    popover: {
      title: 'Close Settings',
      description: `Close Settings with the ${CLOSE_GLYPH} at its top, or press <kbd class="kbd">Esc</kbd>.`,
      side: 'left',
      align: 'center',
    },
    skipIfMissing: true,
    touch: { description: `Close Settings with the ${CLOSE_GLYPH} at its top.` },
    action: {
      event: 'tutorial:settings-closed',
      waitingText: 'Close <b>Settings</b>',
      autoAdvance: true,
      validate: (detail: unknown) => detail !== undefined || !settingsOpen(),
    },
    resumeGuard: { isReady: settingsOpen, fallbackStep: AFTER_SETTINGS_STEP },
  },
  {
    kind: 'spotlight',
    // The Plugins button, without opening it: the Plugins tour is where the panel is explained.
    element: pluginsOpenTarget,
    popover: {
      title: 'Plugins',
      description:
        '<b>Plugins</b> holds optional overlays and tools: tile markers, NPC highlights, tick counters and more. ' +
        'The <b>Plugins</b> tour in <b>Training</b> shows how the panel works.',
      side: 'left',
      align: 'start',
    },
    skipIfMissing: true,
  },
  {
    kind: 'spotlight',
    // No target: the shortcut works from anywhere. The tour steps aside while the search is open
    // (it is aria-modal) and comes back on the next step when it closes.
    popover: {
      title: 'Quick search',
      description:
        'Press <kbd class="kbd">Ctrl + K</kbd> anywhere to search encounters, settings, plugins and keybinds. ' +
        'Typos are fine.',
    },
    desktopOnly: true,
    action: {
      event: TUTORIAL_QUICK_SEARCH_OPENED_EVENT,
      waitingText: 'Press <kbd class="kbd">Ctrl + K</kbd>',
      autoAdvance: true,
    },
  },
  {
    kind: 'spotlight',
    // The lobby again, to send the player into it. Doing what it says (an NPC's setup, Encounters,
    // Training) opens a layer over the tour, and the tour is then over rather than waiting behind it.
    element: '.grid-panel',
    popover: {
      title: 'Your first fight',
      description:
        'Select an NPC to start. <b>Training</b> in the <b>Menu</b> has lessons for some fights, ' +
        'and the <b>Advanced tools</b> and <b>Plugins</b> tours.',
      side: 'over',
      align: 'center',
    },
    endsWhenLayerOpens: true,
  },
];

export const onboardingMainTutorial: Tutorial = {
  id: 'main',
  title: 'Getting Started',
  description: 'The lobby, Encounters, Practice, keybindings, Settings and Plugins, ending on your first fight.',
  steps: STEPS,
};
