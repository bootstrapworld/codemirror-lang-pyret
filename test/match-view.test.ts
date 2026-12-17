// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { matchKeywords, pyret } from "../src";

const mount = (doc: string, cursor: number) => {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [pyret(), matchKeywords()],
    }),
  });
};
const marked = (v: EditorView, cls: string) =>
  Array.from(v.contentDOM.querySelectorAll("." + cls)).map((e) => e.textContent);

describe("matchKeywords()", () => {
  const doc = "fun f(x):\n  x\nend\n";
  it("marks `fun` and its `end` when the cursor is after the `end`", () => {
    const v = mount(doc, doc.indexOf("end") + 3);
    expect(marked(v, "cm-matchingKeyword")).toEqual(["fun", "end"]);
    expect(marked(v, "cm-keyword-open")).toEqual(["fun"]);
    expect(marked(v, "cm-keyword-close")).toEqual(["end"]);
    // (the region is one span for each line it covers)
    expect(marked(v, "cm-matchingKeyword-region").join("\n")).toBe("fun f(x):\n  x\nend");
  });

  it("follows the cursor and goes away when nothing is selected there", () => {
    const v = mount(doc, doc.indexOf("end") + 3);
    v.dispatch({ selection: { anchor: doc.indexOf("x\n") } });
    expect(marked(v, "cm-matchingKeyword")).toEqual([]);
    v.dispatch({ selection: { anchor: 1 } });
    expect(marked(v, "cm-matchingKeyword")).toEqual(["fun", "end"]);
  });

  it("marks nothing while a range is selected", () => {
    const v = mount(doc, 0);
    v.dispatch({ selection: { anchor: 0, head: 3 } });
    expect(marked(v, "cm-matchingKeyword")).toEqual([]);
  });

  it("marks a block that is not closed as unmatched", () => {
    const d = "if a: [list: 1\nend\n";
    const v = mount(d, d.indexOf("end") + 3);
    expect(marked(v, "cm-nonmatchingKeyword").length).toBeGreaterThan(0);
  });
});
