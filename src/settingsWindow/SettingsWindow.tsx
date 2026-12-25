import {
  Box,
  Icon,
  Scrollable,
  States,
  StatesIcon,
  StatesTitle,
} from '@rocket.chat/fuselage';
import { useLocalStorage } from '@rocket.chat/fuselage-hooks';
import type { ChangeEvent } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import { isE2EESearchSupported } from '../e2eeSearch/support';
import type { RootAction } from '../store/actions';
import type { RootState } from '../store/rootReducer';
import { SETTINGS_WINDOW_SECTION_SELECTED } from '../ui/actions';
import TooltipProvider from '../ui/components/utils/TooltipProvider';
import { selectIsDeveloperModeEnabled } from '../ui/selectors';
import { WindowToolbar } from '../ui/windowChrome/WindowToolbar';
import type { PaletteTheme } from '../ui/windowChrome/appearance';
import { getCardStyle, resolveSurfaces } from '../ui/windowChrome/appearance';
import { WindowChromeGlobalStyles } from '../ui/windowChrome/styles';
import { useTransparency } from '../ui/windowChrome/useTransparency';
import {
  SETTINGS_TABPANEL_ID,
  SettingsSidebar,
  settingsSectionTabId,
} from './SettingsSidebar';
import type { SettingsSectionItem } from './SettingsSidebar';
import { TRANSPARENCY_CHANNEL } from './constants';
import { fuzzyMatch, matchesSearchText } from './fuzzy';
import {
  collectSettingSearchTexts,
  getSearchableSettingKeys,
} from './searchIndex';
import { SETTINGS_SECTIONS } from './sections';

const DEFAULT_SECTION = 'general';

type SettingsWindowProps = {
  paletteTheme: PaletteTheme;
};

