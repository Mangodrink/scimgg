import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENCOUNTER_CATALOG } from '../../encounters/catalog';

const SRC = resolve(import.meta.dirname, '../..');
const TRAINING = join(SRC, 'training');
const ENCOUNTERS = join(SRC, 'encounters');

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

/** The framework itself: everything in `src/training/` but the encounter content and the tests that drive real engines. */
const GENERIC = sourceFiles(TRAINING).filter((file) => {
  const path = relative(TRAINING, file);
  return !path.startsWith('content/') && !path.startsWith('__tests__/');
});

describe('training dependency direction', () => {
  it('finds the generic framework files', () => {
    expect(GENERIC.map((file) => relative(TRAINING, file))).toEqual(
      expect.arrayContaining(['catalog.ts', 'driver.ts', 'judge.ts', 'model.ts', 'performance.ts', 'tech.ts']),
    );
  });

  it('sees the imports an encounter binding makes', () => {
    expect(imports(join(TRAINING, 'content/yama/binding.ts'))).toContain('encounters/yamaP3/waves');
  });

  it('keeps the session off the catalog: whoever starts a lesson hands it what the lesson builds on', () => {
    // The catalog loads every Tech eagerly; a session plays one, and a headless one needs no other.
    expect(imports(join(TRAINING, 'session.ts'))).not.toContain('training/catalog');
  });

  it('keeps the generic framework off src/encounters/', () => {
    const offenders = GENERIC.flatMap((file) =>
      imports(file)
        .filter((target) => target === 'encounters' || target.startsWith('encounters/'))
        .map((target) => `${relative(SRC, file)} imports ${target}`),
    );
    expect(offenders, 'only src/training/content/<encounter>/ may import an encounter').toEqual([]);
  });

  it('names no encounter in the generic framework', () => {
    const names = new Set<string>();
    for (const entry of ENCOUNTER_CATALOG) {
      for (const kind of [entry.kind, ...entry.variantKinds]) {
        names.add(kind);
        const [family] = kind.split('_');
        if (family.length >= 4) names.add(family);
      }
      if (entry.slug !== null) names.add(entry.slug);
    }
    const pattern = new RegExp(`\\b(${[...names].join('|')})\\b`, 'i');
    const offenders = GENERIC.flatMap((file) => {
      const match = pattern.exec(readFileSync(file, 'utf8'));
      return match === null ? [] : [`${relative(SRC, file)} names '${match[1]}'`];
    });
    expect(offenders).toEqual([]);
  });

  it('keeps src/encounters/ off src/training/', () => {
    const offenders = sourceFiles(ENCOUNTERS).flatMap((file) =>
      imports(file)
        .filter((target) => target === 'training' || target.startsWith('training/'))
        .map((target) => `${relative(SRC, file)} imports ${target}`),
    );
    expect(offenders).toEqual([]);
  });
});
