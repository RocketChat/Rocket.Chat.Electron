import styled from '@emotion/styled';
import type { FocusEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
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

  const dismiss = () => {
    if (bar.current?.contains(document.activeElement)) {
      previousFocus.current?.focus();
    }
    setActive(false);
  };

  useEffect(() => setActive(false), [pinned]);
  useEffect(() => listen(MENU_BAR_POPUP_CLOSED, dismiss), []);
  useEffect(
    () =>
      listen(MENU_BAR_ALT_PRESSED, () => {
        if (active) {
          dismiss();
          return;
        }
        previousFocus.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        setActive(true);
      }),
    [active]
  );

  useEffect(() => {
    if (active) {
      bar.current?.querySelector('button')?.focus();
    }
  }, [active]);

  if (!pinned && !active) {
    return null;
  }

  return (
    <Bar
      role='menubar'
      ref={bar}
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          previousFocus.current = null;
          setActive(false);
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
