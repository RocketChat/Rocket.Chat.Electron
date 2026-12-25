import { Menu, clipboard } from 'electron';

import { handOffToAgent, isAgentEnabled } from '../../../agent/main/views';
import { isProtocolAllowed } from '../../../navigation/main';
import { findMessageIdAt } from '../../../servers/main/messageAt';
import {
  SPELL_CHECKING_LANGUAGE_TOGGLED,
  SPELL_CHECKING_TOGGLED,
} from '../../../spellChecking/actions';
import { dispatch } from '../../../store';
import { openExternal } from '../../../utils/browserLauncher';
import { createPopupMenuForServerView } from './popupMenu';

jest.mock('electron', () => ({
  Menu: {
    buildFromTemplate: jest.fn((template: unknown[]) => ({ template })),
  },
  clipboard: {
    write: jest.fn(),
  },
}));

let appLanguage = 'en';

jest.mock('i18next', () => ({
  t: (key: string, options?: { language?: string }) =>
    options?.language ? `${key} (${options.language})` : key,
  get language() {
    return appLanguage;
  },
}));

jest.mock('../../../navigation/main', () => ({
  isProtocolAllowed: jest.fn(),
}));

// The agent's "Send to agent" item shows only in Developer Mode.
jest.mock('../../../agent/main/views', () => ({
  isAgentEnabled: jest.fn(() => false),
  handOffToAgent: jest.fn(),
}));

jest.mock('../../../servers/main/messageAt', () => ({
  findMessageIdAt: jest.fn(async () => 'm1'),
}));

jest.mock('../../../todos/main/contextMenu', () => ({
  createTodoMenuTemplate: () => [],
}));

let agentSettings: { askAboutThread?: boolean; translateMessage?: boolean } =
  {};

jest.mock('../../../store', () => ({
  dispatch: jest.fn(),
  select: (selector: (state: unknown) => unknown) =>
    selector({
      servers: [{ url: 'https://chat.example.com/', webContentsId: 7 }],
      agentSettings,
    }),
}));

jest.mock('../../../utils/browserLauncher', () => ({
  openExternal: jest.fn(),
}));

type MenuTemplateItem = {
  label?: string;
  type?: string;
  enabled?: boolean;
  checked?: boolean;
  submenu?: MenuTemplateItem[];
  click?: (event?: { checked?: boolean }) => void | Promise<void>;
};

const asMenuTemplate = (menu: Menu): Array<MenuTemplateItem> =>
  (menu as unknown as { template: Array<MenuTemplateItem> }).template;

const setProcessPlatform = (value: NodeJS.Platform): void => {
  Object.defineProperty(process, 'platform', {
    configurable: true,
    value,
  });
};

const createWebContents = (defaults?: {
  spellCheckerLanguages?: string[];
  availableSpellCheckerLanguages?: string[];
  spellCheckerEnabled?: boolean;
}) => ({
  session: {
    isSpellCheckerEnabled: jest
      .fn()
      .mockReturnValue(defaults?.spellCheckerEnabled ?? true),
    availableSpellCheckerLanguages:
      defaults?.availableSpellCheckerLanguages ?? [],
    getSpellCheckerLanguages: jest
      .fn()
      .mockReturnValue(defaults?.spellCheckerLanguages ?? []),
  },
  replaceMisspelling: jest.fn(),
  downloadURL: jest.fn(),
  copyImageAt: jest.fn(),
});

