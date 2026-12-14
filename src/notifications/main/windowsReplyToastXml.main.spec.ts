import { buildWindowsReplyToastXml } from './windowsReplyToastXml';

describe('buildWindowsReplyToastXml', () => {
  it('builds the toast Electron builds, with the given reply label', () => {
    expect(
      buildWindowsReplyToastXml({
        id: 'abc',
        title: 'Defne',
        body: 'Moin',
        iconPath: 'C:\\Temp\\icon.png',
        silent: true,
        actions: ['Accept'],
        replyLabel: 'Antworten',
      })
    ).toBe(
      '<toast><visual><binding template="ToastGeneric"><text>Defne</text><text>Moin</text>' +
        '<image id="1" placement="appLogoOverride" hint-crop="none" src="C:\\Temp\\icon.png"/></binding></visual>' +
        '<actions><input id="reply" type="text"/>' +
        '<action activationType="foreground" arguments="type=action&amp;action=0&amp;tag=abc" content="Accept"/>' +
        '<action activationType="foreground" arguments="type=reply&amp;tag=abc" content="Antworten" hint-inputId="reply"/>' +
        '</actions><audio silent="true"/></toast>'
    );
  });

  it('escapes message text so it cannot break the XML', () => {
    const xml = buildWindowsReplyToastXml({
      id: 'a&b',
      title: '<b>"Tom" & \'Jerry\'</b>',
      body: '',
      replyLabel: 'Reply',
    });

    expect(xml).toContain(
      '<text>&lt;b&gt;&quot;Tom&quot; &amp; &apos;Jerry&apos;&lt;/b&gt;</text></binding>'
    );
    expect(xml).toContain('arguments="type=reply&amp;tag=a&amp;b"');
    expect(xml).not.toContain('<image');
    expect(xml).not.toContain('<audio');
  });
});
