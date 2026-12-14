import { Box } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { RootState } from '../../../../store/rootReducer';
import { UiPreviewHistory } from './UiPreviewHistory';
import { UiPreviewRow } from './UiPreviewRow';

type UiPreviewProps = {
  className?: string;
};

export const UiPreview = (props: UiPreviewProps) => {
  const servers = useSelector(({ servers }: RootState) => servers);
  const { t } = useTranslation();
  if (servers.length === 0) {
    return null;
  }

  return (
    <Box className={props.className} display='flex' flexDirection='column'>
      <Box fontScale='p2m' color='default'>
        {t('settings.options.uiPreview.title')}
      </Box>
      <Box fontScale='p2' color='hint' marginBlockEnd={16}>
        {t('settings.options.uiPreview.description')}
      </Box>
      <UiPreviewHistory servers={servers} />
      {servers.map((server) => (
        <UiPreviewRow key={server.url} server={server} />
      ))}
    </Box>
  );
};
