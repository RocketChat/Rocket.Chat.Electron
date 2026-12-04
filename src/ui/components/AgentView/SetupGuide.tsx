import { Box, Button, Callout, IconButton } from '@rocket.chat/fuselage';
import { clipboard, shell } from 'electron';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentSetupProblem } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { useCopiedFeedback } from '../../windowChrome/useCopiedFeedback';

const CLAUDE_CODE_DOCS = 'https://code.claude.com/docs/en/getting-started';

const STEPS: Record<
  AgentSetupProblem,
  { command?: string; instructionsUrl: string }
> = {
  'claude': {
    command:
      process.platform === 'win32'
        ? 'irm https://claude.ai/install.ps1 | iex'
        : 'curl -fsSL https://claude.ai/install.sh | bash',
    instructionsUrl: CLAUDE_CODE_DOCS,
  },
  'claude-broken': {
    command: 'claude --version',
    instructionsUrl: CLAUDE_CODE_DOCS,
  },
  'node': { instructionsUrl: 'https://nodejs.org/en/download' },
  'login': { command: 'claude auth login', instructionsUrl: CLAUDE_CODE_DOCS },
};

type SetupGuideProps = {
  problem: AgentSetupProblem;
  isChecking: boolean;
  onCheckAgain: () => void;
};

/** Tells the user what to install or do before the agent can start. */
export const SetupGuide = ({
  problem,
  isChecking,
  onCheckAgain,
}: SetupGuideProps) => {
  const { t } = useTranslation();
  const [hasCopied, acknowledgeCopy] = useCopiedFeedback(t('agent.copied'));
  const { command, instructionsUrl } = STEPS[problem];
  const [isInstalling, setIsInstalling] = useState(false);
  const [failure, setFailure] = useState<{
    message: string;
    output?: string;
  } | null>(null);

  const install = async () => {
    setIsInstalling(true);
    setFailure(null);
    try {
      const result = await invoke('agent/install-claude-code');
      if (result.ok) {
        onCheckAgain();
        return;
      }
      setFailure({
        message: t('agent.setup.installFailed'),
        output: result.output,
      });
    } catch (caught) {
      setFailure({
        message: caught instanceof Error ? caught.message : String(caught),
      });
    } finally {
      setIsInstalling(false);
    }
  };

  const logIn = async () => {
    setFailure(null);
    try {
      await invoke('agent/open-claude-login');
    } catch (caught) {
      setFailure({
        message: caught instanceof Error ? caught.message : String(caught),
      });
    }
  };

  // The guide does the first step itself when it can; the user can always run the command.
  const action =
    (problem === 'claude' && {
      label: t('agent.setup.install'),
      onClick: install,
    }) ||
    (problem === 'login' && {
      label: t('agent.setup.logIn'),
      onClick: logIn,
    }) ||
    null;

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={12}
      padding={24}
      color='default'
      style={{ maxWidth: 480 }}
    >
      <Box fontScale='h4'>{t(`agent.setup.${problem}.title`)}</Box>
      <Box fontScale='p2' color='hint'>
        {t(`agent.setup.${problem}.description`)}
      </Box>
      {command && (
        <Box display='flex' alignItems='center' gap={8}>
          <Box
            is='code'
            flexGrow={1}
            fontScale='p2'
            padding={8}
            borderRadius='medium'
            style={{
              fontFamily: 'monospace',
              backgroundColor: 'var(--rcx-color-surface-tint)',
              overflowWrap: 'anywhere',
            }}
          >
            {command}
          </Box>
          <IconButton
            size='small'
            icon={hasCopied ? 'check' : 'copy'}
            title={t('agent.copy')}
            aria-label={t('agent.copy')}
            onClick={() => {
              clipboard.writeText(command);
              acknowledgeCopy();
            }}
          />
        </Box>
      )}
      {failure && (
        <Callout type='danger'>
          {failure.message}
          {failure.output && (
            <Box
              is='pre'
              marginBlockStart={8}
              fontScale='c1'
              style={{
                fontFamily: 'monospace',
                whiteSpace: 'pre-wrap',
                maxHeight: 200,
                overflowY: 'auto',
              }}
            >
              {failure.output}
            </Box>
          )}
        </Callout>
      )}
      <Box display='flex' gap={8} flexWrap='wrap'>
        {action && (
          <Button
            variant='primary'
            loading={isInstalling}
            disabled={isChecking}
            onClick={() => void action.onClick()}
          >
            {action.label}
          </Button>
        )}
        <Button
          variant={action ? undefined : 'primary'}
          loading={isChecking}
          disabled={isInstalling}
          onClick={onCheckAgain}
        >
          {t('agent.setup.checkAgain')}
        </Button>
        <Button onClick={() => void shell.openExternal(instructionsUrl)}>
          {t('agent.setup.instructions')}
        </Button>
      </Box>
    </Box>
  );
};
