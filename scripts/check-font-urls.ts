/**
 * `npm run build`'s font URL check (scripts/assets/fontUrls.ts): the shipped fonts hash to
 * `FONT_URL_VERSION`, and every font reference in the build carries that version, so a returning
 * visitor whose browser cached the old bytes as immutable fetches the new ones.
 *
 *   npx tsx scripts/check-font-urls.ts [dist-directory]
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FONT_URL_VERSION, unversionedFontUrls } from './assets/fontUrls';
import { PIXEL_FONTS } from './assets/generateFonts';

/** A hash over every font in `fontDir`, in `PIXEL_FONTS` order, shortened like `FONT_URL_VERSION`. */
export function fontContentVersion(fontDir: string): string {
  const hash = createHash('sha256');
  for (const font of PIXEL_FONTS) {
    hash
      .update(font.file)
      .update('\0')
      .update(readFileSync(path.join(fontDir, `${font.file}.ttf`)));
  }
  return hash.digest('hex').slice(0, FONT_URL_VERSION.length);
}

const TEXT_FILE = /\.(?:html|css|js|mjs|json|txt|xml|webmanifest)$/;

function* textFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* textFiles(file);
    else if (TEXT_FILE.test(entry.name)) yield file;
  }
}

export function checkFontUrls(dist: string): string[] {
  const problems: string[] = [];
  const shipped = fontContentVersion(path.join(dist, 'fonts'));
  if (shipped !== FONT_URL_VERSION) {
    problems.push(
      `the fonts in ${path.join(dist, 'fonts')} hash to ${shipped}, not FONT_URL_VERSION ${FONT_URL_VERSION}: ` +
        'set FONT_URL_VERSION in scripts/assets/fontUrls.ts and every ?v= font reference to it',
    );
  }
  let versioned = 0;
  for (const file of textFiles(dist)) {
    const text = readFileSync(file, 'utf-8');
    const stale = unversionedFontUrls(text);
    versioned += text.split(`.ttf?v=${FONT_URL_VERSION}`).length - 1;
    for (const url of new Set(stale))
      problems.push(`${path.relative(dist, file).split(path.sep).join('/')} references ${url}`);
  }
  if (versioned === 0) problems.push(`no file in ${dist} references a font at ?v=${FONT_URL_VERSION}`);
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const problems = checkFontUrls(dist);
  if (problems.length > 0) {
    console.error(`[check-font-urls] ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`[check-font-urls] every font reference in ${dist} is at ?v=${FONT_URL_VERSION}`);
}
