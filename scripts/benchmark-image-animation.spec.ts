import type { Server } from 'node:http';
import http from 'node:http';

jest.mock('electron', () => ({
  app: { whenReady: () => new Promise<void>(() => undefined) },
}));

let server: Server;

beforeAll(async () => {
  const createServer = jest.spyOn(http, 'createServer');
  try {
    await import('./benchmark-image-animation');
    server = createServer.mock.results[0].value;
  } finally {
    createServer.mockRestore();
  }
});

const request = (url: string) => {
  const response = { writeHead: jest.fn(), end: jest.fn() };
  server.emit('request', { url }, response);
  return response;
};

it.each(['/constructor', '/toString', '/?single'])(
  'serves the fixture page for %s',
  (url) => {
    const response = request(url);

    expect(response.writeHead).toHaveBeenCalledWith(200, {
      'Content-Type': 'text/html',
    });
    expect(response.end).toHaveBeenCalledWith(
      expect.stringContaining('<img src="/animated.gif?image=0">')
    );
  }
);

it.each(['/animated.gif', '/avatar/user'])(
  'serves the GIF fixture for %s',
  (url) => {
    const response = request(url);

    expect(response.writeHead).toHaveBeenCalledWith(200, {
      'Content-Type': 'image/gif',
      'Cache-Control': 'no-store',
    });
    expect(response.end).toHaveBeenCalledWith(expect.any(Buffer));
  }
);
