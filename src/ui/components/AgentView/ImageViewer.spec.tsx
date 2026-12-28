import { fireEvent, render, screen } from '../../test-utils';
import { ImageViewer } from './ImageViewer';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const images = ['one', 'two'].map((name) => ({
  src: `data:image/png;base64,${name}`,
  alt: name,
  caption: name,
}));

describe('ImageViewer', () => {
  it('keeps the focus where the user put it when the opener renders again', () => {
    const view = render(
      <ImageViewer images={images} initialIndex={0} onClose={jest.fn()} />
    );
    const save = screen.getByRole('button', { name: 'agent.image.save' });
    save.focus();

    view.rerender(
      <ImageViewer images={images} initialIndex={0} onClose={jest.fn()} />
    );

    expect(save).toHaveFocus();
  });

  it('shows the last image when the shown one is removed', () => {
    const view = render(
      <ImageViewer images={images} initialIndex={1} onClose={jest.fn()} />
    );

    view.rerender(
      <ImageViewer
        images={images.slice(0, 1)}
        initialIndex={1}
        onClose={jest.fn()}
      />
    );

    expect(screen.getByRole('img', { name: 'one' })).toBeInTheDocument();
  });

  it('closes on Escape with the newest onClose', () => {
    const view = render(
      <ImageViewer images={images} initialIndex={0} onClose={jest.fn()} />
    );
    const onClose = jest.fn();
    view.rerender(
      <ImageViewer images={images} initialIndex={0} onClose={onClose} />
    );

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
