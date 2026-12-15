#!/usr/bin/env node
// Print the version that each platform's update feed offers for a pull request,
// and the latest PR build run, so an update test starts from known versions.
//
//   node skills/pr-update-test/scripts/pr-feed-status.mjs <pr-number> [--repo owner/name]
//
// The feed base comes from the installer comment on the PR. A platform with no
// feed file prints "no feed". Exit 1 when no platform has a feed.
import { execFileSync } from 'node:child_process';

const FEEDS = [
  ['macOS', 'macos-latest/latest-mac.yml'],
  ['Windows', 'windows-latest/latest.yml'],
  ['Linux', 'ubuntu-latest/latest-linux.yml'],
];

const args = process.argv.slice(2);
const pr = args.find((arg) => /^\d+$/.test(arg));
const repoFlag = args.indexOf('--repo');
const repo =
  repoFlag >= 0 ? args[repoFlag + 1] : 'RocketChat/Rocket.Chat.Electron';
if (!pr || !repo) {
  console.error('Usage: pr-feed-status.mjs <pr-number> [--repo owner/name]');
  process.exit(2);
}

const gh = (...ghArgs) =>
  execFileSync('gh', ghArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const comments = gh(
  'api',
  `repos/${repo}/issues/${pr}/comments`,
  '--paginate',
  '-q',
  '.[].body'
);
const bases = comments.match(new RegExp(`https://[^\\s)"']+/pr-${pr}/`, 'g'));
if (!bases) {
  console.error(`No installer comment with a pr-${pr}/ link on PR #${pr}.`);
  process.exit(1);
}
const base = bases.at(-1);

const field = (text, name) =>
  (text.match(new RegExp(`^${name}:\\s*'?([^'\\n]+)'?$`, 'm')) ?? [])[1];

const results = await Promise.all(
  FEEDS.map(async ([platform, file]) => {
    const response = await fetch(base + file);
    return {
      platform,
      status: response.status,
      text: response.ok ? await response.text() : null,
    };
  })
);
let feeds = 0;
for (const { platform, status, text } of results) {
  if (text === null) {
    // The bucket answers 403 for a missing file, so this is "no feed", not "no access".
    console.log(`${platform.padEnd(8)} no feed (HTTP ${status})`);
    continue;
  }
  feeds += 1;
  console.log(
    `${platform.padEnd(8)} ${field(text, 'version')}  released ${field(text, 'releaseDate')}`
  );
}

const head = gh(
  'pr',
  'view',
  pr,
  '-R',
  repo,
  '--json',
  'headRefName',
  '-q',
  '.headRefName'
).trim();
const runs = JSON.parse(
  gh(
    'run',
    'list',
    '-R',
    repo,
    '--workflow',
    'pull-request-build.yml',
    '--branch',
    head,
    '-L',
    '1',
    '--json',
    'number,headSha,status,conclusion'
  )
);
if (runs[0]) {
  const { number, headSha, status, conclusion } = runs[0];
  // The feed version ends with the run number (<version>-pr.<N>.<run>).
  console.log(
    `Latest build run #${number} on ${headSha.slice(0, 9)}: ${conclusion || status}`
  );
}
process.exit(feeds > 0 ? 0 : 1);
