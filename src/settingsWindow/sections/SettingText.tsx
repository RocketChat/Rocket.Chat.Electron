import { TextAreaInput, TextInput } from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useState } from 'react';

type SettingTextProps = {
  'id'?: string;
  'aria-label'?: string;
  'value': string;
  'placeholder'?: string;
  'maxLength'?: number;
  'spellCheck'?: boolean;
  /** The height of a field with more than one line. */
  'rows'?: number;
  'onChange': (value: string) => void;
};

/**
 * A text field for a saved setting. It keeps what the user types until they leave it: a saved
 * setting comes back to the window a moment later, and that would move the caret to the end.
 */
export const SettingText = ({
  value,
  rows,
  onChange,
  ...props
}: SettingTextProps) => {
  const [typed, setTyped] = useState<string | null>(null);
  const field = {
    ...props,
    value: typed ?? value,
    onChange: ({
      currentTarget,
    }: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setTyped(currentTarget.value);
      onChange(currentTarget.value);
    },
    onBlur: () => setTyped(null),
  };
  return rows ? (
    <TextAreaInput {...field} rows={rows} />
  ) : (
    <TextInput {...field} />
  );
};
