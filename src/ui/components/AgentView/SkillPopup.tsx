import {
  Box,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@rocket.chat/fuselage';
import type { ComponentType, KeyboardEvent } from 'react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentSkill } from '../../../agent/common';
import { AGENT_PROVIDER_NAMES } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import ComposerBoxPopup from '../../../vendor/rocketchat/meteor/views/room/composer/ComposerBoxPopup';
import type { ComposerBoxPopupProps } from '../../../vendor/rocketchat/meteor/views/room/composer/ComposerBoxPopup';
import { handlePopupKey } from './popupKeys';

/** The skill name typed up to the caret; null unless the text starts with `/`. */
export const findSkillTerm = (text: string, caret: number) =>
  /^\/([\w:.-]*)$/.exec(text.slice(0, caret))?.[1].toLowerCase() ?? null;

/** The text with the picked skill in place of the name that starts it. */
export const textWithSkillName = (text: string, name: string) =>
  text.replace(/^\/[\w:.-]*\s*/, `/${name} `);

/** The skills whose name has the term: the recent ones first, then those that start with it. */
export const matchSkills = (skills: AgentSkill[], term: string) => {
  const rank = ({ name }: AgentSkill) => name.toLowerCase().indexOf(term);
  const order = (skill: AgentSkill) =>
    skill.recent ? -1 : Math.sign(rank(skill));
  return skills
    .filter((skill) => rank(skill) >= 0)
    .sort((a, b) => order(a) - order(b));
};

/** Offers the skills while the user types `/` and a name, and moves through them with the keyboard. */
export const useSkillPopup = ({
  text,
  caret,
  disabled,
  conversationId,
  onSelect,
}: {
  text: string;
  caret: number;
  disabled: boolean;
  /** The open conversation, whose agent adds its own commands; null for a new one. */
  conversationId: string | null;
  onSelect: (skill: AgentSkill) => void;
}) => {
  const listboxId = useId();
  const [skills, setSkills] = useState<AgentSkill[]>([]);
  const [isDismissed, setIsDismissed] = useState(false);
  const [focused, setFocused] = useState({ term: '', index: 0 });

  const term = disabled ? null : findSkillTerm(text, caret);
  const isTyping = term !== null;
  // An Escape closes the list only until the user starts a new name.
  if (!isTyping && isDismissed) setIsDismissed(false);

  // Read each time, so a skill that the user just added shows.
  useEffect(() => {
    if (!isTyping) return undefined;
    let isCurrent = true;
    invoke('agent/list-skills', conversationId)
      .then((result) => isCurrent && setSkills(result))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [isTyping, conversationId]);

  // With no match the list is closed: the text can be a command of the agent itself.
  const items = isTyping && !isDismissed ? matchSkills(skills, term) : [];
  const active = items.length
    ? Math.min(focused.term === term ? focused.index : 0, items.length - 1)
    : -1;
  const setActive = (index: number) => setFocused({ term: term ?? '', index });

  /** Handles the list's keys; true when the key was for the list. */
  const handleKeyDown = (event: KeyboardEvent): boolean => {
    if (active < 0) return false;
    if (event.key === 'Escape') {
      setIsDismissed(true);
      return true;
    }
    // A complete name has nothing to pick, so Enter sends it.
    if (event.key === 'Enter' && items[active].name.toLowerCase() === term) {
      return false;
    }
    return handlePopupKey(event, {
      items,
      active,
      onActive: setActive,
      onSelect,
    });
  };

  return {
    isOpen: active >= 0,
    items,
    active,
    setActive,
    listboxId,
    // The option id that ComposerBoxPopup gives each item.
    activeId: active >= 0 ? `popup-item-${items[active].name}` : undefined,
    handleKeyDown,
  };
};

type SkillOption = { _id: string; skill: AgentSkill };

// The copy's default export is memo'd, which drops its item type, so the item type is given here.
const SkillListBox = ComposerBoxPopup as unknown as ComponentType<
  ComposerBoxPopupProps<SkillOption>
>;

type SkillPopupProps = {
  items: AgentSkill[];
  active: number;
  listboxId: string;
  onSelect: (skill: AgentSkill) => void;
  onHover: (index: number) => void;
};

/** The skills that match what follows `/`. */
export const SkillPopup = ({
  items,
  active,
  listboxId,
  onSelect,
  onHover,
}: SkillPopupProps) => {
  const { t } = useTranslation();
  // ComposerBoxPopup compares the focused item by identity, so each option is built once per render.
  const options = items.map((skill) => ({ skill, _id: skill.name }));

  return (
    // The text box keeps the focus, so typing goes on.
    <Box onMouseDown={(event) => event.preventDefault()}>
      <SkillListBox
        title={t('agent.skills.title')}
        listboxId={listboxId}
        items={[
          {
            isSuccess: true,
            isLoading: false,
            fetchStatus: 'idle',
            data: options,
          },
        ]}
        focused={options[active]}
        focusVisible
        select={({ skill }) => onSelect(skill)}
        hover={(option) => onHover(options.indexOf(option))}
        renderItem={({ item: { skill } }) => (
          <ItemContent>
            <ItemTitle>
              /{skill.name}
              {(skill.recent || skill.agent) && (
                <ItemDescription inline>
                  {[
                    skill.recent && t('agent.skills.recent'),
                    skill.agent && AGENT_PROVIDER_NAMES[skill.agent],
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </ItemDescription>
              )}
            </ItemTitle>
            {skill.description && (
              <ItemDescription>{skill.description}</ItemDescription>
            )}
          </ItemContent>
        )}
      />
    </Box>
  );
};
