/**
 * Pyret for CodeMirror 6: syntax highlighting and indentation, in the colors of pyret.bootstrapworld.org. No blocks, nothing
 * beyond CodeMirror itself.
 *
 *     import { pyret } from "@bootstrapworld/codemirror-lang-pyret";
 *     new EditorView({ doc, extensions: [basicSetup, pyret()], parent });
 */
import {
  LanguageSupport,
  StreamLanguage,
  syntaxHighlighting,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { pyretHighlightStyle, pyretTokenTable } from "./highlight";
import { pyretParser } from "./mode";

export { pyretHighlightStyle, pyretTags, pyretTokenTable } from "./highlight";
export { pyretParser, type PyretState, type PyretStyle } from "./mode";

/** the language itself: its tokens, indentation and comment syntax */
export const pyretLanguage = StreamLanguage.define({
  ...pyretParser,
  tokenTable: pyretTokenTable,
});

export interface PyretOptions {
  /** color the code as pyret.bootstrapworld.org does (default); false: only tag it, for a theme of your own */
  highlight?: boolean;
}

/** Pyret: the language, and by default the site's colors */
export function pyret(options: PyretOptions = {}): LanguageSupport {
  const extensions: Extension[] =
    options.highlight === false ? [] : [syntaxHighlighting(pyretHighlightStyle)];
  return new LanguageSupport(pyretLanguage, extensions);
}
