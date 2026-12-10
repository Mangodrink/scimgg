import { useState } from 'react';
import { CloseButton } from '../../components/ui/CloseButton';
import { cycleName, type PracticeOffer, type ResultReceipt, type TrainingSessionView } from '../sessionView';
import { reminderTotals, reportModel } from './stripModel';
import type { TrainingControls } from './TrainingStrip';

export function receiptTitle(r: ResultReceipt, names: TrainingSessionView['sectionNames']): string {
  if (r.sectionId !== null && r.cycle !== null) return cycleName(names, r.sectionId, r.cycle) ?? `Cycle ${r.cycle}`;
  return r.unit === null ? (r.ending ? 'Fight ending' : 'Attempt') : `Attempt ${r.unit}`;
}

const OUTCOME = { clean: 'Clean', miss: 'Miss', interrupted: 'Interrupted' } as const;

/** The selected receipt is a frozen object, not an index into a changing history.
 * Only the availability of navigation and its exact replay can change beneath this reader. */
export function Results({
  receipt,
  view,
  controls,
  select,
  close,
  offers,
  onWatchLesson,
}: {
  receipt: ResultReceipt;
  view: TrainingSessionView;
  controls: TrainingControls;
  select: (receipt: ResultReceipt) => void;
  close: () => void;
  offers?: readonly PracticeOffer[];
  onWatchLesson?: (id: string) => void;
}) {
  const [detail, setDetail] = useState(false);
  const latest = view.receipts.at(-1);
  const earlier = [...view.receipts].reverse().find((r) => r.id < receipt.id);
  const models = receipt.reports.map((r) =>
    reportModel(r, view.stats.unit, receipt.reports.length > 1, view.sectionNames),
  );
  const ending = receipt.ending !== null;
  // Advice, not misses: under its own heading after them, whatever the outcome.
  const reminders = reminderTotals(receipt.reports);
  // A slip owns its advice. Two checks can use the same words for what happened.
  const details: { reason: string; tip?: string | null }[] = [];
  for (const slip of receipt.slips) {
    if (slip.reason === receipt.reason && slip.tip === receipt.tip) continue;
    if (!details.some((d) => d.reason === slip.reason && d.tip === slip.tip)) details.push(slip);
  }
  for (const reason of models.flatMap((m) => m.slips.flatMap((s) => s.reasons))) {
    if (reason !== receipt.reason && !details.some((d) => d.reason === reason)) details.push({ reason });
  }
  return (
    <div className="ts-results" data-receipt-outcome={receipt.outcome} role="dialog" aria-label="Results">
      <div className="ts-page-head ts-result-head">
        <h3>Results</h3>
        <h3 className="ts-receipt-title">{receiptTitle(receipt, view.sectionNames)}</h3>
        {receipt.outcome && <span data-outcome={receipt.outcome}>{OUTCOME[receipt.outcome]}</span>}
        <CloseButton tabIndex={-1} aria-label="Close results" onClick={close} />
      </div>
      <div className="ts-reader">
        {receipt.assisted && <small>Assisted · not counted</small>}
        {receipt.ending && <p className="ts-ending">{receipt.ending}</p>}
        {receipt.reason && <p>{receipt.reason}</p>}
        {receipt.tip && <small className="ts-tip">{receipt.tip}</small>}
        {receipt.outcome === 'miss' && view.reviewableReceipt === receipt.id && (
          <button
            type="button"
            tabIndex={-1}
            className="ts-action-key"
            onClick={() => {
              if (controls.canReview(receipt.id)) {
                controls.review(receipt.id);
                close();
              }
            }}
          >
            Review miss
          </button>
        )}
        {onWatchLesson && !!offers?.length && (
          <section className="ts-receipt-facts ts-practice-offers">
            <h4>Practice separately</h4>
            {offers.map((offer) => (
              <button
                key={offer.techId}
                type="button"
                tabIndex={-1}
                className="ts-action-key"
                onClick={() => {
                  close();
                  onWatchLesson(offer.techId);
                }}
              >
                Watch: {offer.title}
              </button>
            ))}
          </section>
        )}
        {models.map((m, index) => (
          <section key={m.key} className="ts-receipt-facts" data-testid="training-cycle-report" data-passed={m.passed}>
            {(models.length > 1 || ending) && (
              <h4>
                {ending
                  ? (cycleName(view.sectionNames, receipt.reports[index].sectionId, receipt.reports[index].cycle) ??
                    m.lead)
                  : m.lead}
              </h4>
            )}
            {m.slips.map((s) => (
              <div key={`${s.kind}:${s.label}`} data-testid="training-report-item" data-kind={s.kind}>
                {s.label}
              </div>
            ))}
            {m.measures.map((v) => (
              <div key={v.name} data-testid="training-report-item" data-kind="measure">
                <span>{v.name}: </span>
                <strong>{v.count}</strong>
              </div>
            ))}
            {detail && m.clean.map((name) => <div key={name}>{name}: None</div>)}
          </section>
        ))}
        {reminders.length > 0 && (
          <section className="ts-receipt-facts" data-testid="training-reminders">
            <h4>Reminders</h4>
            {reminders.map((r) => (
              <div key={r.name} data-testid="training-reminder">
                {r.label}
              </div>
            ))}
          </section>
        )}
        {(details.length > 0 || models.some((m) => m.clean.length > 0)) && (
          <button
            type="button"
            tabIndex={-1}
            className="ts-action-key"
            aria-expanded={detail}
            onClick={() => setDetail(!detail)}
          >
            {detail ? 'Hide details' : 'Details'}
          </button>
        )}
        {detail &&
          details.map(({ reason, tip }) => (
            <div key={`${reason}:${tip ?? ''}`}>
              <p>{reason}</p>
              {tip && <small className="ts-tip">{tip}</small>}
            </div>
          ))}
        {(earlier || (latest && latest.id !== receipt.id)) && (
          <div className="ts-receipt-nav">
            <button type="button" tabIndex={-1} disabled={!earlier} onClick={() => earlier && select(earlier)}>
              Earlier
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={!latest || latest.id === receipt.id}
              onClick={() => latest && select(latest)}
            >
              Latest
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
