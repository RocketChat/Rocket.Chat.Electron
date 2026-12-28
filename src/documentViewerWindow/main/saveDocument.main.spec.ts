import { suggestFileName } from '../saveDocument';

jest.mock('electron', () => ({
  dialog: {},
  session: {},
  webContents: {},
}));

const suggest = (name: string, format = 'markdown') =>
  suggestFileName(`https://server.example/file-upload/id/${name}`, format);

describe('suggestFileName', () => {
  it('shows spaces and accents as people wrote them', () => {
    expect(suggest('Relat%C3%B3rio%20a%C3%A7%C3%A3o%20%C3%BC%20final.md')).toBe(
      'Relatório ação ü final.md'
    );
  });

  it('keeps a name that is not valid percent-encoding', () => {
    expect(suggest('100%.md')).toBe('100%.md');
  });

  it('never turns an encoded separator into a folder', () => {
    expect(suggest('..%2F..%5Cnotes%3A1.md')).toBe('.._.._notes_1.md');
  });

  it('adds the extension when the name has none', () => {
    expect(suggest('Relat%C3%B3rio', 'pdf')).toBe('Relatório.pdf');
  });

  it('falls back to a plain name without a usable URL', () => {
    expect(suggestFileName('not a url', 'pdf')).toBe('document.pdf');
  });
});
