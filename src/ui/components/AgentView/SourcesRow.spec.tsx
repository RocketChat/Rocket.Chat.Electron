import type { AgentSource } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { act, fireEvent, renderWithStore, screen } from '../../test-utils';
import { SourcesRow } from './SourcesRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { room?: string; count?: number }) =>
      values?.room ? `${values.room} ${values.count}` : key,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn((channel: string) =>
    Promise.resolve(channel === 'agent/view-label' ? '@ana' : undefined)
  ),
}));

const WORKSPACE = 'https://chat.example.com/';
const sources: AgentSource[] = [
  { link: `${WORKSPACE}channel/general`, name: 'general', messages: 12 },
  { link: `${WORKSPACE}direct/D1?msg=M1`, messages: 1 },
];

describe('SourcesRow', () => {
  it('names a direct message only when the list opens, and opens a room on a click', async () => {
    const { container } = renderWithStore(
      <SourcesRow
        entry={{
          kind: 'sources',
          ref: 's',
          text: '',
          data: { sources },
          createdAt: 0,
        }}
      />,
      { preloadedState: { servers: [{ url: WORKSPACE }] } as any }
    );
    expect(invoke).not.toHaveBeenCalled();

    const details = container.querySelector('details') as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await act(async () => undefined);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(screen.getByText('@ana 1')).toBeTruthy();
    fireEvent.click(screen.getByText('#general 12'));
    expect(invoke).toHaveBeenLastCalledWith('agent/open-link', sources[0].link);
  });
});
