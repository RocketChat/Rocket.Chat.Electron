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
