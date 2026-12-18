/**
 * 性能页通用格式化（与 Argus `performance.rs` 的 `ghz / gb / fmt_cache / duration` 口径一致）。
 *
 * <p>通道给不出的值一律输出「—」（Argus 的 `format.missing`），不用 0 冒充。</p>
 */

/** 缺省占位（对齐 Argus `format.missing`） */
export const MISSING = "—";

/** 数值是否有效 */
export function fin(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** 截到 [0, max] */
export function clamp(v: number, max = 100): number {
  return Math.max(0, Math.min(max, v));
}

/** 取整上限（1 / 2 / 2.5 / 5 × 10^n 中不小于 v 的最小值），与 PerfChart 的量程口径一致 */
export function niceTop(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * base >= v) return m * base;
  }
  return 10 * base;
}

/** 整数千分位（Argus `theme::count`） */
export function fmtCount(v: unknown): string {
  if (!fin(v)) return MISSING;
  return Math.round(v).toLocaleString("en-US");
}

/** MHz → "1.19 GHz"（两位小数，Argus `ghz`） */
export function fmtGhz(mhz: unknown, digits = 2): string {
  if (!fin(mhz) || mhz <= 0) return MISSING;
  return `${(mhz / 1000).toFixed(digits)} GHz`;
}

/** MHz → "4006 MHz"（整数 MHz） */
export function fmtMhz(mhz: unknown): string {
  if (!fin(mhz) || mhz <= 0) return MISSING;
  return `${Math.round(mhz)} MHz`;
}

/** MB → "7.7 GB"（不足 1024 给 "812 MB"） */
export function fmtMb(mb: unknown): string {
  if (!fin(mb) || mb < 0) return MISSING;
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

/** 字节 → 人类可读（1 位小数，Argus `ByteUnit::cache` 风格："2.0 GB" / "209 MB"） */
export function fmtBytes(bytes: unknown): string {
  if (!fin(bytes) || bytes < 0) return MISSING;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

/** KB/s → "79 KB/s" / "2.7 MB/s"（Argus `net_rate` / 磁盘速率口径） */
export function fmtRate(kb: unknown): string {
  if (!fin(kb) || kb < 0) return MISSING;
  if (kb < 1024) return `${Math.round(kb)} KB/s`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB/s`;
  return `${(mb / 1024).toFixed(1)} GB/s`;
}

/** KB/s → "640 Kbps" / "22.3 Mbps"（吞吐副读数，按字节 × 8） */
export function fmtBitrate(kb: unknown): string {
  if (!fin(kb) || kb < 0) return MISSING;
  const kbps = kb * 8;
  if (kbps < 1000) return `${Math.round(kbps)} Kbps`;
  return `${(kbps / 1000).toFixed(1)} Mbps`;
}

/** "115.6 Mbps" / "1.0 Gbps" → 数值 Mbps（解析失败返回 null） */
export function parseLinkMbps(speed: unknown): number | null {
  const text = String(speed ?? "").trim();
  const m = text.match(/([\d.]+)\s*(Gbps|Mbps|Kbps)/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2].toLowerCase();
  if (unit === "gbps") return n * 1000;
  if (unit === "kbps") return n / 1000;
  return n;
}

/** 链路速度文案："1 Gbps (119.2 MB/s)" 风格由 [主文案, 副文案] 两段返回 */
export function fmtLinkSpeed(speed: unknown): { main: string; note: string } {
  const text = String(speed ?? "").trim();
  const mbps = parseLinkMbps(text);
  if (!text || mbps == null) return { main: text || MISSING, note: "" };
  const main = mbps >= 1000 ? `${(mbps / 1000).toFixed(mbps % 1000 === 0 ? 0 : 1)} Gbps` : `${mbps} Mbps`;
  const mb = mbps / 8;
  return { main, note: `(${mb >= 100 ? mb.toFixed(1) : mb.toFixed(1)} MB/s)` };
}

/** 秒 → "01:26:56" 或 "5 天 14:00:00"（Argus `uptime_value`：天用小字） */
export function fmtUptimeClock(sec: unknown): { head: string; small: string } {
  if (!fin(sec) || sec < 0) return { head: MISSING, small: "" };
  const s = Math.floor(sec);
  const days = Math.floor(s / 86400);
  const clock = [Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map(n => String(n).padStart(2, "0"))
    .join(":");
  if (days <= 0) return { head: clock, small: "" };
  return { head: `${days} 天`, small: clock };
}

/** 秒 → "1 小时 28 分" / "12 分"（Argus `duration`，底栏与电池剩余时间用） */
export function fmtDuration(sec: unknown): string {
  if (!fin(sec) || sec < 0) return MISSING;
  const totalMin = Math.round(sec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h} 小时 ${m} 分` : `${m} 分`;
}

/** 时间戳 → "HH:mm:ss" */
export function fmtClock(ts: number | null | undefined): string {
  if (!ts) return MISSING;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return MISSING;
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, "0")).join(":");
}

