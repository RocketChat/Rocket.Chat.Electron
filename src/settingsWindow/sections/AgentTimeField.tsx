import { Field, FieldLabel, FieldRow, InputBox } from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useId, useState } from 'react';

/** A time input that keeps the last whole time while the user types a new one. */
export const AgentTimeField = ({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) => {
  const id = useId();
  // The saved time comes back a moment later, which would end what the user still types.
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <FieldRow>
        <InputBox
          id={id}
          type='time'
          value={typed ?? value}
          disabled={disabled}
          onChange={({
            currentTarget: { value },
          }: ChangeEvent<HTMLInputElement>) => {
            setTyped(value);
            if (value) onChange(value);
          }}
          onBlur={() => setTyped(null)}
        />
      </FieldRow>
    </Field>
  );
};
