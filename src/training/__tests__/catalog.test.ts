import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, matchesGlob, normalize, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REGISTERED_CATALOG_KINDS } from '../../encounters/catalog';
import { MAX_TECH_TICKS, TECH_FILES, TECHS, type TechFile, validateCatalog } from '../catalog';
import { controls, controlWorlds } from '../controls';
import type { Section, Tech } from '../model';
import {
  beforeOffset,
  beforeTick,
  decision,
  isValidatedTech,
  protect,
  tech,
  techVariation,
  variationName,
  variationsOf,
  walkTo,
} from '../tech';
import { FIXTURE_TECH_FILES, FIXTURE_TECHS } from './fixtures';
import prayerSwitch from './fixtures/yama/prayer-switch.tech';

const ROOT = resolve(import.meta.dirname, '../../..');

const context = {
  registeredKinds: new Set<string>(REGISTERED_CATALOG_KINDS),
  readFile: (path: string): string | null => {
    const absolute = resolve(ROOT, path);
    return existsSync(absolute) ? readFileSync(absolute, 'utf8') : null;
  },
};

/** The prayer switch with `change` applied, through tech() again. */
function variant(change: (definition: Tech) => Tech): Tech {
  return tech(change(prayerSwitch));
}

function withSection(definition: Tech, change: Partial<Section>): Tech {
  return { ...definition, sections: [{ ...definition.sections[0], ...change }] };
}

