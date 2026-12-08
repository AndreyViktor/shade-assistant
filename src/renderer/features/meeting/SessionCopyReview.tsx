import { useEffect, useMemo, useRef, useState } from 'react';
import {
  availableCopySections,
  COPY_FORMAT_LABELS,
  COPY_SECTION_KEYS,
  COPY_SECTION_LABELS,
  copyTranscriptRange,
  formatSessionCopy,
  type CopyFormat,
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

const formats = Object.keys(COPY_FORMAT_LABELS) as CopyFormat[];

export function SessionCopyReview({ copy, busy, error, command }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const available = useMemo(() => availableCopySections(copy), [copy]);
  const [selection, setSelection] = useState(available);
  const [format, setFormat] = useState<CopyFormat>('markdown');
  const selected = Object.values(selection).some(Boolean);
  const preview = useMemo(
    () => (selected ? formatSessionCopy(copy, selection, format) : ''),
    [copy, selected, selection, format],
  );
  const range = copy.incomplete && copyTranscriptRange(copy.transcript);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <section className="copy-review" aria-labelledby="copy-review-title">
      <h2 ref={heading} tabIndex={-1} id="copy-review-title">
        Revisar cópia
      </h2>
      <p>
        A captura e os envios terminaram. A prévia fica na memória até você
        salvar, descartar, fechar a janela ou iniciar outra sessão.
      </p>
      {copy.archiveStatus === 'saved' && (
        <p role="status">
          {copy.evaluationArchive
            ? `Arquivo de avaliação salvo em conversas/${copy.id}/sessao.json.`
            : `Transcrição e cartões salvos em conversas/${copy.id}/.`}{' '}
          Descartar a revisão mantém a cópia no disco.
        </p>
      )}
      {copy.archiveStatus === 'failed' && (
        <p role="alert">
          A gravação automática falhou. Use a prévia abaixo para salvar uma
          cópia.
        </p>
      )}
      {copy.incomplete && (
        <p role="status" className="copy-limit">
          Cópia incompleta. O limite de memória foi atingido.
          {range && ` Intervalo das falas incluídas: ${range}.`}
        </p>
      )}
      <fieldset disabled={busy}>
        <legend>Conteúdo do arquivo</legend>
        {COPY_SECTION_KEYS.map((section) => (
          <label key={section}>
            <input
              type="checkbox"
              checked={selection[section]}
              disabled={!available[section]}
              aria-describedby={
                section === 'evidence' && available.evidence
                  ? 'copy-evidence-help'
                  : undefined
              }
              onChange={(event) =>
                setSelection({ ...selection, [section]: event.target.checked })
              }
            />
            {COPY_SECTION_LABELS[section]}
          </label>
        ))}
        {available.evidence && (
          <p id="copy-evidence-help" className="field-help">
            A opção Evidências inclui as fontes dos cartões e resultados
            selecionados. Com esses grupos desmarcados, inclui todas as fontes
            disponíveis.
          </p>
        )}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Formato do arquivo</legend>
        {formats.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name="copy-format"
              checked={format === option}
              onChange={() => setFormat(option)}
            />
            {COPY_FORMAT_LABELS[option]}
          </label>
        ))}
      </fieldset>
      {selected ? (
        <pre
          className="copy-preview"
          role="region"
          aria-label={`Prévia do ${COPY_FORMAT_LABELS[format]}`}
          tabIndex={0}
        >
          {preview}
        </pre>
      ) : (
        <p>
          {Object.values(available).some(Boolean)
            ? 'Selecione o conteúdo para ver a prévia.'
            : 'A sessão terminou sem conteúdo para salvar.'}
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
              format,
              selection,
            });
          }}
        >
          Salvar {COPY_FORMAT_LABELS[format]}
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
