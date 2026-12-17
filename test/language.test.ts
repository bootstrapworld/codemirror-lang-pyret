import {
  ensureSyntaxTree,
  getIndentation,
  highlightingFor,
  indentRange,
} from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { highlightTree, classHighlighter } from "@lezer/highlight";
import { describe, expect, it } from "vitest";
import { pyret, pyretHighlightStyle, pyretTags } from "../src";

const state = (doc: string) =>
  EditorState.create({ doc, extensions: [pyret()] });

/** the tag classes over each stretch of `doc` */
function classes(doc: string) {
  const s = state(doc);
  const tree = ensureSyntaxTree(s, doc.length, 5000)!;
  const out: [string, string][] = [];
  highlightTree(tree, classHighlighter, (from, to, cls) =>
    out.push([doc.slice(from, to), cls])
  );
  return out;
}

describe("pyret()", () => {
  it("indents the body of a function and takes the `end` back out", () => {
    const doc = "fun f(x):\n  x + 1\nend\n";
    const s = state(doc);
    expect(getIndentation(s, doc.indexOf("  x"))).toBe(2);
    expect(getIndentation(s, doc.indexOf("end"))).toBe(0);
  });

  it("re-indents a whole program", () => {
    const doc = "fun f(x):\nif x > 0:\nx\nelse:\n0\nend\nend";
    const s = state(doc);
    const changes = indentRange(s, 0, doc.length);
    const out = s.update({ changes }).state.doc.toString();
    expect(out).toBe(
      "fun f(x):\n  if x > 0:\n    x\n  else:\n    0\n  end\nend"
    );
  });

  it("tags keywords, strings, numbers and comments", () => {
    const got = classes('fun f(x): x + 1 end # hi\n"s"');
    expect(got.find(([t]) => t === "fun")?.[1]).toContain("tok-keyword");
    expect(got.find(([t]) => t === "1")?.[1]).toContain("tok-number");
    expect(got.find(([t]) => t === "# hi")?.[1]).toContain("tok-comment");
    expect(got.find(([t]) => t === '"s"')?.[1]).toContain("tok-string");
  });

  it("has the colors of the site", () => {
    const css = (tag: any) =>
      pyretHighlightStyle.style([tag]) &&
      pyretHighlightStyle.module!.getRules();
    expect(css(pyretTags.keyword)).toMatch(/color: ?black/);
    expect(css(pyretTags.comment)).toMatch(/#cd7054/);
    expect(css(pyretTags.string)).toMatch(/forestgreen/);
    expect(css(pyretTags.badNumber)).toMatch(/color: ?red/);
  });

  it("is highlighted by default and not when asked", () => {
    const find = (o?: { highlight?: boolean }) =>
      highlightingFor(
        EditorState.create({ doc: "x", extensions: [pyret(o)] }),
        [pyretTags.keyword]
      );
    expect(find()).toBeTruthy();
    expect(find({ highlight: false })).toBeNull();
  });
});
