/**
 * Code folding, ported from the CodeMirror 5 mode's fold helper (`pyret-fold.js`). A line that opens a block (`fun`, `if`, `data`,
 * `check`, `[`, `{`...) folds from the end of its opening keyword (and what continues it: the name of a function) to the start of the
 * keyword that closes it (`end`, `]`, `}`). Parentheses do not fold.
 *
 * The mode notes for each token what kind of delimiter it is (opening, closing, a sub-keyword such as `else`, or the continuation of
 * one). A stream parser does not keep that per token, so the tokens of the whole document are read once per version of it, and the
 * fold of each line is looked up in that.
 */
import { StringStream } from "@codemirror/language";
import type { EditorState, Text } from "@codemirror/state";
import {
  DELIM_CLOSING,
  DELIM_FOLD_OPEN_CONTD,
  DELIM_OPENING,
  DELIM_OPEN_CONTD,
  DELIM_SUBKEYWORD,
  pyretParser,
} from "./mode";

export interface Delim {
  from: number;
  to: number;
  /** the kind of delimiter the mode made of it (`DELIM_*`) */
  kind: number;
  style: string;
  text: string;
  /** the name the mode gave the token (`end`, `)`, `name`...): what the closing token of `provide` is told by */
  last: string;
  /** the line it is on (from 0) */
  line: number;
}

const tokensCache = new WeakMap<Text, Delim[]>();

/** the tokens of `doc` that have a style, with their delimiter kinds */
export function tokensOf(doc: Text, tabSize: number): Delim[] {
  const cached = tokensCache.get(doc);
  if (cached) return cached;
  const out: Delim[] = [];
  const state = pyretParser.startState!(2);
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (line.length === 0) {
      pyretParser.blankLine!(state, 2);
      continue;
    }
    const stream = new StringStream(line.text, tabSize, 2);
    while (!stream.eol()) {
      const start = stream.pos;
      const style = pyretParser.token(stream, state);
      if (stream.pos === start) stream.next();
      if (style)
        out.push({
          from: line.from + start,
          to: line.from + stream.pos,
          kind: state.lineState.delimType,
          style,
          text: line.text.slice(start, stream.pos),
          last: state.lastToken ?? "",
          line: n - 1,
        });
    }
  }
  tokensCache.set(doc, out);
  return out;
}

export const isDelim = (t: Delim) =>
  t.kind === DELIM_OPENING ||
  t.kind === DELIM_CLOSING ||
  t.kind === DELIM_SUBKEYWORD;

/** the range a line folds, or null: a fold service for `@codemirror/language` */
export function pyretFold(
  state: EditorState,
  lineStart: number,
  lineEnd: number
): { from: number; to: number } | null {
  const toks = tokensOf(state.doc, state.tabSize);
  // the first opening token on the line (the parentheses are not folded)
  let lo = 0;
  let hi = toks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (toks[mid].from < lineStart) lo = mid + 1;
    else hi = mid;
  }
  let i = lo;
  while (i < toks.length && toks[i].from <= lineEnd) {
    const t = toks[i];
    if (
      t.kind === DELIM_OPENING &&
      !(t.text === "(" && t.style === "builtin")
    ) {
      // the opening keyword and what continues it on the line (`fun f`)
      let end = t.to;
      let j = i + 1;
      while (
        j < toks.length &&
        toks[j].from <= lineEnd &&
        (toks[j].kind === DELIM_OPEN_CONTD ||
          toks[j].kind === DELIM_FOLD_OPEN_CONTD)
      )
        end = toks[j++].to;
      // the closing token: the first one with nothing open between
      let depth = 0;
      for (let k = i + 1; k < toks.length; k++) {
        const u = toks[k];
        if (!isDelim(u)) continue;
        if (u.kind === DELIM_OPENING) depth++;
        else if (u.kind === DELIM_CLOSING) {
          if (depth === 0) return end < u.from ? { from: end, to: u.from } : null;
          depth--;
        }
      }
      return null;
    }
    i++;
  }
  return null;
}
