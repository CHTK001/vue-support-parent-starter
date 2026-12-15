/**
 * 性能详情（下钻页）共用的数据模型与格式化。
 *
 * <p>这些值全部由 `HostDetailView` 从画像接口与台账派生后传入，**子视图不发请求**，
 * 也不做二次加工口径（同一指标在总览卡与详情页必须同源）。通道给不出的字段一律
 * `null`，由各子视图显示「通道未提供」，不用 0 或占位型号冒充。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */

/** 磁盘分区（画像 `disks` 端点） */
export interface PerfDiskRow {
  name?: string;
  mount?: string;
  fsType?: string;
  totalGb?: number;
  usedGb?: number;
  availGb?: number;
  usage?: number;
}

/** 网卡（台账 `serverHostNetworks` 解析结果） */
export interface PerfNicRow {
  name?: string;
  displayName?: string;
  status?: string;
  mac?: string;
  ipv4?: string;
  speed?: string;
}

/** 详情页需要的全部指标 */
export interface PerfModel {
  cpuUsage: number | null;
  cpuCores: number | null;
  cpuCoreUsage: number[] | null;
  cpuFreqMhz: number | null;
  cpuTempC: number | null;
  cpuPowerW: number | null;
  cpuHist: number[];

  memUsedMb: number | null;
  memTotalMb: number | null;
  memPercent: number | null;
  memHist: number[];
  pagefileUsedMb: number | null;
  pagefileTotalMb: number | null;

  diskReadKbs: number | null;
  diskWriteKbs: number | null;
  diskPercent: number | null;
  /** 真实磁盘活动时间序列；后端没有活动时间通道时为空数组，不拿读写冒充。 */
  diskActiveHist: number[];
  diskReadHist: number[];
  diskWriteHist: number[];
  disks: PerfDiskRow[];

  netRxKb: number | null;
  netTxKb: number | null;
  /** 全机接收速率序列（KB/s）。 */
  netRxHist: number[];
  /** 全机发送速率序列（KB/s）。 */
  netTxHist: number[];
  nics: PerfNicRow[];

  gpuText: string;
  gpuPercent: number | null;
  gpuTempC: number | null;
  gpuPowerW: number | null;

  /** 以下为上下文的系统信息（可能缺） */
  hostname?: string;
  osName?: string;
  osVersion?: string;
  uptimeSec?: number | null;
  processCount?: number | null;
  threadCount?: number | null;
  handleCount?: number | null;
}

/** 0-100 截断 */
export function clampPct(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

/** 一位小数 */
export function fmt1(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return String(Math.round(n * 10) / 10);
}

/** KB/s → 人类可读速率 */
export function fmtRate(kb: unknown): string {
  const v = Number(kb);
  if (kb == null || !Number.isFinite(v) || v < 0) return "—";
  if (v >= 1024 * 1024) return `${Math.round((v / 1024 / 1024) * 10) / 10} GB/s`;
  if (v >= 1024) return `${Math.round((v / 1024) * 10) / 10} MB/s`;
  return `${Math.round(v)} KB/s`;
}

/** MB → GB/MB */
export function fmtMb(mb: unknown): string {
  const v = Number(mb);
  if (mb == null || !Number.isFinite(v) || v < 0) return "—";
  return v >= 1024 ? `${Math.round((v / 1024) * 10) / 10} GB` : `${Math.round(v)} MB`;
}

/** MHz → GHz/MHz */
export function fmtFreq(mhz: unknown): string {
  const v = Number(mhz);
  if (mhz == null || !Number.isFinite(v) || v <= 0) return "—";
  return v >= 1000 ? `${Math.round(v / 10) / 100} GHz` : `${Math.round(v)} MHz`;
}

/** 秒 → 「N天 HH:MM:SS」 */
export function fmtUptime(sec: unknown): string {
  const v = Number(sec);
  if (!Number.isFinite(v) || v <= 0) return "—";
  const d = Math.floor(v / 86400);
  const h = Math.floor((v % 86400) / 3600);
  const m = Math.floor((v % 3600) / 60);
  const s = Math.floor(v % 60);
  const hms = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return d > 0 ? `${d} 天 ${hms}` : hms;
}

/** 采样点 → 类目轴 */
export function catsOf(len: number): string[] {
  return Array.from({ length: len }, (_, i) => String(i + 1));
}
