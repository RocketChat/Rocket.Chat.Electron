import { joinAtCursor } from './joinAtCursor';

describe('joinAtCursor', () => {
  it.each([
    ['', 'Bom dia', 'Bom dia'],
    ['Olá', 'tudo bem', ' tudo bem'],
    ['Olá ', 'tudo bem', 'tudo bem'],
    ['Olá\n', 'tudo bem', 'tudo bem'],
    ['Olá', ', tudo bem', ', tudo bem'],
    ['Olá', '. Tudo bem', '. Tudo bem'],
  ])('joins %j and %j as %j', (before, text, expected) => {
    expect(joinAtCursor(before, text)).toBe(expected);
  });
});
