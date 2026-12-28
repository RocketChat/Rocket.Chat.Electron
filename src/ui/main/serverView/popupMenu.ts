import type {
  ContextMenuParams,
  MenuItemConstructorOptions,
  WebContents,
} from 'electron';
import { clipboard, Menu } from 'electron';
import i18next from 'i18next';

import { linkForContextMenu } from '../../../agent/common';
import { handOffToAgent, isAgentEnabled } from '../../../agent/main/views';
import { isProtocolAllowed } from '../../../navigation/main';
import { findMessageIdAt } from '../../../servers/main/messageAt';
import {
  SPELL_CHECKING_LANGUAGE_TOGGLED,
  SPELL_CHECKING_TOGGLED,
} from '../../../spellChecking/actions';
import { dispatch, select } from '../../../store';
import { createTodoMenuTemplate } from '../../../todos/main/contextMenu';
import { openExternal } from '../../../utils/browserLauncher';

const t = i18next.t.bind(i18next);

const createSpellCheckingMenuTemplate = (
  serverViewWebContents: WebContents,
  { isEditable, dictionarySuggestions }: ContextMenuParams
): MenuItemConstructorOptions[] => {
  if (!isEditable) {
    return [];
  }

  const { availableSpellCheckerLanguages } = serverViewWebContents.session;
  const spellCheckerLanguages =
    serverViewWebContents.session.getSpellCheckerLanguages();
  const isSpellCheckerEnabled =
    serverViewWebContents.session.isSpellCheckerEnabled();

  const spellCheckingToggle: MenuItemConstructorOptions = {
    label: t('contextMenu.spelling'),
    type: 'checkbox',
    checked: isSpellCheckerEnabled,
    click: ({ checked }) => {
      dispatch({
        type: SPELL_CHECKING_TOGGLED,
        payload: checked,
      });
    },
  };

  return [
    ...(isSpellCheckerEnabled && dictionarySuggestions
      ? ([
          ...(dictionarySuggestions.length === 0
            ? [
                {
                  label: t('contextMenu.noSpellingSuggestions'),
                  enabled: false,
                },
              ]
            : dictionarySuggestions
                .slice(0, 6)
                .map<MenuItemConstructorOptions>((dictionarySuggestion) => ({
                  label: dictionarySuggestion,
                  click: () => {
                    serverViewWebContents.replaceMisspelling(
                      dictionarySuggestion
                    );
                  },
                }))),
          ...(dictionarySuggestions.length > 6
            ? [
                {
                  label: t('contextMenu.moreSpellingSuggestions'),
                  submenu: dictionarySuggestions
                    .slice(6)
                    .map<MenuItemConstructorOptions>(
                      (dictionarySuggestion) => ({
                        label: dictionarySuggestion,
                        click: () => {
                          serverViewWebContents.replaceMisspelling(
                            dictionarySuggestion
                          );
                        },
                      })
                    ),
                },
              ]
            : []),
          { type: 'separator' },
        ] as MenuItemConstructorOptions[])
      : []),
    ...((process.platform === 'darwin'
      ? [spellCheckingToggle]
      : [
          spellCheckingToggle,
          {
            label: t('contextMenu.spellingLanguages'),
            enabled:
              isSpellCheckerEnabled &&
              availableSpellCheckerLanguages.length > 0,
            submenu: [
              ...availableSpellCheckerLanguages.map<MenuItemConstructorOptions>(
                (availableSpellCheckerLanguage) => ({
                  label: availableSpellCheckerLanguage,
                  type: 'checkbox',
                  checked: spellCheckerLanguages.includes(
                    availableSpellCheckerLanguage
                  ),
                  click: ({ checked }) => {
                    dispatch({
                      type: SPELL_CHECKING_LANGUAGE_TOGGLED,
                      payload: {
                        name: availableSpellCheckerLanguage,
                        enabled: checked,
                      },
                    });
                  },
                })
              ),
            ],
          },
        ]) as MenuItemConstructorOptions[]),
    { type: 'separator' },
  ];
};

const createImageMenuTemplate = (
  serverViewWebContents: WebContents,
  { mediaType, srcURL, x, y }: ContextMenuParams
): MenuItemConstructorOptions[] =>
  mediaType === 'image'
    ? [
        {
          label: t('contextMenu.saveImageAs'),
          click: () => serverViewWebContents.downloadURL(srcURL),
        },
        {
          label: t('contextMenu.copyImage'),
          click: () => serverViewWebContents.copyImageAt(x, y),
        },
        { type: 'separator' },
      ]
    : [];

const createLinkMenuTemplate = (
  _serverViewWebContents: WebContents,
  { linkURL, linkText }: ContextMenuParams
): MenuItemConstructorOptions[] =>
  linkURL
    ? [
        {
          label: t('contextMenu.openLink'),
          click: () => {
            isProtocolAllowed(linkURL).then((allowed) => {
              if (!allowed) {
                return;
              }

              openExternal(linkURL);
            });
          },
        },
        {
          label: t('contextMenu.copyLinkText'),
          click: () => clipboard.write({ text: linkText, bookmark: linkText }),
          enabled: !!linkText,
        },
        {
          label: t('contextMenu.copyLinkAddress'),
          click: () => clipboard.write({ text: linkURL, bookmark: linkText }),
        },
        { type: 'separator' },
      ]
    : [];

