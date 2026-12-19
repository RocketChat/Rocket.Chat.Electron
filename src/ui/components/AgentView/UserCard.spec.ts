import { invoke } from '../../../ipc/renderer';
import { cardAfterLoad, loadCard } from './UserCard';

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const card = { username: 'bob', name: 'Bob', avatar: null };

describe('cardAfterLoad', () => {
  it('shows the loaded card, and no user only when the workspace says so', () => {
    expect(cardAfterLoad(undefined, card, 'bob')).toBe(card);
    expect(cardAfterLoad(card, null, 'bob')).toBeNull();
  });

  it('keeps the shown card when the load fails, or shows the name alone', () => {
    expect(cardAfterLoad(card, undefined, 'bob')).toBe(card);
    expect(cardAfterLoad(undefined, undefined, 'bob')).toEqual({
      username: 'bob',
      avatar: null,
    });
  });
});

describe('loadCard', () => {
  it('asks again after a failed load, and keeps a loaded card', async () => {
    jest
      .mocked(invoke)
      .mockRejectedValueOnce(new Error('users.info answered 429'))
      .mockResolvedValueOnce(card as never);
    await expect(loadCard('c1', 'bob')).resolves.toBeUndefined();
    await expect(loadCard('c1', 'bob')).resolves.toBe(card);
    await expect(loadCard('c1', 'bob')).resolves.toBe(card);
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});
