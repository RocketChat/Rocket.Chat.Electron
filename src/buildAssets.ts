import fs from 'fs';
import path from 'path';
import util from 'util';

import * as icnsConvert from '@fiahfy/icns-convert';
import * as icoConvert from '@fiahfy/ico-convert';
import Jimp from 'jimp';
import type { Browser } from 'puppeteer';
import puppeteer from 'puppeteer';
import type { ReactElement } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { rimraf } from 'rimraf';

import type { Server, UserPresence } from './servers/common';
import BrandGlyph from './ui/assets/BrandGlyph';
import BrandImage from './ui/assets/BrandImage';
import DmgBackground from './ui/assets/DmgBackground';
import NsisSideBar from './ui/assets/NsisSideBar';
import AppIcon, { AppIconGlyph } from './ui/icons/AppIcon';
import LinuxTrayIcon from './ui/icons/LinuxTrayIcon';
import MacOSAppIcon from './ui/icons/MacOSAppIcon';
import MacOSTrayIcon from './ui/icons/MacOSTrayIcon';
import PresenceMenuIcon from './ui/icons/PresenceMenuIcon';
import WindowsTrayIcon from './ui/icons/WindowsTrayIcon';

const PRESENCES: UserPresence[] = ['online', 'away', 'busy', 'offline'];

// Badges rendered for the opt-in unread counter tray icon: a dot for unread
// messages, 1-9 mentions, and a shared "9+" for anything above.
const UNREAD_COUNTER_BADGES: Server['badge'][] = [
  '•',
  1,
  2,
  3,
  4,
  5,
  6,
  7,
  8,
  9,
  10,
];

const getUnreadCounterFileName = (badge: Server['badge']): string =>
  `notification-${
    (badge === '•' && 'dot') ||
    (typeof badge === 'number' && badge > 9 && 'plus-9') ||
    String(badge)
  }`;

type BrandArt = { icon: string; tray: string; logo: string };

// A white-label build draws its own SVG sources into its own folder.
let brand: BrandArt | undefined;
let outputDir = '.';

const render = (element: ReactElement): string =>
  renderToStaticMarkup(
    brand
      ? createElement(
          AppIconGlyph.Provider,
          { value: createElement(BrandGlyph, { svg: brand.tray }) },
          element
        )
      : element
  );

const createAppIcon = (): ReactElement =>
  brand
    ? createElement(BrandImage, { svg: brand.icon, width: 512, height: 512 })
    : createElement(AppIcon);

let browser: Browser | undefined;

const launchBrowser = (): Promise<Browser> =>
  puppeteer.launch({ headless: 'shell', args: ['--use-gl=desktop'] });

const closeBrowser = async (): Promise<void> => {
  await browser?.close();
  browser = undefined;
};

const convertSvgToPng = async (
  svg: string,
  ...sizes: (number | [number, number])[]
): Promise<Buffer[]> => {
  browser ??= await launchBrowser();
  const page = await browser.newPage();
  await page.goto(
    `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  );

  const buffers: Buffer[] = [];

  for await (const size of sizes) {
    await page.setViewport({
      ...(typeof size === 'number'
        ? {
            width: size,
            height: size,
          }
        : {
            width: size[0],
            height: size[1],
          }),
      deviceScaleFactor: 1,
    });
    const buffer = Buffer.from(
      await page.screenshot({
        type: 'png',
        omitBackground: true,
      })
    );
    buffers.push(buffer);
  }

  await page.close();

  return buffers;
};

// Without this, a broken file gives the "broken image" picture of the browser.
const checkBrandArt = async (art: BrandArt): Promise<void> => {
  browser ??= await launchBrowser();
  const page = await browser.newPage();
  for await (const [name, svg] of Object.entries(art)) {
    const isImage = await page.evaluate(
      (source) => {
        const image = new Image();
        image.src = source;
        return image.decode().then(
          () => true,
          () => false
        );
      },
      `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
    );
    if (!isImage) {
      throw new Error(
        `branding/${name}.svg is not an SVG image that a browser can draw.`
      );
    }
  }
  await page.close();
};

const writeFile = async (name: string, data: Buffer): Promise<void> => {
  const filePath = path.join(outputDir, name);
  console.log(util.inspect(filePath, { colors: true }));
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  return fs.promises.writeFile(filePath, data);
};

