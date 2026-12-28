export const MAX_QUERY_TOKENS = 16;

// Built with the constructor: the TypeScript target is older than the
// Unicode property escapes, but the Electron runtime supports them.
// The same split as the index tokenizer (schema.ts): marks (\p{M}) stay in
// the word, like the vowel signs of Indic scripts, private-use characters
// (\p{Co}) stay too, and the emoji variation selectors U+FE0E and U+FE0F
// separate words.
const NON_WORD = new RegExp(
  '[^\\p{L}\\p{N}\\p{M}\\p{Co}]+|[\\uFE0E\\uFE0F]+',
  'u'
);
const HAS_LETTER = new RegExp('[\\p{L}\\p{N}\\p{Co}]', 'u');

export const queryWords = (text: string): string[] =>
  text
    .normalize('NFKC')
    .split(NON_WORD)
    .filter((word) => HAS_LETTER.test(word));

// Turns raw user input into a safe FTS5 MATCH expression. Each word becomes
// a quoted prefix term, so FTS5 operators in the input are plain text.
// Returns '' when the input has no words. The caller must not run MATCH then.
// Throws above MAX_QUERY_TOKENS words: a MATCH without the other words would
// find messages that lack them. The bridge refuses such a query first.
export const toMatch = (text: string): string => {
  const words = queryWords(text);
  if (words.length > MAX_QUERY_TOKENS) {
    throw new RangeError(`query has more than ${MAX_QUERY_TOKENS} words`);
  }
  return words.map((token) => `"${token.replaceAll('"', '""')}"*`).join(' ');
};
