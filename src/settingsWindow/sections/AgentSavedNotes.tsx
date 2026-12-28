import {
  Box,
  Button,
  ButtonGroup,
  IconButton,
  TextAreaInput,
} from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentSavedNote } from '../../agent/common';
import { MAX_NOTE_LENGTH } from '../../agent/common';
import type { RootState } from '../../store/rootReducer';
import { UNDO_DELETE_MS } from './undoDelete';

const key = 'settings.options.agentMemories';

/** The notes that the user saved from the agent's cards, each with Edit and Delete. */
export const AgentSavedNotes = ({
  notes,
  onChange,
}: {
  notes: AgentSavedNote[];
  onChange: (notes: AgentSavedNote[]) => void;
}) => {
  const { t, i18n } = useTranslation();
  const servers = useSelector(({ servers }: RootState) => servers);
  const [deleted, setDeleted] = useState<AgentSavedNote | null>(null);
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  // The Edit button that takes the focus back when its field closes.
  const [closedId, setClosedId] = useState<string | null>(null);

  useEffect(() => {
    if (!deleted) return;
    const timer = setTimeout(() => setDeleted(null), UNDO_DELETE_MS);
    return () => clearTimeout(timer);
  }, [deleted]);

  const closeEdit = () => {
    setClosedId(edit?.id ?? null);
    setEdit(null);
  };
  const saveEdit = () => {
    const text = edit?.text.replace(/\s+/g, ' ').trim();
    if (!text) return;
    onChange(
      notes.map((note) =>
        note.id === edit?.id ? { ...note, text, savedAt: Date.now() } : note
      )
    );
    closeEdit();
  };

  return (
    <>
      {deleted && (
        <Box display='flex' alignItems='center' gap={8} role='status'>
          <Box fontScale='c1' color='hint' flexGrow={1}>
            {t(`${key}.noteDeleted`)}
          </Box>
          <Button
            variant='secondary'
            size='small'
            onClick={() => {
              onChange([...notes, deleted]);
              setDeleted(null);
            }}
          >
            {t(`${key}.undo`)}
          </Button>
        </Box>
      )}
      {notes.length > 0 && (
        <Box
          is='ul'
          display='flex'
          flexDirection='column'
          gap={12}
          aria-label={t(`${key}.notes`)}
        >
          {notes.map((note) => (
            <Box
              key={note.id}
              is='li'
              display='flex'
              alignItems='center'
              gap={8}
              width='full'
            >
              {edit?.id === note.id ? (
                <Box
                  display='flex'
                  flexDirection='column'
                  gap={8}
                  flexGrow={1}
                  minWidth={0}
                >
                  <Box display='flex'>
                    <TextAreaInput
                      autoFocus
                      rows={2}
                      maxLength={MAX_NOTE_LENGTH}
                      aria-label={t(`${key}.note`)}
                      value={edit.text}
                      onChange={({ currentTarget }) =>
                        setEdit({ id: note.id, text: currentTarget.value })
                      }
                    />
                  </Box>
                  <ButtonGroup>
                    <Button
                      variant='primary'
                      size='small'
                      disabled={!edit.text.trim()}
                      onClick={saveEdit}
                    >
                      {t(`${key}.saveNote`)}
                    </Button>
                    <Button
                      variant='secondary'
                      size='small'
                      onClick={closeEdit}
                    >
                      {t(`${key}.cancelEdit`)}
                    </Button>
                  </ButtonGroup>
                </Box>
              ) : (
                <>
                  <Box flexGrow={1} minWidth={0}>
                    <Box fontScale='p2m' style={{ overflowWrap: 'anywhere' }}>
                      {note.text}
                    </Box>
                    <Box fontScale='c1' color='hint' withTruncatedText>
                      {[
                        servers.find(({ url }) => url === note.workspaceUrl)
                          ?.title ?? note.workspaceUrl,
                        t(`${key}.savedAt`, {
                          date: new Intl.DateTimeFormat(i18n.language, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(note.savedAt),
                        }),
                      ].join(' · ')}
                    </Box>
                  </Box>
                  <IconButton
                    autoFocus={closedId === note.id}
                    icon='edit'
                    size='small'
                    title={t(`${key}.editNote`)}
                    aria-label={`${t(`${key}.editNote`)}: ${note.text}`}
                    onClick={() => setEdit({ id: note.id, text: note.text })}
                  />
                  <IconButton
                    icon='trash'
                    size='small'
                    title={t(`${key}.deleteNote`)}
                    aria-label={`${t(`${key}.deleteNote`)}: ${note.text}`}
                    onClick={() => {
                      setDeleted(note);
                      onChange(notes.filter(({ id }) => id !== note.id));
                    }}
                  />
                </>
              )}
            </Box>
          ))}
        </Box>
      )}
    </>
  );
};
