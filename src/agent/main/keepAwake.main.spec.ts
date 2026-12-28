import { createKeepAwake } from './keepAwake';

const setup = (enabled = true) => {
  let isEnabled = enabled;
  let nextId = 0;
  const blocker = {
    start: jest.fn(() => {
      nextId += 1;
      return nextId;
    }),
    stop: jest.fn(),
  };
  const keepAwake = createKeepAwake(blocker, () => isEnabled);
  return {
    blocker,
    keepAwake,
    setEnabled: (value: boolean) => {
      isEnabled = value;
    },
  };
};

describe('createKeepAwake', () => {
  it('starts on the first running turn and keeps one blocker while any turn runs', () => {
    const { blocker, keepAwake } = setup();
    keepAwake.track('c1', 'starting');
    keepAwake.track('c1', 'working');
    keepAwake.track('c2', 'working');
    expect(blocker.start).toHaveBeenCalledTimes(1);
    keepAwake.track('c1', 'ready');
    expect(blocker.stop).not.toHaveBeenCalled();
    keepAwake.track('c2', 'ready');
    expect(blocker.stop).toHaveBeenCalledWith(1);
  });

  it('stops when the last turn ends with an error, a stop or a question', () => {
    for (const end of ['error', 'stopped', 'waiting'] as const) {
      const { blocker, keepAwake } = setup();
      keepAwake.track('c1', 'working');
      keepAwake.track('c1', end);
      expect(blocker.stop).toHaveBeenCalledTimes(1);
    }
  });

  it('never starts with the switch off', () => {
    const { blocker, keepAwake } = setup(false);
    keepAwake.track('c1', 'starting');
    keepAwake.track('c1', 'working');
    expect(blocker.start).not.toHaveBeenCalled();
  });

  it('follows the switch during a turn', () => {
    const { blocker, keepAwake, setEnabled } = setup();
    keepAwake.track('c1', 'working');
    setEnabled(false);
    keepAwake.refresh();
    expect(blocker.stop).toHaveBeenCalledTimes(1);
    setEnabled(true);
    keepAwake.refresh();
    expect(blocker.start).toHaveBeenCalledTimes(2);
  });

  it('releases the blocker at quit', () => {
    const { blocker, keepAwake } = setup();
    keepAwake.track('c1', 'working');
    keepAwake.release();
    expect(blocker.stop).toHaveBeenCalledWith(1);
  });
});
