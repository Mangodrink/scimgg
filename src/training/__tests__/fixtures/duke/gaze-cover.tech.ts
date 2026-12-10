import { beforeOffset, decision, tech, walkTo } from '../../../tech';
import { duke } from './binding';

/**
 * The framework's second-encounter fixture (see `binding.ts`), certified by the contract tests with
 * the catalog's Techs. Guided takes the example's click exactly, so its text names that tile.
 */
export default tech({
  id: 'duke-gaze-cover',
  title: 'Take cover from Freezing Gaze',
  goalVersion: 1,
  purpose: 'drill',
  topic: 'Freezing Gaze',
  about: 'When Duke opens his eyes, step behind the west pillar before he looks.',
  evidence: [
    'docs/encounters/duke-facts-spec.md#timing-verification-ledger',
    'docs/encounters/duke-facts-spec.md#1-actors-and-arena',
    'docs/encounters/duke-capture-analysis.md#damage-and-cover-samples',
    'docs/encounters/duke-capture-analysis.md#gaze-checks',
  ],
  // Vents is the first phase that opens with Duke awake; from the front lane, one step from cover.
  situation: duke.awake({ phase: 'vents', start: [28, 51], throughTick: 25 }),
  places: [duke.westPillarCover],
  guidance: duke.coverGuidance(),
  sections: [
    {
      id: 'take-cover',
      start: duke.gazeTell(),
      example: [decision('Freezing Gaze: step behind the west pillar.', beforeOffset(1, walkTo(duke.westPillarCover)))],
      summary: 'Duke opens his eyes: step behind the west pillar before he looks.',
      goal: duke.gazeAvoided(),
    },
  ],
});
