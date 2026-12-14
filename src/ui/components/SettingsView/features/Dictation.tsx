import type { ChangeEvent } from 'react';
import { useCallback, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import { SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED } from '../../../../dictation/actions';
import type { RootAction } from '../../../../store/actions';
import type { RootState } from '../../../../store/rootReducer';
import { DictationModels } from './DictationModels';
import { ToggleField } from './ToggleField';

type DictationProps = {
  className?: string;
};

export const Dictation = (props: DictationProps) => {
  const isDictationEnabled = useSelector(
    ({ isDictationEnabled }: RootState) => isDictationEnabled
  );
  const isDictationSupported = useSelector(
    ({ isDictationSupported }: RootState) => isDictationSupported
  );
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const { t } = useTranslation();
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const isChecked = event.currentTarget.checked;
      dispatch({
        type: SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED,
        payload: isChecked,
      });
    },
    [dispatch]
  );

  const isDictationEnabledId = useId();

  if (!isDictationSupported) {
    return null;
  }

  return (
    <ToggleField
      id={isDictationEnabledId}
      label={t('settings.options.dictation.title')}
      description={t('settings.options.dictation.description', {
        shortcut: process.platform === 'darwin' ? '⇧⌘D' : 'Ctrl+Shift+D',
      })}
      checked={isDictationEnabled}
      onChange={handleChange}
      className={props.className}
    >
      {isDictationEnabled && <DictationModels />}
    </ToggleField>
  );
};
