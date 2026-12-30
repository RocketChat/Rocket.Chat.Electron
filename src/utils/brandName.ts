import { productName } from '../../package.json';
import brand from '../brand.json';

/**
 * Replaces our name in a text from the network. The build cannot do it there.
 * The name of a brand can hold our name, so it stays as it is. Search for our
 * name with a pattern: the build replaces it in each plain text, also here.
 */
export const replaceOurName = (text: string): string =>
  brand.isWhiteLabel
    ? text
        .split(productName)
        .map((part) => part.replace(/Rocket\.Chat/g, () => productName))
        .join(productName)
    : text;
