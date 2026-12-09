import { fireEvent, render, screen, within, act } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { VisualReview } from './VisualReview';
import { VisualReviewControl } from './VisualReviewControl';

const source = () =>
  new Uint8ClampedArray([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255, 255, 0,
    255, 255, 0, 255, 255, 255,
  ]);

function canvas() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        createImageData: (width: number, height: number) => ({
          data: new Uint8ClampedArray(width * height * 4),
        }),
        putImageData: () => {},
      }) as unknown as CanvasRenderingContext2D,
  );
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('reviews a crop and redaction using keyboard-accessible fields and returns only reviewed pixels', () => {
  canvas();
  const pixels = source();
  const reviewed = vi.fn();
  render(
    <VisualReview
      image={{ width: 3, height: 2, pixels }}
      onCancel={() => {}}
      onReviewed={reviewed}
    />,
  );
  const crop = within(screen.getByRole('group', { name: 'Recorte' }));
  fireEvent.change(crop.getByLabelText('Esquerda'), { target: { value: '1' } });
  fireEvent.change(crop.getByLabelText('Largura'), { target: { value: '2' } });
  const hidden = within(screen.getByRole('group', { name: 'Área a ocultar' }));
  fireEvent.change(hidden.getByLabelText('Esquerda'), {
    target: { value: '1' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar ocultação' }));
  expect(
    screen.getByRole('button', { name: 'Remover ocultação 1' }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Concluir revisão' }));
  expect(reviewed).toHaveBeenCalledOnce();
  expect(reviewed.mock.calls[0]?.[0]).toEqual({
    width: 2,
    height: 2,
    pixels: new Uint8ClampedArray([
      0, 0, 0, 255, 0, 0, 255, 255, 255, 0, 255, 255, 0, 255, 255, 255,
    ]),
  });
  expect(pixels).toEqual(source());
});

it('rejects invalid coordinates and lets the user cancel', () => {
  canvas();
  const cancel = vi.fn();
  const reviewed = vi.fn();
  render(
    <VisualReview
      image={{ width: 3, height: 2, pixels: source() }}
      onCancel={cancel}
      onReviewed={reviewed}
    />,
  );
  fireEvent.change(
    within(screen.getByRole('group', { name: 'Recorte' })).getByLabelText(
      'Largura',
    ),
    { target: { value: '4' } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Concluir revisão' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Confira o recorte');
  expect(reviewed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar revisão' }));
  expect(cancel).toHaveBeenCalledOnce();
});

it('erases a capture that arrives after session invalidation', async () => {
  let invalidate = () => {};
  let finish: (value: unknown) => void = () => {};
  const pixels = new Uint8Array(source());
  const visualReview = vi.fn(({ action }: { action: string }) =>
    action === 'list'
      ? Promise.resolve({
          version: 1,
          ok: true,
          kind: 'windows',
          windows: [{ token: 'synthetic', label: 'Janela sintética' }],
        })
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  vi.stubGlobal('meetingCopilot', {
    visualReview,
    onVisualInvalidated: (callback: () => void) => {
      invalidate = callback;
      return () => {};
    },
  });
  render(<VisualReviewControl running />);
  fireEvent.click(screen.getByRole('button', { name: 'Revisar captura' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Janela sintética' }),
  );
  act(() => invalidate());
  await act(async () => {
    finish({
      version: 1,
      ok: true,
      kind: 'image',
      width: 3,
      height: 2,
      pixels,
    });
    await Promise.resolve();
  });
  expect([...pixels].every((byte) => byte === 0)).toBe(true);
  expect(
    screen.queryByRole('img', { name: 'Imagem original da janela' }),
  ).not.toBeInTheDocument();
});
