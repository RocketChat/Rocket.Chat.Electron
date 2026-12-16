// Failure reports are saved with the server list and pasted into support
// tickets, and a URL can carry credentials, a login code or a token.
export const withoutUrlSecrets = (url: string): string => {
  try {
    const parsed = new URL(url);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.href;
  } catch {
    return url
      .split(/[?#]/, 1)[0]
      .replace(/^((?:[a-z][a-z\d+.-]*:)?\/\/)[^/]*@/i, '$1');
  }
};

// A rejected loadURL names the URL in its message, so each URL in a log line is cut.
export const withoutUrlSecretsInText = (text: string): string =>
  text.replace(/[a-z][a-z\d+.-]*:\/\/[^\s'"`<>]+/gi, (url) =>
    withoutUrlSecrets(url)
  );
