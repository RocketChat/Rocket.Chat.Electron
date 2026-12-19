import { act } from '@testing-library/react';

import {
  MENU_BAR_SELECT_SERVER_CLICKED,
  WEBVIEW_ZOOM_LEVEL_CHANGED,
  ZOOM_POPOVER_BUTTON_CLICKED,
} from '../../actions';
import { renderWithStore, screen, userEvent } from '../../test-utils';
import {
  getZoomPercent,
  ZOOM_POPOVER_FLASH_MS,
  ZoomIndicator,
} from './ZoomIndicator';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}:${JSON.stringify(options)}` : key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const mockDispatch = jest.fn();

jest.mock('../../../store', () => ({
  dispatch: (action: unknown) => mockDispatch(action),
}));

jest.mock('@rocket.chat/fuselage', () => {
  const actual = jest.requireActual('@rocket.chat/fuselage');
  return {
    __esModule: true,
    ...actual,
    Dropdown: ({ children }: { children: React.ReactNode }) => (
      <div data-testid='dropdown'>{children}</div>
    ),
  };
});

const A = 'https://a.example/';
const B = 'https://b.example/';

const renderIndicator = (zoomLevels: Record<string, number>, url = A) =>
  renderWithStore(<ZoomIndicator />, {
    preloadedState: { currentView: { url }, zoomLevels },
  });

const buttonLabel = (percent: number) =>
  `tabBar.zoom.label:${JSON.stringify({ percent })}`;

describe('ZoomIndicator', () => {
  beforeEach(() => {
    mockDispatch.mockClear();
  });

  it('computes the percentage with the Electron factor of 1.2 per level', () => {
    expect(getZoomPercent(0)).toBe(100);
    expect(getZoomPercent(1)).toBe(120);
    expect(getZoomPercent(-1)).toBe(83);
    expect(getZoomPercent(9)).toBe(516);
    expect(getZoomPercent(-9)).toBe(19);
  });

  it('is hidden at 100%', () => {
    renderIndicator({ [A]: 0 });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is hidden until the active workspace reports a zoom level', () => {
    renderIndicator({});
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the percentage and sends the popover buttons to main', async () => {
    const user = userEvent.setup();
    renderIndicator({ [A]: 1 });

    await user.click(screen.getByRole('button', { name: buttonLabel(120) }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('zoom-percent')).toHaveTextContent(
      `tabBar.zoom.percent:${JSON.stringify({ percent: 120 })}`
    );

    await user.click(screen.getByRole('button', { name: 'menus.zoomOut' }));
    await user.click(screen.getByRole('button', { name: 'menus.zoomIn' }));
    await user.click(screen.getByRole('button', { name: 'tabBar.zoom.reset' }));

    expect(mockDispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: ZOOM_POPOVER_BUTTON_CLICKED, payload: 'out' },
      { type: ZOOM_POPOVER_BUTTON_CLICKED, payload: 'in' },
      { type: ZOOM_POPOVER_BUTTON_CLICKED, payload: 'reset' },
    ]);
  });

  it('keeps a user-opened popover at 100% so the reset result shows', async () => {
    const user = userEvent.setup();
    const { store } = renderIndicator({ [A]: 1 });

    await user.click(screen.getByRole('button', { name: buttonLabel(120) }));
    act(() => {
      store.dispatch({
        type: WEBVIEW_ZOOM_LEVEL_CHANGED,
        payload: { url: A, zoomLevel: 0 },
      });
    });

    expect(screen.getByTestId('zoom-percent')).toHaveTextContent('100');
    expect(
      screen.getByRole('button', { name: 'tabBar.zoom.reset' })
    ).toBeDisabled();
  });

  it('follows the active workspace', () => {
    const { store } = renderIndicator({ [A]: 1, [B]: -1 });
    expect(
      screen.getByRole('button', { name: buttonLabel(120) })
    ).toBeInTheDocument();

    act(() => {
      store.dispatch({ type: MENU_BAR_SELECT_SERVER_CLICKED, payload: B });
    });

    expect(
      screen.getByRole('button', { name: buttonLabel(83) })
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the popover briefly when the zoom changes from the menu', () => {
    jest.useFakeTimers();
    try {
      const { store } = renderIndicator({ [A]: 1 });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      act(() => {
        store.dispatch({
          type: WEBVIEW_ZOOM_LEVEL_CHANGED,
          payload: { url: A, zoomLevel: 2 },
        });
      });

      expect(screen.getByRole('dialog')).toBeInTheDocument();
      // A flash must leave the workspace clickable.
      expect(
        screen.queryByTestId('zoom-popover-backdrop')
      ).not.toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(ZOOM_POPOVER_FLASH_MS);
      });

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});