const createMacOSAppIcon = async (): Promise<void> => {
  const macOSAppIcon = render(
    brand
      ? createElement(BrandImage, {
          svg: brand.icon,
          width: 1024,
          height: 1024,
          margin: 100,
        })
      : createElement(MacOSAppIcon)
  );
  const pngs = await convertSvgToPng(
    macOSAppIcon,
    1024,
    512,
    256,
    128,
    64,
    48,
    32,
    16
  );
  const icns = await icnsConvert.convert(pngs);
  await writeFile('build/icon.icns', icns);
};

const writeMacOSPresenceTrayIcon = async (
  props: {
    notification?: boolean;
    presence?: UserPresence;
    disconnected?: boolean;
  },
  fileName: string
): Promise<void> => {
  const icon = render(createElement(MacOSTrayIcon, props));
  const pngs = await convertSvgToPng(icon, 24, 48);
  await writeFile(`src/public/images/tray/darwin/${fileName}.png`, pngs[0]);
  await writeFile(`src/public/images/tray/darwin/${fileName}@2x.png`, pngs[1]);
};

const createMacOSTrayIcons = async (): Promise<void> => {
  const defaultIcon = render(createElement(MacOSTrayIcon));
  const defaultIconPngs = await convertSvgToPng(defaultIcon, 24, 48);
  await writeFile(
    'src/public/images/tray/darwin/defaultTemplate.png',
    defaultIconPngs[0]
  );
  await writeFile(
    'src/public/images/tray/darwin/defaultTemplate@2x.png',
    defaultIconPngs[1]
  );

  for await (const presence of PRESENCES) {
    await writeMacOSPresenceTrayIcon({ presence }, `presence-${presence}`);
  }

  await writeMacOSPresenceTrayIcon({ disconnected: true }, 'disconnected');
  await writeMacOSPresenceTrayIcon(
    { notification: true },
    'notificationTemplate'
  );
};

const createDmgBackgrounds = async (): Promise<void> => {
  const background = render(
    createElement(DmgBackground, {
      logo:
        brand &&
        createElement(BrandImage, { svg: brand.logo, width: 479, height: 128 }),
    })
  );
  const backgroundPngs = await convertSvgToPng(
    background,
    [600, 422],
    [2 * 600, 2 * 422]
  );
  await writeFile('build/background.png', backgroundPngs[0]);
  await writeFile('build/background@2x.png', backgroundPngs[1]);
};

const createWindowsAppIcons = async (): Promise<void> => {
  const windowsAppIcon = render(createAppIcon());
  const pngs = await convertSvgToPng(
    windowsAppIcon,
    16,
    24,
    32,
    48,
    64,
    128,
    256
  );
  const ico = await icoConvert.convert(pngs);
  await writeFile('build/installerIcon.ico', ico);
  await writeFile('build/uninstallerIcon.ico', ico);
  await writeFile('build/icon.ico', ico);
  await writeFile('src/public/images/icon.ico', ico);
};

const writeWindowsTrayIcon = async (
  props: {
    badge?: Server['badge'];
    presence?: UserPresence;
    disconnected?: boolean;
  },
  fileName: string
): Promise<void> => {
  const icon = render(createElement(WindowsTrayIcon, props));
  const pngs = await convertSvgToPng(icon, 16, 24, 32, 48, 64, 128, 256);
  const ico = await icoConvert.convert(pngs);
  await writeFile(`src/public/images/tray/win32/${fileName}.ico`, ico);
};

const createWindowsTrayIcons = async (): Promise<void> => {
  await writeWindowsTrayIcon({}, 'default');

  for await (const presence of PRESENCES) {
    await writeWindowsTrayIcon({ presence }, `presence-${presence}`);
  }

  await writeWindowsTrayIcon({ disconnected: true }, 'disconnected');

  for await (const badge of UNREAD_COUNTER_BADGES) {
    await writeWindowsTrayIcon({ badge }, getUnreadCounterFileName(badge));
  }
};

const createNsisSideBars = async (): Promise<void> => {
  const sideBar = render(createElement(NsisSideBar, { icon: createAppIcon() }));
  const [sideBarPng] = await convertSvgToPng(sideBar, [164, 314]);
  const sidebarBitmap = await (
    await Jimp.read(sideBarPng)
  ).getBufferAsync(Jimp.MIME_BMP);
  await writeFile('build/installerSidebar.bmp', sidebarBitmap);
  await writeFile('build/uninstallerSidebar.bmp', sidebarBitmap);
};

