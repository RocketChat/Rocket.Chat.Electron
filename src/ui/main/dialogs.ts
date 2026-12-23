import { randomUUID } from 'crypto';

import type {
  Event,
  SelectWebauthnAccountDetails,
  WebContentsDidStartNavigationEventParams,
} from 'electron';
import { BrowserWindow, dialog, shell, webContents } from 'electron';
import i18next from 'i18next';

import { loggers } from '../../logging/scopes';
import { getRootWindow } from './rootWindow';

const t = i18next.t.bind(i18next);

// Electron does not notify the picker when a page aborts credentials.get().
const passkeyPickerTimeoutMs = 120_000;
const passkeyPickers = new Map<number, AbortController>();

export const selectWebAuthnAccount = async (
  _event: Event,
  { accounts, frame, relyingPartyId }: SelectWebauthnAccountDetails,
  callback: (credentialId?: string) => void
): Promise<void> => {
  let credentialId: string | undefined;
  try {
    if (
      !frame ||
      frame.isDestroyed() ||
      frame.detached ||
      accounts.length === 0
    )
      return;
    const contents = webContents.fromFrame(frame);
    if (!contents || contents.isDestroyed()) return;
    const window = BrowserWindow.fromWebContents(
      contents.hostWebContents ?? contents
    );
    if (!window || window.isDestroyed()) return;

    const controller = new AbortController();
    const abort = () => controller.abort();
    const frameId = frame.frameTreeNodeId;
    const onNavigation = ({
      frame: navigatingFrame,
      isMainFrame,
      isSameDocument,
    }: WebContentsDidStartNavigationEventParams) => {
      if (
        !isSameDocument &&
        (isMainFrame || navigatingFrame?.frameTreeNodeId === frameId)
      ) {
        abort();
      }
    };
    passkeyPickers.get(frameId)?.abort();
    passkeyPickers.set(frameId, controller);
    const timeout = setTimeout(abort, passkeyPickerTimeoutMs);
    const frameIpc = frame.ipc;
    const pickerId = randomUUID();
    const cancelPicker = (_event: Event, id: unknown) => {
      if (id === pickerId) abort();
    };
    frameIpc.on('webauthn/cancel-picker', cancelPicker);
    contents.on('did-start-navigation', onNavigation);
    contents.once('destroyed', abort);

    // Electron has no event for an individual iframe being removed.
    const checkFrame = setInterval(() => {
      if (frame.isDestroyed() || frame.detached) abort();
    }, 250);
    try {
      frame.send('webauthn/picker-opened', pickerId);
      const { response } = await dialog.showMessageBox(window, {
        signal: controller.signal,
        type: 'question',
        message: t('dialog.passkeyAccount.message', { host: relyingPartyId }),
        buttons: [
          ...accounts.map(({ displayName, name }, index) => {
            const accountLabel = displayName?.trim();
            const username = name?.trim();
            if (accountLabel && username && accountLabel !== username) {
              return `${accountLabel} (${username})`;
            }
            return (
              username ||
              accountLabel ||
              t('dialog.passkeyAccount.unnamed', { number: index + 1 })
            );
          }),
          t('dialog.passkeyAccount.cancel'),
        ],
        defaultId: accounts.length,
        cancelId: accounts.length,
        noLink: true,
      });
      if (
        !controller.signal.aborted &&
        !frame.isDestroyed() &&
        !frame.detached
      ) {
        credentialId = accounts[response]?.credentialId;
      }
    } finally {
      frameIpc.off('webauthn/cancel-picker', cancelPicker);
      clearTimeout(timeout);
      if (passkeyPickers.get(frameId) === controller) {
        passkeyPickers.delete(frameId);
      }
      clearInterval(checkFrame);
      contents.off('did-start-navigation', onNavigation);
      contents.off('destroyed', abort);
    }
  } catch {
    // Dismiss the request if its frame or window went away during selection.
  } finally {
    if (credentialId === undefined) {
      callback();
    } else {
      callback(credentialId);
    }
  }
};

