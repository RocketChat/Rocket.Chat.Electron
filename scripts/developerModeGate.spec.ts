import { readFileSync, readdirSync } from 'fs';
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
  const files = readdirSync(path.join(root, 'src'), { recursive: true })
    .map((file) => `src/${String(file).split(path.sep).join('/')}`)
    .filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        !/\.spec\.tsx?$/.test(file) &&
        !OWNERS.some((owner) => file.startsWith(owner)) &&
        /(?:state\.|=> )isDeveloperModeEnabled\b/.test(
          readFileSync(path.join(root, file), 'utf8')
        )
    );

  // Use selectIsDeveloperModeEnabled from src/ui/selectors.ts instead.
  expect(files).toEqual([]);
});
