import { createRef } from 'react';

import type { AgentProvider } from '../../../agent/common';
import { fireEvent, renderWithStore, screen } from '../../test-utils';
import { Composer } from './Composer';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

// Fuselage hides a dropdown until it measures its anchor, which jsdom cannot.
jest.mock('@rocket.chat/fuselage', () => ({
  __esModule: true,
  ...jest.requireActual('@rocket.chat/fuselage'),
  Dropdown: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(() => Promise.resolve([])),
}));

const renderComposer = (
  text: string,
  onTextChange = jest.fn(),
  provider: AgentProvider = 'claude'
) => {
  const props = {
    text,
    onTextChange,
    lastPrompt: 'Summarize the room',
    links: [],
    onRemoveLink: jest.fn(),
    view: undefined,
    onRemoveView: jest.fn(),
    removedView: undefined,
    onRestoreView: jest.fn(),
    quote: null,
    onRemoveQuote: jest.fn(),
    images: [],
    onImagesChange: jest.fn(),
    provider,
    providerStatuses: [],
    isProviderLocked: false,
    onProviderChange: jest.fn(),
    runtimeMode: 'approval-required' as const,
    onRuntimeModeChange: jest.fn(),
    configs: { claude: [], codex: [], grok: [], opencode: [] },
    onConfigChange: jest.fn(),
    onError: jest.fn(),
    onMention: jest.fn(),
    workspaceUrl: 'https://open.example.com',
    isWorking: false,
    disabled: false,
    onSend: jest.fn(),
    onStop: jest.fn(),
    inputRef: createRef<HTMLTextAreaElement>(),
  };
  const view = renderWithStore(<Composer {...props} />);
  return {
    input: screen.getByRole('combobox'),
    onTextChange,
    setText: (next: string) =>
      view.rerender(<Composer {...props} text={next} />),
  };
};

describe('Composer prompt recall', () => {
  it('puts the last prompt back on ArrowUp in an empty composer', () => {
    const { input, onTextChange } = renderComposer('');
    expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(false);
    expect(onTextChange).toHaveBeenCalledWith('Summarize the room');
  });

  it('empties the composer on ArrowDown right after a recall', () => {
    const { input, onTextChange, setText } = renderComposer('');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    setText('Summarize the room');
    expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(false);
    expect(onTextChange).toHaveBeenLastCalledWith('');
  });

  it('keeps the default caret keys in typed text', () => {
    const { input, onTextChange } = renderComposer('Summarize the room');
    expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(true);
    expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(true);
    expect(onTextChange).not.toHaveBeenCalled();
  });
});
