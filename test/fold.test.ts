/**
 * The fold service against the CodeMirror 5 fold helper it was ported from (test/fixtures/cm5-pyret-fold.js), run on a small
 * stand-in for a CodeMirror 5 editor: on every line of every sample, the same range, or none.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { pyret, pyretFold } from "../src";

const require = createRequire(import.meta.url);
const CM5 = require("codemirror/addon/runmode/runmode.node.js");
const Pos = (line: number, ch: number) => ({ line, ch });
let helper: (cm: any, start: { line: number; ch: number }) => any;
(globalThis as any).CodeMirror = Object.assign(CM5, {
  Pos,
  registerHelper: (_: string, __: string, fn: typeof helper) => (helper = fn),
});
(0, eval)(readFileSync(new URL("./fixtures/cm5-pyret.js", import.meta.url), "utf8"));
(0, eval)(readFileSync(new URL("./fixtures/cm5-pyret-fold.js", import.meta.url), "utf8"));

/** what the helper asks of an editor: the lines and their tokens, each with the state after it */
function fakeEditor(text: string) {
  const mode = CM5.getMode({ indentUnit: 2, tabSize: 2 }, "pyret");
  const lines = text.split("\n");
  const state = mode.startState();
  const tokens = lines.map((line: string) => {
    const out: any[] = [];
    if (line === "") {
      mode.blankLine(state);
      return out;
    }
    const stream = new CM5.StringStream(line, 2);
    while (!stream.eol()) {
      const start = stream.pos;
      const type = mode.token(stream, state) || null;
      out.push({
        start,
        end: stream.pos,
        string: line.slice(start, stream.pos),
        type,
        state: mode.copyState(state),
      });
    }
    return out;
  });
  return {
    firstLine: () => 0,
    lastLine: () => lines.length - 1,
    getLineTokens: (n: number) => tokens[n],
  };
}

const dir = new URL("./samples/", import.meta.url);
const samples = readdirSync(dir)
  .filter((f: string) => f.endsWith(".arr"))
  .map((f: string) => [f, readFileSync(new URL(f, dir), "utf8")] as const);

describe("folds as the CodeMirror 5 mode does", () => {
  for (const [name, text] of samples) {
    it(name, () => {
      const cm = fakeEditor(text);
      const state = EditorState.create({ doc: text, extensions: [pyret()] });
      const starts = [0];
      for (const l of text.split("\n")) starts.push(starts[starts.length - 1] + l.length + 1);
      let folded = 0;
      for (let n = 0; n < state.doc.lines; n++) {
        const old = helper(cm, Pos(n, 0));
        const line = state.doc.line(n + 1);
        const mine = pyretFold(state, line.from, line.to);
        // (an empty range, as in `[list: ]` on one line, is no fold in CodeMirror 6)
        const want = old && !(old.from.line === old.to.line && old.from.ch === old.to.ch)
          ? { from: starts[old.from.line] + old.from.ch, to: starts[old.to.line] + old.to.ch }
          : null;
        if (want) folded++;
        expect({ line: n + 1, fold: mine }).toEqual({ line: n + 1, fold: want });
      }
      expect(folded).toBeGreaterThan(0);
    });
  }

  it("folds a function from its name to its `end`", () => {
    const doc = "fun f(x):\n  x\nend\n";
    const s = EditorState.create({ doc, extensions: [pyret()] });
    const r = pyretFold(s, 0, 9)!;
    expect(doc.slice(r.to)).toBe("end\n");
  });
});
