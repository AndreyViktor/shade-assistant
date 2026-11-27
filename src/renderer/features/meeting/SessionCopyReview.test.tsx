import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SESSION_IPC_VERSION } from '../../../contracts/ipc/session';
import type { MeetingResultItem } from '../../../contracts/meeting/meetingResult';
import { SessionCopyReview } from './SessionCopyReview';

it('can export just the evidence, or restrict it to the selected types of result', () => {
  const makeResult = (
    kind: MeetingResultItem['kind'],
    text: string,
  ): MeetingResultItem => ({
    key: kind,
    kind,
    text,
    groundedIn: 'meeting',
    revision: 2,
    reviewStatus: 'confirmed',
    evidence: [
      {
        source: 'mic',
        segmentId: kind,
        startMs: 0,
        endMs: 1000,
        text: `Fala sobre ${kind}.`,
        truncated: false,
      },
    ],
  });
  const command = vi.fn().mockResolvedValue(undefined);
  render(
    <SessionCopyReview
      busy={false}
      error=""
      command={command}
      copy={{
        phase: 'review',
        id: 'one',
        incomplete: false,
        transcript: [],
        suggestions: [],
        results: {
          items: [
            makeResult('decision', 'Vamos lançar na sexta.'),
            makeResult('action', 'Atualizar a agenda.'),
            makeResult('risk', 'Pode faltar tempo.'),
          ],
        },
      }}
    />,
  );
  for (const name of ['Conversa', 'Sugestões', 'Perguntas'])
    expect(screen.getByRole('checkbox', { name })).toBeDisabled();
  const preview = screen.getByRole('region', { name: 'Prévia do Markdown' });
  for (const name of ['Decisões', 'Ações', 'Riscos'])
    fireEvent.click(screen.getByRole('checkbox', { name }));
  expect(preview).toHaveTextContent('Fala sobre decision.');
  expect(preview).toHaveTextContent('Fala sobre action.');
  expect(preview).toHaveTextContent('Fala sobre risk.');
  expect(preview).not.toHaveTextContent('Pode faltar tempo.');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Ações' }));
  expect(preview).toHaveTextContent('Atualizar a agenda.');
  expect(preview).toHaveTextContent('Fala sobre action.');
  expect(preview).not.toHaveTextContent('Fala sobre decision.');
  expect(preview).not.toHaveTextContent('Fala sobre risk.');
  fireEvent.click(screen.getByRole('radio', { name: 'JSON' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar JSON' }));
  expect(command).toHaveBeenCalledExactlyOnceWith({
    version: SESSION_IPC_VERSION,
    action: 'save-copy',
    id: 'one',
    format: 'json',
    selection: {
      transcript: false,
      suggestions: false,
      decisions: false,
      actions: true,
      risks: false,
      questions: false,
      evidence: true,
    },
  });
});
