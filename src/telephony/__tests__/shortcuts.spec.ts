import {
  isReservedTelephonyShortcutAccelerator,
  isSameAccelerator,
  normalizeTelephonyShortcutAccelerator,
} from '../shortcuts';

describe('normalizeTelephonyShortcutAccelerator', () => {
  it('returns null for non-string values', () => {
    expect(normalizeTelephonyShortcutAccelerator(undefined)).toBeNull();
    expect(normalizeTelephonyShortcutAccelerator(null)).toBeNull();
    expect(normalizeTelephonyShortcutAccelerator(123)).toBeNull();
  });

  it('returns null for empty values and too long accelerators', () => {
    expect(normalizeTelephonyShortcutAccelerator('   ')).toBeNull();
    expect(normalizeTelephonyShortcutAccelerator('a'.repeat(65))).toBeNull();
  });

  it('trims input and returns unchanged for valid values', () => {
    expect(normalizeTelephonyShortcutAccelerator('  CmdOrCtrl+K  ')).toBe(
      'CmdOrCtrl+K'
    );
  });
});

describe('isReservedTelephonyShortcutAccelerator', () => {
  it('detects reserved accelerators', () => {
    expect(isReservedTelephonyShortcutAccelerator('command+q')).toBe(true);
    expect(isReservedTelephonyShortcutAccelerator('Ctrl+Z')).toBe(true);
  });

  it('does not flag non-reserved accelerators', () => {
    expect(isReservedTelephonyShortcutAccelerator('shift+alt+1')).toBe(false);
  });
});

describe('isSameAccelerator', () => {
  it('matches the spellings the app menu uses', () => {
    expect(
      isSameAccelerator('CommandOrControl+Shift+D', 'Shift+CmdOrCtrl+d')
    ).toBe(true);
    expect(isSameAccelerator('Command+,', 'CommandOrControl+,', 'darwin')).toBe(
      true
    );
    expect(
      isSameAccelerator('Ctrl+Shift+M', 'CommandOrControl+Shift+M', 'win32')
    ).toBe(true);
  });

  it('tells different keys apart', () => {
    expect(
      isSameAccelerator('CommandOrControl+Shift+D', 'CommandOrControl+D')
    ).toBe(false);
    expect(
      isSameAccelerator('Ctrl+Shift+M', 'CommandOrControl+Shift+M', 'darwin')
    ).toBe(false);
  });
});

it('treats Meta and Super as the Command key', () => {
  expect(isSameAccelerator('Super+Shift+D', 'Command+Shift+D', 'win32')).toBe(
    true
  );
  expect(isSameAccelerator('Meta+Shift+D', 'Cmd+Shift+D', 'darwin')).toBe(true);
});
