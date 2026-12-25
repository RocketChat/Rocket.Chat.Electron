// Usage: yarn brand:init | yarn brand:images
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { brandingDir, writeImagesHash } from '../build/brand';

const init = (): void => {
  if (existsSync(brandingDir)) {
    throw new Error('branding/ exists already.');
  }
  cpSync(join(__dirname, 'brand-template'), brandingDir, { recursive: true });
  console.log(
    'Created branding/ with example values. Replace the values and the SVG files, then run yarn brand:images.'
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

const commands = { init, images };

Promise.resolve()
  .then(() => {
    const name = process.argv[2];
    if (name !== 'init' && name !== 'images') {
      throw new Error('Use yarn brand:init or yarn brand:images.');
    }
    return commands[name]();
  })
  .catch((error: Error) => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  });
