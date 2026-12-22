import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import MarkdownContent from './MarkdownContent';

const OPEN_LINK = 'document-viewer-window/open-link';

const invoke = jest.fn();

jest.mock('electron', () => ({
  ipcRenderer: {
    invoke: (...args: unknown[]) => invoke(...args),
  },
}));

jest.mock('dompurify', () => ({
  __esModule: true,
  default: {
    sanitize: (html: string) => html,
  },
}));

jest.mock('highlight.js', () => ({
  __esModule: true,
  default: {
    getLanguage: () => true,
    highlight: () => ({ value: 'code' }),
  },
}));

jest.mock('marked', () => {
  class Marked {
    use() {
      return this;
    }

    setOptions() {
      return this;
    }

    parse(text: string) {
      return `<p>${text}</p>`;
    }
  }
  return { Marked };
});

jest.mock('marked-highlight', () => ({
  markedHighlight: () => ({}),
}));

describe('MarkdownContent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders fetched markdown content', async () => {
    invoke.mockResolvedValue('Hello');
    const { unmount } = render(
      <MarkdownContent
        url='https://example.com/doc.md'
        partition='persist:https://example.com'
      />
    );

    await waitFor(
      () => {
        expect(screen.getByText('Hello')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );
    expect(invoke).toHaveBeenCalledWith(
      'document-viewer/fetch-content',
      'https://example.com/doc.md',
      'https://example.com'
    );
    unmount();
  });

  it('shows error message when fetch fails', async () => {
    invoke.mockRejectedValue(new Error('network down'));
    const { unmount } = render(
      <MarkdownContent
        url='https://example.com/doc.md'
        partition='persist:https://example.com'
      />
    );
    await waitFor(
      () => {
        expect(screen.getByText('network down')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );
    unmount();
  });

  it.each([
    ['../page.html', 'file:///docs/page.html', false],
    ['https://example.com/page', 'https://example.com/page', true],
  ])(
    'handles a click on the image map area %s itself',
    async (href, resolved, opens) => {
      invoke.mockResolvedValue(
        `<map name="m"><area href="${href}" alt="hotspot" /></map>`
      );
      const { container } = render(
        <MarkdownContent
          url={opens ? 'https://example.com/doc.md' : 'file:///docs/a/doc.md'}
          partition='persist:https://example.com'
        />
      );
      await waitFor(() =>
        expect(container.querySelector('area')).toBeInTheDocument()
      );

      // fireEvent returns false when the default navigation was prevented.
      expect(fireEvent.click(container.querySelector('area')!)).toBe(false);
      expect(
        invoke.mock.calls.filter(([channel]) => channel === OPEN_LINK)
      ).toEqual(opens ? [[OPEN_LINK, resolved]] : []);
    }
  );

  it('still handles links after switching to source and back', async () => {
    invoke.mockResolvedValue('<a href="https://example.com/page">link</a>');
    const props = {
      url: 'https://example.com/doc.md',
      partition: 'persist:https://example.com',
    };
    const { rerender } = render(<MarkdownContent {...props} />);
    await screen.findByText('link');
    rerender(<MarkdownContent {...props} isRaw />);
    rerender(<MarkdownContent {...props} />);

    expect(fireEvent.click(screen.getByText('link'))).toBe(false);
    expect(invoke).toHaveBeenCalledWith(OPEN_LINK, 'https://example.com/page');
  });
});
