import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PrivateDiagnostics } from './PrivateDiagnostics';

afterEach(() => vi.unstubAllGlobals());

it('requires a successful preview before offering save and reports cancellation', async () => {
  const diagnostics = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      action: 'preview',
      report: { version: 1 },
    })
    .mockResolvedValueOnce({ ok: true, action: 'export', saved: false });
  vi.stubGlobal('meetingCopilot', { diagnostics });
  render(<PrivateDiagnostics />);
  expect(
    screen.queryByRole('button', { name: 'Salvar diagnóstico' }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Gerar prévia do diagnóstico' }),
  );
  expect(
    await screen.findByLabelText('Prévia do diagnóstico'),
  ).toHaveTextContent('"version": 1');
  fireEvent.click(screen.getByRole('button', { name: 'Salvar diagnóstico' }));
  expect(await screen.findByText('Exportação cancelada.')).toBeVisible();
  expect(diagnostics.mock.calls).toEqual([['preview'], ['export']]);
});
