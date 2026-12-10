import type { SuggestionContent } from '../../../contracts/meeting/suggestion';
import type { DemoTranscript } from '../../../contracts/meeting/demo';

type DemoTurn = {
  transcript: DemoTranscript;
  suggestion: SuggestionContent | null;
};

// Fixed source/STT/suggestion fixtures: no audio, inference or external services.
export const demoScript: readonly DemoTurn[] = [
  {
    transcript: {
      sequence: 1,
      source: 'mic',
      locale: 'pt-BR',
      text: 'Vamos revisar a migração do módulo de relatórios.',
    },
    suggestion: null,
  },
  {
    transcript: {
      sequence: 2,
      source: 'system',
      speaker: 'person-1',
      locale: 'pt-BR',
      text: 'Que riscos precisamos avaliar antes da migração?',
    },
    suggestion: {
      category: 'question',
      title: 'Esclareça as dependências',
      groundedIn: 'inference',
      body: 'Pergunte quais dependências e testes de regressão precisam ser verificados antes de definir o plano.',
    },
  },
  {
    transcript: {
      sequence: 3,
      source: 'mic',
      locale: 'pt-BR',
      text: 'Vou levantar as dependências e trazer uma proposta na próxima reunião.',
    },
    suggestion: {
      category: 'action',
      title: 'Combine o acompanhamento',
      groundedIn: 'inference',
      body: 'Confirme quem acompanhará o levantamento e combine uma data para revisar a proposta.',
    },
  },
  // Two people complete a single sentence in consecutive system segments.
  {
    transcript: {
      sequence: 4,
      source: 'system',
      speaker: 'person-1',
      locale: 'pt-BR',
      text: 'Antes de migrar, precisamos',
    },
    suggestion: null,
  },
  {
    transcript: {
      sequence: 5,
      source: 'system',
      speaker: 'person-2',
      locale: 'pt-BR',
      text: 'validar os testes de regressão.',
    },
    suggestion: null,
  },
  {
    transcript: {
      sequence: 6,
      source: 'system',
      speaker: 'overlap',
      locale: 'pt-BR',
      text: 'Eu reviso os testes. Posso revisar também.',
    },
    suggestion: null,
  },
  // The same transcript remains usable when no diarization model is available.
  {
    transcript: {
      sequence: 7,
      source: 'system',
      locale: 'pt-BR',
      text: 'Combinado, revisamos os resultados na próxima reunião.',
    },
    suggestion: null,
  },
];
