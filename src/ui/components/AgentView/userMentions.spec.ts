import {
  createBudget,
  knownNameSplitter,
  splitAtMentions,
} from './userMentions';

describe('knownNameSplitter', () => {
  const split = knownNameSplitter([
    { username: 'divyanshu.patil', name: 'Divyanshu Patil' },
    { username: 'rohit.b', name: 'Rohit Bansal' },
    { username: 'diego', name: 'Diego' },
  ]);

  it('finds bare usernames and full names', () => {
    expect(split('divyanshu.patil, May 28: Rohit Bansal answered.')).toEqual([
      { text: 'divyanshu.patil', username: 'divyanshu.patil' },
      ', May 28: ',
      { text: 'Rohit Bansal', username: 'rohit.b' },
      ' answered.',
    ]);
  });

  it('skips one-word names, plain-word usernames, and parts of longer words', () => {
    const text =
      'Diego and diego said divyanshu.patil2 x.divyanshu.patil Rohit Bansals @rohit.b';
    expect(split(text)).toEqual([text]);
  });

  it('keeps the text when it knows no one', () => {
    expect(knownNameSplitter([])('Rohit Bansal')).toEqual(['Rohit Bansal']);
  });
});

describe('createBudget', () => {
  it('allows the limit in a window, then again once the oldest action leaves it', () => {
    const take = createBudget(2, 60_000);
    expect([take(0), take(10), take(20)]).toEqual([true, true, false]);
    expect(take(59_999)).toBe(false);
    expect(take(60_000)).toBe(true);
    expect(take(60_005)).toBe(false);
    expect(take(60_010)).toBe(true);
  });
});

describe('splitAtMentions', () => {
  const mentions = new Map([
    ['@ana', 1],
    ['@ana.b', 2],
    ['#general', 3],
  ]);

  it('finds each mention, the longest name first', () => {
    expect(
      splitAtMentions('Ask @ana.b or @ana. See #general', mentions)
    ).toEqual(['Ask ', 2, ' or ', 1, '. See ', 3]);
  });

  it('leaves longer names and addresses as text', () => {
    const text = '@anabel @ana-c x@ana #general-2';
    expect(splitAtMentions(text, mentions)).toEqual([text]);
  });

  it('keeps a prompt without mentions whole', () => {
    expect(splitAtMentions('Hi @ana', new Map())).toEqual(['Hi @ana']);
  });
});