export const askForTransparencyRestart = async (): Promise<boolean> => {
  const { response } = await dialog.showMessageBox(await getRootWindow(), {
    type: 'question',
    title: t('dialog.transparencyRestart.title'),
    message: t('dialog.transparencyRestart.message'),
    buttons: [
      t('dialog.transparencyRestart.restartNow'),
      t('dialog.transparencyRestart.cancel'),
    ],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });

  return response === 0;
};

export const askForAppDataReset = async (
  parentWindow?: BrowserWindow
): Promise<boolean> => {
  parentWindow?.show();

  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'question',
      buttons: [t('dialog.resetAppData.yes'), t('dialog.resetAppData.cancel')],
      defaultId: 1,
      title: t('dialog.resetAppData.title'),
      message: t('dialog.resetAppData.message'),
    }
  );

  return response === 0;
};

export const askForServerAddition = async (
  serverUrl: string,
  parentWindow?: BrowserWindow
): Promise<boolean> => {
  parentWindow?.show();

  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'question',
      buttons: [t('dialog.addServer.add'), t('dialog.addServer.cancel')],
      defaultId: 0,
      // Without it, closing the dialog means "Add" in the languages where no
      // button is called "Cancel".
      cancelId: 1,
      title: t('dialog.addServer.title'),
      message: t('dialog.addServer.message', { host: serverUrl }),
    }
  );

  return response === 0;
};

export const askForDeepLinkSignIn = async (
  serverUrl: string,
  parentWindow?: BrowserWindow
): Promise<boolean> => {
  parentWindow?.show();

  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'warning',
      buttons: [
        t('dialog.deepLinkSignIn.signIn'),
        t('dialog.deepLinkSignIn.cancel'),
      ],
      defaultId: 1,
      cancelId: 1,
      title: t('dialog.deepLinkSignIn.title'),
      message: t('dialog.deepLinkSignIn.message', { host: serverUrl }),
      detail: t('dialog.deepLinkSignIn.detail'),
    }
  );

  return response === 0;
};

export const askForUiOverride = async (
  serverUrl: string,
  bundleUrl: string,
  parentWindow?: BrowserWindow
): Promise<boolean> => {
  parentWindow?.show();

  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'warning',
      buttons: [t('dialog.uiOverride.load'), t('dialog.uiOverride.cancel')],
      defaultId: 1,
      cancelId: 1,
      title: t('dialog.uiOverride.title'),
      message: t('dialog.uiOverride.message', { host: serverUrl }),
      detail: t('dialog.uiOverride.detail', { bundle: bundleUrl }),
    }
  );

  return response === 0;
};

export const warnAboutUiOverrideRequiresDeveloperMode = async (
  parentWindow?: BrowserWindow
): Promise<void> => {
  await dialog.showMessageBox(parentWindow ?? (await getRootWindow()), {
    type: 'info',
    title: t('dialog.uiOverride.title'),
    message: t('dialog.uiOverride.developerModeRequired'),
  });
};

export const warnAboutUiPreviewFailure = async (
  reason: string,
  parentWindow?: BrowserWindow
): Promise<void> => {
  await dialog.showMessageBox(parentWindow ?? (await getRootWindow()), {
    type: 'error',
    title: t('dialog.uiOverride.title'),
    message: t('dialog.uiOverride.failed'),
    detail: reason,
  });
};

const showServerUrlError = async (
  messageKey:
    | 'dialog.addServerError.message'
    | 'dialog.addServerError.unreachableMessage',
  serverUrl: string,
  reason: string,
  parentWindow?: BrowserWindow
): Promise<void> => {
  parentWindow?.show();

  // Deep links call this from an `open-url` listener that has no rejection
  // handler. When the app quits, the root window can go away first.
  try {
    await dialog.showMessageBox(parentWindow ?? (await getRootWindow()), {
      type: 'error',
      title: t('dialog.addServerError.title'),
      message: t(messageKey, { host: serverUrl }),
      detail: reason || undefined,
    });
  } catch (error) {
    loggers.servers.warn(
      'Could not show the invalid server URL dialog:',
      error
    );
  }
};

