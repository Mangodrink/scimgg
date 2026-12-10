import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getAllLinePresets } from '../data/linePackPresets';
import { PLUGIN_DESCRIPTIONS } from '../data/pluginDescriptions';
import { getAllPresets } from '../data/tilePackPresets';
import { TIPS } from '../data/tips';
import { LOBBY_NPC_ENCOUNTERS } from '../encounters/lobby/metadata';
import { TRAINING_COURSES } from '../tutorial/content/courses';
import { TUTORIAL_REGISTRY } from '../tutorial/content/registry';

/**
 * AGENTS.md makes "no em-dashes" a binding rule for user-facing copy. Hyphens
 * and en-dashes are left alone: `Yama - Phase 3` and the `App · Onboarding`
 * eyebrows are deliberate.
 */
const EM_DASH = '\u2014';

/**
 * Keys that hold prose a player reads. Walked by name rather than by step kind
 * so a new tutorial step type is covered the day it is added, without this file
 * having to know the step union.
 */
const COPY_KEYS = new Set([
  'annotation',
  'body',
  'caption',
  'completedText',
  'continueLabel',
  'cue',
  'description',
  'displayName',
  'failPrompt',
  'hint',
  'impact',
  'label',
  'name',
  'prayer',
  'successMessage',
  'title',
  'waitingText',
]);

interface CopyString {
  readonly where: string;
  readonly text: string;
}

/**
 * Collect every copy-bearing string under `value`. Functions are skipped: step
 * `element` resolvers and event matchers are code, not copy.
 */
function collectCopy(value: unknown, path: string, out: CopyString[]): void {
  if (typeof value === 'function' || value === null || value === undefined) return;

  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      collectCopy(entry, `${path}[${index}]`, out);
    });
    return;
  }

  if (typeof value !== 'object') return;

  for (const [key, entry] of Object.entries(value)) {
    const childPath = `${path}.${key}`;
    if (typeof entry === 'string') {
      if (COPY_KEYS.has(key)) out.push({ where: childPath, text: entry });
      continue;
    }
    collectCopy(entry, childPath, out);
  }
}

function copyFrom(label: string, value: unknown): CopyString[] {
  const out: CopyString[] = [];
  collectCopy(value, label, out);
  return out;
}

function allUserFacingCopy(): CopyString[] {
  return [
    ...TIPS.map((tip, index) => ({ where: `TIPS[${index}]`, text: tip.text })),
    ...Object.entries(PLUGIN_DESCRIPTIONS).map(([key, text]) => ({ where: `PLUGIN_DESCRIPTIONS.${key}`, text })),
    ...copyFrom('TRAINING_COURSES', TRAINING_COURSES),
    ...copyFrom('TUTORIAL_REGISTRY', TUTORIAL_REGISTRY),
    ...copyFrom('tilePackPresets', getAllPresets()),
    ...copyFrom('linePackPresets', getAllLinePresets()),
    ...copyFrom('LOBBY_NPC_ENCOUNTERS', LOBBY_NPC_ENCOUNTERS),
  ];
}

/**
 * The pixel fonts cannot be trusted with the ellipsis: RuneScape Bold 12 and Quill 8 have no glyph
 * for it, so the browser draws it from a fallback face, and the training guidelines ban it from
 * learner text for the same reason. Checked across the shipped source rather than a list of
 * surfaces, because a word in JSX or a status message is copy too.
 */
const ELLIPSIS = '\u2026';

/** Every stylesheet and module the app ships: no tests, and not the dev-only harness page. */
function shippedSources(): string[] {
  return readdirSync('src', { recursive: true, encoding: 'utf8' })
    .map((path) => `src/${path.replaceAll('\\', '/')}`)
    .filter(
      (path) =>
        /\.(tsx?|css)$/.test(path) &&
        !path.includes('/__tests__/') &&
        !/\.test\.tsx?$/.test(path) &&
        !path.startsWith('src/harness/'),
    );
}

