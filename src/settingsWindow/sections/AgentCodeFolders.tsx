import { Box, Button, IconButton, TextInput } from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentCodeFolder } from '../../agent/common';
import { invoke } from '../../ipc/renderer';

const key = 'settings.options.agentCodeFolders';

const folderName = (path: string) =>
  path.split(/[\\/]/).filter(Boolean).pop() ?? path;

type AgentCodeFoldersProps = {
  /** Goes to the first control, so the field label points at it. */
  id: string;
  folders: AgentCodeFolder[];
  onChange: (folders: AgentCodeFolder[]) => void;
};

/** The chosen code folders, each with what it holds, and a button that adds one. */
export const AgentCodeFolders = ({
  id,
  folders,
  onChange,
}: AgentCodeFoldersProps) => {
  const { t } = useTranslation();
  return (
    <Box display='flex' flexDirection='column' gap={16} width='full'>
      {folders.map((folder, index) => {
        const name = folderName(folder.path);
        return (
          <Box key={index} display='flex' flexDirection='column' gap={8}>
            <Box display='flex' alignItems='center' gap={8}>
              <Box
                display='flex'
                alignItems='baseline'
                gap={8}
                flexGrow={1}
                minWidth={0}
              >
                <Box fontScale='p2m' color='default' flexShrink={0}>
                  {name}
                </Box>
                <Box
                  fontScale='c1'
                  color='hint'
                  title={folder.path}
                  withTruncatedText
                >
                  {folder.path}
                </Box>
              </Box>
              <IconButton
                icon='trash'
                size='small'
                title={t(`${key}.remove`, { folder: name })}
                aria-label={t(`${key}.remove`, { folder: name })}
                onClick={() =>
                  onChange(folders.filter((_, at) => at !== index))
                }
              />
            </Box>
            <Box display='flex'>
              <TextInput
                id={index === 0 ? id : undefined}
                aria-label={t(`${key}.about`, { folder: name })}
                value={folder.about}
                placeholder={t(`${key}.aboutPlaceholder`)}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  onChange(
                    folders.map((other, at) =>
                      at === index
                        ? { ...other, about: event.currentTarget.value }
                        : other
                    )
                  )
                }
              />
            </Box>
          </Box>
        );
      })}
      <Box>
        <Button
          id={folders.length === 0 ? id : undefined}
          variant='secondary'
          size='small'
          icon='plus'
          onClick={async () => {
            const chosen = await invoke('agent/choose-folder');
            if (chosen) onChange([...folders, { path: chosen, about: '' }]);
          }}
        >
          {t(`${key}.add`)}
        </Button>
      </Box>
    </Box>
  );
};
