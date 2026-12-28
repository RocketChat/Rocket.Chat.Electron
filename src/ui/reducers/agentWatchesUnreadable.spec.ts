import { AGENT_WATCH_UNREADABLE_CHANGED } from '../../agent/common';
import { agentWatchesUnreadable } from './agentWatchesUnreadable';

const change = (watchId: string, unreadable: boolean) =>
  ({
    type: AGENT_WATCH_UNREADABLE_CHANGED,
    payload: { watchId, unreadable },
  }) as const;

describe('agentWatchesUnreadable', () => {
  it('lists each watch once while its room cannot be read, and drops it when the room reads again', () => {
    let state = agentWatchesUnreadable(undefined, change('a', true));
    state = agentWatchesUnreadable(state, change('a', true));
    state = agentWatchesUnreadable(state, change('b', true));
    expect(state).toEqual(['a', 'b']);

    expect(agentWatchesUnreadable(state, change('a', false))).toEqual(['b']);
  });
});
