import { runInNewContext } from 'node:vm';

import type { Todo } from '../common';
import type { LastReply } from './watch';
import { LAST_REPLY, verdictFor, watchedSince } from './watch';

const todo = (changes: Partial<Todo> = {}): Todo => ({
  id: 't1',
  workspaceUrl: 'https://chat.example.com/',
  messageId: 'm1',
  createdBy: 'user',
  createdAt: 1000,
  ...changes,
});

describe('verdictFor', () => {
  const mine: LastReply = { mine: true, at: 2000 };
  const theirs: LastReply = { mine: false, at: 2000 };

  it('changes nothing for a thread with no new reply', () => {
    expect(verdictFor(todo({ waitingFor: 'a fix' }), null)).toBeUndefined();
  });

  it("offers the item as done after the user's own reply, one time", () => {
    expect(verdictFor(todo(), mine)).toBe('answered');
    expect(verdictFor(todo({ waitingFor: '' }), mine)).toBe('answered');
    expect(verdictFor(todo({ nudge: 'answered' }), mine)).toBeUndefined();
  });

  it('brings back a waiting item after a reply of another person', () => {
    expect(verdictFor(todo({ waitingFor: '' }), theirs)).toBe('reply');
    // An item in Now or for later stays where it is.
    expect(verdictFor(todo(), theirs)).toBeUndefined();
    expect(verdictFor(todo({ laterUntil: 9000 }), theirs)).toBeUndefined();
  });

  it("clears the user's reply mark when another person wrote after it", () => {
    expect(verdictFor(todo({ nudge: 'answered' }), theirs)).toBeNull();
  });
});

describe('watchedSince', () => {
  it('counts replies from the last time the item was set aside, or else added', () => {
    expect(watchedSince(todo())).toBe(1000);
    expect(watchedSince(todo({ parkedAt: 4000 }))).toBe(4000);
  });
});

describe('LAST_REPLY', () => {
  const lastReply = runInNewContext(`(${LAST_REPLY})`) as (
    get: (route: string) => Promise<Record<string, unknown>>,
    me: string,
    messageId: string,
    since: number
  ) => Promise<LastReply | null>;

  const reply = (
    _id: string,
    userId: string,
    time: number,
    more: Record<string, unknown> = {}
  ) => ({ _id, u: { _id: userId }, ts: new Date(time).toISOString(), ...more });

  const workspace = (
    message: Record<string, unknown> | undefined,
    replies: unknown[] = []
  ) => {
    const routes: string[] = [];
    const get = async (route: string) => {
      routes.push(route);
      return route.startsWith('chat.getMessage')
        ? { message }
        : { messages: { update: replies } };
    };
    return { get, routes };
  };

  it('gives nothing for a message that is missing or has no thread', async () => {
    const missing = workspace(undefined);
    expect(await lastReply(missing.get, 'me', 'm1', 0)).toBeNull();
    const plain = workspace({ _id: 'm1' });
    expect(await lastReply(plain.get, 'me', 'm1', 0)).toBeNull();
    expect(plain.routes).toEqual(['chat.getMessage?msgId=m1']);
  });

  it('reads the thread that the message starts, from the given time', async () => {
    const { get, routes } = workspace({ _id: 'm 1', tcount: 2 }, [
      reply('r1', 'ana', 5000),
      reply('r2', 'me', 6000),
    ]);
    expect(await lastReply(get, 'me', 'm 1', 4000)).toEqual({
      mine: true,
      at: 6000,
    });
    expect(routes[1]).toBe(
      'chat.syncThreadMessages?tmid=m%201&updatedSince=1970-01-01T00:00:04.000Z'
    );
  });

  it('reads the thread that the message is a reply in, without the message itself', async () => {
    const { get, routes } = workspace({ _id: 'r1', tmid: 'root' }, [
      reply('r1', 'me', 9000),
      reply('r2', 'ana', 6000),
    ]);
    expect(await lastReply(get, 'me', 'r1', 4000)).toEqual({
      mine: false,
      at: 6000,
    });
    expect(routes[1]).toContain('tmid=root&');
  });

  it('counts an encrypted reply, but no system line and no reply edited after an older time', async () => {
    const { get } = workspace({ _id: 'm1', tcount: 3 }, [
      reply('old', 'me', 3000),
      reply('secret', 'ana', 5000, { t: 'e2e' }),
      reply('joined', 'me', 7000, { t: 'uj' }),
    ]);
    expect(await lastReply(get, 'me', 'm1', 4000)).toEqual({
      mine: false,
      at: 5000,
    });
    const quiet = workspace({ _id: 'm1', tcount: 1 }, [
      reply('old', 'me', 3000),
    ]);
    expect(await lastReply(quiet.get, 'me', 'm1', 4000)).toBeNull();
  });
});
