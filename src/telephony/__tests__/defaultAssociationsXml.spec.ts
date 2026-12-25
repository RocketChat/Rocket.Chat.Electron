import { readFileSync } from 'fs';
import { join } from 'path';

import { getWindowsProgId } from '../productNames';

type ProductNames = { productName: string; productFilename: string };

const { getProgIdPrefix, renderDefaultAppAssociations } = jest.requireActual<{
  getProgIdPrefix: (productFilename: string) => string;
  renderDefaultAppAssociations: (xml: string, names: ProductNames) => string;
}>('../../../build/windowsNames.js');

const ROCKET_CHAT = {
  productName: 'Rocket.Chat',
  productFilename: 'Rocket.Chat',
};

const repoRoot = join(__dirname, '..', '..', '..');
const xmlPath = join(repoRoot, 'build', 'RocketChatDefaultAppAssociations.xml');
const nshPath = join(repoRoot, 'build', 'installer.nsh');
const diagnosticsPath = join(repoRoot, 'src', 'telephony', 'diagnostics.ts');
const electronBuilderPath = join(repoRoot, 'electron-builder.json');

/** Resolves the names in the NSIS script the way makensis does. */
const expandNsis = (
  script: string,
  { productName, productFilename }: ProductNames
): string => {
  const defines: Record<string, string> = {
    PRODUCT_NAME: productName,
    PRODUCT_FILENAME: productFilename,
  };
  const expand = (text: string): string =>
    text.replace(/\$\{(\w+)\}/g, (match, name) => defines[name] ?? match);

  return script
    .split(/\r?\n/)
    .map((line) => {
      const expanded = expand(line);
      const replace =
        /^!searchreplace (\w+) "([^"]*)" "([^"]*)" "([^"]*)"$/.exec(expanded);
      if (replace) {
        const [, name, source, search, replacement] = replace;
        defines[name] = source.split(search).join(replacement);
      }
      return expanded;
    })
    .join('\n');
};

describe('RocketChatDefaultAppAssociations.xml', () => {
  const xml = readFileSync(xmlPath, 'utf8');
  const nsh = expandNsis(readFileSync(nshPath, 'utf8'), ROCKET_CHAT);
  const diagnostics = readFileSync(diagnosticsPath, 'utf8');
  const electronBuilder = readFileSync(electronBuilderPath, 'utf8');

  it('declares the tel association with the RocketChat.tel ProgId', () => {
    expect(xml).toMatch(
      /Identifier="tel"[^/>]*ProgId="RocketChat\.tel"|ProgId="RocketChat\.tel"[^/>]*Identifier="tel"/
    );
  });

  it('declares the callto association with the RocketChat.callto ProgId', () => {
    expect(xml).toMatch(
      /Identifier="callto"[^/>]*ProgId="RocketChat\.callto"|ProgId="RocketChat\.callto"[^/>]*Identifier="callto"/
    );
  });

  it('uses the same ProgIds the NSIS installer registers', () => {
    expect(nsh).toContain('RocketChat.tel');
    expect(nsh).toContain('RocketChat.callto');
  });

  it('stays aligned with diagnostics checks for registration and per-scheme verification', () => {
    expect(diagnostics).toContain('windows.registeredApp');
    expect(diagnostics).toContain('windows.capabilities.');
    expect(diagnostics).toContain('windows.progid.');
  });

  it('is included in the Windows extraResources so MSI policy path resolves under resources\\', () => {
    const config = JSON.parse(electronBuilder) as {
      win: { extraResources?: Array<string | { from?: string; to?: string }> };
    };
    expect(config.win.extraResources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          from: 'build/RocketChatDefaultAppAssociations.xml',
          to: 'RocketChatDefaultAppAssociations.xml',
        }),
      ])
    );
  });

  it('renders the same bytes for Rocket.Chat', () => {
    expect(renderDefaultAppAssociations(xml, ROCKET_CHAT)).toBe(xml);
  });

  it('renders the ProgIds that the NSIS installer registers for a renamed product', () => {
    const names = { productName: 'Acme: Chat', productFilename: 'Acme Chat' };
    const rendered = renderDefaultAppAssociations(xml, names);
    const renamedNsh = expandNsis(readFileSync(nshPath, 'utf8'), names);

    for (const scheme of ['tel', 'callto']) {
      expect(rendered).toMatch(
        new RegExp(
          `Identifier="${scheme}" +ProgId="AcmeChat\\.${scheme}" +ApplicationName="Acme: Chat"`
        )
      );
      expect(renamedNsh).toContain(
        `"Software\\Acme Chat\\Capabilities\\URLAssociations" "${scheme}" "AcmeChat.${scheme}"`
      );
    }
    // Only the shortcut of an old release keeps its fixed name.
    expect(renamedNsh.match(/Rocket\.?Chat.*/g)).toEqual(['Rocket.Chat+.lnk"']);
  });

  it('removes the user data folder that Electron names after productName', () => {
    const script = expandNsis(readFileSync(nshPath, 'utf8'), {
      productName: 'Acme Chat',
      productFilename: 'acme',
    });
    expect(script).toContain('RMDir /r "$APPDATA\\Acme Chat"');
  });

  it('escapes the names for XML and keeps "$" literal', () => {
    const rendered = renderDefaultAppAssociations(xml, {
      productName: 'A&B "C" <$&>',
      productFilename: 'A&B $&',
    });
    expect(rendered).toContain(
      'ProgId="A&amp;B$&amp;.tel"    ApplicationName="A&amp;B &quot;C&quot; &lt;$&amp;&gt;"'
    );
  });

  it.each(['Rocket.Chat', 'Acme Chat', 'Acme  v2.0 Chat'])(
    'builds the same ProgId prefix at runtime as in the build for %s',
    (productFilename) => {
      const originalExecPath = process.execPath;
      Object.defineProperty(process, 'execPath', {
        value: `C:\\Program Files\\App\\${productFilename}.exe`,
        configurable: true,
        writable: true,
      });
      try {
        expect(getWindowsProgId('tel')).toBe(
          `${getProgIdPrefix(productFilename)}.tel`
        );
      } finally {
        Object.defineProperty(process, 'execPath', {
          value: originalExecPath,
          configurable: true,
          writable: true,
        });
      }
    }
  );
});
