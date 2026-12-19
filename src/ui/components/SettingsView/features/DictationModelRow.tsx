import {
  Box,
  Button,
  ProgressBar,
  RadioButton,
  Tag,
} from '@rocket.chat/fuselage';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import type { Dispatch } from 'redux';

import type { DictationModelState } from '../../../../dictation/actions';
import {
  DICTATION_MODEL_DOWNLOAD_CANCELLED,
  DICTATION_MODEL_DOWNLOAD_REQUESTED,
  DICTATION_MODEL_REMOVE_REQUESTED,
  SETTINGS_SET_DICTATION_MODEL_CHANGED,
} from '../../../../dictation/actions';
import type { DictationModelKey } from '../../../../dictation/models';
import { DICTATION_MODELS } from '../../../../dictation/models';
import type { RootAction } from '../../../../store/actions';

type DictationModelRowProps = {
  modelKey: DictationModelKey;
  state: DictationModelState;
  isSelected: boolean;
};

/** One catalog model: what it is, where its download stands, and whether dictation uses it. */
export const DictationModelRow = ({
  modelKey,
  state,
  isSelected,
}: DictationModelRowProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const id = useId();
  const { name, quality, size } = DICTATION_MODELS[modelKey];
  const ratio =
    state.status === 'downloading' && state.totalBytes > 0
      ? state.receivedBytes / state.totalBytes
      : 0;

  const status = (() => {
    switch (state.status) {
      case 'downloading':
        return t('settings.options.dictation.modelDownloading', {
          receivedBytes: state.receivedBytes,
          totalBytes: state.totalBytes,
          ratio,
        });
      case 'ready':
        return t('settings.options.dictation.modelReady');
      case 'error':
        return t('settings.options.dictation.modelError', {
          message: state.message,
        });
      default:
        return t('settings.options.dictation.modelMissing');
    }
  })();

  return (
    <Box
      display='flex'
      alignItems='center'
      marginBlockStart={12}
      data-model={modelKey}
    >
      <RadioButton
        id={id}
        name='dictation-model'
        checked={isSelected}
        disabled={state.status !== 'ready'}
        onChange={() =>
          dispatch({
            type: SETTINGS_SET_DICTATION_MODEL_CHANGED,
            payload: modelKey,
          })
        }
      />
      <Box flexGrow={1} flexShrink={1} marginInline={12} minWidth={0}>
        <Box display='flex' alignItems='center'>
          <Box is='label' htmlFor={id} fontScale='p2m' marginInlineEnd={8}>
            {name}
          </Box>
          {isSelected && (
            <Tag variant='primary'>{t('settings.options.dictation.inUse')}</Tag>
          )}
        </Box>
        <Box fontScale='c1' color='hint'>
          {t(`settings.options.dictation.quality.${quality}`)} ·{' '}
          {t('settings.options.dictation.size', { size })}
        </Box>
        <Box
          fontScale='c1'
          color={state.status === 'error' ? 'danger' : 'hint'}
        >
          {status}
        </Box>
        {state.status === 'downloading' && (
          <Box marginBlockStart={4}>
            <ProgressBar percentage={ratio * 100} />
          </Box>
        )}
      </Box>
      {state.status === 'downloading' && (
        <Button
          size='small'
          variant='secondary'
          onClick={() =>
            dispatch({
              type: DICTATION_MODEL_DOWNLOAD_CANCELLED,
              payload: modelKey,
            })
          }
        >
          {t('settings.options.dictation.cancel')}
        </Button>
      )}
      {state.status === 'ready' && (
        <Button
          size='small'
          variant='secondary-danger'
          onClick={() =>
            dispatch({
              type: DICTATION_MODEL_REMOVE_REQUESTED,
              payload: modelKey,
            })
          }
        >
          {t('settings.options.dictation.remove')}
        </Button>
      )}
      {(state.status === 'missing' || state.status === 'error') && (
        <Button
          size='small'
          variant='secondary'
          onClick={() =>
            dispatch({
              type: DICTATION_MODEL_DOWNLOAD_REQUESTED,
              payload: modelKey,
            })
          }
        >
          {t('settings.options.dictation.download')}
        </Button>
      )}
    </Box>
  );
};
