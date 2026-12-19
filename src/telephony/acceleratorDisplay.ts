const MODIFIER_LABELS: Record<string, string> = {
  command: 'Cmd',
  cmd: 'Cmd',
  control: 'Ctrl',
  ctrl: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  option: 'Option',
  meta: 'Meta',
  super: 'Super',
  altgr: 'AltGr',
};

const MAC_LABEL_OVERRIDES: Record<string, string> = {
  commandorcontrol: 'Cmd',
  meta: 'Cmd',
  super: 'Cmd',
  alt: 'Option',
};

const NON_MAC_LABEL_OVERRIDES: Record<string, string> = {
  commandorcontrol: 'Ctrl',
};

type FormatOptions = {
  platform?: NodeJS.Platform;
};

export const formatAcceleratorForDisplay = (
  accelerator: string | null | undefined,
  { platform = process.platform }: FormatOptions = {}
): string => {
  if (!accelerator) return '';

  const isMac = platform === 'darwin';
  const overrides = isMac ? MAC_LABEL_OVERRIDES : NON_MAC_LABEL_OVERRIDES;

  const parts = accelerator
    .split('+')
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (overrides[lower]) return overrides[lower];
      if (MODIFIER_LABELS[lower]) return MODIFIER_LABELS[lower];
      return part.length === 1 ? part.toUpperCase() : part;
    });

  return parts.join('+');
};

const keyToAcceleratorPart = (key: string): string | null => {
  if (['Control', 'Meta', 'Shift', 'Alt'].includes(key)) {
    return null;
  }

  if (key === ' ') {
    return 'Space';
  }

  if (/^[a-z]$/i.test(key)) {
    return key.toUpperCase();
  }

  return key.length === 1 ? key.toUpperCase() : key;
};

type AcceleratorKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
>;

// On macOS, Option turns a letter, digit or Space into another character (Option+D types ∂).
// Other platforms keep the character of the layout (Alt+Z on a German keyboard has code KeyY).
const physicalKey = (code: string): string | null => {
  if (code === 'Space') return 'Space';
  return /^(Key[A-Z]|Digit\d)$/.test(code) ? code.slice(-1) : null;
};

/** The accelerator a key press makes, or null while only modifiers are held. */
export const eventToAccelerator = (
  event: AcceleratorKeyEvent,
  platform: NodeJS.Platform = process.platform
): string | null => {
  // A bare Tab moves the focus, so a keyboard user can leave a shortcut field.
  if (
    event.key === 'Tab' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  ) {
    return null;
  }
  const key =
    (platform === 'darwin' && event.altKey && physicalKey(event.code)) ||
    keyToAcceleratorPart(event.key);
  if (!key) {
    return null;
  }

  const parts = [];

  // On macOS Control is a key of its own, not the Command of other platforms.
  if (platform === 'darwin' && event.ctrlKey && !event.metaKey) {
    parts.push('Control');
  } else if (event.ctrlKey || event.metaKey) {
    parts.push('CommandOrControl');
  }

  if (event.altKey) {
    parts.push('Alt');
  }

  if (event.shiftKey) {
    parts.push('Shift');
  }

  parts.push(key);

  return parts.join('+');
};
