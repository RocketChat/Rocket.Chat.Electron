import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { BUILT_IN_SKILLS } from './builtInSkills';
import {
  parseSkillFile,
  readSkills,
  recentFirst,
  skillOf,
  textWithSkill,
  withRecent,
  writeSkill,
} from './skills';

jest.mock('i18next', () => ({ t: (key: string) => key }));

let folder: string;

const putSkillFile = async (name: string, text: string) => {
  await fs.mkdir(path.join(folder, name), { recursive: true });
  await fs.writeFile(path.join(folder, name, 'SKILL.md'), text);
};

beforeEach(async () => {
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-skills-'));
});

afterEach(() => fs.rm(folder, { recursive: true, force: true }));

describe('parseSkillFile', () => {
  it('reads the description of the header and the text after it', () => {
    expect(
      parseSkillFile(
        '---\nname: triage\ndescription: "Sort the bugs: new ones first"\n---\n\n# Triage\nRead it.\n'
      )
    ).toEqual({
      description: 'Sort the bugs: new ones first',
      instructions: '# Triage\nRead it.',
    });
  });

  it('joins a description of many lines, also with Windows line ends', () => {
    expect(
      parseSkillFile(
        '---\r\ndescription: >-\r\n  Sort the bugs\r\n  of today.\r\nlicense: MIT\r\n---\r\nRead it.'
      )
    ).toEqual({
      description: 'Sort the bugs of today.',
      instructions: 'Read it.',
    });
  });

  it('takes a file with no header as instructions only', () => {
    expect(parseSkillFile('Read it.\n---\nThen answer.')).toEqual({
      description: '',
      instructions: 'Read it.\n---\nThen answer.',
    });
  });
});

describe('readSkills', () => {
  it('gives the skills of the app when the user has no folder', async () => {
    const skills = await readSkills(path.join(folder, 'missing'));
    expect(skills.map(({ name }) => name)).toEqual([
      'daily-priorities',
      'distill-to-skill',
      'follow-ups',
      'how-i-work',
      'incident-review',
      'weekly-update',
    ]);
  });

  it('lets a skill of the user take the place of an app skill', async () => {
    await putSkillFile('weekly-update', 'Mine.');
    await putSkillFile('triage', 'Sort.');

    const skills = await readSkills(folder);

    expect(skills).toHaveLength(BUILT_IN_SKILLS.length + 1);
    expect(skills.find(({ name }) => name === 'weekly-update')).toEqual({
      name: 'weekly-update',
      description: '',
      instructions: 'Mine.',
    });
  });

  it('leaves out what is not a usable skill, and says why', async () => {
    await putSkillFile('too-long', 'x'.repeat(40_001));
    await putSkillFile('empty', '---\ndescription: Nothing\n---\n');
    await putSkillFile('bad name', 'Read it.');
    await fs.mkdir(path.join(folder, 'no-file'));
    await fs.writeFile(path.join(folder, '.DS_Store'), '');
    const onSkipped = jest.fn();

    const skills = await readSkills(folder, onSkipped);

    expect(skills).toHaveLength(BUILT_IN_SKILLS.length);
    expect(onSkipped.mock.calls.map(([name]) => name).sort()).toEqual([
      'empty',
      'no-file',
      'too-long',
    ]);
  });
});

describe('writeSkill', () => {
  const skill = {
    name: 'no-spam',
    description: 'Finds "cheap watches": all of them',
    instructions: 'Find spam.\n---\nThen stop.',
  };

  it('saves a skill that the user can run by its name', async () => {
    const skills = path.join(folder, 'new', 'skills');
    await expect(writeSkill(skills, skill, [])).resolves.toBe(true);
    await expect(skillOf('/no-spam now', skills)).resolves.toEqual({
      ...skill,
      description: "Finds 'cheap watches': all of them",
    });
  });

  it('never takes the place of a skill, a command or a file of the user', async () => {
    await putSkillFile('No-Spam', 'Mine.');
    await putSkillFile('broken', '');
    await expect(writeSkill(folder, skill, [])).resolves.toBe(false);
    for (const name of ['broken', 'weekly-update', 'compact']) {
      // eslint-disable-next-line no-await-in-loop -- one name after the other
      const isSaved = await writeSkill(folder, { ...skill, name }, ['Compact']);
      expect([name, isSaved]).toEqual([name, false]);
    }
    await expect(
      fs.readFile(path.join(folder, 'No-Spam', 'SKILL.md'), 'utf8')
    ).resolves.toBe('Mine.');
  });
});

describe('skillOf', () => {
  it('finds the skill at the start of the message, also after a quote', async () => {
    await putSkillFile('triage', 'Sort.');

    expect((await skillOf('/triage', folder))?.instructions).toBe('Sort.');
    expect((await skillOf('/Triage for #bugs', folder))?.name).toBe('triage');
    expect((await skillOf('> it broke\n\n/triage', folder))?.name).toBe(
      'triage'
    );
  });

  it('finds nothing for another text, an unknown name or a path', async () => {
    await putSkillFile('triage', 'Sort.');

    expect(await skillOf('run /triage', folder)).toBeUndefined();
    expect(await skillOf('/compact', folder)).toBeUndefined();
    expect(await skillOf('/triage/SKILL.md', folder)).toBeUndefined();
    expect(await skillOf('/../triage', folder)).toBeUndefined();
  });
});

describe('textWithSkill', () => {
  const skill = { name: 'triage', instructions: 'Sort.' };

  it('puts the instructions first and keeps what the user added', () => {
    const text = textWithSkill('> it broke\n\n/triage for #bugs', skill);

    expect(text).toMatch(/^The user runs the skill "triage"/);
    expect(text).toContain('<skill>\nSort.\n</skill>');
    expect(text).toContain('> it broke\n\n for #bugs');
    expect(text).not.toContain('/triage');
  });

  it('adds nothing when the user wrote only the name', () => {
    expect(textWithSkill('/triage', skill)).not.toContain('The user wrote');
  });
});

describe('recent skills', () => {
  const skills = ['a', 'b', 'c'].map((name) => ({ name, description: '' }));

  it('lists the last one first, once, and skips one that is gone', () => {
    const listed = recentFirst(skills, withRecent(['b', 'gone', 'c'], 'c'));

    expect(listed.map(({ name, recent }) => [name, recent])).toEqual([
      ['c', true],
      ['b', true],
      ['a', undefined],
    ]);
  });

  it('keeps only the last five', () => {
    expect(withRecent(['1', '2', '3', '4', '5'], '6')).toEqual([
      '6',
      '1',
      '2',
      '3',
      '4',
    ]);
  });
});
