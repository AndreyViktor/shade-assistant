import { defaultPreferences } from '../../../contracts/settings/preferences';
import { emptyDemo } from '../../../contracts/meeting/demo';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionControls as Controls } from './SessionControls';
import { useMeetingSession } from './useMeetingSession';
import type { Preferences } from '../../../contracts/settings/preferences';
import { emptySuggestionFeedback } from '../../../contracts/meeting/suggestionFeedback';

function SessionControls({
  savedPreferences,
}: {
  savedPreferences?: Preferences;
}) {
  return (
    <Controls
      meeting={useMeetingSession()}
      savedPreferences={savedPreferences}
    />
  );
}
const consent = { capture: false, context: false, remoteAudio: false };
const reply = (phase: string) => ({
  version: 15,
  ok: true,
  demo: emptyDemo(),
  local: null,
  suggestions: {
    items: [],
    remainingRequests: 0,
    status: 'disabled',
    diagnostics: null,
    feedback: emptySuggestionFeedback(),
  },
  results: { items: [] },
  session: { mode: 'demo', phase, consent },
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('session controls', () => {
  it('passes visual consent from the dialog and revokes it during the session', async () => {
    const idle = reply('idle');
    const active = {
      ...reply('running'),
      session: {
        phase: 'running',
        mode: 'apple-local',
        consent: { capture: true, context: false, remoteAudio: false },
        visualShortcut: true,
      },
    };
    const session = vi.fn().mockResolvedValue(idle);
    vi.stubGlobal('meetingCopilot', { session });
    render(<SessionControls />);
    await screen.findByText('Pronta para iniciar');
    fireEvent.click(
      screen.getByRole('button', { name: 'Iniciar transcrição local' }),
    );
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: /Autorizar análise visual por atalho/,
      }),
    );
    session.mockResolvedValue(active);
    fireEvent.click(
      screen.getByRole('button', { name: 'Iniciar transcrição' }),
    );
    const revoke = await screen.findByRole('button', {
      name: 'Revogar autorização visual',
    });
    expect(session).toHaveBeenLastCalledWith({
      version: 15,
      action: 'start',
      options: {
        mode: 'apple-local',
        consent: { capture: true, context: false, remoteAudio: false },
        visualShortcut: true,
        prepareCopy: true,
        locale: 'pt-BR',
        sources: ['mic', 'system'],
      },
    });
    expect(screen.getByText(/atalho indisponível enquanto/)).toBeVisible();
    const revoked = {
      ...active,
      session: { ...active.session, visualShortcut: undefined },
    };
    session.mockResolvedValue(revoked);
    fireEvent.click(revoke);
    await waitFor(() =>
      expect(session).toHaveBeenLastCalledWith({
        version: 15,
        action: 'revoke-visual-shortcut',
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Revogar autorização visual' }),
      ).not.toBeInTheDocument(),
    );
  });
  it('shows consent at start, then sends local source and locale settings', async () => {
    const session = vi.fn().mockResolvedValue(reply('idle'));
    vi.stubGlobal('meetingCopilot', { session });
    render(
      <SessionControls
        savedPreferences={{
          ...defaultPreferences('darwin'),
          language: 'en-US',
          audioSource: 'mic',
        }}
      />,
    );
    await screen.findByText('Pronta para iniciar');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Idioma')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Fonte de áudio')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Iniciar transcrição local' }),
    );
    expect(screen.getByRole('alertdialog')).toHaveTextContent('microfone');
    expect(session).toHaveBeenCalledTimes(1);
    session.mockResolvedValue({
      version: 15,
      ok: true,
      demo: emptyDemo(),
      local: null,
      suggestions: {
        items: [],
        remainingRequests: 0,
        status: 'disabled',
        diagnostics: null,
        feedback: emptySuggestionFeedback(),
      },
      session: {
        phase: 'running',
        mode: 'apple-local',
        consent: { capture: true, context: false, remoteAudio: false },
      },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Iniciar transcrição' }),
    );
    await screen.findByText('Em andamento');
    expect(session).toHaveBeenLastCalledWith({
      version: 15,
      action: 'start',
      options: {
        mode: 'apple-local',
        prepareCopy: true,
        consent: { capture: true, context: false, remoteAudio: false },
        locale: 'en-US',
        sources: ['mic'],
      },
    });
    expect(screen.getByText(/áudio é processado neste Mac/)).toBeVisible();
    expect(
      screen.queryByRole('region', { name: 'Roteiro DEMO' }),
    ).not.toBeInTheDocument();
  });
  it('does not confirm optimistic state or duplicate pending commands and keeps stop for recovery', async () => {
    const session = vi.fn().mockResolvedValue({
      ...reply('running'),
      session: { ...reply('running').session, mode: 'apple-local' },
    });
    vi.stubGlobal('meetingCopilot', { session });
    render(<SessionControls />);
    await screen.findByText('Em andamento');
    session.mockResolvedValue({ version: 15, ok: false, code: 'TIMEOUT' });
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    await screen.findByRole('alert');
    expect(session).toHaveBeenCalledTimes(3);
    expect(screen.getByText('Em andamento')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Iniciar transcrição local' }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Parar' })).toBeEnabled(),
    );
  });
  it('redacts transport failures on read', async () => {
    vi.stubGlobal('meetingCopilot', {
      session: vi.fn().mockRejectedValue(new Error('private')),
    });
    render(<SessionControls />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Falha na transcrição. Consulte Preferências.',
    );
    expect(
      screen.getByText(/Não foi possível verificar a captura/),
    ).toBeVisible();
    expect(screen.queryByText(/Captura inativa/)).not.toBeInTheDocument();
    expect(screen.queryByText('private')).not.toBeInTheDocument();
  });
});

