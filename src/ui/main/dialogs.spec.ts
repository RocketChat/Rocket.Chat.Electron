import { EventEmitter } from 'events';

import type {
  Event,
  MessageBoxOptions,
  MessageBoxReturnValue,
  SelectWebauthnAccountDetails,
} from 'electron';
import { BrowserWindow, dialog, shell, webContents } from 'electron';
import i18next from 'i18next';

import {
  AskForCertificateTrustResponse,
  AskUpdateInstallResponse,
  askForAppDataReset,
  askForTransparencyRestart,
  askForDeepLinkSignIn,
  askForServerAddition,
  askUpdateInstall,
  askForCertificateTrust,
  askForOpeningExternalProtocol,
  askForJitsiCaptureScreenPermission,
  askForClearScreenCapturePermission,
  askForMediaPermissionSettings,
  warnAboutInvalidServerUrl,
  warnAboutUnreachableServer,
  warnAboutUpdateSkipped,
  warnAboutInstallUpdateLater,
  showMicrophonePermissionDeniedMessage,
  selectWebAuthnAccount,
} from './dialogs';
import { getRootWindow } from './rootWindow';

jest.mock('electron', () => ({
  BrowserWindow: { fromWebContents: jest.fn() },
  dialog: {
    showMessageBox: jest.fn(),
  },
  shell: {
    openExternal: jest.fn(),
  },
  webContents: { fromFrame: jest.fn() },
}));

jest.mock('i18next', () => ({
  t: jest.fn((key: string) => key),
}));

jest.mock('./rootWindow', () => ({
  getRootWindow: jest.fn(),
}));

const showMessageBox = dialog.showMessageBox as unknown as jest.MockedFunction<
  (
    parent: BrowserWindow,
    options: MessageBoxOptions
  ) => Promise<MessageBoxReturnValue>
>;
const getRootWindowMock = getRootWindow as jest.MockedFunction<
  typeof getRootWindow
>;
const openExternalMock = shell.openExternal as jest.MockedFunction<
  typeof shell.openExternal
>;

const getMockWindow = (): BrowserWindow =>
  ({ show: jest.fn() }) as unknown as BrowserWindow;

