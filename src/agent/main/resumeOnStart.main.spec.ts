import { resumeOnStart } from './resumeOnStart';

const setup = (ids = ['c1']) => {
  const state = { isOn: true, cut: new Set(ids), isReady: true };
  const resume = jest.fn();
  const requireAccess = jest.fn(async (_id: string) => {
    if (!state.isReady) throw new Error('The workspace still loads.');
  });
  const start = () =>
    resumeOnStart(ids, {
      isOn: () => state.isOn,
      isCut: (id) => state.cut.has(id),
      requireAccess,
      resume,
    });
  return { state, resume, requireAccess, start };
};

const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('continues each cut answer once, with no click', async () => {
  const { resume, start } = setup(['c1', 'c2']);
  start();
  await wait(60_000);
  expect(resume.mock.calls).toEqual([['c1'], ['c2']]);
  expect(jest.getTimerCount()).toBe(0);
});

it('leaves the cut answers to a click while the switch is off', async () => {
  const { state, resume, requireAccess, start } = setup();
  state.isOn = false;
  start();
  await wait(60_000);
  expect(requireAccess).not.toHaveBeenCalled();
  expect(resume).not.toHaveBeenCalled();
});

it('waits for the workspace, and gives up after 5 minutes', async () => {
  const { state, resume, start } = setup();
  state.isReady = false;
  start();
  await wait(20_000);
  expect(resume).not.toHaveBeenCalled();
  state.isReady = true;
  await wait(5_000);
  expect(resume).toHaveBeenCalledTimes(1);

  const late = setup();
  late.state.isReady = false;
  late.start();
  await wait(6 * 60_000);
  late.state.isReady = true;
  await wait(60_000);
  expect(late.resume).not.toHaveBeenCalled();
});

it.each([
  ['the user acts on the answer', 'cut'],
  ['the user turns the switch off', 'off'],
  ['the app quits', 'quit'],
])('does not continue it when %s first', async (_, change) => {
  const { state, resume, requireAccess, start } = setup();
  let answer: () => void = () => undefined;
  requireAccess.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      })
  );
  const stop = start();
  await wait(5_000);
  expect(requireAccess).toHaveBeenCalledTimes(1);
  if (change === 'cut') state.cut.clear();
  if (change === 'off') state.isOn = false;
  if (change === 'quit') stop();
  answer();
  await wait(60_000);
  expect(resume).not.toHaveBeenCalled();
});
