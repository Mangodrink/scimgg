// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseEncounterKind } from '../../encounters/catalog';
import { encounterRegistry } from '../../encounters/registry';
import { TECHS } from '../../training/catalog';
import { TutorialPickerModal } from '../TutorialPickerModal';
import { hasTrainingForEncounter, trainingCourseForEncounterKind, trainingFights } from '../trainingCourses';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('the Training picker’s courses', () => {
  it('lists just the fights with lessons, once each in the Encounters order', () => {
    const trained = new Set(TECHS.map((t) => baseEncounterKind(t.situation.encounter)));
    const fights = trainingFights();
    expect(fights.map((f) => f.id)).toEqual(encounterRegistry.getRegisteredKinds().filter((k) => trained.has(k)));
    expect(new Set(fights.map((f) => f.id))).toEqual(trained);
    for (const f of fights) expect(f.title).not.toBe('');
  });
  it('opens a variant on its owning fight, without listing the variant as another fight', () => {
    const yama = trainingCourseForEncounterKind('yama_p3');
    expect(yama?.title).toBe('Yama');
    for (const variant of encounterRegistry.getDescriptor('yama_p3')!.variants!) {
      expect(trainingCourseForEncounterKind(variant.encounterKind)).toBe(yama);
      // The “No Contract” row enters the base kind itself; only distinct contracts must be absent.
      if (variant.encounterKind !== yama?.id)
        expect(trainingFights().find((f) => f.id === variant.encounterKind)).toBeUndefined();
    }
    expect(trainingCourseForEncounterKind('lobby')).toBeUndefined();
    expect(trainingCourseForEncounterKind(null)).toBeUndefined();
  });
  // Duke's lesson was retired: a registered, playable fight with no lesson has no course and no Train action.
  it('gives a fight with no shipped lesson no course', () => {
    expect(encounterRegistry.getRegisteredKinds()).toContain('duke');
    expect(TECHS.filter((t) => baseEncounterKind(t.situation.encounter) === 'duke')).toEqual([]);
    expect(hasTrainingForEncounter('duke')).toBe(false);
    expect(trainingCourseForEncounterKind('duke')).toBeUndefined();
    expect(trainingFights().map((f) => f.id)).toEqual(['yama_p3']);
  });
  it('puts every Tech in exactly one fight, without reading another fight’s lessons', () => {
    const ids = trainingFights().flatMap((f) => f.lessons().map((t) => t.id));
    expect(ids.sort()).toEqual(TECHS.map((t) => t.id).sort());
    for (const tech of TECHS) {
      expect(hasTrainingForEncounter(tech.situation.encounter)).toBe(true);
      expect(
        trainingCourseForEncounterKind(tech.situation.encounter)
          ?.lessons()
          .some((t) => t.id === tech.id),
      ).toBe(true);
    }
  });
});

describe('every discovered Tech in the picker', () => {
  it('puts every Tech on the encounter page and starts the selected lesson in Watch', () => {
    const onStartTech = vi.fn();
    for (const course of trainingFights()) {
      for (const tech of course.lessons()) {
        const view = render(
          <TutorialPickerModal
            open
            initialCourseId={course.id}
            // A centered row starts Watch; a docked row previews instead.
            dock={null}
            onClose={vi.fn()}
            onStart={vi.fn()}
            onStartTech={onStartTech}
          />,
        );
        const rows = [...document.querySelectorAll<HTMLButtonElement>('[data-tech-id]')];
        expect(rows.map((r) => r.dataset.techId).sort()).toEqual(
          course
            .lessons()
            .map((t) => t.id)
            .sort(),
        );
        onStartTech.mockClear();
        fireEvent.click(rows.find((r) => r.dataset.techId === tech.id)!);
        expect(onStartTech.mock.calls).toEqual([[tech.id, 'watch']]);
        view.unmount();
      }
    }
  });
  it('gives each authored topic a plain-language line in its encounter binding', () => {
    for (const tech of TECHS)
      if (tech.topic)
        expect(tech.situation.trainingMenu?.topics[tech.topic], `${tech.id}: ${tech.topic}`).toMatch(/\S/);
  });
});
