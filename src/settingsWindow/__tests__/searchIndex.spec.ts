import { collectSettingSearchTexts } from '../searchIndex';
import type { Translate } from '../searchIndex';

const DICTIONARY: Record<string, unknown> = {
  'settings.options.themeAppearance': {
    title: 'Theme',
    description: 'App color theme.',
    auto: 'Match system',
    light: 'Light',
    dark: 'Dark',
  },
  'settings.certificates': 'Certificates',
  'settings.options.empty': {},
  'settings.options.shortcut': {
    title: 'Global call shortcut',
    reservedByApp: '{{accelerator}} is already used.',
  },
  'settings.options.e2eeSearchSettings': {
    title: 'Encrypted message search',
    rooms: {
      title: 'Indexed rooms',
      description: 'Only rooms on this list will be indexed.',
      status: {
        since: 'Indexed since {{date}}.',
        waiting: 'Waiting to index',
      },
    },
    pace: {
      title: 'Indexing of old messages',
      description:
        'How far back and how fast this device indexes old messages.',
      backfillMonths: {
        title: 'History depth (months)',
        description: 'How far back the app indexes old encrypted messages.',
      },
    },
  },
  'settings.options.clearE2eeSearchIndex': {
    title: 'Clear search index',
    description: 'Deletes the search index on this device.',
    confirm: {
      title: 'Clear search index',
      message: 'Are you sure?',
      confirm: 'Clear index',
      cancel: 'Cancel',
    },
  },
  'settings.options.e2eeSearchIndexStats': {
    title: 'Search index on this device',
    unavailable: {
      'basic-text-backend': 'No system keyring is available.',
    },
    limit: {
      'native-module-unavailable': 'Fast index unavailable on this system.',
    },
  },
  'settings.options.uiPreview': {
    title: 'Load a web UI build',
    pullRequestState: {
      merged: 'Merged',
    },
  },
};

const t: Translate = (key) => (key in DICTIONARY ? DICTIONARY[key] : key);

describe('collectSettingSearchTexts', () => {
  it('indexes a setting title and its option labels', () => {
    const entry = collectSettingSearchTexts(
      t,
      'settings.options.themeAppearance'
    );

    expect(entry.title).toBe('Theme');
    expect(entry.texts).toEqual(
      expect.arrayContaining(['Theme', 'Match system', 'Light', 'Dark'])
    );
  });

  it('indexes the description too, for substring searches', () => {
    const entry = collectSettingSearchTexts(
      t,
      'settings.options.themeAppearance'
    );

    // Prose is indexed but matched by containment, not subsequence — see
    // `matchesSearchText`.
    expect(entry.texts).toContain('App color theme.');
  });

  it('skips interpolated runtime messages', () => {
    const entry = collectSettingSearchTexts(t, 'settings.options.shortcut');

    expect(entry.texts).toContain('Global call shortcut');
    expect(entry.texts).not.toContain('{{accelerator}} is already used.');
  });

  it('handles a plain string key', () => {
    const entry = collectSettingSearchTexts(t, 'settings.certificates');

    expect(entry).toEqual({
      title: 'Certificates',
      texts: ['Certificates'],
    });
  });

  it('falls back to the key when a namespace has no title', () => {
    const entry = collectSettingSearchTexts(t, 'settings.options.empty');

    expect(entry.title).toBe('settings.options.empty');
    expect(entry.texts).toEqual([]);
  });

  it('survives a missing key rather than throwing', () => {
    const entry = collectSettingSearchTexts(t, 'settings.options.nope');

    expect(entry.title).toBe('settings.options.nope');
    expect(entry.texts).toEqual(['settings.options.nope']);
  });

  it('indexes nested option labels and descriptions while skipping nested interpolations', () => {
    const entry = collectSettingSearchTexts(
      t,
      'settings.options.e2eeSearchSettings'
    );

    expect(entry.title).toBe('Encrypted message search');
    expect(entry.texts).toEqual(
      expect.arrayContaining([
        'Encrypted message search',
        'Indexed rooms',
        'Indexing of old messages',
        'History depth (months)',
        'How far back the app indexes old encrypted messages.',
      ])
    );
    expect(entry.texts).not.toContain('Indexed since {{date}}.');
  });

  it('skips non-setting nested groups such as dialogs, errors and status maps', () => {
    const searchSettings = collectSettingSearchTexts(
      t,
      'settings.options.e2eeSearchSettings'
    );
    const clearIndex = collectSettingSearchTexts(
      t,
      'settings.options.clearE2eeSearchIndex'
    );
    const indexStats = collectSettingSearchTexts(
      t,
      'settings.options.e2eeSearchIndexStats'
    );
    const uiPreview = collectSettingSearchTexts(
      t,
      'settings.options.uiPreview'
    );

    expect(searchSettings.texts).not.toContain('Waiting to index');
    expect(clearIndex.texts).toContain('Clear search index');
    expect(clearIndex.texts).not.toContain('Cancel');
    expect(indexStats.texts).toContain('Search index on this device');
    expect(indexStats.texts).not.toContain('No system keyring is available.');
    expect(indexStats.texts).not.toContain(
      'Fast index unavailable on this system.'
    );
    expect(uiPreview.texts).toContain('Load a web UI build');
    expect(uiPreview.texts).not.toContain('Merged');
  });
});
