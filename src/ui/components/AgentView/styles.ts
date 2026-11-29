import { keyframes } from '@emotion/react';
import styled from '@emotion/styled';

// Native <details> keeps the collapsed state keyboard accessible with no extra code.
export const Details = styled.details`
  & > summary {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 24px;
    cursor: pointer;
    list-style: none;
    color: var(--rcx-color-font-hint);
  }

  & > summary::-webkit-details-marker {
    display: none;
  }

  & > pre {
    margin: 4px 0 0;
    padding: 8px;
    max-height: 240px;
    overflow: auto;
    border-radius: 4px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: monospace;
    font-size: 12px;
    background-color: var(--rcx-color-surface-tint);
  }
`;

// A conversation card: highlighted on hover and when it is the open one.
export const ConversationCard = styled.li`
  border-radius: 8px;

  &:hover:not([data-selected='true']) {
    background-color: var(--rcx-color-surface-hover);
  }

  &[data-selected='true'] {
    background-color: var(--rcx-color-surface-selected);
  }
`;

// The blue of a download in progress, so both mean "something for you" in every theme.
export const ACTIVITY_BLUE = 'var(--rcx-color-font-info, #095ad2)';

const pulse = keyframes`
  50% {
    opacity: 0.4;
  }
`;

// The stars of the agent: blue and pulsing while a turn runs. The pulse only fades, with
// no movement, so it stays on when the system asks for reduced motion.
export const ActivityGlyph = styled.span`
  position: relative;
  display: inline-flex;

  &[data-working='true'] {
    color: ${ACTIVITY_BLUE};
    animation: ${pulse} 1.4s ease-in-out infinite;
  }
`;

// Like the dot of a finished download nobody has opened yet.
export const ActivityDot = styled.span<{ size: number }>`
  position: absolute;
  top: ${({ size }) => -size / 4}px;
  right: ${({ size }) => -size / 4}px;
  width: ${({ size }) => size}px;
  height: ${({ size }) => size}px;
  border-radius: 50%;
  background-color: ${ACTIVITY_BLUE};
  pointer-events: none;
`;