/** Blanks comments, keeping every line where it was so an offender is reported by its own line. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, '')).replace(/(^|\s)\/\/.*$/gm, '');
}

describe('user-facing copy style', () => {
  it('reaches every copy surface', () => {
    // Guards the walker itself: a refactor that silently stops finding copy
    // would otherwise make the em-dash check pass by inspecting nothing.
    //
    // Each surface is held to what its own shape promises, not to a total counted once: a total
    // goes stale whenever copy is cut (the tours went from 59 steps to 21), and it cannot tell one
    // surface going missing from another growing.
    const copy = allUserFacingCopy();
    const found = (surface: string) => copy.filter((entry) => entry.where.startsWith(surface)).length;

    // One string each.
    expect(found('TIPS')).toBe(TIPS.length);
    expect(found('PLUGIN_DESCRIPTIONS')).toBe(Object.keys(PLUGIN_DESCRIPTIONS).length);
    // A tour has a title and a description, and so does every step of it; gates add their lines.
    const tourSteps = TUTORIAL_REGISTRY.reduce((sum, tour) => sum + tour.steps.length, 0);
    expect(tourSteps).toBeGreaterThan(0);
    expect(found('TUTORIAL_REGISTRY')).toBeGreaterThanOrEqual(2 * (TUTORIAL_REGISTRY.length + tourSteps));
    // A course has a title and a description; a lobby card a name and a description; a preset a name.
    expect(found('TRAINING_COURSES')).toBeGreaterThanOrEqual(2 * TRAINING_COURSES.length);
    expect(found('LOBBY_NPC_ENCOUNTERS')).toBeGreaterThanOrEqual(2 * Object.keys(LOBBY_NPC_ENCOUNTERS).length);
    expect(getAllPresets().length).toBeGreaterThan(0);
    expect(found('tilePackPresets')).toBeGreaterThanOrEqual(getAllPresets().length);
    // No line presets ship (getAllLinePresets() is empty), so that surface has no floor to hold.
    expect(found('linePackPresets')).toBe(copyFrom('linePackPresets', getAllLinePresets()).length);
  });

  it('uses no em-dashes', () => {
    const offenders = allUserFacingCopy()
      .filter((entry) => entry.text.includes(EM_DASH))
      .map((entry) => `${entry.where}: ${entry.text}`);

    expect(offenders).toEqual([]);
  });

  it('uses no ellipsis character in anything the app ships', () => {
    const sources = shippedSources();
    // Guards the walk itself, as the first test guards the copy walker.
    expect(sources.length).toBeGreaterThan(500);
    expect(sources).toContain('src/components/ReplayPractice.tsx');

    const offenders = sources.flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      if (!source.includes(ELLIPSIS)) return [];
      return withoutComments(source)
        .split('\n')
        .flatMap((line, index) => (line.includes(ELLIPSIS) ? [`${path}:${index + 1}: ${line.trim()}`] : []));
    });

    expect(offenders).toEqual([]);
  });

  it('uses American spelling', () => {
    // Every pattern below matches ONLY the British form (each carries a `u`, an
    // `s`-for-`z`, or a doubled `l`), so the American spelling can never trip
    // it. That also keeps OSRS proper nouns safe: the Defence skill and the
    // Attack/Defence bonus labels are in-game names and are not listed here.
    const BRITISH = [
      /\bcolour/i,
      /\bcentre/i,
      /\bpractis/i,
      /\borganis/i,
      /\brecognis/i,
      /\banalys/i,
      /\bcustomis/i,
      /\boptimis/i,
      /\bmodelled\b/i,
      /\bcancelled\b/i,
      /\barmour/i,
      /\bbehaviour/i,
      /\bfavourite/i,
      /\bneighbour/i,
      /\bcatalogue/i,
      /\bwhilst\b/i,
    ];

    const offenders = allUserFacingCopy()
      .filter((entry) => BRITISH.some((pattern) => pattern.test(entry.text)))
      .map((entry) => `${entry.where}: ${entry.text}`);

    expect(offenders).toEqual([]);
  });
});
