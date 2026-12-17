/**
 * The Pyret tokenizer and indenter, as a CodeMirror 6 stream parser.
 *
 * This is a port of the CodeMirror 5 mode that ships with Pyret (`pyret-lang/codemirror-mode/mode/pyret.js`), which is the
 * mode code.pyret.org and pyret.bootstrapworld.org run. It keeps that mode's behaviour token for token and column for column:
 * the tokenizer names the same styles, and the indenter counts the same nestings with the same weights. What changed is
 * only the host: no CodeMirror 5 objects, and types.
 */
import type { IndentContext, StreamParser } from "@codemirror/language";
import { StringStream } from "@codemirror/language";

type Stream = StringStream;

/** the style names the tokenizer gives out (the class names of the CodeMirror 5 mode, without `cm-`) */
export type PyretStyle =
  | "comment"
  | "boolean"
  | "builtin"
  | "function-name"
  | "variable"
  | "keyword"
  | "number"
  | "roughnum"
  | "roughnum-start"
  | "bad-number"
  | "string"
  | "unterminated-string"
  | "type";

// ─── words ───────────────────────────────────────────────────────────────────────────────────────────

const wordRegexp = (words: string[]) =>
  new RegExp("^((" + words.join(")|(") + "))(?![a-zA-Z0-9-_])");

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_-]*/;

export const OPENING_COLON = [
  "reactor",
  "try",
  "ref-graph",
  "block",
  "table",
  "load-table",
];
export const OPENING_NOCOLON = [
  "include from",
  "provide from",
  "fun",
  "when",
  "for",
  "if",
  "let",
  "type-let",
  "ask",
  "spy",
  "cases",
  "data",
  "shared",
  "check",
  "except",
  "letrec",
  "lam",
  "method",
  "examples",
  "do",
  "select",
  "extend",
  "transform",
  "extract",
  "sieve",
  "order",
  "provide",
  "provide-types",
];

/** the tokens `end` closes */
const CLOSED_BY_END = new Set([
  "FUN",
  "WHEN",
  "DO",
  "FOR",
  "IF",
  "BLOCK",
  "LET",
  "TABLE",
  "LOADTABLE",
  "SELECT",
  "EXTEND",
  "SIEVE",
  "TRANSFORM",
  "EXTRACT",
  "ORDER",
  "REACTOR",
  "SPY",
  "INCLUDEFROM",
  "PROVIDECOLON",
]);

const KEYWORDS = wordRegexp(
  ["else if"].concat(OPENING_NOCOLON, ["end"], [
    "spy",
    "var",
    "rec",
    "import",
    "include",
    "type",
    "newtype",
    "hiding",
    "from",
    "lazy",
    "shadow",
    "ref",
    "of",
    "module",
    "and",
    "or",
    "as",
    "else",
    "cases",
    "is==",
    "is=~",
    "is<=>",
    "is",
    "satisfies",
    "raises",
    "violates",
    "by",
    "ascending",
    "descending",
    "sanitize",
    "using",
    "because",
    "module",
    "hiding",
  ])
);
const BOOLEANS = wordRegexp(["true", "false"]);
const KEYWORDS_HYPHEN = wordRegexp([
  "type-let",
  "does-not-raise",
  "raises-violates",
  "raises-satisfies",
  "raises-other-than",
  "is-roughly",
  "is-not-roughly",
  "is-not==",
  "is-not=~",
  "is-not<=>",
  "is-not",
]);
/** keywords only when a colon follows: `else:` and `where:` against a name `where` */
const KEYWORDS_COLON = wordRegexp(
  OPENING_COLON.concat([
    "doc",
    "otherwise",
    "then",
    "with",
    "sharing",
    "where",
    "do",
    "row",
    "source",
  ])
);
const SINGLE_PUNCTUATION = new RegExp(
  "^([" +
    [
      ":",
      ".",
      "<",
      ">",
      ",",
      "^",
      "!",
      ";",
      "|",
      "=",
      "+",
      "*",
      "/",
      "\\\\", // (no minus: `a-b` is one name)
      "(",
      ")",
      "{",
      "}",
      "\\[",
      "\\]",
    ].join("") +
    "])"
);
const DOUBLE_PUNCTUATION = new RegExp(
  "^((" +
    ["<=>", "::", "=~", "==", ">=", "<=", "=>", "->", ":=", "<>"].join(")|(") +
    "))"
);

/** the tokens that continue the line before them when one starts a line */
const INITIAL_OPERATORS = new Set([
  "-",
  "+",
  "*",
  "/",
  "<",
  "<=",
  ">",
  ">=",
  "==",
  "<>",
  ".",
  "^",
  "<=>",
  "=~",
  "is",
  "is==",
  "is=~",
  "is<=>",
  "because",
  "is-roughly",
  "is-not",
  "is-not-roughly",
  "is-not==",
  "is-not=~",
  "is-not<=>",
  "satisfies",
  "violates",
  "raises",
  "raises-other-than",
  "does-not-raise",
  "raises-satisfies",
  "raises-violates",
]);

// ─── numbers and strings ─────────────────────────────────────────────────────────────────────────────

