import { render, screen } from '@testing-library/react';

import { ContextMeter } from './ContextMeter';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values: Record<string, string>) =>
      `${key} ${values.used} / ${values.size} (${values.percent})`,
    i18n: { language: 'en' },
  }),
}));

const meter = () => screen.getByRole('img');

describe('ContextMeter', () => {
  it('names the tokens used and the context size in short numbers', () => {
    render(<ContextMeter used={52_000} size={200_000} />);

    expect(meter()).toHaveAttribute(
      'aria-label',
      'agent.contextMeter 52K / 200K (26%)'
    );
    expect(meter()).toHaveAttribute(
      'title',
      meter().getAttribute('aria-label')
    );
  });

  it('warns from 80% of the context on', () => {
    const { rerender } = render(<ContextMeter used={158_000} size={200_000} />);
    expect(meter()).not.toHaveAttribute('data-warning');

    // 79.5% shows as 80%, so it warns as 80% does.
    rerender(<ContextMeter used={159_000} size={200_000} />);
    expect(meter()).toHaveAttribute('data-warning', 'true');
  });

  it('shows only the percent when compact', () => {
    const { container, rerender } = render(
      <ContextMeter used={52_000} size={200_000} />
    );
    expect(container.querySelector('.rcx-progress-bar')).not.toBeNull();

    rerender(<ContextMeter used={52_000} size={200_000} isCompact />);
    expect(container.querySelector('.rcx-progress-bar')).toBeNull();
    expect(meter().textContent).toBe('26%');
  });
});
