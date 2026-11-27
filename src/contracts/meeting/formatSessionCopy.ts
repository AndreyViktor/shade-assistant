import type {
  CopyFormat,
  CopySelection,
  CopySpeech,
  SessionCopyReview,
} from './sessionCopy';
import type { MeetingResultEvidence, MeetingResultItem } from './meetingResult';
import type { SuggestionContent } from './suggestion';

export const COPY_SECTION_LABELS = {
  transcript: 'Conversa',
  suggestions: 'Sugestões',
  decisions: 'Decisões',
  actions: 'Ações',
  questions: 'Perguntas',
  risks: 'Riscos',
  evidence: 'Evidências',
} as const;

const resultSections = ['decisions', 'actions', 'questions', 'risks'] as const;
type ResultSection = (typeof resultSections)[number];
const resultKinds = {
  decisions: 'decision',
  actions: 'action',
  questions: 'question',
  risks: 'risk',
} as const;

export function availableCopySections(
  review: SessionCopyReview,
): CopySelection {
  const { transcript, suggestions, results } = review;
  const kinds = new Set(results.items.map(({ kind }) => kind));
  return {
    transcript: transcript.length > 0,
    suggestions: suggestions.length > 0,
    decisions: kinds.has('decision'),
    actions: kinds.has('action'),
    questions: kinds.has('question'),
    risks: kinds.has('risk'),
    evidence:
      results.items.length > 0 ||
      suggestions.some(({ citation }) => Boolean(citation)),
  };
}

type ExportResult = Pick<
  MeetingResultItem,
  'text' | 'groundedIn' | 'reviewStatus' | 'revision'
> & { originalText?: string };
type ExportEvidence =
  | { section: ResultSection; item: number; speech: MeetingResultEvidence[] }
  | {
      section: 'suggestions';
      item: number;
      citation: NonNullable<SuggestionContent['citation']>;
    };
type CopyDocument = Partial<Record<ResultSection, ExportResult[]>> & {
  incomplete: boolean;
  transcript?: CopySpeech[];
  suggestions?: Omit<SuggestionContent, 'citation'>[];
  evidence?: ExportEvidence[];
};

function copySpeech({
  source,
  segmentId,
  startMs,
  endMs,
  text,
}: CopySpeech): CopySpeech {
  return { source, segmentId, startMs, endMs, text };
}

/** All formats consume the same projection. Evidence refers to a one-based position in its section. */
function selectContent(
  review: SessionCopyReview,
  selection: CopySelection,
): CopyDocument {
  const document: CopyDocument = { incomplete: review.incomplete };
  if (selection.transcript)
    document.transcript = review.transcript.map(copySpeech);
  if (selection.suggestions) {
    document.suggestions = review.suggestions.map(
      ({ category, title, body, groundedIn }) => ({
        category,
        title,
        body,
        groundedIn,
      }),
    );
  }
  const evidence: ExportEvidence[] = [];
  const allEvidence =
    !selection.suggestions &&
    !resultSections.some((section) => selection[section]);
  if (selection.evidence && (selection.suggestions || allEvidence)) {
    review.suggestions.forEach(({ citation }, index) => {
      if (citation) {
        const { url, title, startMs, excerpt } = citation;
        evidence.push({
          section: 'suggestions',
          item: index + 1,
          citation: { url, title, startMs, excerpt },
        });
      }
    });
  }
  for (const section of resultSections) {
    const items = review.results.items.filter(
      ({ kind }) => kind === resultKinds[section],
    );
    if (selection[section]) {
      document[section] = items.map(
        ({ text, correctedText, groundedIn, reviewStatus, revision }) => ({
          text: correctedText ?? text,
          ...(correctedText !== undefined && { originalText: text }),
          groundedIn,
          reviewStatus,
          revision,
        }),
      );
    }
    if (selection.evidence && (selection[section] || allEvidence)) {
      items.forEach((item, index) => {
        const speech = item.evidence.map((part) => ({
          ...copySpeech(part),
          truncated: part.truncated,
        }));
        evidence.push({ section, item: index + 1, speech });
      });
    }
  }
  if (selection.evidence) document.evidence = evidence;
  return document;
}

