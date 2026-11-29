import {
  Box,
  Button,
  Icon,
  Menu,
  MenuItem,
  MenuItemContent,
  MenuItemIcon,
  MenuSection,
} from '@rocket.chat/fuselage';
import type { Key } from 'react';
import { useTranslation } from 'react-i18next';

type WorkspacePickerProps = {
  workspaces: { url: string; title: string }[];
  workspaceUrl: string | null;
  /** A conversation stays with the workspace it started in. */
  locked: boolean;
  onSelect: (url: string) => void;
  /** Where the menu opens: above the composer, below a heading. */
  placement?: 'top-start' | 'bottom-start';
};

/** The workspace the agent reads: a choice for a new conversation, fixed after that. */
export const WorkspacePicker = ({
  workspaces,
  workspaceUrl,
  locked,
  onSelect,
  placement = 'top-start',
}: WorkspacePickerProps) => {
  const { t } = useTranslation();
  const current = workspaces.find(({ url }) => url === workspaceUrl);
  if (!current) return null;

  if (locked || workspaces.length < 2) {
    return (
      <Box
        is='span'
        tabIndex={0}
        display='inline-flex'
        alignItems='center'
        gap={4}
        minWidth={0}
        fontScale='c1'
        color='hint'
        title={t(
          locked
            ? 'agent.workspacePicker.locked'
            : 'agent.workspacePicker.only',
          { workspace: current.title }
        )}
      >
        <Icon name='rocketchat' size='x16' />
        <Box is='span' withTruncatedText>
          {current.title}
        </Box>
      </Box>
    );
  }

  return (
    <Menu
      title={t('agent.workspacePicker.title')}
      aria-label={t('agent.workspacePicker.title')}
      icon='rocketchat'
      placement={placement}
      maxWidth='x320'
      button={
        <Button small secondary>
          {current.title}
        </Button>
      }
      onAction={(key: Key) => onSelect(String(key))}
    >
      <MenuSection
        title={t('agent.workspace')}
        items={workspaces.map(({ url, title }) => ({
          key: url,
          title,
          description: new URL(url).host,
        }))}
      >
        {(item) => (
          <MenuItem key={item.key} textValue={item.title}>
            <MenuItemContent>{item.title}</MenuItemContent>
            {item.key === workspaceUrl && <MenuItemIcon name='check' />}
          </MenuItem>
        )}
      </MenuSection>
    </Menu>
  );
};
