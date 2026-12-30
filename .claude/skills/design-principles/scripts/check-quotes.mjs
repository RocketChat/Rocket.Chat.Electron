// Checks the evidence in SKILL.md: each commit is on origin/dev with the number
// next to it, and each quote is in the pull request or issue that it names.
//
// Usage: node .claude/skills/design-principles/scripts/check-quotes.mjs
// Needs `gh` with a login.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const SKILL = path.join(import.meta.dirname, '../SKILL.md');
const NODES = 'nodes{body}';
const QUERY = `query($number:Int!){repository(owner:"RocketChat",name:"Rocket.Chat.Electron"){issueOrPullRequest(number:$number){
  ...on Issue{title body comments(last:100){${NODES}}}
  ...on PullRequest{title body mergeCommit{message} comments(last:100){${NODES}} reviews(last:50){${NODES}} reviewThreads(last:100){nodes{comments(last:20){${NODES}}}}}
}}}`;

// Line breaks and code marks can differ between the source and the quote.
const plain = (text) => text.replace(/[\s`*]+/g, ' ').trim();

const strings = (value) =>
  typeof value === 'string'
    ? [value]
    : Object.values(value ?? {}).flatMap(strings);

const readSource = async (number) => {
  const { stdout } = await run(
    'gh',
    ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `number=${number}`],
    { maxBuffer: 2 ** 26 }
  ).catch(({ message }) => {
    console.error(`#${number} not read. Is \`gh\` logged in? ${message}`);
    process.exit(1);
  });
  return strings(JSON.parse(stdout)).map(plain).join('\n');
};

const evidence = readFileSync(SKILL, 'utf8')
  .split('## How to decide')[0]
  .split(/^- /m)
  .slice(1)
  .map((item) => plain(item.split(/\n\n/)[0].replace(/`/g, '')));

const numbers = [
  ...new Set(evidence.flatMap((item) => item.match(/(?<=#)\d+/g) ?? [])),
];
const sources = Object.fromEntries(
  await Promise.all(numbers.map(async (n) => [n, await readSource(n)]))
);

const problems = [];
await Promise.all(
  evidence.map(async (item) => {
    const own = item.match(/(?<=#)\d+/g) ?? [];
    if (!own.length) {
      problems.push(`no number: ${item}`);
    }
    for (const [, quote] of item.matchAll(/"([^"]+)"/g)) {
      const text = quote.replace(/\.$/, '');
      if (!own.some((n) => sources[n].includes(text))) {
        problems.push(`quote not found in #${own.join(', #')}: ${quote}`);
      }
    }
    await Promise.all(
      (item.match(/\b(?=[a-f]*\d)[0-9a-f]{7,40}\b/g) ?? []).map(
        async (hash) => {
          const subject = await run('git', ['log', '-1', '--format=%s', hash])
            .then(async ({ stdout }) => {
              await run('git', [
                'merge-base',
                '--is-ancestor',
                hash,
                'origin/dev',
              ]);
              return stdout;
            })
            .catch(() => '');
          if (!own.some((n) => subject.includes(`(#${n})`))) {
            problems.push(
              `commit not on origin/dev for #${own.join(', #')}: ${hash}`
            );
          }
        }
      )
    );
  })
);

problems.forEach((problem) => console.error(problem));
console.log(
  `${evidence.length} examples, ${numbers.length} sources, ${problems.length} problems`
);
process.exitCode = problems.length ? 1 : 0;
