import { contextBridge, ipcRenderer } from 'electron';
import { createMeetingCopilotApi } from './createMeetingCopilotApi';
import { VISUAL_INVALIDATED } from '../contracts/ipc/visualReview';

contextBridge.exposeInMainWorld(
  'meetingCopilot',
  createMeetingCopilotApi(
    (channel, request): Promise<unknown> =>
      ipcRenderer.invoke(channel, request),
    (callback) => {
      const listener = () => callback();
      ipcRenderer.on(VISUAL_INVALIDATED, listener);
      return () => ipcRenderer.removeListener(VISUAL_INVALIDATED, listener);
    },
  ),
);