describe('the Tech catalog', () => {
  // Adding a Tech is adding its files: nothing here lists them.
  it('finds every content/**/*.tech.ts file, in path order, and each is a valid Tech with a unique id', () => {
    const paths = TECH_FILES.map((file) => file.path);
    expect(paths).toEqual(expect.arrayContaining(['src/training/content/yama/mage-phase.tech.ts']));
    for (const path of paths) expect(path).toMatch(/^src\/training\/content\/[a-z0-9-]+\/[a-z0-9-]+\.tech\.ts$/);
    expect(paths).toEqual([...paths].sort());
    expect(TECHS).toHaveLength(TECH_FILES.length);
    expect(new Set(TECHS.map((tech) => tech.id)).size).toBe(TECHS.length);
    expect(validateCatalog(TECH_FILES, context)).toEqual([]);
  });

  it('gives every Tech in the catalog its one line of what the learner can do after it', () => {
    // The picker's detail leads with it; without one it falls back to the first section's summary.
    expect(TECHS.filter((tech) => tech.about === undefined).map((tech) => tech.id)).toEqual([]);
  });

  it("keeps the framework's test Techs out of the catalog, valid as the catalog's are", () => {
    expect(FIXTURE_TECHS.map((tech) => tech.id)).toEqual([
      'duke-gaze-cover',
      'column-dodge',
      'line-dodge',
      'yama-prayer-switch',
      'yama-wave-lane',
    ]);
    expect(FIXTURE_TECHS).toHaveLength(FIXTURE_TECH_FILES.length);
    for (const fixture of FIXTURE_TECHS) expect(TECHS.map((tech) => tech.id)).not.toContain(fixture.id);
    expect(validateCatalog([...TECH_FILES, ...FIXTURE_TECH_FILES], context)).toEqual([]);
  });

  it('reports duplicate ids, unregistered encounters, unbounded drills, missing evidence and stray exports', () => {
    const files: TechFile[] = [
      { path: 'src/training/content/a.tech.ts', exported: prayerSwitch },
      { path: 'src/training/content/b.tech.ts', exported: prayerSwitch },
      {
        path: 'src/training/content/c.tech.ts',
        exported: variant((definition) => ({
          ...withSection(definition, { count: 200 }),
          id: 'elsewhere',
          situation: { ...definition.situation, encounter: 'nowhere' },
          evidence: ['docs/encounters/missing.md', 'docs/encounters/yama-facts-spec.md#no-such-heading'],
        })),
      },
      { path: 'src/training/content/d.tech.ts', exported: { id: 'hand-made' } },
    ];
    expect(validateCatalog(files, context)).toEqual([
      'yama-prayer-switch / id: expected a unique id; src/training/content/a.tech.ts uses it too. Inspect src/training/content/b.tech.ts.',
      "elsewhere / situation: expected a registered encounter kind, got 'nowhere'. Inspect situation.encounter.",
      `elsewhere / tick 4218: expected every attempt to end by tick ${MAX_TECH_TICKS}, but its bounds allow tick 4218. Inspect the seek, the sections' count, start bounds and goal windows.`,
      'elsewhere / evidence: expected docs/encounters/missing.md to exist. Inspect evidence[0].',
      'elsewhere / evidence: expected docs/encounters/yama-facts-spec.md to have a heading for #no-such-heading. Inspect evidence[1].',
      'src/training/content/d.tech.ts / default export: expected a Tech made with tech(). Inspect the file.',
    ]);
  });

  it('checks every buildsOn names a Tech of the same encounter, with no cycle', () => {
    const lesson = (id: string, buildsOn?: string, encounter = prayerSwitch.situation.encounter) =>
      variant((definition) => ({
        ...definition,
        id,
        buildsOn,
        situation: { ...definition.situation, encounter },
      }));
    const file = (tech: Tech): TechFile => ({ path: `src/training/content/x/${tech.id}.tech.ts`, exported: tech });
    expect(validateCatalog([file(lesson('first')), file(lesson('second', 'first'))], context)).toEqual([]);
    expect(
      validateCatalog(
        [
          lesson('orphan', 'no-such-tech'),
          lesson('in-the-lobby', undefined, 'lobby'),
          lesson('across', 'in-the-lobby'),
          lesson('loop-a', 'loop-b'),
          lesson('loop-b', 'loop-a'),
        ].map(file),
        context,
      ),
    ).toEqual([
      "orphan / buildsOn: expected the id of a Tech in the catalog, got 'no-such-tech'. Inspect buildsOn.",
      "across / buildsOn: expected a Tech of the same encounter (yama_p3), but 'in-the-lobby' is in lobby. Inspect buildsOn.",
      'loop-a / buildsOn: expected a path that ends, but loop-a builds on loop-b, which builds on loop-a. Inspect buildsOn.',
      'loop-b / buildsOn: expected a path that ends, but loop-b builds on loop-a, which builds on loop-b. Inspect buildsOn.',
    ]);
  });

  it('checks every practicedIn names a Tech of the same encounter', () => {
    /** The prayer switch with its first check naming `practicedIn` as the Tech that practices it alone. */
    const lesson = (id: string, practicedIn?: string, encounter = prayerSwitch.situation.encounter) =>
      variant((definition) => ({
        ...definition,
        id,
        situation: { ...definition.situation, encounter },
        sections: definition.sections.map((section) => {
          const { goal } = section;
          const [first, ...rest] = goal.expect;
          return {
            ...section,
            goal: { ...goal, expect: [practicedIn === undefined ? first : { ...first, practicedIn }, ...rest] },
          };
        }),
      }));
    const file = (tech: Tech): TechFile => ({ path: `src/training/content/x/${tech.id}.tech.ts`, exported: tech });
    const check = prayerSwitch.sections[0].goal.expect[0].name;
    const section = prayerSwitch.sections[0].id;
    // Another Tech of the fight, and the Tech itself (the offer is then never made), are both fine.
    expect(
      validateCatalog([file(lesson('alone')), file(lesson('layered', 'alone')), file(lesson('own', 'own'))], context),
    ).toEqual([]);
    expect(
      validateCatalog(
        [
          lesson('orphan', 'no-such-tech'),
          lesson('in-the-lobby', undefined, 'lobby'),
          lesson('across', 'in-the-lobby'),
        ].map(file),
        context,
      ),
    ).toEqual([
      `orphan / section '${section}', check '${check}': expected the id of a Tech in the catalog, got 'no-such-tech'. Inspect its practicedIn.`,
      `across / section '${section}', check '${check}': expected a Tech of the same encounter (yama_p3), but 'in-the-lobby' is in lobby. Inspect its practicedIn.`,
    ]);
  });
});

