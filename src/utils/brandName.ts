import { productName } from '../../package.json';
import brand from '../brand.json';

/**
 * Replaces our name in a text from the network. The build cannot do it there.
 * The name of a brand can hold our name, so it stays as it is.
 */
export const replaceOurName = (text: string): string =>
  brand.isWhiteLabel
    ? text
        .split(productName)
        .map((part) => part.replaceAll('Rocket.Chat', () => productName))
        .join(productName)
    : text;
