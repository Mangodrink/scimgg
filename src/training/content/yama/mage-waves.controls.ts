import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take, Tile } from '../../model';
import { beforeOffset, walkTo } from '../../tech';
import { crashStepControls } from './crashStepControls';
import mageCrash from './mage-crash.tech';
import mageWaves from './mage-waves.tech';
import { returnStepControls, waveStepControls } from './waveStepControls';

/** The wave controls are written for the world Yama opens with shadow, the example's own. */
const SHADOW = 'Yama opens with shadow';
const own = exampleTake(mageWaves);

/**
 * The opening's one wave reaches the home tile on tick 43: the example steps onto it on tick 42
 * (offset 38, decided as it is two tiles away) and back on tick 44 (offset 40). In a loop the first
 * wave reaches home on tick 99 (offset 11), the tick after a Shadow Crash is aimed there.
 */
const OPENING_WAVE_STEP = 38;
const LOOP_WAVE_STEP = 10;

const isStep = (input: OffsetInput, offset: number) => input.input.kind === 'walk' && input.beforeOffset === offset;

/** `section`'s take with the step at `offset` replaced by `replacement` (removed when absent). */
function withStep(section: string, offset: number, replacement?: OffsetInput): Take {
  return {
    ...own,
    [section]: own[section].flatMap((input) =>
      isStep(input, offset) ? (replacement === undefined ? [] : [replacement]) : [input],
    ),
  };
}

const isPrayer = (input: OffsetInput) =>
  input.input.kind === 'action' && input.input.action.type === 'protectionPrayer';
const stepTo = (offset: number, tile: Tile) => beforeOffset(offset, walkTo(tile));

export default controls(mageWaves, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'opening', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 10 },
  },
  {
    name: 'dodges the crashes but never the waves',
    variation: SHADOW,
    take: exampleTake(mageCrash),
    failsOn: { sectionId: 'opening', evidence: 'shadow wave hit', kind: 'hazard', cycle: 1, tick: 43 },
  },
  {
    name: 'steps onto the wave a tick early',
    variation: SHADOW,
    take: withStep('opening', OPENING_WAVE_STEP, stepTo(OPENING_WAVE_STEP - 1, [30, 35])),
    failsOn: { sectionId: 'opening', evidence: 'shadow wave hit', kind: 'hazard', cycle: 1, tick: 42 },
  },
  {
    name: 'steps onto the wave a tick late',
    variation: SHADOW,
    take: withStep('opening', OPENING_WAVE_STEP, stepTo(OPENING_WAVE_STEP + 1, [30, 35])),
    failsOn: { sectionId: 'opening', evidence: 'shadow wave hit', kind: 'hazard', cycle: 1, tick: 43 },
  },
  {
    name: 'runs two tiles through the wave',
    variation: SHADOW,
    take: withStep('opening', OPENING_WAVE_STEP, stepTo(OPENING_WAVE_STEP, [30, 34])),
    passes: true,
  },
  {
    name: 'steps off the crash aimed with the first wave but not through the wave',
    variation: SHADOW,
    take: withStep('loop', LOOP_WAVE_STEP),
    failsOn: { sectionId: 'loop', evidence: 'shadow wave hit', kind: 'hazard', cycle: 1, tick: 99 },
  },
  {
    // Out of the waves' reach in the north-west corner, and out of the fight: stopping attacking is
    // only a reminder, but the next Shadow Crash still finds the learner.
    name: 'walks away from the waves and stops attacking',
    variation: SHADOW,
    take: {
      opening: [
        ...own.opening.filter((input) => input.beforeOffset < 36),
        stepTo(36, [20, 40]),
        ...own.opening.filter((input) => input.beforeOffset >= 36 && isPrayer(input)),
      ],
    },
    failsOn: { sectionId: 'opening', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 59 },
  },
  ...crashStepControls(mageWaves, { sectionId: 'opening' }, 'ordinary'),
  ...waveStepControls(mageWaves, 'opening'),
  ...returnStepControls(mageWaves, 'loop'),
]);
