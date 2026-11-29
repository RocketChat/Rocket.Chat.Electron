import { markUserMentions } from './userMentions';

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
    expect(html).toContain('Ask <span data-agent-user="diego.mello"');
    expect(html).toContain('>@rocket-cat</span>.</p>');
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
