/** CSV 导出助手：纯前端拼装文本，数据来自真实接口分页拉取。 */

export function stampSuffix(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export interface CsvColumn<T> {
  title: string;
  value: (row: T) => unknown;
}

/** 逐页拉取全部数据（上限 100 页，防止无限循环）。 */
export async function collectAll<T>(
  loader: (page: number, size: number) => Promise<{ data: T[]; total: number }>,
  pageSize = 200,
): Promise<{ rows: T[]; total: number; truncated: boolean }> {
  const all: T[] = [];
  let total = 0;
  const cap = 5000;
  for (let page = 1; page <= 100; page += 1) {
    const result = await loader(page, pageSize);
    const rows = result.data ?? [];
    total = result.total ?? all.length;
    all.push(...rows);
    if (all.length >= cap) break;
    if (rows.length < pageSize || all.length >= total) break;
  }
  return { rows: all, total, truncated: all.length >= cap && total > cap };
}

const escapeCell = (value: unknown): string => {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
};

/** 下载 CSV（带 UTF-8 BOM，Excel 可直接打开中文）。 */
export function downloadCsv<T>(filename: string, columns: Array<CsvColumn<T>>, rows: T[]): void {
  const header = columns.map((column) => escapeCell(column.title)).join(",");
  const body = rows.map((row) => columns.map((column) => escapeCell(column.value(row))).join(",")).join("\r\n");
  const blob = new Blob([`\uFEFF${header}\r\n${body}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
