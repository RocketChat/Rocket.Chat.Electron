import { contextBridge, ipcRenderer } from 'electron';

import { I18N_LNG_REQUESTED, I18N_LNG_RESPONDED } from '../../i18n/actions';
import { SERVER_DOCUMENT_VIEWER_OPEN_URL } from '../../servers/actions';
import { WEBVIEW_PDF_VIEWER_ATTACHED } from '../../ui/actions';
import type { DocumentViewerBridge } from '../preload';
import '../preload';

jest.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: jest.fn() },
  ipcRenderer: {
    invoke: jest.fn(async () => 'reply'),
    on: jest.fn(),
    removeListener: jest.fn(),
  },
}));

const bridge: DocumentViewerBridge = (
  contextBridge.exposeInMainWorld as jest.Mock
).mock.calls[0][1];

describe('document viewer preload', () => {
  beforeEach(() => {
    (ipcRenderer.invoke as jest.Mock).mockClear();
    (ipcRenderer.on as jest.Mock).mockClear();
  });

  it('passes on the channels the window uses and refuses others', async () => {
    await expect(
      bridge.invoke('document-viewer/fetch-content', 'url', 'server')
    ).resolves.toBe('reply');
    await expect(
      bridge.invoke('log-viewer-window/open-window')
    ).rejects.toThrow('Channel not allowed');
    expect(() => bridge.on('other', jest.fn())).toThrow('Channel not allowed');

    expect((ipcRenderer.invoke as jest.Mock).mock.calls).toEqual([
      ['document-viewer/fetch-content', 'url', 'server'],
    ]);
  });

  it('subscribes to the store without handing over the app state', async () => {
    await expect(bridge.invoke('redux/get-initial-state')).resolves.toEqual({});
    expect(ipcRenderer.invoke).toHaveBeenCalledWith('redux/get-initial-state');
  });

  it('sends only the store actions the window needs', async () => {
    const send = (action?: unknown) =>
      bridge.invoke('redux/action-dispatched', action);

    await send({ type: I18N_LNG_REQUESTED });
    await send({ type: WEBVIEW_PDF_VIEWER_ATTACHED });
    await expect(
      send({ type: SERVER_DOCUMENT_VIEWER_OPEN_URL })
    ).rejects.toThrow('Action not allowed');
    await expect(send()).rejects.toThrow('Action not allowed');

    expect(ipcRenderer.invoke).toHaveBeenCalledTimes(2);
  });

  it('receives only the language reply from the store', () => {
    const listener = jest.fn();
    const stop = bridge.on('redux/action-dispatched', listener);
    const [channel, handleEvent] = (ipcRenderer.on as jest.Mock).mock.calls[0];

    handleEvent({}, '', { type: SERVER_DOCUMENT_VIEWER_OPEN_URL });
    handleEvent({}, '', { type: I18N_LNG_RESPONDED, payload: 'en' });
    expect(listener.mock.calls).toEqual([
      ['', { type: I18N_LNG_RESPONDED, payload: 'en' }],
    ]);

    stop();
    expect(ipcRenderer.removeListener).toHaveBeenCalledWith(
      channel,
      handleEvent
    );
  });
});
