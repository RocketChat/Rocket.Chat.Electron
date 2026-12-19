import { Box, Button, ButtonGroup, Callout } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type {
  AgentActivity,
  AgentConversation,
  AgentCut,
} from '../../../agent/common';

export type CutAnswer = { conversation: AgentConversation; cut?: AgentCut };

/** The conversations whose answer the last run of the app cut, in list order; none while the switch is off. */
export const cutAnswers = (
  conversations: AgentConversation[],
  activity: AgentActivity,
  canResume: boolean
): CutAnswer[] =>
  canResume
    ? conversations.flatMap((conversation) => {
        const mark = activity[conversation.id];
        return mark?.state === 'cut' ? [{ conversation, cut: mark.cut }] : [];
      })
    : [];

/** The date and time of a cut, so an answer cut yesterday does not read as cut today. */
export const cutTime = (at: number, language: string) =>
  new Date(at).toLocaleString(language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

type CutNoticeProps = {
  cuts: CutAnswer[];
  onOpen: (conversationId: string) => void;
  onResumeAll: () => void;
  onDismiss: () => void;
};

/** One notice at start for every answer that a quit or a crash cut, so none waits unseen in the list. */
export const CutNotice = ({
  cuts,
  onOpen,
  onResumeAll,
  onDismiss,
}: CutNoticeProps) => {
  const { t, i18n } = useTranslation();
  if (cuts.length === 0) return null;
  return (
    <Box paddingInline={16} paddingBlock={8} data-qa='agent-cut-notice'>
      <Callout
        type='warning'
        title={t('agent.cutNotice.title', { count: cuts.length })}
        actions={
          <ButtonGroup>
            <Button size='small' variant='secondary' onClick={onDismiss}>
              {t('agent.note.dismiss')}
            </Button>
            <Button size='small' variant='primary' onClick={onResumeAll}>
              {t('agent.cutNotice.resumeAll')}
            </Button>
          </ButtonGroup>
        }
      >
        <Box is='ul' style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {cuts.map(({ conversation, cut }) => (
            <Box
              is='li'
              key={conversation.id}
              display='flex'
              alignItems='center'
              paddingBlock={4}
              style={{ gap: 8 }}
            >
              <Box flexGrow={1} style={{ minWidth: 0 }}>
                <Box fontScale='p2b' withTruncatedText>
                  {conversation.title || t('agent.newConversation')}
                </Box>
                {conversation.preview && (
                  <Box fontScale='c1' color='hint' withTruncatedText>
                    {conversation.preview}
                  </Box>
                )}
                {cut && (
                  <Box fontScale='c1' color='hint'>
                    {t(`agent.cutNotice.${cut.cause}`, {
                      time: cutTime(cut.at, i18n.language),
                      interpolation: { escapeValue: false },
                    })}
                  </Box>
                )}
              </Box>
              <Button
                size='small'
                variant='secondary'
                onClick={() => onOpen(conversation.id)}
                aria-label={t('agent.cutNotice.openLabel', {
                  title: conversation.title || t('agent.newConversation'),
                  interpolation: { escapeValue: false },
                })}
              >
                {t('agent.cutNotice.open')}
              </Button>
            </Box>
          ))}
        </Box>
        <Box>{t('agent.cutNotice.hint')}</Box>
      </Callout>
    </Box>
  );
};
