export const MAX_CLIPBOARD_PHONE_LENGTH = 256;
export const MAX_TELEPHONY_SHORTCUT_ACCELERATOR_LENGTH = 64;

const normalizeAccelerator = (accelerator: string): string =>
  accelerator
    .replace(/\s+/g, '')
    .replace(/cmd/gi, 'command')
    .replace(/ctrl/gi, 'control')
    .toLowerCase();

const RESERVED_ACCELERATORS = new Set(
  ['C', 'V', 'X', 'A', 'Z', 'Q', 'W', 'N', ','].flatMap((key) => [
    `commandorcontrol+${key.toLowerCase()}`,
    `command+${key.toLowerCase()}`,
    `control+${key.toLowerCase()}`,
  ])
);

export const normalizeTelephonyShortcutAccelerator = (
  accelerator: unknown
): string | null => {
  if (typeof accelerator !== 'string') {
    return null;
  }

  const trimmedAccelerator = accelerator.trim();
  if (
    !trimmedAccelerator ||
    trimmedAccelerator.length > MAX_TELEPHONY_SHORTCUT_ACCELERATOR_LENGTH
  ) {
    return null;
  }

  return trimmedAccelerator;
};

export const isReservedTelephonyShortcutAccelerator = (
  accelerator: string
): boolean => RESERVED_ACCELERATORS.has(normalizeAccelerator(accelerator));

const canonicalPart = (part: string, platform: NodeJS.Platform): string => {
  const lower = part.trim().toLowerCase();
  if (lower === 'cmdorctrl' || lower === 'commandorcontrol') {
    return 'commandorcontrol';
  }
  if (['cmd', 'command', 'meta', 'super'].includes(lower)) {
    return platform === 'darwin' ? 'commandorcontrol' : 'meta';
  }
  if (lower === 'ctrl' || lower === 'control') {
    return platform === 'darwin' ? 'control' : 'commandorcontrol';
  }
  return lower === 'option' ? 'alt' : lower;
};

/** Whether two accelerators press the same keys on this platform, whatever their spelling. */
export const isSameAccelerator = (
  a: string,
  b: string,
  platform: NodeJS.Platform = process.platform
): boolean => {
  const canonical = (accelerator: string) =>
    accelerator
      .split('+')
      .map((part) => canonicalPart(part, platform))
      .sort()
      .join('+');
  return canonical(a) === canonical(b);
};
