import { Notification } from 'electron';

import {
  NOTIFICATIONS_NOTIFICATION_ACTIONED,
  NOTIFICATIONS_NOTIFICATION_CLICKED,
  NOTIFICATIONS_NOTIFICATION_REPLIED,
} from './actions';
import { handleNotificationActivation, setupNotifications } from './main';

const originalPlatform = process.platform;

let notificationInstances: any[] = [];
let mockConstructorError: Error | undefined;

jest.mock('electron', () => {
  class MockNotification {
    static handleActivation = jest.fn();

    options: any;

    listeners: Record<string, ((...args: any[]) => void)[]> = {};

    constructor(options: any) {
      if (mockConstructorError) {
        throw mockConstructorError;
      }
      // Electron throws the same error on Windows.
      if (process.platform === 'win32' && options.id?.length > 64) {
        throw new Error(
          'Notification id exceeds Windows limit of 64 UTF-16 characters'
        );
      }
      this.options = options;
      Object.assign(this, {
        title: options.title,
        body: options.body,
        silent: options.silent,
        hasReply: options.hasReply,
        actions: options.actions ?? [],
      });
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      notificationInstances.push(this);
    }

    addListener(event: string, handler: (...args: any[]) => void): void {
      this.listeners[event] = this.listeners[event] || [];
      this.listeners[event].push(handler);
    }

    show = jest.fn();

    close = jest.fn();

    removeAllListeners = jest.fn();
  }

  return {
    Notification: MockNotification,
    nativeImage: { createFromDataURL: jest.fn() },
  };
});

const mockWriteFile = jest.fn();

jest.mock('fs/promises', () => ({
  mkdir: jest.fn(),
  writeFile: (...args: unknown[]) => mockWriteFile(...args),
}));

jest.mock('../ipc/main', () => ({
  invoke: jest.fn(),
}));

jest.mock('../ui/main/rootWindow', () => ({
  getRootWindow: jest.fn(),
}));

jest.mock('../ui/main/serverView', () => ({
  getServerUrlByWebContentsId: jest.fn(() => 'https://example.com'),
}));

jest.mock('./attentionDrawing', () => ({
  __esModule: true,
  default: { drawAttention: jest.fn(), stopAttention: jest.fn() },
}));

const mockNotificationsWarn = jest.fn();
const mockNotificationsError = jest.fn();

jest.mock('../logging/scopes', () => ({
  loggers: {
    notifications: {
      warn: (...args: any[]) => mockNotificationsWarn(...args),
      error: (...args: any[]) => mockNotificationsError(...args),
    },
  },
}));

jest.mock('i18next', () => ({
  t: (key: string) => (key === 'notifications.reply' ? 'Antworten' : key),
}));

const listeners = new Map<string, (action: any) => void | Promise<void>>();

const mockDispatch = jest.fn();
const mockDispatchSingle = jest.fn();
const mockSelect = jest.fn((_selector?: any) => true);

jest.mock('../store', () => ({
  dispatch: (action: any) => mockDispatch(action),
  dispatchSingle: (action: any) => mockDispatchSingle(action),
  select: (selector: any) => mockSelect(selector),
  listen: (type: string, listener: (action: any) => void) => {
    listeners.set(type, listener);
    return () => listeners.delete(type);
  },
}));

