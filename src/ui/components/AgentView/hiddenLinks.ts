import type * as MessageParser from '@rocket.chat/message-parser';
import { parse } from '@rocket.chat/message-parser';

import { findWorkspaceOf } from '../../../servers/messageLinks';

const textOf = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf((node as { value?: unknown } | undefined)?.value ?? '');
};

/** The target as a browser reads it: a host in other letters and an invisible character show in their ASCII form. */
const targetOf = (src: string): URL | undefined => {
  try {
    return new URL(
      /^[a-z][a-z\d+.-]*:/i.test(src)
        ? src
        : `https://${src.replace(/^\/\//, '')}`
    );
  } catch {
    return undefined;
  }
};

// The parser adds these to an address that is written without them.
const asWritten = (src: string) => src.replace(/^(?:\/\/|mailto:|tel:)/, '');

/**
 * The full address of each link and image of a message that its reader cannot see, because
 * a label or a picture stands in its place. Links into the workspace itself are left out.
 */
export const hiddenLinksOf = (
  text: string,
  workspaceUrl: string | null
): string[] => {
  const found = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== 'object' || node === null) return undefined;
    const { type, value } = node as MessageParser.Link | MessageParser.Image;
    if (type === 'LINK' || type === 'IMAGE') {
      const src = value.src.value;
      const label = textOf(value.label);
      const target = targetOf(src);
      // A host in look-alike letters reads as another one, so its ASCII form shows.
      const isVisible =
        type === 'LINK' &&
        (label === src || label.replace(/^\+/, '') === asWritten(src)) &&
        (!target?.hostname ||
          src.toLowerCase().includes(target.hostname.toLowerCase()));
      const isOwn =
        workspaceUrl && target && findWorkspaceOf(target, [workspaceUrl]);
      if (!isVisible && !isOwn) found.add(target?.href ?? src);
    }
    return Object.values(node).forEach(visit);
  };
  try {
    visit(parse(text));
  } catch {
    // Text that does not parse shows as it is written, with its addresses.
  }
  return [...found];
};
