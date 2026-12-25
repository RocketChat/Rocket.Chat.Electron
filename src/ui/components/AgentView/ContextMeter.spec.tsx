import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';

import { ContextMeter } from './ContextMeter';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) =>
      [key, ...Object.values(values ?? {})].join(' '),
    i18n: { language: 'en' },
  }),
}));

const onClear = jest.fn();
const meterOf = (props: Partial<ComponentProps<typeof ContextMeter>> = {}) => (
  <ContextMeter
    used={52_000}
    size={200_000}
    isWorking={false}
    onClear={onClear}
    {...props}
  />
);
const meter = () => screen.getByRole('button', { name: /contextMeter/ });
/** Opens the panel, whose content appears only after the dropdown finds a place for it. */
const openPanel = async () => {
  await userEvent.click(meter());
  return screen.findByRole('dialog');
};
const clear = () => screen.getByRole('button', { name: /clearContext/ });

describe('ContextMeter', () => {
  beforeEach(() => onClear.mockClear());

  it('names the tokens used and the context size in short numbers', () => {
    render(meterOf());

    expect(meter()).toHaveAttribute(
      'aria-label',
      'agent.contextMeter 26% 52K 200K'
    );
    expect(meter()).toHaveAttribute(
      'title',
      meter().getAttribute('aria-label')
    );
  });

  it('warns from 80% of the context on', async () => {
    const { rerender } = render(meterOf({ used: 158_000 }));
    expect(meter()).not.toHaveAttribute('data-warning');
    await openPanel();
    expect(screen.queryByText(/almostFull/)).toBeNull();

    // 79.5% shows as 80%, so it warns as 80% does.
    rerender(meterOf({ used: 159_000 }));
    expect(meter()).toHaveAttribute('data-warning', 'true');
    expect(await screen.findByText(/almostFull/)).toBeInTheDocument();
  });

  it('shows only the percent when compact', () => {
    const { container, rerender } = render(meterOf());
    expect(container.querySelector('.rcx-progress-bar')).not.toBeNull();

    rerender(meterOf({ isCompact: true }));
    expect(container.querySelector('.rcx-progress-bar')).toBeNull();
    expect(meter().textContent).toBe('26%');
  });

  it('explains the context on a click, and closes with Escape', async () => {
    render(meterOf());
    expect(screen.queryByRole('dialog')).toBeNull();

    expect(await openPanel()).toHaveFocus();
    expect(meter()).toHaveAttribute('aria-expanded', 'true');
    for (const text of [
      'agent.contextDetails.tokens 52K 200K',
      'agent.contextDetails.free 148K',
      'agent.contextDetails.holds',
      // The share from which the app really shortens the session.
      'agent.contextDetails.full 50%',
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(meter()).toHaveFocus();
    expect(onClear).not.toHaveBeenCalled();
  });

  it('names the share that the user chose', async () => {
    render(meterOf({ compactShare: 0.1 }));
    await openPanel();
    expect(
      screen.getByText('agent.contextDetails.full 10%')
    ).toBeInTheDocument();
  });

  it('clears the context from the panel, but not while the agent answers', async () => {
    const { rerender } = render(meterOf({ isWorking: true }));
    await openPanel();
    expect(clear()).toBeDisabled();

    rerender(meterOf());
    await userEvent.click(clear());
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
