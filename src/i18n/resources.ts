import type { ResourceLanguage } from 'i18next';

// `nb`, `nn` and `zh` are aliases. The system locale of a Norwegian user can
// be `nb` (Bokmål) or `nn` (Nynorsk), and both read the Bokmål `no` file. A
// bare `zh` reads the Simplified Chinese file.
export default {
  'de-DE': (): Promise<ResourceLanguage> => import('./de-DE.i18n.json'),
  'en': (): Promise<ResourceLanguage> => import('./en.i18n.json'),
  'es': (): Promise<ResourceLanguage> => import('./es.i18n.json'),
  'fi': (): Promise<ResourceLanguage> => import('./fi.i18n.json'),
  'sv': (): Promise<ResourceLanguage> => import('./sv.i18n.json'),
  'no': (): Promise<ResourceLanguage> => import('./no.i18n.json'),
  'nb': (): Promise<ResourceLanguage> => import('./no.i18n.json'),
  'nn': (): Promise<ResourceLanguage> => import('./no.i18n.json'),
  'fr': (): Promise<ResourceLanguage> => import('./fr.i18n.json'),
  'hu': (): Promise<ResourceLanguage> => import('./hu.i18n.json'),
  'it-IT': (): Promise<ResourceLanguage> => import('./it-IT.i18n.json'),
  'ja': (): Promise<ResourceLanguage> => import('./ja.i18n.json'),
  'pl': (): Promise<ResourceLanguage> => import('./pl.i18n.json'),
  'pt-BR': (): Promise<ResourceLanguage> => import('./pt-BR.i18n.json'),
  'ru': (): Promise<ResourceLanguage> => import('./ru.i18n.json'),
  'tr-TR': (): Promise<ResourceLanguage> => import('./tr-TR.i18n.json'),
  'uk-UA': (): Promise<ResourceLanguage> => import('./uk-UA.i18n.json'),
  'zh-CN': (): Promise<ResourceLanguage> => import('./zh-CN.i18n.json'),
  'zh-TW': (): Promise<ResourceLanguage> => import('./zh-TW.i18n.json'),
  'zh': (): Promise<ResourceLanguage> => import('./zh-CN.i18n.json'),
} as const;
