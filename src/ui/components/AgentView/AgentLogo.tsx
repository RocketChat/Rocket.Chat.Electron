import type { AgentProvider } from '../../../agent/common';

// Letters, because the companies allow their own logos only with their permission.
const MARKS: Record<AgentProvider, string> = {
  claude: 'Cl',
  codex: 'Cx',
  grok: 'Gr',
  opencode: 'Oc',
};

/** The mark of an agent, so the models of each one read apart in one list. */
export const AgentLogo = ({
  provider,
  size = 16,
}: {
  provider: AgentProvider;
  size?: number;
}) => (
  <svg
    width={size}
    height={size}
    viewBox='0 0 24 24'
    fill='currentColor'
    aria-hidden='true'
    focusable='false'
    style={{ flexShrink: 0 }}
  >
    <text
      x='12'
      y='18'
      textAnchor='middle'
      fontSize='17'
      fontWeight='700'
      fontFamily='inherit'
    >
      {MARKS[provider]}
    </text>
  </svg>
);
