import { firstExchange, titleOf, titlePrompt } from './titles';

const entry = (kind: 'user' | 'agent' | 'tool', text: string) => ({
  kind,
  text,
});

describe('firstExchange', () => {
  it('takes the first message and the last text of its answer', () => {
    expect(
      firstExchange([
        entry('user', 'Question'),
        entry('agent', 'I will look.'),
        entry('tool', 'read'),
        entry('agent', 'Answer'),
        entry('agent', ' '),
        entry('user', 'Next'),
        entry('agent', 'Later'),
      ])
    ).toEqual({ message: 'Question', answer: 'Answer' });
  });

  it('is null before the first answer', () => {
    expect(firstExchange([])).toBeNull();
    expect(firstExchange([entry('user', 'Question')])).toBeNull();
  });
});

describe('titleOf', () => {
  it.each([
    ['"Plano da festa"', 'Plano da festa'],
    ['**Release 4.20 blockers.**\nIt says…', 'Release 4.20 blockers'],
    ['One two three four five six seven', 'One two three four five six'],
    ['昨日の会話の要約。', '昨日の会話の要約'],
    ['x'.repeat(80), 'x'.repeat(60)],
    [' \n ', null],
    ['I am sorry, but I cannot write a title for this conversation now.', null],
  ])('reads %j', (reply, title) => {
    expect(titleOf(reply)).toBe(title);
  });
});

it('sends only the start of a long message and answer', () => {
  const prompt = titlePrompt({
    message: 'm'.repeat(5000),
    answer: 'a'.repeat(5000),
  });
  expect(prompt.length).toBeLessThan(4600);
});
