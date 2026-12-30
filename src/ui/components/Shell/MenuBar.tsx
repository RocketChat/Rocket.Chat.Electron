import styled from '@emotion/styled';
import type { FocusEvent } from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { dispatch, listen } from '../../../store';
import type { RootState } from '../../../store/rootReducer';
import {
  APP_MENU_TRIGGERED,
  MENU_BAR_ALT_PRESSED,
  MENU_BAR_POPUP_CLOSED,
} from '../../actions';

const menus = [
  ['appMenu', 'menus.fileMenu'],
  ['editMenu', 'menus.editMenu'],
  ['viewMenu', 'menus.viewMenu'],
  ['windowMenu', 'menus.windowMenu'],
  ['helpMenu', 'menus.helpMenu'],
] as const;

const Bar = styled.div`
  display: flex;
  flex: none;
  flex-wrap: wrap;
  padding: 0 4px;
  user-select: none;

  button {
    background: transparent;
    border: 0;
    border-radius: 4px;
    color: var(--rcx-color-font-default);
    font: inherit;
    padding: 4px 8px;

    &:hover,
    &:focus-visible {
      background: var(--rcx-color-surface-hover);
    }
  }
`;

export const MenuBar = () => {
  const { t } = useTranslation();
  const pinned = useSelector((state: RootState) => state.isMenuBarEnabled);
  const [active, setActive] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const popupOpen = useRef(false);
  const visible = useRef(false);
  visible.current = pinned || active;

  const setBarRef = useCallback((node: HTMLDivElement | null) => {
    if (
      !node &&
      !visible.current &&
      bar.current?.contains(document.activeElement)
    ) {
      previousFocus.current?.focus();
      previousFocus.current = null;
    }
    bar.current = node;
  }, []);

  const captureFocus = () => {
    const { activeElement } = document;
    if (
      activeElement instanceof HTMLElement &&
      !bar.current?.contains(activeElement)
    ) {
      previousFocus.current = activeElement;
    }
  };

  const dismiss = () => {
    popupOpen.current = false;
    if (bar.current?.contains(document.activeElement)) {
      previousFocus.current?.focus();
    }
    previousFocus.current = null;
    setActive(false);
  };

  useEffect(() => {
    dismiss();
  }, [pinned]);
  useEffect(() => listen(MENU_BAR_POPUP_CLOSED, dismiss), []);
  useEffect(
    () =>
      listen(MENU_BAR_ALT_PRESSED, () => {
        if (active) {
          dismiss();
          return;
        }
        captureFocus();
        setActive(true);
      }),
    [active]
  );

  useLayoutEffect(() => {
    if (!active) {
      return;
    }
    const firstButton = bar.current?.querySelector('button');
    firstButton?.focus();
    if (!firstButton || document.activeElement !== firstButton) {
      previousFocus.current = null;
      setActive(false);
    }
  }, [active]);

  if (!pinned && !active) {
    return null;
  }

  return (
    <Bar
      role='menubar'
      ref={setBarRef}
      onFocus={(event: FocusEvent<HTMLDivElement>) => {
        if (
          !previousFocus.current &&
          !event.currentTarget.contains(event.relatedTarget) &&
          event.relatedTarget instanceof HTMLElement
        ) {
          previousFocus.current = event.relatedTarget;
        }
      }}
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          previousFocus.current = null;
          if (!popupOpen.current) {
            setActive(false);
          }
        }
      }}
    >
      {menus.map(([menuId, label], index) => (
        <button
          key={menuId}
          type='button'
          role='menuitem'
          aria-haspopup='menu'
          tabIndex={index === 0 ? 0 : -1}
          onMouseDown={captureFocus}
          onKeyDown={(event) => {
            const { key, currentTarget } = event;
            if (key === 'Escape') {
              dismiss();
            } else if (key === 'ArrowDown') {
              currentTarget.click();
            } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
              const next = index + (key === 'ArrowLeft' ? -1 : 1);
              const buttons = bar.current?.querySelectorAll('button');
              buttons?.[(next + menus.length) % menus.length].focus();
            } else {
              return;
            }
            event.preventDefault();
          }}
          onClick={({ currentTarget }) => {
            const { left, bottom } = currentTarget.getBoundingClientRect();
            popupOpen.current = true;
            // Electron role menu items (Paste, Copy, Undo) act on the focused
            // webContents, so return focus before opening the native popup.
            previousFocus.current?.focus();
            dispatch({
              type: APP_MENU_TRIGGERED,
              payload: { menuId, x: Math.round(left), y: Math.round(bottom) },
            });
          }}
        >
          {t(label).replace(/&(&?)/g, '$1')}
        </button>
      ))}
    </Bar>
  );
};
