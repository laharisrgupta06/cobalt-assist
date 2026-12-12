/**
 * Line tokenizer for fixed-format COBOL (column-aware, which Monarch cannot express): sequence area (1-6), indicator (7), Area A/B (8-72) and the
 * identification area (73-80). Comment lines have `*` or `/` in column 7.
 */
import type * as Monaco from "monaco-editor";
import { registerEditorThemes } from "./themes";

export const COBOL_ID = "cobol";

const KEYWORDS = [
  "ACCEPT",
  "ACCESS",
  "ADD",
  "ADVANCING",
  "AFTER",
  "ALL",
  "ALSO",
  "AND",
  "ARE",
  "AREA",
  "ASCENDING",
  "ASSIGN",
  "AT",
  "AUTHOR",
  "BEFORE",
  "BINARY",
  "BLANK",
  "BY",
  "CALL",
  "CANCEL",
  "CLOSE",
  "COMP",
  "COMP-3",
  "COMPUTATIONAL",
  "COMPUTE",
  "CONFIGURATION",
  "CONTINUE",
  "COPY",
  "CORRESPONDING",
  "DATA",
  "DELETE",
  "DELIMITED",
  "DEPENDING",
  "DESCENDING",
  "DISPLAY",
  "DIVIDE",
  "DIVISION",
  "DOWN",
  "ELSE",
  "END",
  "END-ADD",
  "END-CALL",
  "END-COMPUTE",
  "END-DIVIDE",
  "END-EVALUATE",
  "END-IF",
  "END-MULTIPLY",
  "END-PERFORM",
  "END-READ",
  "END-SEARCH",
  "END-STRING",
  "END-SUBTRACT",
  "END-UNSTRING",
  "END-WRITE",
  "ENVIRONMENT",
  "EQUAL",
  "EVALUATE",
  "EXIT",
  "EXTEND",
  "FD",
  "FILE",
  "FILE-CONTROL",
  "FILLER",
  "FOR",
  "FROM",
  "GIVING",
  "GO",
  "GOBACK",
  "GREATER",
  "IDENTIFICATION",
  "IF",
  "IN",
  "INDEXED",
  "INITIALIZE",
  "INPUT",
  "INPUT-OUTPUT",
  "INSPECT",
  "INTO",
  "INVALID",
  "IS",
  "JUST",
  "JUSTIFIED",
  "KEY",
  "LABEL",
  "LESS",
  "LINE",
  "LINKAGE",
  "LOCAL-STORAGE",
  "MOVE",
  "MULTIPLY",
  "NEXT",
  "NOT",
  "OCCURS",
  "OF",
  "OFF",
  "ON",
  "OPEN",
  "OR",
  "ORGANIZATION",
  "OTHER",
  "OUTPUT",
  "PERFORM",
  "PIC",
  "PICTURE",
  "PROCEDURE",
  "PROGRAM",
  "PROGRAM-ID",
  "READ",
  "RECORD",
  "REDEFINES",
  "RELEASE",
  "REMAINDER",
  "REPLACING",
  "RETURN",
  "REWRITE",
  "ROUNDED",
  "RUN",
  "SEARCH",
  "SECTION",
  "SELECT",
  "SENTENCE",
  "SEQUENTIAL",
  "SET",
  "SIGN",
  "SIZE",
  "SORT",
  "SOURCE-COMPUTER",
  "STATUS",
  "STOP",
  "STRING",
  "SUBTRACT",
  "THAN",
  "THEN",
  "THROUGH",
  "THRU",
  "TIMES",
  "TO",
  "UNSTRING",
  "UNTIL",
  "UP",
  "UPON",
  "USAGE",
  "USING",
  "VALUE",
  "VALUES",
  "VARYING",
  "WHEN",
  "WITH",
  "WORKING-STORAGE",
  "WRITE",
];
const CONSTANTS = [
  "ZERO",
  "ZEROS",
  "ZEROES",
  "SPACE",
  "SPACES",
  "HIGH-VALUE",
  "HIGH-VALUES",
  "LOW-VALUE",
  "LOW-VALUES",
  "QUOTE",
  "QUOTES",
  "NULL",
  "NULLS",
  "TRUE",
  "FALSE",
];

