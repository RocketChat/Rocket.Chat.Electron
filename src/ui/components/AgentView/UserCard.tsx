import {
  Avatar,
  Box,
  Button,
  Icon,
  PositionAnimated,
  Skeleton,
  StatusBullet,
  Tile,
} from '@rocket.chat/fuselage';
import type { RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentUserCard } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { KnownPerson } from './userMentions';
import { createBudget } from './userMentions';

// A pointer that only passes over a name does not open its card.
const OPEN_DELAY_MS = 400;
// Time to move the pointer from the name to the card.
const CLOSE_DELAY_MS = 250;
// shortcut: a presence that changes while cached shows on the next card after a minute; subscribe to presence if that matters.
const CACHE_MS = 60_000;

// undefined: the card did not load; null: the workspace has no such user.
const cards = new Map<
  string,
  { loadedAt: number; card: Promise<AgentUserCard | null | undefined> }
>();

export const loadCard = (conversationId: string, username: string) => {
  const key = `${conversationId}\n${username}`;
  const cached = cards.get(key);
  if (cached && Date.now() - cached.loadedAt < CACHE_MS) return cached.card;
  const card: Promise<AgentUserCard | null | undefined> = invoke(
    'agent/user-card',
    conversationId,
    username
  ).catch(() => {
    // A failed load, such as a rate limit, is asked again on the next hover.
    if (cards.get(key)?.card === card) cards.delete(key);
    return undefined;
  });
  cards.set(key, { loadedAt: Date.now(), card });
  return card;
};

/** The card to show after a load: a load that failed keeps the shown card, or shows the name alone, never "no such user". */
export const cardAfterLoad = (
  shown: AgentUserCard | null | undefined,
  loaded: AgentUserCard | null | undefined,
  username: string
): AgentUserCard | null =>
  loaded !== undefined ? loaded : shown ?? { username, avatar: null };

// Each card reads the workspace up to three times, and a workspace allows about ten calls a minute on a route by default.
const takePrefetch = createBudget(5, 60_000);

/** Loads the card of a name the user can see, so it opens at once on hover; a hover or a click loads beyond the budget. */
const prefetchCard = (conversationId: string, username: string) => {
  const cached = cards.get(`${conversationId}\n${username}`);
  if (cached && Date.now() - cached.loadedAt < CACHE_MS) return;
  if (takePrefetch()) void loadCard(conversationId, username);
};

// An answer that streams asks for the people at most this often.
const PEOPLE_FRESH_MS = 2000;

const seenPeople = new Map<
  string,
  { loadedAt: number; people: Promise<KnownPerson[]> }
>();

const loadSeenPeople = (conversationId: string) => {
  const cached = seenPeople.get(conversationId);
  if (cached && Date.now() - cached.loadedAt < PEOPLE_FRESH_MS)
    return cached.people;
  const people = invoke('agent/seen-people', conversationId).catch(() =>
    cached ? cached.people : []
  );
  seenPeople.set(conversationId, { loadedAt: Date.now(), people });
  return people;
};

/** The people the agent read in this conversation; reloaded while the answer `text` grows, as each read adds people. */
export const useSeenPeople = (conversationId: string | null, text: string) => {
  const [people, setPeople] = useState<KnownPerson[]>([]);
  useEffect(() => {
    if (!conversationId) return undefined;
    let current = true;
    void loadSeenPeople(conversationId).then((next) => {
      // The list only grows, so the same length is the same list.
      if (current)
        setPeople((shown) => (shown.length === next.length ? shown : next));
    });
    return () => {
      current = false;
    };
  }, [conversationId, text]);
  return people;
};

/** The person's clock now, as the workspace's user card shows it: 19:35 (UTC -3). */
export const localTime = (
  utcOffset: number,
  language: string,
  now = Date.now()
) =>
  `${new Intl.DateTimeFormat(language, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(
    now + utcOffset * 3_600_000
  )} (UTC ${utcOffset >= 0 ? '+' : ''}${utcOffset})`;

type UserCardProps = {
  conversationId: string;
  username: string;
  anchor: HTMLElement;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onClose: () => void;
};

