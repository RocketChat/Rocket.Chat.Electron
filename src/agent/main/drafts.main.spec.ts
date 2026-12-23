import { draftKey, newDraftWorkspace } from '../common';
import type { AgentDraft } from '../common';
import { createDraftKeeper } from './drafts';

jest.mock('../../logging/scopes', () => ({
  loggers: { ui: { warn: jest.fn() } },
}));

const draft = (text: string): AgentDraft => ({
  text,
  links: [],
  quote: null,
  mentions: [],
});

describe('draftKey', () => {
  it('keys a conversation by its id and a new one by its workspace and user', () => {
    const newIn = (url: string, userId: string | null) =>
      draftKey(null, url, userId);
    expect(draftKey('c1', 'https://a.example.com', 'u1')).toBe('c1');
    expect(newIn('https://a.example.com', 'u1')).not.toBe(
      newIn('https://b.example.com', 'u1')
    );
    expect(newIn('https://a.example.com', 'u1')).not.toBe(
      newIn('https://a.example.com', 'u2')
    );
    expect(newIn('https://a.example.com', null)).toBeNull();
    expect(
      newDraftWorkspace(newIn('https://a.example.com:8443/x/', 'u1') as string)
    ).toBe('https://a.example.com:8443/x/');
    expect(newDraftWorkspace('c1')).toBeUndefined();
  });
});

describe('createDraftKeeper', () => {
  const onDisk = new Map<string, AgentDraft>();
  const setDraft = jest.fn((key: string, value: AgentDraft | null) => {
    if (value) onDisk.set(key, value);
    else onDisk.delete(key);
  });
  const newKeeper = () =>
    createDraftKeeper(() => ({
      getDraft: (key) => onDisk.get(key) ?? null,
      setDraft,
    }));

  beforeEach(() => {
    jest.useFakeTimers();
    onDisk.clear();
    setDraft.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('writes one time after a pause in the typing, and reads the last text before that', () => {
    const keeper = newKeeper();
    ['h', 'he', 'hey'].forEach((text) => {
      keeper.set('c1', draft(text));
      jest.advanceTimersByTime(300);
    });
    expect(setDraft).not.toHaveBeenCalled();
    expect(keeper.get('c1')).toEqual(draft('hey'));

    jest.advanceTimersByTime(300);
    expect(setDraft.mock.calls).toEqual([['c1', draft('hey')]]);
  });

  it('writes at once on a flush, and only what changed', () => {
    const keeper = newKeeper();
    keeper.set('c1', draft('hey'));
    keeper.flush();
    keeper.flush();
    jest.runAllTimers();
    expect(setDraft.mock.calls).toEqual([['c1', draft('hey')]]);
  });

  it('removes a sent draft at once, so a quit right after does not bring it back', () => {
    const keeper = newKeeper();
    keeper.set('c1', draft('hey'));
    keeper.flush();
    keeper.set('c1', draft('hey you'));
    keeper.set('c1', null);
    expect(onDisk.has('c1')).toBe(false);
    expect(newKeeper().get('c1')).toBeNull();
  });

  it('keeps a draft that could not be written for the next flush', () => {
    const keeper = newKeeper();
    setDraft.mockImplementationOnce(() => {
      throw new Error('database is locked');
    });
    keeper.set('c1', draft('hey'));
    expect(() => jest.runAllTimers()).not.toThrow();
    expect(keeper.get('c1')).toEqual(draft('hey'));
    keeper.flush();
    expect(onDisk.get('c1')).toEqual(draft('hey'));
  });
});
