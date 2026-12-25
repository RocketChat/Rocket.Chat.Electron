import path from 'path';

import '@testing-library/jest-dom';
import { configure } from '@testing-library/dom';
import { app } from 'electron';

// On Linux and Windows, the hidden window of a spec can draw only one frame per second. What comes with a
// frame (a scroll event, an IntersectionObserver) can then take longer than the default limit of 1 second.
configure({ asyncUtilTimeout: 4000 });

expect.extend({
  toMatchAppPath(received: string, expected: string) {
    const fullExpectedPath = path.join(app.getAppPath(), 'app', expected);

    const options = {
      comment: 'Paths should match',
      isNot: this.isNot,
      promise: this.promise,
    };

    const normalizedReceived = path.normalize(received);
    const normalizedExpected = path.normalize(fullExpectedPath);

    console.log('Normalized Received:', normalizedReceived);
    console.log('Normalized Expected:', normalizedExpected);

    return {
      pass: normalizedReceived === normalizedExpected,
      message: () =>
        `${this.utils.matcherHint('toMatchAppPath', undefined, undefined, options)}\n\n` +
        `Expected: ${this.utils.printExpected(normalizedExpected)}\n` +
        `Received: ${this.utils.printReceived(normalizedReceived)}`,
    };
  },
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  process.exit(1);
});
