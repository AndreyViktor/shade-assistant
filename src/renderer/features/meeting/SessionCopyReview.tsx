import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatCopyMarkdown,
  type SessionCopySnapshot,
} from '../../../contracts/meeting/sessionCopy';
import {
  SESSION_IPC_VERSION,
  type SessionRequest,
} from '../../../contracts/ipc/session';

type Props = {
  copy: Extract<SessionCopySnapshot, { phase: 'review' }>;
  busy: boolean;
  error: string;
  command: (request: SessionRequest) => Promise<void>;
};

export function SessionCopyReview({ copy, busy, error, command }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [selection, setSelection] = useState({
    transcript: Boolean(copy.transcript),
    suggestions: Boolean(copy.suggestions),
  });
  const selected = selection.transcript || selection.suggestions;
  const markdown = useMemo(
    () => (selected ? formatCopyMarkdown(copy, selection) : ''),
    [copy, selected, selection],
  );
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <section className="copy-review" aria-labelledby="copy-review-title">
      <h2 ref={heading} tabIndex={-1} id="copy-review-title">
        Revisar cópia
      </h2>
      <p>
        A captura e os envios terminaram. A cópia fica na memória até você
        salvar, descartar, fechar a janela ou iniciar outra sessão.
      </p>
      {copy.incomplete && (
        <p role="status" className="copy-limit">
          Cópia incompleta. O limite de memória foi atingido.
          {copy.range && ` Intervalo das falas incluídas: ${copy.range}.`}
        </p>
      )}
      <fieldset disabled={busy}>
        <legend>Conteúdo do arquivo</legend>
        <label>
          <input
            type="checkbox"
            checked={selection.transcript}
            disabled={!copy.transcript}
            onChange={(event) =>
              setSelection({ ...selection, transcript: event.target.checked })
            }
          />
          Conversa
        </label>
        <label>
          <input
            type="checkbox"
            checked={selection.suggestions}
            disabled={!copy.suggestions}
            onChange={(event) =>
              setSelection({ ...selection, suggestions: event.target.checked })
            }
          />
          Sugestões
        </label>
      </fieldset>
      {selected ? (
        <pre
          className="copy-preview"
          role="region"
          aria-label="Prévia do Markdown"
          tabIndex={0}
        >
          {markdown}
        </pre>
      ) : (
        <p>
          {copy.transcript || copy.suggestions
            ? 'Selecione o conteúdo para ver a prévia.'
            : 'A sessão terminou sem falas finais ou cartões para salvar.'}
        </p>
      )}
      {error && (
        <p role="alert" className="area-error">
          {error}
        </p>
      )}
      <div className="session-actions">
        <button
          className="primary-action"
          disabled={busy || !selected}
          onClick={() => {
            void command({
              version: SESSION_IPC_VERSION,
              action: 'save-copy',
              id: copy.id,
              selection,
            });
          }}
        >
          Salvar Markdown
        </button>
        <button
          disabled={busy}
          onClick={() => {
            void command({
              version: SESSION_IPC_VERSION,
              action: 'discard-copy',
              id: copy.id,
            });
          }}
        >
          Descartar cópia
        </button>
      </div>
    </section>
  );
}
