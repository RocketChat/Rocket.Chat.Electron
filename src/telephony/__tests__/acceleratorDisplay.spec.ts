import {
  eventToAccelerator,
  formatAcceleratorForDisplay,
} from '../acceleratorDisplay';

describe('formatAcceleratorForDisplay', () => {
  it('returns empty string for missing accelerators', () => {
    expect(formatAcceleratorForDisplay(null)).toBe('');
    expect(formatAcceleratorForDisplay(undefined)).toBe('');
  });

  it('formats modifiers and keys with display labels', () => {
    expect(formatAcceleratorForDisplay('command+shift+p')).toBe('Cmd+Shift+P');
    expect(
      formatAcceleratorForDisplay('control+alt+p', { platform: 'darwin' })
    ).toBe('Ctrl+Option+P');
    expect(
      formatAcceleratorForDisplay('meta+option+p', { platform: 'darwin' })
    ).toBe('Cmd+Option+P');
  });

  it('uses mac overrides by default when platform is darwin', () => {
    expect(
      formatAcceleratorForDisplay('commandorcontrol+q', { platform: 'darwin' })
    ).toBe('Cmd+Q');

    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', {
      value: 'darwin',
      configurable: true,
    });
    expect(formatAcceleratorForDisplay('commandorcontrol+q')).toBe('Cmd+Q');
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      configurable: true,
    });
  });

  it('uses non-mac overrides by default on other platforms', () => {
    expect(
      formatAcceleratorForDisplay('commandorcontrol+q', { platform: 'win32' })
    ).toBe('Ctrl+Q');
    expect(formatAcceleratorForDisplay('meta+q', { platform: 'win32' })).toBe(
      'Meta+Q'
    );
  });
});

describe('eventToAccelerator', () => {
  const press = { key: 'd', code: 'KeyD', shiftKey: true, altKey: false };

  it('records Control on macOS as its own key', () => {
    expect(
      eventToAccelerator({ ...press, ctrlKey: true, metaKey: false }, 'darwin')
    ).toBe('Control+Shift+D');
    expect(
      eventToAccelerator({ ...press, ctrlKey: false, metaKey: true }, 'darwin')
    ).toBe('CommandOrControl+Shift+D');
  });

  it('records Ctrl as CommandOrControl on other platforms', () => {
    expect(
      eventToAccelerator({ ...press, ctrlKey: true, metaKey: false }, 'win32')
    ).toBe('CommandOrControl+Shift+D');
  });

  it('records Option+Space as Space, not the character it types', () => {
    expect(
      eventToAccelerator(
        {
          key: '\u00a0',
          code: 'Space',
          altKey: true,
          shiftKey: false,
          ctrlKey: false,
          metaKey: false,
        },
        'darwin'
      )
    ).toBe('Alt+Space');
  });

  it('keeps the layout letter for Alt outside macOS', () => {
    expect(
      eventToAccelerator(
        {
          key: 'z',
          code: 'KeyY',
          altKey: true,
          shiftKey: false,
          ctrlKey: false,
          metaKey: false,
        },
        'win32'
      )
    ).toBe('Alt+Z');
  });
});
