/**
 * 底部通用栏与详情弹层的数值格式化（纯函数，缺失值一律返回「—」不冒充 0）。
 *
 * @author CH
 * @since 4.0.0.59
 */

export function fmt1(v: unknown): string {
  const n = Number(v);
  if (v == null || v === "" || !Number.isFinite(n)) return "—";
  return String(Math.round(n * 10) / 10);
}

export function fmtPct(v: unknown): string {
  const s = fmt1(v);
  return s === "—" ? s : `${s}%`;
}

/** KB/s → KB/s | MB/s | GB/s */
export function fmtRate(kb: unknown): string {
  const n = Number(kb);
  if (kb == null || !Number.isFinite(n) || n < 0) return "—";
  if (n >= 1024 * 1024) return `${Math.round((n / 1024 / 1024) * 10) / 10} GB/s`;
  if (n >= 1024) return `${Math.round((n / 1024) * 10) / 10} MB/s`;
  return `${Math.round(n)} KB/s`;
}

/** 字节 → B / KB / MB / GB */
export function fmtBytes(bytes: unknown): string {
  const n = Number(bytes);
  if (bytes == null || !Number.isFinite(n) || n < 0) return "—";
  if (n >= 1024 ** 4) return `${(n / 1024 ** 4).toFixed(2)} TB`;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${Math.round(n)} B`;
}

/** MB → GB（>=1024）否则 MB */
export function fmtMb(mb: unknown): string {
  const n = Number(mb);
  if (mb == null || !Number.isFinite(n) || n < 0) return "—";
  return n >= 1024 ? `${(n / 1024).toFixed(1)} GB` : `${Math.round(n)} MB`;
}

/** 字节 → GB（保留 1~2 位） */
export function fmtGbFromBytes(bytes: unknown, digits = 1): string {
  const n = Number(bytes);
  if (bytes == null || !Number.isFinite(n) || n < 0) return "—";
  return `${(n / 1024 ** 3).toFixed(digits)} GB`;
}

/** GHz / MHz */
export function fmtFreq(mhz: unknown): string {
  const n = Number(mhz);
  if (mhz == null || !Number.isFinite(n) || n <= 0) return "—";
  return n >= 1000 ? `${Math.round(n / 10) / 100} GHz` : `${Math.round(n)} MHz`;
}

/** 秒 → 「N 天 H 小时」 */
export function fmtUptimeShort(sec: unknown): string {
  const n = Number(sec);
  if (sec == null || !Number.isFinite(n) || n <= 0) return "—";
  const d = Math.floor(n / 86400);
  const h = Math.floor((n % 86400) / 3600);
  const m = Math.floor((n % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  return `${m} 分`;
}

/** 百分比裁剪 0..100（非数按 0） */
export function clampPct(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}
