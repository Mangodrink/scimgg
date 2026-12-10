import { type CSSProperties, Fragment, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { baseEncounterKind } from '../encounters/catalog';
import { ESC_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer';
import type { TrainingStartMode } from '../hooks/useTraining';
import { TrainingChevron } from '../training/components/TrainingChevron';
import type { TechListing } from '../training/sessionView';
import { getStartableTutorials, TRAINING_COURSES } from '../tutorial/content';
import { loadTutorialProgress } from '../tutorial/persistence';
import { type TrainingFight, trainingFights, trainingIndex } from './trainingCourses';
import { useBackdropDismiss } from './ui/backdropDismiss';
import { CloseButton } from './ui/CloseButton';
import { sheet } from './ui/mobileSheet';
import { OsrsButton } from './ui/OsrsButton';
import { useCenteredModalSnap } from './ui/useCenteredModalSnap';
import './TutorialPickerModal.css';

type Start = Exclude<TrainingStartMode, 'solo'>;
/**
 * The docked panel's width (TutorialPickerModal.css `.tp-overlay[data-presentation="panel"]`): App
 * reserves it beside the scene.
 */
export const TRAINING_PANEL_WIDTH_PX = 440;
const starts = [
  ['guided', 'Guided', 'Play with pauses at each decision.'],
  ['drill', 'Drill', 'Play at full speed. Repeats automatically.'],
] as const;

// Short chooser labels and outcomes; the tours themselves own their step copy.
const tourCopy: Record<string, readonly [string, string]> = {
  main: ['Getting started', 'Explore the lobby and find your first fight.'],
  advanced: ['Advanced tools', 'Review replays and customize prayers and spells.'],
  plugins: ['Plugins', 'See how the Plugins panel works.'],
};

export interface TutorialPickerModalProps {
  open: boolean;
  fights?: readonly TrainingFight[];
  initialCourseId?: string | null;
  currentSceneKind?: string | null;
  runningTourId?: string | null;
  runningTechId?: string | null;
  onClose: () => void;
  onStart: (id: string) => void;
  onStartTech?: (id: string, mode: Start) => void;
  onEndPreview?: () => void;
  /**
   * Where the chooser may dock beside the live scene (a wide Resizable layout): its encounter page
   * then shows as a panel there, and a lesson's example plays in the scene while it is
   * selected. Null: always the centred, pausing page.
   */
  dock?: { readonly right: number } | null;
  /** Whether it shows docked now; App reserves the panel's width. Only an intentional preview runs. */
  onDockedChange?: (docked: boolean) => void;
  /** A player's own fight runs (no training session): the first preview ends it, so it asks first. */
  fightInProgress?: boolean;
  /** The Tech a running preview shows, if one runs. */
  previewTechId?: string | null;
}

/** The paused planning page is separate from the small rail used while playing. */
export function TutorialPickerModal(props: TutorialPickerModalProps) {
  if (!props.open) return null;
  const fights = props.onStartTech ? (props.fights ?? trainingFights()) : [];
  const id = props.initialCourseId ?? baseEncounterKind(props.currentSceneKind ?? '');
  return (
    <Picker key={props.initialCourseId} {...props} fights={fights} initial={fights.find((f) => f.id === id) ?? null} />
  );
}

function Choice({
  label,
  detail,
  onClick,
  primary = false,
  id,
  status,
  node,
  topic,
  watch = false,
  selected = false,
}: {
  label: string;
  detail?: string | null;
  onClick: () => void;
  primary?: boolean;
  id?: string;
  status?: string;
  /** A place on the learning path: its step number, or `end` for the fight the path leads to. */
  node?: string;
  topic?: string;
  watch?: boolean;
  /** The lesson selected in the docked panel (its example plays, or waits for the leave confirm). */
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className="tp-choice"
      aria-current={selected || undefined}
      data-selected={selected || undefined}
      data-primary={primary || undefined}
      data-tech-id={id}
      data-node={node}
      onClick={onClick}
    >
      {node && (
        <span className="tp-node" aria-hidden={node === 'end' || undefined}>
          {node === 'end' ? '' : node}
        </span>
      )}
      {topic !== undefined && <span className="tp-topic-label">{topic}</span>}
      <span className="tp-choice-text">
        <b>{label}</b>
        {status && <small>{status}</small>}
        {detail && <span>{detail}</span>}
      </span>
      <span className={watch ? 'tp-watch' : 'tp-arrow'} aria-hidden={watch ? undefined : true}>
        {watch ? 'Watch' : <TrainingChevron />}
      </span>
    </button>
  );
}

function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (s: string) => void }) {
  return (
    <div className="tp-search">
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
        <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" strokeWidth="1.5" />
        <path d="m10 10 4 4" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      <input
        type="text"
        tabIndex={-1}
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" tabIndex={-1} className="tp-link" aria-label="Clear search" onClick={() => onChange('')}>
          Clear
        </button>
      )}
    </div>
  );
}