export const warnAboutInvalidServerUrl = (
  serverUrl: string,
  reason: string,
  parentWindow?: BrowserWindow
): Promise<void> =>
  showServerUrlError(
    'dialog.addServerError.message',
    serverUrl,
    reason,
    parentWindow
  );

// For a workspace that is already in the sidebar: it could not be validated
// now, but it was not removed, so the "was not added" text would be wrong.
export const warnAboutUnreachableServer = (
  serverUrl: string,
  reason: string,
  parentWindow?: BrowserWindow
): Promise<void> =>
  showServerUrlError(
    'dialog.addServerError.unreachableMessage',
    serverUrl,
    reason,
    parentWindow
  );

// A deep link names a workspace that is not in the list, and the administrator
// turned off adding workspaces.
export const warnAboutServerAdditionDisabled = async (
  parentWindow?: BrowserWindow
): Promise<void> => {
  parentWindow?.show();

  // Same guard as showServerUrlError: deep links run without a rejection
  // handler, and the root window can go away first when the app quits.
  try {
    await dialog.showMessageBox(parentWindow ?? (await getRootWindow()), {
      type: 'info',
      title: t('dialog.addServer.title'),
      message: t('error.addServerDisabled'),
    });
  } catch (error) {
    loggers.servers.warn(
      'Could not show the add server disabled dialog:',
      error
    );
  }
};

export const enum AskUpdateInstallResponse {
  INSTALL_LATER = 0,
  INSTALL_NOW = 1,
}

export const askUpdateInstall = async (
  parentWindow?: BrowserWindow
): Promise<AskUpdateInstallResponse> => {
  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'question',
      title: t('dialog.updateReady.title'),
      message: t('dialog.updateReady.message'),
      buttons: [
        t('dialog.updateReady.installLater'),
        t('dialog.updateReady.installNow'),
      ],
      defaultId: 1,
    }
  );

  if (response === 1) {
    return AskUpdateInstallResponse.INSTALL_NOW;
  }

  return AskUpdateInstallResponse.INSTALL_LATER;
};

export const warnAboutInstallUpdateLater = async (
  parentWindow?: BrowserWindow
): Promise<void> => {
  await dialog.showMessageBox(parentWindow ?? (await getRootWindow()), {
    type: 'info',
    title: t('dialog.updateInstallLater.title'),
    message: t('dialog.updateInstallLater.message'),
    buttons: [t('dialog.updateInstallLater.ok')],
    defaultId: 0,
  });
};

export enum AskForCertificateTrustResponse {
  YES = 0,
  NO = 1,
}

export const askForCertificateTrust = async (
  issuerName: string,
  detail: string,
  parentWindow?: BrowserWindow
): Promise<AskForCertificateTrustResponse> => {
  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      title: t('dialog.certificateError.title'),
      message: t('dialog.certificateError.message', { issuerName }),
      detail,
      type: 'warning',
      buttons: [
        t('dialog.certificateError.yes'),
        t('dialog.certificateError.no'),
      ],
      cancelId: 1,
      defaultId: 1,
    }
  );

  if (response === 0) {
    return AskForCertificateTrustResponse.YES;
  }

  return AskForCertificateTrustResponse.NO;
};

export const warnAboutUpdateSkipped = async (
  parentWindow?: BrowserWindow
): Promise<void> => {
  await dialog.showMessageBox(parentWindow ?? (await getRootWindow()), {
    type: 'warning',
    title: t('dialog.updateSkip.title'),
    message: t('dialog.updateSkip.message'),
    buttons: [t('dialog.updateSkip.ok')],
    defaultId: 0,
  });
};

