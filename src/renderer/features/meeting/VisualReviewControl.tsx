import { useEffect, useRef, useState } from 'react';
import { VisualReview } from './VisualReview';

type ImagePixels = { width: number; height: number; pixels: Uint8ClampedArray };
type Choice = { token: string; label: string };

export function VisualReviewControl({ running }: { running: boolean }) {
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [image, setImage] = useState<ImagePixels>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const epoch = useRef(0);
  const currentImage = useRef<ImagePixels | undefined>(undefined);
  const mounted = useRef(false);
  const selectionHeading = useRef<HTMLHeadingElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);

  function clear() {
    epoch.current += 1;
    currentImage.current?.pixels.fill(0);
    currentImage.current = undefined;
    setImage(undefined);
    setChoices(null);
    setBusy(false);
  }

  useEffect(() => {
    mounted.current = true;
    const unsubscribe =
      window.meetingCopilot?.onVisualInvalidated?.(() => {
        clear();
        setMessage('Revisão descartada porque a sessão mudou.');
      }) ?? (() => {});
    return () => {
      mounted.current = false;
      epoch.current += 1;
      currentImage.current?.pixels.fill(0);
      currentImage.current = undefined;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (choices && !busy) selectionHeading.current?.focus();
  }, [choices, busy]);

  async function list() {
    clear();
    setMessage('');
    setBusy(true);
    const generation = epoch.current;
    const result = await window.meetingCopilot.visualReview({
      version: 1,
      action: 'list',
    });
    if (!mounted.current || generation !== epoch.current) return;
    setBusy(false);
    if (result.ok && result.kind === 'windows') {
      setChoices(result.windows);
      if (!result.windows.length)
        setMessage('Nenhuma janela externa elegível está disponível.');
    } else
      setMessage(
        !result.ok && result.code === 'CAPTURE_PERMISSION_REQUIRED'
          ? 'Conceda a permissão de gravação de tela nos Ajustes do Sistema e tente novamente.'
          : 'Não foi possível listar as janelas. Tente novamente.',
      );
  }

  async function capture(token: string) {
    const generation = epoch.current;
    setBusy(true);
    setMessage('');
    const result = await window.meetingCopilot.visualReview({
      version: 1,
      action: 'capture',
      token,
    });
    if (!mounted.current || generation !== epoch.current) {
      if (result.ok && result.kind === 'image') result.pixels.fill(0);
      return;
    }
    setBusy(false);
    setChoices(null);
    if (result.ok && result.kind === 'image') {
      const pixels = new Uint8ClampedArray(
        result.pixels.buffer,
        result.pixels.byteOffset,
        result.pixels.byteLength,
      );
      const next = { width: result.width, height: result.height, pixels };
      currentImage.current = next;
      setImage(next);
    } else
      setMessage(
        'Não foi possível capturar a janela. Ela pode ter sido fechada ou a permissão alterada.',
      );
  }

  function cancel() {
    clear();
    setMessage('Revisão cancelada. Nenhuma imagem foi enviada.');
    requestAnimationFrame(() => {
      if (document.hasFocus()) reviewButton.current?.focus();
    });
    void window.meetingCopilot.visualReview({ version: 1, action: 'cancel' });
  }

  return (
    <section className="workspace-tools" aria-label="Captura visual">
      {!choices && !image && (
        <button
          ref={reviewButton}
          type="button"
          disabled={!running || busy}
          onClick={() => void list()}
        >
          Revisar captura
        </button>
      )}
      {busy && (
        <p role="status">
          Preparando captura…{' '}
          <button type="button" onClick={cancel}>
            Cancelar captura
          </button>
        </p>
      )}
      {choices && !busy && (
        <div>
          <h2 ref={selectionHeading} tabIndex={-1}>
            Escolha uma janela
          </h2>
          <p>Somente janelas externas visíveis são listadas.</p>
          <ul>
            {choices.map((choice) => (
              <li key={choice.token}>
                <button
                  type="button"
                  onClick={() => void capture(choice.token)}
                >
                  {choice.label}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={cancel}>
            Cancelar seleção
          </button>
        </div>
      )}
      {image && (
        <VisualReview
          image={image}
          onCancel={cancel}
          onReviewed={(reviewed) => {
            reviewed.pixels.fill(0);
            clear();
            setMessage(
              'Revisão concluída e descartada. A análise visual ainda não está disponível; nenhuma imagem foi enviada.',
            );
          }}
        />
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
