import { Box, FieldGroup, Tag } from '@rocket.chat/fuselage';
import { useCallback, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { E2EE_SEARCH_NUMBER_SETTINGS } from '../../../../../e2eeSearch/settings';
import type { E2EESearchServerSettings } from '../../../../../e2eeSearch/types';
import { invoke } from '../../../../../ipc/renderer';
import { SettingGroupDivider } from '../SettingGroupDivider';
import { ToggleField } from '../ToggleField';
import { PaceField } from './PaceField';
import { RoomsField } from './RoomsField';
import { KEY } from './constants';
import type { Update } from './constants';

// The local search settings of one workspace, for its last signed-in user.
export const ServerSettings = ({
  server,
}: {
  server: E2EESearchServerSettings;
}) => {
  const { t } = useTranslation();
  const toggleId = useId();
  const update = useCallback<Update>(
    (patch) => {
      if (server.userId === undefined) return Promise.resolve(undefined);
      return invoke(
        'e2ee-search-settings/update',
        server.serverUrl,
        server.userId,
        patch
      ).catch(() => undefined);
    },
    [server.serverUrl, server.userId]
  );

  return (
    <Box
      is='section'
      data-qa='e2ee-search-settings-server'
      display='flex'
      flexDirection='column'
      marginBlockEnd={24}
    >
      <Box fontScale='h4' color='default' withTruncatedText>
        {server.title}
      </Box>
      <Box fontScale='c1' color='hint' withTruncatedText marginBlockEnd={8}>
        {server.serverUrl}
      </Box>
      {server.userId === undefined ? (
        <Box fontScale='p2' color='hint'>
          {t(`${KEY}.signIn`)}
        </Box>
      ) : (
        <>
          <FieldGroup>
            <ToggleField
              id={toggleId}
              label={
                <Box
                  is='span'
                  display='inline-flex'
                  alignItems='center'
                  gap={8}
                >
                  {t(`${KEY}.enabled.title`)}
                  <Tag variant='featured'>{t(`${KEY}.experimental`)}</Tag>
                </Box>
              }
              description={t(`${KEY}.enabled.description`)}
              checked={server.settings.enabled}
              onChange={(event) =>
                update({ enabled: event.currentTarget.checked })
              }
            />
          </FieldGroup>
          {server.settings.enabled && (
            <>
              <SettingGroupDivider />
              <FieldGroup>
                <RoomsField server={server} update={update} />
              </FieldGroup>
              <SettingGroupDivider />
              <Box fontScale='p2m' color='default'>
                {t(`${KEY}.pace.title`)}
              </Box>
              <Box fontScale='p2' color='hint' marginBlockEnd={24}>
                {t(`${KEY}.pace.description`)}
              </Box>
              <FieldGroup>
                {E2EE_SEARCH_NUMBER_SETTINGS.map(({ field, min, max }) => (
                  <PaceField
                    key={field}
                    field={field}
                    min={min}
                    max={max}
                    value={server.settings[field]}
                    update={update}
                  />
                ))}
              </FieldGroup>
            </>
          )}
        </>
      )}
    </Box>
  );
};