export const askForOpeningExternalProtocol = async (
  url: URL,
  parentWindow?: BrowserWindow
): Promise<{
  allowed: boolean;
  dontAskAgain: boolean;
}> => {
  const { response, checkboxChecked } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'warning',
      buttons: [
        t('dialog.openingExternalProtocol.yes'),
        t('dialog.openingExternalProtocol.no'),
      ],
      defaultId: 1,
      title: t('dialog.openingExternalProtocol.title'),
      message: t('dialog.openingExternalProtocol.message', {
        protocol: url.protocol,
      }),
      detail: t('dialog.openingExternalProtocol.detail', {
        url: url.toString(),
      }),
      checkboxLabel: t('dialog.openingExternalProtocol.dontAskAgain'),
      checkboxChecked: false,
    }
  );

  return {
    allowed: response === 0,
    dontAskAgain: checkboxChecked,
  };
};

export const askForJitsiCaptureScreenPermission = async (
  url: URL,
  parentWindow?: BrowserWindow
): Promise<{
  allowed: boolean;
  dontAskAgain: boolean;
}> => {
  const { response, checkboxChecked } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'warning',
      buttons: [
        t('dialog.allowVideoCallCaptureScreen.yes'),
        t('dialog.allowVideoCallCaptureScreen.no'),
      ],
      defaultId: 1,
      title: t('dialog.allowVideoCallCaptureScreen.title'),
      message: t('dialog.allowVideoCallCaptureScreen.message'),
      detail: t('dialog.allowVideoCallCaptureScreen.detail', {
        url: url.toString(),
      }),
      checkboxLabel: t('dialog.allowVideoCallCaptureScreen.dontAskAgain'),
      checkboxChecked: false,
    }
  );

  return {
    allowed: response === 0,
    dontAskAgain: checkboxChecked,
  };
};

export const askForClearScreenCapturePermission = async (
  parentWindow?: BrowserWindow
): Promise<boolean> => {
  parentWindow?.show();

  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'question',
      buttons: [
        t('dialog.clearPermittedScreenCaptureServers.yes'),
        t('dialog.clearPermittedScreenCaptureServers.cancel'),
      ],
      defaultId: 1,
      title: t('dialog.clearPermittedScreenCaptureServers.title'),
      message: t('dialog.clearPermittedScreenCaptureServers.message'),
    }
  );

  return response === 0;
};

export const askForMediaPermissionSettings = async (
  permissionType: 'microphone' | 'camera' | 'both',
  parentWindow?: BrowserWindow
): Promise<boolean> => {
  parentWindow?.show();

  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'warning',
      buttons: [
        t('dialog.mediaPermission.openSettings'),
        t('dialog.mediaPermission.cancel'),
      ],
      defaultId: 0,
      title: t('dialog.mediaPermission.title'),
      message: t('dialog.mediaPermission.message', {
        permissionType: t(`dialog.mediaPermission.${permissionType}`),
      }),
      detail: t('dialog.mediaPermission.detail'),
    }
  );

  return response === 0;
};

export const showMicrophonePermissionDeniedMessage = async (
  actionType: 'initiateCall' | 'answerCall' | 'recordMessage',
  parentWindow?: BrowserWindow
): Promise<void> => {
  parentWindow?.show();

  const { response } = await dialog.showMessageBox(
    parentWindow ?? (await getRootWindow()),
    {
      type: 'warning',
      buttons: [
        t('dialog.microphonePermissionDenied.openSettings'),
        t('dialog.microphonePermissionDenied.cancel'),
      ],
      defaultId: 0,
      title: t('dialog.microphonePermissionDenied.title'),
      message: t('dialog.microphonePermissionDenied.message', {
        actionType: t(
          `dialog.microphonePermissionDenied.actionTypes.${actionType}`
        ),
      }),
      detail: t('dialog.microphonePermissionDenied.detail'),
    }
  );

  if (response === 0) {
    if (process.platform === 'darwin') {
      shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
      );
    } else if (process.platform === 'win32') {
      shell.openExternal('ms-settings:privacy-microphone');
    }
  }
};
