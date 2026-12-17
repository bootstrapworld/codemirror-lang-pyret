/**
 * The port against the CodeMirror 5 mode it was made from (test/fixtures/cm5-pyret.js, a copy of pyret-lang's
 * codemirror-mode/mode/pyret.js): on every sample, the same style for every character, and the same indentation for every line.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { StringStream } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { pyretParser } from "../src/mode";

const require = createRequire(import.meta.url);
const CM5 = require("codemirror/addon/runmode/runmode.node.js");
(globalThis as any).CodeMirror = CM5;
// (the mode file is a script that defines itself on the global CodeMirror)
(0, eval)(readFileSync(new URL("./fixtures/cm5-pyret.js", import.meta.url), "utf8"));

const UNIT = 2;
const cm5 = CM5.getMode({ indentUnit: UNIT, tabSize: UNIT }, "pyret");

/** per line: the style of each character, and the indentation each mode wants for the line */
function run(
  text: string,
  mode: any,
  makeStream: (line: string) => any,
  indentOf: (state: any, line: string) => number
) {
  const state = mode.startState();
  const styles: (string | null)[][] = [];
  const indents: number[] = [];
  for (const line of text.split("\n")) {
    const row: (string | null)[] = [];
    // the indentation is asked for before the line is read, from the state at its start
    indents.push(indentOf(state, line));
    if (line === "") {
      mode.blankLine?.(state);
    } else {
      const stream = makeStream(line);
      while (!stream.eol()) {
        const from = stream.pos;
        const style = mode.token(stream, state);
        if (stream.pos === from) throw new Error("no progress in: " + line);
        for (let i = from; i < stream.pos; i++) row[i] = style || null;
      }
    }
    styles.push(row);
  }
  return { styles, indents };
}

const dir = new URL("./samples/", import.meta.url);
const samples = readdirSync(dir)
  .filter(f => f.endsWith(".arr"))
  .map(f => [f, readFileSync(new URL(f, dir), "utf8")] as const);

describe("matches the CodeMirror 5 mode", () => {
  for (const [name, text] of samples) {
    it(name, () => {
      const old = run(
        text,
        cm5,
        l => new CM5.StringStream(l, UNIT),
        (st, line) => {
          const after = line.replace(/^\s+/, "");
          return cm5.indent(st, after, line);
        }
      );
      const port = run(
        text,
        pyretParser,
        l => new StringStream(l, UNIT, UNIT),
        (st, line) => {
          const after = line.replace(/^\s+/, "");
          const have = /^\s*/.exec(line)![0].length;
          return pyretParser.indent!(st, after, {
            unit: UNIT,
            state: { tabSize: UNIT },
            pos: 0,
            lineIndent: () => have,
          } as any) as number;
        }
      );
      expect(port.styles).toEqual(old.styles);
      expect(port.indents).toEqual(old.indents);
    });
  }
});
