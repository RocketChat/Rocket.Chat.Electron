import { createBudget, markUserMentions } from './userMentions';

const mark = (html: string) => {
  const root = document.createElement('div');
  root.innerHTML = html;
  const mentions = markUserMentions(root);
  return {
    usernames: mentions.map((mention) => mention.dataset.agentUser),
    html: root.innerHTML,
  };
};

describe('markUserMentions', () => {
  it('marks each username in the text and keeps the text around it', () => {
    const { usernames, html } = mark(
      '<p>Ask @diego.mello, or (@ana_b) and @rocket-cat.</p>'
    );
    expect(usernames).toEqual(['diego.mello', 'ana_b', 'rocket-cat']);
    expect(html).toContain(
      'Ask <span class="rcx-message__highlight rcx-message__highlight--other rcx-message__highlight--clickable" data-agent-user="diego.mello"'
    );
    expect(html).toContain('>@rocket-cat</span>.</p>');
  });

  it('marks usernames in any script, for workspaces that allow UTF-8 usernames', () => {
    const { usernames } = mark(
      '<p>Ask @joão.müller, @佐藤 and @Ελένη_2, not x@josé.com.</p>'
    );
    expect(usernames).toEqual(['joão.müller', '佐藤', 'Ελένη_2']);
  });

  it('skips links, code, email addresses, paths and group mentions', () => {
    const { usernames } = mark(
      '<p><a href="x">@linked</a> <code>@code</code> a@b.com /x/@y @all @here</p><pre>@pre</pre>'
    );
    expect(usernames).toEqual([]);
  });

  it('marks a mention once, also when it runs again', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>@bob</p>';
    markUserMentions(root);
    expect(markUserMentions(root)).toEqual([]);
    expect(root.querySelectorAll('[data-agent-user]')).toHaveLength(1);
  });
});

describe('markUserMentions with known people', () => {
  const people = [
    { username: 'divyanshu.patil', name: 'Divyanshu Patil' },
    { username: 'rohit.b', name: 'Rohit Bansal' },
    { username: 'diego', name: 'Diego' },
  ];
  const markKnown = (html: string) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    return markUserMentions(root, people).map((mention) => [
      mention.textContent,
      mention.dataset.agentUser,
      mention.classList.contains('rcx-message__highlight'),
    ]);
  };

  it('marks bare usernames and full names, without the mention highlight', () => {
    expect(
      markKnown(
        '<p><strong>divyanshu.patil, May 28:</strong> Rohit Bansal answered @rohit.b.</p>'
      )
    ).toEqual([
      ['@rohit.b', 'rohit.b', true],
      ['divyanshu.patil', 'divyanshu.patil', false],
      ['Rohit Bansal', 'rohit.b', false],
    ]);
  });

  it('skips one-word names, plain-word usernames, and parts of longer words', () => {
    expect(
      markKnown(
        '<p>Diego and diego said divyanshu.patil2 x.divyanshu.patil Rohit Bansals</p>'
      )
    ).toEqual([]);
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
