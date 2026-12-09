import { useEffect, useRef, useState } from 'react';
import {
  reviewPixels,
  type PixelRect,
} from '../../../contracts/meeting/reviewPixels';

type ImagePixels = { width: number; height: number; pixels: Uint8ClampedArray };

/** The caller owns and clears the source pixels. */
export function VisualReview({
  image,
  onCancel,
  onReviewed,
}: {
  image: ImagePixels;
  onCancel: () => void;
  onReviewed: (image: ImagePixels) => void;
}) {
  const [crop, setCrop] = useState<PixelRect>({
    x: 0,
    y: 0,
    width: image.width,
    height: image.height,
  });
  const [redaction, setRedaction] = useState<PixelRect>({
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  const [redactions, setRedactions] = useState<PixelRect[]>([]);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const original = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    heading.current?.focus();
    const canvas = original.current;
    const context = canvas?.getContext('2d');
    if (canvas && context) {
      canvas.width = image.width;
      canvas.height = image.height;
      paint(context, image.pixels, image.width, image.height);
    }
    return () => {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [image]);

  useEffect(() => {
    const canvas = preview.current;
    if (!canvas) return;
    // Clear the previous preview even when the new selection is invalid.
    canvas.width = 0;
    canvas.height = 0;
    let pixels: Uint8ClampedArray | undefined;
    try {
      pixels = reviewPixels(
        image.pixels,
        image.width,
        image.height,
        crop,
        redactions,
      );
      canvas.width = crop.width;
      canvas.height = crop.height;
      const context = canvas.getContext('2d');
      if (context) paint(context, pixels, crop.width, crop.height);
    } catch {
      // The form displays invalid coordinates without exposing a stale preview.
    } finally {
      pixels?.fill(0);
    }
    return () => {
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [image, crop, redactions]);

  function addRedaction() {
    try {
      const checked = reviewPixels(
        image.pixels,
        image.width,
        image.height,
        crop,
        [...redactions, redaction],
      );
      checked.fill(0);
      setRedactions((current) => [...current, redaction]);
      setError('');
    } catch {
      setError('Confira o recorte e os limites da área a ocultar.');
    }
  }

  function finish() {
    try {
      const pixels = reviewPixels(
        image.pixels,
        image.width,
        image.height,
        crop,
        redactions,
      );
      setError('');
      onReviewed({ width: crop.width, height: crop.height, pixels });
    } catch {
      setError('Confira o recorte e as áreas ocultas.');
    }
  }

  return (
    <section aria-label="Revisar captura" className="visual-review">
      <h2 ref={heading} tabIndex={-1}>
        Revisar captura
      </h2>
      <p>
        Imagem local em memória. Coordenadas em pixels, medidas a partir do
        canto superior esquerdo. Nenhuma imagem será enviada nesta versão.
      </p>
      <p>
        Original: {image.width} × {image.height} pixels
      </p>
      <canvas
        ref={original}
        aria-label="Imagem original da janela"
        role="img"
      />
      <RectFields legend="Recorte" value={crop} onChange={setCrop} />
      <RectFields
        legend="Área a ocultar"
        value={redaction}
        onChange={setRedaction}
      />
      <button
        type="button"
        onClick={addRedaction}
        disabled={redactions.length >= 100}
      >
        Adicionar ocultação
      </button>
      <ul aria-label="Áreas ocultas">
        {redactions.map((rect, index) => (
          <li key={index}>
            Área {index + 1}: x {rect.x}, y {rect.y}, largura {rect.width},
            altura {rect.height}{' '}
            <button
              type="button"
              onClick={() =>
                setRedactions((current) =>
                  current.filter((_, i) => i !== index),
                )
              }
              aria-label={`Remover ocultação ${index + 1}`}
            >
              Remover
            </button>
          </li>
        ))}
      </ul>
      <h3>Prévia após revisão</h3>
      <canvas
        ref={preview}
        aria-label="Prévia recortada e com ocultações"
        role="img"
      />
      {error && <p role="alert">{error}</p>}
      <div className="session-actions">
        <button type="button" onClick={onCancel}>
          Cancelar revisão
        </button>
        <button type="button" onClick={finish}>
          Concluir revisão
        </button>
      </div>
    </section>
  );
}

function RectFields({
  legend,
  value,
  onChange,
}: {
  legend: string;
  value: PixelRect;
  onChange: (value: PixelRect) => void;
}) {
  const labels = {
    x: 'Esquerda',
    y: 'Topo',
    width: 'Largura',
    height: 'Altura',
  } as const;
  return (
    <fieldset>
      <legend>{legend}</legend>
      {(Object.keys(labels) as (keyof PixelRect)[]).map((key) => (
        <label key={key}>
          {labels[key]}
          <input
            type="number"
            step="1"
            min={key === 'width' || key === 'height' ? 1 : 0}
            value={Number.isNaN(value[key]) ? '' : value[key]}
            onChange={(event) =>
              onChange({ ...value, [key]: event.currentTarget.valueAsNumber })
            }
          />
        </label>
      ))}
    </fieldset>
  );
}

function paint(
  context: CanvasRenderingContext2D,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
) {
  const data = context.createImageData(width, height);
  data.data.set(pixels);
  context.putImageData(data, 0, 0);
  data.data.fill(0);
}