describe('a lesson owns its goal version', () => {
  /**
   * `goalVersion` says when stored results stop counting, so it changes with one lesson's goal. A
   * number written once in a factory that builds several lessons resets them all together, or is
   * forgotten: each shipped lesson's own file states its own.
   */
  it('each shipped lesson states its goalVersion in its own file', () => {
    const root = resolve(import.meta.dirname, '../../..');
    for (const { path, exported } of TECH_FILES) {
      const stated = /\bgoalVersion: (\d+)/.exec(readFileSync(join(root, path), 'utf8'));
      expect(stated, `${path} states no goalVersion of its own`).not.toBeNull();
      expect(Number(stated![1]), path).toBe((exported as Tech).goalVersion);
    }
  });
});

describe('tech() validation', () => {
  it.each<[string, (definition: Tech) => Tech, string]>([
    [
      'an empty section name',
      (definition) => withSection(definition, { name: ' ' }),
      "yama-prayer-switch / switch: expected a one-line name for the learner, like 'Opening' or 'Cycle'. Inspect sections[0].name.",
    ],
    [
      'a section name of two lines',
      (definition) => withSection(definition, { name: 'Opening\nLoop' }),
      "yama-prayer-switch / switch: expected a one-line name for the learner, like 'Opening' or 'Cycle'. Inspect sections[0].name.",
    ],
    [
      'a measure without a name',
      (definition) =>
        withSection(definition, {
          goal: { ...definition.sections[0].goal, measures: [{ name: '', observe: () => 0 }] },
        }),
      'yama-prayer-switch / switch: expected each measure to have a one-line name. Inspect sections[0].goal.measures[0].',
    ],
    [
      'two measures with one name',
      (definition) =>
        withSection(definition, {
          goal: {
            ...definition.sections[0].goal,
            measures: [
              { name: 'clicks', observe: () => 0 },
              { name: 'clicks', observe: () => 0 },
            ],
          },
        }),
      "yama-prayer-switch / switch, measure 'clicks': expected a unique name. Inspect sections[0].goal.measures[1].",
    ],
    [
      'an input at the start sample',
      (definition) => withSection(definition, { example: [beforeOffset(0, protect('range'))] }),
      'yama-prayer-switch / switch, offset 0: expected beforeOffset >= 1: the start sample is already committed when its signal is seen, so the first input lands before the next tick. Inspect sections[0].example[0].',
    ],
    [
      'an input after the cycle',
      (definition) => withSection(definition, { example: [beforeOffset(8, protect('range'))] }),
      "yama-prayer-switch / switch, offset 8: expected the input inside the cycle's 7 ticks. Inspect sections[0].example[0].",
    ],
    [
      'inputs out of order',
      (definition) =>
        withSection(definition, { example: [beforeOffset(3, protect('range')), beforeOffset(2, protect(null))] }),
      'yama-prayer-switch / switch, offset 2: expected inputs in offset order, but offset 3 came first. Inspect sections[0].example[1].',
    ],
    [
      'a debug action in a take',
      (definition) =>
        withSection(definition, {
          example: [{ beforeOffset: 1, input: { kind: 'action', action: { type: 'setBossHp', hp: 1 } as never } }],
        }),
      "yama-prayer-switch / switch, offset 1: expected one of the player's own actions, got 'setBossHp' (debug, reset and encounter commands are not inputs). Inspect sections[0].example[0].",
    ],
    [
      'Ctrl on a prayer click',
      (definition) =>
        withSection(definition, {
          example: [
            {
              beforeOffset: 1,
              input: { kind: 'action', action: { type: 'protectionPrayer', prayer: null }, ctrl: true },
            },
          ],
        }),
      "yama-prayer-switch / switch, offset 1: expected ctrl only on a walk or a click on an NPC, got it on 'protectionPrayer'. Inspect sections[0].example[0].",
    ],
    [
      'a prefix input after the seek',
      (definition) => ({
        ...definition,
        situation: { ...definition.situation, prefix: [beforeTick(19, walkTo([30, 30]))] },
      }),
      "yama-prayer-switch / situation prefix, tick 19: expected beforeTick between 1 and the seek's last tick 18; later inputs belong to a section. Inspect situation.prefix[0].",
    ],
    [
      'a checkpoint window past the cycle',
      (definition) =>
        withSection(definition, {
          goal: {
            ...definition.sections[0].goal,
            checkpoints: [
              { name: 'here', fact: { kind: 'tile', actor: 'player', tile: [1, 1] }, window: [2, 9], miss: 'x' },
            ],
          },
        }),
      "yama-prayer-switch / switch, checkpoint 'here': expected an inclusive window of offsets inside 1..7, got [2, 9]; offset 0 is the start sample, which no input can change. Inspect sections[0].goal.checkpoints[0].",
    ],
    [
      'both count and until',
      (definition) =>
        withSection(definition, {
          count: 2,
          until: { signal: definition.sections[0].start, within: 10, onTimeout: { passed: true } },
        }),
      'yama-prayer-switch / switch: expected either count or until, not both. Inspect sections[0].',
    ],
    [
      'an until ending of two lines',
      (definition) =>
        withSection(definition, {
          count: undefined,
          until: { signal: definition.sections[0].start, within: 10, onTimeout: { passed: true }, ending: 'a\nb' },
        }),
      "yama-prayer-switch / switch: expected the until's ending to be one line for the learner. Inspect sections[0].until.ending.",
    ],
    [
      'an until ending on a section that does not end the Tech',
      (definition) => ({
        ...definition,
        sections: [
          {
            ...definition.sections[0],
            count: undefined,
            until: { signal: definition.sections[0].start, within: 10, onTimeout: { passed: true }, ending: 'Over.' },
          },
          { ...definition.sections[0], id: 'after' },
        ],
      }),
      'yama-prayer-switch / switch: expected an until ending only on the last section, whose signal ends the Tech. Inspect sections[0].until.ending.',
    ],
    [
      'a reused section id',
      (definition) => ({ ...definition, sections: [definition.sections[0], definition.sections[0]] }),
      'yama-prayer-switch / switch: expected a unique section id. Inspect sections[1].id.',
    ],
  ])('names the Tech, section, tick, expectation and what to inspect for %s', (_name, change, message) => {
    expect(() => variant(change)).toThrow(message);
  });

  it('defaults a section to one cycle', () => {
    expect(prayerSwitch.sections[0].count).toBe(1);
  });

  it('requires a prompt on a decision beat', () => {
    expect(() =>
      variant((definition) => withSection(definition, { example: [decision(' ', beforeOffset(1, protect('range')))] })),
    ).toThrow(
      'yama-prayer-switch / switch, offset 1: expected a decision beat to carry a prompt. Inspect sections[0].example[0].',
    );
  });

  it('takes static places as whole tiles', () => {
    expect(prayerSwitch.places).toBeUndefined();
    expect(variant((definition) => ({ ...definition, places: [[1, 2]] })).places).toEqual([[1, 2]]);
    expect(() => variant((definition) => ({ ...definition, places: [[1.5, 2]] }))).toThrow(
      'yama-prayer-switch / places: expected whole tiles, got [1.5,2]. Inspect places[0].',
    );
  });

  it('takes what a Tech is for, its topic, what it gives and what it builds on, and checks their form', () => {
    const described = variant((definition) => ({
      ...definition,
      purpose: 'drill',
      topic: 'Prayer switching',
      about: 'Switch on every tell without looking at the prayer book.',
      buildsOn: 'yama-wave-lane',
    }));
    expect(described).toMatchObject({ purpose: 'drill', topic: 'Prayer switching', buildsOn: 'yama-wave-lane' });
    expect(prayerSwitch.purpose).toBeUndefined();
    expect(prayerSwitch.topic).toBeUndefined();
    expect(() => variant((definition) => ({ ...definition, purpose: 'practiced' as never }))).toThrow(
      "yama-prayer-switch / purpose: expected one of 'learn', 'fight', 'drill', 'method', got 'practiced'. Inspect purpose.",
    );
    for (const topic of [' ', 'Shadow\nCrash']) {
      expect(() => variant((definition) => ({ ...definition, topic }))).toThrow(
        'yama-prayer-switch / topic: expected a one-line label for the mechanic or style it is about. Inspect topic.',
      );
    }
    expect(() => variant((definition) => ({ ...definition, about: ' ' }))).toThrow(
      'yama-prayer-switch / about: expected one line saying what the learner can do after it. Inspect about.',
    );
    expect(() => variant((definition) => ({ ...definition, about: 'One.\nTwo.' }))).toThrow(
      'yama-prayer-switch / about: expected one line saying what the learner can do after it. Inspect about.',
    );
    expect(() => variant((definition) => ({ ...definition, buildsOn: 'yama-prayer-switch' }))).toThrow(
      "yama-prayer-switch / buildsOn: expected another Tech's id, got its own. Inspect buildsOn.",
    );
    expect(() => variant((definition) => ({ ...definition, buildsOn: 'Not An Id' }))).toThrow(
      "yama-prayer-switch / buildsOn: expected a Tech id, got 'Not An Id'. Inspect buildsOn.",
    );
  });

  it('freezes the validated Tech, so a changed one is a new object', () => {
    expect(Object.isFrozen(prayerSwitch)).toBe(true);
    expect(Object.isFrozen(prayerSwitch.sections)).toBe(true);
    expect(Object.isFrozen(prayerSwitch.sections[0])).toBe(true);
  });
});

