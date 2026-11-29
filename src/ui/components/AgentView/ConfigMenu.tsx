import {
  Button,
  Menu,
  MenuItem,
  MenuItemContent,
  MenuItemIcon,
  MenuSection,
} from '@rocket.chat/fuselage';
import type { Keys } from '@rocket.chat/icons';
import type { Key } from 'react';

import type { AgentConfigOption } from '../../../agent/common';

const ICONS: Record<string, Keys> = {
  model: 'stars',
  thought_level: 'lamp-bulb',
  speed: 'lightning',
};

const valueName = (option: AgentConfigOption) =>
  option.options.find(({ value }) => value === option.currentValue)?.name ??
  option.currentValue;

/**
 * The agent offers every model the account can use, older versions too. The menu
 * keeps the newest of each family ("Opus 5.5", not "Opus 4.6"), and the current one.
 */
export const newestModels = (option: AgentConfigOption) => {
  const families = new Set<string>();
  return option.options.filter(({ value, name }) => {
    // shortcut: the agent lists each family newest first, as claude-agent-acp 0.113 does; compare versions if another agent does not.
    const family = name.replace(/\s+[\d.]+$/, '');
    const isNew = !families.has(family);
    families.add(family);
    return isNew || value === option.currentValue;
  });
};

type ConfigMenuProps = {
  options: AgentConfigOption[];
  disabled: boolean;
  onChange: (configId: string, value: string) => void;
};

/** One menu per choice the agent offers, such as the model and its effort. */
export const ConfigMenu = ({
  options,
  disabled,
  onChange,
}: ConfigMenuProps) => (
  <>
    {options.map((option) => (
      <Menu
        key={option.id}
        title={option.name}
        aria-label={option.name}
        icon={ICONS[option.category] ?? 'customize'}
        placement='top-start'
        maxWidth='x320'
        button={
          <Button small secondary disabled={disabled}>
            {/* The model names itself; other choices need their name ("Effort: High"). */}
            {option.category === 'model'
              ? valueName(option)
              : `${option.name}: ${valueName(option)}`}
          </Button>
        }
        onAction={(key: Key) => onChange(option.id, String(key))}
      >
        <MenuSection
          title={option.name}
          items={(option.category === 'model'
            ? newestModels(option)
            : option.options
          ).map((item) => ({ ...item, key: item.value }))}
        >
          {(item) => (
            <MenuItem key={item.key} textValue={item.name}>
              <MenuItemContent>{item.name}</MenuItemContent>
              {item.value === option.currentValue && (
                <MenuItemIcon name='check' />
              )}
            </MenuItem>
          )}
        </MenuSection>
      </Menu>
    ))}
  </>
);
