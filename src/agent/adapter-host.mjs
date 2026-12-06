// Runs an ES module that talks over stdin and stdout in an Electron utility process. A
// utility process has no stdin, so the main process sends the input with postMessage, and
// null ends it. The build copies this file as it is, so its dynamic import stays native.
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [entry] = process.argv.splice(2, 1);
const stdin = new PassThrough();
process.parentPort.on('message', ({ data }) => {
  if (data === null) stdin.end();
  else stdin.write(Buffer.from(data));
});
Object.defineProperty(process, 'stdin', { value: stdin, configurable: true });

await import(pathToFileURL(entry).href);
