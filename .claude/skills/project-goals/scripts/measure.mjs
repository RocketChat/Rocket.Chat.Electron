// Prints today's value and the target of each project goal.
//
// Usage: node .claude/skills/project-goals/scripts/measure.mjs [goal ...]
// Needs `gh` with a login. The goals of the app start the built app hidden, so
// run `yarn build` first. The goal `coverage` reads the report of the last
// `yarn test:coverage`.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import { measureFailures, measureStartup } from './app.mjs';

const REPO = 'RocketChat/Rocket.Chat.Electron';
const ROOT = path.resolve(import.meta.dirname, '../../../..');
const DAY = 24 * 60 * 60 * 1000;
const PATCH_WINDOW_DAYS = 30;

const gh = (...args) =>
  JSON.parse(
    execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 2 ** 26 })
  );

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

const dateOf = (file) =>
  statSync(path.join(ROOT, file)).mtime.toLocaleString('sv');

const format = (value) =>
  value === Infinity ? 'never' : String(Number(value.toFixed(1)));

const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file)));

let releases;
const stableReleases = () => {
  releases ??= gh('api', `repos/${REPO}/releases?per_page=100`)
    .filter(({ draft, prerelease }) => !draft && !prerelease)
    .map(({ tag_name: tag, published_at: date, assets }) => {
      const [major, minor, patch] = tag.split('.').map(Number);
      return {
        tag,
        line: `${major}.${minor}`,
        patch,
        date: Date.parse(date),
        assets,
      };
    })
    .sort((a, b) => b.date - a.date);
  return releases;
};

let failures;
const waits = () => {
  failures ??= measureFailures(
    new Set(names.length ? names : Object.keys(GOALS))
  );
  return failures;
};

// MB that the macOS app downloads for an update. electron-updater reads only the
// changed blocks when both releases publish a block map of the zip, or else the
// whole file.
const macUpdateSize = async (from, to) => {
  const zip = ({ assets }) =>
    assets.find(({ name }) => name.endsWith('-mac.zip'));
  const blockMap = async (release) => {
    const url = `${zip(release).browser_download_url}.blockmap`;
    const response = await fetch(url);
    if (response.status === 404) {
      return undefined;
    }
    if (!response.ok) {
      throw new Error(`${url} answered ${response.status}`);
    }
    return JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())));
  };
  const [before, after] = await Promise.all([from, to].map(blockMap));
  if (!before || !after) {
    return zip(to).size / 2 ** 20;
  }
  const { computeOperations, OperationKind } = createRequire(
    path.join(ROOT, 'package.json')
  )('electron-updater/out/differentialDownloader/downloadPlanBuilder.js');
  const silent = { info() {}, warn() {}, debug() {} };
  return (
    computeOperations(before, after, silent)
      .filter(({ kind }) => kind === OperationKind.DOWNLOAD)
      .reduce((sum, { start, end }) => sum + end - start, 0) /
    2 ** 20
  );
};

