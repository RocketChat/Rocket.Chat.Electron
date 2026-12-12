import type { ResourceLanguage } from 'i18next';

import resources from '../resources';

describe('i18n/resources', () => {
  it.each(Object.keys(resources) as (keyof typeof resources)[])(
    'provides the complete transparency restart dialog in %s',
    async (language) => {
      const { dialog } = (await resources[language]()) as {
        dialog: ResourceLanguage;
      };
      expect(dialog.transparencyRestart).toEqual({
        title: expect.stringMatching(/\S/),
        message: expect.stringMatching(/\S/),
        restartNow: expect.stringMatching(/\S/),
        cancel: expect.stringMatching(/\S/),
      });
    }
  );

  it('exposes loaders for all supported languages', () => {
    expect(Object.keys(resources).sort()).toEqual(
      [
        'de-DE',
        'en',
        'es',
        'fi',
        'fr',
        'hu',
        'it-IT',
        'ja',
        'nb',
        'nn',
        'no',
        'pl',
        'pt-BR',
        'ru',
        'sv',
        'tr-TR',
        'uk-UA',
        'zh-CN',
        'zh-TW',
        'zh',
      ].sort()
    );
  });

  it('loads the Norwegian and Chinese aliases from the main files', async () => {
    const [no, nb, nn, zhCN, zh] = await Promise.all([
      resources.no(),
      resources.nb(),
      resources.nn(),
      resources['zh-CN'](),
      resources.zh(),
    ]);
    expect(nb).toEqual(no);
    expect(nn).toEqual(no);
    expect(zh).toEqual(zhCN);
  });

  it('loads English resources as a non-empty object', async () => {
    const en = await resources.en();
    expect(en).toEqual(expect.any(Object));
    expect(Object.keys(en as object).length).toBeGreaterThan(0);
  });

  it('loads a sample of non-English locales', async () => {
    const [de, pt, ja] = await Promise.all([
      resources['de-DE'](),
      resources['pt-BR'](),
      resources.ja(),
    ]);
    expect(de).toEqual(expect.any(Object));
    expect(pt).toEqual(expect.any(Object));
    expect(ja).toEqual(expect.any(Object));
  });
});
