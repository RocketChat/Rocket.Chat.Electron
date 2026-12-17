import { existsSync, mkdirSync } from 'fs';
import path from 'path';

import { app } from 'electron';

import { setUserDataDirectory } from './dev';

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(),
    setPath: jest.fn(),
    name: 'Rocket.Chat',
    mas: false,
  },
}));

jest.mock('fs', () => ({
  existsSync: jest.fn(),
  mkdirSync: jest.fn(),
  promises: { writeFile: jest.fn() },
  writeFileSync: jest.fn(),
}));

describe('app/main/dev', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const appData = '/appData';

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = 'test';
    (app.getPath as jest.Mock).mockReturnValue(appData);
    (app as any).name = 'Rocket.Chat';
    (app as any).mas = false;
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  describe('setUserDataDirectory', () => {
    it('does nothing outside development', () => {
      process.env.NODE_ENV = 'production';
      setUserDataDirectory();
      expect(mkdirSync).not.toHaveBeenCalled();
      expect(app.setPath).not.toHaveBeenCalled();
    });

    it('creates development userData directory when missing', () => {
      process.env.NODE_ENV = 'development';
      (existsSync as jest.Mock).mockReturnValue(false);

      setUserDataDirectory();

      const expected = path.join(appData, `${app.name} (development)`);
      expect(mkdirSync).toHaveBeenCalledWith(expected, {
        recursive: true,
        mode: 0o700,
      });
      expect(app.setPath).toHaveBeenCalledWith('userData', expected);
    });

    it('does not create existing development directory', () => {
      process.env.NODE_ENV = 'development';
      (existsSync as jest.Mock).mockReturnValue(true);

      setUserDataDirectory();

      expect(mkdirSync).not.toHaveBeenCalled();
      expect(app.setPath).toHaveBeenCalledTimes(1);
    });
  });
});
