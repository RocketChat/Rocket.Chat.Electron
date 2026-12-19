import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

// shortcut: the languages an agent shows most; code in another language shows as plain text. Register more here when one shows often.
const LANGUAGES = {
  bash,
  css,
  diff,
  go,
  java,
  javascript,
  json,
  markdown,
  python,
  shell,
  sql,
  typescript,
  xml,
  yaml,
};
for (const [name, language] of Object.entries(LANGUAGES))
  hljs.registerLanguage(name, language);

/** The code as highlighted, escaped HTML; null for a language the view does not color. */
export const highlightCode = (
  code: string,
  language: string | undefined
): string | null =>
  language && hljs.getLanguage(language)
    ? hljs.highlight(code, { language, ignoreIllegals: true }).value
    : null;

/** A tool input as highlighted HTML when it is JSON; null for other text. */
export const highlightToolInput = (input: string): string | null => {
  try {
    JSON.parse(input);
  } catch {
    return null;
  }
  return highlightCode(input, 'json');
};

/**
 * The workspace's code colors (core's code block styles, the Tomorrow Night
 * palette), on the dark background it uses in both themes. Each rule applies
 * inside an element with the `hljs` class.
 */
export const CODE_COLORS = `
  .hljs,
  pre:has(> .hljs) {
    background-color: #1d1f21;
    color: #c5c8c6;
  }

  .hljs ::selection,
  .hljs::selection {
    background-color: #373b41;
  }

  .hljs .hljs-name,
  .hljs .hljs-title {
    color: #f0c674;
  }

  .hljs .hljs-comment,
  .hljs .hljs-meta {
    color: #707880;
  }

  .hljs .hljs-deletion,
  .hljs .hljs-link,
  .hljs .hljs-literal,
  .hljs .hljs-number,
  .hljs .hljs-symbol {
    color: #c66;
  }

  .hljs .hljs-addition,
  .hljs .hljs-doctag,
  .hljs .hljs-regexp,
  .hljs .hljs-selector-attr,
  .hljs .hljs-selector-pseudo,
  .hljs .hljs-string {
    color: #b5bd68;
  }

  .hljs .hljs-attribute,
  .hljs .hljs-code,
  .hljs .hljs-selector-id {
    color: #b294bb;
  }

  .hljs .hljs-bullet,
  .hljs .hljs-keyword,
  .hljs .hljs-selector-tag,
  .hljs .hljs-tag {
    color: #81a2be;
  }

  .hljs .hljs-subst,
  .hljs .hljs-template-tag,
  .hljs .hljs-template-variable,
  .hljs .hljs-variable {
    color: #8abeb7;
  }

  .hljs .hljs-built_in,
  .hljs .hljs-quote,
  .hljs .hljs-section,
  .hljs .hljs-selector-class,
  .hljs .hljs-type {
    color: #de935f;
  }

  .hljs .hljs-emphasis {
    font-style: italic;
  }

  .hljs .hljs-strong {
    font-weight: 700;
  }
`;
