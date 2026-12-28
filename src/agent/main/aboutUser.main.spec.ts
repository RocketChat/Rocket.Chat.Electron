import { MAX_ABOUT_USER_LENGTH } from '../common';
import { createAboutUserTools, usedSources } from './aboutUser';

describe('createAboutUserTools', () => {
  const propose = (text: unknown, roomIds: unknown = ['R1', 2]) => {
    const record = jest.fn();
    const { tools, call } = createAboutUserTools(record);
    return {
      record,
      result: call(tools[0].name, { text, roomIds }),
    };
  };

  it('shows the text to the user and says that nothing is saved', async () => {
    const { record, result } = propose('  I write short messages.  ');

    expect(JSON.stringify(await result)).toContain('Nothing is saved yet');
    expect(record).toHaveBeenCalledWith(
      expect.any(String),
      'I write short messages.',
      ['R1']
    );
  });

  it('refuses a text that is empty or that a new conversation would cut', async () => {
    const empty = propose(' ');
    await expect(empty.result).rejects.toThrow('empty');

    const long = propose('x'.repeat(MAX_ABOUT_USER_LENGTH + 1));
    await expect(long.result).rejects.toThrow('Shorten it');
    expect(long.record).not.toHaveBeenCalled();
  });

  it('reads the rooms from JSON, and asks for them when the agent left them out', async () => {
    const json = propose('Text', '["R1","R2"]');
    await json.result;
    expect(json.record).toHaveBeenCalledWith(expect.any(String), 'Text', [
      'R1',
      'R2',
    ]);

    const missing = propose('Text', null);
    await expect(missing.result).rejects.toThrow('Give roomIds');
    expect(missing.record).not.toHaveBeenCalled();
  });
});

describe('usedSources', () => {
  const source = (rid: string, messages: number) => ({
    rid,
    link: `https://chat.example.com/channel/${rid}`,
    messages,
  });

  it('keeps the rooms that the agent names and that the app saw it read', () => {
    expect(
      usedSources(
        ['A', 'B', 'never-read'],
        [source('A', 30), source('unused', 5)],
        [
          source('A', 10),
          source('B', 20),
          source('left-out', 8),
          source('B', 4),
        ]
      )
    ).toEqual([source('A', 30), source('B', 20)]);
  });
});
