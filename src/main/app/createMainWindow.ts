import { registerGlobalShortcuts } from './registerGlobalShortcuts';
import { OpenAISuggestionProvider } from '../../infrastructure/ai/OpenAISuggestionProvider';
import { registerSessionIpc } from '../ipc/registerSessionIpc';
import { createSettingsService } from '../settings/createSettingsService';
import { registerSettingsIpc } from '../ipc/registerSettingsIpc';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  session,
  shell,
  systemPreferences,
} from 'electron';
import { getDevelopmentUrl } from './getDevelopmentUrl';
import { registerAppIpc } from '../ipc/registerAppIpc';
import { createAppleNativeTranscriptionProvider } from '../transcription/createAppleNativeTranscriptionProvider';
import { archiveSessionCopy } from './archiveSessionCopy';
import { saveSessionCopy } from './saveSessionCopy';
import { exportSuggestionFeedback } from './exportSuggestionFeedback';
import { createReadinessService } from '../readiness/createReadinessService';
import { registerReadinessIpc } from '../ipc/registerReadinessIpc';
import { resolveNativeTranscriberExecutable } from '../../infrastructure/transcription/apple/resolveNativeTranscriberExecutable';
import { release } from 'node:os';
import { createDiagnosticReport } from '../diagnostics/createDiagnosticReport';
import { registerDiagnosticsIpc } from '../ipc/registerDiagnosticsIpc';
import { captureActiveWindow } from '../../infrastructure/windowCapture/captureActiveWindow';
import {
  listWindows,
  captureSelectedWindow,
} from '../../infrastructure/windowCapture/selectWindow';

export async function createMainWindow(): Promise<BrowserWindow> {
  const developmentUrl = getDevelopmentUrl(
    app.isPackaged,
    process.env.ELECTRON_RENDERER_URL,
  );
  const windowSession = session.fromPartition('meeting-copilot');

  const rendererFile = join(__dirname, '../renderer/index.html');

  // Capture stays native; renderer permissions remain denied, including in DEMO.
  windowSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  windowSession.setPermissionCheckHandler(() => false);

  const window = new BrowserWindow({
    title: 'Meeting Copilot',
    width: 960,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#101827',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      session: windowSession,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      navigateOnDragDrop: false,
      webviewTag: false,
    },
  });

  // Configure once before showing; repeating this can briefly hide the Dock/window.
  if (process.platform === 'darwin') {
    window.setContentProtection(true);
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-redirect', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  const settings = createSettingsService(window);
  const sessionControls = registerSessionIpc(
    window,
    developmentUrl ?? pathToFileURL(rendererFile).href,
    {
      createSuggestionProvider: (authorization, isAuthorized) =>
        new OpenAISuggestionProvider({
          model: authorization.model,
          timeoutMs: 60_000,
          getApiKey: () => settings.getApiKey(),
          isAuthorized,
        }),
      platform: process.platform,
      requestMicrophoneAccess: () =>
        systemPreferences.askForMediaAccess('microphone'),
      createAppleProvider: createAppleNativeTranscriptionProvider,
      captureWindow: (signal) =>
        captureActiveWindow(
          () =>
            resolveNativeTranscriberExecutable({
              platform: process.platform,
              isPackaged: app.isPackaged,
              appPath: app.getAppPath(),
              resourcesPath: process.resourcesPath,
            }),
          signal,
        ),
      listVisualWindows: (signal) =>
        listWindows(
          () =>
            resolveNativeTranscriberExecutable({
              platform: process.platform,
              isPackaged: app.isPackaged,
              appPath: app.getAppPath(),
              resourcesPath: process.resourcesPath,
            }),
          signal,
        ),
      captureVisualWindow: (target, signal) =>
        captureSelectedWindow(
          () =>
            resolveNativeTranscriberExecutable({
              platform: process.platform,
              isPackaged: app.isPackaged,
              appPath: app.getAppPath(),
              resourcesPath: process.resourcesPath,
            }),
          target,
          signal,
        ),
      archiveSessionCopy: (review, replay) =>
        archiveSessionCopy(
          app.isPackaged ? app.getPath('userData') : app.getAppPath(),
          review,
          replay,
        ),
      saveSessionCopy: (format, getContent) =>
        saveSessionCopy(window, format, getContent),
      exportSuggestionFeedback: (feedback) =>
        exportSuggestionFeedback(window, feedback),
      openCitation: (url) => shell.openExternal(url),
    },
  );
  const rendererUrl = developmentUrl ?? pathToFileURL(rendererFile).href;
  registerAppIpc(window, rendererUrl);
  const readiness = createReadinessService({
    platform: process.platform,
    resolveExecutable: () =>
      resolveNativeTranscriberExecutable({
        platform: process.platform,
        isPackaged: app.isPackaged,
        appPath: app.getAppPath(),
        resourcesPath: process.resourcesPath,
      }),
    openExternal: (url) => shell.openExternal(url),
  });
  registerReadinessIpc(window, rendererUrl, readiness);
  registerDiagnosticsIpc(window, rendererUrl, () =>
    createDiagnosticReport({
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      osVersion: release(),
      executable: process.execPath,
      platform: process.platform,
      readiness,
      settings,
      lifecycle: sessionControls.diagnosticLifecycle(),
    }),
  );

  registerSettingsIpc(window, rendererUrl, settings);
  await registerGlobalShortcuts(window, rendererUrl, (action) => {
    if (window.isDestroyed()) return;
    if (action === 'window') {
      if (window.isVisible() && !window.isMinimized()) window.hide();
      else {
        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();
      }
    } else if (action === 'capture') {
      void sessionControls
        .captureForShortcut()
        .then((image) => image?.fill(0))
        .catch(() => undefined);
    } else {
      void sessionControls.shortcut(action).catch(() => undefined);
    }
  });

  if (developmentUrl) await window.loadURL(developmentUrl);
  else await window.loadFile(rendererFile);

  return window;
}
