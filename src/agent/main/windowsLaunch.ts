import path from 'node:path';

/** The full path of a program of Windows: a bare name runs a same-named file in the current folder first. */
export const windowsProgram = (name: string) =>
  path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);

const escapeMeta = (text: string) =>
  text.replace(/([()\][%!^"`<>&|;, *?])/g, '^$1');

const quote = (arg: string) =>
  `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;

/**
 * How to start an agent program without a shell that reads its path or its arguments as commands.
 * On Windows an npm program is a .cmd file, which only cmd.exe runs. That file passes its
 * arguments on in a second command line, so they are escaped twice.
 */
export const launchOf = (
  file: string,
  args: string[],
  platform = process.platform
): { file: string; args: string[]; windowsVerbatimArguments?: boolean } => {
  if (platform !== 'win32' || /\.(?:com|exe)$/i.test(file)) {
    return { file, args };
  }
  const line = [
    escapeMeta(path.win32.normalize(file)),
    ...args.map((arg) => escapeMeta(escapeMeta(quote(arg)))),
  ].join(' ');
  return {
    file: windowsProgram('cmd.exe'),
    args: ['/d', '/s', '/c', `"${line}"`],
    windowsVerbatimArguments: true,
  };
};
