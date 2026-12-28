import { render } from '@testing-library/react';

import { ListTabs } from './ListTabs';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('../../../todos/ui/useTodos', () => ({
  useTodos: () => [],
}));

describe('ListTabs in a header', () => {
  // The header style fits the tabs in a narrow panel through these Fuselage classes;
  // a Fuselage update that renames them brings back the sideways scroll.
  it.each(['.rcx-tabs__wrapper', '.rcx-tabs__item'])(
    'renders the Fuselage class %s that the header style targets',
    (selector) => {
      const { container } = render(<ListTabs tab='conversations' inHeader />);
      expect(container.querySelector(selector)).not.toBeNull();
    }
  );
});
