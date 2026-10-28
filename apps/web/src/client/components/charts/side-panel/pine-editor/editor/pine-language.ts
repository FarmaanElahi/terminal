/**
 * Pine Script v5/v6 tokenizer for CodeMirror. A lexical highlighter, not a
 * parser: PineTS remains the authority on compile errors.
 */
import { StreamLanguage, type StreamParser } from "@codemirror/language";

const KEYWORDS = new Set([
  "and", "as", "break", "by", "continue", "else", "export", "for", "if", "import",
  "in", "indicator", "library", "method", "not", "or", "series", "simple", "strategy",
  "switch", "to", "type", "var", "varip", "while",
]);

const TYPES = new Set([
  "array", "bool", "box", "color", "float", "int", "label", "line", "linefill",
  "map", "matrix", "polyline", "string", "table",
]);

const NAMESPACES = new Set([
  "array", "barstate", "box", "chart", "color", "input", "label", "line", "linefill",
  "map", "math", "matrix", "plot", "polyline", "request", "runtime", "session",
  "str", "strategy", "syminfo", "ta", "table", "ticker", "time", "timeframe",
]);

const BLOCK_STARTERS = new Set(["if", "else", "for", "while", "switch", "type", "method"]);

interface PineState {
  afterDot: boolean;
  lineIndent: number;
  opened: boolean;
  atLineStart: boolean;
}

export const pineParser: StreamParser<PineState> = {
  startState: () => ({ afterDot: false, lineIndent: 0, opened: false, atLineStart: true }),

  token(stream, state) {
    if (stream.pos === 0) state.atLineStart = true;
    if (stream.eatSpace()) return null;

    if (state.atLineStart) {
      const line = stream.string;
      state.lineIndent = /^\s*/.exec(line)?.[0].length ?? 0;
      state.opened = false;
      state.atLineStart = false;
    }

    if (stream.match("//")) {
      stream.skipToEnd();
      return "comment";
    }

    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^'\\]|\\.)*'?/)) {
      state.afterDot = false;
      return "string";
    }

    if (stream.match(/^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i)) {
      state.afterDot = false;
      return "number";
    }

    const wordMatch = stream.match(/^[A-Za-z_]\w*/);
    if (wordMatch) {
      const word = stream.current();
      const firstOnLine = state.lineIndent >= 0 && stream.string.slice(0, stream.start).trim() === "";
      state.afterDot = false;

      if (word === "true" || word === "false") return "bool";
      if (word === "na") return "null";
      if (KEYWORDS.has(word)) {
        if (firstOnLine && BLOCK_STARTERS.has(word)) state.opened = true;
        return "keyword";
      }
      if (TYPES.has(word)) return "typeName";
      if (NAMESPACES.has(word)) return "namespace";
      return stream.peek() === "(" ? "function(variableName)" : "variableName";
    }

    if (stream.match("=>")) {
      const rest = stream.string.slice(stream.pos).trim();
      if (rest === "" || rest.startsWith("//")) state.opened = true;
      return "operator";
    }

    if (stream.match(".")) {
      state.afterDot = true;
      return "operator";
    }

    if (stream.match(/^(?:==|!=|<=|>=|:=|[-+*/%<>=?:])/)) {
      state.afterDot = false;
      return "operator";
    }

    state.afterDot = false;
    stream.next();
    return null;
  },

  indent(state, textAfter) {
    const dedent = /^\s*(else|else\s+if)\b/.test(textAfter);
    return Math.max(0, state.lineIndent + (state.opened ? 4 : 0) - (dedent ? 4 : 0));
  },

  languageData: {
    commentTokens: { line: "//" },
    closeBrackets: { brackets: ["(", "[", "{", "'", '"'] },
    indentOnInput: /^\s*(else|else\s+if)\b/,
  },
};

export const pineLanguage = StreamLanguage.define(pineParser);
