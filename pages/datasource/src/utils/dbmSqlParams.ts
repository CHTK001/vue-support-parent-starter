/**
 * SQL 参数名扫描（前端兜底）。
 *
 * <p>正常情况下由后端 {@code /ms/monitor/db/scan-params} 使用
 * {@code SqlParameterBinder#requiredNames} 扫描，保证「提示哪些参数」与
 * 「执行时替换哪些参数」完全同源。老后端没有该扫描端点时，这里提供一份
 * 只做 UI 提示的保守扫描：跳过字符串、标识符与注释，只在代码区间识别
 * {@code ${name}}。真正的参数替换仍由后端执行，前端不把值拼进 SQL。</p>
 *
 * <p>扫描是纯文本、无数据库访问；变量名与后端一致：
 * 字母或下划线开头，后续只允许字母、数字、下划线。</p>
 *
 * @param sql 待扫描 SQL
 * @returns 按出现顺序去重的变量名
 */
export function scanSqlParamNames(sql: string): string[] {
  const names = new Set<string>();
  const text = sql ?? "";
  const placeholder = /^[A-Za-z_][A-Za-z0-9_]*$/;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    // 单引号字符串：SQL 用两个连续单引号转义，反斜杠转义按 MySQL 等方言保守跳过。
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < text.length) {
        if (text[i] === "\\") {
          i += 2;
          continue;
        }
        if (text[i] === quote) {
          if (text[i + 1] === quote) {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // -- 行注释
    if (ch === "-" && next === "-") {
      i += 2;
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }

    // MySQL # 行注释
    if (ch === "#") {
      i += 1;
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }

    // /* 块注释 */
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i = Math.min(text.length, i + 2);
      continue;
    }

    // ${name}
    if (ch === "$" && next === "{") {
      const close = text.indexOf("}", i + 2);
      if (close > i + 2) {
        const name = text.slice(i + 2, close);
        if (placeholder.test(name)) names.add(name);
        i = close + 1;
        continue;
      }
    }

    i += 1;
  }

  return [...names];
}
