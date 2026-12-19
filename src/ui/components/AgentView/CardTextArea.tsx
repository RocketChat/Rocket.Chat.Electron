import { TextAreaInput } from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';

/** The text of a card that the user edits; it grows with the text, up to `maxHeight`. */
export const CardTextArea = ({
  maxHeight,
  ...props
}: Omit<ComponentProps<typeof TextAreaInput>, 'style'> & {
  maxHeight?: string;
}) => (
  <TextAreaInput
    {...props}
    style={{
      fieldSizing: 'content',
      minHeight: '5lh',
      maxHeight,
      // Fuselage breaks a text area anywhere; a word wraps whole, as in the composer.
      wordBreak: 'normal',
      overflowWrap: 'anywhere',
    }}
  />
);