/** A short card of a person named in an answer, with a button that opens a direct message with them. */
const UserCard = ({
  conversationId,
  username,
  anchor,
  onPointerEnter,
  onPointerLeave,
  onClose,
}: UserCardProps) => {
  const { t, i18n } = useTranslation();
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const [card, setCard] = useState<AgentUserCard | null | undefined>();

  useEffect(() => {
    let current = true;
    let loaded = false;
    setCard(undefined);
    // The stored card shows at once; the card read now replaces it.
    invoke('agent/stored-user-card', conversationId, username).then(
      (stored) => current && !loaded && stored && setCard(stored),
      () => undefined
    );
    loadCard(conversationId, username).then((next) => {
      if (!current) return;
      loaded = true;
      setCard((shown) => cardAfterLoad(shown, next, username));
    });
    return () => {
      current = false;
    };
  }, [conversationId, username]);

  const openDirectMessage = () => {
    if (!card?.directMessageUrl) return;
    void invoke('agent/open-link', card.directMessageUrl);
    onClose();
  };

  const name = card?.name ?? username;
  const presence = card?.status ? t(`tray.presence.${card.status}`) : null;

  return (
    <PositionAnimated
      visible='visible'
      anchor={anchorRef as RefObject<Element>}
      placement='bottom-start'
      margin={4}
    >
      {/* No focus move on open: a card opened by hover must not take the focus from what the user is doing. */}
      <Box
        role='dialog'
        aria-label={t('agent.userCard.label', { username })}
        // Position sets the style prop, so the size goes in Box props.
        width={300}
        maxWidth='calc(100vw - 32px)'
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          onClose();
          anchor.focus();
        }}
      >
        <Tile elevation='2'>
          <Box display='flex' flexDirection='column' gap={16}>
            <Box display='flex' alignItems='center' gap={12} minWidth={0}>
              {card?.avatar ? (
                <Avatar size='x36' url={card.avatar} alt='' />
              ) : (
                <Box
                  flexShrink={0}
                  width='x36'
                  height='x36'
                  borderRadius='medium'
                  backgroundColor='tint'
                />
              )}
              <Box
                display='flex'
                flexDirection='column'
                minWidth={0}
                flexGrow={1}
              >
                <Box
                  display='flex'
                  alignItems='center'
                  gap={4}
                  minWidth={0}
                  fontScale='h4'
                  color='titles-labels'
                >
                  {card?.status && (
                    <StatusBullet
                      status={card.status}
                      role='img'
                      aria-label={presence ?? ''}
                    />
                  )}
                  <Box withTruncatedText title={name}>
                    {card === undefined ? <Skeleton width={120} /> : name}
                  </Box>
                </Box>
                {(presence || card?.statusText) && (
                  <Box
                    fontScale='p2'
                    color='hint'
                    withTruncatedText
                    title={card?.statusText}
                  >
                    {[presence, card?.statusText].filter(Boolean).join(' - ')}
                  </Box>
                )}
              </Box>
            </Box>
            {card === null && (
              <Box color='hint'>{t('agent.userCard.notFound')}</Box>
            )}
            {card &&
              ((card.name && card.name !== card.username) ||
                card.utcOffset !== undefined) && (
                <Box
                  is='ul'
                  display='flex'
                  flexDirection='column'
                  gap={8}
                  margin={0}
                  padding={0}
                  style={{ listStyle: 'none' }}
                >
                  {card.name && card.name !== card.username && (
                    <Box
                      is='li'
                      display='flex'
                      alignItems='center'
                      gap={8}
                      minWidth={0}
                    >
                      <Box is='span' display='flex' color='hint'>
                        <Icon name='at' size='x20' />
                      </Box>
                      <Box withTruncatedText>{card.username}</Box>
                    </Box>
                  )}
                  {card.utcOffset !== undefined && (
                    <Box
                      is='li'
                      display='flex'
                      alignItems='center'
                      gap={8}
                      minWidth={0}
                    >
                      <Box is='span' display='flex' color='hint'>
                        <Icon name='clock' size='x20' />
                      </Box>
                      <Box withTruncatedText>
                        {localTime(card.utcOffset, i18n.language)}
                      </Box>
                    </Box>
                  )}
                </Box>
              )}
            {card?.directMessageUrl && (
              <Button size='small' icon='balloon' onClick={openDirectMessage}>
                {t('agent.userCard.directMessage')}
              </Button>
            )}
          </Box>
        </Tile>
      </Box>
    </PositionAnimated>
  );
};

