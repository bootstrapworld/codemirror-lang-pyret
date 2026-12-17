/**
 * Keyword matching, ported from the CodeMirror 5 addon `matchkw.js` and the matcher of `pyret-fold.js`: with the cursor on or next to
 * a block keyword (`fun`, `if`, `else`, `end`...), the keyword, the ones that belong to it (`else`, `where`...) and the one that closes
 * it are marked together.
 *
 * `findMatchingKeyword` is the matcher, over the tokens that `fold.ts` reads; `matchKeywords()` is the extension that marks the match.
 * The matcher keeps the CodeMirror 5 one's rules, quirks included, so that the same cursor marks the same words.
 */
import type { EditorState, Extension, Range } from "@codemirror/state";
import { RangeSet } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { type Delim, isDelim, tokensOf } from "./fold";
import {
  DELIM_CLOSE_CONTD,
  DELIM_CLOSING,
  DELIM_FOLD_OPEN_CONTD,
  DELIM_NONE,
  DELIM_OPENING,
  DELIM_OPEN_CONTD,
  DELIM_SUBKEYWORD,
  DELIM_SUB_CONTD,
  OPENING_COLON,
  OPENING_NOCOLON,
} from "./mode";

export interface Region {
  from: number;
  to: number;
}

/** what the keyword at the cursor goes with */
export interface KeywordMatch {
  /** the opening keyword; null: none was found (a closing keyword that closes nothing) */
  open: Region | null;
  /** the closing keyword; null: none was found, in the lines looked at */
  close: Region | null;
  /** which of them the cursor is at */
  at: "open" | "close";
  /** whether the two belong together (an `end` after `[` does not) */
  matches: boolean;
  /** the sub-keywords between them that belong (`else`, `where`...) */
  extra: Region[];
  /** the ones that do not (an `else if` after the `else`) */
  extraBad: Region[];
}

// ─── what keywords go with which ─────────────────────────────────────────────────────────────────────

/** the sub-keywords each keyword can have */
const SUBKEYWORDS: Record<string, string[]> = {
  if: ["block", "else if", "else"],
  when: ["block"],
  fun: ["block", "where"],
  method: ["block", "where"],
  lam: ["block"],
  for: ["block", "do"],
  let: ["block"],
  letrec: ["block"],
  "type-let": ["block"],
  cases: ["block"],
  ask: ["block", "then", "otherwise"],
  data: ["sharing", "where"],
  table: ["row"],
  "load-table": ["sanitize", "source"],
  import: ["from", "as"],
  provide: ["from"],
  include: ["from"],
};
/** the sub-keywords that no other follows */
const LAST_SUBKEYWORDS: Record<string, string> = { if: "else" };
/** the keywords that close something other than with `end` */
const SPECIAL: { start: string; ends: string[] }[] = [
  { start: "(", ends: [")"] },
  { start: "[", ends: ["]"] },
  { start: "{", ends: ["}"] },
  { start: "provide", ends: ["*", "name", "type"] },
  { start: "include", ends: ["name", "type"] },
  { start: "import", ends: ["name", "type"] },
  { start: "provide-types", ends: ["*", "}"] },
];
const OPENERS = new Set([...OPENING_COLON, ...OPENING_NOCOLON]);
const CLOSERS = new Set(["end"]);

/** sub-keyword -> the keywords it can be of */
const INV_SUBKEYWORDS = new Map<string, string[]>();
for (const [key, subs] of Object.entries(SUBKEYWORDS))
  for (const s of subs) INV_SUBKEYWORDS.set(s, [...(INV_SUBKEYWORDS.get(s) ?? []), key]);
const INV_LAST = new Map<string, string[]>();
for (const [key, last] of Object.entries(LAST_SUBKEYWORDS))
  INV_LAST.set(last, [...(INV_LAST.get(last) ?? []), key]);

