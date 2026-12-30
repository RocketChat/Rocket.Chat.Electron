const fs = require('fs');
const path = require('path');

const brand = require('./brand');

// The build replaces every match. Without the "g" flag, each search starts at 0.
const OUR_NAME = new RegExp(brand.OUR_NAME.source);
// Windows programs hold their texts in UTF-16.
const OUR_NAME_IN_UTF16 = new RegExp(
  [...'Rocket.Chat'].join('\0').replace('.', '\\.')
);
const OUR_NAME_IN_PATH = /Rocket\.?Chat/;
// A package and an icon font keep the name of their author.
const THIRD_PARTY = /(^|\/)(node_modules|font)(\/|$)/;

const findInText = (data) => {
  const text = data.toString('latin1');
  const match = OUR_NAME.exec(text) ?? OUR_NAME_IN_UTF16.exec(text);
  return (
    match &&
    text
      .slice(Math.max(0, match.index - 60), match.index + 60)
      .replace(/\0/g, '')
      .replace(/[^\x20-\x7e]+/g, ' ')
  );
};

// Gives each file of an app.asar. The archive starts with a JSON index.
const readArchive = function* (file) {
  const data = fs.readFileSync(file);
  const start = 8 + data.readUInt32LE(4);
  const index = data.toString('utf8', 16, 16 + data.readUInt32LE(12));
  const walk = function* ({ files }, dir) {
    for (const [name, entry] of Object.entries(files)) {
      const entryPath = `${dir}${name}`;
      if (entry.files) {
        yield* walk(entry, `${entryPath}/`);
      } else if (entry.offset !== undefined) {
        const offset = start + Number(entry.offset);
        yield [entryPath, data.subarray(offset, offset + entry.size)];
      }
    }
  };
  yield* walk(JSON.parse(index), '');
};

/** Lists the files of a packed app that show our name, with the text. */
exports.findOurName = (appOutDir) => {
  const found = [];
  const check = (name, readData) => {
    if (THIRD_PARTY.test(name)) return;
    if (OUR_NAME_IN_PATH.test(name)) found.push(`${name} (file name)`);
    const text = findInText(readData());
    if (text) found.push(`${name}: ${text}`);
  };

  for (const entry of fs.readdirSync(appOutDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(appOutDir, file).split(path.sep).join('/');
    if (entry.name.endsWith('.asar')) {
      for (const [inner, data] of readArchive(file)) {
        check(`${name}/${inner}`, () => data);
      }
    } else {
      check(name, () => fs.readFileSync(file));
    }
  }
  return found;
};
