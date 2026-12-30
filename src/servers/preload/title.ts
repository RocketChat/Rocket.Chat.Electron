import { productName } from '../../../package.json';
import { dispatch } from '../../store';
import { WEBVIEW_TITLE_CHANGED } from '../../ui/actions';
import { redactServerUrl } from '../common';
import { getServerUrl } from './urls';
import { runWhenPreloadReady } from './whenPreloadReady';

const applyTitle = (title: string): void => {
  const url = getServerUrl();

  // A server without its own name sends ours. A white-label build replaces our
  // name in the code, so the comparison uses lowercase.
  if (
    title.toLowerCase() === 'rocket.chat' &&
    new URL(url).host !== 'open.rocket.chat'
  ) {
    dispatch({
      type: WEBVIEW_TITLE_CHANGED,
      payload: {
        url,
        title: `${productName} - ${redactServerUrl(url)}`,
      },
    });
    return;
  }

  dispatch({
    type: WEBVIEW_TITLE_CHANGED,
    payload: {
      url,
      title,
    },
  });
};

export const setTitle = (title: string): void => {
  if (typeof title !== 'string') {
    return;
  }

  runWhenPreloadReady('title', () => applyTitle(title));
};
