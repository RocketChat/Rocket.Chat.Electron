import { Box, IconButton, ModalBackdrop, Slider } from '@rocket.chat/fuselage';
import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { invoke } from '../../../ipc/renderer';
import type { ImageSource } from './ImageSourceBadge';
import { ImageSourceBadge } from './ImageSourceBadge';

const MAX_ZOOM = 8;
/** Frames a thumbnail, so an image with a background like the panel's keeps its edge. */
export const THUMBNAIL_BORDER = '1px solid var(--rcx-color-stroke-light)';
// The toolbar and the caption take this much of the window height.
const CHROME_HEIGHT = 160;

// The previous and next buttons take this much of the window width.
const GALLERY_WIDTH = 112;
const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])';

const readAvailableSize = (gallery: boolean) => ({
  width: window.innerWidth * 0.92 - (gallery ? GALLERY_WIDTH : 0),
  height: Math.max(1, window.innerHeight - CHROME_HEIGHT),
});

// An SVG has no pixel size of its own: draw it at the size it shows, sharp on this screen.
const drawAsPng = (image: HTMLImageElement) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.clientWidth * window.devicePixelRatio);
  canvas.height = Math.round(image.clientHeight * window.devicePixelRatio);
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
};

/** Opens the save and copy menu of an image at the pointer. */
export const openImageMenu = (
  event: MouseEvent<HTMLImageElement>,
  name: string
) => {
  event.preventDefault();
  const image = event.currentTarget;
  invoke(
    'agent/image-context-menu',
    image.src,
    name || 'image',
    event.clientX,
    event.clientY,
    image.src.startsWith('data:image/svg+xml') ? drawAsPng(image) : null
  ).catch((error) => console.warn('The image menu could not open', error));
};

export type ViewerImage = {
  src: string;
  alt: string;
  caption: string;
  /** Where an image of the answer comes from; the user's own attachments have none. */
  source?: ImageSource;
};

type ImageViewerProps = {
  images: ViewerImage[];
  initialIndex: number;
  onClose: () => void;
};

