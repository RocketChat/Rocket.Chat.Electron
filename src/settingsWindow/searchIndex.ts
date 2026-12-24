import type {
  SettingAvailabilityContext,
  SettingsSectionDefinition,
} from './sections';

/** Minimal shape of i18next's `t`, so this stays testable without i18next. */
export type Translate = (
  key: string,
  options?: { returnObjects?: boolean }
) => unknown;

export type SettingSearchEntry = {
  /** What the row reports as the reason it matched. */
  title: string;
  /** Every string worth matching against. */
  texts: string[];
};

/**
 * Strings carrying interpolation are runtime messages ("{{accelerator}} is
 * already used…"), not something anyone searches for.
 */
const isSearchable = (value: string): boolean => !value.includes('{{');

// Sub-settings always define both `title` and `description`; status maps,
// error dictionaries, empty states and confirmation dialogs omit `description`
// (or both), so skip nested objects that do not look like a setting.
const isSettingNamespace = (value: Record<string, unknown>): boolean =>
  typeof value.title === 'string' && typeof value.description === 'string';

const collectStrings = (value: unknown, isRoot = true): string[] => {
  if (typeof value === 'string') {
    return isSearchable(value) ? [value] : [];
  }

  if (!value || typeof value !== 'object') {
    return [];
  }

  const record = value as Record<string, unknown>;
  if (!isRoot && !isSettingNamespace(record)) {
    return [];
  }

  return Object.values(record).flatMap((child) => collectStrings(child, false));
};

/**
 * Expands a settings key into the text worth searching: the setting's own name,
 * its option labels and its description — so "light" finds Theme and "vibrancy"
 * finds the transparent window effect. `matchesSearchText` decides how strictly
 * each of those is matched.
 *
 * Taking the whole namespace rather than a hand-listed set of keys means a new
 * option becomes searchable the moment it is translated.
 */
export const collectSettingSearchTexts = (
  t: Translate,
  key: string
): SettingSearchEntry => {
  const resolved = t(key, { returnObjects: true });

  if (typeof resolved === 'string') {
    return { title: resolved, texts: [resolved] };
  }

  if (!resolved || typeof resolved !== 'object') {
    return { title: key, texts: [] };
  }

  const { title } = resolved as Record<string, unknown>;

  return {
    title: typeof title === 'string' ? title : key,
    texts: collectStrings(resolved),
  };
};

/**
 * The keys of a section that search may match: the ones the section renders
 * in this context. A hidden setting must not be a search result.
 */
export const getSearchableSettingKeys = (
  section: Pick<
    SettingsSectionDefinition,
    'settingKeys' | 'settingAvailability'
  >,
  context: SettingAvailabilityContext
): string[] =>
  section.settingKeys.filter(
    (key) => section.settingAvailability?.[key]?.(context) ?? true
  );
