import { execFileSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const root = join(__dirname, '..');

const trackedFiles = (directory: string) =>
  execFileSync('git', ['ls-files', '--', directory], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => file && existsSync(join(root, file)));

const read = (file: string) => readFileSync(join(root, file), 'utf8');

describe('repository conventions', () => {
  // No Jest project matches this location, so such a spec never runs.
  it('has no spec directly in src/<module>/: move it to a subfolder such as src/<module>/__tests__/ or main/', () => {
    const flatSpecs = trackedFiles('src')
      .filter((file) =>
        /^src\/[^/]+\/(?!(?:main|renderer)\.(?:spec|test)\.(?:js|tsx?)$)[^/]+\.(?:spec|test)\.[jt]sx?$/.test(
          file
        )
      )
      .filter(
        (file) =>
          !/\.tsx?$/.test(file) ||
          !/@jest-environment\s+jsdom\b/.test(read(file))
      );

    expect(flatSpecs).toEqual([]);
  });

  it('keeps the @ewsjs/xhr patch in .yarn/patches/, not in patches/', () => {
    expect(
      trackedFiles('patches').filter((file) => file.includes('ewsjs'))
    ).toEqual([]);
  });

  // The Meteor web client does not send this event.
  it('does not read Custom_Script_On_Logout in src/: use Custom_Script_Logged_Out', () => {
    expect(
      trackedFiles('src')
        .filter((file) => /\.[jt]sx?$/.test(file))
        .filter((file) => read(file).includes('Custom_Script_On_Logout'))
    ).toEqual([]);
  });
});
