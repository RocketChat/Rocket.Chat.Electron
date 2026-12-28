import {
  installerSection,
  syncInstallerSection,
  withInstallerSection,
} from './installerLinks.lib';

const comment = (os: string, links: string) => ({
  body: `### ${os} installer download\n_Built from \`abc1234\`_\n\n${links}\n<!-- Sticky Pull Request Comment${os}-installer -->`,
});

describe('installerSection', () => {
  it('lists the build comments in system order, without their markers', () => {
    const section = installerSection([
      comment('Linux', '- [app.deb](https://x/app.deb)'),
      { body: 'A review comment' },
      comment('macOS', '- [app.dmg](https://x/app.dmg)'),
    ]);

    expect(section).toBe(
      [
        '<!-- installer-links:start -->',
        '### Installers',
        '#### macOS installer download\n_Built from `abc1234`_\n\n- [app.dmg](https://x/app.dmg)',
        '#### Linux installer download\n_Built from `abc1234`_\n\n- [app.deb](https://x/app.deb)',
        '<!-- installer-links:end -->',
      ].join('\n\n')
    );
  });

  it('gives nothing before the first build comment', () => {
    expect(installerSection([{ body: 'LGTM' }, { body: null }])).toBeNull();
  });
});

describe('withInstallerSection', () => {
  const section = installerSection([
    comment('Windows', '- [app.exe](https://x/app.exe)'),
  ]) as string;

  it('puts the section above the description', () => {
    expect(withInstallerSection('Adds a feature.', section)).toBe(
      `${section}\n\nAdds a feature.`
    );
    expect(withInstallerSection(null, section)).toBe(section);
  });

  it('replaces an older section and keeps the rest of the description', () => {
    const older = withInstallerSection(
      'Adds a feature.\n\n## Test plan',
      installerSection([comment('Linux', '- [old.deb](https://x/old.deb)')])!
    );

    expect(withInstallerSection(older, section)).toBe(
      `${section}\n\nAdds a feature.\n\n## Test plan`
    );
  });
});

describe('syncInstallerSection', () => {
  const run = (
    body: string,
    comments: { body: string; user: { login: string } }[]
  ) => {
    const update = jest.fn();
    const github = {
      paginate: jest.fn(async () => comments),
      rest: {
        issues: { listComments: {} },
        pulls: { get: jest.fn(async () => ({ data: { body } })), update },
      },
    };
    const context = {
      repo: { owner: 'o', repo: 'r' },
      payload: { pull_request: { number: 7 } },
    };
    return { update, done: syncInstallerSection(github, context) };
  };
  const bot = { login: 'github-actions[bot]' };

  it("writes the links of every build comment, and only the workflow's own", async () => {
    const { update, done } = run('Adds a feature.', [
      { ...comment('Linux', '- [a.deb](https://x/a.deb)'), user: bot },
      {
        ...comment('macOS', '- [evil.dmg](https://evil/x)'),
        user: { login: 'someone' },
      },
      { ...comment('Windows', '- [a.exe](https://x/a.exe)'), user: bot },
    ]);
    await done;

    const { body } = update.mock.calls[0][0];
    expect(body).toContain('a.deb');
    expect(body).toContain('a.exe');
    expect(body).not.toContain('evil');
    expect(body.endsWith('Adds a feature.')).toBe(true);
  });

  it('does not write a description that already has the same section', async () => {
    const comments = [
      { ...comment('Linux', '- [a.deb](https://x/a.deb)'), user: bot },
    ];
    const current = withInstallerSection(
      'Adds a feature.',
      installerSection(comments)!
    );
    const { update, done } = run(current, comments);
    await done;

    expect(update).not.toHaveBeenCalled();
  });
});
