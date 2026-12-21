const RETRY_MS = 5_000;
// A workspace that takes longer leaves its answers to the user's click.
const WINDOW_MS = 5 * 60_000;

type ResumeOnStartOptions = {
  isOn: () => boolean;
  /** Whether the answer still waits: the user did not continue, dismiss or delete it. */
  isCut: (conversationId: string) => boolean;
  /** Rejects while the workspace still loads or another user is logged in. */
  requireAccess: (conversationId: string) => Promise<unknown>;
  resume: (conversationId: string) => void;
};

/** Continues each cut answer once, with no click, when its workspace is ready; returns a way to stop. */
export const resumeOnStart = (
  conversationIds: string[],
  { isOn, isCut, requireAccess, resume }: ResumeOnStartOptions
) => {
  if (!conversationIds.length || !isOn()) return () => undefined;
  const waiting = new Set(conversationIds);
  const deadline = Date.now() + WINDOW_MS;
  let isChecking = false;
  const check = async () => {
    if (!isOn() || Date.now() > deadline) waiting.clear();
    for (const id of waiting) {
      // eslint-disable-next-line no-await-in-loop -- one renewal of the access at a time
      const isReady = await requireAccess(id).then(
        () => true,
        () => false
      );
      // The user can act, or the app can quit, while the workspace answers.
      if (!isCut(id) || !isOn()) waiting.delete(id);
      else if (isReady && waiting.delete(id)) resume(id);
    }
    if (!waiting.size) clearInterval(timer);
  };
  const timer = setInterval(() => {
    if (isChecking) return;
    isChecking = true;
    void check().finally(() => {
      isChecking = false;
    });
  }, RETRY_MS);
  return () => {
    waiting.clear();
    clearInterval(timer);
  };
};
