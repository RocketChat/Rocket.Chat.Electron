import { runInNewContext } from 'node:vm';

const send = jest.fn();
const on = jest.fn();
let pickerOpened: (event: object, id: string) => void;
const get = jest.fn();
const credentials = { get };

jest.mock('electron', () => ({
  ipcRenderer: { send, on },
  contextBridge: {
    executeInMainWorld: ({ func, args }: Electron.ExecutionScript) =>
      runInNewContext(`(${func.toString()})(...args)`, {
        args,
        navigator: { credentials },
      }),
  },
}));

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  credentials.get = get;
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'https:' },
  });
  require('../../passkeyPreload');
  [[, pickerOpened]] = on.mock.calls;
  Reflect.deleteProperty(globalThis, 'location');
});

it('reports a canceled public key request without forwarding any credential data', async () => {
  const controller = new AbortController();
  const options = { publicKey: {}, signal: controller.signal };
  const result = new Promise((_, reject) => {
    options.signal.addEventListener('abort', () =>
      reject(options.signal.reason)
    );
  });
  get.mockReturnValueOnce(result);
  expect(credentials.get(options)).toBe(result);
  pickerOpened({}, 'first');
  controller.abort({ reason: 'custom' });
  await expect(result).rejects.toBe(controller.signal.reason);
  expect(send.mock.calls).toEqual([['webauthn/cancel-picker', 'first']]);
});

it('preserves the original promise and ignores late and preexisting aborts', async () => {
  const controller = new AbortController();
  const options = { publicKey: {}, signal: controller.signal };
  const result = Promise.resolve({});
  get.mockReturnValueOnce(result);
  expect(credentials.get(options)).toBe(result);
  expect(get).toHaveBeenCalledWith(options);
  await result;
  controller.abort();
  get.mockRejectedValueOnce(controller.signal.reason);
  await expect(credentials.get(options)).rejects.toBe(controller.signal.reason);
  expect(send).not.toHaveBeenCalled();
});

it('ignores a malformed request rejected before its signal was aborted', async () => {
  const controller = new AbortController();
  const error = new TypeError('invalid challenge');
  get.mockRejectedValueOnce(error);
  const request = credentials.get({ publicKey: {}, signal: controller.signal });
  pickerOpened({}, 'pending');
  controller.abort();
  await expect(request).rejects.toBe(error);
  expect(send).not.toHaveBeenCalled();
});

const startRequest = (controller: AbortController) => {
  const { signal } = controller;
  get.mockReturnValueOnce(
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    })
  );
  return credentials.get({ publicKey: {}, signal });
};

it('keeps an unrelated abort from closing an existing picker', async () => {
  const first = new AbortController();
  const second = new AbortController();
  const original = startRequest(first);
  pickerOpened({}, 'original');
  const unrelated = startRequest(second);
  second.abort();
  await expect(unrelated).rejects.toBe(second.signal.reason);
  expect(send).not.toHaveBeenCalled();
  first.abort();
  await expect(original).rejects.toBe(first.signal.reason);
  expect(send.mock.calls).toEqual([['webauthn/cancel-picker', 'original']]);
});

it('does not guess which concurrent request owns a new picker', async () => {
  const requests = [new AbortController(), new AbortController()].map(
    (controller) => ({ controller, result: startRequest(controller) })
  );
  pickerOpened({}, 'ambiguous');
  await Promise.all(
    requests.map(({ controller, result }) => {
      controller.abort();
      return expect(result).rejects.toBe(controller.signal.reason);
    })
  );
  expect(send).not.toHaveBeenCalled();
});

it('returns the browser promise if a second options read throws', async () => {
  const result = Promise.resolve({});
  const options = {
    get publicKey() {
      throw new Error('options already consumed');
    },
  };
  get.mockReturnValueOnce(result);
  expect(credentials.get(options)).toBe(result);
  await result;
});

it('cancels the matching picker when its notification arrives after the abort', async () => {
  const controller = new AbortController();
  const result = startRequest(controller);
  controller.abort();
  await expect(result).rejects.toBe(controller.signal.reason);
  expect(send).not.toHaveBeenCalled();
  pickerOpened({}, 'late');
  expect(send.mock.calls).toEqual([['webauthn/cancel-picker', 'late']]);
});
