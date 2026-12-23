import { Box, Bubble } from '@rocket.chat/fuselage';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const GAP_PX = 4;
const EDGE_PX = 8;

const withoutSpace = (text: string) => text.replace(/\s/g, '');

/** The text that the user selected inside an answer; null when there is none or when it leaves the answer. */
export const selectedAnswerText = (
  answer: HTMLElement | null | undefined
): string | null => {
  const selection = window.getSelection();
  if (!answer || !selection?.rangeCount) return null;
  const { startContainer, endContainer } = selection.getRangeAt(0);
  if (!answer.contains(startContainer)) return null;

  // The language over a code block is not part of the answer. Hidden text leaves the
  // selection's text but keeps its room, so the log does not scroll.
  const bars = [
    ...answer.querySelectorAll<HTMLElement>('[data-agent-block-bar]'),
  ];
  for (const bar of bars) bar.style.visibility = 'hidden';
  const text = selection.toString();
  const answerText = answer.innerText;
  for (const bar of bars) bar.style.visibility = '';

  // A triple click on the last paragraph ends the range at the start of the next message, with no text of it.
  const isInside =
    answer.contains(endContainer) ||
    withoutSpace(answerText).endsWith(withoutSpace(text));
  if (!isInside || !text.trim()) return null;
  // The indent of a first code line stays.
  return text.replace(/^\s*\n/, '').trimEnd();
};

type Selected = { text: string; range: Range; log: Element };

const readSelection = (): Selected | null => {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const { startContainer: start } = range;
  // The card of a message to post renders as an answer does, but it is not one.
  const answer = (
    start instanceof Element ? start : start.parentElement
  )?.closest<HTMLElement>('[data-agent-find-text] [data-agent-answer]');
  const log = answer?.closest('[role="log"]');
  const text = selectedAnswerText(answer);
  if (!answer || !log || !text) return null;
  if (!answer.contains(range.endContainer)) {
    range.setEnd(answer, answer.childNodes.length);
  }
  return { text, range, log };
};

/** Puts the control under the selection, or over it, inside the visible part of the log; hides it when neither has room. */
const placeAt = (control: HTMLElement, { range, log }: Selected) => {
  const rects = [...range.getClientRects()].filter(({ width }) => width > 0);
  const top = Math.min(...rects.map((rect) => rect.top));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  const box = log.getBoundingClientRect();
  const boxBottom = box.top + log.clientHeight;
  const { offsetWidth: width, offsetHeight: height } = control;

  const under = bottom + GAP_PX;
  const over = top - GAP_PX - height;
  const isUnder = bottom > box.top && under + height <= boxBottom;
  const isOver = !isUnder && top < boxBottom && over >= box.top;
  if (rects.length === 0 || (!isUnder && !isOver)) {
    control.style.visibility = 'hidden';
    return;
  }

  const line = isUnder ? rects[rects.length - 1] : rects[0];
  const left = Math.max(
    box.left + EDGE_PX,
    Math.min(
      line.left + (line.width - width) / 2,
      box.left + log.clientWidth - EDGE_PX - width
    )
  );
  const origin = control.offsetParent?.getBoundingClientRect();
  control.style.left = `${left - (origin?.left ?? 0)}px`;
  control.style.top = `${(isUnder ? under : over) - (origin?.top ?? 0)}px`;
  control.style.visibility = 'visible';
};

/** A control at the text that the user selects in an answer; it quotes only that text. */
export const QuoteSelection = ({
  onQuote,
}: {
  onQuote: (text: string) => void;
}) => {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<Selected | null>(null);

  useEffect(() => {
    // While the pointer drags, the control would move under it.
    let isDragging = false;
    let isChanged = false;
    const handleChange = () => {
      isChanged = isDragging;
      setSelected(isDragging ? null : readSelection());
    };
    const handleDown = ({ button }: PointerEvent) => {
      isDragging = button === 0;
    };
    const handleUp = () => {
      isDragging = false;
      if (isChanged) handleChange();
    };
    document.addEventListener('selectionchange', handleChange);
    document.addEventListener('pointerdown', handleDown, true);
    document.addEventListener('pointerup', handleUp, true);
    document.addEventListener('pointercancel', handleUp, true);
    return () => {
      document.removeEventListener('selectionchange', handleChange);
      document.removeEventListener('pointerdown', handleDown, true);
      document.removeEventListener('pointerup', handleUp, true);
      document.removeEventListener('pointercancel', handleUp, true);
    };
  }, []);

  const attachControl = useCallback(
    (control: HTMLElement | null) => {
      if (!control || !selected) return undefined;
      const { log } = selected;
      const place = () => placeAt(control, selected);

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.isComposing || control.style.visibility === 'hidden') return;
        if (event.key === 'Escape') {
          // The composer would stop the running answer.
          event.preventDefault();
          event.stopPropagation();
          if (control.contains(document.activeElement)) {
            log.closest<HTMLElement>('[data-agent-panel]')?.focus();
          }
          setSelected(null);
        }
        // From the text, the next stop is the control. From a control of the log, Tab goes on as usual.
        if (
          event.key === 'Tab' &&
          !event.shiftKey &&
          document.activeElement?.contains(log)
        ) {
          event.preventDefault();
          control.querySelector('button')?.focus();
        }
      };

      // An answer that streams, and a panel that changes its width, move the text.
      const observer = new ResizeObserver(place);
      observer.observe(log);
      if (log.firstElementChild) observer.observe(log.firstElementChild);
      document.addEventListener('scroll', place, true);
      window.addEventListener('keydown', handleKeyDown, true);
      place();
      return () => {
        observer.disconnect();
        document.removeEventListener('scroll', place, true);
        window.removeEventListener('keydown', handleKeyDown, true);
      };
    },
    [selected]
  );

  if (!selected) return null;
  return (
    <Box
      ref={attachControl}
      position='absolute'
      // Over the toolbar of a message under it, which has 10.
      zIndex={11}
      style={{ width: 'max-content', visibility: 'hidden' }}
      // The press must not take the selection away.
      onMouseDown={(event) => event.preventDefault()}
    >
      <Bubble
        icon='quote'
        onClick={() => {
          onQuote(selected.text);
          setSelected(null);
        }}
      >
        {t('agent.quote')}
      </Bubble>
    </Box>
  );
};
