import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENCOUNTER_PLUGINS } from '../../data/encounterPlugins';
import { PLUGIN_DESCRIPTION_MAX_WORDS, PLUGIN_DESCRIPTIONS } from '../../data/pluginDescriptions';
import { SETTINGS_SEARCH_ENTRIES } from '../../settingsSearch/entries';
import { pluginSearchId } from '../../settingsSearch/ids';

/**
 * The contract for a plugin: its row in the Plugins panel has a description, one short sentence,
 * in `src/data/pluginDescriptions.ts`. The panel shows it when the row is opened and settings
 * search shows the same text.
 *
 * When you add a plugin (a `<PluginRow pluginKey="...">` in PluginsPanel.tsx), typecheck fails
 * until its key has a description, and this suite holds the description to the rule. See the
 * add-plugin guide (`.agents/skills/add-plugin/SKILL.md`). The app-wide copy rules (American
 * spelling, no em-dashes) are held for these lines too by `src/__tests__/copyStyle.test.ts`.
 */

const panelSource = readFileSync(join(__dirname, '../PluginsPanel.tsx'), 'utf8');
/** Every row of the panel, in panel order. */
const rows = [...panelSource.matchAll(/<PluginRow\s+label="([^"]+)"\s+pluginKey="([^"]+)"/g)].map((match) => ({
  label: match[1],
  key: match[2],
}));
const described = Object.entries(PLUGIN_DESCRIPTIONS);
const words = (text: string) => text.trim().split(/\s+/);

describe('plugin descriptions — one per row of the Plugins panel', () => {
  it('found the panel rows (regex sanity check)', () => {
    expect(rows.length).toBeGreaterThanOrEqual(20);
    expect(panelSource.match(/<PluginRow\b/g)?.length).toBe(rows.length);
  });

  it('describes every row', () => {
    const missing = rows.filter(({ key }) => !(key in PLUGIN_DESCRIPTIONS)).map(({ label }) => label);
    expect(missing, 'Add the plugin to PLUGIN_DESCRIPTIONS in src/data/pluginDescriptions.ts.').toEqual([]);
  });

  it('describes nothing that is not a row', () => {
    const keys = rows.map(({ key }) => key);
    expect(described.map(([key]) => key).filter((key) => !keys.includes(key))).toEqual([]);
  });

  it('lists them in panel order, so the file reads as the panel does', () => {
    expect(described.map(([key]) => key)).toEqual(rows.map(({ key }) => key));
  });

  it('describes every plugin a fight adds', () => {
    for (const key of Object.keys(ENCOUNTER_PLUGINS)) expect(PLUGIN_DESCRIPTIONS, key).toHaveProperty(key);
  });
});

describe('plugin descriptions — very short, and readable in the pixel fonts', () => {
  it.each(described)(`%s: one sentence of at most ${PLUGIN_DESCRIPTION_MAX_WORDS} words`, (_key, text) => {
    expect(words(text).length).toBeLessThanOrEqual(PLUGIN_DESCRIPTION_MAX_WORDS);
    expect(words(text).length).toBeGreaterThanOrEqual(3);
    // One sentence: it starts with a capital, ends with its only full stop, and has no second clause
    // behind a semicolon or a line break.
    expect(text).toMatch(/^[A-Z]/);
    expect(text.endsWith('.')).toBe(true);
    expect(text.slice(0, -1)).not.toMatch(/[.!?;\n]/);
  });

  it('keeps the whole list short: about ten words each on average', () => {
    const total = described.reduce((sum, [, text]) => sum + words(text).length, 0);
    expect(total / described.length).toBeLessThanOrEqual(11);
  });

  it.each(described)('%s: says what it does, not where, how to set it, or how to drive it', (_key, text) => {
    // No notes about layouts, no keys or clicks to press, no markup: those belong to the options.
    expect(text).not.toMatch(/\b(Fixed|Resizable|Mobile|desktop|layouts?)\b/);
    expect(text).not.toMatch(/\b(Ctrl|Alt|Shift|right-click|press|hold)\b/i);
    expect(text).not.toMatch(/[<>]/);
  });

  it.each(described)('%s: uses only characters the pixel fonts have', (_key, text) => {
    // Missing from RuneScape Bold 12, Plain 12 and Plain 11 (measured in the app); the ellipsis is drawn wrongly.
    expect(text).not.toMatch(/[’‘“”‹›→←▸✕…—–]/);
  });
});

describe('plugin descriptions — one text for the panel and the search', () => {
  it('opens a row on its description', () => {
    expect(panelSource).toMatch(/<p className="plugin-description">\{PLUGIN_DESCRIPTIONS\[pluginKey\]\}<\/p>/);
  });

  it('gives each indexed plugin the same sentence in settings search', () => {
    const entries = SETTINGS_SEARCH_ENTRIES.filter((entry) => entry.kind === 'plugin');
    expect(entries.length).toBeGreaterThanOrEqual(20);
    for (const entry of entries) {
      const key = described.find(([candidate]) => pluginSearchId(candidate) === entry.id)?.[0];
      expect(key, entry.title).toBeDefined();
      expect(entry.description, entry.title).toBe(PLUGIN_DESCRIPTIONS[key as keyof typeof PLUGIN_DESCRIPTIONS]);
    }
  });
});
