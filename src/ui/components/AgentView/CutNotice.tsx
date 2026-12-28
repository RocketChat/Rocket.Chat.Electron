import { Box, Button, ButtonGroup, Callout } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type {
  AgentActivity,
  AgentConversation,
  AgentCut,
} from '../../../agent/common';

export type CutAnswer = {
  conversation: AgentConversation;
  cut?: AgentCut;
  prompt?: string;
};

/** The conversations whose answer the last run of the app cut, in list order; none while the switch is off. */
export const cutAnswers = (
  conversations: AgentConversation[],
  activity: AgentActivity,
  canResume: boolean
): CutAnswer[] =>
  canResume
    ? conversations.flatMap((conversation) => {
        const mark = activity[conversation.id];
        return mark?.state === 'cut'
          ? [{ conversation, cut: mark.cut, prompt: mark.prompt }]
          : [];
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
  // One run of the app cut them all, so one cause and the latest time say it once.
  const latest = cuts.reduce<AgentCut | undefined>(
    (found, { cut }) => (cut && (!found || cut.at > found.at) ? cut : found),
    undefined
  );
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
        {latest && (
          <Box>
            {t(`agent.cutNotice.${latest.cause}`, {
              time: cutTime(latest.at, i18n.language),
              interpolation: { escapeValue: false },
            })}
          </Box>
        )}
        <Box is='ul' style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {cuts.map(({ conversation, prompt }) => {
            const title = conversation.title || t('agent.newConversation');
            // A title made from the prompt already says it.
            const isNamedByPrompt = prompt?.startsWith(title.replace(/…$/, ''));
            return (
              <Box
                is='li'
                key={conversation.id}
                display='flex'
                alignItems='center'
                paddingBlock={4}
                style={{ gap: 8 }}
              >
                <Box
                  flexGrow={1}
                  withTruncatedText
                  style={{ minWidth: 0 }}
                  data-qa='agent-cut-row'
                >
                  <Box is='span' fontScale='p2b'>
                    {title}
                  </Box>
                  {prompt && !isNamedByPrompt && (
                    <Box is='span' color='hint'>
                      {' · '}
                      {prompt}
                    </Box>
                  )}
                </Box>
                <Button
                  size='small'
                  variant='secondary'
                  onClick={() => onOpen(conversation.id)}
                  aria-label={t('agent.cutNotice.openLabel', {
                    title,
                    interpolation: { escapeValue: false },
                  })}
                >
                  {t('agent.cutNotice.open')}
                </Button>
              </Box>
            );
          })}
        </Box>
        <Box>{t('agent.cutNotice.hint')}</Box>
      </Callout>
    </Box>
  );
};