/** whether the opening token `open` and the closing `close` go together */
function keyMatches(
  open: string | Delim,
  close: string | Delim,
  isFunctionName?: boolean
): boolean {
  let o: string;
  if (typeof open !== "string")
    o = isFunctionName || open.style === "function-name" ? "fun" : open.text;
  else o = isFunctionName ? "fun" : open;
  const closeString = typeof close === "string" ? close : close.text;
  if (OPENERS.has(o) && CLOSERS.has(closeString)) return true;
  // (otherwise by what the closing token is: `provide` is closed by `end` or by `*`)
  const closeType = typeof close === "string" ? close : close.last;
  for (const sp of SPECIAL) if (o === sp.start) return sp.ends.includes(closeType);
  return false;
}

// ─── walking the tokens ──────────────────────────────────────────────────────────────────────────────

interface Walk {
  toks: Delim[];
  /** the lines looked at: from, to (the lines from `min` to `max`, as in CodeMirror 5, from 0) */
  min: number;
  max: number;
}

const delimAt = (w: Walk, i: number, contd: boolean, foldContd: boolean) => {
  const t = w.toks[i];
  if (contd) {
    if (
      t.kind === DELIM_OPEN_CONTD ||
      t.kind === DELIM_CLOSE_CONTD ||
      t.kind === DELIM_SUB_CONTD
    )
      return true;
    if (foldContd && t.kind === DELIM_FOLD_OPEN_CONTD) return true;
  }
  return isDelim(t);
};

/** the next delimiter after token `i` (-1: none within the lines looked at) */
function nextDelim(w: Walk, i: number, contd = false, foldContd = false): number {
  for (let j = i + 1; j < w.toks.length; j++) {
    if (w.toks[j].line > w.max) return -1;
    if (delimAt(w, j, contd, foldContd)) return j;
  }
  return -1;
}
function prevDelim(w: Walk, i: number): number {
  for (let j = i - 1; j >= 0; j--) {
    if (w.toks[j].line < w.min) return -1;
    if (delimAt(w, j, false, false)) return j;
  }
  return -1;
}

/** the range of token `i` and what continues it on its line (`else` and its `:`) */
function withContinued(w: Walk, i: number): Region {
  const t = w.toks[i];
  const contd =
    t.kind === DELIM_OPENING
      ? DELIM_OPEN_CONTD
      : t.kind === DELIM_CLOSING
        ? DELIM_CLOSE_CONTD
        : t.kind === DELIM_SUBKEYWORD
          ? DELIM_SUB_CONTD
          : -1;
  let to = t.to;
  if (contd >= 0)
    for (
      let j = i + 1;
      j < w.toks.length && w.toks[j].line === t.line && w.toks[j].kind === contd;
      j++
    )
      to = w.toks[j].to;
  return { from: t.from, to };
}

interface Found {
  /** the token and its range; null: none */
  token: { index: number; from: number; to: number } | null;
  fail: boolean;
  subs: Region[];
  badSubs: Region[];
}

