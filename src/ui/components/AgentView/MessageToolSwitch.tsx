import {
  Option,
  OptionDescriptionBlock,
  OptionInput,
  ToggleSwitch,
} from '@rocket.chat/fuselage';
import type { KeyboardEvent } from 'react';

type MessageToolSwitchProps = {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
};

// The row is the switch; the ToggleSwitch only shows its state, so a click toggles once.
export const MessageToolSwitch = ({
  label,
  description,
  checked,
  disabled = false,
  onToggle,
}: MessageToolSwitchProps) => (
  <Option
    role='switch'
    tabIndex={disabled ? -1 : 0}
    aria-checked={checked}
    aria-disabled={disabled}
    disabled={disabled}
    label={
      <>
        {label}
        <OptionDescriptionBlock>{description}</OptionDescriptionBlock>
      </>
    }
    onClick={() => !disabled && onToggle()}
    onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
      if (disabled || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      onToggle();
    }}
  >
    <OptionInput aria-hidden style={{ pointerEvents: 'none' }}>
      <ToggleSwitch
        checked={checked}
        disabled={disabled}
        tabIndex={-1}
        readOnly
      />
    </OptionInput>
  </Option>
);
