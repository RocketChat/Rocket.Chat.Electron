import { Box, Button, FieldError, TextInput } from '@rocket.chat/fuselage';
import type { KeyboardEvent } from 'react';
import { useCallback, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import { SETTINGS_SET_DICTATION_SHORTCUT_CHANGED } from '../../../../dictation/actions';
import { invoke } from '../../../../ipc/renderer';
import type { RootAction } from '../../../../store/actions';
import type { RootState } from '../../../../store/rootReducer';
import {
  eventToAccelerator,
  formatAcceleratorForDisplay,
} from '../../../../telephony/acceleratorDisplay';
import { isReservedTelephonyShortcutAccelerator } from '../../../../telephony/shortcuts';

// Without Ctrl, Cmd or Alt the shortcut would start dictation while the user types.
const hasCommandModifier = (accelerator: string): boolean =>
  /(^|\+)(CommandOrControl|Control|Alt)\+/.test(accelerator);

/** Records the key combination that starts and stops dictation. */
export const DictationShortcut = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const shortcut = useSelector(
    ({ dictationShortcut }: RootState) => dictationShortcut
  );
  const [draft, setDraft] = useState(shortcut);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setDraft(shortcut), [shortcut]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDraft(shortcut);
        setError(null);
        return;
      }
      const accelerator = eventToAccelerator(event);
      if (!accelerator) return;
      event.preventDefault();
      setDraft(accelerator);
      setError(null);
    },
    [shortcut]
  );

  const handleSave = useCallback(async () => {
    if (!hasCommandModifier(draft)) {
      setError(t('settings.options.dictation.shortcutNeedsModifier'));
      return;
    }
    if (
      isReservedTelephonyShortcutAccelerator(draft) ||
      (await invoke('dictation/is-shortcut-taken', draft))
    ) {
      setError(
        t('settings.options.telephonyShortcut.reservedByApp', {
          accelerator: formatAcceleratorForDisplay(draft),
        })
      );
      return;
    }
    setError(null);
    dispatch({ type: SETTINGS_SET_DICTATION_SHORTCUT_CHANGED, payload: draft });
  }, [dispatch, draft, t]);

  const inputId = useId();

  return (
    <>
      <Box
        is='label'
        htmlFor={inputId}
        fontScale='p2b'
        marginBlockStart={16}
        marginBlockEnd={4}
        display='block'
      >
        {t('settings.options.dictation.shortcut')}
      </Box>
      <Box display='flex' alignItems='center' gap='x8'>
        <TextInput
          id={inputId}
          data-testid='dictation-shortcut-input'
          readOnly
          value={formatAcceleratorForDisplay(draft)}
          onKeyDown={handleKeyDown}
          aria-describedby={error ? `${inputId}-error` : undefined}
        />
        <Button
          data-testid='dictation-shortcut-save'
          type='button'
          disabled={draft === shortcut}
          onClick={() => void handleSave()}
        >
          {t('settings.options.telephonyShortcut.save')}
        </Button>
      </Box>
      {error && <FieldError id={`${inputId}-error`}>{error}</FieldError>}
    </>
  );
};