describe('notifications/main win32 activation routing', () => {
  beforeAll(() => {
    Object.defineProperty(process, 'platform', {
      value: 'win32',
      writable: true,
      configurable: true,
    });
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      writable: true,
      configurable: true,
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    listeners.clear();
    notificationInstances = [];
    mockConstructorError = undefined;
    mockSelect.mockReturnValue(true);
    setupNotifications();
  });

  const createTestNotification = async (
    id: string,
    ipcMeta: any = { type: 'single', webContentsId: 7 }
  ): Promise<void> => {
    const createRequested = listeners.get('notifications/create-requested');
    expect(createRequested).toBeDefined();
    await createRequested!({
      type: 'notifications/create-requested',
      payload: { title: 'Hello', tag: id, canReply: true },
      meta: { id: 'req-1' },
      ipcMeta,
    });
  };

  it('registers Notification.handleActivation on win32', () => {
    expect(Notification.handleActivation).toHaveBeenCalledWith(
      handleNotificationActivation
    );
  });

  it('gives a reply toast a translated reply button with the activation arguments Electron uses', async () => {
    await createTestNotification('reply-xml');

    const { toastXml } = notificationInstances[0].options;
    expect(toastXml).toContain('content="Antworten" hint-inputId="reply"');
    expect(toastXml).toContain('arguments="type=reply&amp;tag=reply-xml"');
  });

  it('keeps the newest text when an earlier toast update finishes last', async () => {
    const { nativeImage } = jest.requireMock('electron');
    nativeImage.createFromDataURL.mockReturnValue({
      isEmpty: () => false,
      toPNG: () => Buffer.from('png'),
    });
    let finishIconWrite!: () => void;
    mockWriteFile.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishIconWrite = resolve;
      })
    );

    await createTestNotification('reply-race');
    const createRequested = listeners.get('notifications/create-requested')!;
    const update = (payload: Record<string, unknown>) =>
      createRequested({
        type: 'notifications/create-requested',
        payload: { tag: 'reply-race', ...payload },
        meta: { id: 'req-2' },
        ipcMeta: { type: 'single', webContentsId: 7 },
      });

    const earlier = update({
      title: 'First',
      icon: 'data:image/png;base64,AA==',
    });
    await new Promise((resolve) => setImmediate(resolve));
    await update({ title: 'Second' });
    finishIconWrite();
    await earlier;

    expect(notificationInstances[0].toastXml).toContain('<text>Second</text>');
  });

  it('writes a toast icon owner-only', async () => {
    const { nativeImage } = jest.requireMock('electron');
    nativeImage.createFromDataURL.mockReturnValue({
      isEmpty: () => false,
      toPNG: () => Buffer.from('png'),
    });
    await createTestNotification('icon-mode');
    await listeners.get('notifications/create-requested')!({
      type: 'notifications/create-requested',
      payload: {
        tag: 'icon-mode',
        title: 'Icon',
        icon: 'data:image/png;base64,AA==',
      },
      meta: { id: 'req-icon' },
      ipcMeta: { type: 'single', webContentsId: 7 },
    });

    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.stringMatching(/\.png$/),
      expect.any(Buffer),
      { mode: 0o600 }
    );
  });

  it('does not show again a toast that was closed during an update', async () => {
    const { nativeImage } = jest.requireMock('electron');
    nativeImage.createFromDataURL.mockReturnValue({
      isEmpty: () => false,
      toPNG: () => Buffer.from('png'),
    });
    let finishIconWrite!: () => void;
    mockWriteFile.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishIconWrite = resolve;
      })
    );

    await createTestNotification('reply-closed');
    const instance = notificationInstances[0];
    instance.show.mockClear();
    const update = listeners.get('notifications/create-requested')!({
      type: 'notifications/create-requested',
      payload: {
        tag: 'reply-closed',
        title: 'Later',
        icon: 'data:image/png;base64,AA==',
      },
      meta: { id: 'req-2' },
      ipcMeta: { type: 'single', webContentsId: 7 },
    });
    await new Promise((resolve) => setImmediate(resolve));
    instance.listeners.close[0]();
    finishIconWrite();
    await update;

    expect(instance.show).not.toHaveBeenCalled();
  });

  it('keeps the icon of a new toast when a closed toast with the same tag finishes its update', async () => {
    const { nativeImage } = jest.requireMock('electron');
    nativeImage.createFromDataURL.mockReturnValue({
      isEmpty: () => false,
      toPNG: () => Buffer.from('png'),
    });
    let finishIconWrite!: () => void;
    mockWriteFile.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishIconWrite = resolve;
      })
    );
    const createRequested = listeners.get('notifications/create-requested')!;
    const send = (payload: Record<string, unknown>) =>
      createRequested({
        type: 'notifications/create-requested',
        payload: { tag: 'reply-reused', canReply: true, ...payload },
        meta: { id: 'req-2' },
        ipcMeta: { type: 'single', webContentsId: 7 },
      });

    await send({ title: 'Old' });
    const closed = notificationInstances[0];
    const staleUpdate = send({
      title: 'Old again',
      icon: 'data:image/png;base64,AA==',
    });
    await new Promise((resolve) => setImmediate(resolve));
    closed.listeners.close[0]();
    await send({ title: 'New', icon: 'data:image/png;base64,AA==' });
    finishIconWrite();
    await staleUpdate;
    await send({ title: 'New again' });

    const current = notificationInstances[1];
    expect(current.toastXml).toContain('<text>New again</text>');
    expect(current.toastXml).toContain('<image ');
  });

  describe('a tag longer than the Windows limit of 64 characters', () => {
    // The module keeps its state between tests, so each test uses its own tag.
    const longTagFor = (name: string) => `${name}-${'x'.repeat(100)}`;

    it('gives Windows a short id and keeps the tag for the app', async () => {
      const longTag = longTagFor('short-id');
      await createTestNotification(longTag);

      const nativeId = notificationInstances[0].options.id;
      expect(nativeId.length).toBeLessThanOrEqual(64);
      expect(notificationInstances[0].options.toastXml).toContain(
        `arguments="type=reply&amp;tag=${nativeId}"`
      );
      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'notifications/create-responded',
          payload: longTag,
        })
      );
    });

    it('gives the same tag the same short id, so an update and a replace still work', async () => {
      const longTag = longTagFor('same-id');
      await createTestNotification(longTag);
      await createTestNotification(longTag);
      expect(notificationInstances).toHaveLength(1);

      notificationInstances[0].listeners.close[0]();
      await createTestNotification(longTag);

      expect(notificationInstances).toHaveLength(2);
      expect(notificationInstances[1].options.id).toBe(
        notificationInstances[0].options.id
      );
    });

    it('routes a reply that carries the short id to the view of the notification', async () => {
      const longTag = longTagFor('reply');
      await createTestNotification(longTag);
      const nativeId = notificationInstances[0].options.id;

      handleNotificationActivation({
        type: 'reply',
        arguments: `type=reply&tag=${nativeId}`,
        reply: 'hello there',
      } as any);

      expect(mockDispatchSingle).toHaveBeenCalledWith(
        expect.objectContaining({
          type: NOTIFICATIONS_NOTIFICATION_REPLIED,
          payload: { id: longTag, reply: 'hello there' },
          ipcMeta: { type: 'single', webContentsId: 7 },
        })
      );
      expect(mockNotificationsWarn).not.toHaveBeenCalled();
    });

    it('broadcasts the tag, not the short id, after its routing entry is evicted', async () => {
      const longTag = longTagFor('evicted');
      await createTestNotification(longTag);
      const nativeId = notificationInstances[0].options.id;
      await Array.from({ length: 201 }, (_, i) => `other-${i}`).reduce(
        (previous, tag) => previous.then(() => createTestNotification(tag)),
        Promise.resolve<unknown>(undefined)
      );

      handleNotificationActivation({
        type: 'reply',
        arguments: `type=reply&tag=${nativeId}`,
        reply: 'late reply',
      } as any);

      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: NOTIFICATIONS_NOTIFICATION_REPLIED,
          payload: { id: longTag, reply: 'late reply' },
        })
      );
    });
  });

  it('logs a notification that Electron rejects and still answers the request', async () => {
    const error = new Error('rejected');
    mockConstructorError = error;

    await expect(createTestNotification('rejected-tag')).resolves.toBe(
      undefined
    );

    expect(mockNotificationsError).toHaveBeenCalledWith(
      'could not create notification',
      'rejected-tag',
      error
    );
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'notifications/create-responded',
        payload: 'rejected-tag',
      })
    );
  });

  it('dispatches NOTIFICATIONS_NOTIFICATION_REPLIED for a reply activation', async () => {
    await createTestNotification('reply-abc123');

    handleNotificationActivation({
      type: 'reply',
      arguments: 'type=reply&tag=reply-abc123',
      reply: 'hello there',
    } as any);

    expect(mockDispatchSingle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NOTIFICATIONS_NOTIFICATION_REPLIED,
        payload: { id: 'reply-abc123', reply: 'hello there' },
      })
    );
  });

  it('dispatches NOTIFICATIONS_NOTIFICATION_ACTIONED for an action activation', async () => {
    await createTestNotification('action-abc123');

    handleNotificationActivation({
      type: 'action',
      arguments: 'type=action&tag=action-abc123',
      actionIndex: 2,
    } as any);

    expect(mockDispatchSingle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NOTIFICATIONS_NOTIFICATION_ACTIONED,
        payload: { id: 'action-abc123', index: 2 },
      })
    );
  });

  it('attaches the instance click listener on win32 with handleActivation available, and firing it dispatches NOTIFICATIONS_NOTIFICATION_CLICKED', async () => {
    await createTestNotification('click-abc123');

    const instance = notificationInstances[0];
    expect(instance.listeners.click).toBeDefined();

    instance.listeners.click[0]();

    expect(mockDispatchSingle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NOTIFICATIONS_NOTIFICATION_CLICKED,
        payload: expect.objectContaining({
          id: 'click-abc123',
          serverUrl: 'https://example.com',
        }),
      })
    );
  });

  it('preserves the category for a root click on a card retained past close', async () => {
    const createRequested = listeners.get('notifications/create-requested');
    expect(createRequested).toBeDefined();
    await createRequested!({
      type: 'notifications/create-requested',
      payload: {
        title: 'Hello',
        tag: 'category-abc123',
        canReply: true,
        category: 'DOWNLOADS',
      },
      meta: { id: 'req-1' },
      ipcMeta: { type: 'single', webContentsId: 7 },
    });

    const instance = notificationInstances[0];

    // Windows auto-hides the banner into the Action Center: Electron emits
    // `close`, which drops `notificationCategories`, before the root card is
    // clicked.
    instance.listeners.close[0]();

    mockDispatchSingle.mockClear();

    instance.listeners.click[0]();

    expect(mockDispatchSingle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NOTIFICATIONS_NOTIFICATION_CLICKED,
        payload: expect.objectContaining({
          id: 'category-abc123',
          category: 'DOWNLOADS',
        }),
      })
    );
  });

  it('warns and does not dispatch when the tag cannot be parsed', () => {
    handleNotificationActivation({
      type: 'reply',
      arguments: 'garbage',
      reply: 'hi',
    } as any);

    expect(mockDispatchSingle).not.toHaveBeenCalled();
    expect(mockNotificationsWarn).toHaveBeenCalled();
  });

  it('warns but still broadcasts the reply when routing metadata is missing', () => {
    handleNotificationActivation({
      type: 'reply',
      arguments: 'type=reply&tag=unknown-id',
      reply: 'hi',
    } as any);

    expect(mockDispatchSingle).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledWith({
      type: NOTIFICATIONS_NOTIFICATION_REPLIED,
      payload: { id: 'unknown-id', reply: 'hi' },
    });
    expect(mockNotificationsWarn).toHaveBeenCalled();
  });

  it('warns but still broadcasts the action when routing metadata is missing', () => {
    handleNotificationActivation({
      type: 'action',
      arguments: 'type=action&tag=unknown-id',
      actionIndex: 1,
    } as any);

    expect(mockDispatchSingle).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledWith({
      type: NOTIFICATIONS_NOTIFICATION_ACTIONED,
      payload: { id: 'unknown-id', index: 1 },
    });
    expect(mockNotificationsWarn).toHaveBeenCalled();
  });

  it('still delivers a reply from an Action Center card after the banner timed out and the web client auto-closed it', async () => {
    await createTestNotification('timeout-abc123');
    const instance = notificationInstances[0];

    // Windows auto-hides the banner into the Action Center: Electron emits
    // `close` while the card stays actionable.
    instance.listeners.close[0]();

    // The web client's `setTimeout(() => n.close())` then dismisses it.
    const dismissed = listeners.get('notifications/notification-dismissed');
    expect(dismissed).toBeDefined();
    dismissed!({
      type: 'notifications/notification-dismissed',
      payload: { id: 'timeout-abc123' },
    });

    // The dismissal must reach the instance even though `close` already
    // removed it from the live map, or the card is never taken down.
    expect(instance.close).toHaveBeenCalled();

    mockDispatch.mockClear();
    mockDispatchSingle.mockClear();

    handleNotificationActivation({
      type: 'reply',
      arguments: 'type=reply&tag=timeout-abc123',
      reply: 'late reply',
    } as any);

    // The reply lands, and win32 keeps the routing metadata through the
    // dismissal so it is still addressed to the originating view.
    expect(mockDispatchSingle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NOTIFICATIONS_NOTIFICATION_REPLIED,
        payload: { id: 'timeout-abc123', reply: 'late reply' },
        ipcMeta: { type: 'single', webContentsId: 7 },
      })
    );
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('retains routing metadata through a dismissal on win32 so a later activation keeps its original ipcMeta', async () => {
    await createTestNotification('retain-abc123', {
      type: 'single',
      webContentsId: 42,
    });

    const dismissed = listeners.get('notifications/notification-dismissed');
    expect(dismissed).toBeDefined();
    dismissed!({
      type: 'notifications/notification-dismissed',
      payload: { id: 'retain-abc123' },
    });

    mockDispatch.mockClear();
    mockDispatchSingle.mockClear();

    handleNotificationActivation({
      type: 'reply',
      arguments: 'type=reply&tag=retain-abc123',
      reply: 'after dismissal',
    } as any);

    expect(mockDispatchSingle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NOTIFICATIONS_NOTIFICATION_REPLIED,
        payload: { id: 'retain-abc123', reply: 'after dismissal' },
        ipcMeta: { type: 'single', webContentsId: 42 },
      })
    );
    // Precise routing survived, so the broadcast fallback stays untouched.
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockNotificationsWarn).not.toHaveBeenCalled();
  });

  it('keeps routing metadata across a banner timeout so the reply is still addressed to its view', async () => {
    await createTestNotification('closed-abc123');
    const instance = notificationInstances[0];

    instance.listeners.close[0]();

    mockDispatch.mockClear();
    mockDispatchSingle.mockClear();

    handleNotificationActivation({
      type: 'reply',
      arguments: 'type=reply&tag=closed-abc123',
      reply: 'from action center',
    } as any);

    expect(mockDispatchSingle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NOTIFICATIONS_NOTIFICATION_REPLIED,
        payload: { id: 'closed-abc123', reply: 'from action center' },
        ipcMeta: { type: 'single', webContentsId: 7 },
      })
    );
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('attaches the instance click listener but not reply/action listeners on win32', async () => {
    await createTestNotification('listeners-abc123');

    const instance = notificationInstances[0];
    expect(instance.listeners.click).toBeDefined();
    expect(instance.listeners.reply).toBeUndefined();
    expect(instance.listeners.action).toBeUndefined();
    expect(instance.listeners.show).toBeDefined();
    expect(instance.listeners.close).toBeDefined();
  });

  it('falls back to instance click/reply/action listeners on win32 when handleActivation is unavailable', async () => {
    const originalHandleActivation = Notification.handleActivation;
    // @ts-expect-error simulating an older Electron without handleActivation
    Notification.handleActivation = undefined;

    // Re-register with handleActivation unavailable so setupNotifications
    // takes the fallback branch too.
    setupNotifications();

    await createTestNotification('fallback-abc123');

    const instance = notificationInstances[0];
    expect(instance.listeners.click).toBeDefined();
    expect(instance.listeners.reply).toBeDefined();
    expect(instance.listeners.action).toBeDefined();

    Notification.handleActivation = originalHandleActivation;
  });

  it('forgets the oldest open notifications past the cap, and a reply to a forgotten card still reaches its view', async () => {
    const { stopAttention } = jest.requireMock('./attentionDrawing').default;
    const createRequested = listeners.get('notifications/create-requested')!;
    const create = (id: string, notificationType = 'text') =>
      createRequested({
        type: 'notifications/create-requested',
        payload: { title: 'Hello', tag: id, canReply: true, notificationType },
        meta: { id: `req-${id}` },
        ipcMeta: { type: 'single', webContentsId: 9 },
      });

    await create('cap-0', 'voice');
    for (let i = 1; i < 120; i++) {
      // eslint-disable-next-line no-await-in-loop
      await create(`cap-${i}`);
    }

    // Only the newest 50 instances are still held.
    const held = notificationInstances.filter(
      (instance) => !instance.removeAllListeners.mock.calls.length
    );
    expect(held).toHaveLength(50);
    expect(held[0].options.id).toBe('cap-70');

    // The card of a forgotten notification stays in Action Center.
    const forgotten = notificationInstances[0];
    expect(forgotten.close).not.toHaveBeenCalled();
    expect(stopAttention).toHaveBeenCalledWith('cap-0');

    mockDispatch.mockClear();
    mockDispatchSingle.mockClear();
    handleNotificationActivation({
      type: 'reply',
      arguments: 'type=reply&tag=cap-0',
      reply: 'late reply',
    } as any);
    expect(mockDispatchSingle).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NOTIFICATIONS_NOTIFICATION_REPLIED,
        payload: { id: 'cap-0', reply: 'late reply' },
        ipcMeta: { type: 'single', webContentsId: 9 },
      })
    );

    // The forgotten entry is gone, so the same tag builds a new notification.
    await create('cap-0');
    expect(notificationInstances).toHaveLength(121);
  });
});

describe('notifications/main open notification cap on macOS and Linux', () => {
  beforeAll(() => {
    Object.defineProperty(process, 'platform', {
      value: 'darwin',
      writable: true,
      configurable: true,
    });
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      writable: true,
      configurable: true,
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    listeners.clear();
    notificationInstances = [];
    setupNotifications();
  });

  it('closes and releases the oldest open notifications past the cap', async () => {
    const createRequested = listeners.get('notifications/create-requested')!;
    for (let i = 0; i < 60; i++) {
      // eslint-disable-next-line no-await-in-loop
      await createRequested({
        type: 'notifications/create-requested',
        payload: { title: 'Hello', tag: `mac-cap-${i}` },
        meta: { id: `req-mac-cap-${i}` },
        ipcMeta: { type: 'single', webContentsId: 3 },
      });
    }

    const forgotten = notificationInstances.slice(0, 10);
    const held = notificationInstances.slice(10);
    for (const instance of forgotten) {
      expect(instance.removeAllListeners).toHaveBeenCalled();
      expect(instance.close).toHaveBeenCalled();
    }
    for (const instance of held) {
      expect(instance.removeAllListeners).not.toHaveBeenCalled();
      expect(instance.close).not.toHaveBeenCalled();
    }
  });
});