describe('ui/main/dialogs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getRootWindowMock.mockResolvedValue(getMockWindow());
  });

  describe('WebAuthn account selection', () => {
    const parent = { isDestroyed: () => false };
    const hostWebContents = {};
    const frame = {
      detached: false,
      isDestroyed: () => false,
      frameTreeNodeId: 1,
      ipc: new EventEmitter(),
      send: jest.fn(),
    };
    const contents = Object.assign(new EventEmitter(), {
      hostWebContents,
      isDestroyed: () => false,
    });
    const details = {
      frame,
      relyingPartyId: 'workspace.example',
      accounts: [
        { credentialId: 'first', displayName: 'Ada', name: 'ada@example.com' },
        { credentialId: 'second', name: 'grace@example.com' },
      ],
    } as unknown as SelectWebauthnAccountDetails;
    const event = {} as Event;
    const callback = jest.fn();

    beforeEach(() => {
      frame.detached = false;
      (webContents.fromFrame as jest.Mock).mockReturnValue(contents);
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(parent);
    });

    it('offers both accounts in the requesting workspace window', async () => {
      showMessageBox.mockResolvedValue({ response: 1 } as never);

      await selectWebAuthnAccount(event, details, callback);

      expect(BrowserWindow.fromWebContents).toHaveBeenCalledWith(
        hostWebContents
      );
      expect(showMessageBox).toHaveBeenCalledWith(
        parent,
        expect.objectContaining({
          buttons: [
            'Ada (ada@example.com)',
            'grace@example.com',
            'dialog.passkeyAccount.cancel',
          ],
          defaultId: 2,
          cancelId: 2,
        })
      );
      expect(callback.mock.calls).toEqual([['second']]);
    });

    it('can select the only matching account', async () => {
      showMessageBox.mockResolvedValue({ response: 0 } as never);

      await selectWebAuthnAccount(
        event,
        { ...details, accounts: [details.accounts[0]] },
        callback
      );

      expect(callback.mock.calls).toEqual([['first']]);
    });

    it('cancels exactly once when the user dismisses the picker', async () => {
      showMessageBox.mockResolvedValue({ response: 2 } as never);

      await selectWebAuthnAccount(event, details, callback);

      expect(callback.mock.calls).toEqual([[]]);
    });

    it('cancels exactly once if the dialog fails', async () => {
      showMessageBox.mockRejectedValue(new Error('window closed'));

      await selectWebAuthnAccount(event, details, callback);

      expect(callback.mock.calls).toEqual([[]]);
    });

    it('cancels if the initiating frame goes away before selection', async () => {
      showMessageBox.mockImplementationOnce(async () => {
        frame.detached = true;
        return { response: 0 } as never;
      });

      await selectWebAuthnAccount(event, details, callback);

      expect(callback.mock.calls).toEqual([[]]);
    });

    it.each([
      'page abort',
      'navigation',
      'destruction',
      'detachment',
      'timeout',
      'replacement',
    ])(
      'closes the account picker on %s and releases all its watchers',
      async (reason) => {
        jest.useFakeTimers();
        try {
          showMessageBox.mockImplementationOnce((_window, options) => {
            expect(options.signal).toBeDefined();
            contents.emit('did-start-navigation', {
              frame,
              isSameDocument: true,
            });
            contents.emit('did-start-navigation', {
              frame: { frameTreeNodeId: 2 },
              isSameDocument: false,
            });
            expect(options.signal!.aborted).toBe(false);
            return new Promise((resolve) => {
              options.signal!.addEventListener(
                'abort',
                () => {
                  resolve({ response: 0, checkboxChecked: false });
                },
                { once: true }
              );
            });
          });
          const selecting = selectWebAuthnAccount(event, details, callback);
          const { signal } = showMessageBox.mock.calls[0][1];
          expect(signal).toBeDefined();
          if (reason === 'page abort') {
            const [[channel, pickerId]] = frame.send.mock.calls;
            expect(channel).toBe('webauthn/picker-opened');
            frame.ipc.emit('webauthn/cancel-picker', {}, 'previous-picker');
            expect(signal!.aborted).toBe(false);
            frame.ipc.emit('webauthn/cancel-picker', {}, pickerId);
          } else if (reason === 'navigation') {
            contents.emit('did-start-navigation', {
              frame,
              isSameDocument: false,
            });
          } else if (reason === 'destruction') {
            contents.emit('destroyed');
          } else if (reason === 'timeout') {
            jest.advanceTimersByTime(119_999);
            expect(signal!.aborted).toBe(false);
            jest.advanceTimersByTime(1);
          } else if (reason === 'replacement') {
            const nextCallback = jest.fn();
            showMessageBox.mockResolvedValueOnce({
              response: 1,
              checkboxChecked: false,
            });
            await selectWebAuthnAccount(event, details, nextCallback);
            expect(nextCallback.mock.calls).toEqual([['second']]);
          } else {
            frame.detached = true;
            jest.advanceTimersByTime(250);
          }
          expect(signal!.aborted).toBe(true);
          await selecting;
          expect(callback.mock.calls).toEqual([[]]);
          expect(contents.listenerCount('did-start-navigation')).toBe(0);
          expect(contents.listenerCount('destroyed')).toBe(0);
          expect(frame.ipc.listenerCount('webauthn/cancel-picker')).toBe(0);
          expect(jest.getTimerCount()).toBe(0);
        } finally {
          jest.useRealTimers();
        }
      }
    );

    it('cancels without opening a dialog once the frame is gone', async () => {
      await selectWebAuthnAccount(event, { ...details, frame: null }, callback);

      expect(showMessageBox).not.toHaveBeenCalled();
      expect(callback.mock.calls).toEqual([[]]);
    });
  });

  it('confirms a transparency restart and treats Cancel as the safe default', async () => {
    showMessageBox.mockResolvedValue({ response: 0 } as never);
    await expect(askForTransparencyRestart()).resolves.toBe(true);
    expect(showMessageBox).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        buttons: [
          'dialog.transparencyRestart.restartNow',
          'dialog.transparencyRestart.cancel',
        ],
        defaultId: 1,
        cancelId: 1,
      })
    );

    showMessageBox.mockResolvedValue({ response: 1 } as never);
    await expect(askForTransparencyRestart()).resolves.toBe(false);
  });

  it('asks for app data reset and maps the response', async () => {
    const parent = getMockWindow();
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await expect(askForAppDataReset(parent)).resolves.toBe(true);
    expect(parent.show).toHaveBeenCalledTimes(1);
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({ defaultId: 1 })
    );

    showMessageBox.mockResolvedValue({ response: 1 } as never);
    await expect(askForAppDataReset()).resolves.toBe(false);
    expect(getRootWindowMock).toHaveBeenCalledTimes(1);
  });

  it('treats closing the server addition dialog as Cancel', async () => {
    showMessageBox.mockResolvedValue({ response: 1 } as never);

    await askForServerAddition('https://chat.example.com');

    expect(showMessageBox).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ cancelId: 1 })
    );
  });

  it('asks for server addition and maps the response', async () => {
    showMessageBox.mockResolvedValue({ response: 0 } as never);
    const parent = getMockWindow();

    await expect(
      askForServerAddition('https://example.test', parent)
    ).resolves.toBe(true);
    expect(parent.show).toHaveBeenCalledTimes(1);
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({ message: 'dialog.addServer.message' })
    );
  });

  it('uses root window when no parent is passed for server addition', async () => {
    const rootWindow = getMockWindow();
    getRootWindowMock.mockResolvedValue(rootWindow);
    showMessageBox.mockResolvedValue({ response: 1 } as never);

    await expect(askForServerAddition('https://example.test')).resolves.toBe(
      false
    );
    expect(showMessageBox).toHaveBeenCalledWith(
      rootWindow,
      expect.objectContaining({ message: 'dialog.addServer.message' })
    );
  });

  it('signs in from a link only on the explicit button', async () => {
    const rootWindow = getMockWindow();
    getRootWindowMock.mockResolvedValue(rootWindow);
    showMessageBox.mockResolvedValueOnce({ response: 0 } as never);
    showMessageBox.mockResolvedValueOnce({ response: 1 } as never);

    await expect(askForDeepLinkSignIn('https://a.example/')).resolves.toBe(
      true
    );
    await expect(askForDeepLinkSignIn('https://a.example/')).resolves.toBe(
      false
    );
    expect(showMessageBox).toHaveBeenCalledWith(
      rootWindow,
      expect.objectContaining({ defaultId: 1, cancelId: 1 })
    );
  });

  it('updates install answer mapping', async () => {
    showMessageBox.mockResolvedValue({ response: 1 } as never);
    await expect(askUpdateInstall()).resolves.toBe(
      AskUpdateInstallResponse.INSTALL_NOW
    );

    showMessageBox.mockResolvedValue({ response: 2 } as never);
    await expect(askUpdateInstall()).resolves.toBe(
      AskUpdateInstallResponse.INSTALL_LATER
    );
  });

  it('uses the provided parent window for update install prompt', async () => {
    const parent = getMockWindow();
    showMessageBox.mockResolvedValue({ response: 1 } as never);

    await expect(askUpdateInstall(parent)).resolves.toBe(
      AskUpdateInstallResponse.INSTALL_NOW
    );
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({ type: 'question' })
    );
  });

  it('shows an Invalid Host error dialog for an invalid server URL', async () => {
    const parent = getMockWindow();
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await expect(
      warnAboutInvalidServerUrl('https://bad.example', 'timeout', parent)
    ).resolves.toBeUndefined();
    expect(parent.show).toHaveBeenCalled();
    expect(showMessageBox).toHaveBeenCalledWith(parent, {
      type: 'error',
      title: 'dialog.addServerError.title',
      message: 'dialog.addServerError.message',
      detail: 'timeout',
    });
    expect(i18next.t).toHaveBeenCalledWith('dialog.addServerError.message', {
      host: 'https://bad.example',
    });
  });

  it('does not say "not added" for a workspace that is already added', async () => {
    const parent = getMockWindow();
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await warnAboutUnreachableServer('https://chat.example', 'timeout', parent);

    expect(showMessageBox).toHaveBeenCalledWith(parent, {
      type: 'error',
      title: 'dialog.addServerError.title',
      message: 'dialog.addServerError.unreachableMessage',
      detail: 'timeout',
    });
    expect(i18next.t).toHaveBeenCalledWith(
      'dialog.addServerError.unreachableMessage',
      { host: 'https://chat.example' }
    );
    expect(i18next.t).not.toHaveBeenCalledWith(
      'dialog.addServerError.message',
      expect.anything()
    );
  });

  it('shows the Invalid Host dialog on the root window when no parent is given', async () => {
    const root = getMockWindow();
    getRootWindowMock.mockResolvedValue(root);
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await warnAboutInvalidServerUrl('https://bad.example', '');

    expect(showMessageBox).toHaveBeenCalledWith(
      root,
      expect.objectContaining({ type: 'error', detail: undefined })
    );
  });

  it('does not reject when the root window is gone', async () => {
    getRootWindowMock.mockRejectedValue(
      new Error('Root window has been destroyed')
    );

    await expect(
      warnAboutInvalidServerUrl('https://bad.example', '')
    ).resolves.toBeUndefined();
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it('asks for certificate trust and maps yes/no', async () => {
    showMessageBox.mockResolvedValue({
      response: 0,
      checkboxChecked: false,
    } as never);
    await expect(askForCertificateTrust('CA', 'detail')).resolves.toBe(
      AskForCertificateTrustResponse.YES
    );

    showMessageBox.mockResolvedValue({
      response: 1,
      checkboxChecked: true,
    } as never);
    await expect(askForCertificateTrust('CA', 'detail')).resolves.toBe(
      AskForCertificateTrustResponse.NO
    );
  });

  it('uses the provided parent window for certificate trust prompt', async () => {
    const parent = getMockWindow();
    showMessageBox.mockResolvedValue({
      response: 1,
      checkboxChecked: false,
    } as never);

    await expect(askForCertificateTrust('CA', 'detail', parent)).resolves.toBe(
      AskForCertificateTrustResponse.NO
    );
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({ title: 'dialog.certificateError.title' })
    );
  });

  it('asks for external protocol permission with checkbox result', async () => {
    showMessageBox.mockResolvedValue({
      response: 0,
      checkboxChecked: true,
    } as never);

    const result = await askForOpeningExternalProtocol(
      new URL('custom://test')
    );
    expect(result).toEqual({ allowed: true, dontAskAgain: true });
  });

  it('uses parent window for external protocol permission prompt', async () => {
    const parent = getMockWindow();
    const url = new URL('custom://test');
    showMessageBox.mockResolvedValue({
      response: 1,
      checkboxChecked: false,
    } as never);

    const result = await askForOpeningExternalProtocol(url, parent);
    expect(result).toEqual({ allowed: false, dontAskAgain: false });
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({
        detail: 'dialog.openingExternalProtocol.detail',
      })
    );
  });

  it('asks for Jitsi capture screen permission with checkbox result', async () => {
    showMessageBox.mockResolvedValue({
      response: 1,
      checkboxChecked: false,
    } as never);

    const result = await askForJitsiCaptureScreenPermission(
      new URL('https://call.example')
    );
    expect(result).toEqual({ allowed: false, dontAskAgain: false });
  });

  it('uses parent window for Jitsi capture screen permission prompt', async () => {
    const parent = getMockWindow();
    showMessageBox.mockResolvedValue({
      response: 0,
      checkboxChecked: true,
    } as never);

    const result = await askForJitsiCaptureScreenPermission(
      new URL('https://call.example'),
      parent
    );
    expect(result).toEqual({ allowed: true, dontAskAgain: true });
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({
        detail: 'dialog.allowVideoCallCaptureScreen.detail',
      })
    );
  });

  it('asks for clear screen-capture permission and maps the response', async () => {
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await expect(askForClearScreenCapturePermission()).resolves.toBe(true);
    showMessageBox.mockResolvedValue({ response: 2 } as never);
    await expect(askForClearScreenCapturePermission()).resolves.toBe(false);
  });

  it('uses parent window for clear screen-capture permission prompt', async () => {
    const parent = getMockWindow();
    showMessageBox.mockResolvedValue({ response: 1 } as never);

    await expect(askForClearScreenCapturePermission(parent)).resolves.toBe(
      false
    );
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({
        message: 'dialog.clearPermittedScreenCaptureServers.message',
      })
    );
  });

  it('prompts for media permission settings and maps yes/no', async () => {
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await expect(askForMediaPermissionSettings('microphone')).resolves.toBe(
      true
    );
    await expect(
      askForMediaPermissionSettings('both', getMockWindow())
    ).resolves.toBe(true);
  });

  it('maps a negative answer for media permission settings', async () => {
    showMessageBox.mockResolvedValue({ response: 1 } as never);

    await expect(askForMediaPermissionSettings('camera')).resolves.toBe(false);
  });

  it('opens macOS microphone settings when allowed on darwin', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', {
      configurable: true,
      value: 'darwin',
    });
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await showMicrophonePermissionDeniedMessage('initiateCall');
    expect(openExternalMock).toHaveBeenCalledWith(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
    );
    Object.defineProperty(process, 'platform', {
      configurable: true,
      value: originalPlatform,
    });
  });

  it('opens Windows microphone settings when allowed on win32', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', {
      configurable: true,
      value: 'win32',
    });
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await showMicrophonePermissionDeniedMessage('answerCall');
    expect(openExternalMock).toHaveBeenCalledWith(
      'ms-settings:privacy-microphone'
    );
    Object.defineProperty(process, 'platform', {
      configurable: true,
      value: originalPlatform,
    });
  });

  it('does not open settings when microphone permission is denied', async () => {
    showMessageBox.mockResolvedValue({ response: 1 } as never);

    await showMicrophonePermissionDeniedMessage('recordMessage');
    expect(openExternalMock).not.toHaveBeenCalled();
  });

  it('uses the parent window and does not open OS settings for unsupported platforms', async () => {
    const parent = getMockWindow();
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', {
      configurable: true,
      value: 'linux',
    });
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await showMicrophonePermissionDeniedMessage('answerCall', parent);
    expect(parent.show).toHaveBeenCalledTimes(1);
    expect(openExternalMock).not.toHaveBeenCalled();
    Object.defineProperty(process, 'platform', {
      configurable: true,
      value: originalPlatform,
    });
  });

  it('shows skip informational dialogs', async () => {
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await warnAboutUpdateSkipped();
    await warnAboutInstallUpdateLater();
    expect(showMessageBox).toHaveBeenCalledTimes(2);
  });

  it('uses parent window for informational update dialogs', async () => {
    const parent = getMockWindow();
    showMessageBox.mockResolvedValue({ response: 0 } as never);

    await warnAboutUpdateSkipped(parent);
    await warnAboutInstallUpdateLater(parent);
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({ buttons: ['dialog.updateSkip.ok'] })
    );
    expect(showMessageBox).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({ buttons: ['dialog.updateInstallLater.ok'] })
    );
  });
});
