/**
 * 数据源运行时管理页纯工具函数（无 Vue 响应式依赖）。
 *
 * <p>A1 页签拆分时自 DsHubView 抽出，供页面、面板与组合式函数共用。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import type { DsQueryResult } from "./api/dsHubApi";

/** INTERVAL 算法支持的时间粒度 */
export const TIME_UNITS = ["YEAR", "QUARTER", "MONTH", "WEEK", "DAY", "HOUR"] as const;

/** 时间戳 → yyyy-MM-dd HH:mm:ss（空值显示 -） */
export function fmtTime(epoch?: number | null): string {
  if (!epoch) return "-";
  const d = new Date(epoch);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 统一错误文案 */
export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** B5：乐观锁冲突（配置已被他人修改）判别 */
export function isConcurrencyConflict(e: unknown): boolean {
  return errMsg(e).includes("已被他人修改");
}

/** 正则元字符转义（删除确认按名称精确匹配用） */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 将 Blob 触发浏览器下载（CSV 导出 / 配置导出共用） */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** 文件名时间戳：yyyyMMdd-HHmmss */
export function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** EXPLAIN 语句按执行计划样式呈现（A2） */
export function isExplainSql(sql: string): boolean {
  return sql.trim().toUpperCase().startsWith("EXPLAIN");
}

/** A2：SQL 试跑结果导出 CSV（纯前端生成，带 BOM 便于 Excel 识别 UTF-8） */
export function exportQueryCsv(result: DsQueryResult | null, name: string) {
  if (!result) return;
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [result.columns.map(esc).join(",")];
  for (const row of result.rows) {
    lines.push(row.map(esc).join(","));
  }
  lines.push(`# ${name}：${result.rowCount} 行 · ${result.elapsedMs}ms · 导出于 ${stamp()}`);
  downloadBlob(new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" }),
    `${name}-${stamp()}.csv`);
}

/** A8：最近刷新结果文案 → 标签色调（刷新失败红、有效绿、无启用/摘除灰、其余琥珀） */
export function refreshTone(text?: string | null): "success" | "warning" | "danger" | "info" {
  const t = text ?? "";
  if (t.startsWith("刷新失败")) return "danger";
  if (t.startsWith("有效")) return "success";
  if (t.includes("无启用") || t.includes("已摘除")) return "info";
  return "warning";
}