it('requires an explicit text/cost opt-in and valid model/budget before sending authorization', async () => {
  const session = vi.fn().mockResolvedValue(reply('idle'));
  vi.stubGlobal('meetingCopilot', {
    session,
    getSettings: vi.fn().mockResolvedValue({
      ok: true,
      settings: {
        credential: 'stored',
        preferences: {
          ...defaultPreferences('darwin'),
          suggestionModel: 'gpt-5.4',
        },
      },
    }),
  });
  render(<SessionControls />);
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Iniciar transcrição local' }),
    ).toBeEnabled(),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Iniciar transcrição local' }),
  );
  const checkbox = screen.getByRole('checkbox', {
    name: /Adicionar sugestões de IA/,
  });
  expect(checkbox).not.toBeChecked();
  fireEvent.click(checkbox);
  expect(
    screen.getByText(/trechos finais, um resumo e os resultados atuais/),
  ).toBeVisible();
  expect(screen.getByText(/sugestões e os resultados ao vivo/)).toBeVisible();
  const confirm = screen.getByRole('button', { name: 'Iniciar com sugestões' });
  expect(confirm).toBeDisabled();
  expect(
    screen.queryByRole('combobox', { name: 'Modelo para as sugestões' }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '0' } });
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1' } });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(screen.getByRole('radio', { name: /Status/ }));
  expect(session).not.toHaveBeenCalledWith(
    expect.objectContaining({ action: 'start' }),
  );
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(session).toHaveBeenLastCalledWith({
      version: 15,
      action: 'start',
      options: {
        mode: 'apple-local',
        prepareCopy: true,
        locale: 'pt-BR',
        sources: ['mic', 'system'],
        consent: { capture: true, context: true, remoteAudio: false },
        suggestions: {
          model: 'gpt-5.4',
          maxRequests: 1,
          meetingProfile: 'status',
        },
      },
    }),
  );
});

it('renders real-session cards separately from DEMO and exposes revocation', async () => {
  const session = vi.fn().mockResolvedValue({
    ...reply('running'),
    session: {
      phase: 'running',
      mode: 'apple-local',
      consent: { capture: true, context: true, remoteAudio: false },
    },
    suggestions: {
      diagnostics: {
        model: 'synthetic-model',
        maxRequests: 1,
        activity: 'waiting-trigger',
        lastTrigger: 'question',
        lastAttempt: null,
      },
      status: 'exhausted',
      remainingRequests: 0,
      feedback: emptySuggestionFeedback(),
      items: [
        {
          id: 'suggestion-1',
          category: 'question',
          title: 'Prazo sintético',
          body: 'Confirme o prazo fictício.',
          groundedIn: 'inference',
          expiresAt: null,
        },
      ],
    },
  });
  vi.stubGlobal('meetingCopilot', { session });
  render(<SessionControls />);
  const cards = await screen.findByRole('region', {
    name: 'Sugestões da reunião',
  });
  expect(cards).toHaveTextContent('Prazo sintético');
  expect(cards).not.toHaveTextContent('DEMO');
  expect(screen.getByText(/Limite atingido/)).toBeVisible();
  const useful = screen.getByRole('button', {
    name: 'Útil: Prazo sintético',
  });
  useful.focus();
  expect(useful).toHaveFocus();
  fireEvent.click(useful);
  await waitFor(() =>
    expect(session).toHaveBeenLastCalledWith({
      version: 15,
      action: 'rate-suggestion',
      id: 'suggestion-1',
      feedback: 'useful',
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Desativar sugestões' }));
  await waitFor(() =>
    expect(session).toHaveBeenLastCalledWith({
      version: 15,
      action: 'revoke-suggestions',
    }),
  );
});

it('loads the persisted source on startup and still requires capture confirmation', async () => {
  const session = vi.fn().mockResolvedValue(reply('idle'));
  vi.stubGlobal('meetingCopilot', {
    session,
    getSettings: vi.fn().mockResolvedValue({
      ok: true,
      settings: {
        credential: 'missing',
        preferences: { ...defaultPreferences('darwin'), audioSource: 'system' },
      },
    }),
  });
  render(<SessionControls />);
  await screen.findByText('Pronta para iniciar');
  expect(session).toHaveBeenCalledExactlyOnceWith({
    version: 15,
    action: 'read',
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Iniciar transcrição local' }),
  );
  expect(screen.getByRole('alertdialog')).toHaveTextContent('áudio do sistema');
  expect(screen.getByRole('alertdialog')).not.toHaveTextContent('microfone e');
  expect(session).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar transcrição' }));
  await waitFor(() =>
    expect(session).toHaveBeenLastCalledWith({
      version: 15,
      action: 'start',
      options: {
        mode: 'apple-local',
        prepareCopy: true,
        sources: ['system'],
        locale: 'pt-BR',
        consent: { capture: true, context: false, remoteAudio: false },
      },
    }),
  );
});
