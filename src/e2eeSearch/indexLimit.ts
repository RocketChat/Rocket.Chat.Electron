import type { WorkerOpenResult } from './workerProtocol';

// Why an index runs with less than the full file store.
export type IndexLimitReason = 'native-module-unavailable';

// The codes of a native module that does not load (fileStore.ts loads it on
// the first open). Every folder fails the same way then.
export const NATIVE_MODULE_ERROR_CODES: ReadonlySet<string> = new Set([
  'ERR_DLOPEN_FAILED',
  'MODULE_NOT_FOUND',
]);

export type IndexLimit = {
  store: WorkerOpenResult['store'];
  reason?: IndexLimitReason;
};

// Another file store error is specific to the folder and has no reason the
// Settings can show.
export const indexLimitOf = ({
  store,
  fileStoreError,
}: Pick<WorkerOpenResult, 'store' | 'fileStoreError'>): IndexLimit => {
  if (
    fileStoreError?.code &&
    NATIVE_MODULE_ERROR_CODES.has(fileStoreError.code)
  )
    return { store, reason: 'native-module-unavailable' };
  return { store };
};

export const limitedReasonOf = (
  limits: IndexLimit[]
): IndexLimitReason | undefined =>
  limits.find((limit) => limit.reason !== undefined)?.reason;
