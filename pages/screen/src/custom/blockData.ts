/**
 * 区块数据提取工具：把接口 / SQL 返回的载荷规整成区块可消费的「记录数组」，
 * 并按配置的字段名 / 取值路径提取展示值。
 *
 * <p>遵守「禁止 mock」口径：提取不到就返回空，由区块自行显示空态 / 错误态，
 * 不伪造数据。</p>
 *
 * @author CH
 * @since 4.0.0.53
 */
import type { BigscreenBlock } from "./types";

/** 按 {@code "a.b.c"} 路径取嵌套值；path 为空返回原值 */
export function pickValue(obj: unknown, path?: string): unknown {
  if (!path) {
    return obj;
  }
  let current: unknown = obj;
  for (const key of path.split(".")) {
    if (current && typeof current === "object" && key in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  return current;
}

/** 列表型区块单条记录 */
export type BlockRecord = Record<string, unknown>;

/** 把 SQL 查询结果的 {columns, rows} 转成对象数组 */
export function rowsToRecords(columns: unknown, rows: unknown): BlockRecord[] {
  if (!Array.isArray(columns) || !Array.isArray(rows)) {
    return [];
  }
  const names = columns.map((column, index) =>
    typeof column === "string" && column.trim() ? column.trim() : `col_${index}`,
  );
  return rows
    .filter((row): row is unknown[] => Array.isArray(row))
    .map((row) => {
      const record: BlockRecord = {};
      names.forEach((name, index) => {
        record[name] = row[index];
      });
      return record;
    });
}

/**
 * 从任意载荷提取记录数组：
 * - 数组 → 直接用（元素须为对象）；
 * - {columns, rows}（后端受限查询结果）→ rowsToRecords；
 * - 信封 {data: ...} / {list: ...} / {rows: ...} → 剥一层后递归；
 * - 其余 → 空数组。
 */
export function extractRecords(payload: unknown, depth = 0): BlockRecord[] {
  if (depth > 4 || payload === null || payload === undefined) {
    return [];
  }
  if (Array.isArray(payload)) {
    return payload.filter((item): item is BlockRecord => !!item && typeof item === "object" && !Array.isArray(item));
  }
  if (typeof payload !== "object") {
    return [];
  }
  const obj = payload as Record<string, unknown>;
  if (Array.isArray(obj.columns) && Array.isArray(obj.rows)) {
    return rowsToRecords(obj.columns, obj.rows);
  }
  for (const key of ["data", "list", "rows", "items", "records"]) {
    if (key in obj) {
      const extracted = extractRecords(obj[key], depth + 1);
      if (extracted.length) {
        return extracted;
      }
    }
  }
  return [];
}

/** 按区块配置从记录里取「类别」文本（labelKey 优先，退化为首列之外的首个字符串字段） */
export function recordLabel(record: BlockRecord, labelKey?: string): string {
  const value = pickValue(record, labelKey);
  if (value !== undefined && value !== null && value !== "") {
    return String(value);
  }
  const fallback = Object.entries(record).find(
    ([key, candidate]) => key !== "__row" && typeof candidate !== "number" && candidate !== null && candidate !== "",
  );
  return fallback ? String(fallback[1]) : "-";
}

/** 按区块配置从记录里取「数值」（valueKey / valuePath），非有限数字返回 null */
export function recordNumber(record: BlockRecord, keys?: string[]): number | null {
  for (const key of keys ?? []) {
    if (!key) {
      continue;
    }
    const value = pickValue(record, key);
    const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (Number.isFinite(num)) {
      return num;
    }
  }
  return null;
}

/** 区块数值字段的候选键（valueKey 优先，兼容 valuePath） */
export function numberKeys(block: BigscreenBlock): string[] {
  return [block.options?.valueKey, block.options?.valuePath].filter((key): key is string => !!key);
}

/** 从记录数组提取「类别 + 数值」序列（过滤无效行） */
export function extractSeries(
  records: BlockRecord[],
  block: BigscreenBlock,
): { label: string; value: number }[] {
  const series: { label: string; value: number }[] = [];
  for (const record of records) {
    const value = recordNumber(record, numberKeys(block));
    if (value === null) {
      continue;
    }
    series.push({ label: recordLabel(record, block.options?.labelKey), value });
  }
  return series;
}

/** 数值展示格式化：整数直接显示，小数最多保留 2 位 */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return "--";
  }
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}
