import { transcriptReplay } from '../integration/transcriptReplay';

// Synthetic JSONL subprocess: exercises the real provider/parser/IPC without TCC or audio.
export const nativeHelperFixture = `
const readline = require('node:readline');
let config;
let paused = false;
let timer;
let round = 0;
let clock = 0;
const sequences = new Map();
const started = Date.now();
function emit(source, fields) {
  const seq = (sequences.get(source) || 0) + 1;
  sequences.set(source, seq);
  clock = Math.max(clock, Date.now() - started, fields.timestampMs || 0);
  process.stdout.write(JSON.stringify({...fields, version:1, sessionId:config.sessionId, source, locale:config.locale, seq, timestampMs:clock}) + '\\n');
}
function speak() {
  if (paused) return;
  round += 1;
  if (typeof replay !== 'undefined') {
    if (round === 1) for (const event of replay) emit(event.source, event);
    return;
  }
  for (const source of config.sources) {
    const time = Date.now() - started;
    emit(source, {type:'final', segmentId:'s' + round, startMs:time, endMs:time, text:source === 'mic' ? 'Fala sintética do microfone.' : 'Fala sintética do sistema.'});
  }
}
readline.createInterface({input:process.stdin}).on('line', line => {
  const command = JSON.parse(line);
  if (command.type === 'start') {
    config = command;
    for (const source of config.sources) {
      emit(source, {type:'ready', supportsPartial:typeof replay !== 'undefined'});
      emit(source, {type:'status', state:'listening'});
    }
    timer = setInterval(speak, 1000);
  }
  if (command.type === 'pause' || command.type === 'resume') {
    paused = command.type === 'pause';
    for (const source of config.sources) emit(source, {type:'status', state:paused ? 'paused' : 'listening'});
  }
  if (command.type === 'stop') {
    clearInterval(timer);
    for (const source of config.sources) emit(source, {type:'stopped', reason:'completed'});
    process.exit(0);
  }
});
`;

export const reconciliationHelperFixture = `const replay = ${JSON.stringify(transcriptReplay())};\n${nativeHelperFixture}`;

export const suggestionHelperFixture = `const replay = [{ source: 'mic', type: 'final', segmentId: 'synthetic-question', startMs: 0, endMs: 1000, timestampMs: 1000, text: 'Qual é o prazo do projeto fictício Aurora?' }];\n${nativeHelperFixture}`;

// The system's first final arrives after the live display and context have moved on.
const copySpeech = Array.from({ length: 15 }, (_, index) => ({
  source: 'mic',
  type: 'final',
  segmentId: index === 14 ? 'synthetic-question' : `copy-${index}`,
  startMs: index * 20_000,
  endMs: index * 20_000 + 1_000,
  timestampMs: index * 20_000 + 1_000,
  text:
    index === 0
      ? 'Precisamos revisar o primeiro ponto fictício.'
      : index === 1
        ? 'Texto literal: <img src="https://example.invalid/sintetico">\n![Figura](https://example.invalid/figura)'
        : index === 14
          ? 'Qual é o prazo do projeto fictício Aurora?'
          : `Registro sintético ${index}.`,
}));

export const copyHelperFixture = `const replay = ${JSON.stringify([
  ...copySpeech,
  {
    ...copySpeech[0],
    source: 'system',
    segmentId: 'copy-original',
    timestampMs: 282_000,
    text: 'Precisamos revisar o primeiro ponto fictício hoje.',
  },
])};\n${nativeHelperFixture}`;

// Long, entirely fictitious speech exercises wrapping and independent scrolling.
export const layoutHelperFixture = `const replay = ${JSON.stringify(
  Array.from({ length: 8 }, (_, index) => ({
    source: index % 2 === 0 ? 'mic' : 'system',
    type: 'final',
    segmentId: `layout-${index}`,
    startMs: index * 1500,
    endMs: index * 1500 + 1000,
    timestampMs: index * 1500 + 1000,
    text: `Fala fictícia ${index + 1}. Qual é o prazo do projeto Aurora? ${'Precisamos confirmar os responsáveis e a próxima etapa. '.repeat(8)} Referência: ${'abcdef'.repeat(30)}`,
  })),
)};\n${nativeHelperFixture}`;
