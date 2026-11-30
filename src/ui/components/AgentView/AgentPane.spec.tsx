import { fireEvent, screen } from '@testing-library/react';

import { dispatch } from '../../../store';
import { AGENT_PANEL_RESIZED } from '../../actions';
import { renderWithStore } from '../../test-utils';
import { AgentPane } from './AgentPane';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('../../../store', () => ({ dispatch: jest.fn() }));

jest.mock('./index', () => ({ AgentView: () => null }));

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
});
