# @bootstrapworld/codemirror-lang-pyret

[Pyret](https://pyret.org) for [CodeMirror 6](https://codemirror.net/): syntax highlighting and indentation, in the colors of
[pyret.bootstrapworld.org](https://pyret.bootstrapworld.org). No blocks and no dependency beyond CodeMirror itself.

```ts
import { EditorView, basicSetup } from "codemirror";
import { pyret } from "@bootstrapworld/codemirror-lang-pyret";

new EditorView({
  doc: "fun double(n):\n  n * 2\nend\n",
  extensions: [basicSetup, pyret()],
  parent: document.body,
});
```

`pyret()` is a `LanguageSupport`: the language (tokens, indentation, `#` and `#| |#` comments, bracket closing) and, by default, the
site's colors. `pyret({ highlight: false })` leaves out the colors, so a theme of your own (or the standard `@lezer/highlight`
tags, which the tokens carry) decides them.

## It is the mode the site runs

This is a port of the CodeMirror 5 mode that ships with Pyret (`pyret-lang/codemirror-mode/mode/pyret.js`), which code.pyret.org
and pyret.bootstrapworld.org use. It tokenizes and indents the same way, character for character and line for line.
`test/parity.test.ts` runs that mode (a copy is in `test/fixtures`) and this one over real programs and compares the style of every
character and the indentation of every line.

| style of the CM5 mode | tag | color |
| --- | --- | --- |
| `keyword` | `keyword` | black, bold |
| `comment` | `comment` | `#cd7054` |
| `boolean` | `bool` | darkred |
| `builtin` (`:` `(` `,` `...`) | `punctuation` | `#555` |
| `function-name` | `function(variableName)` | `#374049` |
| `type` | `typeName` | `#374049` |
| `variable` | `variableName` | `#4d5966` |
| `number` | `number` | navy |
| `roughnum`, `roughnum-start` | `pyretTags.roughnum`, `.roughnumStart` | blue (the `~` tilted, as on the site) |
| `bad-number` | `pyretTags.badNumber` | red, bold |
| `string` | `string` | forestgreen |
| `unterminated-string` | `pyretTags.unterminatedString` | red, bold |

The colors are the site's `default` theme; the other themes (dark, high contrast...) are not included.

## Folding

`pyret()` includes a fold service, ported from the CM5 mode's fold helper (`pyret-fold.js`): a line that opens a block (`fun`, `if`,
`data`, `check`, `[`, `{`...) folds from its opening keyword to the `end` (or `]`, `}`) that closes it; parentheses do not fold.
Add CodeMirror's own `foldGutter()` and `keymap.of(foldKeymap)` to show it. `pyret({ fold: false })` leaves it out.
`test/fold.test.ts` runs the original helper and this one on every line of the sample programs and compares the ranges.

## Keyword matching

`matchKeywords()` marks the keyword at the cursor and the ones it goes with, as the site's editor does: put the cursor on or next to
`fun`, `if`, `else`, `end`... and the keyword, its `else`/`where` sub-keywords and the `end` that closes it are marked together, with
the region between them tinted. A keyword that does not belong (an `else` after an `else`, an unclosed block) is marked in red.
Add it beside `bracketMatching()`:

```ts
extensions: [basicSetup, pyret(), matchKeywords()]
```

The classes are `cm-matchingKeyword` (with `cm-keyword-open` / `cm-keyword-close`), `cm-matchingKeyword-region` and
`cm-nonmatchingKeyword`; a default look (the site's) comes with it. The match is looked for in the lines on screen only, as in the
CM5 editor. `findMatchingKeyword(state, pos)` gives the match itself. `test/match.test.ts` runs the CM5 addon's matcher and this one
at the delimiters of the sample programs, and at every position of programs with mistakes in them, and compares the matches.

## Not included

- The site's other themes.
- The CM5 addon's cursor commands (`goForwardSexp`, `toMatchingKeyword`...): the matching and the folding are ported, not these.
- A parse tree: the language is a stream parser, as the CM5 mode was. For a Lezer tree of Pyret, and for blocks, see
  [`@bootstrapworld/cmb6-pyret`](https://github.com/bootstrapworld/codemirror-blocks/tree/master/packages/cmb6-pyret).

## Development

```bash
npm install
npm test         # unit tests and the parity test
npm run build    # dist/: ESM, CJS, types
```

Apache-2.0, as Pyret's mode is.
