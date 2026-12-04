import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { MeetingResultReview } from '../../../contracts/meeting/meetingResult';
import { StructuredMeetingResults } from './StructuredMeetingResults';

it('labels facts/inferences and points every result to speech and time', () => {
  const onReview = vi.fn<(review: MeetingResultReview) => void>();
  render(
    <StructuredMeetingResults
      busy={false}
      onReview={onReview}
      snapshot={{
        items: [
          {
            key: 'lancamento-sexta',
            kind: 'decision',
            text: 'Lançar na sexta.',
            groundedIn: 'meeting',
            revision: 1,
            reviewStatus: 'pending',
            evidence: [
              {
                source: 'system',
                segmentId: 'one',
                startMs: 61_000,
                endMs: 62_500,
                text: 'Decidimos lançar na sexta.',
                truncated: false,
              },
            ],
          },
          {
            key: 'risco-prazo',
            kind: 'risk',
            text: 'O prazo pode estar apertado.',
            groundedIn: 'inference',
            revision: 1,
            reviewStatus: 'pending',
            evidence: [
              {
                source: 'mic',
                segmentId: 'two',
                startMs: 63_000,
                endMs: 64_000,
                text: 'Temos pouco tempo.',
                truncated: true,
              },
            ],
          },
        ],
      }}
    />,
  );
  const region = screen.getByRole('region', {
    name: 'Resultados estruturados da reunião',
  });
  expect(within(region).getByText('Fato da reunião')).toBeVisible();
  expect(within(region).getByText('Inferência a confirmar')).toBeVisible();
  for (const summary of within(region).getAllByText('1 fala de suporte'))
    fireEvent.click(summary);
  expect(
    within(region).getByText(
      (_text, element) => element?.textContent === 'Sistema · 01:01–01:02',
    ),
  ).toBeVisible();
  expect(within(region).getByText('Decidimos lançar na sexta.')).toBeVisible();
  expect(within(region).getByText('Temos pouco tempo.…')).toBeVisible();
  const decision = within(region).getByRole('article', {
    name: 'Lançar na sexta.',
  });
  fireEvent.click(within(decision).getByRole('button', { name: 'Confirmar' }));
  expect(onReview).toHaveBeenLastCalledWith({
    key: 'lancamento-sexta',
    revision: 1,
    operation: 'confirm',
  });

  const risk = within(region).getByRole('article', {
    name: 'O prazo pode estar apertado.',
  });
  fireEvent.click(within(risk).getByRole('button', { name: 'Corrigir' }));
  fireEvent.change(within(risk).getByLabelText('Correção do resultado'), {
    target: { value: 'Confirmar o prazo com a equipe.' },
  });
  fireEvent.click(
    within(risk).getByRole('button', { name: 'Aplicar correção' }),
  );
  expect(onReview).toHaveBeenLastCalledWith({
    key: 'risco-prazo',
    revision: 1,
    operation: 'correct',
    text: 'Confirmar o prazo com a equipe.',
  });

  fireEvent.click(within(region).getByText('Como estes resultados mudam?'));
  expect(
    within(region).getByText(/Salvar resultados exige exportação manual/),
  ).toBeVisible();
});

it('shows an explicit empty state without inventing content', () => {
  render(
    <StructuredMeetingResults
      busy={false}
      onReview={() => {}}
      snapshot={{ items: [] }}
    />,
  );
  expect(
    screen.getByText(/Ainda não há fatos ou inferências com evidência/),
  ).toBeVisible();
});