const GOALS = {
  patches: {
    name: 'North Star: patch releases in the first 30 days of a minor release',
    target: 1,
    unit: 'per minor release, mean of the last 3',
    measure: () => {
      const closed = stableReleases()
        .filter(
          ({ patch, date }) =>
            patch === 0 && Date.now() - date > PATCH_WINDOW_DAYS * DAY
        )
        .slice(0, 3);
      const counts = closed.map(
        ({ line, date }) =>
          stableReleases().filter(
            (release) =>
              release.line === line &&
              release.patch > 0 &&
              release.date - date <= PATCH_WINDOW_DAYS * DAY
          ).length
      );
      return {
        value: counts.reduce((sum, count) => sum + count, 0) / counts.length,
        detail: closed.map(({ tag }, i) => `${tag}: ${counts[i]}`).join(', '),
      };
    },
  },
  startup: {
    name: 'Start: launch to the end of the start sequence',
    target: 1.7,
    unit: 'seconds, median of 7 starts on this computer',
    measure: async () => {
      const values = await measureStartup();
      return {
        value: median(values),
        detail: `${Math.min(...values).toFixed(1)} to ${Math.max(...values).toFixed(1)}`,
      };
    },
  },
  workspace: {
    name: 'Workspace view: a broken workspace comes back with no click',
    target: 30,
    unit: 'seconds after the fault ends, worst of 6 faults',
    measure: async () => {
      const { workspaces, lost } = await waits();
      return {
        value: lost.length ? Infinity : Math.max(...Object.values(workspaces)),
        detail: [
          ...lost.map((name) => `HEALTHY WORKSPACE LOST, ${name}`),
          ...Object.entries(workspaces).map(
            ([fault, value]) => `${fault}: ${format(value)}`
          ),
        ].join(', '),
      };
    },
  },
  notifications: {
    name: 'Notifications: shown when the avatar server does not answer',
    target: 5,
    unit: 'seconds after the message',
    measure: async () => ({ value: (await waits()).notification }),
  },
  calls: {
    name: 'Video call window: error shown when the call server is down',
    target: 5,
    unit: 'seconds after the click',
    measure: async () => ({ value: (await waits()).call }),
  },
  updates: {
    name: 'Updates: download size of a macOS update',
    target: 125,
    unit: 'MB, mean of the last 3 stable updates',
    measure: async () => {
      const pairs = [0, 1, 2].map((i) => stableReleases().slice(i, i + 2));
      const sizes = await Promise.all(
        pairs.map(([to, from]) => macUpdateSize(from, to))
      );
      return {
        value: sizes.reduce((sum, size) => sum + size, 0) / sizes.length,
        detail: pairs
          .map(
            ([to, from], i) => `${from.tag} to ${to.tag}: ${format(sizes[i])}`
          )
          .join(', '),
      };
    },
  },
  bugs: {
    name: 'Open bug reports',
    target: 20,
    unit: 'issues with the label "type: bug"',
    measure: () => ({
      value: gh(
        'api',
        '-X',
        'GET',
        'search/issues',
        '-f',
        `q=repo:${REPO} is:issue is:open label:"type: bug"`
      ).total_count,
    }),
  },
  checks: {
    name: 'Pull request checks',
    target: 7,
    unit: 'minutes, median of the last 40 successful runs',
    measure: () => {
      const minutes = gh(
        'run',
        'list',
        '-R',
        REPO,
        '--workflow',
        'validate-pr.yml',
        '--status',
        'success',
        '--limit',
        '40',
        '--json',
        'startedAt,updatedAt'
      ).map(
        (run) => (Date.parse(run.updatedAt) - Date.parse(run.startedAt)) / 60000
      );
      return {
        value: median(minutes),
        detail: `slowest: ${Math.max(...minutes).toFixed(1)}`,
      };
    },
  },
  size: {
    name: 'macOS installer',
    target: 220,
    unit: 'MB, the .dmg of the last stable release',
    measure: () => {
      const { tag, assets } = stableReleases()[0];
      const size = (suffix) =>
        assets.find(({ name }) => name.endsWith(suffix)).size / 2 ** 20;
      return {
        value: size('-mac.dmg'),
        detail: `${tag}, win-x64.exe: ${size('-win-x64.exe').toFixed(0)}, amd64.deb: ${size('-amd64.deb').toFixed(0)}`,
      };
    },
  },
  translations: {
    name: 'Missing translations',
    target: 3500,
    unit: 'English texts, sum of all languages',
    measure: () => {
      const leaves = (value, prefix = '') =>
        typeof value === 'string'
          ? [prefix]
          : Object.entries(value).flatMap(([key, child]) =>
              leaves(child, `${prefix}/${key}`)
            );
      // Languages have different plural forms, so a plural counts as one text.
      const texts = (file) =>
        new Set(
          leaves(readJson(`src/i18n/${file}`)).map((key) =>
            key.replace(/_(zero|one|two|few|many|other)$/, '')
          )
        );
      const english = texts('en.i18n.json');
      const missing = readdirSync(path.join(ROOT, 'src/i18n'))
        .filter(
          (file) => file.endsWith('.i18n.json') && file !== 'en.i18n.json'
        )
        .map((file) => {
          const own = texts(file);
          return [
            file.split('.')[0],
            [...english].filter((key) => !own.has(key)).length,
          ];
        })
        .sort((a, b) => b[1] - a[1]);
      return {
        value: missing.reduce((sum, [, count]) => sum + count, 0),
        detail: `${english.size} texts, most missing: ${missing
          .slice(0, 4)
          .map(([language, count]) => `${language} ${count}`)
          .join(', ')}`,
      };
    },
  },
  coverage: {
    name: 'Line coverage of the tests',
    target: 85,
    higherIsBetter: true,
    unit: '%',
    measure: () => {
      const report = 'coverage/coverage-summary.json';
      if (!existsSync(path.join(ROOT, report))) {
        throw new Error('run `yarn test:coverage` first');
      }
      return {
        value: readJson(report).total.lines.pct,
        detail: `report of ${dateOf(report)}`,
      };
    },
  },
};

const names = process.argv.slice(2);
const unknown = names.filter((name) => !GOALS[name]);
if (unknown.length) {
  console.error(
    `Unknown goal: ${unknown.join(', ')}. Use: ${Object.keys(GOALS).join(', ')}`
  );
  process.exit(1);
}

for (const name of names.length ? names : Object.keys(GOALS)) {
  const { name: title, target, unit, higherIsBetter, measure } = GOALS[name];
  try {
    const { value, detail } = await measure();
    const met = higherIsBetter ? value >= target : value <= target;
    console.log(
      `${met ? 'met ' : 'open'} ${name.padEnd(13)} today ${format(value)}, goal ${higherIsBetter ? 'at least' : 'at most'} ${target}  ${title} (${unit})${detail ? ` [${detail}]` : ''}`
    );
  } catch (error) {
    console.log(
      `none ${name.padEnd(13)} not measured: ${error.message.split('\n')[0]}`
    );
    process.exitCode = 1;
  }
}

if (failures && existsSync(path.join(ROOT, 'app/main.js'))) {
  console.log(
    `"never" means: not before the end of the test. Build of app/: ${dateOf('app/main.js')}`
  );
}
