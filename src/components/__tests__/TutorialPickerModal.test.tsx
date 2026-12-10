// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stressFights } from '../../harness/ui/TrainingCatalogPreview';
import { TECHS } from '../../training/catalog';
import { recordSoloVerdict, resetAllTechProgress } from '../../training/progress';
import { topicOrder } from '../../training/sessionView';
import { resetTutorialProgress, saveTutorialProgress } from '../../tutorial/persistence';
import { TutorialPickerModal, type TutorialPickerModalProps } from '../TutorialPickerModal';
import { trainingCourseForEncounterKind } from '../trainingCourses';

const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));
function show(extra: Partial<TutorialPickerModalProps> = {}) {
  const props = {
    open: true,
    currentSceneKind: 'yama_p3',
    onStartTech: vi.fn(),
    onStart: vi.fn(),
    onClose: vi.fn(),
    ...extra,
  };
  return { ...render(<TutorialPickerModal {...props} />), props };
}
const primary = () => document.querySelector('.tp-choice[data-primary], .tp-start .osrs-btn--primary');
const row = (id: string) => document.querySelector<HTMLElement>(`[data-tech-id="${id}"]`)!;
const attempt = (id: string) =>
  recordSoloVerdict({ techId: id, goalVersion: TECHS.find((t) => t.id === id)!.goalVersion, passed: false });
afterEach(() => {
  cleanup();
  resetAllTechProgress();
  resetTutorialProgress('main');
});

