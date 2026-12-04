import {
  Box,
  Button,
  Callout,
  PasswordInput,
  TextInput,
} from '@rocket.chat/fuselage';
import type { FormEvent } from 'react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { invoke } from '../../../ipc/renderer';

type CredentialsFormProps = {
  workspaceUrl: string;
  onSaved: () => void;
};

export const CredentialsForm = ({
  workspaceUrl,
  onSaved,
}: CredentialsFormProps) => {
  const { t } = useTranslation();
  const userIdField = useId();
  const tokenField = useId();
  const [userId, setUserId] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const result = await invoke(
        'agent/save-credentials',
        workspaceUrl,
        userId,
        token
      );
      if (result.ok) {
        onSaved();
        return;
      }
      setError(result.error);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Box
      is='form'
      onSubmit={save}
      display='flex'
      flexDirection='column'
      gap={12}
      padding={24}
      color='default'
      style={{ maxWidth: 440 }}
    >
      <Box fontScale='h4'>{t('agent.credentials.title')}</Box>
      <Box fontScale='p2' color='hint'>
        {t('agent.credentials.description')}
      </Box>
      <Box is='ol' fontScale='p2' paddingInlineStart={20} margin={0}>
        {(['open', 'add', 'paste'] as const).map((step) => (
          <Box is='li' key={step} marginBlockEnd={4}>
            {t(`agent.credentials.steps.${step}`)}
          </Box>
        ))}
      </Box>
      <Box>
        <Button
          variant='secondary'
          size='small'
          icon='new-window'
          onClick={() =>
            void invoke(
              'agent/open-link',
              new URL('account/tokens', workspaceUrl).href
            )
          }
        >
          {t('agent.credentials.openTokens')}
        </Button>
      </Box>
      <Box is='label' htmlFor={userIdField} fontScale='p2m'>
        {t('agent.credentials.userId')}
      </Box>
      <Box display='flex'>
        <TextInput
          id={userIdField}
          value={userId}
          autoComplete='off'
          onChange={(event) =>
            setUserId((event.target as HTMLInputElement).value)
          }
        />
      </Box>
      <Box is='label' htmlFor={tokenField} fontScale='p2m'>
        {t('agent.credentials.token')}
      </Box>
      <PasswordInput
        id={tokenField}
        value={token}
        autoComplete='off'
        onChange={(event) => setToken((event.target as HTMLInputElement).value)}
      />
      {error && <Callout type='danger'>{error}</Callout>}
      <Box display='flex' justifyContent='flex-end'>
        <Button
          type='submit'
          variant='primary'
          loading={isSaving}
          disabled={isSaving || !userId.trim() || !token.trim()}
        >
          {t('agent.credentials.save')}
        </Button>
      </Box>
    </Box>
  );
};
