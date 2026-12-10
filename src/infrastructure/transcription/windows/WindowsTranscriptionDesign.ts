import type { TranscriptionProvider } from '../../../core/transcription/TranscriptionProvider';

/** Design only: these types neither implement nor authorize Windows capture. */
export type WindowsEndpointSelection =
  | { readonly kind: 'default-at-start' }
  | { readonly kind: 'endpoint'; readonly endpointId: string };

export type WindowsSystemCaptureSelection =
  | {
      readonly kind: 'endpoint-loopback';
      readonly endpoint: WindowsEndpointSelection;
    }
  | { readonly kind: 'process-loopback'; readonly processId: number };

/** Resolved by main from an explicitly authorized local model; never a URL. */
export type WindowsLocalModel = {
  readonly absolutePath: string;
};

/** Main-owned configuration, not a wire schema or renderer-facing API. */
export type WindowsTranscriptionConfiguration = {
  readonly model: WindowsLocalModel;
  readonly microphone: WindowsEndpointSelection;
  readonly system: WindowsSystemCaptureSelection;
};

/** Proposed composition boundary; a fresh instance owns one session. */
export interface WindowsTranscriptionProviderFactory {
  create(
    configuration: WindowsTranscriptionConfiguration,
  ): Promise<TranscriptionProvider>;
}
