import type { Tech } from './model';
import { attemptTickBound, isValidatedTech, trainingMessage, variationName, variationsOf } from './tech';

/** No drill runs past this tick (ten minutes): an attempt, its pre-roll and its CI run stay cheap. */
export const MAX_TECH_TICKS = 1000;

export interface TechFile {
  /** Repository path. */
  readonly path: string;
  readonly exported: unknown;
}

/** Every Tech file, found by one glob: adding a Tech is adding a file. */
export const TECH_FILES: readonly TechFile[] = Object.entries(
  import.meta.glob<{ readonly default?: unknown }>('./content/**/*.tech.ts', { eager: true }),
)
  .map(([path, module]) => ({ path: `src/training/${path.slice(2)}`, exported: module.default }))
  .sort((a, b) => (a.path < b.path ? -1 : 1));

export const TECHS: readonly Tech[] = TECH_FILES.flatMap(({ exported }) =>
  isValidatedTech(exported) ? [exported] : [],
);

export interface CatalogContext {
  readonly registeredKinds: ReadonlySet<string>;
  /** A repository file's text, or null when it does not exist. */
  readonly readFile: (path: string) => string | null;
}

/** Every problem with the catalog, each naming the Tech, where, what was expected and what to inspect. */
export function validateCatalog(files: readonly TechFile[], context: CatalogContext): string[] {
  const problems: string[] = [];
  const owners = new Map<string, string>();
  for (const { path, exported } of files) {
    if (!isValidatedTech(exported)) {
      problems.push(trainingMessage(path, 'default export', 'expected a Tech made with tech()', 'the file'));
      continue;
    }
    const tech = exported;
    const owner = owners.get(tech.id);
    if (owner !== undefined) {
      problems.push(trainingMessage(tech.id, 'id', `expected a unique id; ${owner} uses it too`, path));
    }
    owners.set(tech.id, path);
    if (!context.registeredKinds.has(tech.situation.encounter)) {
      problems.push(
        trainingMessage(
          tech.id,
          'situation',
          `expected a registered encounter kind, got '${tech.situation.encounter}'`,
          'situation.encounter',
        ),
      );
    }
    for (const world of variationsOf(tech)) {
      const lastTick = world.situation.throughTick + attemptTickBound(world);
      if (lastTick <= MAX_TECH_TICKS) continue;
      const name = variationName(world);
      problems.push(
        trainingMessage(
          tech.id,
          `${name === null ? '' : `variation '${name}', `}tick ${lastTick}`,
          `expected every attempt to end by tick ${MAX_TECH_TICKS}, but its bounds allow tick ${lastTick}`,
          "the seek, the sections' count, start bounds and goal windows",
        ),
      );
    }
    problems.push(...buildsOnProblems(tech, files));
    problems.push(...practicedInProblems(tech, files));
    for (const [index, citation] of tech.evidence.entries()) {
      const [file, anchor] = citation.split('#', 2);
      const text = context.readFile(file);
      if (text === null) {
        problems.push(trainingMessage(tech.id, 'evidence', `expected ${file} to exist`, `evidence[${index}]`));
      } else if (anchor !== undefined && !headingAnchors(text).has(anchor)) {
        problems.push(
          trainingMessage(
            tech.id,
            'evidence',
            `expected ${file} to have a heading for #${anchor}`,
            `evidence[${index}]`,
          ),
        );
      }
    }
  }
  return problems;
}

/** A check's `practicedIn` must name a Tech in the catalog, of the same encounter. */
function practicedInProblems(tech: Tech, files: readonly TechFile[]): string[] {
  const byId = new Map<string, Tech>();
  for (const { exported } of files) if (isValidatedTech(exported)) byId.set(exported.id, exported);
  const problems = new Set<string>();
  for (const section of tech.sections) {
    const { goal } = section;
    for (const check of [...goal.avoid, ...goal.expect, ...goal.checkpoints]) {
      if (check.practicedIn === undefined) continue;
      const where = `section '${section.id}', check '${check.name}'`;
      const practice = byId.get(check.practicedIn);
      if (practice === undefined) {
        problems.add(
          trainingMessage(
            tech.id,
            where,
            `expected the id of a Tech in the catalog, got '${check.practicedIn}'`,
            'its practicedIn',
          ),
        );
      } else if (practice.situation.encounter !== tech.situation.encounter) {
        problems.add(
          trainingMessage(
            tech.id,
            where,
            `expected a Tech of the same encounter (${tech.situation.encounter}), but '${practice.id}' is in ${practice.situation.encounter}`,
            'its practicedIn',
          ),
        );
      }
    }
  }
  return [...problems];
}

/** A `buildsOn` must name a Tech of the same encounter, and following it must end. */
function buildsOnProblems(tech: Tech, files: readonly TechFile[]): string[] {
  if (tech.buildsOn === undefined) return [];
  const byId = new Map<string, Tech>();
  for (const { exported } of files) if (isValidatedTech(exported)) byId.set(exported.id, exported);
  const base = byId.get(tech.buildsOn);
  const fail = (expected: string) => [trainingMessage(tech.id, 'buildsOn', expected, 'buildsOn')];
  if (base === undefined) return fail(`expected the id of a Tech in the catalog, got '${tech.buildsOn}'`);
  if (base.situation.encounter !== tech.situation.encounter) {
    return fail(
      `expected a Tech of the same encounter (${tech.situation.encounter}), but '${base.id}' is in ${base.situation.encounter}`,
    );
  }
  const seen = new Set([tech.id]);
  for (
    let step: Tech | undefined = base;
    step !== undefined;
    step = step.buildsOn ? byId.get(step.buildsOn) : undefined
  ) {
    if (seen.has(step.id)) {
      return fail(`expected a path that ends, but ${tech.id} builds on ${base.id}, which builds on ${base.buildsOn}`);
    }
    seen.add(step.id);
  }
  return [];
}

/** The anchors GitHub generates for a Markdown file's headings. */
function headingAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  for (const line of markdown.split('\n')) {
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading === null) continue;
    anchors.add(
      heading[1]
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-'),
    );
  }
  return anchors;
}
