import {
  Box,
  Option,
  OptionAvatar,
  OptionColumn,
  OptionContent,
  OptionDescription,
  OptionIcon,
  OptionSkeleton,
  StatusBullet,
  Tile,
} from '@rocket.chat/fuselage';
import type { Keys } from '@rocket.chat/icons';
import type { KeyboardEvent } from 'react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentMention } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { MentionAvatar } from './MentionAvatar';

export type MentionTrigger = {
  kind: AgentMention['kind'];
  term: string;
  /** Where the `@` or `#` is in the text. */
  start: number;
};

/** The `@` or `#` word that ends at the caret, as in the workspace's own composer. */
export const findMentionTrigger = (
  text: string,
  caret: number
): MentionTrigger | null => {
  const match = /(?:^|\s)([@#])([^\s@#]*)$/.exec(text.slice(0, caret));
  if (!match) return null;
  return {
    kind: match[1] === '@' ? 'user' : 'room',
    term: match[2],
    start: caret - match[2].length - 1,
  };
};

/** How a mention reads in the text. */
export const mentionText = (mention: AgentMention) =>
  mention.kind === 'user' ? `@${mention.username}` : `#${mention.name}`;

const labelOf = (mention: AgentMention) =>
  mention.kind === 'user'
    ? mention.name || mention.username
    : mention.fname || mention.name;

const roomIconOf = (mention: Extract<AgentMention, { kind: 'room' }>): Keys => {
  if (mention.team) return mention.type === 'p' ? 'team-lock' : 'team';
  return mention.type === 'p' ? 'hashtag-lock' : 'hashtag';
};

// Each keystroke changes the term; look it up when the typing pauses.
const SEARCH_DELAY_MS = 150;

/** Finds what the user types after `@` or `#`, and moves through the results with the keyboard. */
export const useMentionPopup = ({
  workspaceUrl,
  text,
  caret,
  onSelect,
}: {
  workspaceUrl: string | null;
  text: string;
  caret: number;
  onSelect: (mention: AgentMention, trigger: MentionTrigger) => void;
}) => {
  const listboxId = useId();
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [results, setResults] = useState<{
    key: string;
    trigger: MentionTrigger;
    items: AgentMention[];
  } | null>(null);
  const [focused, setFocused] = useState(0);

  const found = workspaceUrl ? findMentionTrigger(text, caret) : null;
  const trigger = found && found.start !== dismissedAt ? found : null;
  const key = trigger
    ? [workspaceUrl, trigger.kind, trigger.term].join('\n')
    : null;

  useEffect(() => {
    if (!key || !workspaceUrl || !trigger) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      invoke('agent/search-mentions', workspaceUrl, trigger.kind, trigger.term)
        // A search that fails, for example on an older server, finds nothing.
        .catch(() => [])
        .then((items) => {
          if (!current) return;
          setResults({ key, trigger, items });
          setFocused(0);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // The key holds everything the search depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // While a longer term loads, the results of a shorter one narrow at once; null while nothing fits.
  const term = trigger?.term.toLowerCase() ?? '';
  const narrowed =
    results &&
    trigger &&
    results.key.startsWith(`${workspaceUrl}\n`) &&
    results.trigger.kind === trigger.kind &&
    term.startsWith(results.trigger.term.toLowerCase())
      ? results.items.filter((item) =>
          [mentionText(item), item.kind === 'user' ? item.name : item.fname]
            .join(' ')
            .toLowerCase()
            .includes(term)
        )
      : [];
  let items: AgentMention[] | null = null;
  if (results?.key === key) items = results.items;
  else if (narrowed.length > 0) items = narrowed;
  const active = items?.length ? Math.min(focused, items.length - 1) : -1;

  /** Handles the popup's keys; true when the key was for the popup. */
  const handleKeyDown = (event: KeyboardEvent): boolean => {
    if (!trigger) return false;
    if (event.key === 'Escape') {
      setDismissedAt(trigger.start);
      return true;
    }
    // Enter must not send a half-typed mention while its results load.
    if (!items) return event.key === 'Enter' || event.key === 'Tab';
    if (active < 0) return false;
    switch (event.key) {
      case 'ArrowDown':
        setFocused((active + 1) % items.length);
        return true;
      case 'ArrowUp':
        setFocused((active - 1 + items.length) % items.length);
        return true;
      case 'Enter':
      case 'Tab':
        onSelect(items[active], trigger);
        return true;
      default:
        return false;
    }
  };

  return {
    trigger,
    items,
    active,
    setActive: setFocused,
    listboxId,
    activeId: active >= 0 ? `${listboxId}-${active}` : undefined,
    handleKeyDown,
  };
};

type MentionPopupProps = {
  workspaceUrl: string;
  kind: AgentMention['kind'];
  items: AgentMention[] | null;
  active: number;
  listboxId: string;
  onSelect: (mention: AgentMention) => void;
  onHover: (index: number) => void;
};

/** The people or rooms that match what follows `@` or `#`. */
export const MentionPopup = ({
  workspaceUrl,
  kind,
  items,
  active,
  listboxId,
  onSelect,
  onHover,
}: MentionPopupProps) => {
  const { t } = useTranslation();
  const titleId = `${listboxId}-title`;

  return (
    <Tile
      elevation='1'
      padding={0}
      style={{ maxHeight: 264, overflowY: 'auto' }}
    >
      <Box
        id={titleId}
        fontScale='c2'
        color='hint'
        paddingInline={16}
        paddingBlockStart={8}
        paddingBlockEnd={4}
      >
        {t(kind === 'user' ? 'agent.mention.people' : 'agent.mention.rooms')}
      </Box>
      <Box
        is='ul'
        role='listbox'
        id={listboxId}
        aria-labelledby={titleId}
        aria-busy={items === null}
        margin={0}
        padding={0}
        paddingBlockEnd={8}
      >
        {items === null && <OptionSkeleton />}
        {items?.length === 0 && (
          <Option role='option' disabled label={t('agent.mention.none')} />
        )}
        {items?.map((item, index) => (
          <Option
            key={item.id}
            id={`${listboxId}-${index}`}
            ref={
              index === active
                ? (element: Element | null) =>
                    element?.scrollIntoView({ block: 'nearest' })
                : undefined
            }
            role='option'
            focus={index === active}
            selected={index === active}
            // The text box keeps the focus, so typing goes on.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => onHover(index)}
            onClick={() => onSelect(item)}
          >
            <OptionAvatar>
              <MentionAvatar workspaceUrl={workspaceUrl} mention={item} />
            </OptionAvatar>
            {item.kind === 'room' && <OptionIcon name={roomIconOf(item)} />}
            {item.kind === 'user' && item.status && (
              <OptionColumn>
                <StatusBullet
                  status={item.status}
                  role='img'
                  aria-label={t(`tray.presence.${item.status}`)}
                />
              </OptionColumn>
            )}
            <OptionContent>{labelOf(item)}</OptionContent>
            {/* A room without a display name of its own needs no second line. */}
            {mentionText(item).slice(1) !== labelOf(item) && (
              <OptionDescription>{mentionText(item)}</OptionDescription>
            )}
          </Option>
        ))}
      </Box>
    </Tile>
  );
};