const createLinuxAppIcons = async (): Promise<void> => {
  const linuxAppIcon = render(createAppIcon());
  const pngs = await convertSvgToPng(
    linuxAppIcon,
    16,
    32,
    48,
    64,
    128,
    256,
    512
  );
  await writeFile('build/icons/16x16.png', pngs[0]);
  await writeFile('build/icons/32x32.png', pngs[1]);
  await writeFile('build/icons/48x48.png', pngs[2]);
  await writeFile('build/icons/64x64.png', pngs[3]);
  await writeFile('build/icons/128x128.png', pngs[4]);
  await writeFile('build/icons/256x256.png', pngs[5]);
  await writeFile('build/icons/512x512.png', pngs[6]);
};

const writeLinuxTrayIcon = async (
  props: {
    badge?: Server['badge'];
    presence?: UserPresence;
    disconnected?: boolean;
  },
  fileName: string
): Promise<void> => {
  const icon = render(createElement(LinuxTrayIcon, props));
  const pngs = await convertSvgToPng(icon, 64, 128);
  await writeFile(`src/public/images/tray/linux/${fileName}.png`, pngs[0]);
  await writeFile(`src/public/images/tray/linux/${fileName}@2x.png`, pngs[1]);
};

const createLinuxTrayIcons = async (): Promise<void> => {
  await writeLinuxTrayIcon({}, 'default');

  for await (const presence of PRESENCES) {
    await writeLinuxTrayIcon({ presence }, `presence-${presence}`);
  }

  await writeLinuxTrayIcon({ disconnected: true }, 'disconnected');

  for await (const badge of UNREAD_COUNTER_BADGES) {
    await writeLinuxTrayIcon({ badge }, getUnreadCounterFileName(badge));
  }
};

const writePresenceTrayIcons = async (): Promise<void> => {
  for await (const presence of PRESENCES) {
    await writeMacOSPresenceTrayIcon({ presence }, `presence-${presence}`);
    await writeWindowsTrayIcon({ presence }, `presence-${presence}`);
    await writeLinuxTrayIcon({ presence }, `presence-${presence}`);
  }

  await writeMacOSPresenceTrayIcon({ disconnected: true }, 'disconnected');
  await writeWindowsTrayIcon({ disconnected: true }, 'disconnected');
  await writeLinuxTrayIcon({ disconnected: true }, 'disconnected');
};

// The tray context menu's presence top-level item and submenu radios use a
// dedicated square bullet icon (no rocket) rendered at menu-icon sizes —
// separate from the `presence-<p>.png`/`.ico` tray-bar icons above, which
// are platform-specific and sized for the OS tray/menu bar itself. Sized to
// 12pt, matching Fuselage's `StatusBullet` next to 14px menu text, rather
// than a full 16pt glyph slot, which reads oversized next to menu text;
// generated directly at target size so no runtime resize is needed
// (nativeImage.resize() would drop the @2x representation).
const createPresenceMenuIcons = async (): Promise<void> => {
  for await (const presence of PRESENCES) {
    const icon = renderToStaticMarkup(
      createElement(PresenceMenuIcon, { presence })
    );
    const [png12, png24] = await convertSvgToPng(icon, 12, 24);
    await writeFile(`src/public/images/presence/${presence}.png`, png12);
    await writeFile(`src/public/images/presence/${presence}@2x.png`, png24);
  }
};

const writeUnreadCounterTrayIcons = async (): Promise<void> => {
  await writeMacOSPresenceTrayIcon(
    { notification: true },
    'notificationTemplate'
  );

  for await (const badge of UNREAD_COUNTER_BADGES) {
    await writeWindowsTrayIcon({ badge }, getUnreadCounterFileName(badge));
    await writeLinuxTrayIcon({ badge }, getUnreadCounterFileName(badge));
  }
};

const createAllImages = async (): Promise<void> => {
  await createMacOSAppIcon();
  await createWindowsAppIcons();
  await createLinuxAppIcons();

  await rimraf(path.join(outputDir, 'src/public/images/tray'));

  await createMacOSTrayIcons();
  await createWindowsTrayIcons();
  await createLinuxTrayIcons();

  await createDmgBackgrounds();
  await createNsisSideBars();
};

export const buildBrandImages = async (
  art: BrandArt,
  folder: string
): Promise<void> => {
  brand = art;
  outputDir = folder;
  await checkBrandArt(art).then(createAllImages).finally(closeBrowser);
};

const run = async (): Promise<void> => {
  if (process.argv.includes('--unread-counter')) {
    await writeUnreadCounterTrayIcons();
    return;
  }

  if (process.argv.includes('--presence')) {
    await writePresenceTrayIcons();
    return;
  }

  if (process.argv.includes('--presence-menu-icons')) {
    await createPresenceMenuIcons();
    return;
  }

  await createAllImages();
};

if (require.main === module) {
  run().finally(closeBrowser);
}
