import '@testing-library/jest-dom';

import { fireEvent, waitFor } from '@testing-library/react';
import { createStore } from 'redux';

import { SETTINGS_SET_DICTATION_SHORTCUT_CHANGED } from '../../../../dictation/actions';
import { invoke } from '../../../../ipc/renderer';
import { rootReducer } from '../../../../store/rootReducer';
import { renderWithStore, screen } from '../../../test-utils';
import { DictationShortcut } from './DictationShortcut';

jest.mock('../../../../ipc/renderer', () => ({
  invoke: jest.fn(async () => false),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const setup = () => {
  const store = createStore(rootReducer);
  // Spied before render, because the component keeps the dispatch it first receives.
  const dispatch = jest.spyOn(store, 'dispatch');
  renderWithStore(<DictationShortcut />, { store });
  return {
    dispatch,
    input: screen.getByTestId('dictation-shortcut-input'),
    save: screen.getByTestId('dictation-shortcut-save'),
  };
};

const savedShortcuts = (dispatch: jest.SpyInstance) =>
  dispatch.mock.calls.filter(
    ([action]) => action.type === SETTINGS_SET_DICTATION_SHORTCUT_CHANGED
  );

describe('DictationShortcut', () => {
  it('records a pressed combination and saves it', async () => {
    const { dispatch, input, save } = setup();
    fireEvent.keyDown(input, {
      // Option+Shift+D types Î on macOS; other platforms keep the letter.
      key: process.platform === 'darwin' ? 'Î' : 'D',
      code: 'KeyD',
      altKey: true,
      shiftKey: true,
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(savedShortcuts(dispatch)).toEqual([
        [
          {
            type: SETTINGS_SET_DICTATION_SHORTCUT_CHANGED,
            payload: 'Alt+Shift+D',
          },
        ],
      ])
    );
  });

  it('refuses a combination that typing would trigger', () => {
    const { dispatch, input, save } = setup();
    fireEvent.keyDown(input, { key: 'd', shiftKey: true });
    fireEvent.click(save);
    expect(savedShortcuts(dispatch)).toEqual([]);
    expect(
      screen.getByText('settings.options.dictation.shortcutNeedsModifier')
    ).toBeInTheDocument();
  });

  it('refuses a combination the app already uses', () => {
    const { dispatch, input, save } = setup();
    fireEvent.keyDown(input, { key: 'c', metaKey: true });
    fireEvent.click(save);
    expect(savedShortcuts(dispatch)).toEqual([]);
    expect(
      screen.getByText('settings.options.telephonyShortcut.reservedByApp')
    ).toBeInTheDocument();
  });

  it('refuses a combination a menu item already uses', async () => {
    jest.mocked(invoke).mockResolvedValueOnce(true);
    const { dispatch, input, save } = setup();
    fireEvent.keyDown(input, {
      key: 'D',
      code: 'KeyD',
      metaKey: true,
      shiftKey: true,
    });
    fireEvent.click(save);
    expect(
      await screen.findByText(
        'settings.options.telephonyShortcut.reservedByApp'
      )
    ).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith(
      'dictation/is-shortcut-taken',
      'CommandOrControl+Shift+D'
    );
    expect(savedShortcuts(dispatch)).toEqual([]);
  });

  it('lets Tab move the focus instead of recording it', () => {
    const { input } = setup();
    const before = (input as HTMLInputElement).value;
    const notPrevented = fireEvent.keyDown(input, { key: 'Tab' });
    expect(notPrevented).toBe(true);
    expect(input).toHaveValue(before);
  });
});