/** the token that closes (`dir` 1) or opens (-1) the one at `start` */
function findMatchingToken(w: Walk, start: number, dir: 1 | -1): Found {
  const kwTok = w.toks[start];
  if (kwTok.kind !== DELIM_OPENING && kwTok.kind !== DELIM_CLOSING)
    return { token: null, fail: true, subs: [], badSubs: [] };
  const isFunctionName = kwTok.style === "function-name";
  const kw = kwTok.text;
  const forward = dir === 1;
  let depth = 0;
  const subs = new Map<string, Region[]>();
  const badSubs = new Map<string, Region[]>();
  const lastFound: string[] = [];
  const deeper = forward ? DELIM_OPENING : DELIM_CLOSING;
  const shallower = forward ? DELIM_CLOSING : DELIM_OPENING;
  const push = (m: Map<string, Region[]>, k: string, r: Region) =>
    m.set(k, [...(m.get(k) ?? []), r]);

  /** a sub-keyword after the last one (`else if` after `else`): bad going forward; backward, the last one wins and the others go bad */
  const afterLast = (i: number, parent: string) => {
    const region = withContinued(w, i);
    if (forward) return push(badSubs, parent, region);
    if (!(INV_LAST.get(w.toks[i].text) ?? []).includes(parent))
      return push(subs, parent, region);
    for (const r of subs.get(parent) ?? []) push(badSubs, parent, r);
    subs.set(parent, [region]);
  };

  let i = start;
  for (;;) {
    i = forward ? nextDelim(w, i) : prevDelim(w, i);
    if (i < 0)
      return {
        token: null,
        fail: !forward,
        subs: subs.get(kw) ?? [],
        badSubs: [],
      };
    const next = w.toks[i];
    if (depth === 0 && next.kind === DELIM_SUBKEYWORD) {
      if (forward) {
        const matching = SUBKEYWORDS[kw];
        if (matching && matching.includes(next.text)) {
          if (lastFound.includes(kw)) afterLast(i, kw);
          else {
            if (LAST_SUBKEYWORDS[kw] === next.text) lastFound.push(kw);
            push(subs, kw, withContinued(w, i));
          }
          continue;
        }
      } else {
        const inv = INV_SUBKEYWORDS.get(next.text);
        if (inv) {
          for (const key of inv) {
            // (CodeMirror 5 tests `lastFound.indexOf(key)` as a boolean: true unless `key` is the first, which it never is here)
            if (lastFound.indexOf(key)) afterLast(i, key);
            else {
              if (LAST_SUBKEYWORDS[key] === next.text) lastFound.push(key);
              push(subs, key, withContinued(w, i));
            }
          }
          continue;
        }
      }
    }
    if (next.kind === shallower) {
      if (depth === 0) {
        const fail = !(forward
          ? keyMatches(kw, next, isFunctionName)
          : keyMatches(next, kwTok));
        const key = forward ? kw : next.text;
        return {
          token: { index: i, from: next.from, to: next.to },
          fail,
          subs: fail ? [] : (subs.get(key) ?? []),
          badSubs: forward ? (badSubs.get(kw) ?? []) : (badSubs.get(next.text) ?? []),
        };
      }
      depth--;
    } else if (next.kind === deeper) depth++;
  }
}

/** the token that a sub-keyword at `start` belongs to (`else if`'s `if`): the first before it that is not closed */
function findMatchingParent(w: Walk, start: number): { index: number } | null {
  let depth = 0;
  let i = start;
  for (;;) {
    i = prevDelim(w, i);
    if (i < 0) return null;
    const prev = w.toks[i];
    // (a last sub-keyword, `else`, at the same level before it is an error)
    if (depth === 0 && INV_LAST.has(prev.text)) return null;
    if (prev.kind === DELIM_CLOSING) depth++;
    else {
      // (CodeMirror 5 checks whether the token is one of the parents with `indexOf(a !== b)`, which is always true: any token will do)
      if (depth === 0) return { index: i };
      if (prev.kind === DELIM_OPENING) depth--;
    }
  }
}

/** the delimiter token the cursor at `pos` is on or next to; -1: none */
function findInit(w: Walk, state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  const ln = line.number - 1;
  const ch = pos - line.from;
  const { toks } = w;
  // (the tokens of the line)
  let first = 0;
  let hi = toks.length;
  while (first < hi) {
    const mid = (first + hi) >> 1;
    if (toks[mid].from < line.from) first = mid + 1;
    else hi = mid;
  }
  let last = first;
  while (last < toks.length && toks[last].line === ln) last++;

  /** the token the tape is on: -1 = none; `before`: where the next search starts from */
  let cur = -1;
  let before = first - 1;
  if (ch <= 1) {
    // (the start of the line: its first token)
    if (first === last) return -1;
    cur = first;
    before = first;
  } else {
    for (let j = first; j < last; j++) {
      if (toks[j].from < pos && toks[j].to >= pos) {
        cur = j;
        before = j;
        break;
      }
      if (toks[j].to < pos) before = j;
    }
  }
  const fwd = (j: number) =>
    j >= 0 && toks[j].line === ln && toks[j].from <= pos && pos + 1 <= toks[j].to;
  const bwd = (j: number) =>
    j >= 0 && toks[j].line === ln && toks[j].from <= pos && pos <= toks[j].to;

  if (cur >= 0 && bwd(cur) && toks[cur].kind === DELIM_CLOSING) return cur;
  if (cur >= 0 && fwd(cur)) return cur;
  const adj = nextDelim(w, before, true, true);
  if (fwd(adj)) return adj;
  if (cur >= 0 && bwd(cur)) return cur;
  return -1;
}