const KW = new Set(KEYWORDS);
const CONST = new Set(CONSTANTS);

const INITIAL: Monaco.languages.IState = {
  clone: () => INITIAL,
  equals: (other) => other === INITIAL,
};

interface Tok {
  startIndex: number;
  scopes: string;
}

/** Tokenize one source line. Exported for tests. */
export function tokenizeLine(line: string): Tok[] {
  const out: Tok[] = [];
  const push = (startIndex: number, scopes: string) => {
    if (out.at(-1)?.scopes !== scopes) out.push({ startIndex, scopes });
  };
  if (line.length === 0) return out;
  push(0, "sequence");
  if (line.length <= 6) return out;
  const ind = line[6] ?? " ";
  if (ind === "*" || ind === "/") {
    push(6, "comment");
    return out;
  }
  if (ind === "D" || ind === "d") {
    push(6, "comment.debug");
    return out;
  }
  push(6, ind === "-" ? "operator" : "");
  const end = Math.min(line.length, 72);
  let i = 7;
  let picNext = false;
  while (i < end) {
    const ch = line[i] ?? "";
    if (ch === " ") {
      push(i, "");
      i++;
      continue;
    }
    if (ch === "*" && line[i + 1] === ">") {
      push(i, "comment");
      i = end;
      break;
    }
    if (picNext && /^IS\b/i.test(line.slice(i, i + 3))) {
      push(i, "keyword");
      i += 2;
      continue;
    }
    if (picNext) {
      let j = i;
      while (
        j < end &&
        line[j] !== " " &&
        !(line[j] === "." && (j + 1 >= end || line[j + 1] === " "))
      )
        j++;
      push(i, "type.pic");
      i = j;
      picNext = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < end && line[j] !== ch) j++;
      push(i, "string");
      i = Math.min(end, j + 1);
      continue;
    }
    const word = /^[A-Za-z0-9][A-Za-z0-9-]*/.exec(line.slice(i, end));
    if (word) {
      const w = word[0].replace(/-+$/, "") || word[0];
      const up = w.toUpperCase();
      let scope = "identifier";
      if (/^\d+$/.test(w)) {
        const prev = line.slice(7, i).trim();
        scope = prev === "" && /^(0?[1-9]|[1-4]\d|66|77|88)$/.test(w) ? "number.level" : "number";
      } else if (KW.has(up)) scope = "keyword";
      else if (CONST.has(up)) scope = "constant";
      push(i, scope);
      if (up === "PIC" || up === "PICTURE") picNext = true;
      i += w.length;
      continue;
    }
    if (/[.,()]/.test(ch)) push(i, "delimiter");
    else if (/[=<>+\-*/]/.test(ch)) push(i, "operator");
    else push(i, "");
    i++;
  }
  if (line.length > 72) push(72, "comment.ident");
  return out;
}

export function registerCobol(monaco: typeof Monaco): void {
  if (monaco.languages.getLanguages().some((l) => l.id === COBOL_ID)) return;
  monaco.languages.register({
    id: COBOL_ID,
    extensions: [".cbl", ".cob", ".cpy"],
    aliases: ["COBOL"],
  });
  monaco.languages.setLanguageConfiguration(COBOL_ID, {
    wordPattern: /[A-Za-z0-9][A-Za-z0-9-]*[A-Za-z0-9]|[A-Za-z0-9]/,
    brackets: [["(", ")"]],
    autoClosingPairs: [
      { open: "(", close: ")" },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
  });
  monaco.languages.setTokensProvider(COBOL_ID, {
    getInitialState: () => INITIAL,
    tokenize: (line) => ({ tokens: tokenizeLine(line), endState: INITIAL }),
  });
  registerEditorThemes(monaco);
}
