import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TECHS } from '../catalog';
import type { Tech } from '../model';
import { wordCount } from '../reading';
import { variationName, variationsOf } from '../tech';

/**
 * Lesson text is American English: every string of a shipped Tech a learner can read. Game names stay
 * as the game spells them (a prayer, spell, item or stat: "Defence"), which none of the patterns
 * below match. Text a check builds as it runs (a miss's reason) is not reachable from a Tech; it is
 * read from the sources below, and the lessons' controls and transcripts show it as it comes out.
 */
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
  /\bcancell/i,
  /\btravell/i,
  /\barmour/i,
  /\bbehaviour/i,
  /\bfavour/i,
  /\bneighbour/i,
  /\bcatalogue/i,
  /\bjudgement/i,
  /\bwhilst\b/i,
  /\blearnt\b/i,
  /\bgrey\b/i,
  /\b(to|after|back|for|up|down|on)wards\b/i,
];
const EM_DASH = '\u2014';
/**
 * Characters the app's pixel faces (RuneScape Bold 12, Plain 12, Plain 11) do not have, so a fallback
 * font would draw them: the curly apostrophe, the single angle quotes, the arrows, the small
 * triangle, the heavy cross, and the ellipsis. Write a straight apostrophe and three periods.
 */
const NOT_IN_GAME_FONTS = /[\u2019\u2039\u203a\u2192\u2190\u25b8\u2715\u2026]/;

/**
 * The most words a miss's reason may have. A reason says what happened, in one or two sentences: the
 * advice is the tip's, shown with it. A Drill also waits the reason's reading time before it sets the
 * fight up again, so a long reason is a long wait.
 */
const MISS_REASON_WORDS = 30;

/**
 * Where a lesson teaches at length, and so may run past {@link MISS_REASON_WORDS}: its description, a
 * section's opening summary and the chooser's lines.
 */
const TEACHING = /\/ (about|menu summary|menu topic .*|.* summary)$/;

/** Every authored string of `tech` a learner can be shown, with where it is. */
function copyOf(tech: Tech): { where: string; text: string }[] {
  const copy: { where: string; text: string }[] = [];
  const add = (where: string, text: string | undefined | null) => {
    if (typeof text === 'string' && text !== '') copy.push({ where: `${tech.id} / ${where}`, text });
  };
  add('title', tech.title);
  add('about', tech.about);
  add('topic', tech.topic);
  const menu = tech.situation.trainingMenu;
  add('menu subtitle', menu?.subtitle);
  add('menu summary', menu?.summary);
  for (const [topic, line] of Object.entries(menu?.topics ?? {})) add(`menu topic ${topic}`, `${topic}: ${line}`);
  for (const world of variationsOf(tech)) {
    const name = variationName(world);
    add('variation', name);
    for (const section of world.sections) {
      const at = `${name ?? 'world'} / ${section.id}`;
      add(`${at} name`, section.name);
      add(`${at} summary`, section.summary);
      add(`${at} start`, section.start.name);
      add(`${at} timeout`, section.goal.timeout);
      const unended = section.until?.onTimeout;
      if (unended?.passed === false) add(`${at} end timeout`, unended.reason);
      for (const input of section.example) add(`${at} prompt`, input.decision);
      for (const check of [...section.goal.avoid, ...section.goal.expect, ...section.goal.checkpoints]) {
        add(`${at} check`, check.name);
        add(`${at} advice`, check.reminder?.advice);
        if ('miss' in check) add(`${at} miss`, check.miss);
      }
    }
  }
  return copy;
}

const copy = TECHS.flatMap(copyOf);

describe('lesson text', () => {
  it('is found for every Tech', () => {
    for (const tech of TECHS) expect(copy.some((entry) => entry.where.startsWith(`${tech.id} /`))).toBe(true);
  });

  it('uses American spelling', () => {
    const offenders = copy
      .filter((entry) => BRITISH.some((pattern) => pattern.test(entry.text)))
      .map((entry) => `${entry.where}: ${entry.text}`);
    expect(offenders).toEqual([]);
  });

  it('uses no em-dashes', () => {
    expect(copy.filter((entry) => entry.text.includes(EM_DASH)).map((entry) => entry.where)).toEqual([]);
  });

  it('uses only characters the game fonts have', () => {
    const offenders = copy
      .filter((entry) => NOT_IN_GAME_FONTS.test(entry.text))
      .map((entry) => `${entry.where}: ${entry.text}`);
    expect(offenders).toEqual([]);
  });
});

