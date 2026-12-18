import type { Store, Middleware } from 'redux';
import { applyMiddleware, createStore, compose } from 'redux';

import type { RootAction } from './actions';
import { hasPayload, isErrored, isResponseTo } from './fsa';
import { forwardToRenderers, getInitialState, forwardToMain } from './ipc';
import type { RootState } from './rootReducer';
import { rootReducer } from './rootReducer';

let reduxStore: Store<RootState>;

let lastAction: RootAction;

// A listener can dispatch while the store notifies listeners. Restore the
// outer action afterwards, so the listeners after it still see their action.
const catchLastAction: Middleware = () => (next) => (action: unknown) => {
  const outerAction = lastAction;
  lastAction = action as RootAction;
  try {
    return next(action);
  } finally {
    lastAction = outerAction;
  }
};

// Redux stops notifying the next subscribers when one throws. Keep one faulty
// subscriber from turning off the features that the others set up.
const isolated =
  (subscriber: () => void): (() => void) =>
  () => {
    try {
      subscriber();
    } catch (error) {
      console.error('[store] A store subscriber failed:', error);
    }
  };

export const createMainReduxStore = (): void => {
  const middlewares = applyMiddleware(catchLastAction, forwardToRenderers);

  reduxStore = createStore(rootReducer, {}, middlewares);
};

export const createRendererReduxStore = async (): Promise<Store> => {
  const initialState = await getInitialState();
  const composeEnhancers: typeof compose =
    (window as any).__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ || compose;
  const enhancers = composeEnhancers(
    applyMiddleware(forwardToMain, catchLastAction)
  );

  reduxStore = createStore(rootReducer, initialState, enhancers);

  return reduxStore;
};

export const dispatch = <Action extends RootAction>(action: Action): void => {
  if (!reduxStore) return;
  reduxStore.dispatch(action);
};

export const dispatchSingle = <Action extends RootAction>(
  action: Action
): void => {
  if (!reduxStore) return;
  reduxStore.dispatch({
    ...action,
    ipcMeta: { ...action.ipcMeta, scope: 'single' },
  });
};

export const dispatchLocal = <Action extends RootAction>(
  action: Action
): void => {
  if (!reduxStore) return;
  reduxStore.dispatch({
    ...action,
    ipcMeta: { ...action.ipcMeta, scope: 'local' },
    meta: { scope: 'local' },
  });
};

type Selector<T> = (state: RootState) => T;

export const select = <T>(selector: Selector<T>): T =>
  selector(reduxStore.getState());

export const safeSelect = <T>(selector: Selector<T>): T | undefined => {
  if (!reduxStore) return undefined;
  return selector(reduxStore.getState());
};

export const watch = <T>(
  selector: Selector<T>,
  watcher: (curr: T, prev: T | undefined) => void
): (() => void) => {
  if (!reduxStore) {
    console.warn('[store] watch() called before store initialized');
    return () => undefined;
  }
  const initial = select(selector);
  watcher(initial, undefined);

  let prev = initial;

  return reduxStore.subscribe(
    isolated(() => {
      const curr: T = select(selector);

      if (Object.is(prev, curr)) {
        return;
      }

      const previous = prev;
      prev = curr;

      watcher(curr, previous);
    })
  );
};

export const listen: {
  <ActionType extends RootAction['type']>(
    type: ActionType,
    listener: (action: Extract<RootAction, { type: ActionType }>) => void
  ): () => void;
  <Action extends RootAction>(
    predicate: (action: RootAction) => action is Action,
    listener: (action: Action) => void
  ): () => void;
} = <ActionType extends RootAction['type'], Action extends RootAction>(
  typeOrPredicate: ActionType | ((action: RootAction) => action is Action),
  listener: (action: RootAction) => void
): (() => void) => {
  if (!reduxStore) return () => undefined;
  const effectivePredicate =
    typeof typeOrPredicate === 'function'
      ? typeOrPredicate
      : (action: RootAction): action is Action =>
          action.type === typeOrPredicate;

  return reduxStore.subscribe(
    isolated(() => {
      if (!effectivePredicate(lastAction)) {
        return;
      }

      listener(lastAction);
    })
  );
};

export abstract class Service {
  private unsubscribers = new Set<() => void>();

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  protected initialize(): void {}

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  protected destroy(): void {}

  protected watch<T>(
    selector: Selector<T>,
    watcher: (curr: T, prev: T | undefined) => void
  ): void {
    this.unsubscribers.add(watch(selector, watcher));
  }

  protected listen<ActionType extends RootAction['type']>(
    type: ActionType,
    listener: (action: Extract<RootAction, { type: ActionType }>) => void
  ): void;

  // eslint-disable-next-line no-dupe-class-members
  protected listen<Action extends RootAction>(
    predicate: (action: RootAction) => action is Action,
    listener: (action: Action) => void
  ): void;

  // eslint-disable-next-line no-dupe-class-members
  protected listen<
    ActionType extends RootAction['type'],
    Action extends RootAction,
  >(
    typeOrPredicate: ActionType | ((action: RootAction) => action is Action),
    listener: (action: RootAction) => void
  ): void {
    if (typeof typeOrPredicate === 'string') {
      this.unsubscribers.add(listen(typeOrPredicate, listener));
      return;
    }

    this.unsubscribers.add(listen(typeOrPredicate, listener));
  }

  public setUp(): void {
    this.initialize();
  }

  public tearDown(): void {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.destroy();
  }
}

export const request = <
  Request extends RootAction,
  ResponseTypes extends [...RootAction['type'][]],
  Response extends {
    [Index in keyof ResponseTypes]: Extract<
      RootAction,
      { type: ResponseTypes[Index]; payload: unknown }
    >;
  }[number],
>(
  requestAction: Request,
  ...types: ResponseTypes
): Promise<Response['payload']> =>
  new Promise((resolve, reject) => {
    if (!reduxStore) {
      reject(new Error('Store not initialized'));
      return;
    }

    const id = Math.random().toString(36).slice(2);

    const unsubscribe = listen(
      isResponseTo<RootAction, ResponseTypes>(id, ...types),
      (action) => {
        unsubscribe();

        if (isErrored(action)) {
          reject(action.payload);
          return;
        }

        if (hasPayload<RootAction>(action)) {
          resolve(action.payload as Response['payload']);
        }
      }
    );

    dispatch({
      ...requestAction,
      meta: {
        request: true,
        id,
      },
    });
  });