/** where a contination token (`:` after `else`, a function's name after `fun`) goes back to: the token it continues */
function snapBack(w: Walk, i: number): number {
  const t = w.toks[i];
  const contd = t.kind;
  const init =
    contd === DELIM_OPEN_CONTD || contd === DELIM_FOLD_OPEN_CONTD
      ? DELIM_OPENING
      : contd === DELIM_CLOSE_CONTD
        ? DELIM_CLOSING
        : DELIM_SUBKEYWORD;
  for (let j = i - 1; j >= 0 && w.toks[j].line === t.line; j--) {
    if (w.toks[j].kind === init) return j;
    if (w.toks[j].kind !== contd) return -1;
  }
  return -1;
}

function resolve(w: Walk, start: number): KeywordMatch | null {
  const s = w.toks[start];
  const here = { from: s.from, to: s.to };
  if (s.kind === DELIM_CLOSING) {
    const o = findMatchingToken(w, start, -1);
    return {
      open: o.token && { from: o.token.from, to: o.token.to },
      close: here,
      at: "close",
      matches: !o.fail,
      extra: o.subs,
      extraBad: o.badSubs,
    };
  }
  if (INV_SUBKEYWORDS.has(s.text) && s.kind !== DELIM_OPENING) {
    const parent = findMatchingParent(w, start);
    if (!parent)
      return {
        open: null,
        close: here,
        at: "close",
        matches: false,
        extra: [],
        extraBad: [],
      };
    return resolve(w, parent.index);
  }
  if (s.kind !== DELIM_OPENING) return null;
  const o = findMatchingToken(w, start, 1);
  return {
    open: here,
    close: o.token && { from: o.token.from, to: o.token.to },
    at: "open",
    matches: !o.fail,
    extra: o.subs,
    extraBad: o.badSubs,
  };
}

/**
 * The keyword that `pos` is on or next to, with the keywords it goes with; null: the cursor is not at one.
 * `lines`: the lines to look at, as the first line and the one after the last, from 0 (the lines on screen: a block that ends below
 * them has no match); default: all.
 */
export function findMatchingKeyword(
  state: EditorState,
  pos: number,
  lines?: { from: number; to: number }
): KeywordMatch | null {
  const toks = tokensOf(state.doc, state.tabSize);
  const w: Walk = {
    toks,
    min: lines ? lines.from : 0,
    max: lines ? lines.to - 1 : state.doc.lines - 1,
  };
  let start = findInit(w, state, pos);
  if (start < 0) return null;
  if (toks[start].from > pos) return null;
  switch (toks[start].kind) {
    case DELIM_NONE:
      return null;
    case DELIM_OPEN_CONTD:
    case DELIM_CLOSE_CONTD:
    case DELIM_SUB_CONTD:
    case DELIM_FOLD_OPEN_CONTD: {
      start = snapBack(w, start);
      if (start < 0) return null;
    }
  }
  return resolve(w, start);
}

// ─── marking the match ───────────────────────────────────────────────────────────────────────────────

const mark = (cls: string, r: Region): Range<Decoration> | null =>
  r.from < r.to ? Decoration.mark({ class: cls }).range(r.from, r.to) : null;

