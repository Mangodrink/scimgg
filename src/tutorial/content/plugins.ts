import { closeGlyphMarkup } from '../../components/ui/closeGlyph';
import type { PluginKey } from '../../data/pluginDescriptions';
import type { SpotlightStep, Tutorial } from '../types';

/**
 * The Plugins tour shows how the panel works on one row. What each plugin does is not the tour's to
 * say: every row carries its own description (data/pluginDescriptions.ts), shown when it is opened.
 */

const pluginsPanelOpen = () => !!document.querySelector('.plugins-overlay.open');

/**
 * The Plugins button that opens the panel: desktop's, in the top chrome's right corner, or the
 * Mobile tool window's Menu entry. Null once the panel is open, so a step falls back to the panel:
 * desktop's button stays beside the open panel, but pressed it would close it again, and the Menu
 * entry stays in the docked window, out of sight.
 */
export function pluginsButton(): Element | null {
  if (pluginsPanelOpen()) return null;
  return (
    document.querySelector('.top-chrome__item:not([data-tucked="true"]) [data-tutorial="plugins-button"]') ??
    document.querySelector('.sidebar-nav--tools [data-tutorial="plugins-button"]')
  );
}

/**
 * What a step about Plugins points at: the button, or the panel once it is open. Never the button
 * alone: a tour can start with the panel already open, and a step pointing only at the button then
 * reads as missing and is dropped.
 */
export function pluginsOpenTarget(): Element | null {
  return pluginsButton() ?? document.querySelector('.plugins-overlay');
}

/** The row the tour opens: in every layout and outside any fight, with a switch, options and a description. */
export const EXAMPLE_PLUGIN = { key: 'attackTimerMetronome', label: 'Attack Timer Metronome' } as const satisfies {
  key: PluginKey;
  label: string;
};

function pluginRow(name: string): Element | null {
  return (
    [...document.querySelectorAll('.plugins-overlay .plugin-row')].find(
      (row) => row.querySelector('.plugin-name')?.textContent === name,
    ) ?? null
  );
}

/** The event name must match TUTORIAL_PLUGIN_SETTINGS_EVENT in PluginsPanel.tsx. */
function setRowOpen(pluginKey: PluginKey, expanded: boolean): void {
  window.dispatchEvent(new CustomEvent('tutorial:plugin-settings', { detail: { pluginKey, expanded } }));
}

/** The panel's close button, drawn as it looks: the app's one close X. */
const CLOSE_GLYPH = `<span class="tutorial-inline-glyph">${closeGlyphMarkup()}</span>`;

// A gate that moves on by itself has no completed line: it would show for one frame
// (docs/design/training-guidelines.md, Reading).
const STEPS: SpotlightStep[] = [
  {
    kind: 'spotlight',
    element: pluginsOpenTarget,
    popover: {
      title: 'Plugins',
      description: "Plugins add overlays and tools, modeled on RuneLite's.",
      side: 'left',
      align: 'start',
    },
    action: {
      event: 'tutorial:plugins-opened',
      waitingText: 'Open <b>Plugins</b>',
      autoAdvance: true,
      validate: (detail: unknown) => detail !== undefined || pluginsPanelOpen(),
    },
  },
  {
    kind: 'spotlight',
    element: () => document.querySelector('.plugins-overlay'),
    popover: {
      title: 'How plugins work',
      description:
        'Each row is one plugin. Its switch turns it on; the arrow beside its name opens it.<br><br>' +
        'Changes save as you make them. The <b>magnifier</b> searches every plugin and setting.',
      side: 'left',
      align: 'start',
    },
    resumeGuard: { isReady: pluginsPanelOpen, fallbackStep: 0 },
    skipIfMissing: true,
  },
  {
    kind: 'spotlight',
    // The row opens as the step comes up and closes as it is left, so the player sees an open row
    // without having to find the arrow first.
    element: () => pluginRow(EXAMPLE_PLUGIN.label),
    popover: {
      title: 'Inside a plugin',
      description:
        `This is <b>${EXAMPLE_PLUGIN.label}</b>, opened. The first line says what the plugin does; ` +
        'its options follow.',
      side: 'left',
      align: 'center',
    },
    skipIfMissing: true,
    resumeGuard: { isReady: pluginsPanelOpen, fallbackStep: 0 },
    onEnter: () => setRowOpen(EXAMPLE_PLUGIN.key, true),
    onExit: () => setRowOpen(EXAMPLE_PLUGIN.key, false),
  },
  {
    kind: 'spotlight',
    // The last step: closing the panel is what ends the tour.
    element: () => document.querySelector('.plugins-overlay'),
    popover: {
      title: 'Close Plugins',
      description: `That is the whole panel. Close it with the ${CLOSE_GLYPH} at its top.`,
      side: 'left',
      align: 'start',
    },
    skipIfMissing: true,
    // Nothing to close when the panel is already shut (a tour picked up again later): start over.
    resumeGuard: { isReady: pluginsPanelOpen, fallbackStep: 0 },
    action: {
      event: 'tutorial:plugins-closed',
      waitingText: 'Close <b>Plugins</b>',
      autoAdvance: true,
      validate: (detail: unknown) => detail !== undefined || !pluginsPanelOpen(),
    },
  },
];

export const pluginsTutorial: Tutorial = {
  id: 'plugins',
  title: 'Plugins',
  description: 'How the Plugins panel works: switches, opening a plugin, and where it says what each one does.',
  steps: STEPS,
};
