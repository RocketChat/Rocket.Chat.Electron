import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldRow,
  NumberInput,
} from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isInRange } from '../../../../../e2eeSearch/settings';
import type { E2EESearchNumberSetting } from '../../../../../e2eeSearch/settings';
import { KEY } from './constants';
import type { Update } from './constants';

// One number of the indexing pace. It is saved when the field loses focus,
// and only when it is in range.
export const PaceField = ({
  field,
  min,
  max,
  value,
  update,
}: {
  field: E2EESearchNumberSetting;
  min: number;
  max?: number;
  value: number;
  update: Update;
}) => {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  // An edit that the user did not commit yet stays in the field when a save
  // answers or the settings change.
  const edited = useRef(false);
  useEffect(() => {
    if (!edited.current) setDraft(String(value));
  }, [value]);

  const commit = () => {
    edited.current = false;
    const number = Number(draft);
    if (draft.trim() === '' || !isInRange(field, number)) {
      setDraft(String(value));
      return;
    }
    if (number === value) return;
    // The main process can refuse the value, so the field shows what it saved.
    void update({ [field]: number }).then((saved) => {
      if (!edited.current) setDraft(String(saved?.[field] ?? value));
    });
  };

  return (
    <Field>
      <FieldLabel htmlFor={id}>{t(`${KEY}.pace.${field}.title`)}</FieldLabel>
      <FieldRow>
        <NumberInput
          id={id}
          value={draft}
          min={min}
          max={max}
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            edited.current = true;
            setDraft(event.currentTarget.value);
          }}
          onBlur={commit}
        />
      </FieldRow>
      <FieldDescription>
        {t(`${KEY}.pace.${field}.description`)}
      </FieldDescription>
    </Field>
  );
};
