import { runInNewContext } from 'node:vm';

const send = jest.fn();
const get = jest.fn();
const credentials = { get };

jest.mock('electron', () => ({
  ipcRenderer: { send },
  contextBridge: {
    executeInMainWorld: ({ func, args }: Electron.ExecutionScript) =>
      runInNewContext(`(${func.toString()})(...args)`, {
        args,
        navigator: { credentials },
        AbortSignal,
      }),
  },
}));

beforeAll(() => {
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'https:' },
  });
  require('../../passkeyPreload');
  Reflect.deleteProperty(globalThis, 'location');
});

beforeEach(() => jest.clearAllMocks());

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
  controller.abort();
  await expect(result).rejects.toBe(controller.signal.reason);
  expect(send.mock.calls).toEqual([['webauthn/cancel-picker']]);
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
