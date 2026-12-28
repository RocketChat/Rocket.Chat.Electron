import { Box } from '@rocket.chat/fuselage';
import type { ComponentProps, KeyboardEvent, PointerEvent } from 'react';
import { useState } from 'react';

const KEYBOARD_STEP = 16;

type ResizeHandleProps = {
  label: string;
  width: number;
  min: number;
  max: number;
  /** The edge of the box the handle sits on: `start` for its left edge, `end` for its right edge. */
  edge: 'start' | 'end';
  /** The box the handle resizes; its other edge stays in place. */
  getBox: (handle: HTMLElement) => Element | null | undefined;
  /** The width while the pointer drags, and null when the drag ends. */
  onDrag: (width: number | null) => void;
  /** The width to keep, once at the end of a drag and on each arrow key. */
  onResize: (width: number) => void;
  hidden?: boolean;
  /** Paints the handle's look. The box keeps its 8px hit area and its focus. */
  className?: ComponentProps<typeof Box>['className'];
};

/** The width to show: the one the pointer drags, else the saved one. */
export const useDragWidth = (savedWidth: number) => {
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  return [dragWidth ?? savedWidth, setDragWidth] as const;
};

/** A vertical divider that resizes the box next to it, with the pointer or the arrow keys. */
export const ResizeHandle = ({
  label,
  width,
  min,
  max,
  edge,
  getBox,
  onDrag,
  onResize,
  hidden = false,
  className,
}: ResizeHandleProps) => {
  const [isResizing, setIsResizing] = useState(false);
  const clamp = (value: number) =>
    Math.round(Math.min(max, Math.max(min, value)));

  // A webview under the pointer takes its events, so a cover catches them while dragging.
  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const box = getBox(event.currentTarget)?.getBoundingClientRect();
    if (!box) return;
    const widthAt = (x: number) =>
      clamp(edge === 'start' ? box.right - x : x - box.left);
    let latest = clamp(width);
    setIsResizing(true);
    onDrag(latest);
    const move = (moved: globalThis.PointerEvent) => {
      latest = widthAt(moved.clientX);
      onDrag(latest);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      onResize(latest);
      onDrag(null);
      setIsResizing(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  // The arrow that points away from the box makes it wider.
  const resizeWithKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const grow = edge === 'start' ? 'ArrowLeft' : 'ArrowRight';
    const shrink = edge === 'start' ? 'ArrowRight' : 'ArrowLeft';
    const step = { [grow]: KEYBOARD_STEP, [shrink]: -KEYBOARD_STEP }[event.key];
    if (!step) return;
    event.preventDefault();
    onResize(clamp(width + step));
  };

  return (
    <>
      <Box
        className={className}
        role='separator'
        aria-orientation='vertical'
        aria-label={label}
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        display={hidden ? 'none' : 'block'}
        flexShrink={0}
        onPointerDown={startResize}
        onKeyDown={resizeWithKeys}
        style={{ width: 8, marginLeft: -4, cursor: 'col-resize' }}
      />
      {isResizing && (
        <Box
          position='fixed'
          style={{ inset: 0, zIndex: 1000, cursor: 'col-resize' }}
        />
      )}
    </>
  );
};
