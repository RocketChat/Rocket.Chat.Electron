#!/bin/bash
# Report i18n key parity against en.i18n.json after editing a locale file

INPUT=$(cat)
FILE_PATH=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty' 2>/dev/null)

if [ -z "$FILE_PATH" ]; then
  exit 0
fi

[[ "$FILE_PATH" == */src/i18n/*.i18n.json ]] || exit 0

# Act on any checkout of this repo, linked worktrees included, and on no other
# repo that a subagent edits.
I18N_DIR=$(dirname "$FILE_PATH")
FILE_REPO=$(git -C "$I18N_DIR" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
PROJECT_REPO=$(git -C "${CLAUDE_PROJECT_DIR:-.}" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
if [ -z "$FILE_REPO" ] || [ "$FILE_REPO" != "$PROJECT_REPO" ]; then
  exit 0
fi

EN_FILE="$I18N_DIR/en.i18n.json"

[ -f "$EN_FILE" ] || exit 0

# shellcheck disable=SC2016 # the node script uses template literals
REPORT=$(node -e '
const fs = require("fs");
const path = require("path");

function flatten(obj, prefix = "") {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flatten(v, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

function loadFlat(file) {
  try {
    return flatten(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (e) {
    return null;
  }
}

const i18nDir = process.argv[1];
const enFile = process.argv[2];
const editedFile = process.argv[3];
const editedBasename = path.basename(editedFile);

const enFlat = loadFlat(enFile);
if (!enFlat) process.exit(0);
const enKeys = Object.keys(enFlat);

const localeFiles = fs
  .readdirSync(i18nDir)
  .filter((f) => f.endsWith(".i18n.json") && f !== "en.i18n.json");

if (editedBasename === "en.i18n.json") {
  const results = [];
  const missingEverywhere = new Set(enKeys);

  for (const f of localeFiles) {
    const flat = loadFlat(path.join(i18nDir, f));
    if (!flat) continue;
    const missing = enKeys.filter((k) => !(k in flat));
    results.push({ locale: f, missingCount: missing.length });
    const present = new Set(Object.keys(flat));
    for (const k of Array.from(missingEverywhere)) {
      if (present.has(k)) missingEverywhere.delete(k);
    }
  }

  results.sort((a, b) => b.missingCount - a.missingCount);
  const top5 = results.slice(0, 5);

  console.log(`i18n parity vs en.i18n.json (${results.length} other locales):`);
  for (const r of top5) {
    console.log(`  ${r.locale}: ${r.missingCount} missing`);
  }

  const newKeys = Array.from(missingEverywhere).slice(0, 10);
  if (newKeys.length > 0) {
    console.log(`Keys new in en, missing from ALL locales (needs translation), showing up to 10:`);
    for (const k of newKeys) {
      console.log(`  - ${k}`);
    }
  } else {
    console.log("No keys missing from every other locale.");
  }
} else {
  const flat = loadFlat(editedFile);
  if (!flat) process.exit(0);
  const localeKeys = Object.keys(flat);
  const enSet = new Set(enKeys);
  const missing = enKeys.filter((k) => !(k in flat));

  // English has only one and other. A language can need more forms, and a
  // missing form shows the English text (pt-BR needs many).
  const locale = editedBasename.replace(".i18n.json", "");
  const { pluralCategories } = new Intl.PluralRules(locale).resolvedOptions();
  const bases = new Set(
    localeKeys
      .map((k) => /^(.+)_(zero|one|two|few|many|other)$/.exec(k))
      .filter((m) => m && `${m[1]}_other` in enFlat)
      .map((m) => m[1])
  );
  const pluralForms = new Set(
    [...bases].flatMap((b) => pluralCategories.map((c) => `${b}_${c}`))
  );
  const stale = localeKeys.filter((k) => !enSet.has(k) && !pluralForms.has(k));

  console.log(`i18n parity for ${editedBasename} vs en.i18n.json:`);
  console.log(`  missing vs en: ${missing.length}`);
  console.log(`  stale (present here, absent from en): ${stale.length}`);
  if (stale.length > 0) {
    console.log("  stale keys (up to 10):");
    for (const k of stale.slice(0, 10)) {
      console.log(`    - ${k}`);
    }
  }

  // An empty value counts as missing, as in yarn i18n:check-coverage.
  const gaps = [...pluralForms].filter((k) => !String(flat[k] ?? "").trim());
  console.log(`  missing plural forms: ${gaps.length}`);
  for (const k of gaps.slice(0, 10)) {
    console.log(`    - ${k}`);
  }
}
' "$I18N_DIR" "$EN_FILE" "$FILE_PATH" 2>/dev/null)

# The model does not see plain stdout from a PostToolUse hook that exits 0.
if [ -n "$REPORT" ]; then
  jq -n --arg report "$REPORT" \
    '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $report}}'
fi

exit 0
