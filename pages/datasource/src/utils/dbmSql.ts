/**
 * 数据库管理页的 SQL 字面量与高亮工具。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯函数：值 → SQL 字面量、等值条件、
 * HTML 转义与轻量语法高亮。全部只依赖入参（关键字表读
 * {@code constants/dbmSql}），不碰页面状态。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { SQL_KEYWORDS } from "../constants/dbmSql";

/**
 * 值 → SQL 字面量。
 *
 * <p>NULL 必须还原为 NULL 关键字，包成 'null' 会把字符串写进库。</p>
 *
 * @param v 原始值
 */
export const sqlLiteral = (v: unknown): string => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
};

/**
 * 等值条件：NULL 只能用 IS NULL 比较，= 'null' 恒不成立。
 *
 * @param key 列名
 * @param v   比较值
 */
export const sqlWhereEq = (key: string, v: unknown): string =>
  v === null || v === undefined ? `${key} IS NULL` : `${key} = ${sqlLiteral(v)}`;

/** HTML 转义（高亮结果要经 v-html 渲染） */
export function sqlHtmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 轻量 SQL 语法高亮：字符串/反引号标识符/注释/数字/关键字上色 */
export function sqlHighlight(sql: string): string {
  if (!sql) return "";
  const re =
    /'([^'\\]|\\.)*'|`([^`\\]|\\.)*`|--[^\n]*|\/\*[\s\S]*?\*\/|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b/gi;
  let out = "";
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql)) !== null) {
    out += sqlHtmlEscape(sql.slice(last, m.index));
    const tok = m[0];
    let cls = "";
    if (tok.startsWith("'")) cls = "sql-str";
    else if (tok.startsWith("`")) cls = "sql-id";
    else if (tok.startsWith("--") || tok.startsWith("/*")) cls = "sql-com";
    else if (/^\d/.test(tok)) cls = "sql-num";
    else if (SQL_KEYWORDS.has(tok.toUpperCase())) cls = "sql-kw";
    out += cls ? `<span class="${cls}">${sqlHtmlEscape(tok)}</span>` : sqlHtmlEscape(tok);
    last = re.lastIndex;
  }
  out += sqlHtmlEscape(sql.slice(last));
  return out;
}
