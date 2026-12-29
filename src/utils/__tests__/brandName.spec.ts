import packageJson from '../../../package.json';
import brand from '../../brand.json';
import { replaceOurName } from '../brandName';

afterEach(() => {
  jest.restoreAllMocks();
});

it('replaces our name with the name of a white-label app', () => {
  jest.replaceProperty(brand, 'isWhiteLabel', true);
  jest.replaceProperty(packageJson, 'productName', 'Acme $& Chat');

  expect(replaceOurName('general - Rocket.Chat | Rocket.Chat')).toBe(
    'general - Acme $& Chat | Acme $& Chat'
  );
});

it('keeps the name of a white-label app that holds our name', () => {
  jest.replaceProperty(brand, 'isWhiteLabel', true);
  jest.replaceProperty(packageJson, 'productName', 'Acme Rocket.Chat');

  expect(replaceOurName('Rocket.Chat - Acme Rocket.Chat')).toBe(
    'Acme Rocket.Chat - Acme Rocket.Chat'
  );
});

it('changes nothing in our own app', () => {
  expect(replaceOurName('general - Rocket.Chat')).toBe('general - Rocket.Chat');
});
