import { spawnSync } from 'child_process';
import path from 'path';

const root = path.resolve(__dirname, '..');

// These files own the raw value: they save it, load it and show the menu item.
const OWNERS = [
  'src/app/',
  'src/store/rootReducer.ts',
  'src/ui/selectors.ts',
  'src/ui/main/menuBar.ts',
  'src/ui/reducers/isDeveloperModeEnabled',
  // Gets the value from the Settings window, which reads it through the selector.
  'src/settingsWindow/sections.ts',
];

it('reads Developer Mode through the selector that honors the lock of an administrator', () => {
  // git grep exits with 1 when nothing matches, and that is the good result.
  const { status, stdout } = spawnSync(
    'git',
    [
      'grep',
      '-lE',
      '(state\\.|=> )isDeveloperModeEnabled([^A-Za-z]|$)',
      '--',
      'src',
    ],
    { cwd: root, encoding: 'utf8' }
  );
  expect([0, 1]).toContain(status);
  const files = stdout
    .split('\n')
    .filter(
      (file) =>
        file &&
        !/\.spec\.tsx?$/.test(file) &&
        !OWNERS.some((owner) => file.startsWith(owner))
    );

  // Use selectIsDeveloperModeEnabled from src/ui/selectors.ts instead.
  expect(files).toEqual([]);
});
