import type { ReactNode } from 'react';

import { RocketChatLogo } from '../components/RocketChatLogo';

const DmgBackground = ({ logo = <RocketChatLogo /> }: { logo?: ReactNode }) => {
  const backgroundColor = '#F7F8FA';

  return (
    <svg viewBox='0 0 600 422' xmlns='http://www.w3.org/2000/svg'>
      <rect width='600' height='422' fill={backgroundColor} />
      <g transform='translate(200 0) scale(0.333)'>{logo}</g>
    </svg>
  );
};

export default DmgBackground;