describe('paused Training chooser', () => {
  it('explains an encounter before a lobby player chooses it; Back returns to the list', () => {
    show({ currentSceneKind: 'lobby' });
    expect(screen.getByRole('heading', { name: 'Fights' })).toBeVisible();
    click(/^Yama · Phase 3/);
    const back = screen.getByRole('button', { name: 'All training' });
    const title = screen.getByRole('heading', { name: 'Yama training' });
    const close = screen.getByRole('button', { name: 'Close training' });
    expect(title).toBeVisible();
    expect(screen.getByText('Phase 3')).toBeVisible();
    expect(title.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(back.nextElementSibling).toHaveAttribute('aria-hidden', 'true');
    expect(back.nextElementSibling?.nextElementSibling).toBe(close);
    click('All training');
    expect(screen.getByRole('heading', { name: 'Fights' })).toBeVisible();
  });
  // One fight has lessons today: home lists it alone, and a fight without lessons opens on home.
  it('lists the one trained fight on home, and opens there from a fight that has no lessons', () => {
    show({ currentSceneKind: 'duke' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['The simulator', 'Fights']);
    const fights = screen.getByRole('heading', { name: 'Fights' }).closest('section')!;
    expect([...fights.querySelectorAll('.tp-choice b')].map((b) => b.textContent)).toEqual(['Yama · Phase 3']);
    expect(screen.queryByRole('button', { name: /Duke/ })).toBeNull();
    expect(document.querySelector('[data-tech-id]')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
  it('puts path, destination and focused lessons on one page with one recommendation and no extra start controls', () => {
    show();
    expect(primary()).toBe(row('yama-mage-prayers'));
    expect(document.querySelectorAll('[data-primary]')).toHaveLength(1);
    const lessons = trainingCourseForEncounterKind('yama_p3')!.lessons();
    expect(document.querySelectorAll('[data-tech-id]')).toHaveLength(lessons.length);
    expect(screen.queryByRole('button', { name: 'Drill' })).toBeNull();
    expect(primary()).toHaveTextContent('Watch');
    expect(screen.getByRole('region', { name: 'Shadow Crash' })).toContainElement(row('yama-crash-read'));
    expect([...document.querySelectorAll('.tp-topic')].map((region) => region.getAttribute('aria-label'))).toEqual(
      topicOrder(TECHS, 'yama_p3'),
    );
    expect(document.querySelectorAll('[data-tech-id] .tp-choice-text > span')).toHaveLength(1);
    expect(row('yama-melee-step-out')).toBeVisible();
    expect(document.querySelector('button:disabled')).toBeNull();
  });
  it('compares descriptions before choosing, without starting or selecting anything', () => {
    const { props } = show();
    click('Show descriptions');
    expect(screen.getByRole('button', { name: 'Hide descriptions' })).toHaveAttribute('aria-expanded', 'true');
    const crash = row('yama-crash-read').closest('.tp-topic')!;
    const melee = row('yama-melee-step-out').closest('.tp-topic')!;
    expect(crash.querySelector('.tp-topic-head p')).toBeVisible();
    expect(melee.querySelector('h3')).toHaveTextContent('Melee');
    expect(melee.querySelector('.tp-topic-head p')).toBeNull();
    expect(row('yama-melee-step-out').querySelector('.tp-choice-text > span')).toBeVisible();
    for (const lesson of trainingCourseForEncounterKind('yama_p3')!.lessons()) {
      expect(row(lesson.id)).toHaveTextContent(lesson.about!);
    }
    click('Hide descriptions');
    expect(document.querySelectorAll('[data-tech-id] .tp-choice-text > span')).toHaveLength(1);
    expect(document.querySelector('[data-selected]')).toBeNull();
    expect(props.onStartTech).not.toHaveBeenCalled();
  });
  it('suggests the next unattempted step, then the whole phase, never requiring success', () => {
    const path = ['yama-mage-prayers', 'yama-mage-crash', 'yama-mage-waves', 'yama-mage-flares'];
    for (const [i, id] of path.entries()) {
      attempt(id);
      const { unmount } = show();
      expect(primary()).toBe(row(path[i + 1] ?? 'yama-mage-phase'));
      unmount();
    }
  });
  it.each([
    ['Getting started', 'main'],
    ['Advanced tools', 'advanced'],
    ['Plugins', 'plugins'],
  ])('starts %s directly from Training home', (label, id) => {
    const { props } = show({ currentSceneKind: 'lobby' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['The simulator', 'Fights']);
    expect(primary()).toHaveTextContent('Getting started');
    click(new RegExp(`^${label}`));
    expect(props.onStart).toHaveBeenCalledExactlyOnceWith(id);
    expect(props.onClose).toHaveBeenCalledOnce();
  });
  it('asks at the selected tour when leaving a fight; cancelling stays on home', () => {
    const { props } = show({ fightInProgress: true });
    click('All training');
    click(/^Getting started/);
    expect(props.onStart).not.toHaveBeenCalled();
    click('Cancel');
    expect(document.querySelector('[data-confirm-leave]')).toBeNull();
    click(/^Plugins/);
    click('Start tour');
    expect(props.onStart).toHaveBeenCalledExactlyOnceWith('plugins');
  });
  it('suggests the sole fight after Getting started, but a running tour still comes first', () => {
    saveTutorialProgress('main', { lastStep: 0, completed: true });
    const { unmount } = show({ currentSceneKind: 'lobby' });
    expect(primary()).toHaveTextContent('Yama');
    expect(screen.getByRole('button', { name: /^Getting started/ })).toBeEnabled();
    unmount();
    show({ currentSceneKind: 'lobby', runningTourId: 'plugins' });
    expect(primary()).toHaveTextContent('Resume tour');
  });
  it('confirms the centred Watch before replacing a tour, even on a wide screen', () => {
    const { props } = show({ dock: { right: 0 }, runningTourId: 'main' });
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    fireEvent.click(row('yama-perfect-dodge'));
    expect(screen.getByText('This ends your current tour.')).toBeVisible();
    expect(props.onStartTech).not.toHaveBeenCalled();
    click('Watch lesson');
    expect(props.onStartTech).toHaveBeenCalledExactlyOnceWith('yama-perfect-dodge', 'watch');
    expect(props.onClose).toHaveBeenCalledOnce();
  });
  it('resumes the same tour without confirming or starting another run', () => {
    const { props } = show({ currentSceneKind: 'lobby', runningTourId: 'plugins' });
    click(/^Getting started/);
    expect(screen.getByText('This ends your current tour.')).toBeVisible();
    click(/^Plugins Resume tour/);
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(props.onStart).not.toHaveBeenCalled();
  });
  it('closes on ×, Escape or a completed left backdrop click, not a right click, down alone or drag out', () => {
    const { props } = show();
    const overlay = document.querySelector('.tp-overlay')!;
    const inside = screen.getByRole('dialog');
    fireEvent.pointerDown(overlay, { button: 2 });
    fireEvent.contextMenu(overlay);
    fireEvent.click(overlay, { button: 2 });
    fireEvent.pointerDown(inside, { button: 0 });
    fireEvent.click(overlay);
    fireEvent.pointerDown(overlay, { button: 0 });
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(overlay, { button: 0 });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    click('Close training');
    expect(props.onClose).toHaveBeenCalledTimes(3);
    for (const b of screen.getAllByRole('button')) expect(b.tabIndex).toBe(-1);
  });
});

describe('finding fights and lessons in a larger catalogue', () => {
  const filter = (name: string, value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
  it('filters fight names and stage aliases without selecting; tours stay available even with no matches', () => {
    const { props } = show({ currentSceneKind: 'lobby', fights: stressFights(40) });
    filter('Search encounters', 'something missing');
    expect(screen.getByText('No encounters found.')).toBeVisible();
    expect(screen.getByRole('button', { name: /^Getting started/ })).toBeVisible();
    filter('Search encounters', 'TZKAL');
    expect(screen.queryByRole('button', { name: /^Yama/ })).toBeNull();
    filter('Search encounters', 'Zuk');
    click(/^The Inferno/);
    expect(screen.getByRole('textbox', { name: 'Search all lessons' })).toHaveValue('Zuk');
    expect(document.querySelectorAll('[data-tech-id]')).toHaveLength(4);
    click('All training');
    expect(screen.getByRole('textbox', { name: 'Search encounters' })).toHaveValue('Zuk');
    expect(props.onStartTech).not.toHaveBeenCalled();
  });
  it('finds a lesson by topic or wording, keeps its actual path number, and starts only on a row press', () => {
    const { props } = show({ fights: stressFights(12), initialCourseId: 'fixture-0' });
    click('Zuk');
    expect(document.querySelectorAll('[data-tech-id]')).toHaveLength(4);
    filter('Search all lessons', 'follow shield');
    const target = row('fixture-path-10');
    expect(target).toHaveAttribute('data-node', '11');
    expect(document.querySelectorAll('[data-tech-id]')).toHaveLength(1);
    expect(props.onStartTech).not.toHaveBeenCalled();
    fireEvent.click(target);
    expect(props.onStartTech).toHaveBeenCalledExactlyOnceWith('fixture-path-10', 'watch');
  });
  it('keeps filtering separate from both a pending leave question and an agreed docked preview', () => {
    const { props } = show({
      fights: stressFights(40),
      initialCourseId: 'fixture-0',
      dock: { right: 0 },
      fightInProgress: true,
    });
    fireEvent.click(row('fixture-path-0'));
    fireEvent.change(screen.getByLabelText('Lesson group'), { target: { value: 'topic:Zuk' } });
    expect(document.querySelector('[data-confirm-leave]')).toBeNull();
    expect(props.onStartTech).not.toHaveBeenCalled();
    fireEvent.click(row('fixture-topic-4-0'));
    click('Play example');
    filter('Search all lessons', 'nothing like this');
    expect(screen.getByText('No lessons found.')).toBeVisible();
    expect(document.querySelector('[data-preview-tech-id]')).toHaveAttribute(
      'data-preview-tech-id',
      'fixture-topic-4-0',
    );
    click('Guided');
    expect(props.onStartTech).toHaveBeenNthCalledWith(1, 'fixture-topic-4-0', 'preview');
    expect(props.onStartTech).toHaveBeenNthCalledWith(2, 'fixture-topic-4-0', 'guided');
  });
  it.each([20, 21])('uses the directory only above twenty lessons (%i)', (count) => {
    const source = stressFights(12).find((fight) => fight.id === 'fixture-0')!;
    show({ fights: [{ ...source, lessons: () => source.lessons().slice(0, count) }], initialCourseId: source.id });
    expect(document.querySelectorAll('[data-tech-id]')).toHaveLength(count);
    expect(!!screen.queryByRole('textbox', { name: 'Search all lessons' })).toBe(count > 20);
    expect(!!screen.queryByRole('navigation', { name: 'Lesson groups' })).toBe(count > 20);
  });
  it('adds no search or index to the real catalogue: its one fight and that fight’s lessons', () => {
    show({ currentSceneKind: 'lobby' });
    expect(screen.queryByRole('textbox')).toBeNull();
    click(/^Yama · Phase 3/);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByLabelText('Lesson group')).toBeNull();
  });
});

describe('docked Training panel beside the live scene', () => {
  const DOCK = { right: 0 } as const;
  const selected = () =>
    [...document.querySelectorAll('[aria-current="true"]')].map((el) => el.getAttribute('data-tech-id'));
  const preview = () => document.querySelector<HTMLElement>('.tp-preview');

  it('docks the encounter page with no scrim to dismiss, and reports it while shown', () => {
    const onDockedChange = vi.fn();
    const { props, unmount } = show({ dock: { right: 320 }, onDockedChange });
    const overlay = document.querySelector<HTMLElement>('.tp-overlay')!;
    expect(overlay).toHaveAttribute('data-presentation', 'panel');
    expect(screen.getByRole('dialog')).toHaveAttribute('data-presentation', 'panel');
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-modal');
    expect(overlay.style.getPropertyValue('--tp-dock-right')).toBe('320px');
    expect(onDockedChange).toHaveBeenLastCalledWith(true);
    fireEvent.pointerDown(overlay, { button: 0 });
    fireEvent.click(overlay, { button: 0 });
    expect(props.onClose).not.toHaveBeenCalled();
    // The encounter list is the centred page, docked or not.
    click('All training');
    expect(screen.getByRole('dialog')).toHaveAttribute('data-presentation', 'centered');
    expect(onDockedChange).toHaveBeenLastCalledWith(false);
    click(/^Yama · Phase 3/);
    expect(onDockedChange).toHaveBeenLastCalledWith(true);
    unmount();
    expect(onDockedChange).toHaveBeenLastCalledWith(false);
  });

  it('starts Watch and closes on a centred lesson press', () => {
    const { props } = show({ dock: null });
    expect(screen.getByRole('dialog')).toHaveAttribute('data-presentation', 'centered');
    fireEvent.click(row('yama-mage-crash'));
    expect(props.onStartTech).toHaveBeenCalledExactlyOnceWith('yama-mage-crash', 'watch');
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it('previews a selected lesson at once from the lobby, and switches the preview with the selection', () => {
    const { props } = show({
      currentSceneKind: 'lobby',
      initialCourseId: trainingCourseForEncounterKind('yama_p3')!.id,
      dock: DOCK,
    });
    fireEvent.click(row('yama-mage-crash'));
    expect(props.onStartTech).toHaveBeenLastCalledWith('yama-mage-crash', 'preview');
    expect(selected()).toEqual(['yama-mage-crash']);
    expect(row('yama-mage-crash')).toHaveAttribute('data-selected');
    expect(preview()).toHaveAttribute('data-preview-tech-id', 'yama-mage-crash');
    expect(preview()).toHaveTextContent('Watching: Add Shadow Crash');
    expect(preview()).toHaveTextContent(TECHS.find((t) => t.id === 'yama-mage-crash')!.about!);
    expect(document.querySelector('[data-tech-id] .tp-choice-text > span')).toBeNull();
    fireEvent.click(row('yama-mage-waves'));
    expect(props.onStartTech).toHaveBeenLastCalledWith('yama-mage-waves', 'preview');
    expect(props.onStartTech).toHaveBeenCalledTimes(2);
    expect(selected()).toEqual(['yama-mage-waves']);
    expect(preview()).toHaveAttribute('data-preview-tech-id', 'yama-mage-waves');
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('starts Guided or Drill from the preview, the start first so closing keeps it; no Watch', () => {
    const calls: string[] = [];
    const { props } = show({
      currentSceneKind: 'lobby',
      initialCourseId: trainingCourseForEncounterKind('yama_p3')!.id,
      dock: DOCK,
      onStartTech: vi.fn((id: string, mode: string) => calls.push(`${mode} ${id}`)),
      onClose: vi.fn(() => calls.push('close')),
    });
    fireEvent.click(row('yama-mage-prayers'));
    const starts = [...preview()!.querySelectorAll('[data-start-mode]')].map((el) =>
      el.getAttribute('data-start-mode'),
    );
    expect(starts).toEqual(['guided', 'drill']);
    expect(screen.queryByRole('button', { name: /^Watch/ })).toBeNull();
    click(/^Guided/);
    expect(calls).toEqual(['preview yama-mage-prayers', 'guided yama-mage-prayers', 'close']);
    expect(props.onClose).toHaveBeenCalledOnce();
    for (const b of screen.getAllByRole('button')) expect(b.tabIndex).toBe(-1);
  });

  it('asks once before a preview leaves a fight, destroying nothing until Play example', () => {
    const { props } = show({
      currentSceneKind: 'duke',
      initialCourseId: trainingCourseForEncounterKind('yama_p3')!.id,
      dock: DOCK,
      fightInProgress: true,
    });
    fireEvent.click(row('yama-mage-crash'));
    expect(props.onStartTech).not.toHaveBeenCalled();
    expect(selected()).toEqual(['yama-mage-crash']);
    const notice = document.querySelector<HTMLElement>('[data-leave-fight]')!;
    expect(row('yama-mage-crash')).toHaveTextContent(TECHS.find((t) => t.id === 'yama-mage-crash')!.about!);
    expect(notice).toHaveTextContent('This leaves your current fight.');
    expect(preview()).toBeNull();
    // Another lesson moves the question with it, still starting nothing.
    fireEvent.click(row('yama-mage-waves'));
    expect(props.onStartTech).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[data-leave-fight]')).toHaveLength(1);
    click('Play example');
    // The scene switch (another encounter's lesson) happens on this same confirm, through the preview start.
    expect(props.onStartTech).toHaveBeenCalledExactlyOnceWith('yama-mage-waves', 'preview');
    expect(document.querySelector('[data-leave-fight]')).toBeNull();
    fireEvent.click(row('yama-mage-crash'));
    expect(props.onStartTech).toHaveBeenLastCalledWith('yama-mage-crash', 'preview');
  });

  it('previews at once when a preview or training already runs, and marks the previewed lesson on opening', () => {
    const { props } = show({ dock: DOCK, previewTechId: 'yama-mage-flares' });
    expect(selected()).toEqual(['yama-mage-flares']);
    fireEvent.click(row('yama-mage-crash'));
    expect(props.onStartTech).toHaveBeenCalledExactlyOnceWith('yama-mage-crash', 'preview');
  });
});
