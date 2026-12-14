import '@testing-library/jest-dom';

import { createStore } from 'redux';

import { SETTINGS_SET_DICTATION_MODEL_CHANGED } from '../../../../dictation/actions';
import { rootReducer } from '../../../../store/rootReducer';
import { renderWithStore, screen } from '../../../test-utils';
import { Dictation } from './Dictation';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('Dictation', () => {
  it('renders nothing where the platform cannot dictate', () => {
    const { container } = renderWithStore(<Dictation />);

    expect(container).toBeEmptyDOMElement();
  });

  it('lists the four models and lets only a downloaded one be chosen', () => {
    const store = createStore(rootReducer, {
      isDictationSupported: true,
      isDictationEnabled: true,
      dictationModel: 'whisper-large-v3-turbo',
      dictationModels: {
        'whisper-base': { status: 'ready', sizeBytes: 84962880 },
      },
    } as any);
    // Spied before render, because the component keeps the dispatch it first receives.
    const dispatch = jest.spyOn(store, 'dispatch');
    renderWithStore(<Dictation />, { store });

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(4);
    expect(screen.getByLabelText('Whisper Tiny')).toBeDisabled();
    expect(screen.getByLabelText('Whisper Base')).toBeEnabled();
    expect(
      screen.getByText('settings.options.dictation.selectedMissing')
    ).toBeInTheDocument();

    screen.getByLabelText('Whisper Base').click();

    expect(dispatch).toHaveBeenCalledWith({
      type: SETTINGS_SET_DICTATION_MODEL_CHANGED,
      payload: 'whisper-base',
    });
  });
});