// A page that does not answer must not keep the menu closed.
const LOOKUP_WAIT_MS = 300;

const createAgentMenuTemplate = async (
  serverViewWebContents: WebContents,
  { x, y, linkURL, selectionText }: ContextMenuParams
): Promise<MenuItemConstructorOptions[]> => {
  if (!isAgentEnabled()) return [];
  const workspaceUrl = select(({ servers }) =>
    servers.find(
      ({ webContentsId }) => webContentsId === serverViewWebContents.id
    )
  )?.url;
  if (!workspaceUrl) return [];
  // Started with the menu, not on click: the list can scroll while the menu is open.
  const pageUrl = serverViewWebContents.getURL();
  const lookup = findMessageIdAt(serverViewWebContents, x, y).catch(() => null);
  // The prompt waits in the composer, so the user can change it before it goes out.
  const send = (prompt?: string, fresh?: true) => async () => {
    const messageId = await lookup;
    handOffToAgent({
      workspaceUrl,
      links: [
        linkForContextMenu({
          pageUrl,
          messageId,
          linkUrl: linkURL,
        }),
      ],
      quote: selectionText.trim() || undefined,
      prompt,
      fresh,
    });
  };
  const found = await Promise.race([
    lookup,
    new Promise<undefined>((resolve) => {
      setTimeout(resolve, LOOKUP_WAIT_MS, undefined);
    }),
  ]);
  // On a date line or an empty place of the room there is nothing to summarize, answer or translate.
  const isRoomOnly = found === null && !linkURL && !selectionText.trim();
  const ask = { label: t('contextMenu.agent.ask'), click: send() };
  if (isRoomOnly) {
    return [{ label: t('contextMenu.sendToAgent'), submenu: [ask] }];
  }
  const askAboutThread = select(
    ({ agentSettings }) => agentSettings.askAboutThread ?? true
  );
  const translateMessage = select(
    ({ agentSettings }) => agentSettings.translateMessage ?? true
  );
  return [
    {
      label: t('contextMenu.sendToAgent'),
      submenu: [
        ask,
        {
          label: t('contextMenu.agent.summarize'),
          click: send(t('contextMenu.agent.summarizePrompt')),
        },
        {
          label: t('contextMenu.agent.reply'),
          click: send(t('contextMenu.agent.replyPrompt')),
        },
        ...(translateMessage
          ? [
              {
                label: t('contextMenu.agent.translate'),
                // The language name is in the app's own language, so the agent knows the target.
                // A translation is a task of its own, so it gets a new conversation.
                click: send(
                  t('contextMenu.agent.translatePrompt', {
                    language: new Intl.DisplayNames(i18next.language, {
                      type: 'language',
                    }).of(i18next.language),
                  }),
                  true
                ),
              },
            ]
          : []),
        ...(askAboutThread
          ? [
              {
                label: t('contextMenu.agent.thread'),
                // A thread is a task of its own, so it gets a new conversation.
                click: send(t('contextMenu.agent.threadPrompt'), true),
              },
            ]
          : []),
      ],
    },
  ];
};

const createDefaultMenuTemplate = (
  _serverViewWebContents: WebContents,
  {
    editFlags: {
      canUndo = false,
      canRedo = false,
      canCut = false,
      canCopy = false,
      canPaste = false,
      canSelectAll = false,
    },
  }: ContextMenuParams
): MenuItemConstructorOptions[] => [
  {
    label: t('contextMenu.undo'),
    role: 'undo',
    accelerator: 'CommandOrControl+Z',
    enabled: canUndo,
  },
  {
    label: t('contextMenu.redo'),
    role: 'redo',
    accelerator:
      process.platform === 'win32' ? 'Control+Y' : 'CommandOrControl+Shift+Z',
    enabled: canRedo,
  },
  { type: 'separator' },
  {
    label: t('contextMenu.cut'),
    role: 'cut',
    accelerator: 'CommandOrControl+X',
    enabled: canCut,
  },
  {
    label: t('contextMenu.copy'),
    role: 'copy',
    accelerator: 'CommandOrControl+C',
    enabled: canCopy,
  },
  {
    label: t('contextMenu.paste'),
    role: 'paste',
    accelerator: 'CommandOrControl+V',
    enabled: canPaste,
  },
  {
    label: t('contextMenu.selectAll'),
    role: 'selectAll',
    accelerator: 'CommandOrControl+A',
    enabled: canSelectAll,
  },
];

export const createPopupMenuForServerView = async (
  serverViewWebContents: WebContents,
  params: ContextMenuParams
): Promise<Menu> => {
  // Before the wait of the agent items: it looks up the message under the cursor too.
  const todoItems = createTodoMenuTemplate(serverViewWebContents, params);
  const messageActions = [
    ...(await createAgentMenuTemplate(serverViewWebContents, params)),
    ...todoItems,
  ];
  return Menu.buildFromTemplate([
    ...createSpellCheckingMenuTemplate(serverViewWebContents, params),
    ...createImageMenuTemplate(serverViewWebContents, params),
    ...createLinkMenuTemplate(serverViewWebContents, params),
    ...(messageActions.length > 0
      ? [...messageActions, { type: 'separator' as const }]
      : []),
    ...createDefaultMenuTemplate(serverViewWebContents, params),
  ]);
};
