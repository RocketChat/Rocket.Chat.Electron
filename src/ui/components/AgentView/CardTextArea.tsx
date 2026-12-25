import { TextAreaInput } from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';

/** The text of a card that the user edits; it grows with the text, up to `maxHeight`. */
export const CardTextArea = ({
  minHeight = '5lh',
  maxHeight,
  ...props
}: Omit<ComponentProps<typeof TextAreaInput>, 'style'> & {
  minHeight?: string;
  maxHeight?: string;
}) => (
  <TextAreaInput
    {...props}
    style={{
      fieldSizing: 'content',
      minHeight,
      maxHeight,
      // Fuselage breaks a text area anywhere; a word wraps whole, as in the composer.
      wordBreak: 'normal',
      overflowWrap: 'anywhere',
    }}
  />
);
