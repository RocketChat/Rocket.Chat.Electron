import { fireEvent, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

import { dispatch } from '../../../store';
import { AGENT_PANEL_RESIZED } from '../../actions';
import { renderWithStore } from '../../test-utils';
import { AgentPane } from './AgentPane';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('../../../store', () => ({ dispatch: jest.fn() }));

jest.mock('./index', () => ({
  AgentView: ({ headerActions }: { headerActions: ReactNode }) => (
    <>{headerActions}</>
  ),
}));

const renderPane = () =>
  renderWithStore(<AgentPane />, {
    preloadedState: {
      isDeveloperModeEnabled: true,
      isAgentPanelOpen: true,
      agentPanelWidth: 400,
      servers: [],
    } as never,
  });

// The cover catches the pointer while a resize is in progress.
const resizeCover = () => document.querySelector('[style*="z-index: 1000"]');

describe('AgentPane resize', () => {
  beforeEach(() => {
    jest.mocked(dispatch).mockClear();
  });

  it('ends the resize when the pointer is cancelled, as on release', () => {
    renderPane();
    fireEvent.pointerDown(screen.getByRole('separator'));
    expect(resizeCover()).not.toBeNull();

    fireEvent(window, new Event('pointercancel'));

    expect(resizeCover()).toBeNull();
    expect(dispatch).toHaveBeenCalledWith({
      type: AGENT_PANEL_RESIZED,
      payload: expect.any(Number),
    });
  });

  it('resizes with the arrow keys, one step at a time', () => {
    const { innerWidth } = window;
    window.innerWidth = 1000;
    try {
      renderPane();
      fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowLeft' });
      // The saved width is 400px and one step is 16px.
      expect(dispatch).toHaveBeenCalledWith({
        type: AGENT_PANEL_RESIZED,
        payload: 416,
      });
    } finally {
      window.innerWidth = innerWidth;
    }
  });

  it('gives the separator the same maximum as the resize limit', () => {
    const { innerWidth } = window;
    window.innerWidth = 1000;
    try {
      renderPane();
      const separator = screen.getByRole('separator');
      expect(separator).toHaveAttribute('aria-valuemin', '360');
      // The window keeps 480px for the workspace, so 1000px leaves 520px for the panel.
      expect(separator).toHaveAttribute('aria-valuemax', '520');
    } finally {
      window.innerWidth = innerWidth;
    }
  });
});

describe('AgentPane header', () => {
  // D4: the side panel keeps these as direct buttons, not items of a "More" menu.
  it('shows Expand and Open in new window as buttons of the side panel header', () => {
    renderPane();
    expect(
      screen.getByRole('button', { name: 'agent.expandPanel' })
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'agent.openInWindow' })
    ).toBeVisible();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
