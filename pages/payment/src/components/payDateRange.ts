/** 日期区间快捷项（Element Plus daterange shortcuts 形态）。 */
const today = () => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getTime() + 86400000 - 1000);
  return [start, end];
};
const days = (count: number) => {
  const end = new Date();
  const start = new Date(end.getTime() - count * 86400000);
  return [start, end];
};

export const DATE_RANGE_SHORTCUTS = [
  { text: "今天", value: today },
  { text: "近 7 天", value: () => days(7) },
  { text: "近 30 天", value: () => days(30) },
  { text: "近 90 天", value: () => days(90) },
];

const fmt = (value: Date | string): string => {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

/** 日期区间 → 后端 startTime / endTime 参数。 */
export function dateRangeParams(range: unknown): Record<string, string> {
  if (!Array.isArray(range) || range.length < 2 || !range[0] || !range[1]) return {};
  const start = fmt(range[0] as Date | string);
  const end = fmt(range[1] as Date | string);
  return start && end ? { startTime: start, endTime: end } : {};
}
