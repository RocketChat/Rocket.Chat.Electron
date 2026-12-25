// The part of a @tanstack/react-query result that ComposerBoxPopup reads, so the desktop can pass its own lists.
export type UseQueryResult<TData> =
  | { isSuccess: true; isLoading: false; fetchStatus: 'idle'; data: TData }
  | {
      isSuccess: false;
      isLoading: boolean;
      fetchStatus: 'fetching' | 'paused' | 'idle';
      data?: undefined;
    };
