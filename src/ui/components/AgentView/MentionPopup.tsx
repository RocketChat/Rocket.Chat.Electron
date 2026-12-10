import {
  Box,
  Icon,
  ItemContent,
  ItemDescription,
  ItemIcon,
  ItemMedia,
  ItemTitle,
  StatusBullet,
} from '@rocket.chat/fuselage';
import type { Keys } from '@rocket.chat/icons';
import type { ComponentType, KeyboardEvent } from 'react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentMention } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import ComposerBoxPopup from '../../../vendor/rocketchat/meteor/views/room/composer/ComposerBoxPopup';
import type { ComposerBoxPopupProps } from '../../../vendor/rocketchat/meteor/views/room/composer/ComposerBoxPopup';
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
  // An Escape closes only the current mention, so a later `@` or `#` at the same place opens again.
  if (!found && dismissedAt !== null) setDismissedAt(null);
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
  const activeMention = items?.[active];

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
    // The option id that ComposerBoxPopup gives each item.
    activeId: activeMention ? `popup-item-${activeMention.id}` : undefined,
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

type MentionOption = { _id: string; mention: AgentMention };

// The copy's default export is memo'd, which drops its item type, so the item type is given here.
const MentionListBox = ComposerBoxPopup as unknown as ComponentType<
  ComposerBoxPopupProps<MentionOption>
>;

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
  // ComposerBoxPopup compares the focused item by identity, so each option is built once per render.
  const options = (items ?? []).map((mention) => ({
    mention,
    _id: mention.id,
  }));

  return (
    // The text box keeps the focus, so typing goes on.
    <Box onMouseDown={(event) => event.preventDefault()}>
      <MentionListBox
        title={t(
          kind === 'user' ? 'agent.mention.people' : 'agent.mention.rooms'
        )}
        listboxId={listboxId}
        items={[
          items
            ? {
                isSuccess: true,
                isLoading: false,
                fetchStatus: 'idle',
                data: options,
              }
            : { isSuccess: false, isLoading: true, fetchStatus: 'fetching' },
        ]}
        focused={options[active]}
        focusVisible
        select={(option) => onSelect(option.mention)}
        hover={(option) => onHover(options.indexOf(option))}
        renderItem={({ item }) => (
          <>
            <ItemMedia>
              <MentionAvatar
                workspaceUrl={workspaceUrl}
                mention={item.mention}
              />
            </ItemMedia>
            {item.mention.kind === 'room' && (
              <ItemIcon>
                <Icon name={roomIconOf(item.mention)} size='x20' />
              </ItemIcon>
            )}
            {item.mention.kind === 'user' && item.mention.status && (
              <ItemIcon>
                <StatusBullet
                  status={item.mention.status}
                  role='img'
                  aria-label={t(`tray.presence.${item.mention.status}`)}
                />
              </ItemIcon>
            )}
            <ItemContent>
              <ItemTitle>
                {labelOf(item.mention)}
                {/* A room without a display name of its own needs no second line. */}
                {mentionText(item.mention).slice(1) !==
                  labelOf(item.mention) && (
                  <ItemDescription inline>
                    {mentionText(item.mention)}
                  </ItemDescription>
                )}
              </ItemTitle>
            </ItemContent>
          </>
        )}
      />
    </Box>
  );
};
