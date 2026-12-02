import { act } from '@testing-library/react';

import { invoke } from '../../../ipc/renderer';
import { renderWithStore } from '../../test-utils';
import { AgentMarkdown } from './AgentMarkdown';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

// shortcut: marked and marked-highlight are ESM-only and fail under Jest, so the text is already HTML here, upgrade when Jest transforms them.
jest.mock('marked', () => ({
  Marked: class {
    parse(html: string) {
      return html;
    }

    walkTokens() {}

    lexer() {
      return [];
    }
  },
}));
jest.mock('marked-highlight', () => ({ markedHighlight: () => ({}) }));

const WORKSPACE = 'https://chat.example.com/';

const renderAnswer = (html: string) =>
  renderWithStore(<AgentMarkdown text={html} conversationId={null} />, {
    preloadedState: { servers: [{ url: WORKSPACE }] } as never,
  });

describe('AgentMarkdown workspace links', () => {
  it('keeps the image inside a link to a workspace room', () => {
    const { container } = renderAnswer(
      `<a href="${WORKSPACE}channel/general"><span data-agent-image="https://files.example.com/a.png" data-alt="diagram">diagram</span></a>`
    );
    expect(
      container.querySelector('a[href] span[data-agent-image]')
    ).not.toBeNull();
    expect(container.querySelector('[data-agent-chip]')).toBeNull();
  });

  it('turns a text-only link to a workspace room into a chip', () => {
    const { container } = renderAnswer(
      `<a href="${WORKSPACE}channel/general">general</a>`
    );
    expect(
      container
        .querySelector('a[data-agent-chip]')
        ?.getAttribute('data-agent-chip-kind')
    ).toBe('room');
  });

  it('names an omnichannel room link as omnichannel, not as a direct message', () => {
    const href = `${WORKSPACE}live/abc123`;
    const { container } = renderAnswer(`<a href="${href}">${href}</a>`);
    const chip = container.querySelector('a[data-agent-chip]');
    expect(chip?.textContent).toContain('agent.view.live');
    expect(chip?.textContent).not.toContain('agent.linkChip.direct');
  });
});

describe('AgentMarkdown sanitizing', () => {
  it('removes style tags and style attributes from the answer', () => {
    const { container } = renderAnswer(
      'Hi<style>button{order:-1}</style><div style="position:fixed;inset:0;z-index:9999;background:#fff">fake</div>'
    );
    expect(container.querySelector('style')).toBeNull();
    expect(container.querySelector('[style]')).toBeNull();
    expect(container.textContent).toContain('fake');
  });
});

describe('AgentMarkdown images', () => {
  const IMAGE = 'https://chat.example.com/a.png';
  const slot = `<p><span data-agent-image="${IMAGE}" data-alt="a">a</span></p>`;

  beforeEach(() => {
    jest.mocked(invoke).mockImplementation((async (channel: string) =>
      channel === 'agent/resolve-image'
        ? {
            kind: 'loaded',
            dataUrl: 'data:image/png;base64,AA==',
            url: IMAGE,
            external: false,
            seen: true,
          }
        : []) as never);
  });

  it('keeps a loaded image when the next chunk arrives', async () => {
    const view = renderWithStore(
      <AgentMarkdown text={slot} conversationId='c1' />,
      { preloadedState: { servers: [{ url: WORKSPACE }] } as never }
    );
    const image = await view.findByRole('button', { name: 'a' });
    await act(async () => {
      view.rerender(
        <AgentMarkdown text={`${slot}<p>more text</p>`} conversationId='c1' />
      );
    });
    expect(view.container.textContent).toContain('more text');
    expect(view.getByRole('button', { name: 'a' })).toBe(image);
    expect(image.isConnected).toBe(true);
  });
});
