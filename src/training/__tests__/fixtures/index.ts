import type { TechFile } from '../../catalog';
import type { TechControls } from '../../controls';
import type { Tech } from '../../model';
import { isValidatedTech } from '../../tech';

/**
 * The framework's own test Techs, `fixtures/<encounter>/<name>.tech.ts` with their controls: real
 * Techs on real engines, outside the catalog, so the app never lists them. The contract tests
 * certify them with the catalog's.
 */
export const FIXTURE_TECH_FILES: readonly TechFile[] = Object.entries(
  import.meta.glob<{ readonly default?: unknown }>('./**/*.tech.ts', { eager: true }),
)
  .map(([path, module]) => ({ path: `src/training/__tests__/fixtures/${path.slice(2)}`, exported: module.default }))
  .sort((a, b) => (a.path < b.path ? -1 : 1));

export const FIXTURE_TECHS: readonly Tech[] = FIXTURE_TECH_FILES.flatMap(({ exported }) =>
  isValidatedTech(exported) ? [exported] : [],
);

export const FIXTURE_CONTROL_FILES: readonly { readonly path: string; readonly controls: TechControls }[] =
  Object.entries(import.meta.glob<{ readonly default: TechControls }>('./**/*.controls.ts', { eager: true })).map(
    ([path, module]) => ({ path: `src/training/__tests__/fixtures/${path.slice(2)}`, controls: module.default }),
  );
