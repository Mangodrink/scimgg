import { describe, expect, it } from 'vitest';
import { isGreatOlmSnapshot } from '../../../core/encounters/snapshot';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  OLM_ACID_POOL_LOC_ID,
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_LARGE_CRYSTALS_LOC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_SMALL_CRYSTALS_LOC_ID,
} from '../../../npcs/olm/constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { OlmSceneObjectController } from '../OlmSceneObjectController';

describe('OlmSceneObjectController', () => {
  it('renders active animated LOCs on the active wall and empty pockets on the opposite wall', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(123),
      mechanics: { olmSide: 'east', olmStartPhase: '1' },
      combatSeed: 123,
    });

    const specs = controller.update({
      currentTick: 0,
      interpolatedTick: 0,
      state: engine.getState(),
      terrainHeights: null,
    });

    const byId = new Map(specs.map((spec) => [spec.id, spec]));
    expect(byId.get('olm-wall-east-head')?.data).toMatchObject({
      locId: OLM_HEAD_ACTIVE_LOC_ID,
      rotation: 1,
      localX: 38,
      localY: 42,
    });
    expect(byId.get('olm-wall-east-left')?.data).toMatchObject({
      locId: OLM_LEFT_CLAW_ACTIVE_LOC_ID,
      rotation: 1,
      localX: 38,
      localY: 37,
    });
    expect(byId.get('olm-wall-east-right')?.data).toMatchObject({
      locId: OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
      rotation: 1,
      localX: 38,
      localY: 47,
    });
    expect(byId.get('olm-wall-west-head')?.data).toMatchObject({
      locId: OLM_HEAD_EMPTY_LOC_ID,
      rotation: 3,
      localX: 20,
      localY: 42,
    });
    expect(byId.get('olm-wall-west-left')?.data?.locId).toBe(OLM_LEFT_CLAW_EMPTY_LOC_ID);
    expect(byId.get('olm-wall-west-right')?.data?.locId).toBe(OLM_RIGHT_CLAW_EMPTY_LOC_ID);
  });

  it('emits Crystal Burst (30033->30034) floor LOCs', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });

    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });

    const beforeErupt = controller.update({
      currentTick: engine.getState().currentTick,
      interpolatedTick: engine.getState().currentTick,
      state: engine.getState(),
      terrainHeights: null,
    });
    expect(beforeErupt.some((s) => s.data?.locId === OLM_SMALL_CRYSTALS_LOC_ID)).toBe(true);

    // Crystal Burst erupts from 30033 -> 30034 on tick 4.
    for (let i = 0; i < 4; i++) engine.advanceTick([32, 44]);
    const afterBurst = controller.update({
      currentTick: engine.getState().currentTick,
      interpolatedTick: engine.getState().currentTick,
      state: engine.getState(),
      terrainHeights: null,
    });
    expect(afterBurst.some((s) => s.data?.locId === OLM_LARGE_CRYSTALS_LOC_ID)).toBe(true);
  });

  it('places Acid Pool (30032) LOCs unrotated on the floor from the tick after a drip starts', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });
    const acidPools = () =>
      controller
        .update({
          currentTick: engine.getState().currentTick,
          interpolatedTick: engine.getState().currentTick,
          state: engine.getState(),
          terrainHeights: null,
        })
        .filter((s) => s.data?.locId === OLM_ACID_POOL_LOC_ID);

    const placed = () => acidPools().map((s) => [s.data?.localX, s.data?.localY, s.data?.rotation, s.classification]);

    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    expect(placed()).toEqual([]);
    engine.advanceTick([32, 44]);
    expect(placed()).toEqual([[32, 44, 0, 'groundDecal']]);
    // A step east is pooled on the next tick.
    engine.advanceTick([33, 44]);
    expect(placed()).toEqual([[32, 44, 0, 'groundDecal']]);
    engine.advanceTick([33, 44]);
    expect(placed()).toEqual([
      [32, 44, 0, 'groundDecal'],
      [33, 44, 0, 'groundDecal'],
    ]);
  });

  it('renders a frame from a recording made before the Acid phase, which lacks its fields', () => {
    const controller = new OlmSceneObjectController();
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(456),
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'west', olmStartPhase: '1' },
      combatSeed: 456,
    });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    engine.advanceTick([32, 44]);
    const state = engine.getState();
    if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm snapshot');
    const { acidPools, acidDripTicks, element, ...older } = state.encounter.state;
    expect(acidPools).toHaveLength(1);

    const specs = controller.update({
      currentTick: state.currentTick,
      interpolatedTick: state.currentTick,
      state: { ...state, encounter: { ...state.encounter, state: older } },
      terrainHeights: null,
    });
    expect(specs.some((spec) => spec.id === 'olm-wall-west-head')).toBe(true);
    expect(specs.filter((spec) => spec.data?.locId === OLM_ACID_POOL_LOC_ID)).toEqual([]);
  });
});
