import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { useEffect, useRef, useState } from 'react';

import type { AgentDraft } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { Drafts } from './drafts';
import {
  EMPTY_DRAFT,
  changeDraft,
  draftToSave,
  withSavedDraft,
} from './drafts';

/**
 * The drafts of this view, by `draftKey`. The main process has them for every view and for the
 * next start. A draft loads when it shows, and `loginCheck` changes when a load that the login
 * refused can pass. A change made here is saved only after the load, so it never replaces a saved
 * draft that the user did not see yet. The draft `heldKey` is not saved, because the composer
 * holds something else for a while and the saved draft must stay.
 */
export const useDrafts = (
  shownKey: string | null,
  loginCheck: unknown,
  heldKey: string | null = null
) => {
  const [drafts, setDrafts] = useState<Drafts>({});
  // What the main process has of each loaded draft, so that only a change made here is saved.
  const saved = useRef(new Map<string, string>());
  const loadingKeys = useRef(new Set<string>());

  const load = useStableCallback(async (key: string) => {
    if (loadingKeys.current.has(key)) return;
    loadingKeys.current.add(key);
    try {
      const draft = await invoke('agent/get-draft', key);
      // Another view changed the draft in the meantime, which is newer.
      if (saved.current.has(key)) return;
      saved.current.set(key, JSON.stringify(draft));
      // Without a saved draft, the new object still saves what the user typed during the load.
      setDrafts((current) =>
        draft
          ? changeDraft(current, key, (typed) => withSavedDraft(typed, draft))
          : { ...current }
      );
    } catch {
      // The login is not known yet; the next change or login check tries again.
    } finally {
      loadingKeys.current.delete(key);
    }
  });

  useEffect(() => {
    const keys = new Set([...saved.current.keys(), ...Object.keys(drafts)]);
    if (shownKey) keys.add(shownKey);
    keys.forEach((key) => {
      if (!saved.current.has(key)) {
        void load(key);
        return;
      }
      if (key === heldKey) return;
      const draft = draftToSave(drafts[key] ?? EMPTY_DRAFT);
      const json = JSON.stringify(draft);
      if (json === saved.current.get(key)) return;
      saved.current.set(key, json);
      invoke('agent/save-draft', key, draft).catch(() => undefined);
    });
  }, [drafts, shownKey, loginCheck, heldKey, load]);

  /** Takes a draft that another view changed, sent or emptied, and keeps the images of this one. */
  const receiveDraft = (key: string, draft: AgentDraft | null) => {
    saved.current.set(key, JSON.stringify(draft));
    setDrafts((current) =>
      changeDraft(current, key, ({ images }) => ({
        ...EMPTY_DRAFT,
        ...draft,
        images,
      }))
    );
  };

  /**
   * Another user is logged in, so no draft stays in this view. Each one loads again, which the
   * main process allows only to its own user.
   */
  const forgetDrafts = useStableCallback(() => {
    saved.current.clear();
    setDrafts({});
  });

  return { drafts, setDrafts, receiveDraft, forgetDrafts };
};
