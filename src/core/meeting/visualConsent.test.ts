import { expect, it } from 'vitest';
import { MeetingSession } from './MeetingSession';
import {
  parseSessionSnapshot,
  parseSessionStart,
} from '../../contracts/meeting/session';

it('keeps visual shortcut authorization session-scoped and revocable', () => {
  const options = {
    mode: 'apple-local',
    consent: { capture: true, context: false, remoteAudio: false },
    locale: 'pt-BR',
    sources: ['mic'],
    visualShortcut: true,
  };
  const parsed = parseSessionStart(options);
  expect(parsed).not.toBeNull();
  if (!parsed) throw new Error('Expected valid session');
  const session = new MeetingSession();
  expect(session.start(parsed)).toBe(true);
  expect(parseSessionSnapshot(session.snapshot())?.visualShortcut).toBe(true);
  session.pause();
  expect(session.snapshot().visualShortcut).toBe(true);
  session.resume();
  session.revokeVisualShortcut();
  expect(session.snapshot().visualShortcut).toBeUndefined();
  session.stop();
  expect(parseSessionStart({ ...options, visualShortcut: false })).toBeNull();
  expect(session.start(parsed)).toBe(true);
  session.stop();
  expect(session.snapshot().visualShortcut).toBeUndefined();
});
