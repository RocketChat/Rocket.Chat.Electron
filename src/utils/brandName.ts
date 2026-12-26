import { productName } from '../../package.json';
import brand from '../brand.json';

/** Replaces our name in a text from the network. The build cannot do it there. */
export const replaceOurName = (text: string): string =>
  brand.isWhiteLabel ? text.replace(/Rocket\.Chat/g, () => productName) : text;
