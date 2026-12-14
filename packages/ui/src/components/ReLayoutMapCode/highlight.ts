/**
 * 轻量词法分段（无外部依赖）：按行产出 [文本, 语义]，供 ReLayoutMapCode 上色。
 *
 * 覆盖 Java 演示所需：注释（含跨行块注释状态由调用方按行喂入）、字符串、
 * 注解、关键字、类型名（首字母大写）、函数名（标识符后跟 '('）、数字、属性（点后字段）。
 * 这不是完整解析器，宿主仍可直接传 `segments` 覆盖本结果。
 */

export type ReLayoutTokenKind =
  | "keyword"
  | "function"
  | "builtin"
  | "string"
  | "number"
  | "comment"
  | "decorator"
  | "property"
  | "text";

export type ReLayoutToken = [string, ReLayoutTokenKind];

const KEYWORDS = new Set([
  "package", "import", "public", "private", "protected", "class", "interface", "enum",
  "extends", "implements", "static", "final", "abstract", "synchronized", "volatile",
  "transient", "native", "throws", "throw", "try", "catch", "finally", "return", "new",
  "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "instanceof",
  "void", "int", "long", "short", "byte", "boolean", "char", "float", "double", "var",
  "this", "super", "null", "true", "false", "const", "goto", "assert", "record", "sealed", "permits",
]);

const BUILTINS = new Set([
  "String", "Object", "List", "Map", "Set", "Collection", "Optional", "StringBuilder",
  "StringBuffer", "Integer", "Long", "Boolean", "Double", "Float", "Character", "Byte",
]);

interface State {
  inBlockComment: boolean;
}

/** 对单行做词法切分；`state` 跨行携带块注释状态（原地修改）。 */
export function tokenizeLine(text: string, state: State = { inBlockComment: false }): ReLayoutToken[] {
  const tokens: ReLayoutToken[] = [];
  let i = 0;
  const push = (value: string, kind: ReLayoutTokenKind) => {
    if (!value) return;
    const last = tokens[tokens.length - 1];
    if (last && last[1] === kind) last[0] += value;
    else tokens.push([value, kind]);
  };

  while (i < text.length) {
    if (state.inBlockComment) {
      const end = text.indexOf("*/", i);
      if (end < 0) {
        push(text.slice(i), "comment");
        i = text.length;
      } else {
        push(text.slice(i, end + 2), "comment");
        i = end + 2;
        state.inBlockComment = false;
      }
      continue;
    }

    const ch = text[i]!;
    const rest = text.slice(i);

    // 行注释
    if (rest.startsWith("//")) {
      push(rest, "comment");
      break;
    }
    // 块注释
    if (rest.startsWith("/*")) {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) {
        push(rest, "comment");
        state.inBlockComment = true;
        break;
      }
      push(text.slice(i, end + 2), "comment");
      i = end + 2;
      continue;
    }
    // 字符串 / 字符字面量
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "\\") j += 2;
        else if (text[j] === ch) { j += 1; break; }
        else j += 1;
      }
      push(text.slice(i, Math.min(j, text.length)), "string");
      i = j;
      continue;
    }
    // 注解
    if (ch === "@") {
      const m = /^@[A-Za-z_$][\w$]*/.exec(rest);
      if (m) {
        push(m[0], "decorator");
        i += m[0].length;
        continue;
      }
    }
    // 数字
    if (/[0-9]/.test(ch)) {
      const m = /^[0-9][0-9_]*(?:\.[0-9_]+)?(?:[eE][+-]?[0-9]+)?[fFdDlL]?/.exec(rest);
      if (m) {
        push(m[0], "number");
        i += m[0].length;
        continue;
      }
    }
    // 标识符
    if (/[A-Za-z_$]/.test(ch)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(rest)!;
      const word = m[0];
      const after = text[i + word.length] ?? "";
      const before = tokens.length ? tokens[tokens.length - 1]![0].trimEnd() : "";
      if (KEYWORDS.has(word)) push(word, "keyword");
      else if (BUILTINS.has(word)) push(word, "builtin");
      else if (after === "(") push(word, "function");
      else if (before.endsWith(".") && /^[a-z]/.test(word)) push(word, "property");
      else if (/^[A-Z]/.test(word)) push(word, "builtin");
      else push(word, "text");
      i += word.length;
      continue;
    }
    // 其余单字符归并为 text（空白、标点）
    push(ch, "text");
    i += 1;
  }

  return tokens.length ? tokens : [[text || " ", "text"]];
}

/** 对整段文本逐行分词（块注释状态跨行延续）。 */
export function tokenizeLines(texts: string[]): ReLayoutToken[][] {
  const state: State = { inBlockComment: false };
  return texts.map((text) => tokenizeLine(text, state));
}

/** 内置轻量高亮提供者：组件默认注入它；宿主可替换为自有词法/插件实现。 */
export const builtinHighlightProvider: {
  tokenizeLines(texts: string[], language?: string): ReLayoutToken[][];
} = {
  tokenizeLines(texts: string[]) {
    return tokenizeLines(texts);
  },
};
