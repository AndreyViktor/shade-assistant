import { expect, it, vi } from 'vitest';
import { MeetingSession } from './MeetingSession';
import { VisualCapture } from './VisualCapture';

it('requires active per-session consent and cancels and wipes stale results', async () => {
  const session = new MeetingSession();
  const options = {
    mode: 'apple-local' as const,
    consent: { capture: true, context: false, remoteAudio: false },
    locale: 'pt-BR' as const,
    sources: ['mic' as const],
    visualShortcut: true as const,
  };
  let finish: (image: Buffer) => void = () => {};
  let signal: AbortSignal | undefined;
  const transport = vi.fn((value: AbortSignal) => {
    signal = value;
    return new Promise<Buffer>((resolve) => {
      finish = resolve;
    });
  });
  const capture = new VisualCapture(session, transport);
  expect(await capture.captureForShortcut()).toBeUndefined();
  session.start(options);
  const result = capture.captureForShortcut();
  expect(await capture.captureForShortcut()).toBeUndefined();
  session.pause();
  expect(signal?.aborted).toBe(true);
  const image = Buffer.from([1, 2, 3]);
  finish(image);
  expect(await result).toBeUndefined();
  expect([...image]).toEqual([0, 0, 0]);
  session.resume();
  session.revokeVisualShortcut();
  expect(await capture.captureForShortcut()).toBeUndefined();
  expect(transport).toHaveBeenCalledOnce();
});
