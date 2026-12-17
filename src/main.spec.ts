import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Records the order of the startup calls that `start()` makes. Every module
// that main.ts imports is replaced by a stub that records each call by name.
const calls: string[] = [];

const stub = (name: string): unknown =>
  new Proxy(() => undefined, {
    get: (_target, key) =>
      key === 'then' ? undefined : stub(`${name}.${String(key)}`),
    apply: () => {
      calls.push(name);
      return undefined;
    },
  });

const stubModule = () =>
  new Proxy(
    {},
    {
      get: (_target, key) => (key === '__esModule' ? true : stub(String(key))),
    }
  );

const importedModules = [
  ...readFileSync(join(__dirname, 'main.ts'), 'utf8').matchAll(
    /from '([^']+)'/g
  ),
].map(([, path]) => path);

const waitForCall = async (name: string, ticks = 100): Promise<void> => {
  if (calls.includes(name) || ticks === 0) return;
  await new Promise((resolve) => setImmediate(resolve));
  await waitForCall(name, ticks - 1);
};

describe('start', () => {
  beforeAll(async () => {
    jest.resetModules();
    importedModules.forEach((path) => jest.doMock(path, stubModule));

    jest.isolateModules(() => {
      require('./main');
    });

    await waitForCall('processDeepLinksInArgs');
  });

  afterAll(() => {
    importedModules.forEach((path) => jest.dontMock(path));
    jest.resetModules();
  });

  it('runs to the end', () => {
    expect(calls).toContain('processDeepLinksInArgs');
    expect(calls).not.toContain('app.exit');
  });

  it('registers the refresh-supported-versions handler before the root window exists', () => {
    const registered = calls.indexOf('checkSupportedVersionServers');

    expect(registered).toBeGreaterThanOrEqual(0);
    expect(registered).toBeLessThan(calls.indexOf('createRootWindow'));
  });
});
