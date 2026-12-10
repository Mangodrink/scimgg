---
name: add-plugin
description: Add, rename or remove a plugin in the Scim.GG Plugins panel, covering its persisted setting, panel row, one-sentence description, App wiring and settings-search entries, which tests keep in sync.
---

# Adding a plugin

Every plugin is a persisted on/off setting shown as a `<PluginRow>` in the Plugins
panel. Each panel row needs a description, one short sentence shown when the row is
opened and in settings search, and a settings-search entry. Typecheck fails on a row
with no description,
[`pluginDescriptions.test.ts`](../../../src/components/__tests__/pluginDescriptions.test.ts)
holds the description to its rule, and the settings-search anchor tests in
[`PluginsPanel.test.tsx`](../../../src/components/__tests__/PluginsPanel.test.tsx)
fail on a missing entry, so add all three in the same change. The Plugins tour shows
how the panel works on one row and has no step per plugin: a new plugin does not
touch it.

Plugins are client-side presentation and input tools. A toggle that changes
simulation behavior is a mechanics toggle in `MechanicsConfig`
([`src/types/simulation.ts`](../../../src/types/simulation.ts)), not a plugin.

For a worked example, `rg -n tickAudioMetronomeEnabled src --glob '!**/__tests__/**'`
lists every integration point of a minimal plugin.

## Checklist

1. **Persisted setting**: in
   [`src/hooks/usePersistedSettings.ts`](../../../src/hooks/usePersistedSettings.ts),
   add `<name>Enabled: boolean` to `PersistedSettings`, to
   `PERSISTED_SETTINGS_DEFAULTS` (choose the default deliberately; overlays usually
   default off), and to the `PersistedSettingsShape` schema as
   `z.boolean().catch(PERSISTED_SETTINGS_DEFAULTS.<name>Enabled)`. Typecheck
   enforces the schema entry.
2. **Panel row**: in
   [`src/components/PluginsPanel.tsx`](../../../src/components/PluginsPanel.tsx),
   add `<name>Enabled` and `on<Name>Toggle` props and a
   `<PluginRow label="..." pluginKey="<key>" isOn={...} onToggle={...}
   expanded={expandedPlugins.<key>} onToggleExpand={() => toggleExpand('<key>')}>`,
   with its options as children if it has any. Every row opens, options or not:
   its body starts with the description. The `label` is the visible name.
   `pluginKey` is the row's expand key, its description's key and its search anchor
   (`plugins.<key>`). Each option's
   `SettingRow` needs a `searchId`: `pluginSearchId('<key>', '<option label>')`, or
   `null` with a comment when an enclosing group carries the anchor.
3. **App wiring**: in [`src/App.tsx`](../../../src/App.tsx), pass the setting and
   `onToggle={() => updateSetting('<name>Enabled', !<name>Enabled)}` to
   `<PluginsPanel>`, then gate the plugin's render layer or hook on the setting. If
   it changes what a replay viewer sees (panel layout, orbs), check whether it
   belongs in `ReplayPresentationVariants`
   ([`src/core/replayPresentation.ts`](../../../src/core/replayPresentation.ts)), as
   `compactOrbsEnabled` does.
4. **Description**: in
   [`src/data/pluginDescriptions.ts`](../../../src/data/pluginDescriptions.ts), add
   `<key>: '<what it does>'` to `PLUGIN_DESCRIPTIONS` at the row's position in the
   panel. It is the one text for the plugin: the open row shows it and settings
   search shows it under the plugin's result.
   - One sentence that says what the plugin does, in the player's words. Aim for
     about ten words; fifteen is the limit the test enforces.
   - No list of its options, no instructions that belong to an option, no notes
     about layouts. The options say the rest themselves.
   - Say only what the plugin's code does. American English, the game's own names
     as the game spells them, RuneLite named only where that is the clearest
     description, a straight apostrophe, and no character the pixel fonts lack.
   - Dev-only tooling has a description too: every row does.
5. **Search entries**: in
   [`src/settingsSearch/entries.ts`](../../../src/settingsSearch/entries.ts), add
   `plugin('<key>', '<exact label>', { keywords })` in panel order, and
   a `pluginOption(...)` for each option with an anchor. The plugin's entry takes its
   description from `PLUGIN_DESCRIPTIONS`; do not write a second one. Keywords are the words
   players type instead of the label: everyday words, the RuneLite plugin and
   config names, OSRS slang. Map a word only to rows that really do that thing.
   The "settings-search anchors" tests in `PluginsPanel.test.tsx` render the panel
   with every row and option showing and fail on an anchor with no entry, or an
   entry with no anchor. A row shown only some of the time (Zuk Set Timer) must be
   rendered there too. Dev-only anchors go in that test's expected unindexed list,
   with a comment.
6. **Encounter plugins**: a plugin that acts only in certain encounters goes in
   `ENCOUNTER_PLUGINS`
   ([`src/data/encounterPlugins.ts`](../../../src/data/encounterPlugins.ts)) with its
   encounter kinds; a new encounter also needs its heading in
   `ENCOUNTER_PLUGIN_SECTION_NAMES` there.
   - Its row sits at the top of the panel under the loaded encounter's heading
     (alphabetical there), gated on `isEncounterPluginShown(key, encounterKind)`.
   - Its description goes with the other encounter plugins at the top of
     `PLUGIN_DESCRIPTIONS`, in the same order as the rows.
   - Its search entries carry `whenUnavailable` saying where it is available, as
     the TzHaar HP Tracker's and the Additions plugins' do.
   - Its setting persists everywhere, but App hands the scene its options through
     `encounterPluginOptions(key, settledEncounterKind, enabled, options)`, never
     the raw toggle, so it is off outside its encounters, including the lobby.
   - Prefer one plugin per encounter (Inferno Additions, Colosseum Additions) over
     one row whose options apply in some encounters only.
7. **Verify** with the plugin's own tests plus:

   ```bash
   npx vitest run src/components/__tests__/pluginDescriptions.test.ts src/settingsSearch src/components/__tests__/PluginsPanel.test.tsx src/hooks/__tests__/usePersistedSettings.test.ts
   ```

## Renaming or removing a plugin

On a rename, keep the `pluginKey` (it is the search id and the description's key)
and change only the label and the search entry's title. On a removal, delete the
row, its line in `PLUGIN_DESCRIPTIONS` and its search entries;
`pluginDescriptions.test.ts` fails on a description with no row. The Plugins tour
opens one row as its example (`EXAMPLE_PLUGIN` in
[`src/tutorial/content/plugins.ts`](../../../src/tutorial/content/plugins.ts)); if
that is the plugin being renamed or removed, `plugins.test.ts` fails until the
example names a row that exists.
