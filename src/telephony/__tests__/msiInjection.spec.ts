import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Bridge the build hook (CommonJS) into Jest's TS context.
const buildHook = jest.requireActual<{
  default: (wxsPath: string) => Promise<void>;
}>('../../../build/msiProjectCreated.js');
const hook = buildHook.default;

const createSampleWxs = (
  productName: string,
  executable: string
): string => `<?xml version="1.0" encoding="UTF-8"?>
<Wix>
  <Product Id="*" Name="${productName}" UpgradeCode="00000000-0000-0000-0000-000000000000" Manufacturer="Example">
    <InstallExecuteSequence>
      <Custom Action="Existing" After="InstallFiles" />
    </InstallExecuteSequence>
    <ComponentGroup Id="ProductComponents" Directory="APPLICATIONFOLDER">
      <Component>
        <File Name="helper.exe" Source="$(var.appDir)/helper.exe" ReadOnly="yes" KeyPath="yes" Id="helper.exe_f"/>
      </Component>
      <Component>
        <File Name="${executable}" Source="$(var.appDir)/${executable}" ReadOnly="yes" KeyPath="yes" Id="mainExecutable">
        </File>
      </Component>
    </ComponentGroup>
  </Product>
</Wix>`;

const SAMPLE_WXS = createSampleWxs('Rocket.Chat', 'Rocket.Chat.exe');

