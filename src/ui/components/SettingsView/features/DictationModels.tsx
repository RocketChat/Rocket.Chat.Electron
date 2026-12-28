import { Box, Callout } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import {
  DICTATION_MODEL_KEYS,
  DICTATION_MODELS,
} from '../../../../dictation/models';
import type { RootState } from '../../../../store/rootReducer';
import { DictationModelRow } from './DictationModelRow';

/** Lists every catalog model so the user can download, remove and choose one. */
export const DictationModels = () => {
  const { t } = useTranslation();
  const selected = useSelector(
    ({ dictationModel }: RootState) => dictationModel
  );
  const models = useSelector(
    ({ dictationModels }: RootState) => dictationModels
  );

  return (
    <>
      <Box fontScale='p2b' marginBlockStart={16} marginBlockEnd={4}>
        {t('settings.options.dictation.models')}
      </Box>
      {models[selected]?.status !== 'ready' && (
        <Callout type='warning'>
          {t('settings.options.dictation.selectedMissing', {
            name: DICTATION_MODELS[selected].name,
          })}
        </Callout>
      )}
      <Box
        role='radiogroup'
        aria-label={t('settings.options.dictation.models')}
      >
        {DICTATION_MODEL_KEYS.map((key) => (
          <DictationModelRow
            key={key}
            modelKey={key}
            state={models[key] ?? { status: 'missing' }}
            isSelected={key === selected}
          />
        ))}
      </Box>
    </>
  );
};
