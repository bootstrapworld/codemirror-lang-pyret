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
  foldService,
  syntaxHighlighting,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { pyretHighlightStyle, pyretTokenTable } from "./highlight";
import { pyretFold } from "./fold";
import { pyretParser } from "./mode";

export { pyretHighlightStyle, pyretTags, pyretTokenTable } from "./highlight";
export { pyretFold } from "./fold";
export {
  findMatchingKeyword,
  matchKeywords,
  type KeywordMatch,
} from "./match";
export { pyretParser, type PyretState, type PyretStyle } from "./mode";

/** the language itself: its tokens, indentation and comment syntax */
export const pyretLanguage = StreamLanguage.define({
  ...pyretParser,
  tokenTable: pyretTokenTable,
});

export interface PyretOptions {
  /** color the code as pyret.bootstrapworld.org does (default); false: only tag it, for a theme of your own */
  highlight?: boolean;
  /** let a block be folded, from its opening keyword to the `end` (default); false: no fold service. The fold gutter and keys are CodeMirror's: `foldGutter()`, `foldKeymap` */
  fold?: boolean;
}

/** Pyret: the language, and by default the site's colors */
export function pyret(options: PyretOptions = {}): LanguageSupport {
  const extensions: Extension[] = [];
  if (options.highlight !== false)
    extensions.push(syntaxHighlighting(pyretHighlightStyle));
  if (options.fold !== false) extensions.push(foldService.of(pyretFold));
  return new LanguageSupport(pyretLanguage, extensions);
}
