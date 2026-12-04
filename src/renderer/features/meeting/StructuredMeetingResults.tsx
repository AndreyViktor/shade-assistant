import { useState } from 'react';
import {
  MEETING_RESULT_TEXT_LIMIT,
  type MeetingResultItem,
  type MeetingResultKind,
  type MeetingResultReview,
  type MeetingResultsSnapshot,
} from '../../../contracts/meeting/meetingResult';
import { PanelIcon } from '../../ui/PanelIcon';

const headings: Record<MeetingResultKind, string> = {
  topic: 'Tópico atual',
  decision: 'Decisões',
  action: 'Ações',
  question: 'Perguntas abertas',
  risk: 'Riscos',
};

const sourceLabels = { mic: 'Microfone', system: 'Sistema' } as const;

type ReviewControls = {
  busy: boolean;
  onReview: (review: MeetingResultReview) => void;
};

export function StructuredMeetingResults({
  snapshot,
  busy,
  onReview,
}: ReviewControls & {
  snapshot: MeetingResultsSnapshot;
}) {
  return (
    <section
      className="meeting-results"
      aria-label="Resultados estruturados da reunião"
    >
      <h2 className="pane-title">
        <PanelIcon name="listChecks" />
        Resultados ao vivo
      </h2>
      {snapshot.items.length === 0 ? (
        <p>
          Ainda não há fatos ou inferências com evidência suficiente nesta
          sessão.
        </p>
      ) : (
        <div className="meeting-result-groups">
          {(['topic', 'decision', 'action', 'question', 'risk'] as const).map(
            (kind) => {
              const items = snapshot.items.filter((item) => item.kind === kind);
              return items.length > 0 ? (
                <section key={kind} aria-label={headings[kind]}>
                  <h4>{headings[kind]}</h4>
                  <ul>
                    {items.map((item) => (
                      <ResultItem
                        key={`${item.key}:${item.revision}`}
                        item={item}
                        busy={busy}
                        onReview={onReview}
                      />
                    ))}
                  </ul>
                </section>
              ) : null;
            },
          )}
        </div>
      )}
      <details className="result-policy">
        <summary>Como estes resultados mudam?</summary>
        <p>
          Cada proposta cita falas finais da sessão. A revisão fica neste Mac.
          Quando novas falas mudam uma proposta, ela volta para revisão. Pausar
          preserva a lista. Desativar as sugestões limpa os resultados. Se você
          escolheu preparar uma cópia, pode revisar e salvar os resultados que
          ainda estiverem na lista ao parar. Salvar resultados exige exportação
          manual.
        </p>
      </details>
    </section>
  );
}

const reviewLabels = {
  pending: 'A revisar',
  confirmed: 'Confirmado por você',
  corrected: 'Corrigido por você',
};

function ResultItem({
  item,
  busy,
  onReview,
}: ReviewControls & { item: MeetingResultItem }) {
  const displayedText = item.correctedText ?? item.text;
  const [draft, setDraft] = useState<string | null>(null);
  const target = { key: item.key, revision: item.revision };
  return (
    <li>
      <article className="meeting-result-item" aria-label={displayedText}>
        <p>{displayedText}</p>
        {item.kind !== 'topic' && (
          <p className="result-review-status">
            {reviewLabels[item.reviewStatus]}
          </p>
        )}
        {item.reviewStatus === 'corrected' && (
          <p>Proposta original: {item.text}</p>
        )}
        <p className={`result-grounding result-grounding-${item.groundedIn}`}>
          {item.groundedIn === 'meeting'
            ? 'Fato da reunião'
            : item.reviewStatus === 'pending'
              ? 'Inferência a confirmar'
              : 'Inferência'}
        </p>
        <details>
          <summary>
            {item.evidence.length === 1
              ? '1 fala de suporte'
              : `${item.evidence.length} falas de suporte`}
          </summary>
          <ul className="result-evidence">
            {item.evidence.map((evidence) => (
              <li key={`${evidence.source}:${evidence.segmentId}`}>
                <p>
                  {sourceLabels[evidence.source]} ·{' '}
                  <time>{formatTime(evidence.startMs)}</time>–
                  <time>{formatTime(evidence.endMs)}</time>
                </p>
                <blockquote>
                  {evidence.text}
                  {evidence.truncated ? '…' : ''}
                </blockquote>
              </li>
            ))}
          </ul>
        </details>
        {item.kind !== 'topic' &&
          (draft === null ? (
            <div className="result-review-actions">
              {item.reviewStatus === 'pending' && (
                <button
                  disabled={busy}
                  onClick={() => onReview({ ...target, operation: 'confirm' })}
                >
                  Confirmar
                </button>
              )}
              <button disabled={busy} onClick={() => setDraft(displayedText)}>
                Corrigir
              </button>
              <button
                disabled={busy}
                onClick={() => onReview({ ...target, operation: 'dismiss' })}
              >
                Descartar
              </button>
            </div>
          ) : (
            <form
              className="result-correction"
              onSubmit={(event) => {
                event.preventDefault();
                const text = draft.trim();
                if (!busy && text && text !== displayedText)
                  onReview({ ...target, operation: 'correct', text });
              }}
            >
              <label>
                Correção do resultado
                <textarea
                  autoFocus
                  rows={3}
                  maxLength={MEETING_RESULT_TEXT_LIMIT}
                  value={draft}
                  disabled={busy}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </label>
              <div className="result-review-actions">
                <button
                  className="primary-action"
                  type="submit"
                  disabled={
                    busy || !draft.trim() || draft.trim() === displayedText
                  }
                >
                  Aplicar correção
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDraft(null)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          ))}
      </article>
    </li>
  );
}

function formatTime(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
