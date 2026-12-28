import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const cdpUrl = pathToFileURL(
  join(__dirname, '..', 'skills', 'dev-app-verify', 'scripts', 'cdp.mjs')
).href;

// cdp.mjs is plain ESM, so a child Node process imports it.
const jsLiteral = (value: unknown): string =>
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { jsLiteral } from ${JSON.stringify(cdpUrl)}; process.stdout.write(jsLiteral(JSON.parse(process.argv[1])));`,
      JSON.stringify(value),
    ],
    { encoding: 'utf8' }
  );

describe('cdp.mjs jsLiteral', () => {
  it.each([
    ['a script end tag', 'pa</script><script>alert(1)</script>ss'],
    ['line separators', 'a\u2028b\u2029c'],
    ['quotes and a backslash', `it's "x" \\ y`],
    ['a URL', 'https://open.rocket.chat/home'],
  ])('keeps %s inside the literal', (_name, value) => {
    const literal = jsLiteral(value);

    expect(literal).not.toMatch(/[<>/\u2028\u2029]/);
    // eslint-disable-next-line no-new-func
    expect(new Function(`return ${literal};`)()).toBe(value);
  });

  it('gives null for null', () => {
    expect(jsLiteral(null)).toBe('null');
  });
});