export const SettingsWindow = ({ paletteTheme }: SettingsWindowProps) => {
  const { t } = useTranslation();
  const isTransparent = useTransparency(TRANSPARENCY_CHANNEL);
  const surfaces = useMemo(
    () => resolveSurfaces(paletteTheme, isTransparent),
    [paletteTheme, isTransparent]
  );
  const cardStyle = useMemo(
    () => getCardStyle(paletteTheme, surfaces),
    [paletteTheme, surfaces]
  );

  const [persistedSection, setPersistedSection] = useLocalStorage(
    'settings-window/section',
    DEFAULT_SECTION
  );
  const [searchFilter, setSearchFilter] = useState('');
  // While a search hides the persisted section, this holds the section shown
  // instead — display-only, so clearing the search restores the persisted one
  // rather than the last search result overwriting it permanently.
  const [searchOverrideSection, setSearchOverrideSection] = useState<
    string | null
  >(null);

  const currentSection = searchOverrideSection ?? persistedSection;

  const setCurrentSection = useCallback(
    (sectionId: string) => {
      setSearchOverrideSection(null);
      setPersistedSection(sectionId);
    },
    [setPersistedSection]
  );

  // A link from a workspace, such as the local search of encrypted messages,
  // opens the window on its section.
  const requestedSection = useSelector(
    ({ settingsWindowRequestedSection }: RootState) =>
      settingsWindowRequestedSection
  );
  useEffect(() => {
    if (!requestedSection) return;
    setSearchFilter('');
    setCurrentSection(requestedSection.id);
  }, [requestedSection, setCurrentSection]);

  // The choice of the user ends the request, so a new window (such as after
  // a transparency change) keeps that choice.
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const selectSection = useCallback(
    (sectionId: string) => {
      setCurrentSection(sectionId);
      if (requestedSection)
        dispatch({ type: SETTINGS_WINDOW_SECTION_SELECTED });
    },
    [dispatch, requestedSection, setCurrentSection]
  );

  const handleSearchFilterChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setSearchFilter(event.target.value);
    },
    []
  );

  const isDeveloperModeEnabled = useSelector(selectIsDeveloperModeEnabled);
  const isDictationSupported = useSelector(
    ({ isDictationSupported }: RootState) => isDictationSupported
  );
  const isPerformanceSectionEnabled = useSelector(
    ({ isPerformanceSettingsSectionEnabled }: RootState) =>
      isPerformanceSettingsSectionEnabled
  );

  // Experimental features get their own section, out of sight unless in
  // Developer Mode. Other developer-only settings live inside Advanced, which
  // hides them itself. An administrator can hide the Performance section, and
  // then neither the sidebar nor the search lists it. Dictation is listed only
  // where the platform can run it. A build without local search has no Encrypted
  // message search section.
  const availableSections = useMemo(
    () =>
      SETTINGS_SECTIONS.filter(
        (section) =>
          (!section.isDeveloperOnly || isDeveloperModeEnabled) &&
          (section.id !== 'performance' || isPerformanceSectionEnabled) &&
          (section.id !== 'dictation' || isDictationSupported) &&
          (section.id !== 'localSearch' || isE2EESearchSupported())
      ),
    [isDeveloperModeEnabled, isPerformanceSectionEnabled, isDictationSupported]
  );

  const canUpdate = useSelector(
    ({ isUpdatingAllowed, isUpdatingEnabled }: RootState) =>
      isUpdatingAllowed && isUpdatingEnabled
  );
  const isStoreUpdate = useSelector(
    ({ updateStore }: RootState) => updateStore !== null
  );
  const serverCount = useSelector(({ servers }: RootState) => servers.length);
  const isOutlookCalendarSyncIntervalOverridden = useSelector(
    ({ outlookCalendarSyncIntervalOverride }: RootState) =>
      outlookCalendarSyncIntervalOverride !== null
  );
  const availabilityContext = useMemo(
    () => ({
      isDeveloperModeEnabled,
      canUpdate,
      isStoreUpdate,
      platform: process.platform,
      serverCount,
      isOutlookCalendarSyncIntervalOverridden,
    }),
    [
      isDeveloperModeEnabled,
      canUpdate,
      isStoreUpdate,
      serverCount,
      isOutlookCalendarSyncIntervalOverridden,
    ]
  );

  /**
   * A section survives the search if its own name matches, or if any setting it
   * holds does — the matching settings are then named in the row, so it is clear
   * why the section is still listed.
   */
  const visibleSections = useMemo<SettingsSectionItem[]>(() => {
    const query = searchFilter.trim();

    return availableSections
      .map((section) => {
        const label = t(section.labelKey);
        const matches = query
          ? getSearchableSettingKeys(section, availabilityContext)
              .map((key) => collectSettingSearchTexts(t, key))
              .filter((setting) =>
                setting.texts.some((text) => matchesSearchText(query, text))
              )
              .map((setting) => setting.title)
          : [];

        return {
          id: section.id,
          label,
          icon: section.icon,
          ...(section.isExperimental && {
            tag: t('settings.sections.experimental'),
          }),
          matches,
          isVisible: !query || fuzzyMatch(query, label) || matches.length > 0,
        };
      })
      .filter(({ isVisible }) => isVisible)
      .map(({ isVisible: _isVisible, ...section }) => section);
  }, [availabilityContext, availableSections, searchFilter, t]);

  // The section is remembered across opens and can be filtered away by a search,
  // so keep the selection on something that is actually listed — but only for
  // the duration of the search, never persisting the substitution.
  useEffect(() => {
    if (visibleSections.length === 0) return;

    if (visibleSections.some((section) => section.id === persistedSection)) {
      if (searchOverrideSection !== null) setSearchOverrideSection(null);
      return;
    }

    if (
      searchOverrideSection === null ||
      !visibleSections.some((section) => section.id === searchOverrideSection)
    ) {
      setSearchOverrideSection(visibleSections[0].id);
    }
  }, [persistedSection, searchOverrideSection, visibleSections]);

  const ActiveSection = useMemo(
    () =>
      visibleSections.length > 0
        ? availableSections.find((section) => section.id === currentSection)
            ?.Component
        : null,
    [availableSections, currentSection, visibleSections.length]
  );

  return (
    <TooltipProvider>
      <WindowChromeGlobalStyles
        paletteTheme={paletteTheme}
        surfaces={surfaces}
      />
      <Box
        display='flex'
        flexDirection='column'
        height='100vh'
        width='100%'
        style={{ backgroundColor: surfaces.panel }}
      >
        <WindowToolbar isMaximizable={false}>
          <Icon name='cog' size='x16' color='hint' />
          <Box
            marginInlineStart='x4'
            fontScale='p2b'
            color='default'
            withTruncatedText
          >
            {t('settings.title')}
          </Box>
        </WindowToolbar>

        <Box
          display='flex'
          flexDirection='row'
          flexGrow={1}
          style={{ minHeight: 0 }}
        >
          <SettingsSidebar
            surfaces={surfaces}
            sections={visibleSections}
            currentSection={currentSection}
            onSelectSection={selectSection}
            searchFilter={searchFilter}
            onSearchFilterChange={handleSearchFilterChange}
          />

          <Box
            id={SETTINGS_TABPANEL_ID}
            role='tabpanel'
            aria-labelledby={
              visibleSections.length > 0
                ? settingsSectionTabId(currentSection)
                : undefined
            }
            aria-label={
              visibleSections.length === 0 ? t('settings.noResults') : undefined
            }
            flexGrow={1}
            display='flex'
            flexDirection='column'
            style={{ minWidth: 0, minHeight: 0, ...cardStyle }}
          >
            {visibleSections.length === 0 ? (
              <Box
                display='flex'
                justifyContent='center'
                alignItems='center'
                flexGrow={1}
              >
                <States>
                  <StatesIcon name='magnifier' />
                  <StatesTitle>{t('settings.noResults')}</StatesTitle>
                </States>
              </Box>
            ) : (
              <Scrollable vertical>
                <Box padding='x24' style={{ maxWidth: '640px' }}>
                  {ActiveSection && <ActiveSection surfaces={surfaces} />}
                </Box>
              </Scrollable>
            )}
          </Box>
        </Box>
      </Box>
    </TooltipProvider>
  );
};