const DECIMAL = "[0-9]+(?:\\.[0-9]+)?(?:[eE][-+]?[0-9]+)?";
const RATIONAL_PART = "[0-9]+/[0-9]+";
const NUMBER = new RegExp("^[-+]?" + DECIMAL);
const BAD_NUMBER = new RegExp("^~?[+-]?\\.[0-9]+(?:[eE][-+]?[0-9]+)?");
const ROUGHNUM = new RegExp("^~[-+]?(?:" + RATIONAL_PART + "|" + DECIMAL + ")");
const REST_OF_ROUGHNUM = new RegExp(
  "^[-+]?(?:" + RATIONAL_PART + "|" + DECIMAL + ")"
);
const RATIONAL = new RegExp("^[-+]?" + RATIONAL_PART);

const escapes = (quote: string) =>
  "\\\\[01234567]{1,3}|\\\\x[0-9a-fA-F]{1,2}|\\\\u[0-9a-fA-f]{1,4}|\\\\[\\\\nrt\"']|[^\\\\" +
  quote +
  "\n\r]";
const DOUBLE_QUOTED = new RegExp('^"(?:' + escapes('"') + ')*"');
const SINGLE_QUOTED = new RegExp("^'(?:" + escapes("'") + ")*'");
const UNTERMINATED = /^["'].*/;

// ─── the state ───────────────────────────────────────────────────────────────────────────────────────

/** the nestings the indenter counts (the CodeMirror 5 mode's `Indent`): functions, cases, data, shared, try, except, graph, parens, objects, vars, fields, initial (a continued line), comments */
type Counts = {
  fn: number;
  c: number;
  d: number;
  s: number;
  t: number;
  e: number;
  g: number;
  p: number;
  o: number;
  v: number;
  f: number;
  i: number;
  comments: number;
};
type CountKey = keyof Counts;
const COUNT_KEYS: CountKey[] = [
  "fn",
  "c",
  "d",
  "s",
  "t",
  "e",
  "g",
  "p",
  "o",
  "v",
  "f",
  "i",
  "comments",
];
const zero = (): Counts => ({
  fn: 0,
  c: 0,
  d: 0,
  s: 0,
  t: 0,
  e: 0,
  g: 0,
  p: 0,
  o: 0,
  v: 0,
  f: 0,
  i: 0,
  comments: 0,
});
const copyCounts = (a: Counts): Counts => ({ ...a });
const addCounts = (a: Counts, b: Counts) => {
  for (const k of COUNT_KEYS) a[k] += b[k];
};
const subCounts = (a: Counts, b: Counts) => {
  // (as the CodeMirror 5 mode does: `except` counts are never taken off, so a line after `except` indents as the mode always did)
  for (const k of COUNT_KEYS) if (k !== "e") a[k] -= b[k];
};
const clearCounts = (a: Counts) => {
  for (const k of COUNT_KEYS) a[k] = 0;
};

/** how many spaces one nesting of each kind indents */
const INDENTATION: Counts = {
  fn: 1,
  c: 2,
  d: 2,
  s: 1,
  t: 1,
  e: 1,
  g: 1,
  p: 1,
  o: 1,
  v: 1,
  f: 1,
  i: 1,
  comments: 1.5,
};

type LineState = {
  /** the stack of what the parser waits for and what is open */
  tokens: string[];
  nestingsAtLineStart: Counts;
  nestingsAtLineEnd: Counts;
  deferedOpened: Counts;
  curOpened: Counts;
  deferedClosed: Counts;
  curClosed: Counts;
  delimType: number;
  lastToken?: string;
};

export const DELIM_NONE = 0;
export const DELIM_OPENING = 1;
export const DELIM_CLOSING = 2;
export const DELIM_SUBKEYWORD = 3;
export const DELIM_OPEN_CONTD = 4;
export const DELIM_CLOSE_CONTD = 5;
export const DELIM_SUB_CONTD = 6;
export const DELIM_FOLD_OPEN_CONTD = 7;

type Tokenizer = (stream: Stream, state: PyretState) => string | null;

export interface PyretState {
  tokenizer: Tokenizer;
  /** the column a ``` string began at; false: not in one */
  inString: number | false;
  commentNestingDepth: number;
  lineState: LineState;
  lastToken?: string;
  dataNoPipeColon?: boolean;
  maybeShorthandLambda?: boolean;
  sol: boolean;
}

const copyLineState = (ls: LineState): LineState => ({
  tokens: ls.tokens.slice(),
  nestingsAtLineStart: copyCounts(ls.nestingsAtLineStart),
  nestingsAtLineEnd: copyCounts(ls.nestingsAtLineEnd),
  deferedOpened: copyCounts(ls.deferedOpened),
  curOpened: copyCounts(ls.curOpened),
  deferedClosed: copyCounts(ls.deferedClosed),
  curClosed: copyCounts(ls.curClosed),
  delimType: ls.delimType,
  ...(ls.lastToken !== undefined ? { lastToken: ls.lastToken } : {}),
});

const copyState = (s: PyretState): PyretState => ({
  tokenizer: s.tokenizer,
  lineState: copyLineState(s.lineState),
  lastToken: s.lastToken,
  commentNestingDepth: s.commentNestingDepth,
  inString: s.inString,
  dataNoPipeColon: s.dataNoPipeColon,
  sol: s.sol,
  maybeShorthandLambda: s.maybeShorthandLambda,
});

// ─── the tokenizers ──────────────────────────────────────────────────────────────────────────────────

const IGNORED_SPACE = "IGNORED-SPACE";

/** note the token (for `parse`, which reads it back) and give its style */
function ret(
  state: PyretState,
  token: string,
  style: PyretStyle | null
): string | null {
  state.lastToken = token;
  return style;
}

function tokenBase(stream: Stream, state: PyretState): string | null {
  if (stream.eatSpace()) return IGNORED_SPACE;
  const ch = stream.peek();

  if (ch === "#") {
    if (stream.match("#|", true)) {
      state.tokenizer = tokenBlockComment;
      state.commentNestingDepth = 1;
      return ret(state, "COMMENT-START", "comment");
    }
    stream.skipToEnd();
    return ret(state, "COMMENT", "comment");
  }

  if (stream.match(ROUGHNUM, false)) {
    stream.match("~");
    state.tokenizer = tokenRoughnum;
    return ret(state, "ROUGHNUM-START", "roughnum-start");
  } else if (stream.match(RATIONAL)) return ret(state, "number", "number");
  else if (stream.match(NUMBER)) return ret(state, "number", "number");
  else if (stream.match(BAD_NUMBER)) return ret(state, "number", "bad-number");

  let match: RegExpMatchArray | null | boolean;
  state.maybeShorthandLambda = false;
  if ((match = stream.match(DOUBLE_QUOTED, true)))
    return ret(state, "string", "string");
  if ((match = stream.match(SINGLE_QUOTED, true)))
    return ret(state, "string", "string");
  if (stream.match(/^```/, true)) {
    state.tokenizer = tokenStringTriple;
    state.inString = stream.column();
    state.lastToken = "```";
    return state.tokenizer(stream, state);
  }
  if ((match = stream.match(UNTERMINATED, true)))
    return ret(state, "string", "unterminated-string");
  if (stream.match(/^\.\.\./, true)) return ret(state, "...", "builtin");

  if (stream.match(/^({(?=\())/, true)) {
    state.maybeShorthandLambda = true;
    return ret(state, "{", "builtin");
  }
  if (
    (match = stream.match(DOUBLE_PUNCTUATION, true)) ||
    (match = stream.match(SINGLE_PUNCTUATION, true))
  ) {
    const text = (match as RegExpMatchArray)[0];
    if (state.dataNoPipeColon && (text === ":" || text === "|"))
      state.dataNoPipeColon = false;
    return ret(state, text, "builtin");
  }
  if ((match = stream.match(KEYWORDS_HYPHEN, true)))
    return ret(state, (match as RegExpMatchArray)[0], "keyword");
  if ((match = stream.match(KEYWORDS, true))) {
    const text = (match as RegExpMatchArray)[0];
    if (text === "data") state.dataNoPipeColon = true;
    return ret(state, text, "keyword");
  }
  if ((match = stream.match(BOOLEANS, true)))
    return ret(state, (match as RegExpMatchArray)[0], "boolean");
  if ((match = stream.match(KEYWORDS_COLON, true))) {
    const text = (match as RegExpMatchArray)[0];
    return stream.peek() === ":"
      ? ret(state, text, "keyword")
      : ret(state, "name", "variable");
  }
  if ((match = stream.match(IDENT))) {
    if (
      state.lastToken === "|" ||
      state.lastToken === "::" ||
      state.lastToken === "data" ||
      state.dataNoPipeColon
    ) {
      state.dataNoPipeColon = false;
      return ret(state, "name", "type");
    }
    if (stream.match(/\s*\(/, false)) return ret(state, "name", "function-name");
    return ret(state, "name", "variable");
  }
  if (stream.eat("-")) return ret(state, "-", "builtin");
  stream.next();
  return null;
}

function tokenRoughnum(stream: Stream, state: PyretState): string | null {
  stream.match(REST_OF_ROUGHNUM);
  state.tokenizer = tokenBase;
  return ret(state, "number", "roughnum");
}

function tokenBlockComment(stream: Stream, state: PyretState): string | null {
  if (stream.match("#|", true)) {
    state.commentNestingDepth++;
    return ret(state, "COMMENT-START", "comment");
  } else if (stream.match("|#", true)) {
    state.commentNestingDepth--;
    if (state.commentNestingDepth === 0) state.tokenizer = tokenBase;
    return ret(state, "COMMENT-END", "comment");
  }
  stream.next();
  stream.eatWhile(/[^#|]/);
  return ret(state, "COMMENT", "comment");
}

function tokenStringTriple(stream: Stream, state: PyretState): string | null {
  while (!stream.eol()) {
    stream.match(/[^`\\]*/, true);
    if (stream.eat("\\")) {
      stream.next();
      if (stream.eol()) return ret(state, "string", "string");
    } else if (stream.match("```", true)) {
      state.tokenizer = tokenBase;
      state.inString = false;
      return ret(state, "string", "string");
    } else stream.next();
  }
  return ret(state, "string", "string");
}

// ─── the nesting parser ──────────────────────────────────────────────────────────────────────────────

const top = (a: string[]) => a[a.length - 1];
/** is the top of the stack `wanted`, or (an array) are the tops `wanted[0]`, `wanted[1]`... down the stack */
function hasTop(a: string[], wanted: string | string[]): boolean {
  if (Array.isArray(wanted)) {
    for (let i = 0; i < wanted.length; i++)
      if (a[a.length - 1 - i] !== wanted[i]) return false;
    return true;
  }
  return a[a.length - 1] === wanted;
}

/**
 * Take one nesting of kind `k` off: one that opened on this line, else one that opens at the end of it, else one from an earlier line
 * (`closed`: which tally the last case goes in; a `)`, `,` and some others wait for the end of the line).
 */
function closeOne(
  ls: LineState,
  k: CountKey,
  closed: "curClosed" | "deferedClosed" = "curClosed"
) {
  if (ls.curOpened[k] > 0) ls.curOpened[k]--;
  else if (ls.deferedOpened[k] > 0) ls.deferedOpened[k]--;
  else ls[closed][k]++;
}

/** `else`, `row`, `where` and the like: they close the nesting of the one before and open their own */
function subkeyword(ls: LineState, kind: CountKey = "fn") {
  closeOne(ls, kind);
  ls.deferedOpened[kind]++;
  ls.delimType = DELIM_SUBKEYWORD;
}

/** the tokens that open a block closed by `end`, each with what it then waits for */
const OPENERS: Record<
  string,
  { token: string; key: CountKey; wants: string[] }
> = {
  let: { token: "LET", key: "fn", wants: ["WANTCOLONORBLOCK"] },
  letrec: { token: "LET", key: "fn", wants: ["WANTCOLONORBLOCK"] },
  "type-let": { token: "LET", key: "fn", wants: ["WANTCOLONORBLOCK"] },
  when: { token: "WHEN", key: "fn", wants: ["WANTCOLONORBLOCK"] },
  for: { token: "FOR", key: "fn", wants: ["WANTCOLONORBLOCK"] },
  cases: {
    token: "CASES",
    key: "c",
    wants: ["WANTCOLONORBLOCK", "WANTCLOSEPAREN", "WANTOPENPAREN"],
  },
  ask: { token: "IFCOND", key: "c", wants: ["WANTCOLONORBLOCK"] },
  spy: { token: "SPY", key: "fn", wants: ["WANTCOLON"] },
  if: {
    token: "IF",
    key: "fn",
    wants: ["WANTCOLONORBLOCK", "NEEDSOMETHING"],
  },
  try: { token: "TRY", key: "t", wants: ["WANTCOLON"] },
  reactor: { token: "REACTOR", key: "fn", wants: ["WANTCOLON"] },
  table: { token: "TABLE", key: "fn", wants: ["WANTCOLON"] },
  "load-table": { token: "LOADTABLE", key: "fn", wants: ["WANTCOLON"] },
  select: { token: "SELECT", key: "fn", wants: ["WANTCOLON"] },
  extend: { token: "EXTEND", key: "fn", wants: ["WANTCOLON"] },
  transform: { token: "TRANSFORM", key: "fn", wants: ["WANTCOLON"] },
  extract: { token: "EXTRACT", key: "fn", wants: ["WANTCOLON"] },
  sieve: { token: "SIEVE", key: "fn", wants: ["WANTCOLON"] },
  order: { token: "ORDER", key: "fn", wants: ["WANTCOLON"] },
};

/** look at the token the tokenizer just read (`state.lastToken`) and update what is open */
function parse(
  firstTokenInLine: boolean,
  state: PyretState,
  stream: Stream,
  style: string | null
) {
  const ls = state.lineState;
  const tok = state.lastToken;
  const stack = ls.tokens;
  const inOpening =
    ls.delimType === DELIM_OPENING || ls.delimType === DELIM_OPEN_CONTD;
  const inSubkw =
    ls.delimType === DELIM_SUBKEYWORD || ls.delimType === DELIM_SUB_CONTD;
  ls.delimType = DELIM_NONE;
  if (firstTokenInLine) ls.nestingsAtLineStart = copyCounts(ls.nestingsAtLineEnd);

  // (the name of a function is not hidden when folding)
  if (
    tok === "name" &&
    style === "function-name" &&
    hasTop(stack, ["WANTOPENPAREN", "WANTCLOSEPAREN", "WANTCOLONORBLOCK", "FUN"])
  ) {
    if (inOpening) ls.delimType = DELIM_FOLD_OPEN_CONTD;
  }
  ls.lastToken = tok;

  if (
    ls.nestingsAtLineStart.comments > 0 ||
    ls.curOpened.comments > 0 ||
    ls.deferedOpened.comments > 0
  ) {
    if (tok === "COMMENT-END") {
      if (ls.curOpened.comments > 0) ls.curOpened.comments--;
      else if (ls.deferedOpened.comments > 0) ls.deferedOpened.comments--;
      else if (firstTokenInLine) ls.curClosed.comments++;
      else ls.deferedClosed.comments++;
    } else if (tok === "COMMENT-START") {
      ls.deferedOpened.comments++;
    }
  } else if (tok === "COMMENT-START") {
    ls.deferedOpened.comments++;
  } else if (tok === "COMMENT") {
    // nothing to do
  } else if (hasTop(stack, "NEEDSOMETHING")) {
    stack.pop();
    if (hasTop(stack, "VAR") && ls.deferedOpened.v > 0) {
      ls.deferedOpened.v--;
      stack.pop();
    }
    parse(firstTokenInLine, state, stream, style); // (this token is not read yet)
    return;
  } else if (
    firstTokenInLine &&
    ((tok !== undefined &&
      INITIAL_OPERATORS.has(tok) &&
      (tok === "." || stream.match(/^\s+/))) ||
      (tok === "is" && stream.match(/^%/)) ||
      (tok === "is-not" && stream.match(/^%/)))
  ) {
    // a line that starts with an operator continues the one before
    ls.curOpened.i++;
    ls.deferedClosed.i++;
  } else if (tok === ":") {
    if (inOpening) ls.delimType = DELIM_OPEN_CONTD;
    else if (inSubkw) ls.delimType = DELIM_SUB_CONTD;

    if (
      hasTop(stack, "WANTCOLON") ||
      hasTop(stack, "WANTCOLONOREQUAL") ||
      hasTop(stack, "WANTCOLONORBLOCK") ||
      hasTop(stack, "WANTCOLONORSTAR")
    )
      stack.pop();
    else if (
      hasTop(stack, "OBJECT") ||
      hasTop(stack, "REACTOR") ||
      hasTop(stack, "SHARED") ||
      hasTop(stack, "BRACEDEXPR") ||
      hasTop(stack, "BRACEDEXPR_NOLAMBDA")
    ) {
      if (hasTop(stack, "BRACEDEXPR") || hasTop(stack, "BRACEDEXPR_NOLAMBDA")) {
        stack.pop();
        stack.push("OBJECT");
      }
      ls.deferedOpened.f++;
      stack.push("FIELD", "NEEDSOMETHING");
    }
  } else if (tok === ";") {
    if (hasTop(stack, "BRACEDEXPR") || hasTop(stack, "BRACEDEXPR_NOLAMBDA")) {
      stack.pop();
      stack.push("TUPLE");
    }
  } else if (tok === "::") {
    if (hasTop(stack, "OBJECT") || hasTop(stack, "SHARED")) {
      ls.deferedOpened.f++;
      stack.push("FIELD", "NEEDSOMETHING");
    }
  } else if (tok === ",") {
    if (hasTop(stack, "FIELD")) {
      stack.pop();
      closeOne(ls, "f", "deferedClosed");
    }
  } else if (tok === "=") {
    if (hasTop(stack, "WANTCOLONOREQUAL")) stack.pop();
    else {
      while (hasTop(stack, "VAR")) {
        stack.pop();
        ls.curClosed.v++;
      }
      ls.deferedOpened.v++;
      stack.push("VAR", "NEEDSOMETHING");
    }
  } else if (tok === "var" || tok === "rec") {
    ls.deferedOpened.v++;
    stack.push("VAR", "NEEDSOMETHING", "WANTCOLONOREQUAL");
  } else if (tok === "fun" || tok === "method" || tok === "lam") {
    ls.delimType = DELIM_OPENING;
    ls.deferedOpened.fn++;
    stack.push("FUN", "WANTCOLONORBLOCK", "WANTCLOSEPAREN", "WANTOPENPAREN");
  } else if (tok === "do") {
    if (hasTop(stack, "DO")) {
      closeOne(ls, "fn");
      ls.deferedOpened.fn++;
      stack.push("WHEN", "WANTCOLON");
      ls.delimType = DELIM_SUBKEYWORD;
    }
  } else if (
    tok === "data" &&
    !(
      hasTop(stack, "INCLUDEFROMBODY") ||
      hasTop(stack, "PROVIDE") ||
      hasTop(stack, "PROVIDEFROMBODY")
    )
  ) {
    ls.delimType = DELIM_OPENING;
    ls.deferedOpened.d++;
    stack.push("DATA", "WANTCOLON", "NEEDSOMETHING");
  } else if (tok !== undefined && OPENERS[tok]) {
    const o = OPENERS[tok];
    ls.delimType = DELIM_OPENING;
    ls.deferedOpened[o.key]++;
    stack.push(o.token, ...o.wants);
  } else if (tok === "else if") {
    if (hasTop(stack, "IF")) {
      subkeyword(ls);
      stack.push("WANTCOLON", "NEEDSOMETHING");
    }
  } else if (tok === "else") {
    if (hasTop(stack, "IF")) {
      subkeyword(ls);
      stack.push("WANTCOLON");
    }
  } else if (tok === "row") {
    if (hasTop(stack, "TABLEROW")) {
      subkeyword(ls);
      stack.push("WANTCOLON");
    } else if (hasTop(stack, "TABLE")) {
      ls.deferedOpened.fn++;
      stack.push("TABLEROW", "WANTCOLON");
      ls.delimType = DELIM_SUBKEYWORD;
    }
  } else if (tok === "source") {
    if (hasTop(stack, "LOADTABLESPEC")) {
      subkeyword(ls);
      stack.push("NEEDSOMETHING", "WANTCOLON");
    } else if (hasTop(stack, "LOADTABLE")) {
      ls.deferedOpened.fn++;
      stack.push("LOADTABLESPEC", "NEEDSOMETHING", "WANTCOLON");
      ls.delimType = DELIM_SUBKEYWORD;
    }
  } else if (tok === "sanitize") {
    if (hasTop(stack, "LOADTABLESPEC")) {
      subkeyword(ls);
      stack.push("NEEDSOMETHING");
    } else if (hasTop(stack, "LOADTABLE")) {
      ls.deferedOpened.fn++;
      stack.push("LOADTABLESPEC", "NEEDSOMETHING");
      ls.delimType = DELIM_SUBKEYWORD;
    }
  } else if (tok === "|") {
    if (
      hasTop(stack, ["OBJECT", "DATA"]) ||
      hasTop(stack, ["FIELD", "OBJECT", "DATA"])
    ) {
      if (hasTop(stack, "FIELD")) {
        stack.pop();
        closeOne(ls, "f");
      }
      if (hasTop(stack, "OBJECT")) stack.pop();
    } else if (hasTop(stack, "DATA")) stack.push("NEEDSOMETHING");
  } else if (tok === "with") {
    if (hasTop(stack, ["WANTOPENPAREN", "WANTCLOSEPAREN", "DATA"])) {
      stack.pop();
      stack.pop();
      stack.push("OBJECT", "WANTCOLON");
    } else if (hasTop(stack, ["DATA"])) {
      stack.push("OBJECT", "WANTCOLON");
    }
  } else if (tok === "provide") {
    stack.push("PROVIDE", "WANTCOLONORSTAR");
    ls.delimType = DELIM_OPENING;
    ls.deferedOpened.s++;
  } else if (tok === "sharing") {
    ls.curClosed.d++;
    ls.deferedOpened.s++;
    ls.delimType = DELIM_SUBKEYWORD;
    if (hasTop(stack, ["FIELD", "OBJECT", "DATA"])) {
      stack.pop();
      stack.pop();
      stack.pop();
      ls.curClosed.o++;
      stack.push("SHARED", "WANTCOLON");
    } else if (hasTop(stack, ["OBJECT", "DATA"])) {
      stack.pop();
      stack.pop();
      stack.push("SHARED", "WANTCOLON");
    } else if (hasTop(stack, "DATA")) {
      stack.pop();
      stack.push("SHARED", "WANTCOLON");
    }
  } else if (tok === "where" || (tok === "examples" && stack.length > 0)) {
    ls.delimType = tok === "where" ? DELIM_SUBKEYWORD : DELIM_OPENING;
    if (hasTop(stack, ["FIELD", "OBJECT", "DATA"])) {
      stack.pop();
      stack.pop();
      ls.curClosed.o++;
      ls.curClosed.d++;
      ls.deferedOpened.s++;
    } else if (hasTop(stack, ["OBJECT", "DATA"])) {
      stack.pop();
      ls.curClosed.d++;
      ls.deferedOpened.s++;
    } else if (hasTop(stack, "DATA")) {
      ls.curClosed.d++;
      ls.deferedOpened.s++;
    } else if (hasTop(stack, "FUN")) {
      ls.curClosed.f++;
      ls.deferedOpened.s++;
    } else if (hasTop(stack, "SHARED")) {
      ls.curClosed.s++;
      ls.deferedOpened.s++;
    }
    stack.pop();
    stack.push("CHECK", "WANTCOLON");
  } else if (tok === "check" || (tok === "examples" && stack.length === 0)) {
    ls.delimType = DELIM_OPENING;
    ls.deferedOpened.s++;
    stack.push("CHECK", "WANTCOLON");
  } else if (tok === "except") {
    ls.delimType = DELIM_OPENING;
    closeOne(ls, "t");
    if (hasTop(stack, "TRY")) {
      stack.pop();
      stack.push("WANTCOLON", "WANTCLOSEPAREN", "WANTOPENPAREN");
    }
  } else if (tok === "then" || tok === "otherwise") {
    ls.delimType = DELIM_SUBKEYWORD;
  } else if (tok === "block") {
    if (hasTop(stack, "WANTCOLONORBLOCK")) {
      ls.delimType = DELIM_SUBKEYWORD;
    } else {
      ls.deferedOpened.fn++;
      stack.push("BLOCK", "WANTCOLON");
      ls.delimType = DELIM_OPENING;
    }
  } else if (tok === "ref-graph") {
    ls.deferedOpened.g++;
    stack.push("GRAPH", "WANTCOLON");
  } else if (tok === "[") {
    ls.deferedOpened.o++;
    stack.push("ARRAY");
    ls.delimType = DELIM_OPENING;
  } else if (tok === "]") {
    ls.delimType = DELIM_CLOSING;
    if (firstTokenInLine) ls.curClosed.o++;
    else ls.deferedClosed.o++;
    if (hasTop(stack, "ARRAY")) stack.pop();
    while (hasTop(stack, "VAR")) {
      stack.pop();
      ls.deferedClosed.v++;
    }
  } else if (tok === "{" && hasTop(stack, ["WANTRECORDORSTAR"])) {
    ls.delimType = DELIM_OPEN_CONTD;
  } else if (tok === "{") {
    ls.deferedOpened.o++;
    stack.push(state.maybeShorthandLambda ? "BRACEDEXPR" : "BRACEDEXPR_NOLAMBDA");
    ls.delimType = DELIM_OPENING;
  } else if (tok === "}" && hasTop(stack, ["WANTRECORDORSTAR"])) {
    if (firstTokenInLine) ls.curClosed.s++;
    else ls.deferedClosed.s++;
    stack.pop(); // WANTRECORDORSTAR
    stack.pop(); // PROVIDETYPES
    ls.delimType = DELIM_CLOSING;
  } else if (tok === "}") {
    ls.delimType = DELIM_CLOSING;
    if (firstTokenInLine) ls.curClosed.o++;
    else ls.deferedClosed.o++;
    if (hasTop(stack, "FIELD")) {
      stack.pop();
      closeOne(ls, "f");
    }
    if (
      hasTop(stack, "OBJECT") ||
      hasTop(stack, "BRACEDEXPR") ||
      hasTop(stack, "BRACEDEXPR_NOLAMBDA") ||
      hasTop(stack, "TUPLE") ||
      hasTop(stack, "SHORTHANDLAMBDA")
    )
      stack.pop();
    while (hasTop(stack, "VAR")) {
      stack.pop();
      ls.deferedClosed.v++;
    }
  } else if (tok === "(") {
    ls.delimType = DELIM_OPENING;
    ls.deferedOpened.p++;
    if (hasTop(stack, "WANTOPENPAREN")) {
      stack.pop();
    } else if (hasTop(stack, "BRACEDEXPR")) {
      stack.pop();
      stack.push("SHORTHANDLAMBDA", "WANTCOLONORBLOCK");
    } else if (hasTop(stack, "OBJECT") || hasTop(stack, "SHARED")) {
      stack.push("FUN", "WANTCOLONORBLOCK");
      ls.deferedOpened.fn++;
    } else {
      stack.push("WANTCLOSEPAREN");
    }
  } else if (tok === ")") {
    ls.delimType = DELIM_CLOSING;
    closeOne(ls, "p", "deferedClosed");
    if (hasTop(stack, "WANTCLOSEPAREN")) stack.pop();
    while (hasTop(stack, "VAR")) {
      stack.pop();
      ls.deferedClosed.v++;
    }
  } else if (tok === "end") {
    ls.delimType = DELIM_CLOSING;
    closeEnd(ls);
  } else if (
    tok === "*" &&
    (hasTop(stack, ["WANTCOLONORSTAR", "PROVIDE"]) ||
      hasTop(stack, ["WANTRECORDORSTAR", "PROVIDETYPES"]))
  ) {
    ls.deferedClosed.s++;
    ls.delimType = DELIM_CLOSING;
    stack.pop(); // WANTCOLONORSTAR / WANTRECORDORSTAR
    stack.pop(); // PROVIDE / PROVIDETYPES
  } else if (tok === "include from") {
    ls.deferedOpened.s++;
    ls.delimType = DELIM_OPENING;
    stack.push("INCLUDEFROM");
  } else if (tok === "provide from") {
    ls.deferedOpened.s++;
    ls.delimType = DELIM_OPENING;
    stack.push("PROVIDEFROM");
  } else if (tok === "provide-types") {
    ls.deferedOpened.s++;
    ls.delimType = DELIM_OPENING;
    stack.push("PROVIDETYPES", "WANTRECORDORSTAR");
  } else if (tok === "include") {
    ls.deferedOpened.s++;
    ls.delimType = DELIM_OPENING;
    stack.push("INCLUDE");
  } else if (tok === "import") {
    ls.deferedOpened.s++;
    ls.delimType = DELIM_OPENING;
    stack.push("IMPORT", "WANTFROMORAS");
  } else if ((tok === "from" || tok === "as") && hasTop(stack, ["WANTFROMORAS"])) {
    stack.pop();
  } else if (tok === "name" && hasTop(stack, ["INCLUDE"])) {
    ls.deferedClosed.s++;
    ls.delimType = DELIM_CLOSING;
    stack.pop();
  } else if (
    tok === "name" &&
    (hasTop(stack, ["INCLUDEFROM"]) || hasTop(stack, ["PROVIDEFROM"]))
  ) {
    ls.delimType = DELIM_OPEN_CONTD;
    stack.push(top(stack) + "BODY", "WANTCOLON"); // INCLUDEFROMBODY / PROVIDEFROMBODY
  } else if (tok === "name" && hasTop(stack, ["IMPORT"])) {
    ls.deferedClosed.s++;
    ls.delimType = DELIM_CLOSING;
    stack.pop();
  }

  if (stream.match(/\s*$/, false)) {
    // the end of the line: what is closed and opened counts from the next one
    addCounts(ls.nestingsAtLineStart, ls.curOpened);
    subCounts(ls.nestingsAtLineStart, ls.curClosed);
    while (hasTop(stack, "VAR")) {
      stack.pop();
      ls.curClosed.v++;
    }
    addCounts(ls.nestingsAtLineEnd, ls.curOpened);
    addCounts(ls.nestingsAtLineEnd, ls.deferedOpened);
    subCounts(ls.nestingsAtLineEnd, ls.curClosed);
    subCounts(ls.nestingsAtLineEnd, ls.deferedClosed);
    ls.tokens = stack.slice();
    clearCounts(ls.curOpened);
    clearCounts(ls.deferedOpened);
    clearCounts(ls.curClosed);
    clearCounts(ls.deferedClosed);
  }
}

/** an `end`: close what is open down to the first block `end` closes */
function closeEnd(ls: LineState) {
  const stack = ls.tokens;
  if (hasTop(stack, ["FIELD", "OBJECT", "DATA"])) {
    // (`data A: | a with: b: 2 end`: the field `b` is closed by the `end`)
    ls.curClosed.f++;
    stack.pop();
    stack.pop();
  } else if (hasTop(stack, ["OBJECT", "DATA"])) {
    stack.pop();
  } else if (
    hasTop(stack, ["TABLEROW", "TABLE"]) ||
    hasTop(stack, ["LOADTABLESPEC", "LOADTABLE"])
  ) {
    stack.pop();
    ls.curClosed.o++;
  }
  let t = top(stack);
  let stillUnclosed = true;
  while (stillUnclosed && stack.length) {
    // (counted, and not closed by `end`: the loop goes on to what is below it)
    if (t === "OBJECT" || t === "ARRAY") closeOne(ls, "o");
    else if (t === "WANTCLOSEPAREN") closeOne(ls, "p");
    else if (t === "FIELD") closeOne(ls, "f");
    else if (t === "VAR") closeOne(ls, "v");
    else if (t === "PROVIDE" || t === "INCLUDEFROM") closeOne(ls, "s");
    else if (t === "INCLUDEFROMBODY" || t === "PROVIDEFROMBODY") {
      closeOne(ls, "s");
      stack.pop(); // (one more: INCLUDEFROM / PROVIDEFROM is then on top)
    }
    // (counted, and closed by `end`)
    else if (CLOSED_BY_END.has(t)) {
      closeOne(ls, "fn");
      stillUnclosed = false;
    } else if (t === "CASES" || t === "IFCOND") {
      closeOne(ls, "c");
      stillUnclosed = false;
    } else if (t === "DATA") {
      closeOne(ls, "d");
      stillUnclosed = false;
    } else if (t === "SHARED" || t === "CHECK") {
      closeOne(ls, "s");
      stillUnclosed = false;
    } else if (t === "TRY") {
      closeOne(ls, "t");
      stillUnclosed = false;
    } else if (t === "EXCEPT") {
      closeOne(ls, "e");
      stillUnclosed = false;
    } else if (t === "GRAPH") {
      closeOne(ls, "g");
      stillUnclosed = false;
    }
    stack.pop();
    t = top(stack);
  }
}

// ─── the stream parser ───────────────────────────────────────────────────────────────────────────────

const newState = (): PyretState => ({
  tokenizer: tokenBase,
  inString: false,
  commentNestingDepth: 0,
  lineState: {
    tokens: [],
    nestingsAtLineStart: zero(),
    nestingsAtLineEnd: zero(),
    deferedOpened: zero(),
    curOpened: zero(),
    deferedClosed: zero(),
    curClosed: zero(),
    delimType: DELIM_NONE,
  },
  sol: true,
});

/** the column a line that begins with `textAfter` indents to, after the lines before it (whose state is `before`) */
function indent(
  before: PyretState,
  textAfter: string,
  cx: IndentContext
): number {
  const unit = cx.unit;
  const stream = new StringStream(textAfter, cx.state.tabSize, unit);
  let sol = true;
  const inString = before.inString;
  const state = copyState(before);
  if (state.commentNestingDepth > 0)
    state.lineState.nestingsAtLineStart = copyCounts(
      state.lineState.nestingsAtLineEnd
    );
  if (/^\s*$/.test(textAfter)) {
    state.lineState.nestingsAtLineStart = copyCounts(
      state.lineState.nestingsAtLineEnd
    );
  } else {
    // read the line, to see what it closes before it starts
    while (!stream.eol()) {
      const style = state.tokenizer(stream, state);
      if (style !== IGNORED_SPACE) {
        parse(sol, state, stream, style);
        sol = false;
      }
    }
  }
  const spec = state.lineState.nestingsAtLineStart;
  let n = 0;
  for (const k of COUNT_KEYS) n += (spec[k] || 0) * INDENTATION[k];
  if (spec.comments > 0 || inString !== false) {
    // in a block comment or a ``` string: leave the line where it is; at the start of one, under the opening
    const have = cx.lineIndent((cx as unknown as { pos: number }).pos);
    if (have > 0) return have;
    if (inString !== false) return inString;
    return n * unit;
  }
  // a `|` of a data definition sits one nesting out
  if (/^\|([^#]|$)/.test(textAfter)) return (n - 1) * unit;
  return n * unit;
}

/** the characters after which a line is indented again as it is typed: the end of `end` and `else`, a `:`, `|`, `.`, a closing bracket, an operator and a space... */
const ELECTRIC_INPUT = /(?:[de.\]}|:]|\|#|[-enst*+/=<>^~]\s|is%|is-not%)$/;

export const pyretParser: StreamParser<PyretState> = {
  name: "pyret",
  startState: newState,
  copyState,
  blankLine(state) {
    state.lineState.nestingsAtLineStart = copyCounts(
      state.lineState.nestingsAtLineEnd
    );
  },
  token(stream, state) {
    if (!state.sol && stream.sol()) state.sol = true;
    const style = state.tokenizer(stream, state);
    if (style === IGNORED_SPACE) return null;
    parse(state.sol, state, stream, style);
    state.sol = false;
    return style;
  },
  indent,
  languageData: {
    commentTokens: { line: "#", block: { open: "#|", close: "|#" } },
    indentOnInput: ELECTRIC_INPUT,
    closeBrackets: { brackets: ["(", "[", "{", '"', "'"] },
  },
};
