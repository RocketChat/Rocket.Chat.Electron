import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import i18next from 'i18next';

import type { AgentSkill, AgentSkillDraft } from '../common';
import { BUILT_IN_SKILLS } from './builtInSkills';

export type Skill = AgentSkill & {
  /** What the agent gets in place of the name. */
  instructions: string;
};

const SKILL_FILE = 'SKILL.md';
const MAX_SKILL_BYTES = 40_000;
const SKILL_NAME = /^[a-z0-9][\w-]{0,63}$/i;
// The panel puts a quoted text before what the user wrote.
const SKILL_COMMAND = /^((?:>.*\n)*\s*)\/([a-z0-9][\w-]*)(?=\s|$)/i;
/** The command names that the composer can complete; a plugin's command has a colon. */
export const AGENT_COMMAND_NAME = /^\w[\w:.-]*$/;
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** The description of a skill file and its text without the header. */
export const parseSkillFile = (file: string) => {
  const text = file.replace(/^\uFEFF/, '');
  const header = FRONT_MATTER.exec(text);
  // A value in quotes, or one that goes on in indented lines, reads as one plain line.
  const value = header
    ? /^description:[ \t]*(?:[>|][+-]?)?((?:.*)(?:\r?\n[ \t]+.*)*)/m.exec(
        header[1]
      )?.[1]
    : undefined;
  return {
    description: (value ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(["'])(.*)\1$/, '$2'),
    instructions: text.slice(header?.[0].length ?? 0).trim(),
  };
};

const readSkill = async (
  folder: string,
  name: string,
  onSkipped: (name: string, reason: string) => void
): Promise<Skill[]> => {
  try {
    const file = path.join(folder, name, SKILL_FILE);
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_SKILL_BYTES) {
      throw new Error(
        `${SKILL_FILE} is not a file of at most ${MAX_SKILL_BYTES} bytes.`
      );
    }
    const { description, instructions } = parseSkillFile(
      await readFile(file, 'utf8')
    );
    if (!instructions) throw new Error(`${SKILL_FILE} has no instructions.`);
    return [{ name, description, instructions }];
  } catch (error) {
    onSkipped(name, error instanceof Error ? error.message : String(error));
    return [];
  }
};

/**
 * The skills of the app and those in the user's folder, by name. A skill of the user takes
 * the place of an app skill with the same name.
 */
export const readSkills = async (
  folder: string,
  onSkipped: (name: string, reason: string) => void = () => undefined,
  builtIns: readonly (typeof BUILT_IN_SKILLS)[number][] = BUILT_IN_SKILLS
): Promise<Skill[]> => {
  // Without the folder, the user has no skills of their own.
  const names = await readdir(folder).catch((): string[] => []);
  const own = (
    await Promise.all(
      names
        .filter((name) => SKILL_NAME.test(name))
        .map((name) => readSkill(folder, name, onSkipped))
    )
  ).flat();
  const taken = new Set(own.map(({ name }) => name.toLowerCase()));
  return [
    ...own,
    ...builtIns
      .filter(({ name }) => !taken.has(name))
      .map(({ descriptionKey, ...skill }) => ({
        ...skill,
        description: i18next.t(descriptionKey),
      })),
  ].sort((a, b) => a.name.localeCompare(b.name));
};

/** Saves a new skill in the user's folder. False when a skill or a command has its name. */
export const writeSkill = async (
  folder: string,
  { name, description, instructions }: AgentSkillDraft,
  commands: string[]
): Promise<boolean> => {
  const names = [
    ...commands,
    ...(await readSkills(folder)).map((skill) => skill.name),
  ];
  if (names.some((taken) => taken.toLowerCase() === name)) return false;
  await mkdir(path.join(folder, name), { recursive: true });
  // The reader of the header knows no escapes inside the quotes.
  const header = `---\nname: ${name}\ndescription: "${description.replace(/["\\]/g, "'")}"\n---`;
  try {
    await writeFile(
      path.join(folder, name, SKILL_FILE),
      `${header}\n\n${instructions}\n`,
      { flag: 'wx' }
    );
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
};

const MAX_RECENT = 5;

/** The names that the user ran last, with this one first. */
export const withRecent = (recent: string[], name: string) =>
  [name, ...recent.filter((other) => other !== name)].slice(0, MAX_RECENT);

/** The list with the names that the user ran last at its start, marked as recent. */
export const recentFirst = (
  skills: AgentSkill[],
  recent: string[]
): AgentSkill[] => {
  const used = recent.flatMap((name) =>
    skills.filter((skill) => skill.name === name)
  );
  return [
    ...used.map((skill) => ({ ...skill, recent: true })),
    ...skills.filter((skill) => !used.includes(skill)),
  ];
};

/** The skill that a message runs; undefined when it starts with no skill name. */
export const skillOf = async (
  text: string,
  folder: string,
  builtIns: readonly (typeof BUILT_IN_SKILLS)[number][] = BUILT_IN_SKILLS
): Promise<Skill | undefined> => {
  const name = SKILL_COMMAND.exec(text)?.[2].toLowerCase();
  if (!name) return undefined;
  return (await readSkills(folder, undefined, builtIns)).find(
    (skill) => skill.name.toLowerCase() === name
  );
};

/**
 * The message with the skill's instructions in place of its name. They go first: an agent
 * reads a message that starts with `/` as one of its own commands.
 */
export const textWithSkill = (
  text: string,
  { name, instructions }: Pick<Skill, 'name' | 'instructions'>
) => {
  const rest = text.replace(SKILL_COMMAND, '$1').trim();
  return [
    `The user runs the skill "${name}". Follow its instructions for this message:\n<skill>\n${instructions}\n</skill>`,
    rest && `The user wrote with it:\n${rest}`,
  ]
    .filter(Boolean)
    .join('\n\n');
};
