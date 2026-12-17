/**
 * The keyword matcher against the CodeMirror 5 one it was ported from (`CodeMirror.findMatchingKeyword` in test/fixtures/
 * cm5-pyret-fold.js): at the delimiters of every sample, and at points between, the same match, the same sub-keywords, and the same
 * answer when only some lines are looked at.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { findMatchingKeyword, pyret } from "../src";
import { tokensOf } from "../src/fold";

const require = createRequire(import.meta.url);
const CM5 = require("codemirror/addon/runmode/runmode.node.js");
const Pos = (line: number, ch: number) => ({ line, ch });
(globalThis as any).CodeMirror = Object.assign(CM5, {
  Pos,
  registerHelper: () => {},
});
(0, eval)(readFileSync(new URL("./fixtures/cm5-pyret.js", import.meta.url), "utf8"));
(0, eval)(readFileSync(new URL("./fixtures/cm5-pyret-fold.js", import.meta.url), "utf8"));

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
      out.push({ start, end: stream.pos, string: line.slice(start, stream.pos), type, state: mode.copyState(state) });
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

const region = (r: any, starts: number[]) =>
  r ? { from: starts[r.from.line] + r.from.ch, to: starts[r.to.line] + r.to.ch } : null;

describe("matches keywords as the CodeMirror 5 addon does", () => {
  for (const [name, text] of samples) {
    it(name, () => {
      const cm = fakeEditor(text);
      const state = EditorState.create({ doc: text, extensions: [pyret()] });
      const starts = [0];
      for (const l of text.split("\n")) starts.push(starts[starts.length - 1] + l.length + 1);
      // the points to try: the two ends and the middle of each delimiter token (every 3rd, to keep the run short), and some
      // others spread over the file
      const toks = tokensOf(state.doc, state.tabSize);
      const points = new Set<number>();
      toks.forEach((t, i) => {
        if (t.kind !== 0 && i % 3 === 0) {
          points.add(t.from);
          points.add(t.from + 1);
          points.add(t.to);
        }
      });
      for (let p = 0; p < text.length; p += 211) points.add(p);
      let matched = 0;
      const lastLine = state.doc.lines;
      for (const pos of points) {
        const line = state.doc.lineAt(pos);
        for (const lines of [undefined, { from: Math.max(0, line.number - 1 - 15), to: line.number - 1 + 15 }]) {
          let old: any;
          try {
            old = (CM5 as any).findMatchingKeyword(cm, Pos(line.number - 1, pos - line.from), lines && { from: lines.from, to: Math.min(lines.to, lastLine) });
          } catch {
            continue; // (the CodeMirror 5 matcher throws on a few starts it cannot handle)
          }
          const want = old && {
            open: region(old.open, starts),
            close: region(old.close, starts),
            at: old.at,
            matches: old.matches,
            extra: old.extra.map((r: any) => region(r, starts)),
            extraBad: old.extraBad.map((r: any) => region(r, starts)),
          };
          if (want) matched++;
          const mine = findMatchingKeyword(state, pos, lines && { from: lines.from, to: Math.min(lines.to, lastLine) });
          expect({ pos, lines, match: mine }).toEqual({ pos, lines, match: want ?? null });
        }
      }
      expect(matched).toBeGreaterThan(0);
    });
  }

  // programs with the mistakes that the matcher has rules for, at every position
  const broken = [
    "if a: 1 else: 2 else if b: 3 end\n",
    "if a: 1 else if b: 2 else: 3 else: 4 end\n",
    "else: 1 end\n",
    "fun f(x):\n  x\nwhere:\n  f(1) is 1\nend\n",
    "fun f(x): x where: f(1) is 1 where: f(2) is 2 end\n",
    "data D:\n  | a\n  | b(x) with:\n    method m(self): 1 end\nsharing:\n  method n(self): 2 end\nwhere:\n  a is a\nend\n",
    "[list: 1, 2\nend\n",
    "fun f(x): x\n",
    "cases(D) d:\n  | a => 1\n  | else => 2\nend\n",
    "ask:\n  | a then: 1\n  | otherwise: 2\nend\n",
    "for each(x from l): x end\nblock:\n  1\nend\nprovide: * end\nimport x as y\n",
    "if a: if b: 1 else: 2 end else: 3 end\n",
    "table: a, b\n  row: 1, 2\n  row: 3, 4\nend\n",
  ];
  for (const doc of broken)
    it(`${JSON.stringify(doc.slice(0, 40))} at every position`, () => {
      const cm = fakeEditor(doc);
      const state = EditorState.create({ doc, extensions: [pyret()] });
      const starts = [0];
      for (const l of doc.split("\n")) starts.push(starts[starts.length - 1] + l.length + 1);
      for (let pos = 0; pos <= doc.length; pos++) {
        const line = state.doc.lineAt(pos);
        let old: any;
        try {
          old = (CM5 as any).findMatchingKeyword(cm, Pos(line.number - 1, pos - line.from));
        } catch {
          continue;
        }
        const want = old && {
          open: region(old.open, starts),
          close: region(old.close, starts),
          at: old.at,
          matches: old.matches,
          extra: old.extra.map((r: any) => region(r, starts)),
          extraBad: old.extraBad.map((r: any) => region(r, starts)),
        };
        expect({ pos, match: findMatchingKeyword(state, pos) }).toEqual({ pos, match: want ?? null });
      }
    });

  it("marks `fun` and its `end` together", () => {
    const doc = "fun f(x):\n  x\nend\n";
    const s = EditorState.create({ doc, extensions: [pyret()] });
    const m = findMatchingKeyword(s, doc.indexOf("end") + 3)!;
    expect(m.matches).toBe(true);
    expect(doc.slice(m.open!.from, m.open!.to)).toBe("fun");
    expect(doc.slice(m.close!.from, m.close!.to)).toBe("end");
  });

  it("matches `else` with its `if`, and marks the `else` between them", () => {
    const doc = "if a: 1 else if b: 2 else: 3 end\n";
    const s = EditorState.create({ doc, extensions: [pyret()] });
    const m = findMatchingKeyword(s, 0)!;
    expect(doc.slice(m.close!.from, m.close!.to)).toBe("end");
    expect(m.extra.map((r) => doc.slice(r.from, r.to))).toEqual(["else if", "else:"]);
  });
});
