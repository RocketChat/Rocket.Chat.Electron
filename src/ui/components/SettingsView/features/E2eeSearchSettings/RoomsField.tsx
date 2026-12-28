import {
  Box,
  Button,
  ButtonGroup,
  Field,
  FieldDescription,
  FieldLabel,
  FieldRow,
  SelectFiltered,
} from '@rocket.chat/fuselage';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { E2EESearchServerSettings } from '../../../../../e2eeSearch/types';
import type { RootState } from '../../../../../store/rootReducer';
import { KEY } from './constants';
import type { Update } from './constants';

// The rooms that this device indexes, and the action that adds one.
export const RoomsField = ({
  server,
  update,
}: {
  server: E2EESearchServerSettings;
  update: Update;
}) => {
  const { t, i18n } = useTranslation();
  const addId = useId();
  const [selected, setSelected] = useState('');
  const { rooms: chosen } = server.settings;
  const names = new Map(server.rooms?.map(({ rid, name }) => [rid, name]));
  // A refused open has no room status to show, and the warning under Local
  // search index says why.
  const refused = useSelector(({ e2eeSearchIndexStats }: RootState) =>
    e2eeSearchIndexStats?.some(
      (stats) => stats.serverUrl === server.serverUrl && stats.unavailable
    )
  );
  const candidates: [string, string][] = (server.rooms ?? [])
    .filter(({ rid }) => !chosen.includes(rid))
    .map(({ rid, name }) => [rid, name || rid]);

  const dateOf = (ms: number) =>
    new Date(ms).toLocaleString(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

  const statusOf = (rid: string) => {
    const status = server.roomStatus?.[rid];
    if (!status) return undefined;
    if (status.done) {
      return status.limitedSince === undefined
        ? t(`${KEY}.rooms.status.done`)
        : t(`${KEY}.rooms.status.limited`, {
            date: dateOf(status.limitedSince),
          });
    }
    if (status.since === undefined) return t(`${KEY}.rooms.status.waiting`);
    return t(`${KEY}.rooms.status.since`, { date: dateOf(status.since) });
  };

  // A room of the list with no name shows its id. Only a room that is not
  // in the list any more is a room that the user left.
  const labelOf = (rid: string) => {
    if (!server.rooms) return rid;
    if (!names.has(rid)) return t(`${KEY}.rooms.left`);
    return names.get(rid) || rid;
  };

  return (
    <Field>
      <FieldLabel>{t(`${KEY}.rooms.title`)}</FieldLabel>
      <FieldDescription>{t(`${KEY}.rooms.description`)}</FieldDescription>
      {chosen.length === 0 && (
        <FieldRow>
          <Box fontScale='p2' color='hint'>
            {t(`${KEY}.rooms.empty`)}
          </Box>
        </FieldRow>
      )}
      {chosen.length > 0 && !server.roomStatus && !refused && (
        <FieldRow>
          <Box fontScale='c1' color='hint'>
            {t(`${KEY}.rooms.status.unavailable`)}
          </Box>
        </FieldRow>
      )}
      {chosen.map((rid) => {
        const status = statusOf(rid);
        return (
          <FieldRow key={rid} data-qa='e2ee-search-settings-room'>
            <Box display='flex' flexDirection='column' minWidth={0}>
              <Box fontScale='p2m' color='default' withTruncatedText>
                {labelOf(rid)}
              </Box>
              {status && (
                <Box fontScale='c1' color='hint' withTruncatedText>
                  {status}
                </Box>
              )}
            </Box>
            <Button
              size='small'
              variant='secondary-danger'
              onClick={() => update({ removeRooms: [rid] })}
            >
              {t(`${KEY}.rooms.remove`)}
            </Button>
          </FieldRow>
        );
      })}
      {chosen.length > 1 && (
        <FieldRow>
          <ButtonGroup>
            <Button
              size='small'
              variant='secondary-danger'
              onClick={() => update({ removeRooms: chosen })}
            >
              {t(`${KEY}.rooms.removeAll`)}
            </Button>
          </ButtonGroup>
        </FieldRow>
      )}
      {server.rooms ? (
        <FieldRow>
          <Box display='flex' alignItems='center' minWidth={0}>
            <Box minWidth={0} marginInlineEnd={8}>
              <SelectFiltered
                id={addId}
                aria-label={t(`${KEY}.rooms.add`)}
                options={candidates}
                value={selected}
                placeholder={t(`${KEY}.rooms.addPlaceholder`)}
                onChange={(value) => setSelected(String(value))}
                disabled={candidates.length === 0}
              />
            </Box>
            <Button
              variant='primary'
              // The picked room can leave the list, for example when a page
              // added it.
              disabled={!candidates.some(([rid]) => rid === selected)}
              onClick={() => {
                update({ addRooms: [selected] });
                setSelected('');
              }}
            >
              {t(`${KEY}.rooms.add`)}
            </Button>
          </Box>
        </FieldRow>
      ) : (
        <FieldRow>
          <Box fontScale='c1' color='hint'>
            {t(`${KEY}.rooms.openWorkspace`)}
          </Box>
        </FieldRow>
      )}
    </Field>
  );
};
