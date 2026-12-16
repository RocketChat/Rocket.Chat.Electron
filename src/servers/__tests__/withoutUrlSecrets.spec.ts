import {
  withoutUrlSecrets,
  withoutUrlSecretsInText,
} from '../withoutUrlSecrets';

describe('withoutUrlSecrets', () => {
  it('removes the query string, the fragment and the credentials', () => {
    expect(
      withoutUrlSecrets(
        'https://user:secret@chat.example.com/_oauth/google?code=abc&state=xyz#token=123'
      )
    ).toBe('https://chat.example.com/_oauth/google');
  });

  it('keeps a URL that has nothing to remove', () => {
    expect(withoutUrlSecrets('https://chat.example.com/home')).toBe(
      'https://chat.example.com/home'
    );
  });

  it('cuts an unparsable URL at its query string or fragment', () => {
    expect(withoutUrlSecrets('not a url?token=abc')).toBe('not a url');
    expect(withoutUrlSecrets('not a url#token=abc')).toBe('not a url');
  });

  it('removes the credentials from an unparsable URL', () => {
    expect(withoutUrlSecrets('https://user:secret@[bad/path?x=1')).toBe(
      'https://[bad/path'
    );
    expect(withoutUrlSecrets('//user:secret@[bad/path?x=1')).toBe(
      '//[bad/path'
    );
  });
});

describe('withoutUrlSecretsInText', () => {
  it('cuts each URL in a loadURL error message to its origin and path', () => {
    expect(
      withoutUrlSecretsInText(
        "ERR_ABORTED (-3) loading 'https://user:secret@chat.example.com/home?resumeToken=SECRET123#frag'"
      )
    ).toBe("ERR_ABORTED (-3) loading 'https://chat.example.com/home'");
  });

  it('keeps text that has no URL', () => {
    expect(withoutUrlSecretsInText('ERR_ABORTED (-3)')).toBe(
      'ERR_ABORTED (-3)'
    );
  });

  it('does not throw on an unparsable URL in the text', () => {
    expect(
      withoutUrlSecretsInText("loading 'https://[bad?token=SECRET123'")
    ).toBe("loading 'https://[bad'");
  });
});