/** 秒差 → "86 秒前"（图表浮层标题） */
export function fmtAgo(seconds: number): string {
  return `${Math.max(0, Math.round(seconds))} 秒前`;
}

/** 采样跨度（秒）→ "2 分钟" / "45 秒" / "30 分钟"（图表左下角横轴标注） */
export function fmtSpan(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "2 分钟";
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  const min = seconds / 60;
  if (min < 10) return `${Math.round(min * 10) / 10} 分钟`;
  return `${Math.round(min)} 分钟`;
}

/** 顶部小数点一位（"28.5"） */
export function fmt1(v: unknown): string {
  if (!fin(v)) return MISSING;
  return String(Math.round(v * 10) / 10);
}

/** 取整百分比（Argus 主读数均为四舍五入整数，如 "28%"） */
export function fmtPctInt(v: unknown): string {
  if (!fin(v)) return MISSING;
  return `${Math.round(clamp(v))}%`;
}

/** 字节 → GB 一位小数（"31.9"） */
export function gbOf(bytes: unknown): number | null {
  if (!fin(bytes) || bytes < 0) return null;
  return bytes / 1024 / 1024 / 1024;
}

/** 取 "Intel(R) Core(TM) i5-10400F CPU @ 2.90GHz" 里的基准频率（MHz），取不到返回 null */
export function baseMhzOf(cpuName: unknown): number | null {
  const m = String(cpuName ?? "").match(/@\s*([\d.]+)\s*(GHz|MHz)/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  return /ghz/i.test(m[2]) ? n * 1000 : n;
}

/** CPU 厂商（由型号串推断；未知返回「—」） */
export function cpuVendorOf(cpuName: unknown): string {
  const s = String(cpuName ?? "");
  if (/intel/i.test(s)) return "GenuineIntel";
  if (/amd|ryzen|epyc/i.test(s)) return "AuthenticAMD";
  if (/hygon/i.test(s)) return "HygonGenuine";
  if (/arm|aarch64|qualcomm|snapdragon|kunpeng|phytium/i.test(s)) return "ARM";
  return MISSING;
}

/** 盘符缩写：mount "C:\\" → "C:"；"/" 或 "/boot" 原样 */
export function volumeOf(mount: unknown): string {
  const s = String(mount ?? "").trim();
  if (!s) return "";
  const win = s.match(/^([A-Za-z]):/);
  if (win) return `${win[1].toUpperCase()}:`;
  return s;
}

/** 电池状态码 → 中文（对齐 Argus `battery_state`） */
export function batteryStateText(state: unknown): string {
  const s = String(state ?? "").toLowerCase();
  if (s === "charging") return "充电中";
  if (s === "discharging") return "放电中";
  if (s === "full" || s === "charged") return "已充满";
  if (s === "not charging" || s === "idle" || s === "unknown" || s === "") return "未充电";
  return String(state);
}

/** MAC 地址 "94:08:53:A1:07:53" → "94-08-53-A1-07-53"（Argus 网络页口径） */
export function fmtMac(mac: unknown): string {
  const s = String(mac ?? "").trim();
  if (!s) return MISSING;
  return s.replace(/:/g, "-").toUpperCase();
}
