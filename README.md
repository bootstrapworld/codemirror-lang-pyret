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

## Not included

- Folding (the CM5 mode has a fold addon, `pyret-fold.js`).
- The site's other themes.
- A parse tree: the language is a stream parser, as the CM5 mode was. For a Lezer tree of Pyret, and for blocks, see
  [`@bootstrapworld/cmb6-pyret`](https://github.com/bootstrapworld/codemirror-blocks/tree/master/packages/cmb6-pyret).

## Development

```bash
npm install
npm test         # unit tests and the parity test
npm run build    # dist/: ESM, CJS, types
```

Apache-2.0, as Pyret's mode is.
