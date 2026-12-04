import { Box, IconButton } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ImageViewer, openImageMenu, THUMBNAIL_BORDER } from './ImageViewer';

type AttachedImagesProps = {
  images: string[];
  size: number;
  onRemove?: (index: number) => void;
};

/** The images the user attached, as thumbnails that open in the viewer. */
export const AttachedImages = ({
  images,
  size,
  onRemove,
}: AttachedImagesProps) => {
  const { t } = useTranslation();
  const [viewing, setViewing] = useState<number | null>(null);
  const caption = (index: number) =>
    t('agent.attachment.caption', { index: index + 1 });

  return (
    <Box display='flex' flexWrap='wrap' gap={8}>
      {images.map((src, index) => (
        // The same image can be attached twice, so the place is the key.
        // eslint-disable-next-line react/no-array-index-key
        <Box key={index} is='span' position='relative' display='block'>
          <img
            src={src}
            alt={caption(index)}
            role='button'
            tabIndex={0}
            draggable={false}
            onClick={() => setViewing(index)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              setViewing(index);
            }}
            onContextMenu={(event) => openImageMenu(event, caption(index))}
            style={{
              display: 'block',
              height: size,
              width: 'auto',
              maxWidth: size * 2,
              objectFit: 'cover',
              boxSizing: 'border-box',
              border: THUMBNAIL_BORDER,
              borderRadius: 8,
              background: 'var(--rcx-color-surface-tint)',
              cursor: 'zoom-in',
            }}
          />
          {onRemove && (
            <Box
              is='span'
              position='absolute'
              insetBlockStart={4}
              insetInlineEnd={4}
              borderRadius='full'
              backgroundColor='light'
              elevation='1'
            >
              <IconButton
                size='mini'
                icon='cross'
                title={t('agent.attachment.remove')}
                aria-label={t('agent.attachment.remove')}
                onClick={() => onRemove(index)}
              />
            </Box>
          )}
        </Box>
      ))}
      {viewing !== null && (
        <ImageViewer
          images={images.map((src, index) => ({
            src,
            alt: caption(index),
            caption: caption(index),
          }))}
          initialIndex={viewing}
          onClose={() => setViewing(null)}
        />
      )}
    </Box>
  );
};
