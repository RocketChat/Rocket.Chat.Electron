import { Box, Button, Icon } from '@rocket.chat/fuselage';
import type { KeyboardEvent, MouseEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentImageResolution } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { ImageSourceBadge } from './ImageSourceBadge';
import type { ViewerImage } from './ImageViewer';
import { ImageViewer, openImageMenu, THUMBNAIL_BORDER } from './ImageViewer';
import { remember } from './boundedCache';

// An answer renders again on every streamed chunk; resolve each image once.
// The settled result lets a remounted image draw its last state at once.
type Resolving = {
  promise: Promise<AgentImageResolution>;
  result?: AgentImageResolution;
};
const resolutions = new Map<string, Resolving>();

// The images the user approved, so a remount does not ask again.
const approvals = new Set<string>();

const resolutionKey = (
  conversationId: string,
  src: string,
  approved: boolean
) => `${conversationId}\n${src}\n${approved}`;

const resolveImage = (
  conversationId: string,
  src: string,
  approved: boolean
) => {
  const key = resolutionKey(conversationId, src, approved);
  const cached = resolutions.get(key);
  if (cached) return cached.promise;
  const entry: Resolving = {
    promise: invoke('agent/resolve-image', conversationId, src, approved),
  };
  remember(resolutions, key, entry);
  // A failed image, such as one asked while offline, is tried again on the next mount.
  void entry.promise.then(
    (result) => {
      if (result.kind === 'failed') resolutions.delete(key);
      else entry.result = result;
    },
    () => resolutions.delete(key)
  );
  return entry.promise;
};

type AgentImageProps = {
  conversationId: string;
  src: string;
  alt: string;
  /** One of several images side by side. */
  compact?: boolean;
};

/**
 * An image in the agent's answer. The main process loads it: workspace images
 * at once, any other host only after the user reads its URL and approves it.
 */
export const AgentImage = ({
  conversationId,
  src,
  alt,
  compact = false,
}: AgentImageProps) => {
  const { t } = useTranslation();
  const [approved, setApproved] = useState(() =>
    approvals.has(`${conversationId}\n${src}`)
  );
  const approve = () => {
    approvals.add(`${conversationId}\n${src}`);
    setApproved(true);
  };
  const [viewing, setViewing] = useState<{
    images: ViewerImage[];
    index: number;
  } | null>(null);
  const closeViewer = useCallback(() => setViewing(null), []);
  const [resolution, setResolution] = useState<AgentImageResolution | null>(
    () =>
      resolutions.get(resolutionKey(conversationId, src, approved))?.result ??
      null
  );

  useEffect(() => {
    let current = true;
    resolveImage(conversationId, src, approved).then(
      (next) => current && setResolution(next),
      () =>
        current &&
        setResolution({ kind: 'failed', url: src, reason: 'unavailable' })
    );
    return () => {
      current = false;
    };
  }, [conversationId, src, approved]);

  if (!resolution || (approved && resolution.kind === 'ask')) {
    return (
      <Box
        is='span'
        role='status'
        aria-label={t('agent.image.loading')}
        display='inline-block'
        borderRadius='medium'
        backgroundColor='tint'
        style={{ width: 160, height: 90 }}
      />
    );
  }

  if (resolution.kind === 'loaded') {
    // The viewer pages through the loaded images of the same answer.
    const openViewer = (event: MouseEvent | KeyboardEvent) => {
      const thumb = event.currentTarget as HTMLImageElement;
      // An image inside a link follows the link.
      if (thumb.closest('a')) return;
      event.preventDefault();
      const thumbs = [
        ...(thumb
          .closest('[data-agent-answer]')
          ?.querySelectorAll<HTMLImageElement>('img[data-caption]') ?? [thumb]),
      ].filter((image) => !image.closest('a'));
      setViewing({
        images: thumbs.map((image) => ({
          src: image.src,
          alt: image.alt,
          caption: image.dataset.caption ?? '',
          source: {
            url: image.dataset.url ?? '',
            external: image.dataset.external === 'true',
            seen: image.dataset.seen === 'true',
          },
        })),
        index: Math.max(0, thumbs.indexOf(thumb)),
      });
    };
    return (
      // A block box gives an image without a size of its own (an SVG avatar)
      // a width to fill; a shrink-to-fit box collapses it to nothing.
      <Box is='span' position='relative' display='block' maxWidth='100%'>
        <img
          src={resolution.dataUrl}
          alt={alt}
          data-caption={[alt, resolution.url].filter(Boolean).join(' · ')}
          data-url={resolution.url}
          data-external={resolution.external}
          data-seen={resolution.seen}
          role='button'
          tabIndex={0}
          aria-label={alt || t('agent.image.preview')}
          decoding='async'
          loading='lazy'
          draggable={false}
          onClick={openViewer}
          onContextMenu={(event) => openImageMenu(event, alt)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') openViewer(event);
          }}
          style={{
            display: 'block',
            ...(compact
              ? { height: '10rem', width: 'auto', maxWidth: '20rem' }
              : { maxWidth: 'min(100%, 30rem)', maxHeight: '20rem' }),
            objectFit: compact ? 'cover' : 'contain',
            boxSizing: 'border-box',
            border: THUMBNAIL_BORDER,
            borderRadius: 8,
            background: 'var(--rcx-color-surface-tint)',
            cursor: 'zoom-in',
          }}
        />
        <Box
          is='span'
          position='absolute'
          insetBlockStart={8}
          insetInlineStart={8}
        >
          <ImageSourceBadge
            url={resolution.url}
            external={resolution.external}
            seen={resolution.seen}
          />
        </Box>
        {viewing && (
          <ImageViewer
            images={viewing.images}
            initialIndex={viewing.index}
            onClose={closeViewer}
          />
        )}
      </Box>
    );
  }

  if (resolution.kind === 'failed') {
    return (
      <Box
        is='span'
        role='alert'
        display='inline-flex'
        alignItems='center'
        gap={6}
        paddingInline={8}
        paddingBlock={4}
        borderRadius='medium'
        backgroundColor='tint'
        color='hint'
        fontScale='c1'
      >
        <Icon name='warning' size='x16' />
        {[t('agent.image.unavailable'), alt, resolution.url]
          .filter(Boolean)
          .join(' · ')}
      </Box>
    );
  }

  // Another host: the user sees the full URL and where it came from before anything loads.
  return (
    <Box
      is='span'
      display='inline-flex'
      flexDirection='column'
      alignItems='flex-start'
      gap={6}
      maxWidth='100%'
      paddingInline={12}
      paddingBlock={8}
      borderWidth='default'
      borderColor='extra-light'
      borderRadius='medium'
    >
      <Box
        is='code'
        fontScale='c1'
        fontFamily='mono'
        style={{ wordBreak: 'break-all' }}
      >
        {resolution.url}
      </Box>
      <Box
        is='span'
        fontScale='c1'
        color={resolution.seen ? 'hint' : 'status-font-on-warning'}
      >
        {t(resolution.seen ? 'agent.image.seen' : 'agent.image.unseen')}
      </Box>
      <Button variant='secondary' size='small' icon='image' onClick={approve}>
        {t('agent.image.load')}
      </Button>
    </Box>
  );
};
