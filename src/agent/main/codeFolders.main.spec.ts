import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { originUrlOf, repositoryOf, resolveCodeFolders } from './codeFolders';

describe('repositoryOf', () => {
  it.each([
    ['https://github.com/acme/app.git', 'github.com/acme/app'],
    ['https://ana:secret@github.com/acme/app', 'github.com/acme/app'],
    ['git@github.com:acme/app.git', 'github.com/acme/app'],
    [
      'ssh://git@gitlab.example.com/team/app.git',
      'gitlab.example.com/team/app',
    ],
  ])('names %s as %s, without its credentials', (url, repository) => {
    expect(repositoryOf(url)).toBe(repository);
  });

  it.each(['/srv/git/app.git', 'file:///srv/git/app.git', 'not a url'])(
    'names no repository for %s',
    (url) => {
      expect(repositoryOf(url)).toBeUndefined();
    }
  );
});

it('reads the url of the origin remote, not of another remote', () => {
  expect(
    originUrlOf(
      [
        '[remote "fork"]',
        '\turl = https://github.com/ana/app.git',
        '[remote "origin"]',
        '\tfetch = +refs/heads/*:refs/remotes/origin/*',
        '\turl = https://github.com/acme/app.git',
        '[branch "main"]',
        '\tremote = origin',
      ].join('\n')
    )
  ).toBe('https://github.com/acme/app.git');
  expect(originUrlOf('[core]\n\tbare = false\n')).toBeUndefined();
});

describe('resolveCodeFolders', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'agent-code-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const app = path.join(root, 'app');
  mkdirSync(path.join(app, '.git', 'worktrees', 'feature'), {
    recursive: true,
  });
  writeFileSync(
    path.join(app, '.git', 'config'),
    '[remote "origin"]\n\turl = git@github.com:acme/app.git\n'
  );
  writeFileSync(
    path.join(app, '.git', 'worktrees', 'feature', 'commondir'),
    '../..\n'
  );
  // A worktree shares the config of its main checkout.
  const worktree = path.join(root, 'feature');
  mkdirSync(worktree);
  writeFileSync(
    path.join(worktree, '.git'),
    `gitdir: ${path.join(app, '.git', 'worktrees', 'feature')}\n`
  );
  const notes = path.join(root, 'notes');
  mkdirSync(notes);

  it('keeps each folder on this computer once, with its repository', async () => {
    await expect(
      resolveCodeFolders([
        { path: `${app}${path.sep}`, about: ' the desktop app ' },
        { path: worktree, about: '' },
        { path: notes, about: 'my notes' },
        { path: app, about: 'the same folder again' },
        { path: path.join(root, 'missing'), about: '' },
        { path: 'relative/folder', about: '' },
      ])
    ).resolves.toEqual([
      {
        path: app,
        about: 'the desktop app',
        repository: 'github.com/acme/app',
      },
      { path: worktree, about: '', repository: 'github.com/acme/app' },
      { path: notes, about: 'my notes' },
    ]);
  });

  it('gives no folders for settings that have none', async () => {
    await expect(resolveCodeFolders(undefined)).resolves.toEqual([]);
  });
});
