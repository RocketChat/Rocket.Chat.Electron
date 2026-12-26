// Usage: yarn brand:init | yarn brand:images | yarn brand:check
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  brandingDir,
  checkBrand,
  migrateBrand,
  writeImagesHash,
} from '../build/brand';

const init = (): void => {
  if (existsSync(brandingDir)) {
    throw new Error('branding/ exists already.');
  }
  cpSync(join(__dirname, 'brand-template'), brandingDir, { recursive: true });
  console.log(
    'Created branding/ with example values. Replace the values and the SVG files, then run yarn brand:images and yarn brand:check.'
  );
};

const images = async (): Promise<void> => {
  const [icon, tray, logo] = ['icon.svg', 'tray.svg', 'logo.svg'].map((name) =>
    readFileSync(join(brandingDir, name), 'utf8')
  );
  const outputDir = join(brandingDir, 'generated');
  rmSync(outputDir, { recursive: true, force: true });

  // Imported late, because it loads a browser that init does not need.
  const { buildBrandImages } = await import('../src/buildAssets');
  await buildBrandImages({ icon, tray, logo }, outputDir);
  writeImagesHash(brandingDir);
  console.log(
    'Created the images in branding/generated. Commit them with your brand.'
  );
};

const check = (): void => {
  if (migrateBrand(brandingDir)) {
    console.log(
      'Changed branding/brand.json to the format of this release. Commit it with your brand.'
    );
  }
  const { errors, warnings = [], defaults = {} } = checkBrand(brandingDir);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  const options = Object.entries(defaults).map(
    ([key, value]) => `- ${key}: ${JSON.stringify(value)}`
  );
  if (options.length > 0) {
    console.log(
      `These options are not in branding/brand.json and use their default:\n${options.join('\n')}`
    );
  }
  if (errors.length > 0) {
    throw new Error(`Your brand cannot be used:\n- ${errors.join('\n- ')}`);
  }
  console.log('Your brand is ready to build.');
};

const commands = { init, images, check };

Promise.resolve()
  .then(() => {
    const name = process.argv[2];
    if (name !== 'init' && name !== 'images' && name !== 'check') {
      throw new Error(
        'Use yarn brand:init, yarn brand:images or yarn brand:check.'
      );
    }
    return commands[name]();
  })
  .catch((error: Error) => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  });
