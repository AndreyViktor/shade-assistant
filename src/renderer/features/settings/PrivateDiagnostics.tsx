import { useState } from 'react';
import type { DiagnosticReport } from '../../../contracts/ipc/diagnostics';

export function PrivateDiagnostics() {
  const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(action: 'preview' | 'export') {
    setBusy(true);
    if (action === 'preview') setReport(null);
    setMessage(
      action === 'preview'
        ? 'Gerando diagnóstico local…'
        : 'Escolha onde salvar…',
    );
    try {
      const result = await window.meetingCopilot.diagnostics(action);
      if (!result.ok || result.action !== action)
        throw new Error('UNAVAILABLE');
      if (result.action === 'preview') {
        setReport(result.report);
        setMessage('Confira a prévia antes de salvar.');
      } else
        setMessage(
          result.saved
            ? 'Diagnóstico salvo neste dispositivo.'
            : 'Exportação cancelada.',
        );
    } catch {
      setMessage('Não foi possível concluir o diagnóstico. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Diagnóstico privado">
      <h3>Diagnóstico privado</h3>
      <p>
        Gere uma prévia local com versões, permissões, ajustes, estado da
        sessão, assinatura e fuses. Ela não inclui falas, áudio, contexto ou
        chaves e não é enviada automaticamente. A verificação de áudio do
        sistema pode ser ambígua. A assinatura do app verifica apenas o
        executável atual; a identidade do helper não comprova sua assinatura.
        Fuses e assinaturas indisponíveis não representam aprovação do pacote.
      </p>
      <button type="button" disabled={busy} onClick={() => void run('preview')}>
        Gerar prévia do diagnóstico
      </button>
      {report && (
        <>
          <pre aria-label="Prévia do diagnóstico">
            {JSON.stringify(report, null, 2)}
          </pre>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run('export')}
          >
            Salvar diagnóstico
          </button>
        </>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
