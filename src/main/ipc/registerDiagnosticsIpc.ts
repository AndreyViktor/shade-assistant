import { dialog, ipcMain, type BrowserWindow } from 'electron';
import {
  DIAGNOSTICS_CHANNEL,
  diagnosticFailure,
  parseDiagnosticRequest,
  parseDiagnosticResult,
  type DiagnosticReport,
  type DiagnosticResult,
} from '../../contracts/ipc/diagnostics';
import { writePrivateFile } from '../../infrastructure/settings/privateFile';
import { isAuthorizedRenderer } from './isAuthorizedRenderer';

export function registerDiagnosticsIpc(
  window: BrowserWindow,
  rendererUrl: string,
  collect: () => Promise<DiagnosticReport>,
): void {
  let preview: string | undefined;
  let busy = false;
  let generation = 0;
  const clearPreview = () => {
    preview = undefined;
    generation += 1;
  };
  window.webContents.on('did-start-loading', clearPreview);
  window.webContents.on('render-process-gone', clearPreview);
  ipcMain.handle(
    DIAGNOSTICS_CHANNEL,
    async (event, ...args: unknown[]): Promise<DiagnosticResult> => {
      if (!isAuthorizedRenderer(window, rendererUrl, event))
        return diagnosticFailure('FORBIDDEN');
      const request =
        args.length === 1 ? parseDiagnosticRequest(args[0]) : null;
      if (!request || busy) return diagnosticFailure('INVALID_REQUEST');
      busy = true;
      const currentGeneration = generation;
      try {
        if (request.action === 'preview') {
          preview = undefined;
          const result = parseDiagnosticResult({
            version: 1,
            ok: true,
            action: 'preview',
            report: await collect(),
          });
          if (
            generation !== currentGeneration ||
            !isAuthorizedRenderer(window, rendererUrl, event)
          )
            return diagnosticFailure('FORBIDDEN');
          if (!result.ok || result.action !== 'preview')
            return diagnosticFailure('UNAVAILABLE');
          preview = JSON.stringify(result.report, null, 2) + '\n';
          return result;
        }
        if (!preview) return diagnosticFailure('INVALID_REQUEST');
        const choice = await dialog.showSaveDialog(window, {
          title: 'Salvar diagnóstico privado',
          defaultPath: 'diagnostico.json',
          filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (
          generation !== currentGeneration ||
          !isAuthorizedRenderer(window, rendererUrl, event)
        )
          return diagnosticFailure('FORBIDDEN');
        if (choice.canceled || !choice.filePath)
          return { version: 1, ok: true, action: 'export', saved: false };
        await writePrivateFile(choice.filePath, preview);
        return { version: 1, ok: true, action: 'export', saved: true };
      } catch {
        return diagnosticFailure('UNAVAILABLE');
      } finally {
        busy = false;
      }
    },
  );
  window.once('closed', () => {
    clearPreview();
    ipcMain.removeHandler(DIAGNOSTICS_CHANNEL);
  });
}