/** the marks for `m`: the classes the CodeMirror 5 addon gave (`CodeMirror-matchingbracket`...) */
function marksOf(m: KeywordMatch): Range<Decoration>[] {
  const hit = m.at === "open" ? m.open : m.close;
  const other = m.at === "close" ? m.open : m.close;
  const word = m.matches
    ? other
      ? "cm-matchingKeyword"
      : "cm-unmatchedKeyword-start"
    : other
      ? "cm-nonmatchingKeyword"
      : "cm-unmatchedKeyword-end";
  const out: (Range<Decoration> | null)[] = [];
  if (hit) out.push(mark(`${word} ${m.at === "open" ? "cm-keyword-open" : "cm-keyword-close"}`, hit));
  for (const r of m.extra) out.push(mark(word, r));
  for (const r of m.extraBad) out.push(mark("cm-nonmatchingKeyword", r));
  if (other && m.open && m.close) {
    out.push(
      mark(`${word} ${m.at === "close" ? "cm-keyword-open" : "cm-keyword-close"}`, other)
    );
    out.push(mark(`${word}-region`, { from: m.open.from, to: m.close.to }));
  }
  return out.filter((r): r is Range<Decoration> => !!r);
}

class KeywordMatcher {
  decorations: DecorationSet = Decoration.none;
  /** a block was not closed on screen: look again when the screen moves */
  failed = false;
  constructor(view: EditorView) {
    this.compute(view);
  }
  update(u: ViewUpdate) {
    if (u.docChanged || u.selectionSet || (u.viewportChanged && this.failed))
      this.compute(u.view);
  }
  compute(view: EditorView) {
    this.failed = false;
    this.decorations = Decoration.none;
    const sel = view.state.selection.main;
    if (!sel.empty) return;
    const doc = view.state.doc;
    const cur = doc.lineAt(sel.head).number - 1;
    const from = Math.min(doc.lineAt(view.viewport.from).number - 1, cur);
    const to = Math.max(doc.lineAt(view.viewport.to).number, cur + 1);
    const m = findMatchingKeyword(view.state, sel.head, { from, to });
    if (!m) return;
    this.failed = !m.matches;
    this.decorations = RangeSet.of(marksOf(m), true);
  }
}

const bracket = "rgb(90, 149, 217)";
const region = "hsl(220, 100%, 95%)";
/** the look of the site: the matching words in bold with a corner bracket, the region between them tinted, a mismatch in red */
const matchTheme = EditorView.baseTheme({
  ".cm-matchingKeyword": { position: "relative", fontWeight: "600" },
  ".cm-matchingKeyword::before": {
    content: '""',
    position: "absolute",
    height: "100%",
    width: "100%",
    border: `0px solid ${bracket}`,
    pointerEvents: "none",
  },
  ".cm-matchingKeyword.cm-keyword-open::before": {
    borderWidth: "0.3ex 0px 0px 0.3ex",
    borderTopLeftRadius: "0.4ex",
    margin: "-0.3ex",
  },
  ".cm-matchingKeyword.cm-keyword-close::before": {
    borderWidth: "0px 0.3ex 0.3ex 0px",
    borderBottomRightRadius: "0.4ex",
    margin: "0.3ex",
  },
  ".cm-matchingKeyword-region": {
    backgroundColor: region,
    borderTop: `0.1em solid ${region}`,
    borderBottom: `0.1em solid ${region}`,
  },
  ".cm-nonmatchingKeyword": {
    fontWeight: "bold",
    backgroundColor: "#fdd",
    color: "#e11",
  },
  ".cm-nonmatchingKeyword-region": {
    backgroundColor: "#fdc",
    borderTop: "0.1em solid #fdd",
    borderBottom: "0.1em solid #fdd",
  },
});

/**
 * Mark the keyword at the cursor and the ones it goes with: `fun` and its `end`, `if` with its `else`s. The classes are
 * `cm-matchingKeyword` (with `cm-keyword-open` or `cm-keyword-close`) and `cm-matchingKeyword-region` over everything between them; a
 * keyword that does not belong gets `cm-nonmatchingKeyword`. Add it beside `bracketMatching()`.
 */
export function matchKeywords(): Extension {
  return [
    ViewPlugin.fromClass(KeywordMatcher, {
      decorations: (v) => v.decorations,
    }),
    matchTheme,
  ];
}
