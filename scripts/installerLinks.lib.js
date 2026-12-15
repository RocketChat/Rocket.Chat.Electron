// Plain CommonJS, so the pull request workflow can require it from actions/github-script.

const START = '<!-- installer-links:start -->';
const END = '<!-- installer-links:end -->';
const STICKY = /<!-- Sticky Pull Request Comment(.+)-installer -->/;
const ORDER = ['macOS', 'Windows', 'Linux'];

const rank = (os) => {
  const index = ORDER.indexOf(os);
  return index === -1 ? ORDER.length : index;
};

/**
 * The description section that lists the installers of the build comments, one block per
 * system, or null when no build comment exists yet.
 * @param {{ body?: string | null }[]} comments
 */
const installerSection = (comments) => {
  const builds = comments
    .map(({ body }) => ({ body: body ?? '', os: STICKY.exec(body ?? '')?.[1] }))
    .filter(({ os }) => os)
    .sort((a, b) => rank(a.os) - rank(b.os))
    .map(({ body }) =>
      body.replace(STICKY, '').trim().replace(/^### /, '#### ')
    );
  if (builds.length === 0) return null;
  return [START, '### Installers', ...builds, END].join('\n\n');
};

/**
 * The description with the installer section at its top. An older section is replaced,
 * and the rest of the description stays as the author wrote it.
 * @param {string | null | undefined} body
 * @param {string} section
 */
const withInstallerSection = (body, section) => {
  const text = body ?? '';
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  const rest =
    start !== -1 && end > start
      ? text.slice(0, start) + text.slice(end + END.length)
      : text;
  return [section, rest.trim()].filter(Boolean).join('\n\n');
};

/**
 * Rebuilds the installer section of the pull request description from the build comments
 * of every system. Each build calls it when its own comment changes, so a build never
 * removes the links of another; a final call after all builds repairs a lost race.
 * @param {any} github The client of actions/github-script.
 * @param {any} context The workflow context of actions/github-script.
 */
const syncInstallerSection = async (github, context) => {
  const { owner, repo } = context.repo;
  const pull_number = context.payload.pull_request.number;
  const comments = await github.paginate(github.rest.issues.listComments, {
    owner,
    repo,
    issue_number: pull_number,
    per_page: 100,
  });
  // Only the workflow's own comments, so a person's comment cannot add text to the description.
  const section = installerSection(
    comments.filter(({ user }) => user?.login === 'github-actions[bot]')
  );
  if (!section) return;
  // The event carries the description from when the run started; read the current one.
  const { data } = await github.rest.pulls.get({ owner, repo, pull_number });
  const body = withInstallerSection(data.body, section);
  if (body !== data.body) {
    await github.rest.pulls.update({ owner, repo, pull_number, body });
  }
};

module.exports = {
  installerSection,
  withInstallerSection,
  syncInstallerSection,
};