function matches(query: string, ...words: (string | null | undefined)[]) {
  const text = words.join(' ').toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

type LessonRowOptions = { node?: string; topic?: string; descriptions: boolean };

/** Browse the lesson index without owning or starting a session. Home's stage query follows only if it also names lessons here. */
function LessonDirectory({
  course,
  index,
  library,
  homeQuery,
  canCompare,
  row,
  onBrowse,
}: {
  course: TrainingFight;
  index: ReturnType<typeof trainingIndex>;
  library: boolean;
  homeQuery: string;
  canCompare: boolean;
  row: (t: TechListing, options: LessonRowOptions) => ReactNode;
  onBrowse: () => void;
}) {
  const matchesLesson = (query: string, t: TechListing) =>
    matches(query, t.title, t.about ?? t.summary, t.topic, course.topicLines[t.topic ?? '']);
  const [lessonQuery, setLessonQuery] = useState(() =>
    library &&
    homeQuery &&
    !matches(homeQuery, course.title) &&
    [...index.path, ...index.fights, ...[...index.topics.values()].flat()].some((t) => matchesLesson(homeQuery, t))
      ? homeQuery
      : '',
  );
  const [group, setGroup] = useState('all');
  const [descriptions, setDescriptions] = useState(false);
  const results = useRef<HTMLDivElement>(null);
  const groups = [
    ...(index.path.length || index.fights.length
      ? [{ id: 'path', name: index.path.length ? 'Step by step' : 'Whole fight' }]
      : []),
    ...Array.from(index.topics.keys(), (t) => ({ id: `topic:${t}`, name: t || 'Other lessons' })),
  ];
  const showIndex = library && groups.length > 1;
  function updateSearch(text: string) {
    setLessonQuery(text);
    setGroup('all');
    onBrowse();
    if (results.current) results.current.scrollTop = 0;
  }
  function chooseGroup(id: string) {
    setGroup(id);
    setLessonQuery('');
    onBrowse();
    if (results.current) results.current.scrollTop = 0;
  }
  const visible = (t: TechListing) => matchesLesson(lessonQuery, t);
  const path = group === 'all' || group === 'path' ? index.path.filter(visible) : [];
  const fights = group === 'all' || group === 'path' ? index.fights.filter(visible) : [];
  const topics = new Map<string, TechListing[]>();
  for (const [topic, rows] of index.topics) {
    const found = rows.filter(visible);
    if (found.length && (group === 'all' || group === `topic:${topic}`)) topics.set(topic, found);
  }
  const hasPath = path.length + fights.length > 0;
  function heading(label: string, first: boolean) {
    return (
      <div className="tp-lesson-head">
        <h2>{label}</h2>
        {first && canCompare && (
          <button
            type="button"
            tabIndex={-1}
            className="tp-link"
            aria-expanded={descriptions}
            onClick={() => setDescriptions(!descriptions)}
          >
            {descriptions ? 'Hide descriptions' : 'Show descriptions'}
          </button>
        )}
      </div>
    );
  }
  const lessonRows = (
    <div
      className="tp-columns"
      data-paired={(!library && hasPath && topics.size > 0) || undefined}
      data-compact={!descriptions || undefined}
    >
      {hasPath && (
        <section>
          {heading(path.length ? 'Learn the fight' : 'Practice the whole fight', true)}
          <div className="tp-path">
            {path.map((t) => row(t, { node: String(index.path.indexOf(t) + 1), descriptions }))}
          </div>
          {fights.length > 0 && (
            <div className="tp-destination">
              {fights.map((t) => row(t, { node: path.length ? 'end' : undefined, descriptions }))}
            </div>
          )}
        </section>
      )}
      {topics.size > 0 && (
        <section>
          {heading('Practice one mechanic', !hasPath)}
          {[...topics].map(([topic, rows]) => (
            <section key={topic} className="tp-topic" aria-label={topic || undefined}>
              {descriptions && topic && (
                <div className="tp-topic-head">
                  <h3>{topic}</h3>
                  {rows.length > 1 && course.topicLines[topic] && <p>{course.topicLines[topic]}</p>}
                </div>
              )}
              {rows.map((t, i) =>
                row(t, { topic: !descriptions && topic ? (i === 0 ? topic : '') : undefined, descriptions }),
              )}
            </section>
          ))}
        </section>
      )}
    </div>
  );
  return library ? (
    <div className="tp-library" data-index={showIndex || undefined}>
      {showIndex && (
        <nav className="tp-library-rail" aria-label="Lesson groups">
          <button type="button" tabIndex={-1} aria-pressed={group === 'all'} onClick={() => chooseGroup('all')}>
            All lessons
          </button>
          {groups.map((g, i) => (
            <Fragment key={g.id}>
              {g.id.startsWith('topic:') && (i === 0 || groups[i - 1].id === 'path') && <h2>Practice one mechanic</h2>}
              <button type="button" tabIndex={-1} aria-pressed={group === g.id} onClick={() => chooseGroup(g.id)}>
                {g.name}
              </button>
            </Fragment>
          ))}
        </nav>
      )}
      <div className="tp-library-main">
        <div className="tp-library-tools">
          {showIndex && (
            <select
              className="tp-compact-groups"
              aria-label="Lesson group"
              tabIndex={-1}
              value={group}
              onChange={(e) => chooseGroup(e.target.value)}
            >
              <option value="all">All lessons</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
          <SearchField label="Search all lessons" value={lessonQuery} onChange={updateSearch} />
        </div>
        <div className="tp-results" ref={results}>
          {path.length || fights.length || topics.size ? lessonRows : <p className="tp-empty">No lessons found.</p>}
        </div>
      </div>
    </div>
  ) : (
    lessonRows
  );
}

function Picker({
  initial,
  fights: fightList,
  runningTechId,
  runningTourId = null,
  onStartTech,
  onEndPreview,
  onStart,
  onClose,
  dock = null,
  onDockedChange,
  fightInProgress = false,
  previewTechId = null,
}: TutorialPickerModalProps & { initial: TrainingFight | null; fights: readonly TrainingFight[] }) {
  const [course, setCourse] = useState(initial);
  const [mainFinished] = useState(() => loadTutorialProgress('main')?.completed === true);
  const [fightQuery, setFightQuery] = useState('');
  const results = useRef<HTMLDivElement>(null);
  const homePosition = useRef(0);
  const lessons = useMemo(() => course?.lessons() ?? [], [course]);
  const index = useMemo(() => trainingIndex(lessons, course?.topicOrder), [lessons, course]);
  // Six fights fit the short landscape home. At 21 lessons the mixed stress course's first
  // mechanic no longer fits below its path in the 900px dock; offer the index on every layout.
  const library = course ? lessons.length > 20 : fightList.length > 6;
  const [selected, setSelected] = useState(previewTechId);
  const [armed, setArmed] = useState<string | null>(null);
  const leaveAgreed = useRef(false);
  const shell = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const question = useRef<HTMLDivElement>(null);
  // A modal suspends Driver's spotlight and input; a non-modal dock cannot.
  const docked = !!(course && dock && !runningTourId);
  useLayoutEffect(() => onDockedChange?.(docked), [docked, onDockedChange]);
  useLayoutEffect(() => () => onDockedChange?.(false), [onDockedChange]);
  const dismiss = useBackdropDismiss(shell, onClose);
  useCenteredModalSnap(shell, !docked);
  useEscapeLayer(ESC_PRIORITY.ENCOUNTER_PICKER, true, onClose);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    if (results.current) results.current.scrollTop = course ? 0 : homePosition.current;
  }, [course]);
  useLayoutEffect(() => {
    if (armed) question.current?.scrollIntoView({ block: 'nearest' });
  }, [armed]);
  function browse(next: TrainingFight | null) {
    if (!course) homePosition.current = results.current?.scrollTop ?? 0;
    if (selected) onEndPreview?.();
    setSelected(null);
    setArmed(null);
    leaveAgreed.current = false;
    setCourse(next);
  }
  function launch(id: string, mode: Start) {
    onStartTech?.(id, mode);
    onClose();
  }
  function choose(id: string, start: () => void, fromPractice = false) {
    if (!leaveAgreed.current && (fightInProgress || runningTourId || fromPractice)) setArmed(id);
    else start();
  }
  function notice(id: string, action: string, start: () => void) {
    if (armed !== id) return null;
    return (
      <div className="tp-notice" data-leave-fight="" ref={question}>
        <span>
          {runningTourId
            ? 'This ends your current tour.'
            : runningTechId
              ? 'This ends your current lesson.'
              : 'This leaves your current fight.'}
        </span>
        <div className="tp-notice-actions">
          <button
            type="button"
            tabIndex={-1}
            className="tp-link"
            data-confirm-leave=""
            onClick={() => {
              leaveAgreed.current = true;
              setArmed(null);
              start();
            }}
          >
            {action}
          </button>
          <button type="button" tabIndex={-1} className="tp-link" onClick={() => setArmed(null)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }
  let title = 'Training',
    subtitle: string | undefined,
    content: ReactNode,
    preview: ReactNode = null;
  if (course) {
    const { suggested } = index;
    const shown = docked && armed === null ? lessons.find((t) => t.id === selected) : undefined;
    const row = (t: TechListing, { node, topic, descriptions }: LessonRowOptions) => {
      const recommended = t === suggested || lessons.length === 1;
      const watch = recommended && !armed && !shown;
      const start = () => {
        if (docked) {
          setSelected(t.id);
          onStartTech?.(t.id, 'preview');
        } else launch(t.id, 'watch');
      };
      return (
        <Fragment key={t.id}>
          <Choice
            id={t.id}
            node={node}
            topic={topic}
            watch={watch}
            label={t.title}
            detail={(descriptions || watch || armed === t.id) && t !== shown ? (t.about ?? t.summary) : undefined}
            primary={recommended}
            status={runningTechId === t.id ? 'In practice' : undefined}
            selected={armed === t.id || (docked && selected === t.id)}
            onClick={() => choose(t.id, start)}
          />
          {notice(t.id, docked ? 'Play example' : 'Watch lesson', start)}
        </Fragment>
      );
    };
    title = `${course.title} training`;
    subtitle = course.subtitle;
    content = (
      <LessonDirectory
        key={course.id}
        course={course}
        index={index}
        library={library}
        homeQuery={fightQuery}
        canCompare={lessons.length > 1 && lessons.some((t) => t.about || t.summary)}
        onBrowse={() => setArmed(null)}
        row={row}
      />
    );
    if (shown) {
      // The lesson playing beside the panel: what it teaches, and the two ways to try it.
      preview = (
        <div className="tp-preview" data-preview-tech-id={shown.id}>
          <p>
            Watching: <b>{shown.title}</b>
            {(shown.about ?? shown.summary) && (
              <span className="tp-preview-outcome">{shown.about ?? shown.summary}</span>
            )}
          </p>
          {starts.map(([mode, label, detail]) => (
            <div key={mode} className="tp-start" data-start-mode={mode}>
              <OsrsButton
                variant={mode === 'guided' ? 'primary' : 'secondary'}
                describedBy={`tp-preview-detail-${mode}`}
                onClick={() => launch(shown.id, mode)}
              >
                {label}
              </OsrsButton>
              <span id={`tp-preview-detail-${mode}`}>{detail}</span>
            </div>
          ))}
        </div>
      );
    }
  } else {
    const tours = TRAINING_COURSES.filter((c) => c.surface === 'app').flatMap(getStartableTutorials);
    const found = fightList.filter((f) => matches(fightQuery, f.title, f.subtitle, f.summary, f.keywords));
    const fightRows = found.map((c) => (
      <Choice
        key={c.id}
        label={[c.title, c.subtitle].filter(Boolean).join(' · ')}
        detail={c.summary}
        primary={mainFinished && !runningTourId && fightList.length === 1}
        onClick={() => browse(c)}
      />
    ));
    content = (
      <div
        className={library ? 'tp-library tp-large-home' : 'tp-columns tp-home'}
        data-paired={fightList.length > 0 || undefined}
      >
        <section className={library ? 'tp-simulator' : undefined}>
          <h2>The simulator</h2>
          {tours.map((t) => {
            const [label, detail] = tourCopy[t.id] ?? [t.title, t.description];
            const start = () => {
              onClose();
              onStart(t.id);
            };
            return (
              <Fragment key={t.id}>
                <Choice
                  label={label}
                  detail={detail}
                  primary={t.id === (runningTourId ?? (mainFinished ? null : 'main'))}
                  status={runningTourId === t.id ? 'Resume tour' : undefined}
                  selected={armed === t.id}
                  onClick={runningTourId === t.id ? onClose : () => choose(t.id, start, !!runningTechId)}
                />
                {notice(t.id, 'Start tour', start)}
              </Fragment>
            );
          })}
        </section>
        {library ? (
          <section className="tp-library-main">
            <div className="tp-library-tools">
              <h2>Fights</h2>
              <SearchField
                label="Search encounters"
                value={fightQuery}
                onChange={(q) => {
                  setFightQuery(q);
                  if (results.current) results.current.scrollTop = 0;
                }}
              />
            </div>
            <div className="tp-results tp-fight-results" ref={results}>
              {found.length ? fightRows : <p>No encounters found.</p>}
            </div>
          </section>
        ) : (
          fightList.length > 0 && (
            <section>
              <h2>Fights</h2>
              {fightRows}
            </section>
          )
        )}
      </div>
    );
  }
  const presentation = docked ? 'panel' : 'centered';
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop accepts a completed outside press, not keyboard focus.
    <div
      className="tp-overlay"
      data-presentation={presentation}
      // Docked, it is the panel's box beside the scene: no scrim, and a press on the fight is the fight's.
      style={docked ? ({ '--tp-dock-right': `${dock?.right ?? 0}px` } as CSSProperties) : undefined}
      {...(docked ? {} : { ...sheet.overlay, ...dismiss })}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className={docked ? 'tp-shell' : 'tp-shell centered-modal-snap'}
        data-page={course ? 'course' : 'home'}
        data-presentation={presentation}
        data-library={library || undefined}
        data-training-menu=""
        {...(docked ? {} : sheet.card)}
        ref={shell}
        role="dialog"
        aria-modal={docked ? undefined : 'true'}
        aria-labelledby="training-page-title"
        onMouseDown={(e) => {
          if ((e.target as Element).closest('button')) e.preventDefault();
        }}
      >
        <header className="tp-head" {...sheet.head}>
          <div className="tp-identity">
            <h1 id="training-page-title">{title}</h1>
            {subtitle && <span className="tp-subtitle">{subtitle}</span>}
          </div>
          <div className="tp-head-actions">
            {course && (
              <>
                <button className="tp-link tp-home-link" type="button" tabIndex={-1} onClick={() => browse(null)}>
                  <TrainingChevron back /> All training
                </button>
                <span className="tp-head-divider" aria-hidden="true" />
              </>
            )}
            <CloseButton {...sheet.close} tabIndex={-1} aria-label="Close training" onClick={onClose} />
          </div>
        </header>
        <div className="tp-body" {...sheet.body} ref={body}>
          {content}
        </div>
        {preview && <footer className="tp-foot">{preview}</footer>}
      </div>
    </div>
  );
}