function time(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function copyTranscriptRange(transcript: CopySpeech[]): string {
  if (!transcript.length) return '';
  const first = Math.min(...transcript.map(({ startMs }) => startMs));
  const last = Math.max(...transcript.map(({ endMs }) => endMs));
  return `${time(first)}–${time(last)}`;
}

function formatSpeech(part: CopySpeech): string {
  return `[${time(part.startMs)}–${time(part.endMs)}] ${part.source === 'mic' ? 'Microfone' : 'Áudio do sistema'}\n${part.text}`;
}

const categoryLabels = {
  answer: 'Resposta',
  question: 'Pergunta',
  warning: 'Alerta',
  action: 'Ação',
} as const;
const reviewLabels = {
  pending: 'A revisar',
  confirmed: 'Confirmado por você',
  corrected: 'Corrigido por você',
} as const;

function formatResult(result: ExportResult): string {
  const grounding =
    result.groundedIn === 'meeting' ? 'Fato da reunião' : 'Inferência';
  const lines = [
    result.text,
    `${reviewLabels[result.reviewStatus]} · revisão ${result.revision} · ${grounding}`,
  ];
  if (result.originalText !== undefined)
    lines.push(`Proposta original: ${result.originalText}`);
  return lines.join('\n');
}

function formatEvidence(entry: ExportEvidence): string {
  const reference = `${COPY_SECTION_LABELS[entry.section]} · item ${entry.item}`;
  if (entry.section === 'suggestions') {
    const { startMs, excerpt, title, url } = entry.citation;
    return [
      reference,
      `Fala (${time(startMs)}): ${excerpt}`,
      `Fonte: ${title}`,
      url,
    ].join('\n');
  }
  return [
    reference,
    ...entry.speech.map(
      (part) => formatSpeech(part) + (part.truncated ? '…' : ''),
    ),
  ].join('\n');
}

export function formatSessionCopy(
  review: SessionCopyReview,
  selection: CopySelection,
  format: CopyFormat,
): string {
  const document = selectContent(review, selection);
  if (format === 'json') return JSON.stringify(document, null, 2) + '\n';
  const markdown = format === 'markdown';
  const parts = [markdown ? '# Cópia da reunião' : 'Cópia da reunião'];
  if (document.incomplete)
    parts.push(
      'Cópia incompleta. O limite de memória foi atingido durante a reunião.',
    );

  function heading(section: keyof CopySelection) {
    parts.push((markdown ? '## ' : '') + COPY_SECTION_LABELS[section]);
  }
  // CommonMark indented blocks keep dictated HTML, links and fences inert.
  function entry(body: string) {
    const lines = body.replace(/\r\n?/gu, '\n');
    parts.push(markdown ? '    ' + lines.replaceAll('\n', '\n    ') : lines);
  }

  if (document.transcript) {
    heading('transcript');
    const range = copyTranscriptRange(document.transcript);
    if (range) parts.push(`Intervalo das falas incluídas: ${range}.`);
    document.transcript.forEach((part) => entry(formatSpeech(part)));
  }
  if (document.suggestions) {
    heading('suggestions');
    for (const card of document.suggestions) {
      entry(
        [
          `${categoryLabels[card.category]} · ${card.title}`,
          card.body,
          card.groundedIn === 'meeting'
            ? 'Base: fala da reunião'
            : 'Hipótese / sugestão a confirmar',
        ].join('\n'),
      );
    }
  }
  for (const section of resultSections) {
    const results = document[section];
    if (results) {
      heading(section);
      results.forEach((result) => entry(formatResult(result)));
    }
  }
  if (document.evidence) {
    heading('evidence');
    document.evidence.forEach((item) => entry(formatEvidence(item)));
  }
  // The UTF-8 file and its preview must agree even on a lone surrogate from a card or correction.
  return parts.join('\n\n').replace(/\p{Surrogate}/gu, '\uFFFD') + '\n';
}
