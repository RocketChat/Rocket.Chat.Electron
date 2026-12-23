import { loggers } from '../../logging/scopes';
import type { AgentDraft } from '../common';
import type { AgentStore } from './store';

const SAVE_DELAY_MS = 500;

/**
 * Keeps what the user typed and did not send. A changed draft goes to the disk after a short
 * pause in the typing, or at a flush. A sent or emptied one goes at once, so that it does not
 * come back.
 */
export const createDraftKeeper = (
  getStore: () => Pick<AgentStore, 'getDraft' | 'setDraft'>
) => {
  const unsaved = new Map<string, AgentDraft | null>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    clearTimeout(timer);
    try {
      for (const [key, draft] of unsaved) {
        getStore().setDraft(key, draft);
        unsaved.delete(key);
      }
    } catch (error) {
      // What was not written stays here for the next flush.
      loggers.ui.warn('The agent drafts could not be saved:', error);
    }
  };

  return {
    get: (key: string): AgentDraft | null =>
      unsaved.has(key) ? unsaved.get(key) ?? null : getStore().getDraft(key),
    set: (key: string, draft: AgentDraft | null) => {
      unsaved.set(key, draft);
      clearTimeout(timer);
      if (draft) timer = setTimeout(flush, SAVE_DELAY_MS);
      else flush();
    },
    flush,
  };
};
