import type { BrowserWindow } from 'electron';
import { dialog, shell } from 'electron';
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
} from './dialogs';
import { getRootWindow } from './rootWindow';

jest.mock('electron', () => ({
  dialog: {
    showMessageBox: jest.fn(),
  },
  shell: {
    openExternal: jest.fn(),
  },
}));

jest.mock('i18next', () => ({
  t: jest.fn((key: string) => key),
}));

jest.mock('./rootWindow', () => ({
  getRootWindow: jest.fn(),
}));

const showMessageBox = dialog.showMessageBox as jest.MockedFunction<
  typeof dialog.showMessageBox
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

  it.each([
    ['server addition', () => askForServerAddition('https://chat.example.com')],
    ['app data reset', () => askForAppDataReset()],
    [
      'external protocol',
      () => askForOpeningExternalProtocol(new URL('custom://example')),
    ],
    [
      'screen capture',
      () =>
        askForJitsiCaptureScreenPermission(new URL('https://meet.example.com')),
    ],
    ['permission clearing', () => askForClearScreenCapturePermission()],
    [
      'media permission',
      () => askForMediaPermissionSettings('camera' as never),
    ],
    [
      'microphone permission',
      () => showMicrophonePermissionDeniedMessage('recordMessage'),
    ],
  ])('treats closing the %s dialog as Cancel', async (_name, ask) => {
    showMessageBox.mockResolvedValue({ response: 1 } as never);

    await ask();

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