/**
 * Opens the card of a person named in an answer: on a short hover, a click, or
 * Enter on the name. The card stays open while the pointer is over it.
 */
export const useUserCard = (
  conversationId: string | null,
  mentions: HTMLElement[]
) => {
  const [open, setOpen] = useState<{
    anchor: HTMLElement;
    username: string;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const later = (action: () => void, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(action, delay);
  };
  const keepOpen = () => clearTimeout(timer.current);
  const close = () => {
    clearTimeout(timer.current);
    setOpen(null);
  };

  // The callback ref of the answer's body: it listens on whichever node the body mounts.
  const attachBody = useCallback(
    (element: HTMLElement | null) => {
      if (!element || !conversationId) return undefined;
      const mentionOf = (target: EventTarget | null) =>
        (target as HTMLElement | null)?.closest?.<HTMLElement>(
          '[data-agent-user]'
        ) ?? null;
      const show = (anchor: HTMLElement) =>
        setOpen((current) =>
          current?.anchor === anchor
            ? current
            : { anchor, username: anchor.dataset.agentUser ?? '' }
        );
      const onOver = (event: PointerEvent) => {
        const anchor = mentionOf(event.target);
        if (anchor) later(() => show(anchor), OPEN_DELAY_MS);
      };
      const onOut = (event: PointerEvent) => {
        if (mentionOf(event.target) && !mentionOf(event.relatedTarget))
          later(() => setOpen(null), CLOSE_DELAY_MS);
      };
      const onClick = (event: MouseEvent) => {
        const anchor = mentionOf(event.target);
        if (!anchor) return;
        clearTimeout(timer.current);
        show(anchor);
      };
      const onKeyDown = (event: KeyboardEvent) => {
        const anchor = mentionOf(event.target);
        if (!anchor) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          clearTimeout(timer.current);
          show(anchor);
        } else if (event.key === 'Escape') {
          close();
        }
      };
      element.addEventListener('pointerover', onOver);
      element.addEventListener('pointerout', onOut);
      element.addEventListener('click', onClick);
      element.addEventListener('keydown', onKeyDown);
      return () => {
        clearTimeout(timer.current);
        element.removeEventListener('pointerover', onOver);
        element.removeEventListener('pointerout', onOut);
        element.removeEventListener('click', onClick);
        element.removeEventListener('keydown', onKeyDown);
      };
    },
    [conversationId]
  );

  // A name loads its card when it scrolls into view, before the user points at it.
  useEffect(() => {
    if (!conversationId || mentions.length === 0) return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        prefetchCard(
          conversationId,
          (target as HTMLElement).dataset.agentUser ?? ''
        );
      }
    });
    for (const mention of mentions) observer.observe(mention);
    return () => observer.disconnect();
  }, [conversationId, mentions]);

  // The card stays where it opened, so a scroll or a click elsewhere closes it.
  useEffect(() => {
    if (!open) return undefined;
    const onScroll = () => close();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('[role=dialog]') && target !== open.anchor) close();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  // A name that left the screen, such as in a closed panel, keeps no card at the window's corner.
  if (
    !open ||
    !conversationId ||
    !open.anchor.isConnected ||
    open.anchor.getClientRects().length === 0
  )
    return { attachBody, userCard: null };
  const userCard = (
    <UserCard
      key={open.username}
      conversationId={conversationId}
      username={open.username}
      anchor={open.anchor}
      onPointerEnter={keepOpen}
      onPointerLeave={() => later(() => setOpen(null), CLOSE_DELAY_MS)}
      onClose={close}
    />
  );
  return { attachBody, userCard };
};
