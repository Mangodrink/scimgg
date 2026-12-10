import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(import.meta.dirname, '../..');
const TUTORIAL = join(SRC, 'tutorial');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
}

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

/** Every relative import, resolved to a path under `src/`. */
function imports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(SPECIFIER)]
    .map((match) => match[1])
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => relative(SRC, resolve(dirname(file), specifier)));
}

/** The tutorial system itself: everything in `src/tutorial/` but the lessons and the tests. */
const GENERIC = sourceFiles(TUTORIAL).filter((file) => {
  const path = relative(TUTORIAL, file);
  return !path.startsWith(`content${sep}`) && !path.split(sep).includes('__tests__');
});

describe('tutorial dependency direction', () => {
  it('finds the generic tutorial files', () => {
    expect(GENERIC.map((file) => relative(TUTORIAL, file))).toEqual(
      expect.arrayContaining(['types.ts', join('runtime', 'SpotlightRunner.ts')]),
    );
  });

  it('sees the imports a file makes', () => {
    expect(imports(join(TUTORIAL, 'runtime/useTutorialDirector.ts'))).toContain(join('core', 'SimulationEngine'));
  });

  it('keeps the generic tutorial files off src/encounters/', () => {
    const offenders = GENERIC.flatMap((file) =>
      imports(file)
        .filter((target) => target === 'encounters' || target.startsWith(`encounters${sep}`))
        .map((target) => `${relative(SRC, file)} imports ${target}`),
    );
    expect(offenders, 'only src/tutorial/content/ may import an encounter').toEqual([]);
  });
});