/** Shows the images of an agent answer over the whole window, with zoom and pan. */
export const ImageViewer = ({
  images,
  initialIndex,
  onClose,
}: ImageViewerProps) => {
  const { t } = useTranslation();
  const gallery = images.length > 1;
  const [index, setIndex] = useState(initialIndex);
  // The gallery can lose images while it is open.
  const shown = Math.min(index, images.length - 1);
  const { src, alt, caption, source } = images[shown];
  const [available, setAvailable] = useState(() => readAvailableSize(gallery));
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const viewport = useRef<HTMLDivElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const drag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const dragged = useRef(false);
  // A new onClose from each render of the opener does not move the focus.
  const close = useStableCallback(onClose);

  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButton.current?.focus();
    const handleResize = () => {
      setAvailable(readAvailableSize(gallery));
      setZoom(1);
    };
    // Capture phase, so Escape closes the viewer and nothing behind it.
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [close, gallery]);

  const navigate = (direction: -1 | 1) => {
    setIndex(
      (current) => (current + direction + images.length) % images.length
    );
    setZoom(1);
    setNatural({ width: 0, height: 0 });
  };

  const save = () => {
    invoke('agent/save-image', src, alt || 'image').catch((error) =>
      console.warn('The image could not be saved', error)
    );
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    // Focus stays in the viewer while it is open.
    if (event.key === 'Tab') {
      const focusable = [
        ...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE),
      ];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (target !== (event.shiftKey ? first : last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
      return;
    }
    if (!gallery || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight'))
      return;
    // The zoom slider and a zoomed image use the arrow keys themselves.
    if (target.closest('input') || (zoom > 1 && target === viewport.current))
      return;
    event.preventDefault();
    navigate(event.key === 'ArrowLeft' ? -1 : 1);
  };

  // Fit the window, but never enlarge a small image before the user zooms.
  const fit = natural.width
    ? Math.min(
        1,
        available.width / natural.width,
        available.height / natural.height
      )
    : 1;
  const width = natural.width * fit * zoom;
  const height = natural.height * fit * zoom;
  let cursor = 'zoom-in';
  if (zoom > 1) cursor = dragging ? 'grabbing' : 'grab';

  // Keeps the image point under the pointer (or the center) in place.
  const changeZoom = (next: number, point?: { x: number; y: number }) => {
    const element = viewport.current;
    const clamped = Math.min(MAX_ZOOM, Math.max(1, next));
    if (!element || clamped === zoom) return;
    const bounds = element.getBoundingClientRect();
    const x = point ? point.x - bounds.left : element.clientWidth / 2;
    const y = point ? point.y - bounds.top : element.clientHeight / 2;
    const anchorX = (element.scrollLeft + x) / zoom;
    const anchorY = (element.scrollTop + y) / zoom;
    // The new size must be laid out before the scroll position can keep the anchor.
    flushSync(() => setZoom(clamped));
    const resized = element.getBoundingClientRect();
    element.scrollLeft = anchorX * clamped - (bounds.left + x - resized.left);
    element.scrollTop = anchorY * clamped - (bounds.top + y - resized.top);
  };

  const attachViewport = (element: HTMLDivElement) => {
    viewport.current = element;
    // A trackpad pinch arrives as a wheel event with ctrlKey. React's onWheel is
    // passive, so it cannot stop the window zoom.
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || event.deltaY === 0) return;
      event.preventDefault();
      changeZoom(zoom * Math.exp(-event.deltaY * 0.01), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', handleWheel);
      viewport.current = null;
    };
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const next = {
      'Enter': zoom > 1 ? 1 : 2,
      ' ': zoom > 1 ? 1 : 2,
      '+': zoom * 1.5,
      '=': zoom * 1.5,
      '-': zoom / 1.5,
      '0': 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (!event.repeat) changeZoom(next);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    dragged.current = false;
    if (event.pointerType !== 'mouse' || event.button !== 0 || zoom <= 1)
      return;
    const element = event.currentTarget;
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: element.scrollLeft,
      top: element.scrollTop,
    };
    element.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (start?.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4)
      dragged.current = true;
    event.currentTarget.scrollLeft = start.left - (event.clientX - start.x);
    event.currentTarget.scrollTop = start.top - (event.clientY - start.y);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  };

  // A click on the empty area around the image closes the viewer.
  const handleBackdropClick = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).hasAttribute('data-backdrop')) onClose();
  };

  return createPortal(
    <ModalBackdrop
      data-backdrop
      style={{ zIndex: 9999 }}
      role='dialog'
      aria-modal='true'
      aria-label={alt || t('agent.image.preview')}
      onClick={handleBackdropClick}
      onKeyDown={handleDialogKeyDown}
    >
      <Box data-backdrop display='flex' justifyContent='flex-end' padding={16}>
        <Box
          display='flex'
          alignItems='center'
          gap={8}
          paddingInline={12}
          paddingBlock={4}
          borderRadius='large'
          backgroundColor='light'
          elevation='2'
        >
          <Box width={176}>
            <Slider
              aria-label={t('agent.image.zoom')}
              value={fit * zoom}
              minValue={fit}
              maxValue={fit * MAX_ZOOM}
              step={0.01}
              formatOptions={{ style: 'percent', maximumFractionDigits: 0 }}
              onChange={(value: number) => changeZoom(value / fit)}
            />
          </Box>
          <IconButton
            size='small'
            icon='download'
            title={t('agent.image.save')}
            aria-label={t('agent.image.save')}
            onClick={save}
          />
          <IconButton
            size='small'
            icon='arrow-collapse'
            title={t('agent.image.fit')}
            aria-label={t('agent.image.fit')}
            disabled={zoom === 1}
            onClick={() => changeZoom(1)}
          />
          <IconButton
            ref={closeButton}
            size='small'
            icon='cross'
            title={t('agent.image.close')}
            aria-label={t('agent.image.close')}
            onClick={onClose}
          />
        </Box>
      </Box>
      <Box
        data-backdrop
        flexGrow={1}
        minHeight={0}
        display='flex'
        alignItems='center'
        justifyContent='center'
        gap={16}
      >
        {gallery && (
          <IconButton
            variant='secondary'
            icon='chevron-left'
            title={t('agent.image.previous')}
            aria-label={t('agent.image.previous')}
            onClick={() => navigate(-1)}
          />
        )}
        <Box
          ref={attachViewport}
          role='region'
          aria-label={t('agent.image.zoomable', { name: alt || caption })}
          tabIndex={0}
          overflow='auto'
          borderRadius='large'
          backgroundColor='light'
          elevation='2'
          style={{
            width: width || undefined,
            height: height || undefined,
            maxWidth: available.width,
            maxHeight: available.height,
            cursor,
          }}
          onClick={(event: MouseEvent<HTMLDivElement>) => {
            // A drag ends with a click; it must not change the zoom.
            if (dragged.current || event.detail > 1) return;
            changeZoom(zoom > 1 ? 1 : 2, {
              x: event.clientX,
              y: event.clientY,
            });
          }}
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onLostPointerCapture={endDrag}
        >
          <img
            key={shown}
            src={src}
            alt={alt}
            draggable={false}
            onContextMenu={(event) => openImageMenu(event, alt)}
            onLoad={(event) =>
              setNatural({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
            style={
              natural.width
                ? {
                    display: 'block',
                    width,
                    height,
                    maxWidth: 'none',
                    userSelect: 'none',
                  }
                : {
                    display: 'block',
                    maxWidth: available.width,
                    maxHeight: available.height,
                  }
            }
          />
        </Box>
        {gallery && (
          <IconButton
            variant='secondary'
            icon='chevron-right'
            title={t('agent.image.next')}
            aria-label={t('agent.image.next')}
            onClick={() => navigate(1)}
          />
        )}
      </Box>
      <Box data-backdrop display='flex' justifyContent='center' padding={16}>
        <Box
          display='flex'
          alignItems='center'
          gap={8}
          maxWidth='100%'
          paddingInlineStart={4}
          paddingInlineEnd={12}
          paddingBlock={4}
          borderRadius='large'
          backgroundColor='light'
          color='hint'
          fontScale='c1'
        >
          {/* The source stays in view after the thumbnail is covered. */}
          {source && <ImageSourceBadge {...source} />}
          <Box withTruncatedText>
            {gallery ? `${caption} (${shown + 1}/${images.length})` : caption}
          </Box>
        </Box>
      </Box>
    </ModalBackdrop>,
    document.body
  );
};
