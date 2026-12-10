// @vitest-environment happy-dom
// The row hooks below dispatch a real CustomEvent on `window`, which the default node environment
// does not have.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ENCOUNTER_PLUGINS } from '../../../data/encounterPlugins';
import { PLUGIN_DESCRIPTIONS } from '../../../data/pluginDescriptions';
import { EXAMPLE_PLUGIN, pluginsButton, pluginsTutorial } from '../plugins';

/**
 * The Plugins tour shows how the panel works, on one row. It has no step per plugin: what each
 * plugin does is its row's own description (`src/components/__tests__/pluginDescriptions.test.ts`
 * holds that contract), so adding a plugin never touches the tour.
 */

const steps = pluginsTutorial.steps;
const titles = steps.map((step) => step.popover.title);
const panelSource = readFileSync(join(__dirname, '../../../components/PluginsPanel.tsx'), 'utf8');

afterEach(() => {
  document.body.innerHTML = '';
});

describe('pluginsTutorial — four steps about the panel, none about a plugin', () => {
  it('opens the panel, says how it works, shows one row opened, and ends as the panel closes', () => {
    expect(titles).toEqual(['Plugins', 'How plugins work', 'Inside a plugin', 'Close Plugins']);
  });

  it('has no step named for a plugin', () => {
    const labels = [...panelSource.matchAll(/<PluginRow[\s\S]*?\slabel="([^"]+)"/g)].map((match) => match[1]);
    expect(labels.length).toBeGreaterThanOrEqual(10);
    expect(titles.filter((title) => labels.includes(title))).toEqual([]);
  });

  it('waits only for the panel to open and to close, with no line that cannot be read', () => {
    const gated = steps.filter((step) => step.action);
    expect(gated.map((step) => step.popover.title)).toEqual(['Plugins', 'Close Plugins']);
    expect(gated.map((step) => step.action?.event)).toEqual(['tutorial:plugins-opened', 'tutorial:plugins-closed']);
    for (const step of gated) {
      expect(step.action?.autoAdvance).toBe(true);
      expect(step.action?.completedText).toBeUndefined();
    }
  });

  it('ends on the step that closes the panel: closing it is the end of the tour', () => {
    const last = steps[steps.length - 1];
    expect(last.popover.title).toBe('Close Plugins');
    document.body.innerHTML = '<aside class="plugins-overlay open"></aside>';
    expect(last.action?.validate?.(undefined)).toBe(false);
    document.body.innerHTML = '<aside class="plugins-overlay"></aside>';
    expect(last.action?.validate?.(undefined)).toBe(true);
  });

  it('sends a step inside the panel back to the one that opens it when the panel is closed', () => {
    for (const title of ['How plugins work', 'Inside a plugin', 'Close Plugins']) {
      const step = steps[titles.indexOf(title)];
      document.body.innerHTML = '<aside class="plugins-overlay"></aside>';
      expect(step.resumeGuard?.isReady(), title).toBe(false);
      expect(step.resumeGuard?.fallbackStep, title).toBe(0);
      document.body.innerHTML = '<aside class="plugins-overlay open"></aside>';
      expect(step.resumeGuard?.isReady(), title).toBe(true);
    }
  });
});

describe('pluginsTutorial — the row it opens', () => {
  const example = steps[titles.indexOf('Inside a plugin')];

  it('is a real row of the panel, one every layout and the lobby have, under the key the panel reads', () => {
    const row = new RegExp(`<PluginRow\\s+label="${EXAMPLE_PLUGIN.label}"\\s+pluginKey="${EXAMPLE_PLUGIN.key}"`);
    expect(panelSource).toMatch(row);
    // Not one of the rows a fight adds.
    expect(Object.keys(ENCOUNTER_PLUGINS)).not.toContain(EXAMPLE_PLUGIN.key);
    expect(PLUGIN_DESCRIPTIONS[EXAMPLE_PLUGIN.key]).toBeTruthy();
    expect(example.desktopOnly).toBeUndefined();
    expect(example.popover.description).toContain(`<b>${EXAMPLE_PLUGIN.label}</b>`);
  });

  it('points at that row by its name', () => {
    document.body.innerHTML =
      '<aside class="plugins-overlay open">' +
      '<div class="plugin-row"><span class="plugin-name">Anti Drag</span></div>' +
      `<div class="plugin-row" id="example"><span class="plugin-name">${EXAMPLE_PLUGIN.label}</span></div>` +
      '</aside>';
    const target = typeof example.element === 'function' ? example.element() : null;
    expect(target).toBe(document.getElementById('example'));
    expect(example.skipIfMissing).toBe(true);
  });

  it('opens the row as the step comes up and closes it as the step is left', () => {
    const details: unknown[] = [];
    const listener = (event: Event) => {
      if (event instanceof CustomEvent) details.push(event.detail);
    };
    window.addEventListener('tutorial:plugin-settings', listener);
    example.onEnter?.();
    example.onExit?.();
    window.removeEventListener('tutorial:plugin-settings', listener);
    expect(details).toEqual([
      { pluginKey: EXAMPLE_PLUGIN.key, expanded: true },
      { pluginKey: EXAMPLE_PLUGIN.key, expanded: false },
    ]);
  });
});

describe('pluginsTutorial — the Plugins button in either layout', () => {
  const openStep = steps[0];
  const target = () => (typeof openStep.element === 'function' ? openStep.element() : null);

  it('points at the desktop button in the top chrome', () => {
    document.body.innerHTML =
      '<div class="top-chrome__item" data-tucked="false"><button class="launcher-btn" data-tutorial="plugins-button">Plugins</button></div>';
    expect(target()?.textContent).toBe('Plugins');
    expect(pluginsButton()).toBe(target());
  });

  it("points at the Mobile tool window's Menu entry, where Mobile keeps Plugins", () => {
    document.body.innerHTML =
      '<nav class="sidebar-nav sidebar-nav--tools"><button class="controls-toggle-open">Settings</button>' +
      '<button class="controls-toggle-open" data-tutorial="plugins-button">Plugins</button></nav>';
    expect(target()?.getAttribute('data-tutorial')).toBe('plugins-button');
  });

  it('points at the open panel instead of a button hidden behind it', () => {
    document.body.innerHTML =
      '<div class="top-chrome__item" data-tucked="true"><button data-tutorial="plugins-button">Plugins</button></div>' +
      '<nav class="sidebar-nav sidebar-nav--tools"><button data-tutorial="plugins-button">Plugins</button></nav>' +
      '<div class="plugins-overlay open"></div>';
    expect(pluginsButton()).toBeNull();
    expect(target()).toBe(document.querySelector('.plugins-overlay'));
  });

  it('points at the open panel, not the desktop button beside it that would close it again', () => {
    document.body.innerHTML =
      '<div class="top-chrome__item" data-tucked="false"><button class="launcher-btn is-open" aria-pressed="true" data-tutorial="plugins-button">Plugins</button></div>' +
      '<div class="plugins-overlay open"></div>';
    expect(pluginsButton()).toBeNull();
    expect(target()).toBe(document.querySelector('.plugins-overlay'));
  });
});
