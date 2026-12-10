import { useState } from 'react';
import { SuggestionCards } from '../suggestions/SuggestionCards';
import type { DemoSnapshot } from '../../../contracts/meeting/demo';

const defaultNames = { 'person-1': 'Pessoa 1', 'person-2': 'Pessoa 2' };

export function DemoPreview({
  demo,
  paused,
  busy,
  onDismiss,
}: {
  demo: DemoSnapshot;
  paused: boolean;
  busy: boolean;
  onDismiss: (id: string) => void;
}) {
  const [names, setNames] = useState({ 'person-1': '', 'person-2': '' });
  const speaker = demo.transcript?.speaker;
  const speakerLabel =
    speaker === 'overlap'
      ? 'Vozes sobrepostas'
      : speaker
        ? names[speaker].trim() || defaultNames[speaker]
        : 'Sistema';
  return (
    <section
      className="demo-preview"
      aria-label="Roteiro DEMO"
      aria-live="polite"
    >
      <h3>Transcrição simulada</h3>
      {demo.transcript ? (
        <>
          <p>
            Fonte simulada:{' '}
            {demo.transcript.source === 'mic' ? 'microfone' : 'sistema'} ·{' '}
            {demo.transcript.locale} · fala {demo.transcript.sequence}
          </p>
          <p>
            {demo.transcript.source === 'system' && (
              <>
                <strong>{speakerLabel}</strong>
                {' · '}
              </>
            )}
            <span>{demo.transcript.text}</span>
          </p>
        </>
      ) : (
        <p>Aguardando fala simulada…</p>
      )}
      <details aria-live="off">
        <summary>Nomes dos oradores nesta demo</summary>
        <p>
          Os nomes valem até a demo encerrar. Apague um nome para restaurar o
          rótulo original.
        </p>
        {(['person-1', 'person-2'] as const).map((person) => (
          <label key={person}>
            Nome da {defaultNames[person]}
            <input
              type="text"
              autoComplete="off"
              maxLength={80}
              value={names[person]}
              onChange={(event) => {
                const name = event.currentTarget.value;
                setNames((current) => ({ ...current, [person]: name }));
              }}
            />
          </label>
        ))}
      </details>
      <SuggestionCards
        suggestions={demo.suggestions}
        busy={busy}
        onDismiss={onDismiss}
      />
      {paused && <p>Roteiro pausado. Retomar continua da próxima etapa.</p>}
      {demo.completed && (
        <p>Roteiro concluído. Use Parar e Iniciar DEMO para repetir.</p>
      )}
    </section>
  );
}
