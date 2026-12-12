import { highlightCode, highlightToolInput } from './codeHighlight';

describe('highlightCode', () => {
  it('colors a known language and escapes the code', () => {
    const html = highlightCode('const a = "<b>";', 'js');
    expect(html).toContain('<span class="hljs-keyword">const</span>');
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('<b>');
  });

  it('leaves an unknown or missing language to plain text', () => {
    expect(highlightCode('x', 'cobol')).toBeNull();
    expect(highlightCode('x', undefined)).toBeNull();
  });
});

describe('highlightToolInput', () => {
  it('colors JSON input only', () => {
    expect(highlightToolInput('{"roomName":"react-native"}')).toContain(
      '<span class="hljs-string">&quot;react-native&quot;</span>'
    );
    expect(highlightToolInput('not json <b>')).toBeNull();
  });
});
