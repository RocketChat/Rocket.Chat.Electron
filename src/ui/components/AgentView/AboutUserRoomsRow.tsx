import {
  Box,
  Button,
  ButtonGroup,
  CheckBox,
  Icon,
  TextInput,
  Throbber,
  ToggleSwitch,
} from '@rocket.chat/fuselage';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentAboutUserRooms,
  AgentEntry,
  AgentMention,
  AgentWrittenRoom,
} from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { MentionAvatar } from './MentionAvatar';

const CHOSEN_AT_FIRST = 5;
const MAX_RESULTS = 5;
const CARD = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  paddingInline: 12,
  paddingBlock: 12,
  borderWidth: 'default',
  borderColor: 'extra-light',
  borderRadius: 'medium',
  role: 'group',
} as const;

const nameOf = (mention: AgentMention) =>
  mention.kind === 'user'
    ? mention.name || `@${mention.username}`
    : `#${mention.fname || mention.name}`;

/** Asks which rooms and direct messages the agent reads for "How I work"; it starts after the answer. */
export const AboutUserRoomsRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => {
  const { t } = useTranslation();
  const {
    status,
    workspaceUrl,
    rooms,
    others = [],
    messages: readCount = 0,
  } = entry.data as AgentAboutUserRooms;
  const [added, setAdded] = useState<AgentMention[]>([]);
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [term, setTerm] = useState('');
  const [isDeep, setIsDeep] = useState(false);
  const [failed, setFailed] = useState<'load' | 'start' | null>(null);
  const idPrefix = useId();
  const needsRooms = status === 'choosing' && !rooms;
  const hasLoadFailed = needsRooms && failed === 'load';
  const isLoading = needsRooms && !hasLoadFailed;

  useEffect(() => {
    if (!isLoading || !conversationId) return;
    invoke('agent/load-about-user-rooms', conversationId).catch(() =>
      setFailed('load')
    );
  }, [isLoading, conversationId]);

  const listed: AgentWrittenRoom[] = [
    ...(rooms ?? []),
    ...added.map((mention) => ({ mention, messages: null })),
  ];
  const listedIds = new Set(listed.map(({ mention }) => mention.id));
  const isChosen = (id: string, index: number) =>
    changed[id] ?? index < CHOSEN_AT_FIRST;
  const chosen = listed
    .map(({ mention }) => mention)
    .filter(({ id }, index) => isChosen(id, index));
  const wanted = term.trim().replace(/^[@#]/, '').toLowerCase();
  const results = wanted
    ? others
        .filter(
          (mention) =>
            !listedIds.has(mention.id) &&
            [
              mention.name,
              mention.kind === 'user' ? mention.username : mention.fname,
            ].some((name) => name?.toLowerCase().includes(wanted))
        )
        .slice(0, MAX_RESULTS)
    : [];

  const add = (mention: AgentMention) => {
    setAdded((current) => [...current, mention]);
    setChanged((current) => ({ ...current, [mention.id]: true }));
    setTerm('');
  };

  const start = () => {
    if (!conversationId) return;
    setFailed(null);
    invoke('agent/start-about-user', conversationId, chosen, isDeep).catch(() =>
      setFailed('start')
    );
  };

  if (status === 'reading') {
    return (
      <Box {...CARD} aria-label={t('agent.aboutUser.rooms.reading')}>
        <Box
          display='flex'
          alignItems='center'
          gap={8}
          fontScale='p2b'
          color='default'
        >
          {t('agent.aboutUser.rooms.reading')}
          <Throbber size='x12' inheritColor />
        </Box>
        <Box fontScale='c1' color='hint' role='status'>
          {t('agent.aboutUser.rooms.readSoFar', { count: readCount })}
        </Box>
        <Box fontScale='c1' color='hint'>
          {t('agent.aboutUser.rooms.readingHint')}
        </Box>
        <ButtonGroup>
          <Button
            size='small'
            onClick={() => {
              if (!conversationId) return;
              invoke('agent/stop-about-user-reading', conversationId).catch(
                () => undefined
              );
            }}
          >
            {t(
              readCount === 0
                ? 'agent.aboutUser.rooms.stop'
                : 'agent.aboutUser.rooms.useThese'
            )}
          </Button>
        </ButtonGroup>
      </Box>
    );
  }

  return (
    <Box {...CARD} aria-label={t('agent.aboutUser.rooms.title')}>
      <Box display='flex' flexDirection='column' gap={4}>
        <Box fontScale='p2b' color='default'>
          {t('agent.aboutUser.rooms.title')}
        </Box>
        <Box fontScale='c1' color='hint'>
          {t('agent.aboutUser.rooms.description')}
        </Box>
      </Box>

      {isLoading && (
        <Box
          display='flex'
          alignItems='center'
          gap={8}
          fontScale='c1'
          color='hint'
          role='status'
        >
          <Throbber size='x12' inheritColor />
          {t('agent.aboutUser.rooms.loading')}
        </Box>
      )}
      {hasLoadFailed && (
        <>
          <Box fontScale='c1' color='danger' role='alert'>
            {t('agent.aboutUser.rooms.loadFailed')}
          </Box>
          <ButtonGroup>
            <Button size='small' onClick={() => setFailed(null)}>
              {t('agent.aboutUser.rooms.retry')}
            </Button>
          </ButtonGroup>
        </>
      )}
      {rooms?.length === 0 && added.length === 0 && (
        <Box fontScale='c1' color='hint'>
          {t('agent.aboutUser.rooms.none')}
        </Box>
      )}

      {listed.map(({ mention, messages, hasMore }, index) => (
        <Box
          key={mention.id}
          display='flex'
          alignItems='center'
          gap={8}
          minWidth={0}
        >
          <CheckBox
            id={`${idPrefix}${mention.id}`}
            checked={isChosen(mention.id, index)}
            onChange={({ currentTarget: { checked } }) =>
              setChanged((current) => ({ ...current, [mention.id]: checked }))
            }
          />
          <Box flexShrink={0}>
            <MentionAvatar workspaceUrl={workspaceUrl} mention={mention} />
          </Box>
          <Box
            is='label'
            htmlFor={`${idPrefix}${mention.id}`}
            fontScale='p2'
            color='default'
            flexGrow={1}
            withTruncatedText
          >
            {nameOf(mention)}
          </Box>
          {messages !== null && (
            <Box fontScale='c1' color='hint' flexShrink={0}>
              {hasMore
                ? t('agent.aboutUser.rooms.many', { count: messages })
                : t('agent.aboutUser.rooms.messages', { count: messages })}
            </Box>
          )}
        </Box>
      ))}

      {!needsRooms && (
        <Box display='flex' flexDirection='column' gap={8}>
          <Box display='flex'>
            <TextInput
              value={term}
              placeholder={t('agent.aboutUser.rooms.add')}
              aria-label={t('agent.aboutUser.rooms.add')}
              endAddon={<Icon name='magnifier' size='x20' />}
              onChange={(event) => setTerm(event.currentTarget.value)}
            />
          </Box>
          {wanted && results.length === 0 && (
            <Box fontScale='c1' color='hint' role='status'>
              {t('agent.aboutUser.rooms.noMatch')}
            </Box>
          )}
          {results.length > 0 && (
            <Box
              display='flex'
              flexDirection='column'
              alignItems='start'
              gap={4}
            >
              {results.map((mention) => (
                <Button
                  key={mention.id}
                  size='small'
                  variant='secondary'
                  icon='plus'
                  onClick={() => add(mention)}
                >
                  {nameOf(mention)}
                </Button>
              ))}
            </Box>
          )}
        </Box>
      )}

      {!needsRooms && (
        <Box display='flex' alignItems='start' gap={8}>
          <ToggleSwitch
            id={`${idPrefix}deep`}
            aria-describedby={`${idPrefix}deep-hint`}
            checked={isDeep}
            onChange={({ currentTarget: { checked } }) => setIsDeep(checked)}
          />
          <Box display='flex' flexDirection='column' minWidth={0}>
            <Box
              is='label'
              htmlFor={`${idPrefix}deep`}
              fontScale='p2'
              color='default'
            >
              {t('agent.aboutUser.rooms.deep')}
            </Box>
            <Box id={`${idPrefix}deep-hint`} fontScale='c1' color='hint'>
              {t('agent.aboutUser.rooms.deepHint')}
            </Box>
          </Box>
        </Box>
      )}
      {failed === 'start' && (
        <Box fontScale='c1' color='danger' role='alert'>
          {t('agent.aboutUser.rooms.startFailed')}
        </Box>
      )}
      {!needsRooms && (
        <ButtonGroup>
          <Button
            size='small'
            variant='primary'
            disabled={chosen.length === 0}
            onClick={start}
          >
            {t('agent.aboutUser.rooms.start', { count: chosen.length })}
          </Button>
        </ButtonGroup>
      )}
    </Box>
  );
};