describe('msiProjectCreated default-associations injection', () => {
  let workDir: string;
  let wxsPath: string;
  let injected: string;

  beforeAll(async () => {
    workDir = mkdtempSync(join(tmpdir(), 'msi-inject-'));
    wxsPath = join(workDir, 'test.wxs');
    writeFileSync(wxsPath, SAMPLE_WXS, 'utf8');
    await hook(wxsPath);
    injected = readFileSync(wxsPath, 'utf8');
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('declares SET_DEFAULT_ASSOCIATIONS as a secure public property', () => {
    expect(injected).toContain(
      '<Property Id="SET_DEFAULT_ASSOCIATIONS" Secure="yes"/>'
    );
  });

  it('points the install CA at the GPO-equivalent policy key', () => {
    expect(injected).toContain(
      'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\System\\DefaultAssociationsConfiguration'
    );
  });

  it('writes a sentinel under Rocket.Chat\\InstallState so uninstall knows what it owns', () => {
    expect(injected).toContain(
      'HKLM\\SOFTWARE\\Rocket.Chat\\InstallState\\WroteDefaultAssociationsPolicy'
    );
  });

  it('gives the policy back to the app that had it before', () => {
    expect(injected).toMatch(
      /If Len\(previousValue\) = 0 Then\s+shell\.RegDelete previousKey\s+ElseIf StrComp\(previousValue, xmlPath, 1\) <> 0 Then\s+shell\.RegWrite previousKey, previousValue/
    );
    expect(injected).toMatch(
      /If fso\.FileExists\(previousValue\) Then\s+shell\.RegWrite policyKey, previousValue/
    );
  });

  it('has no step for old names in the Rocket.Chat installer', () => {
    expect(injected).not.toContain('ReplaceOldNames');
  });

  it('points the install CA at the bundled XML under resources\\', () => {
    expect(injected).toContain(
      'resources\\RocketChatDefaultAppAssociations.xml'
    );
  });

  it('renders single backslashes in VBScript registry paths (no double-escape regression)', () => {
    // After JS template literal expansion the .wxs MUST contain single
    // backslashes that VBScript will parse as literal path separators.
    // A double-backslash would mean we mistakenly escaped twice.
    expect(injected).not.toContain('HKLM\\\\SOFTWARE');
    expect(injected).not.toContain('resources\\\\RocketChat');
  });

  it('schedules the install pair conditioned on the property + clean install', () => {
    expect(injected).toMatch(
      /<Custom Action="SetWriteDefaultAssociationsPolicyData"[^>]*>SET_DEFAULT_ASSOCIATIONS = "1" AND NOT Installed AND NOT REMOVE~="ALL"<\/Custom>/
    );
    expect(injected).toMatch(
      /<Custom Action="WriteDefaultAssociationsPolicy"[^>]*>SET_DEFAULT_ASSOCIATIONS = "1" AND NOT Installed AND NOT REMOVE~="ALL"<\/Custom>/
    );
  });

  it('schedules the uninstall pair to skip major-upgrade RemoveExistingProducts', () => {
    expect(injected).toMatch(
      /<Custom Action="SetCleanupDefaultAssociationsPolicyData"[^>]*>REMOVE~="ALL" AND UPGRADINGPRODUCTCODE=""<\/Custom>/
    );
    expect(injected).toMatch(
      /<Custom Action="CleanupDefaultAssociationsPolicy"[^>]*>REMOVE~="ALL" AND UPGRADINGPRODUCTCODE=""<\/Custom>/
    );
  });

  it('puts CustomAction + Property definitions as direct children of <Product>, not inside InstallExecuteSequence', () => {
    const productInner = injected.match(/<Product[^>]*>([\s\S]*)<\/Product>/);
    expect(productInner).not.toBeNull();
    const productBody = productInner![1];

    const seqMatch = productBody.match(
      /<InstallExecuteSequence>([\s\S]*?)<\/InstallExecuteSequence>/
    );
    expect(seqMatch).not.toBeNull();
    const seqBody = seqMatch![1];

    expect(seqBody).not.toContain('<CustomAction');
    expect(seqBody).not.toContain('<Property ');
    expect(productBody).toContain(
      '<CustomAction Id="WriteDefaultAssociationsPolicy"'
    );
    expect(productBody).toContain('<Property Id="SET_DEFAULT_ASSOCIATIONS"');
  });

  it('marks deferred CAs Execute="deferred" + Impersonate="no" so HKLM writes succeed', () => {
    expect(injected).toMatch(
      /Id="WriteDefaultAssociationsPolicy"[\s\S]{0,500}Execute="deferred"[\s\S]{0,500}Impersonate="no"/
    );
    expect(injected).toMatch(
      /Id="CleanupDefaultAssociationsPolicy"[\s\S]{0,500}Execute="deferred"[\s\S]{0,500}Impersonate="no"/
    );
  });

  it('uses Property="<deferred-CA-Id>" type-51 setter to populate CustomActionData', () => {
    expect(injected).toMatch(
      /<CustomAction Id="SetWriteDefaultAssociationsPolicyData"[^>]*Property="WriteDefaultAssociationsPolicy"/
    );
    expect(injected).toMatch(
      /<CustomAction Id="SetCleanupDefaultAssociationsPolicyData"[^>]*Property="CleanupDefaultAssociationsPolicy"/
    );
  });

  it('preserves the pre-existing DISABLE_AUTO_UPDATES injection', () => {
    expect(injected).toContain('DISABLE_AUTO_UPDATES');
    expect(injected).toContain('WriteUpdateJson');
  });

  it('registers telephony capabilities/ProgIds and RegisteredApplications for MSI installs', () => {
    expect(injected).toContain('WriteTelephonyCapabilities');
    expect(injected).toContain(
      'HKLM\\SOFTWARE\\RegisteredApplications\\Rocket.Chat'
    );
    expect(injected).toContain(
      'HKLM\\SOFTWARE\\Rocket.Chat\\Capabilities\\URLAssociations\\tel'
    );
    expect(injected).toContain(
      'HKLM\\SOFTWARE\\Rocket.Chat\\Capabilities\\URLAssociations\\callto'
    );
    expect(injected).toContain('HKLM\\SOFTWARE\\Classes\\RocketChat.tel');
    expect(injected).toContain('HKLM\\SOFTWARE\\Classes\\RocketChat.callto');
  });

  it('schedules telephony registration independent of SET_DEFAULT_ASSOCIATIONS', () => {
    expect(injected).toMatch(
      /<Custom Action="SetWriteTelephonyCapabilitiesData"[^>]*>NOT REMOVE~="ALL"<\/Custom>/
    );
    expect(injected).toMatch(
      /<Custom Action="WriteTelephonyCapabilities"[^>]*>NOT REMOVE~="ALL"<\/Custom>/
    );
  });

  it('deletes each telephony key after its subkeys', () => {
    const script = injected.slice(
      injected.indexOf('<CustomAction Id="CleanupTelephonyCapabilities"')
    );
    const deleted = [
      ...script.matchAll(/RegDelete "HKLM\\SOFTWARE\\([^"]+\\)"/g),
    ].map(([, key]) => key);

    for (const key of [
      'Classes\\RocketChat.tel\\',
      'Classes\\RocketChat.callto\\',
    ]) {
      expect(deleted.filter((name) => name.startsWith(key))).toEqual([
        `${key}shell\\open\\command\\`,
        `${key}shell\\open\\`,
        `${key}shell\\`,
        `${key}DefaultIcon\\`,
        key,
      ]);
    }
    expect(deleted).toEqual(
      expect.arrayContaining([
        'Rocket.Chat\\Capabilities\\URLAssociations\\',
        'Rocket.Chat\\Capabilities\\',
        'Rocket.Chat\\',
      ])
    );
  });

  it('deletes the state keys together with the policy', () => {
    expect(injected).toMatch(
      /RegDelete sentinelKey\s+Err\.Clear\s+shell\.RegDelete "HKLM\\SOFTWARE\\Rocket\.Chat\\InstallState\\"\s+Err\.Clear\s+shell\.RegDelete "HKLM\\SOFTWARE\\Rocket\.Chat\\"/
    );
  });

  it('schedules telephony cleanup to skip major-upgrade RemoveExistingProducts', () => {
    expect(injected).toMatch(
      /<Custom Action="SetCleanupTelephonyCapabilitiesData"[^>]*>REMOVE~="ALL" AND UPGRADINGPRODUCTCODE=""<\/Custom>/
    );
    expect(injected).toMatch(
      /<Custom Action="CleanupTelephonyCapabilities"[^>]*>REMOVE~="ALL" AND UPGRADINGPRODUCTCODE=""<\/Custom>/
    );
  });
});

describe('msiProjectCreated with a renamed product', () => {
  let workDir: string;
  let wxsPath: string;

  const inject = async (wxs: string): Promise<string> => {
    writeFileSync(wxsPath, wxs, 'utf8');
    await hook(wxsPath);
    return readFileSync(wxsPath, 'utf8');
  };

  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), 'msi-inject-renamed-'));
    wxsPath = join(workDir, 'test.wxs');
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('registers the renamed product and leaves no Rocket.Chat name', async () => {
    const injected = await inject(
      createSampleWxs('Acme Chat', 'Acme Chat.exe')
    );

    expect(injected).toContain(
      '"HKLM\\SOFTWARE\\RegisteredApplications\\Acme Chat", "Software\\Acme Chat\\Capabilities"'
    );
    expect(injected).toContain(
      '"HKLM\\SOFTWARE\\Acme Chat\\Capabilities\\URLAssociations\\tel", "AcmeChat.tel"'
    );
    expect(injected).toContain(
      '"HKLM\\SOFTWARE\\Acme Chat\\InstallState\\WroteDefaultAssociationsPolicy"'
    );
    expect(injected).toContain('installDir & "Acme Chat.exe"');
    expect(injected).toContain('resources\\AcmeChatDefaultAppAssociations.xml');
    const oldNames =
      /<CustomAction Id="ReplaceOldNames"[\s\S]*?<\/CustomAction>/;
    expect(injected.replace(oldNames, '')).not.toMatch(/Rocket\.?Chat/);
  });

  it('replaces the names that an old white-label fork wrote', async () => {
    const injected = await inject(
      createSampleWxs('Acme Chat', 'Acme Chat.exe')
    );
    const script = injected.slice(
      injected.indexOf('<CustomAction Id="ReplaceOldNames"')
    );

    expect(script).toContain(
      'StrComp(currentValue, installDir & "resources\\RocketChatDefaultAppAssociations.xml", 1) = 0'
    );
    expect(script).toContain(
      'RegDelete "HKLM\\SOFTWARE\\Rocket.Chat\\InstallState\\"'
    );
    // Another folder belongs to the Rocket.Chat app.
    expect(script).toMatch(
      /If InStr\(1, oldCommand, Chr\(34\) & installDir, 1\) = 1 Then\s+shell\.RegDelete "HKLM\\SOFTWARE\\RegisteredApplications\\Rocket\.Chat"/
    );
    expect(injected).toContain(
      '<Custom Action="SetWriteDefaultAssociationsPolicyData" After="ReplaceOldNames">'
    );
  });

  it('has no step for old names when only the case is different', async () => {
    expect(
      await inject(createSampleWxs('Rocket.chat', 'Rocket.chat.exe'))
    ).not.toContain('ReplaceOldNames');
  });

  it('decodes XML entities, escapes for VBScript and keeps "$" and CDATA intact', async () => {
    const injected = await inject(
      createSampleWxs(
        'A&amp;B &#34;C&#34; $&amp; ]]&gt;',
        'A&amp;B&apos;s $&amp;.exe'
      )
    );

    expect(injected).toContain(
      'ApplicationName", "A&B ""C"" $& ]]" & ">", "REG_SZ"'
    );
    expect(injected).toContain('installDir & "A&B\'s $&.exe,0"');
    expect(injected.match(/<!\[CDATA\[/g)).toHaveLength(6);
    expect(injected.match(/]]>/g)).toHaveLength(6);
  });

  it.each([
    ['product name', createSampleWxs('', 'Acme Chat.exe')],
    ['main executable', SAMPLE_WXS.replace(' Id="mainExecutable"', '')],
  ])('stops the build when the %s is missing', async (what, wxs) => {
    await expect(inject(wxs)).rejects.toThrow(`${what} not found`);
  });
});