/**
 * The same for every string the training code itself can say (a miss's reason, a hold's refusal, a
 * note, an error): read from the sources, comments set aside, since much of it is built as the fight
 * runs. Any code outside a comment counts, so the character cannot hide in a template.
 */
describe('text the training code says', () => {
  const ROOT = resolve(import.meta.dirname, '..');
  const sources = readdirSync(ROOT, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.parentPath.includes('__tests__'))
    .map((entry) => join(entry.parentPath, entry.name));
  /** The file with its comments blanked, line numbers kept. */
  const code = (file: string) =>
    readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
      .replace(/(^|\s)\/\/.*$/gm, '');

  /**
   * Every string literal of `source` (comments already blanked), with its line. A template counts each
   * `${...}` as one word, which is the least it can be.
   */
  const literals = (source: string): { line: number; text: string }[] => {
    const found: { line: number; text: string }[] = [];
    let at = 0;
    const lineAt = (index: number) => source.slice(0, index).split('\n').length;
    /** Reads the literal opened at `at` by `quote`, leaving `at` past its close. */
    const read = (quote: string): string => {
      let text = '';
      at += 1;
      while (at < source.length && source[at] !== quote) {
        if (source[at] === '\\') {
          text += source[at + 1];
          at += 2;
        } else if (quote === '`' && source.startsWith('${', at)) {
          at += 2;
          scan(true);
          text += ' word ';
        } else {
          text += source[at];
          at += 1;
        }
      }
      at += 1;
      return text;
    };
    /** Reads code from `at`: to the brace closing an interpolation, or to the end of the source. */
    const scan = (interpolation: boolean): void => {
      for (let depth = 0; at < source.length; ) {
        const char = source[at];
        if (char === "'" || char === '"' || char === '`') {
          const line = lineAt(at);
          found.push({ line, text: read(char) });
        } else if (char === '/' && /(^|[(,=:[!&|?{};\n]|\breturn)\s*$/.test(source.slice(Math.max(0, at - 12), at))) {
          // A regular expression, where an operand may begin: skipped whole, since it may hold a quote.
          at += 1;
          for (let inClass = false; at < source.length && (inClass || source[at] !== '/'); at++) {
            if (source[at] === '\\') at += 1;
            else if (source[at] === '[') inClass = true;
            else if (source[at] === ']') inClass = false;
          }
          at += 1;
        } else {
          if (char === '{') depth += 1;
          if (char === '}') depth -= 1;
          at += 1;
          if (interpolation && depth < 0) return;
        }
      }
    };
    scan(false);
    return found;
  };

  it('finds the lessons and the framework', () => {
    expect(sources.some((file) => file.endsWith('session.ts'))).toBe(true);
    expect(sources.some((file) => file.includes(join('content', 'yama')))).toBe(true);
  });

  it('uses only characters the game fonts have, and no ellipsis', () => {
    const offenders = sources.flatMap((file) =>
      code(file)
        .split('\n')
        .flatMap((line, index) =>
          NOT_IN_GAME_FONTS.test(line) ? [`${relative(ROOT, file)}:${index + 1}: ${line.trim()}`] : [],
        ),
    );
    expect(offenders).toEqual([]);
  });

  /**
   * A miss's reason is short ({@link MISS_REASON_WORDS}). The reasons a Tech states outright are read
   * from it. One a check builds as the fight runs is a string somewhere in the sources, so every
   * string there longer than the ceiling must be text a lesson teaches with (found on a Tech above):
   * then no reason, refusal or note can be longer either. The rail and the chooser (`components/`)
   * say no reasons of their own.
   */
  it('keeps a miss reason to thirty words', () => {
    const teaching = new Set(copy.filter((entry) => TEACHING.test(entry.where)).map((entry) => entry.text));
    const stated = copy
      .filter((entry) => / (timeout|end timeout|miss|advice)$/.test(entry.where))
      .filter((entry) => wordCount(entry.text) > MISS_REASON_WORDS)
      .map((entry) => `${entry.where} (${wordCount(entry.text)} words): ${entry.text}`);
    expect(stated).toEqual([]);
    const all = sources
      .filter((file) => !relative(ROOT, file).startsWith('components'))
      .flatMap((file) => literals(code(file)).map((literal) => ({ ...literal, file: relative(ROOT, file) })));
    // The scan reads the lessons: their long teaching text is among what it finds.
    expect(all.some((literal) => teaching.has(literal.text))).toBe(true);
    const long = all
      .filter((literal) => wordCount(literal.text) > MISS_REASON_WORDS && !teaching.has(literal.text))
      .map((literal) => `${literal.file}:${literal.line} (${wordCount(literal.text)} words): ${literal.text}`);
    expect(long).toEqual([]);
  });
});