describe('variations', () => {
  const later = [beforeOffset(2, protect('range'))];
  const varied = () =>
    variant((definition) => ({
      ...definition,
      variations: [{ name: 'On the tell' }, { name: 'A tick later', example: { switch: later } }],
    }));

  it('makes each variation a world of the same lesson: its own situation and examples, the rest shared', () => {
    const lesson = varied();
    const [first, second] = variationsOf(lesson);
    expect(first).toMatchObject({ id: lesson.id, variation: 0, situation: lesson.situation });
    expect(first.sections[0].example).toBe(lesson.sections[0].example);
    expect(second).toMatchObject({ id: lesson.id, variation: 1, situation: lesson.situation });
    expect(second.sections[0]).toMatchObject({ ...lesson.sections[0], example: later });
    for (const world of [first, second]) {
      expect(isValidatedTech(world)).toBe(true);
      expect(Object.isFrozen(world)).toBe(true);
    }
    // One object per world, so a performance cached per Tech is cached per world.
    expect(techVariation(lesson, 1)).toBe(second);
    expect(variationsOf(lesson)).toEqual([first, second]);
    // A Tech with none is its only world.
    expect(variationsOf(prayerSwitch)).toEqual([prayerSwitch]);
    expect(techVariation(prayerSwitch, 0)).toBe(prayerSwitch);
  });

  it.each<[string, (definition: Tech) => Tech, string]>([
    [
      'a single variation',
      (definition) => ({ ...definition, variations: [{ name: 'Only' }] }),
      'yama-prayer-switch / variations: expected at least two variations, or none. Inspect variations.',
    ],
    [
      'a reused name',
      (definition) => ({ ...definition, variations: [{ name: 'Same' }, { name: 'Same' }] }),
      "yama-prayer-switch / variation 'Same': expected a unique name. Inspect variations[1].name.",
    ],
    [
      'a blank name',
      (definition) => ({ ...definition, variations: [{ name: 'One' }, { name: ' ' }] }),
      'yama-prayer-switch / variations[1]: expected a one-line name. Inspect variations[1].name.',
    ],
    [
      'an example for a section the lesson does not have',
      (definition) => ({ ...definition, variations: [{ name: 'One' }, { name: 'Two', example: { elsewhere: [] } }] }),
      "yama-prayer-switch / variation 'Two': expected examples only for the lesson's sections, got 'elsewhere'. Inspect variations[1].example.",
    ],
    [
      'an example outside the cycle',
      (definition) => ({
        ...definition,
        variations: [{ name: 'One' }, { name: 'Two', example: { switch: [beforeOffset(8, protect('range'))] } }],
      }),
      "yama-prayer-switch / variation 'Two', switch, offset 8: expected the input inside the cycle's 7 ticks. Inspect variations[1].example.switch[0].",
    ],
    [
      'another encounter',
      (definition) => ({
        ...definition,
        variations: [{ name: 'One' }, { name: 'Two', situation: { ...definition.situation, encounter: 'lobby' } }],
      }),
      "yama-prayer-switch / variation 'Two': expected the lesson's encounter yama_p3, got 'lobby'. Inspect variations[1].situation.encounter.",
    ],
    [
      // The mounted engine is built once for the lesson: a world with other constructor options could never be played on it.
      'other encounter constructor options',
      (definition) => ({
        ...definition,
        variations: [
          { name: 'One' },
          { name: 'Two', situation: { ...definition.situation, options: { contract: 'another' } } },
        ],
      }),
      'yama-prayer-switch / variation \'Two\': expected the lesson\'s encounter options null, got {"contract":"another"}: every world is played on the one engine built for the lesson. Inspect variations[1].situation.options.',
    ],
    [
      'a prefix input after its seek',
      (definition) => ({
        ...definition,
        variations: [
          { name: 'One' },
          { name: 'Two', situation: { ...definition.situation, prefix: [beforeTick(19, walkTo([30, 30]))] } },
        ],
      }),
      "yama-prayer-switch / variation 'Two', situation prefix, tick 19: expected beforeTick between 1 and the seek's last tick 18; later inputs belong to a section. Inspect variations[1].situation.prefix[0].",
    ],
  ])('names the variation and what to inspect for %s', (_name, change, message) => {
    expect(() => variant(change)).toThrow(message);
  });

  it('runs a control on the variation it names, or on every one', () => {
    const lesson = varied();
    const missed = { sectionId: 'switch', evidence: "Yama's ranged hit" } as const;
    const set = controls(lesson, [
      { name: 'idle', take: {}, failsOn: missed },
      { name: 'late', take: { switch: later }, passes: true, variation: 'A tick later' },
    ]);
    expect(controlWorlds(set, set.controls[0]).map(variationName)).toEqual(['On the tell', 'A tick later']);
    expect(controlWorlds(set, set.controls[1])).toEqual([techVariation(lesson, 1)]);
    expect(() => controls(lesson, [{ name: 'idle', take: {}, failsOn: missed, variation: 'Nowhere' }])).toThrow(
      "yama-prayer-switch / control 'idle': expected one of the variations 'On the tell', 'A tick later', got 'Nowhere'. Inspect its variation.",
    );
    expect(() =>
      controls(prayerSwitch, [{ name: 'idle', take: {}, failsOn: missed, variation: 'On the tell' }]),
    ).toThrow(
      "yama-prayer-switch / control 'idle': expected no variation: the Tech has none, got 'On the tell'. Inspect its variation.",
    );
  });

  it('bounds every world by MAX_TECH_TICKS in the catalog', () => {
    const late = variant((definition) => ({
      ...definition,
      variations: [{ name: 'One' }, { name: 'Late', situation: { ...definition.situation, throughTick: 990 } }],
    }));
    expect(validateCatalog([{ path: 'src/training/content/x/late.tech.ts', exported: late }], context)).toEqual([
      `yama-prayer-switch / variation 'Late', tick 1011: expected every attempt to end by tick ${MAX_TECH_TICKS}, but its bounds allow tick 1011. Inspect the seek, the sections' count, start bounds and goal windows.`,
    ]);
  });
});

