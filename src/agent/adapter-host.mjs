// Runs an ES module that talks over stdin and stdout in an Electron utility process. A
// utility process has no stdin, so the main process sends the input with postMessage, and
// null ends it. The build copies this file as it is, so its dynamic import stays native.
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const [entry] = process.argv.splice(2, 1);
const url = pathToFileURL(entry);

// On Windows Electron locks process.stdin to an ended stream, so the module runs in a
// worker thread, which gets a stdin of its own. Its stdout and stderr reach this process.
if (Object.getOwnPropertyDescriptor(process, 'stdin')?.configurable === false) {
  const worker = new Worker(url, { argv: process.argv.slice(2), stdin: true });
  process.parentPort.on('message', ({ data }) => {
    if (data === null) worker.stdin.end();
    else worker.stdin.write(Buffer.from(data));
  });
  // An uncaught error also ends the worker, with exit code 1.
  worker.once('error', (error) => console.error(error));
  // Exits once the output the worker wrote has left this process.
  worker.once('exit', (code) =>
    process.stdout.write('', () => process.exit(code))
  );
} else {
  const stdin = new PassThrough();
  process.parentPort.on('message', ({ data }) => {
    if (data === null) stdin.end();
    else stdin.write(Buffer.from(data));
  });
  Object.defineProperty(process, 'stdin', { value: stdin, configurable: true });
  await import(url.href);
}
