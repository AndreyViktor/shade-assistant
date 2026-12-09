import type { MeetingSession } from './MeetingSession';

/** Holds only an in-flight local operation. The caller owns and must discard any result. */
export class VisualCapture {
  private pending: AbortController | undefined;

  constructor(
    private readonly session: MeetingSession,
    private readonly capture: (signal: AbortSignal) => Promise<Buffer>,
  ) {}

  isPending(): boolean {
    return this.pending !== undefined;
  }

  cancel(): void {
    this.pending?.abort();
  }

  async captureForShortcut(): Promise<Buffer | undefined> {
    const current = this.session.snapshot();
    if (
      current.mode !== 'apple-local' ||
      current.phase !== 'running' ||
      !current.visualShortcut ||
      this.pending
    )
      return undefined;
    const controller = new AbortController();
    this.pending = controller;
    let captured: Buffer | undefined;
    try {
      const image = await this.session.run('capture', async (sessionSignal) => {
        const abort = () => controller.abort();
        sessionSignal.addEventListener('abort', abort, { once: true });
        try {
          const result = await this.capture(controller.signal);
          captured = result;
          if (
            controller.signal.aborted ||
            !this.session.snapshot().visualShortcut
          ) {
            result.fill(0);
            return undefined;
          }
          return result;
        } finally {
          sessionSignal.removeEventListener('abort', abort);
        }
      });
      if (!image && captured) captured.fill(0);
      return image;
    } catch (error) {
      if (controller.signal.aborted) return undefined;
      throw error;
    } finally {
      if (this.pending === controller) this.pending = undefined;
    }
  }
}