const TRAINING = resolve(import.meta.dirname, '..');

describe('drafts', () => {
  /** The glob literal a file passes to `import.meta.glob`, relative to `src/training/`. */
  function globIn(file: string): string {
    const source = readFileSync(join(TRAINING, file), 'utf8');
    const pattern = /import\.meta\.glob<[^>]*>\('([^']+)'/.exec(source)?.[1];
    if (pattern === undefined) throw new Error(`no import.meta.glob in ${file}`);
    return normalize(join(dirname(file), pattern));
  }
  const catalog = globIn('catalog.ts');
  const controlsGlob = globIn('__tests__/contract.test.ts');

  it('leaves `<name>.draft.ts` and `<name>.controls.draft.ts` out of the catalog and the contract tests', () => {
    expect([catalog, controlsGlob]).toEqual(['content/**/*.tech.ts', 'content/**/*.controls.ts']);
    for (const draft of ['content/yama/mage-crash.draft.ts', 'content/yama/mage-crash.controls.draft.ts']) {
      expect(matchesGlob(draft, catalog), draft).toBe(false);
      expect(matchesGlob(draft, controlsGlob), draft).toBe(false);
    }
    // The same names as a Tech are found, so the check is the catalog's own.
    expect(matchesGlob('content/yama/mage-crash.tech.ts', catalog)).toBe(true);
    expect(matchesGlob('content/yama/mage-crash.controls.ts', controlsGlob)).toBe(true);
  });
});
