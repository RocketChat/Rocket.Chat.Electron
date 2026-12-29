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

// A word, in parts of at most 128 characters, or the white space between words.
// A part does not end before a character that joins the text before it: a mark,
// a Korean vowel or final consonant in each of its forms, a Kirat Rai vowel.
// Only a run of more than 32 of them is cut, always at the same place in the
// run, so the same word has the same form in a message and in a query.
const JOINING =
  '\\p{M}\\u1160-\\u11FF\\u3133\\u3135\\u3136\\u313A-\\u313F\\u314F-\\u3163\\uFFA3\\uFFA5\\uFFA6\\uFFAA-\\uFFAF\\uFFC2-\\uFFDC\\uFF9E\\uFF9F\\u{16D67}\\u{16D68}';
const TEXT_PART = new RegExp(
  `[^\\s${JOINING}]{1,96}[${JOINING}]{0,32}|[${JOINING}]{1,32}|\\s+`,
  'gu'
);

// Without half of a character (one part of a surrogate pair) at the end.
export const cutText = (text: string, max: number): string =>
  text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

// The form that the index stores and that a query uses.
// normalize() gets one short part at a time. Its time grows with the square of
// the length for some texts, such as a long run of combining marks, so one
// message of another user could block the app.
export const toIndexText = (text: string): string =>
  text.replace(TEXT_PART, (part) => part.normalize('NFKC'));

export const queryWords = (text: string): string[] =>
  toIndexText(text)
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
  // A repeated word finds nothing more and makes snippet() slower.
  return [...new Set(words)]
    .map((token) => `"${token.replaceAll('"', '""')}"*`)
    .join(' ');
};
