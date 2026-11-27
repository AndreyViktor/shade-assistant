import { emptySuggestionSession } from '../../../contracts/meeting/suggestionSession';
import type { LocalTranscriptSnapshot } from '../../../contracts/meeting/localTranscript';
import { useEffect, useRef, useState } from 'react';
import type { SessionRequest } from '../../../contracts/ipc/session';
import { SESSION_IPC_VERSION } from '../../../contracts/ipc/session';
import type { SessionSnapshot } from '../../../contracts/meeting/session';
import {
  COPY_FORMAT_LABELS,
  type SessionCopySnapshot,
} from '../../../contracts/meeting/sessionCopy';
import { emptyDemo } from '../../../contracts/meeting/demo';
import type { Preferences } from '../../../contracts/settings/preferences';
import type { IpcErrorCode } from '../../../contracts/ipc/appStatus';
import { emptyMeetingResults } from '../../../contracts/meeting/meetingResult';

export function useMeetingSession() {
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [suggestions, setSuggestions] = useState(emptySuggestionSession);
  const [results, setResults] = useState(emptyMeetingResults);
  const [reviewError, setReviewError] = useState('');
  const [copy, setCopy] = useState<SessionCopySnapshot>();
  const [copyNotice, setCopyNotice] = useState('');
  const [demo, setDemo] = useState(emptyDemo);
  const [local, setLocal] = useState<LocalTranscriptSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const mounted = useRef(false);
  const pending = useRef(false);
  const revision = useRef(0);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    const initialRevision = revision.current;
    async function load() {
      const [result, settings] = await Promise.all([
        Promise.resolve()
          .then(() =>
            window.meetingCopilot.session({
              version: SESSION_IPC_VERSION,
              action: 'read',
            }),
          )
          .catch(() => null),
        Promise.resolve()
          .then(() => window.meetingCopilot.getSettings())
          .catch(() => null),
      ]);
      if (!active || revision.current !== initialRevision) return;
      if (settings?.ok) setPreferences(settings.settings.preferences);
      if (result?.ok) {
        setSession(result.session);
        setDemo(result.demo);
        setLocal(result.local);
        setSuggestions(result.suggestions);
        setResults(result.results);
        setCopy(result.copy);
      } else setError('Não foi possível verificar a sessão. Reabra o app.');
    }
    void load();
    return () => {
      active = false;
      mounted.current = false;
    };
  }, []);

  async function command(request: SessionRequest) {
    if (pending.current) return;
    pending.current = true;
    revision.current += 1;
    setBusy(true);
    setError('');
    setReviewError('');
    setCopyNotice('');
    try {
      const result = await window.meetingCopilot.session(request);
      if (!mounted.current) return;
      if (result.ok) {
        setSession(result.session);
        setDemo(result.demo);
        setLocal(result.local);
        setSuggestions(result.suggestions);
        setResults(result.results);
        setCopy(result.copy);
        if (request.action === 'save-copy') {
          setCopyNotice(
            result.copy
              ? 'Salvamento cancelado. A prévia continua disponível.'
              : `Arquivo salvo em ${COPY_FORMAT_LABELS[request.format]}.`,
          );
        }
        if (request.action === 'discard-copy')
          setCopyNotice('Cópia descartada.');
      } else {
        setDemo(emptyDemo());
        setLocal(null);
        setSuggestions(emptySuggestionSession());
        setResults(emptyMeetingResults());
        try {
          const current = await window.meetingCopilot.session({
            version: SESSION_IPC_VERSION,
            action: 'read',
          });
          if (!mounted.current) return;
          if (current.ok) {
            setSession(current.session);
            setLocal(current.local);
            setSuggestions(current.suggestions);
            setResults(current.results);
            setCopy(current.copy);
          }
        } catch {
          // Keep the last confirmed session state if a refresh also fails.
        }
        if (request.action === 'review-result') {
          setReviewError(
            'Não foi possível aplicar a revisão. Confira os resultados atuais.',
          );
        } else {
          setError(
            request.action === 'save-copy' && result.code === 'UNAVAILABLE'
              ? 'Não foi possível gravar o arquivo. Confira o destino e tente novamente.'
              : sessionErrorMessage(result.code),
          );
        }
      }
    } catch {
      if (mounted.current) {
        setSession(null);
        setCopy(undefined);
        setDemo(emptyDemo());
        setLocal(null);
        setSuggestions(emptySuggestionSession());
        setResults(emptyMeetingResults());
        setError(
          'Não foi possível confirmar a ação. Use Parar ou reabra o app.',
        );
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const polling = session !== null && shouldPoll(session, demo);
  useEffect(() => {
    if (!polling || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const currentRevision = revision.current;
    async function poll() {
      try {
        const result = await window.meetingCopilot.session({
          version: SESSION_IPC_VERSION,
          action: 'read',
        });
        if (!active || revision.current !== currentRevision) return;
        if (!result.ok) throw new Error('Unavailable');
        setSession(result.session);
        setDemo(result.demo);
        setLocal(result.local);
        setSuggestions(result.suggestions);
        setResults(result.results);
        setCopy(result.copy);
        if (shouldPoll(result.session, result.demo))
          timer = setTimeout(() => {
            void poll();
          }, 500);
      } catch {
        if (!active || revision.current !== currentRevision) return;
        setSession(null);
        setCopy(undefined);
        setDemo(emptyDemo());
        setLocal(null);
        setSuggestions(emptySuggestionSession());
        setResults(emptyMeetingResults());
        setError(
          'Não foi possível atualizar a sessão. Use Parar ou reabra o app.',
        );
      }
    }
    timer = setTimeout(() => {
      void poll();
    }, 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [polling, busy]);

  return {
    session,
    demo,
    local,
    suggestions,
    results,
    reviewError,
    copy,
    copyNotice,
    busy,
    error,
    preferences,
    command,
  };
}

function sessionErrorMessage(code: IpcErrorCode): string {
  switch (code) {
    case 'CAPTURE_CONSENT_REQUIRED':
      return 'Confirme a autorização de captura antes de iniciar.';
    case 'REMOTE_STT_DEFERRED':
      return 'OPENAI STT está adiado e indisponível nesta versão.';
    case 'CAPTURE_PERMISSION_REQUIRED':
      return 'O macOS não concedeu a permissão de captura. Para áudio do sistema em desenvolvimento (`npm run dev`), habilite o Terminal que iniciou o app em Ajustes do Sistema › Privacidade e Segurança › Gravação de Tela e Áudio do Sistema; depois feche e reabra o Terminal e o Meeting Copilot.';
    case 'TRANSCRIPTION_ASSETS_UNAVAILABLE':
      return 'Assets do idioma Apple não estão disponíveis. Prepare o idioma e tente novamente.';
    case 'TRANSCRIPTION_LOCALE_UNSUPPORTED':
      return 'Este idioma ainda não é compatível com Apple Local neste Mac.';
    case 'TRANSCRIPTION_UNAVAILABLE':
      return 'Apple Local requer macOS e o helper Meeting Copilot disponível.';
    case 'TRANSCRIPTION_START_FAILED':
      return 'A captura Apple Local não iniciou. Confira permissões e tente novamente.';
    case 'INVALID_REQUEST':
      return 'A seleção da sessão é inválida ou há outra sessão em andamento.';
    default:
      return 'Não foi possível confirmar a ação. Use Parar ou reabra o app.';
  }
}

function shouldPoll(
  session: SessionSnapshot,
  demo: ReturnType<typeof emptyDemo>,
): boolean {
  if (session.mode === 'apple-local')
    return session.phase === 'running' || session.phase === 'paused';
  return (
    (session.phase === 'running' && !demo.completed) ||
    ((session.phase === 'running' || session.phase === 'paused') &&
      demo.suggestions.length > 0)
  );
}
