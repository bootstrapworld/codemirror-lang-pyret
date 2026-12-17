import { HighlightStyle } from "@codemirror/language";
import { Tag, tags as t } from "@lezer/highlight";

/**
 * One tag for each style of the CodeMirror 5 mode. Where a standard tag fits it is the parent, so a theme that colors `number`
 * or `string` colors these too.
 */
export const pyretTags = {
  comment: t.comment,
  boolean: t.bool,
  /** punctuation and operators: `:`, `(`, `,`, `...` */
  builtin: t.punctuation,
  functionName: t.function(t.variableName),
  variable: t.variableName,
  keyword: t.keyword,
  number: t.number,
  /** the `~` and digits of a rough number */
  roughnum: Tag.define(t.number),
  roughnumStart: Tag.define(t.number),
  badNumber: Tag.define(t.number),
  string: t.string,
  unterminatedString: Tag.define(t.string),
  type: t.typeName,
};

/** the style name the tokenizer gives out -> its tag */
export const pyretTokenTable = {
  comment: pyretTags.comment,
  boolean: pyretTags.boolean,
  builtin: pyretTags.builtin,
  "function-name": pyretTags.functionName,
  variable: pyretTags.variable,
  keyword: pyretTags.keyword,
  number: pyretTags.number,
  roughnum: pyretTags.roughnum,
  "roughnum-start": pyretTags.roughnumStart,
  "bad-number": pyretTags.badNumber,
  string: pyretTags.string,
  "unterminated-string": pyretTags.unterminatedString,
  type: pyretTags.type,
};

/** the colors of the `default` theme of pyret.bootstrapworld.org (`src/web/css/themes/default.css`) */
export const pyretHighlightStyle = HighlightStyle.define([
  { tag: pyretTags.keyword, color: "black", fontWeight: "bold" },
  { tag: pyretTags.comment, color: "#cd7054" },
  { tag: pyretTags.boolean, color: "darkred" },
  { tag: pyretTags.builtin, color: "#555" },
  { tag: pyretTags.functionName, color: "#374049" },
  { tag: pyretTags.type, color: "#374049" },
  { tag: pyretTags.variable, color: "#4d5966" },
  { tag: pyretTags.number, color: "navy" },
  { tag: pyretTags.roughnum, color: "blue" },
  {
    // the `~` of `~3.5` is drawn tilted and larger, as on the site
    tag: pyretTags.roughnumStart,
    color: "blue",
    display: "inline-block",
    transform: "rotate(-15deg) scale(1.5)",
    marginRight: "0.125em",
  },
  { tag: pyretTags.badNumber, color: "red", fontWeight: "bold" },
  { tag: pyretTags.string, color: "forestgreen" },
  { tag: pyretTags.unterminatedString, color: "red", fontWeight: "bold" },
]);