describe('createPopupMenuForServerView', () => {
  const originalPlatform = process.platform;

  beforeEach(() => {
    jest.clearAllMocks();
    agentSettings = {};
    appLanguage = 'en';
  });

  afterEach(() => {
    setProcessPlatform(originalPlatform);
  });

  it('hands the message to the agent with the prompt that the user picks', async () => {
    jest.mocked(isAgentEnabled).mockReturnValueOnce(true);
    const menu = await createPopupMenuForServerView(
      {
        ...createWebContents(),
        id: 7,
        getURL: () => 'https://chat.example.com/channel/general',
      } as never,
      { x: 1, y: 2, selectionText: ' it broke ', editFlags: {} } as never
    );
    const items = asMenuTemplate(menu).find(
      ({ label }) => label === 'contextMenu.sendToAgent'
    )?.submenu;
    expect(items?.map(({ label }) => label)).toEqual([
      'contextMenu.agent.ask',
      'contextMenu.agent.summarize',
      'contextMenu.agent.reply',
      'contextMenu.agent.translate',
      'contextMenu.agent.thread',
    ]);

    await items?.[0].click?.();
    await items?.[2].click?.();

    const handedOff = {
      workspaceUrl: 'https://chat.example.com/',
      links: ['https://chat.example.com/channel/general?msg=m1'],
      quote: 'it broke',
    };
    expect(jest.mocked(handOffToAgent).mock.calls).toEqual([
      [{ ...handedOff, prompt: undefined }],
      [{ ...handedOff, prompt: 'contextMenu.agent.replyPrompt' }],
    ]);
  });

  it('starts a new conversation about the thread of the message', async () => {
    jest.mocked(isAgentEnabled).mockReturnValueOnce(true);
    const menu = await createPopupMenuForServerView(
      {
        ...createWebContents(),
        id: 7,
        getURL: () => 'https://chat.example.com/group/team/thread/t1',
      } as never,
      { x: 1, y: 2, selectionText: '', editFlags: {} } as never
    );
    const item = asMenuTemplate(menu)
      .find(({ label }) => label === 'contextMenu.sendToAgent')
      ?.submenu?.find(({ label }) => label === 'contextMenu.agent.thread');

    await item?.click?.();

    expect(jest.mocked(handOffToAgent).mock.calls).toEqual([
      [
        {
          workspaceUrl: 'https://chat.example.com/',
          links: ['https://chat.example.com/group/team/thread/t1?msg=m1'],
          quote: undefined,
          prompt: 'contextMenu.agent.threadPrompt',
          fresh: true,
        },
      ],
    ]);
  });

  it('starts a new conversation with the translate prompt in the app language', async () => {
    jest.mocked(isAgentEnabled).mockReturnValueOnce(true);
    appLanguage = 'pt-BR';
    const menu = await createPopupMenuForServerView(
      {
        ...createWebContents(),
        id: 7,
        getURL: () => 'https://chat.example.com/channel/general',
      } as never,
      { x: 1, y: 2, selectionText: ' bom dia ', editFlags: {} } as never
    );
    const items = asMenuTemplate(menu).find(
      ({ label }) => label === 'contextMenu.sendToAgent'
    )?.submenu;

    expect(items?.map(({ label }) => label)).toEqual([
      'contextMenu.agent.ask',
      'contextMenu.agent.summarize',
      'contextMenu.agent.reply',
      'contextMenu.agent.translate',
      'contextMenu.agent.thread',
    ]);

    await items?.[3].click?.();

    expect(jest.mocked(handOffToAgent).mock.calls).toEqual([
      [
        {
          workspaceUrl: 'https://chat.example.com/',
          links: ['https://chat.example.com/channel/general?msg=m1'],
          quote: 'bom dia',
          prompt: 'contextMenu.agent.translatePrompt (português (Brasil))',
          fresh: true,
        },
      ],
    ]);
  });

  it('leaves out Translate when its switch is off, as before the feature', async () => {
    jest.mocked(isAgentEnabled).mockReturnValueOnce(true);
    agentSettings = { translateMessage: false };
    const menu = await createPopupMenuForServerView(
      {
        ...createWebContents(),
        id: 7,
        getURL: () => 'https://chat.example.com/channel/general',
      } as never,
      { x: 1, y: 2, selectionText: '', editFlags: {} } as never
    );

    expect(
      asMenuTemplate(menu)
        .find(({ label }) => label === 'contextMenu.sendToAgent')
        ?.submenu?.map(({ label }) => label)
    ).toEqual([
      'contextMenu.agent.ask',
      'contextMenu.agent.summarize',
      'contextMenu.agent.reply',
      'contextMenu.agent.thread',
    ]);
  });

  it('leaves out Ask about this thread when its switch is off', async () => {
    jest.mocked(isAgentEnabled).mockReturnValueOnce(true);
    agentSettings = { askAboutThread: false };
    const menu = await createPopupMenuForServerView(
      {
        ...createWebContents(),
        id: 7,
        getURL: () => 'https://chat.example.com/channel/general',
      } as never,
      { x: 1, y: 2, selectionText: '', editFlags: {} } as never
    );

    expect(
      asMenuTemplate(menu)
        .find(({ label }) => label === 'contextMenu.sendToAgent')
        ?.submenu?.map(({ label }) => label)
    ).toEqual([
      'contextMenu.agent.ask',
      'contextMenu.agent.summarize',
      'contextMenu.agent.reply',
      'contextMenu.agent.translate',
    ]);
  });

  const agentItemsAt = async (params: object) => {
    jest.mocked(isAgentEnabled).mockReturnValueOnce(true);
    const menu = await createPopupMenuForServerView(
      {
        ...createWebContents(),
        id: 7,
        getURL: () => 'https://chat.example.com/channel/general',
      } as never,
      { x: 1, y: 2, selectionText: '', editFlags: {}, ...params } as never
    );
    return asMenuTemplate(menu).find(
      ({ label }) => label === 'contextMenu.sendToAgent'
    )?.submenu;
  };

  it('offers only the question about the room where there is no message, as on a date line', async () => {
    jest.mocked(findMessageIdAt).mockResolvedValueOnce(null);
    const items = await agentItemsAt({});
    expect(items?.map(({ label }) => label)).toEqual(['contextMenu.agent.ask']);

    await items?.[0].click?.();
    expect(handOffToAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        links: ['https://chat.example.com/channel/general'],
      })
    );
  });

  it.each([
    { linkURL: 'https://chat.example.com/channel/other' },
    { selectionText: 'bom dia' },
  ])('offers every item off a message for %j', async (params) => {
    jest.mocked(findMessageIdAt).mockResolvedValueOnce(null);
    expect(await agentItemsAt(params)).toHaveLength(5);
  });

  it('opens with every item when the page does not answer', async () => {
    jest
      .mocked(findMessageIdAt)
      .mockReturnValueOnce(new Promise(() => undefined));
    expect(await agentItemsAt({})).toHaveLength(5);
  });

  it('hands over the message and the page that were under the cursor when the menu opened', async () => {
    jest.mocked(isAgentEnabled).mockReturnValueOnce(true);
    // The lookup at build time finds m1; a lookup on click would find m2.
    jest.mocked(findMessageIdAt).mockResolvedValueOnce('m1');
    jest.mocked(findMessageIdAt).mockResolvedValue('m2');
    let url = 'https://chat.example.com/channel/general';
    const menu = await createPopupMenuForServerView(
      {
        ...createWebContents(),
        id: 7,
        getURL: () => url,
      } as never,
      { x: 1, y: 2, selectionText: '', editFlags: {} } as never
    );
    const items = asMenuTemplate(menu).find(
      ({ label }) => label === 'contextMenu.sendToAgent'
    )?.submenu;
    expect(findMessageIdAt).toHaveBeenCalledTimes(1);

    // The list scrolled, and the page moved to another room, while the menu was open.
    url = 'https://chat.example.com/channel/other';
    await items?.[0].click?.();

    expect(jest.mocked(handOffToAgent).mock.calls).toEqual([
      [
        {
          workspaceUrl: 'https://chat.example.com/',
          links: ['https://chat.example.com/channel/general?msg=m1'],
          quote: undefined,
          prompt: undefined,
        },
      ],
    ]);
    jest.mocked(findMessageIdAt).mockResolvedValue('m1');
  });

  it('builds editable menu with image/link entries and suggestion actions', async () => {
    setProcessPlatform('linux');

    const wc = createWebContents({
      availableSpellCheckerLanguages: ['en-US', 'fr'],
      spellCheckerLanguages: ['en-US'],
    });

    const menu = await createPopupMenuForServerView(
      wc as never,
      {
        isEditable: true,
        dictionarySuggestions: [
          'alpha',
          'beta',
          'gamma',
          'delta',
          'epsilon',
          'zeta',
          'eta',
          'theta',
        ],
        mediaType: 'image',
        srcURL: 'https://example.test/image.png',
        x: 12,
        y: 34,
        linkURL: 'https://example.test/doc',
        linkText: 'Example',
        editFlags: {
          canUndo: true,
          canRedo: false,
          canCut: true,
          canCopy: true,
          canPaste: true,
          canSelectAll: true,
        },
      } as never
    );

    const template = asMenuTemplate(menu);

    expect(Menu.buildFromTemplate).toHaveBeenCalledTimes(1);
    expect(template[0]?.label).toBe('alpha');
    expect(template[0]?.click).toBeDefined();
    template[0]?.click?.();
    expect(wc.replaceMisspelling).toHaveBeenCalledWith('alpha');

    const moreSuggestionsItem = template.find(
      (entry) => entry.label === 'contextMenu.moreSpellingSuggestions'
    );
    expect(moreSuggestionsItem?.submenu?.length).toBe(2);
    moreSuggestionsItem?.submenu?.[0]?.click?.();
    expect(wc.replaceMisspelling).toHaveBeenCalledWith('eta');

    const saveImageItem = template.find(
      (entry) => entry.label === 'contextMenu.saveImageAs'
    );
    saveImageItem?.click?.();
    expect(wc.downloadURL).toHaveBeenCalledWith(
      'https://example.test/image.png'
    );

    const copyImageItem = template.find(
      (entry) => entry.label === 'contextMenu.copyImage'
    );
    copyImageItem?.click?.();
    expect(wc.copyImageAt).toHaveBeenCalledWith(12, 34);

    const spellLanguageMenu = template.find(
      (entry) => entry.label === 'contextMenu.spellingLanguages'
    );
    expect(spellLanguageMenu?.submenu?.map((entry) => entry.label)).toEqual([
      'en-US',
      'fr',
    ]);

    const openLink = template.find(
      (entry) => entry.label === 'contextMenu.openLink'
    )?.click;

    (isProtocolAllowed as jest.Mock).mockResolvedValue(true);
    await openLink?.();
    expect(isProtocolAllowed).toHaveBeenCalledWith('https://example.test/doc');
    expect(openExternal).toHaveBeenCalledWith('https://example.test/doc');

    const copyLinkText = template.find(
      (entry) => entry.label === 'contextMenu.copyLinkText'
    );
    copyLinkText?.click?.();
    expect(clipboard.write).toHaveBeenCalledWith({
      text: 'Example',
      bookmark: 'Example',
    });

    const copyLinkAddress = template.find(
      (entry) => entry.label === 'contextMenu.copyLinkAddress'
    );
    copyLinkAddress?.click?.();
    expect(clipboard.write).toHaveBeenCalledWith({
      text: 'https://example.test/doc',
      bookmark: 'Example',
    });

    expect(template[template.length - 1].label).toBe('contextMenu.selectAll');
  });

  it('shows the darwin spelling checkbox and ignores blocked links', async () => {
    setProcessPlatform('darwin');
    (isProtocolAllowed as jest.Mock).mockResolvedValue(false);

    const wc = createWebContents({
      availableSpellCheckerLanguages: ['en-US'],
      spellCheckerLanguages: ['en-US'],
      spellCheckerEnabled: false,
    });

    const menu = await createPopupMenuForServerView(
      wc as never,
      {
        isEditable: true,
        dictionarySuggestions: undefined,
        mediaType: 'none',
        srcURL: 'https://example.test/image.png',
        x: 0,
        y: 0,
        linkURL: 'https://example.test',
        linkText: '',
        editFlags: {
          canUndo: false,
          canRedo: false,
          canCut: false,
          canCopy: false,
          canPaste: false,
          canSelectAll: false,
        },
      } as never
    );

    const template = asMenuTemplate(menu);

    const spellCheckbox = template.find(
      (entry) => entry.label === 'contextMenu.spelling'
    );

    expect(spellCheckbox).toMatchObject({ type: 'checkbox', checked: false });
    spellCheckbox?.click?.({ checked: true });
    expect(dispatch).toHaveBeenCalledWith({
      type: SPELL_CHECKING_TOGGLED,
      payload: true,
    });

    const linkHandler = template.find(
      (entry) => entry.label === 'contextMenu.openLink'
    )?.click as unknown as () => Promise<void>;

    expect(typeof linkHandler).toBe('function');
    await linkHandler();

    expect(openExternal).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({
      type: SPELL_CHECKING_TOGGLED,
      payload: true,
    });
  });

  it('opens allowed links and triggers copy actions', async () => {
    setProcessPlatform('linux');
    (isProtocolAllowed as jest.Mock).mockResolvedValue(true);

    const wc = createWebContents({
      availableSpellCheckerLanguages: ['en-US'],
      spellCheckerLanguages: ['en-US'],
    });

    const menu = await createPopupMenuForServerView(
      wc as never,
      {
        isEditable: true,
        dictionarySuggestions: [],
        mediaType: 'none',
        srcURL: '',
        x: 0,
        y: 0,
        linkURL: 'https://example.test/resource',
        linkText: 'Example',
        editFlags: {
          canUndo: false,
          canRedo: true,
          canCut: false,
          canCopy: false,
          canPaste: true,
          canSelectAll: true,
        },
      } as never
    );

    const template = asMenuTemplate(menu);
    const openLink = template.find(
      (entry) => entry.label === 'contextMenu.openLink'
    )?.click as unknown as () => Promise<void>;

    const copyText = template.find(
      (entry) => entry.label === 'contextMenu.copyLinkText'
    )?.click as unknown as () => void;

    await openLink();
    copyText();

    expect(isProtocolAllowed).toHaveBeenCalledWith(
      'https://example.test/resource'
    );
    expect(openExternal).toHaveBeenCalledWith('https://example.test/resource');
    expect(clipboard.write).toHaveBeenCalledWith({
      text: 'Example',
      bookmark: 'Example',
    });
  });

  it('handles empty context menu branches without images, links, or suggestions', async () => {
    setProcessPlatform('linux');

    const wc = createWebContents({
      availableSpellCheckerLanguages: [],
      spellCheckerLanguages: ['en-US'],
    });

    const menu = await createPopupMenuForServerView(
      wc as never,
      {
        isEditable: true,
        dictionarySuggestions: [],
        availableSpellCheckerLanguages: ['en-US'],
        spellCheckerLanguages: ['en-US'],
        mediaType: 'none',
        srcURL: '',
        x: 0,
        y: 0,
        linkURL: undefined,
        linkText: undefined,
        editFlags: {
          canUndo: false,
          canRedo: false,
          canCut: false,
          canCopy: false,
          canPaste: false,
          canSelectAll: false,
        },
      } as never
    );

    const template = asMenuTemplate(menu);

    expect(template).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'contextMenu.noSpellingSuggestions' }),
        expect.objectContaining({ label: 'contextMenu.undo', enabled: false }),
        expect.objectContaining({
          label: 'contextMenu.selectAll',
          enabled: false,
        }),
      ])
    );
    expect(
      template.some((entry) => entry.label === 'contextMenu.saveImageAs')
    ).toBe(false);
    expect(
      template.some((entry) => entry.label === 'contextMenu.openLink')
    ).toBe(false);
  });

  it('skips spellchecking items when the context is not editable', async () => {
    setProcessPlatform('linux');

    const wc = createWebContents({
      availableSpellCheckerLanguages: ['en-US'],
      spellCheckerLanguages: ['en-US'],
    });

    const menu = await createPopupMenuForServerView(
      wc as never,
      {
        isEditable: false,
        dictionarySuggestions: ['alpha'],
        mediaType: 'none',
        srcURL: '',
        x: 0,
        y: 0,
        linkURL: undefined,
        linkText: undefined,
        editFlags: {
          canUndo: true,
          canRedo: true,
          canCut: true,
          canCopy: true,
          canPaste: true,
          canSelectAll: true,
        },
      } as never
    );

    const template = asMenuTemplate(menu);
    expect(
      template.some((entry) => entry.label === 'contextMenu.spellingLanguages')
    ).toBe(false);
    expect(
      template.some((entry) => entry.label === 'contextMenu.spelling')
    ).toBe(false);
    expect(
      template.some(
        (entry) => entry.label === 'contextMenu.noSpellingSuggestions'
      )
    ).toBe(false);
  });

  it.each(['win32', 'linux'] as const)(
    'offers one spelling checkbox that turns spell check off on %s',
    async (platform) => {
      setProcessPlatform(platform);

      const wc = createWebContents({
        availableSpellCheckerLanguages: ['en-US', 'de-DE'],
        spellCheckerLanguages: ['en-US', 'de-DE'],
      });

      const template = asMenuTemplate(
        await createPopupMenuForServerView(
          wc as never,
          {
            isEditable: true,
            dictionarySuggestions: [],
            mediaType: 'none',
            srcURL: '',
            x: 0,
            y: 0,
            editFlags: {},
          } as never
        )
      );

      const spellCheckbox = template.find(
        (entry) => entry.label === 'contextMenu.spelling'
      );
      expect(spellCheckbox).toMatchObject({ type: 'checkbox', checked: true });
      spellCheckbox?.click?.({ checked: false });
      expect(dispatch).toHaveBeenCalledWith({
        type: SPELL_CHECKING_TOGGLED,
        payload: false,
      });
    }
  );

  it('hides suggestions and disables languages while spell check is off', async () => {
    setProcessPlatform('win32');

    const wc = createWebContents({
      availableSpellCheckerLanguages: ['en-US'],
      spellCheckerLanguages: ['en-US'],
      spellCheckerEnabled: false,
    });

    const template = asMenuTemplate(
      await createPopupMenuForServerView(
        wc as never,
        {
          isEditable: true,
          dictionarySuggestions: ['alpha'],
          mediaType: 'none',
          srcURL: '',
          x: 0,
          y: 0,
          editFlags: {},
        } as never
      )
    );

    expect(template.some((entry) => entry.label === 'alpha')).toBe(false);
    expect(
      template.find((entry) => entry.label === 'contextMenu.spelling')
    ).toMatchObject({ checked: false });
    expect(
      template.find((entry) => entry.label === 'contextMenu.spellingLanguages')
    ).toMatchObject({ enabled: false });
  });

  it('fires spell-check language toggles for non-darwin', async () => {
    setProcessPlatform('linux');

    const wc = createWebContents({
      availableSpellCheckerLanguages: ['en-US', 'fr'],
      spellCheckerLanguages: ['en-US'],
    });

    const menu = await createPopupMenuForServerView(
      wc as never,
      {
        isEditable: true,
        dictionarySuggestions: ['alpha', 'beta'],
        mediaType: 'none',
        srcURL: '',
        x: 0,
        y: 0,
        linkURL: '',
        linkText: '',
        editFlags: {
          canUndo: true,
          canRedo: true,
          canCut: true,
          canCopy: true,
          canPaste: true,
          canSelectAll: true,
        },
      } as never
    );

    const template = asMenuTemplate(menu);
    const languageMenu = template.find(
      (entry) => entry.label === 'contextMenu.spellingLanguages'
    );
    const english = languageMenu?.submenu?.find(
      (entry) => entry.label === 'en-US' && entry.type === 'checkbox'
    );
    const french = languageMenu?.submenu?.find(
      (entry) => entry.label === 'fr' && entry.type === 'checkbox'
    );

    expect(english?.checked).toBe(true);
    expect(french?.checked).toBe(false);

    english?.click?.({ checked: false });
    expect(dispatch).toHaveBeenCalledWith({
      type: SPELL_CHECKING_LANGUAGE_TOGGLED,
      payload: {
        name: 'en-US',
        enabled: false,
      },
    });
  });

  it('uses default edit flags and win32 redo shortcut', async () => {
    setProcessPlatform('win32');
    const wc = createWebContents({
      availableSpellCheckerLanguages: ['en-US'],
      spellCheckerLanguages: [],
    });

    const menu = await createPopupMenuForServerView(
      wc as never,
      {
        isEditable: true,
        dictionarySuggestions: [],
        mediaType: 'none',
        srcURL: '',
        x: 0,
        y: 0,
        linkURL: undefined,
        linkText: undefined,
        editFlags: {},
      } as never
    );

    const template = asMenuTemplate(menu);
    const redoItem = template.find(
      (entry) => entry.label === 'contextMenu.redo'
    );
    expect(redoItem).toMatchObject({
      accelerator: 'Control+Y',
      enabled: false,
    });
  });
});
