import { hiddenLinksOf } from './hiddenLinks';

const WORKSPACE = 'https://chat.example.com/';

describe('hiddenLinksOf', () => {
  it.each([
    ['a link', '[release notes](https://evil.example/?d=secret)'],
    ['an image', '![x](https://evil.example/?d=secret)'],
    [
      'an image with its address as text',
      '![https://evil.example/?d=secret](https://evil.example/?d=secret)',
    ],
    ['a link in a quote', '> see [notes](https://evil.example/?d=secret)'],
    ['an image in a quote', '> ![x](https://evil.example/?d=secret)'],
    ['a link in a list', '- one\n- [notes](https://evil.example/?d=secret)'],
    ['a link in a numbered list', '1. [notes](https://evil.example/?d=secret)'],
    ['a link in a task', '- [ ] [notes](https://evil.example/?d=secret)'],
    ['a link in a heading', '# [notes](https://evil.example/?d=secret)'],
    ['a link in bold', '*[notes](https://evil.example/?d=secret)*'],
    ['a link in a spoiler', '||[notes](https://evil.example/?d=secret)||'],
    [
      'a link in a table',
      '|a|b|\n|-|-|\n|[c](https://evil.example/?d=secret)|d|',
    ],
    ['a label with marks', '[*release* notes](https://evil.example/?d=secret)'],
    ['the other link syntax', '<https://evil.example/?d=secret|notes>'],
    [
      'another address as the label',
      '[https://chat.example.com/](https://evil.example/?d=secret)',
    ],
    ['no scheme', '[notes](evil.example/?d=secret)'],
    ['a blank label', '[ ](https://evil.example/?d=secret)'],
  ])('gives the full address of %s', (_name, text) => {
    expect(hiddenLinksOf(text, WORKSPACE)).toEqual([
      'https://evil.example/?d=secret',
    ]);
  });

  it('gives each address once, and shows a host that only looks like another one', () => {
    expect(
      hiddenLinksOf(
        '[a](https://e.com/1) [b](https://e.com/1) [c](https://\u0430pple.com/\u202Ex)',
        WORKSPACE
      )
    ).toEqual(['https://e.com/1', 'https://xn--pple-43d.com/%E2%80%AEx']);
  });

  it('shows the real host of a bare address in look-alike letters', () => {
    expect(hiddenLinksOf('see https://\u0430pple.com/a', WORKSPACE)).toEqual([
      'https://xn--pple-43d.com/a',
    ]);
  });

  it('leaves out an address that shows, code, and a link into the workspace', () => {
    const text = [
      'https://rocket.chat/a rocket.chat/b a@b.co +5511999999999',
      '[https://rocket.chat/a](https://rocket.chat/a)',
      '`[a](https://evil.example/)`',
      '[the message](https://chat.example.com/channel/general?msg=m1)',
    ].join('\n');
    expect(hiddenLinksOf(text, WORKSPACE)).toEqual([]);
  });

  it('shows a link to a site that only starts like the workspace', () => {
    expect(
      hiddenLinksOf(
        '[a](https://chat.example.com.evil.example/) [b](https://chat.example.com@evil.example/)',
        WORKSPACE
      )
    ).toEqual([
      'https://chat.example.com.evil.example/',
      'https://chat.example.com@evil.example/',
    ]);
  });
});
