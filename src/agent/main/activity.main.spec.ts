import type { AgentActivity, AgentStatus } from '../common';
import {
  nextAgentActivity,
  turnNotice,
  lastingMarks,
  wantsTurnNotice,
  withOwnMarks,
  withoutConversation,
} from './activity';

const WORKSPACE = 'https://chat.example.com/';

// Plays a run of statuses for one conversation, the way the manager emits them.
const play = (statuses: AgentStatus[], isViewed: boolean) => {
  let activity: AgentActivity = {};
  let previous: AgentStatus | undefined;
  const seen: (string | undefined)[] = [];
  for (const status of statuses) {
    activity = nextAgentActivity(activity, {
      conversationId: 'c1',
      workspaceUrl: WORKSPACE,
      previous,
      status,
      isViewed,
    });
    previous = status;
    seen.push(activity.c1?.state);
  }
  return seen;
};

describe('nextAgentActivity', () => {
  it('keeps a first turn working while the agent starts, then marks it unread when nobody looks', () => {
    expect(play(['starting', 'ready', 'working', 'ready'], false)).toEqual([
      'working',
      'working',
      'working',
      'unread',
    ]);
  });

  it('clears the mark when the turn ends in an open view', () => {
    expect(play(['working', 'ready'], true)).toEqual(['working', undefined]);
  });

  it('marks a turn that waits for a permission, and back to working once answered', () => {
    expect(play(['working', 'waiting', 'working', 'ready'], false)).toEqual([
      'working',
      'waiting',
      'working',
      'unread',
    ]);
    // Closing the agent while it waits ends the turn too.
    expect(play(['working', 'waiting', 'stopped'], false)).toEqual([
      'working',
      'waiting',
      'unread',
    ]);
  });

  it('marks a turn that fails or stops as unread', () => {
    expect(play(['starting', 'error'], false)).toEqual(['working', 'unread']);
    expect(play(['working', 'stopped'], false)).toEqual(['working', 'unread']);
  });

  it('leaves an unread answer alone when an idle agent process stops', () => {
    expect(play(['working', 'ready', 'stopped'], false)).toEqual([
      'working',
      'unread',
      'unread',
    ]);
  });

  it('returns the same object when nothing changes, so nothing is published', () => {
    const activity: AgentActivity = {
      c1: { workspaceUrl: WORKSPACE, state: 'working' },
    };
    expect(
      nextAgentActivity(activity, {
        conversationId: 'c1',
        workspaceUrl: WORKSPACE,
        previous: 'starting',
        status: 'working',
        isViewed: false,
      })
    ).toBe(activity);
    expect(withoutConversation(activity, 'other')).toBe(activity);
    expect(withoutConversation(activity, 'c1')).toEqual({});
  });
});

describe('turnNotice', () => {
  const notices = (statuses: AgentStatus[]) =>
    statuses.map((status, index) => turnNotice(statuses[index - 1], status));

  it('tells once that a first turn has its answer, not when the agent process is up', () => {
    expect(notices(['starting', 'ready', 'working', 'ready'])).toEqual([
      null,
      null,
      null,
      'answered',
    ]);
  });

  it('tells once that a turn waits for a permission', () => {
    expect(notices(['working', 'waiting', 'working', 'ready'])).toEqual([
      null,
      'waiting',
      null,
      'answered',
    ]);
  });

  it('tells that a turn failed, also when the agent did not start or its process ended', () => {
    expect(notices(['starting', 'error'])).toEqual([null, 'failed']);
    expect(notices(['working', 'error'])).toEqual([null, 'failed']);
    expect(notices(['working', 'stopped'])).toEqual([null, 'failed']);
  });

  it('says nothing when an idle agent process ends', () => {
    expect(notices(['working', 'ready', 'stopped'])).toEqual([
      null,
      'answered',
      null,
    ]);
  });
});

describe('lastingMarks', () => {
  it('keeps the unread and cut marks and drops the turns that end with the app', () => {
    expect(
      lastingMarks({
        a: { workspaceUrl: WORKSPACE, state: 'unread' },
        b: { workspaceUrl: WORKSPACE, state: 'working' },
        c: { workspaceUrl: WORKSPACE, state: 'waiting' },
        d: { workspaceUrl: WORKSPACE, state: 'cut' },
      })
    ).toEqual({
      a: { workspaceUrl: WORKSPACE, state: 'unread' },
      d: { workspaceUrl: WORKSPACE, state: 'cut' },
    });
  });

  it('clears a cut mark when a turn runs in its conversation, as Continue does', () => {
    const cut: AgentActivity = { a: { workspaceUrl: WORKSPACE, state: 'cut' } };
    const working = nextAgentActivity(cut, {
      conversationId: 'a',
      workspaceUrl: WORKSPACE,
      previous: 'ready',
      status: 'working',
      isViewed: true,
    });
    expect(
      nextAgentActivity(working, {
        conversationId: 'a',
        workspaceUrl: WORKSPACE,
        previous: 'working',
        status: 'ready',
        isViewed: true,
      })
    ).toEqual({});
    // An agent process that only starts up runs no turn, so the mark stays.
    expect(
      nextAgentActivity(cut, {
        conversationId: 'a',
        workspaceUrl: WORKSPACE,
        previous: 'starting',
        status: 'ready',
        isViewed: true,
      })
    ).toBe(cut);
  });
});

describe('withOwnMarks', () => {
  const OTHER = 'https://other.example.com/';
  const activity: AgentActivity = {
    mine: { workspaceUrl: WORKSPACE, state: 'unread' },
    theirs: { workspaceUrl: WORKSPACE, state: 'unread' },
    elsewhere: { workspaceUrl: OTHER, state: 'unread' },
  };

  it("drops another user's marks in this workspace, and keeps other workspaces", () => {
    expect(withOwnMarks(activity, WORKSPACE, new Set(['mine']))).toEqual({
      mine: activity.mine,
      elsewhere: activity.elsewhere,
    });
  });

  it('gives the same object when it drops nothing, so nothing is published', () => {
    expect(withOwnMarks(activity, OTHER, new Set(['elsewhere']))).toBe(
      activity
    );
  });
});

describe('wantsTurnNotice', () => {
  const notices = ['answered', 'waiting', 'failed'] as const;
  const wanted = (settings: Parameters<typeof wantsTurnNotice>[1]) =>
    notices.filter((notice) => wantsTurnNotice(notice, settings));

  it('tells about every notice when the user did not choose', () => {
    expect(wanted({})).toEqual(['answered', 'waiting', 'failed']);
  });

  it('keeps a plain answer quiet with "Only when it needs me"', () => {
    expect(wanted({ notifyOnlyWhenNeeded: true })).toEqual([
      'waiting',
      'failed',
    ]);
  });

  it('ignores the choice when its switch is off', () => {
    expect(
      wanted({ notificationChoice: false, notifyOnlyWhenNeeded: true })
    ).toEqual(['answered', 'waiting', 'failed']);
  });
});
