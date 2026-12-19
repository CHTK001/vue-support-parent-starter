<script setup lang="ts">
/**
 * 主机进程页 —— 按 Argus 进程页截图复刻（整页只有这一块：没有读数带、没有页签）。
 *
 * <p>版式对照参考图：表头每列带全机合计（小字在标签上方）、行高 28 的分组/进程行、
 * 右侧 336px「本机配置」卡片栏、底部状态条。颜色用 koi 卡片令牌
 * （`--bg-container` / `--bg-fill` / `--border-*` / `--text-*`），强调色取 `--argus-*`。</p>
 *
 * <p>数据口径：列表 `/ms/system/processes`；全机合计来自 `/ms/server/host/profile/{id}`
 * （`HostProfile.info`）；磁盘读写的 KB/s 由两次 2 秒采样之差算出（后端只给累计字节）。
 * 后端没有的通道一律「—」，不拿 0 冒充。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { confirmThen, message } from "@repo/core";
import { getUserInfo } from "@repo/utils";
import { Cpu, Coin, Files, Connection, Monitor } from "@element-plus/icons-vue";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReTag from "@repo/ui/re-tag";
import ReContextMenu, { type ReContextMenuItem } from "@repo/ui/re-context-menu";
import {
  fetchProcessChildren,
  fetchProcessDetail,
  fetchProcessThreads,
  fetchProcesses,
  killProcess,
  type ProcessDetailInfo,
  type ProcessInfo,
  type ThreadInfo,
} from "../../api/hostRuntime";
import { fetchHostProfileSection, sectionRows } from "../../api/hostProfile";
import { fmtMb, fmtRate, fmtUptime } from "./perf-detail/model";
import type { HostSpec } from "./ProcessHostSpec.vue";

/** 全机口径（详情接口 `/ms/server/host/profile/{id}` 的 info 精选字段） */
export interface WholeMachine {
  cpuPercent: number | null;
  memUsedMb: number | null;
  memTotalMb: number | null;
  /** 整机内存占用百分比（后端 `info.memoryUsage` 直接给，缺省时按 used/total 算） */
  memPercent: number | null;
  cachedBytes: number | null;
  pagefileUsedMb: number | null;
  pagefileTotalMb: number | null;
  uptimeSec: number | null;
  threadCount: number | null;
  handleCount: number | null;
  processCount: number | null;
  gpuPercent: number | null;
  diskReadKbs: number | null;
  diskWriteKbs: number | null;
  netRxKb: number | null;
  netTxKb: number | null;
}

/** 历史样本（一次性取，用于给顶部图表补足时间轴；之后由推送追加） */
export interface HistoryPointLite {
  cpuPercent: number | null;
  memPercent: number | null;
  diskReadKbs: number | null;
  diskWriteKbs: number | null;
  netRxKb: number | null;
  netTxKb: number | null;
  gpuPercent?: number | null;
}

const props = withDefaults(defineProps<{
  hostId?: number | null;
  hostName?: string;
  spec?: HostSpec | null;
  whole?: WholeMachine | null;
  /** 后端推送计数：进程/全机分区到达一次加一，页面据此重取（前端不再自建定时器） */
  pushTick?: number;
  /** 历史样本：进页面时给顶部图表铺底 */
  history?: HistoryPointLite[] | null;
}>(), { hostId: null, hostName: "", spec: null, whole: null, pushTick: 0, history: null });

/* ---------------- 状态 ---------------- */

const rows = ref<ProcessInfo[]>([]);
const total = ref(0);
const loading = ref(false);
const booted = ref(false);
const error = ref("");
const keyword = ref("");
const filterOpen = ref(false);
const viewMode = ref<"grid" | "app" | "list">("app");
const collapsed = ref<Set<string>>(new Set());
const selectedPid = ref<number | null>(null);
/** 隐藏系统进程（对照参考图的「眼睛划掉」按钮） */
const hideSystem = ref(false);
/** 隐藏右侧详情栏（对照参考图的「面板」按钮，默认显示） */
const hideRail = ref(false);

/** 表头排序：点一次切换升降序 */
type SortKey = "name" | "pid" | "cpu" | "mem" | "read" | "write" | "io" | "gpu" | "net" | "threads" | "handles";
const sortKey = ref<SortKey>("mem");
const sortDir = ref<"asc" | "desc">("desc");

/** Windows 系统进程名单（隐藏系统进程时排除；按 exe 小写名比） */
const SYSTEM_PROCS = new Set([
  "system", "idle", "registry", "memory compression", "smss.exe", "csrss.exe", "wininit.exe",
  "services.exe", "lsass.exe", "winlogon.exe", "fontdrvhost.exe", "dwm.exe", "svchost.exe",
  "spoolsv.exe", "sihost.exe", "taskhostw.exe", "runtimebroker.exe", "dllhost.exe",
  "conhost.exe", "msmpeng.exe", "msmpengnissrv.exe", "searchindexer.exe", "wmiprvse.exe",
  "securityhealthservice.exe", "securityhealthsystray.exe", "ctfmon.exe", "explorer.exe",
]);

const route = useRoute();
const router = useRouter();

/** 打开同一主机的历史页（加密 query 入口，不把主键明文写进地址栏） */
function openHistory(): void {
  const id = Number(route.params.id) || Number(route.query.hostId) || props.hostId || 0;
  if (!id) {
    message.warning("缺少主机标识，无法打开历史记录");
    return;
  }
  void router.push({ name: "HostHistoryQuery", query: { hostId: String(id) } });
}

/** 每行的派生速率（KB/s）：后端只给累计字节，用两次采样差值算 */
interface RowRate { readKb: number; writeKb: number; netKb: number }
const rates = ref<Map<number, RowRate>>(new Map());
let prevSample = new Map<number, { read: number; write: number; at: number }>();

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function memMb(r: ProcessInfo): number {
  const bytes = toNum(r.memoryBytes);
  return bytes > 0 ? bytes / 1048576 : toNum(r.memory);
}
function exeName(r: ProcessInfo): string {
  const name = String(r.name ?? "").trim();
  if (name) return name;
  const m = String(r.command ?? "").match(/([^\\/]+\.exe)/i);
  return m ? m[1] : "";
}
function appOf(r: ProcessInfo): string {
  const exe = exeName(r);
  return exe.replace(/\.exe$/i, "") || exe || "未知进程";
}
function threadOf(r: ProcessInfo): number | null {
  const v = r.threads ?? r.threadCount;
  if (v == null) return null;
  const n = toNum(v);
  return n < 0 ? null : n;
}
function handleOf(r: ProcessInfo): number | null {
  const v = (r as Record<string, unknown>).handleCount;
  if (typeof v !== "number" || v < 0) return null;
  return v;
}
function gpuOf(r: ProcessInfo): number | null {
  const v = r.gpuPercent;
  return typeof v === "number" && v >= 0 ? v : null;
}
function rateOf(r: ProcessInfo): RowRate {
  return rates.value.get(r.pid) ?? { readKb: 0, writeKb: 0, netKb: 0 };
}
function pctText(value: number | null | undefined): string {
  return value == null ? "—" : `${Math.round(value)}%`;
}
function countText(value: number | null | undefined): string {
  return value == null ? "—" : Number(value).toLocaleString();
}
function rateText(kb: number): string {
  return kb > 0 ? fmtRate(kb) : "—";
}
function memText(mb: number): string {
  return fmtMb(mb);
}

/* ---------------- 取数 ---------------- */

async function load(silent = false): Promise<void> {
  const hid = props.hostId;
  if (!hid) {
    rows.value = [];
    total.value = 0;
    booted.value = true;
    error.value = "";
    return;
  }
  if (!silent) loading.value = true;
  error.value = "";
  try {
    // 快接口先出表（/ms/system/processes 约 1s）；慢的分区接口随后把 IO/线程/句柄/GPU 补上
    const quick = await fetchProcesses({ hostId: hid, page: 1, pageSize: 200, sortBy: "memory", sortOrder: "desc" });
    const quickList = Array.isArray(quick?.list) ? quick.list : [];
    if (quickList.length) {
      rows.value = quickList;
      total.value = toNum(quick?.total) || quickList.length;
      booted.value = true;
      loading.value = false;
    }

    try {
      const res = await fetchHostProfileSection(hid, "processes", 1, 200);
      const rich: ProcessInfo[] = sectionRows(res) as ProcessInfo[];
      const list: ProcessInfo[] = rich.length ? rich : quickList;
      const resTotal = (res as { total?: number } | null)?.total;
      const at = Date.now();
      const next = new Map<number, RowRate>();
      for (const r of list) {
        const prev = prevSample.get(r.pid);
        const readBytes = toNum(r.ioReadBytes);
        const writeBytes = toNum(r.ioWriteBytes);
        let readKb = 0;
        let writeKb = 0;
        if (prev && at - prev.at >= 200) {
          const dt = (at - prev.at) / 1000;
          readKb = Math.max(0, (readBytes - prev.read) / 1024 / dt);
          writeKb = Math.max(0, (writeBytes - prev.write) / 1024 / dt);
        }
        next.set(r.pid, { readKb, writeKb, netKb: toNum(r.networkRxKb) + toNum(r.networkTxKb) });
      }
      prevSample = new Map(list.map(r => [r.pid, { read: toNum(r.ioReadBytes), write: toNum(r.ioWriteBytes), at }]));
      rates.value = next;
      rows.value = list;
      total.value = toNum(resTotal) || list.length;
    } catch {
      // 富字段分区失败或超时：保留快接口的进程行，不把整表打成错误
    }
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
  } finally {
    loading.value = false;
    booted.value = true;
  }
}

/** 推送到达：静默重取进程列表（不闪骨架、不打扰选中态） */
watch(() => props.pushTick, () => {
  void load(true);
});

watch(() => props.hostId, () => {
  prevSample = new Map();
  rates.value = new Map();
  booted.value = false;
  void load();
});

/* ---------------- 视图模型 ---------------- */

interface ViewRow {
  pid: number;
  label: string;
  exe: string;
  cpu: number;
  memMb: number;
  readKb: number;
  writeKb: number;
  netKb: number;
  gpu: number | null;
  threads: number | null;
  handles: number | null;
  raw: ProcessInfo;
}
interface Totals {
  cpu: number;
  memMb: number;
  readKb: number;
  writeKb: number;
  netKb: number;
  gpu: number | null;
  threads: number | null;
  handles: number | null;
}
interface ViewGroup { key: string; rows: ViewRow[]; totals: Totals }

function viewRowOf(r: ProcessInfo): ViewRow {
  const rate = rateOf(r);
  return {
    pid: r.pid,
    label: String(r.description || exeName(r) || appOf(r)),
    exe: exeName(r),
    cpu: toNum(r.cpu),
    memMb: memMb(r),
    readKb: rate.readKb,
    writeKb: rate.writeKb,
    netKb: rate.netKb,
    gpu: gpuOf(r),
    threads: threadOf(r),
    handles: handleOf(r),
    raw: r,
  };
}
function sumOf(list: ViewRow[], fn: (r: ViewRow) => number): number {
  return list.reduce((acc, r) => acc + fn(r), 0);
}
function totalsOf(list: ViewRow[]): Totals {
  const anyGpu = list.some(r => r.gpu != null);
  const anyThread = list.some(r => r.threads != null);
  const anyHandle = list.some(r => r.handles != null);
  return {
    cpu: sumOf(list, r => r.cpu),
    memMb: sumOf(list, r => r.memMb),
    readKb: sumOf(list, r => r.readKb),
    writeKb: sumOf(list, r => r.writeKb),
    netKb: sumOf(list, r => r.netKb),
    gpu: anyGpu ? sumOf(list, r => r.gpu ?? 0) : null,
    threads: anyThread ? sumOf(list, r => r.threads ?? 0) : null,
    handles: anyHandle ? sumOf(list, r => r.handles ?? 0) : null,
  };
}

function isSystemRow(r: ViewRow): boolean {
  const bare = (s: string): string => s.toLowerCase().replace(/\.exe$/i, "").trim();
  const exe = bare(r.exe || appOf(r.raw));
  const app = bare(appOf(r.raw));
  for (const name of SYSTEM_PROCS) {
    if (exe === name || app === name) return true;
  }
  return false;
}
function sortValueOf(r: ViewRow, key: SortKey): number | string {
  switch (key) {
    case "name": return r.label.toLowerCase();
    case "pid": return r.pid;
    case "cpu": return r.cpu;
    case "mem": return r.memMb;
    case "read": return r.readKb;
    case "write": return r.writeKb;
    case "io": return r.readKb + r.writeKb;
    case "gpu": return r.gpu ?? -1;
    case "net": return r.netKb;
    case "threads": return r.threads ?? -1;
    default: return r.handles ?? -1;
  }
}
function compareRows(a: ViewRow, b: ViewRow): number {
  const av = sortValueOf(a, sortKey.value);
  const bv = sortValueOf(b, sortKey.value);
  const base = typeof av === "string" && typeof bv === "string"
    ? av.localeCompare(bv)
    : Number(av) - Number(bv);
  return sortDir.value === "asc" ? base : -base;
}
/** 表头点击：同列切升降序，换列按该列降序起 */
function toggleSort(key: SortKey): void {
  if (sortKey.value === key) sortDir.value = sortDir.value === "asc" ? "desc" : "asc";
  else {
    sortKey.value = key;
    sortDir.value = "desc";
  }
}

const viewRows = computed<ViewRow[]>(() => {
  const list = rows.value.map(viewRowOf).filter(r => !hideSystem.value || !isSystemRow(r));
  return list.sort(compareRows);
});
const viewGroups = computed<ViewGroup[]>(() => {
  const map = new Map<string, ViewRow[]>();
  for (const r of viewRows.value) {
    const key = appOf(r.raw);
    const bucket = map.get(key);
    if (bucket) bucket.push(r);
    else map.set(key, [r]);
  }
  const groups = [...map.entries()].map(([key, list]) => ({ key, rows: list, totals: totalsOf(list) }));
  const dir = sortDir.value === "asc" ? 1 : -1;
  return groups.sort((a, b) => {
    switch (sortKey.value) {
      case "name": return a.key.localeCompare(b.key) * dir;
      case "cpu": return (a.totals.cpu - b.totals.cpu) * dir;
      case "mem": return (a.totals.memMb - b.totals.memMb) * dir;
      case "threads": return ((a.totals.threads ?? -1) - (b.totals.threads ?? -1)) * dir;
      default: return (a.totals.memMb - b.totals.memMb) * dir;
    }
  });
});

/** 表头合计：全机口径优先（参照图就是整机 100% / 90%），逐行聚合兜底 */
const headTotals = computed(() => {
  const w = props.whole;
  const base = totalsOf(viewRows.value);
  const memTotal = w?.memTotalMb ?? props.spec?.memTotalMb ?? null;
  const memUsed = w?.memUsedMb ?? base.memMb;
  const memPercent = w?.memPercent != null
    ? Math.round(w.memPercent)
    : (memTotal && memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null);
  return {
    processes: (w?.processCount && w.processCount > 0) ? w.processCount : (total.value || viewRows.value.length),
    cpu: w?.cpuPercent ?? base.cpu,
    mem: memPercent,
    memFallback: memUsed,
    readKb: base.readKb,
    writeKb: base.writeKb,
    netKb: base.netKb,
    gpu: w?.gpuPercent ?? base.gpu,
    threads: (w?.threadCount && w.threadCount > 0) ? w.threadCount : base.threads,
    handles: (w?.handleCount && w.handleCount > 0) ? w.handleCount : base.handles,
  };
});

/** 顶部实时图表：存最近 60 个全机样本（首屏一次 + 每次推送一次），画迷你折线 */
interface VitalSample { cpu: number | null; mem: number | null; disk: number; net: number; gpu: number | null }
const samples = ref<VitalSample[]>([]);
/** 历史样本铺底（后端已记录的时间序列，不重复起定时器）；推送到达后继续往后追加 */
watch(() => props.history, list => {
  if (!list?.length) return;
  samples.value = list.slice(-60).map(p => ({
    cpu: p.cpuPercent ?? null,
    mem: p.memPercent ?? null,
    disk: (p.diskReadKbs ?? 0) + (p.diskWriteKbs ?? 0),
    net: (p.netRxKb ?? 0) + (p.netTxKb ?? 0),
    gpu: p.gpuPercent ?? null,
  }));
}, { immediate: true });
watch(() => props.whole, w => {
  if (!w) return;
  samples.value = [
    ...samples.value,
    {
      cpu: w.cpuPercent,
      mem: w.memPercent,
      disk: (w.diskReadKbs ?? 0) + (w.diskWriteKbs ?? 0),
      net: (w.netRxKb ?? 0) + (w.netTxKb ?? 0),
      gpu: w.gpuPercent,
    },
  ].slice(-60);
}, { immediate: true });

function sparkPath(values: Array<number | null>, width = 132, height = 30): string {
  const pts = values.filter((v): v is number => v != null);
  if (pts.length < 2) return "";
  const max = Math.max(...pts);
  const min = Math.min(...pts);
  const span = max - min || 1;
  const step = width / (pts.length - 1);
  return pts
    .map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(1)} ${(height - 3 - ((v - min) / span) * (height - 8)).toFixed(1)}`)
    .join(" ");
}

/** 五张实时卡：值 + 横轴峰值 + 折线（读数全部来自真实样本，没有样本就是空线） */
const vitals = computed(() => {
  const w = props.whole;
  const v = samples.value;
  const peakOf = (series: Array<number | null>, fmt: (n: number) => string): string => {
    const pts = series.filter((n): n is number => n != null);
    return pts.length ? fmt(Math.max(...pts)) : "—";
  };
  return [
    {
      key: "cpu",
      label: "CPU",
      value: pctText(w?.cpuPercent),
      peak: peakOf(v.map(s => s.cpu), n => `${Math.round(n)}%`),
      path: sparkPath(v.map(s => s.cpu)),
      tone: "cpu",
    },
    {
      key: "mem",
      label: "内存",
      value: w?.memPercent != null
        ? `${Math.round(w.memPercent)}%`
        : (w?.memUsedMb != null ? memText(w.memUsedMb) : "—"),
      peak: peakOf(v.map(s => s.mem), n => `${Math.round(n)}%`),
      path: sparkPath(v.map(s => s.mem)),
      tone: "mem",
    },
    {
      key: "disk",
      label: "磁盘",
      value: fmtRate((w?.diskReadKbs ?? 0) + (w?.diskWriteKbs ?? 0)),
      peak: peakOf(v.map(s => s.disk), n => fmtRate(n)),
      path: sparkPath(v.map(s => s.disk)),
      tone: "io",
    },
    {
      key: "net",
      label: "网络",
      value: fmtRate((w?.netRxKb ?? 0) + (w?.netTxKb ?? 0)),
      peak: peakOf(v.map(s => s.net), n => fmtRate(n)),
      path: sparkPath(v.map(s => s.net)),
      tone: "net",
    },
    {
      key: "gpu",
      label: "GPU",
      value: pctText(w?.gpuPercent),
      peak: peakOf(v.map(s => s.gpu), n => `${Math.round(n)}%`),
      path: sparkPath(v.map(s => s.gpu)),
      tone: "gpu",
    },
  ];
});

function isCollapsed(key: string): boolean {
  return collapsed.value.has(key);
}
function toggleGroup(key: string): void {
  const next = new Set(collapsed.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsed.value = next;
}
function expandAll(): void { collapsed.value = new Set(); }
function collapseAll(): void { collapsed.value = new Set(viewGroups.value.map(g => g.key)); }

/** 应用色块：后端没有进程图标，用名字哈希出来的稳定色相，不冒充真实品牌图标 */
function tileStyle(name: string): Record<string, string> {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 360;
  return { "--tile-hue": String(hash) };
}

/**
 * 进程图标：优先用静态资源目录里的官方图标（`src/assets/process-icons/<exe>.png`），
 * 取不到就按进程族画线条字形。本机访问不了厂商站点，图标文件需按 README 放进来。
 */
const iconFiles = import.meta.glob("../../assets/process-icons/*.{png,svg,ico}", {
  eager: true,
  import: "default",
}) as Record<string, string>;
const iconMap = new Map<string, string>(
  Object.entries(iconFiles).map(([path, url]) => [
    (path.split("/").pop() || "").replace(/\.(png|svg|ico)$/i, "").toLowerCase(),
    url,
  ]),
);
function iconOf(name: string): string {
  const exe = (name || "").toLowerCase().replace(/\.exe$/i, "");
  return iconMap.get(exe) ?? iconMap.get((name || "").toLowerCase()) ?? "";
}

/** 进程族 → 线条字形（16×16 路径） */
const GLYPHS: Record<string, string> = {
  browser: "M8 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z M3.1 7.4h9.8 M8 3c1.6 1.4 2.4 3.2 2.4 5s-.8 3.6-2.4 5c-1.6-1.4-2.4-3.2-2.4-5S6.4 4.4 8 3Z",
  terminal: "M4 5.2 7 8l-3 2.8 M9 11h3.4",
  java: "M5 7.2h6v2.9A2.4 2.4 0 0 1 8.6 12.5H7.4A2.4 2.4 0 0 1 5 10.1V7.2Z M6.4 4.6c.9.6.2 1.2 0 1.9",
  node: "M8 2.6l4.6 2.6v5.6L8 13.4 3.4 10.8V5.2L8 2.6Z",
  db: "M4 5.2c0-1.1 1.8-2 4-2s4 .9 4 2-1.8 2-4 2-4-.9-4-2Z M4 5.2v5.6c0 1.1 1.8 2 4 2s4-.9 4-2V5.2",
  shield: "M8 2.6l4.6 1.8v3.9c0 3-4.6 5.1-4.6 5.1S3.4 11.3 3.4 8.3V4.4L8 2.6Z",
  code: "M6 5 3.6 8 6 11 M10 5l2.4 3L10 11",
  gear: "M8 5.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6Z M8 2.6v1.5 M8 11.9v1.5 M2.6 8h1.5 M11.9 8h1.5",
  file: "M4.6 2.8h3.9l2.9 2.9v7.5H4.6V2.8Z M8.4 2.9v3h3",
};
function familyOf(name: string): string {
  const n = (name || "").toLowerCase();
  if (/chrome|msedge|firefox|opera|brave|edge/.test(n)) return "browser";
  if (/powershell|cmd|conhost|wt\.exe|windowsterminal|bash|sh\.exe/.test(n)) return "terminal";
  if (/java|jdk|javaw/.test(n)) return "java";
  if (/node|deno|bun|npm|pnpm/.test(n)) return "node";
  if (/mysql|sql|postgres|redis|mongo|oracle/.test(n)) return "db";
  if (/msmpeng|defender|security|antivirus/.test(n)) return "shield";
  if (/code|devenv|idea|clion|webstorm|vim|emacs/.test(n)) return "code";
  if (/svchost|services|lsass|wininit|system|registry|dwm|fontdrvhost|spoolsv/.test(n)) return "gear";
  return "file";
}
function glyphPath(name: string): string {
  return GLYPHS[familyOf(name)] ?? GLYPHS.file;
}

/* ---------------- 右键菜单 ---------------- */

interface MenuTarget { pids: number[]; rows: ViewRow[]; name: string }
const menu = ref<{ visible: boolean; x: number; y: number; target: MenuTarget | null }>({
  visible: false, x: 0, y: 0, target: null,
});

const menuItems = computed<ReContextMenuItem[]>(() => {
  const t = menu.value.target;
  const many = (t?.pids.length ?? 0) > 1;
  const has = !!t?.pids.length;
  const noChannel = "后端未提供该通道";
  return [
    {
      label: many ? `结束全部 ${t?.pids.length} 个进程` : "结束进程",
      command: "kill",
      danger: true,
      shortcut: "Del",
      disabled: !has,
    },
    { separator: true },
    { label: "设置优先级", disabled: true, hint: noChannel },
    { label: "I/O 优先级", disabled: true, hint: noChannel },
    { label: "内存优先级", disabled: true, hint: noChannel },
    { label: "效率模式", disabled: true, hint: noChannel },
    { label: "暂停进程", disabled: true, hint: noChannel },
    { label: "添加规则", disabled: true, hint: noChannel },
    { label: "观察进程", disabled: true, hint: noChannel },
    { separator: true },
    { label: isCollapsed(t?.name ?? "") ? "展开分组" : "折叠分组", command: "expand", disabled: !t },
    { label: "打开文件位置", disabled: true, hint: "远程主机不提供" },
    {
      label: "复制",
      children: [
        { label: "名称", command: "copy-name", disabled: !t },
        { label: "PID", command: "copy-pid", disabled: !t },
        { label: "内存", command: "copy-mem", disabled: !t },
        { label: "命令行", command: "copy-cmd", disabled: !t },
      ],
    },
    { separator: true },
    { label: "详细信息", command: "detail", shortcut: "Enter", disabled: !has },
  ];
});

function openMenu(ev: MouseEvent, target: MenuTarget): void {
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, target };
}
function openMenuForGroup(ev: MouseEvent, g: ViewGroup): void {
  openMenu(ev, { pids: g.rows.map(r => r.pid), rows: g.rows, name: g.key });
}
function openMenuForRow(ev: MouseEvent, r: ViewRow): void {
  selectedPid.value = r.pid;
  openMenu(ev, { pids: [r.pid], rows: [r], name: r.exe || appOf(r.raw) });
}

async function onMenuSelect(command: string): Promise<void> {
  const t = menu.value.target;
  if (!t) return;
  if (command === "kill") {
    const ok = await confirmThen(
      message.confirm,
      t.pids.length > 1 ? `结束 ${t.name} 的 ${t.pids.length} 个进程？` : `结束进程 ${t.name}（PID ${t.pids[0]}）？`,
      "结束进程",
      "结束",
      "取消",
      "warning",
    );
    if (!ok) return;
    let done = 0;
    let failed = 0;
    for (const pid of t.pids) {
      try {
        await killProcess(pid, props.hostId ?? undefined);
        done++;
      } catch {
        failed++;
      }
    }
    if (failed) message.warning(`已结束 ${done} 个，${failed} 个失败`);
    else message.success(`已结束 ${done} 个进程`);
    void load(true);
    return;
  }
  if (command === "expand") {
    toggleGroup(t.name);
    return;
  }
  if (command === "detail") {
    selectedPid.value = t.pids[0] ?? null;
    return;
  }
  if (command.startsWith("copy-")) {
    const r = t.rows[0];
    const text = command === "copy-name" ? r.label
      : command === "copy-pid" ? t.pids.join(", ")
        : command === "copy-mem" ? memText(r.memMb)
          : String(r.raw.command ?? "");
    await copyText(text);
  }
}

async function copyText(text: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    message.success("已复制");
  } catch {
    message.warning("复制失败");
  }
}

/** 快捷方式：Del 结束选中进程、Enter 打开详情、Esc 关闭菜单 */
function onKeydown(e: KeyboardEvent): void {
  const editing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if (editing) return;
  if (menu.value.visible) {
    if (e.key === "Escape") { menu.value.visible = false; return; }
    if (e.key === "Delete") { void onMenuSelect("kill"); return; }
    if (e.key === "Enter") { void onMenuSelect("detail"); return; }
    return;
  }
  if (selectedPid.value == null) return;
  if (e.key === "Delete") {
    const row = viewRows.value.find(r => r.pid === selectedPid.value);
    if (row) void killRow(row);
  }
  if (e.key === "Enter") menu.value.target = null;
}

function applyKeyword(): void {
  void load();
}

/* ---------------- 进程详情（右侧栏第二态） ---------------- */

const detail = ref<ProcessDetailInfo | null>(null);
const detailChildren = ref<ProcessInfo[]>([]);
const detailThreads = ref<ThreadInfo[]>([]);
const detailLoading = ref(false);
const detailError = ref("");

const detailRow = computed<ViewRow | null>(() => viewRows.value.find(r => r.pid === selectedPid.value) ?? null);

const detailFacts = computed(() => {
  const d = detail.value;
  const row = detailRow.value;
  return {
    cpu: d?.cpuUsage ?? row?.cpu ?? null,
    memMb: d?.rss != null ? d.rss / 1048576 : (row?.memMb ?? null),
    threads: d?.threadCount ?? row?.threads ?? null,
    handles: d?.handleCount ?? null,
    status: d?.status ?? "通道未提供",
    uptime: d?.runTimeSec != null ? fmtUptime(d.runTimeSec) : "通道未提供",
    priority: d?.priorityClass ?? (d?.priority != null ? String(d.priority) : "通道未提供"),
    user: d?.user ?? "通道未提供",
    session: d?.sessionId != null ? String(d.sessionId) : "通道未提供",
    cmd: String(d?.commandLine ?? row?.raw.command ?? ""),
  };
});

async function loadDetail(pid: number): Promise<void> {
  const hid = props.hostId ?? undefined;
  detailLoading.value = true;
  detailError.value = "";
  detail.value = null;
  detailChildren.value = [];
  detailThreads.value = [];
  const [d, c, t] = await Promise.all([
    fetchProcessDetail(pid, hid).catch(() => null),
    fetchProcessChildren(pid, hid).catch(() => [] as ProcessInfo[]),
    fetchProcessThreads(pid, hid).catch(() => [] as ThreadInfo[]),
  ]);
  if (selectedPid.value !== pid) return;
  detail.value = d ?? null;
  detailChildren.value = Array.isArray(c) ? c : [];
  detailThreads.value = Array.isArray(t) ? t : [];
  detailError.value = d ? "" : "进程详情通道未提供";
  detailLoading.value = false;
}

watch(selectedPid, pid => {
  if (pid == null) {
    detail.value = null;
    detailChildren.value = [];
    detailThreads.value = [];
    detailError.value = "";
    detailLoading.value = false;
    return;
  }
  void loadDetail(pid);
});

function clearSelection(): void {
  selectedPid.value = null;
}

async function killRow(row: ViewRow): Promise<void> {
  const ok = await confirmThen(
    message.confirm,
    `结束进程 ${row.label}（PID ${row.pid}）？`,
    "结束进程",
    "结束",
    "取消",
    "warning",
  );
  if (!ok) return;
  try {
    await killProcess(row.pid, props.hostId ?? undefined);
    message.success("已结束进程");
    selectedPid.value = null;
    void load(true);
  } catch (e) {
    message.error(e instanceof Error && e.message ? e.message : "结束进程失败");
  }
}

/* ---------------- 本机配置 / 页脚 ---------------- */

const specCards = computed(() => {
  const s = props.spec;
  const none = "通道未提供";
  const cpuSub = [s?.cpuCores ? `${s.cpuCores} 核` : "", s?.cpuThreads ? `${s.cpuThreads} 线程` : "", s?.cpuFreqGhz ? `基准 ${s.cpuFreqGhz} GHz` : ""]
    .filter(Boolean).join(" · ");
  const memSub = [s?.memType ?? "", s?.memSpeedMt ? `${s.memSpeedMt} MT/s` : "", s?.memSlotsTotal ? `已用插槽 ${s.memSlotsUsed ?? "—"} / ${s.memSlotsTotal}` : ""]
    .filter(Boolean).join(" · ");
  const disks = (s?.disks ?? [])
    .map(d => [d.model, d.sizeGb ? `${d.sizeGb} GB` : "", d.type, d.volumes].filter(Boolean).join(" · "))
    .filter(Boolean);
  const nics = (s?.nics ?? [])
    .map(n => [n.name, n.kind, n.speed].filter(Boolean).join(" · "))
    .filter(Boolean);
  const gpu = [s?.gpuModel ?? "", s?.gpuMemGb ? `${s.gpuMemGb} GB 显存` : ""].filter(Boolean).join(" · ");
  return [
    { key: "cpu", icon: Cpu, title: "处理器", value: s?.cpuName || none, sub: cpuSub, tone: "cpu" },
    { key: "mem", icon: Coin, title: "内存", value: s?.memTotalMb ? fmtMb(s.memTotalMb) : none, sub: memSub, tone: "mem" },
    { key: "disk", icon: Files, title: "存储", value: disks[0] || none, sub: disks.slice(1).join("\n"), tone: "io" },
    { key: "net", icon: Connection, title: "以太网", value: nics[0] || none, sub: nics.slice(1).join("\n"), tone: "net" },
    { key: "gpu", icon: Monitor, title: "显卡", value: gpu || none, sub: "", tone: "gpu" },
  ];
});

const operatorName = computed(() => {
  const info = getUserInfo<Record<string, unknown>>() ?? {};
  return String(info.nickname ?? info.username ?? info.userName ?? "").trim();
});

const pagefileText = computed(() => {
  const w = props.whole;
  if (w?.pagefileUsedMb == null || w?.pagefileTotalMb == null) return "—";
  return `${Math.round(w.pagefileUsedMb)} / ${Math.round(w.pagefileTotalMb)} MB`;
});
const cacheText = computed(() => {
  const bytes = props.whole?.cachedBytes;
  return bytes == null ? "—" : fmtMb(bytes / 1048576);
});
const uptimeText = computed(() => (props.whole?.uptimeSec != null ? fmtUptime(props.whole.uptimeSec) : "—"));

async function copySpecs(): Promise<void> {
  const lines = [`${props.hostName || "主机"}`, ...specCards.value.map(c => `${c.title}：${c.value}`)];
  await copyText(lines.join("\n"));
}

onMounted(() => {
  void load();
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <div class="ap">
    <div class="ap-toolbar">
      <div class="ap-seg" role="group" aria-label="视图类型">
        <button
          class="ap-seg__btn"
          :class="{ 'is-on': viewMode === 'grid' }"
          type="button"
          aria-label="网格视图"
          :aria-pressed="viewMode === 'grid'"
          @click="viewMode = 'grid'"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <rect x="3.2" y="3.2" width="5.6" height="5.6" rx="1.4" />
            <rect x="11.2" y="3.2" width="5.6" height="5.6" rx="1.4" />
            <rect x="3.2" y="11.2" width="5.6" height="5.6" rx="1.4" />
            <rect x="11.2" y="11.2" width="5.6" height="5.6" rx="1.4" />
          </svg>
        </button>
        <button
          class="ap-seg__btn"
          :class="{ 'is-on': viewMode === 'app' }"
          type="button"
          aria-label="按应用"
          :aria-pressed="viewMode === 'app'"
          @click="viewMode = 'app'"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M4 5h4M4 5v10M4 10h4M4 15h4" />
            <path d="M10 5h6M10 10h6M10 15h6" />
          </svg>
        </button>
        <button
          class="ap-seg__btn"
          :class="{ 'is-on': viewMode === 'list' }"
          type="button"
          aria-label="列表"
          :aria-pressed="viewMode === 'list'"
          @click="viewMode = 'list'"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M4 5h2M8 5h8M4 10h2M8 10h8M4 15h2M8 15h8" />
          </svg>
        </button>
      </div>

      <button
        class="ap-square"
        :class="{ 'is-on': hideSystem }"
        type="button"
        aria-label="隐藏系统进程"
        :aria-pressed="hideSystem"
        :title="hideSystem ? '显示系统进程' : '隐藏系统进程'"
        @click="hideSystem = !hideSystem"
      >
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <path d="M2.6 10s2.6-4.4 7.4-4.4S17.4 10 17.4 10s-2.6 4.4-7.4 4.4S2.6 10 2.6 10Z" />
          <circle cx="10" cy="10" r="2.1" />
          <path d="M4 16 16 4" />
        </svg>
      </button>

      <button
        class="ap-square"
        :class="{ 'is-on': !hideRail }"
        type="button"
        aria-label="显示或隐藏右侧详情"
        :aria-pressed="!hideRail"
        :title="hideRail ? '显示右侧详情' : '隐藏右侧详情'"
        @click="hideRail = !hideRail"
      >
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <rect x="3.2" y="4.2" width="13.6" height="11.6" rx="2.2" />
          <path d="M11.4 4.6v11" :fill="hideRail ? 'none' : 'currentColor'" class="ap-square__fill" />
        </svg>
      </button>
    </div>

    <!-- 顶部实时图表：五张卡 = 值 + 峰值 + 迷你折线（样本来自推送，没有样本就是空线） -->
    <div class="ap-vitals">
      <div v-for="v in vitals" :key="v.key" class="ap-vital" :class="`is-${v.tone}`">
        <div class="ap-vital__head">
          <i class="ap-vital__dot" aria-hidden="true"></i>
          <span class="ap-vital__label">{{ v.label }}</span>
          <span class="ap-vital__peak">{{ v.peak }}</span>
        </div>
        <div class="ap-vital__value">{{ v.value }}</div>
        <svg class="ap-vital__spark" viewBox="0 0 132 30" preserveAspectRatio="none" aria-hidden="true">
          <path :d="v.path" />
        </svg>
      </div>
    </div>

    <div class="ap-body" :class="{ 'is-rail-hidden': hideRail }">
      <div class="ap-table">
        <!-- 表头：每列上方是全机合计，下方是列名；点列名按该列排序 -->
        <div class="ap-tr ap-tr--head">
          <span class="c-name" @click="toggleSort('name')">
            <b>{{ headTotals.processes }} 个进程</b>
            <i>名称<span v-if="sortKey === 'name'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i>
          </span>
          <span class="c-pid" @click="toggleSort('pid')"><b></b><i>PID<span v-if="sortKey === 'pid'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
          <span class="c-cpu" @click="toggleSort('cpu')"><b>{{ pctText(headTotals.cpu) }}</b><i>CPU<span v-if="sortKey === 'cpu'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
          <span class="c-mem" @click="toggleSort('mem')">
            <b>{{ headTotals.mem != null ? `${headTotals.mem}%` : memText(headTotals.memFallback) }}</b>
            <i>内存<span v-if="sortKey === 'mem'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i>
          </span>
          <span class="c-dr" @click="toggleSort('read')"><b>{{ rateText(headTotals.readKb) }}</b><i>磁盘读取<span v-if="sortKey === 'read'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
          <span class="c-dw" @click="toggleSort('write')"><b>{{ rateText(headTotals.writeKb) }}</b><i>磁盘写入<span v-if="sortKey === 'write'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
          <span class="c-io" @click="toggleSort('io')"><b>{{ rateText(headTotals.readKb + headTotals.writeKb) }}</b><i>I/O<span v-if="sortKey === 'io'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
          <span class="c-gpu" @click="toggleSort('gpu')"><b>{{ pctText(headTotals.gpu) }}</b><i>GPU<span v-if="sortKey === 'gpu'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
          <span class="c-net" @click="toggleSort('net')"><b>{{ rateText(headTotals.netKb) }}</b><i>网络<span v-if="sortKey === 'net'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
          <span class="c-thr" @click="toggleSort('threads')"><b>{{ countText(headTotals.threads) }}</b><i>线程<span v-if="sortKey === 'threads'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
          <span class="c-hnd" @click="toggleSort('handles')"><b>{{ countText(headTotals.handles) }}</b><i>句柄<span v-if="sortKey === 'handles'" class="ap-sort">{{ sortDir === "asc" ? "▲" : "▼" }}</span></i></span>
        </div>

        <div v-if="error" class="ap-empty">
          <b>进程列表加载失败</b>
          <p>{{ error }}</p>
          <ReButton icon="RefreshRight" :show-text="true" @click="load()">重试</ReButton>
        </div>
        <div v-else-if="!booted" class="ap-empty">正在读取进程列表…</div>
        <div v-else-if="!viewRows.length" class="ap-empty">当前主机没有返回进程记录</div>

        <div v-else-if="viewMode === 'grid'" class="ap-grid">
          <button
            v-for="g in viewGroups"
            :key="g.key"
            class="ap-grid__card"
            type="button"
            @contextmenu.prevent="openMenuForGroup($event, g)"
            @click="toggleGroup(g.key)"
          >
            <i class="ap-tile ap-tile--lg" :style="tileStyle(g.key)">
              <img v-if="iconOf(g.rows[0]?.exe || g.key)" :src="iconOf(g.rows[0]?.exe || g.key)" alt="" />
              <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(g.rows[0]?.exe || g.key)" /></svg>
            </i>
            <b class="ap-grid__name">{{ g.key }}</b>
            <span class="ap-grid__sub">{{ g.rows.length }} 个进程 · {{ memText(g.totals.memMb) }}</span>
            <span class="ap-grid__cpu">{{ pctText(g.totals.cpu) }}</span>
          </button>
        </div>

        <template v-else-if="viewMode === 'app'">
          <template v-for="g in viewGroups" :key="g.key">
            <div class="ap-tr ap-tr--group" @contextmenu.prevent="openMenuForGroup($event, g)" @click="toggleGroup(g.key)">
              <span class="c-name">
                <i class="ap-caret" :class="{ open: !isCollapsed(g.key) }"></i>
                <i class="ap-tile" :style="tileStyle(g.key)">
                  <img v-if="iconOf(g.rows[0]?.exe || g.key)" :src="iconOf(g.rows[0]?.exe || g.key)" alt="" />
                  <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(g.rows[0]?.exe || g.key)" /></svg>
                </i>
                <b class="ap-app">{{ g.key }}</b>
                <span class="ap-count">{{ g.rows.length }}</span>
                <span class="ap-sub">{{ g.rows[0]?.exe }}</span>
              </span>
              <span class="c-pid"></span>
              <span class="c-cpu">{{ pctText(g.totals.cpu) }}</span>
              <span class="c-mem">{{ memText(g.totals.memMb) }}</span>
              <span class="c-dr">{{ rateText(g.totals.readKb) }}</span>
              <span class="c-dw">{{ rateText(g.totals.writeKb) }}</span>
              <span class="c-io">{{ rateText(g.totals.readKb + g.totals.writeKb) }}</span>
              <span class="c-gpu">{{ pctText(g.totals.gpu) }}</span>
              <span class="c-net">{{ rateText(g.totals.netKb) }}</span>
              <span class="c-thr">{{ countText(g.totals.threads) }}</span>
              <span class="c-hnd">{{ countText(g.totals.handles) }}</span>
            </div>
            <template v-if="!isCollapsed(g.key)">
              <div
                v-for="r in g.rows"
                :key="`${g.key}-${r.pid}`"
                class="ap-tr ap-tr--proc"
                :class="{ 'is-selected': r.pid === selectedPid }"
                @contextmenu.prevent="openMenuForRow($event, r)"
                @click="selectedPid = r.pid"
              >
                <span class="c-name"><i class="ap-indent"></i><span class="ap-sub">{{ r.label }}</span></span>
                <span class="c-pid">{{ r.pid }}</span>
                <span class="c-cpu" :class="{ hot: r.cpu >= 20 }">{{ pctText(r.cpu) }}</span>
                <span class="c-mem">{{ memText(r.memMb) }}</span>
                <span class="c-dr">{{ rateText(r.readKb) }}</span>
                <span class="c-dw">{{ rateText(r.writeKb) }}</span>
                <span class="c-io">{{ rateText(r.readKb + r.writeKb) }}</span>
                <span class="c-gpu">{{ pctText(r.gpu) }}</span>
                <span class="c-net">{{ rateText(r.netKb) }}</span>
                <span class="c-thr">{{ countText(r.threads) }}</span>
                <span class="c-hnd">{{ countText(r.handles) }}</span>
              </div>
            </template>
          </template>
        </template>

        <template v-else>
          <div
            v-for="r in viewRows"
            :key="r.pid"
            class="ap-tr ap-tr--proc"
            :class="{ 'is-selected': r.pid === selectedPid }"
            @contextmenu.prevent="openMenuForRow($event, r)"
            @click="selectedPid = r.pid"
          >
            <span class="c-name">
              <i class="ap-tile" :style="tileStyle(appOf(r.raw))">
                <img v-if="iconOf(r.exe || appOf(r.raw))" :src="iconOf(r.exe || appOf(r.raw))" alt="" />
                <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(r.exe || appOf(r.raw))" /></svg>
              </i>
              <b class="ap-app">{{ appOf(r.raw) }}</b>
              <span class="ap-sub">{{ r.exe }}</span>
            </span>
            <span class="c-pid">{{ r.pid }}</span>
            <span class="c-cpu" :class="{ hot: r.cpu >= 20 }">{{ pctText(r.cpu) }}</span>
            <span class="c-mem">{{ memText(r.memMb) }}</span>
            <span class="c-dr">{{ rateText(r.readKb) }}</span>
            <span class="c-dw">{{ rateText(r.writeKb) }}</span>
            <span class="c-io">{{ rateText(r.readKb + r.writeKb) }}</span>
            <span class="c-gpu">{{ pctText(r.gpu) }}</span>
            <span class="c-net">{{ rateText(r.netKb) }}</span>
            <span class="c-thr">{{ countText(r.threads) }}</span>
            <span class="c-hnd">{{ countText(r.handles) }}</span>
          </div>
        </template>
      </div>

      <aside class="ap-rail">
        <template v-if="detailRow">
          <header class="ap-rail__head">
            <ReButton layout="square" icon="Back" tip="返回本机配置" aria-label="返回本机配置" @click="clearSelection" />
            <span class="ap-rail__title">进程详情</span>
            <ReButton layout="square" icon="CopyDocument" tip="复制命令行" aria-label="复制命令行" @click="copyText(detailFacts.cmd)" />
          </header>
          <div class="ap-detail__title">
            <b>{{ detailRow.label }}</b>
            <span>PID {{ detailRow.pid }}</span>
          </div>
          <div class="ap-detail__cards">
            <div class="ap-detail__card">
              <b>CPU</b>
              <strong>{{ pctText(detailFacts.cpu) }}</strong>
              <small>{{ countText(detailFacts.threads) }} 线程</small>
            </div>
            <div class="ap-detail__card">
              <b>内存</b>
              <strong>{{ detailFacts.memMb != null ? memText(detailFacts.memMb) : "—" }}</strong>
              <small>{{ countText(detailFacts.handles) }} 句柄</small>
            </div>
          </div>
          <dl class="ap-kv">
            <div><dt>状态</dt><dd>{{ detailFacts.status }}</dd></div>
            <div><dt>运行时长</dt><dd>{{ detailFacts.uptime }}</dd></div>
            <div><dt>优先级</dt><dd>{{ detailFacts.priority }}</dd></div>
            <div><dt>用户</dt><dd>{{ detailFacts.user }}</dd></div>
            <div><dt>会话</dt><dd>{{ detailFacts.session }}</dd></div>
          </dl>
          <div class="ap-detail__cmd">
            <b>命令行</b>
            <p :title="detailFacts.cmd">{{ detailFacts.cmd || "通道未提供" }}</p>
          </div>
          <div class="ap-detail__list">
            <b>子进程 <span>{{ detailChildren.length }}</span></b>
            <div v-if="!detailChildren.length" class="ap-detail__empty">没有子进程</div>
            <div v-for="c in detailChildren.slice(0, 12)" :key="c.pid" class="ap-detail__row">
              <span>{{ String(c.description || exeName(c) || c.name) }}</span><em>{{ c.pid }}</em>
            </div>
          </div>
          <div class="ap-detail__list">
            <b>线程 <span>{{ detailThreads.length }}</span></b>
            <div v-if="!detailThreads.length" class="ap-detail__empty">没有线程记录</div>
            <div v-for="t in detailThreads.slice(0, 12)" :key="t.tid" class="ap-detail__row">
              <span>TID {{ t.tid }}</span><em>{{ t.state || "—" }}</em>
            </div>
          </div>
          <div class="ap-detail__acts">
            <ReButton icon="CircleClose" type="danger" :show-text="true" @click="killRow(detailRow)">结束进程</ReButton>
            <ReButton icon="Back" :show-text="true" @click="clearSelection">返回</ReButton>
          </div>
          <p v-if="detailLoading" class="ap-tip">正在读取进程详情…</p>
          <p v-else-if="detailError" class="ap-tip">{{ detailError }}</p>
        </template>

        <template v-else>
          <header class="ap-rail__head">
            <span class="ap-rail__title">本机配置</span>
            <span class="ap-rail__icons">
              <ReButton layout="square" icon="CopyDocument" tip="复制主机信息" aria-label="复制主机信息" @click="copySpecs" />
            </span>
          </header>
          <p class="ap-tip">
            <b>操作提示</b>
            单击应用或进程查看详情，再次单击取消选中；右键打开操作菜单。
          </p>
          <div class="ap-specs">
            <div v-for="c in specCards" :key="c.key" class="ap-spec">
              <i class="ap-spec__icon" :class="`is-${c.tone}`">
                <component :is="c.icon" />
              </i>
              <div class="ap-spec__body">
                <b>{{ c.title }}</b>
                <span class="ap-spec__value" :class="{ muted: c.value === '通道未提供' }" :title="c.value">{{ c.value }}</span>
                <small v-if="c.sub" :title="c.sub">{{ c.sub }}</small>
              </div>
            </div>
          </div>
        </template>
      </aside>
    </div>

    <footer class="ap-foot">
      <span class="ap-foot__ver">v0.8.0</span>
      <span>线程 {{ countText(headTotals.threads) }}</span>
      <span>句柄 {{ countText(headTotals.handles) }}</span>
      <span>缓存 {{ cacheText }}</span>
      <span>分页缓冲池 {{ pagefileText }}</span>
      <span>已运行 {{ uptimeText }}</span>
      <span class="ap-foot__right">
        <ReTag v-if="operatorName" type="primary" size="small">{{ operatorName }}</ReTag>
      </span>
    </footer>

    <ReContextMenu
      :items="menuItems"
      :visible="menu.visible"
      :x="menu.x"
      :y="menu.y"
      :min-width="248"
      @select="onMenuSelect"
      @close="menu.visible = false"
    />
  </div>
</template>

<style scoped lang="scss">
/* 版式按参考图：行高 28 / 表头 48 / 右栏 336 / 底栏 34 */
.ap {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-container);
  color: var(--text-primary);
  font-size: 12px;
  line-height: 1.35;
}

.ap-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  height: 40px;
  padding: 0 10px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.ap-filter {
  flex: 0 1 260px;
  margin-right: auto;
}

.ap-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
}

.ap-table {
  min-height: 0;
  overflow: auto;
  background: var(--bg-container);
}
.ap-tr {
  display: grid;
  grid-template-columns: minmax(240px, 1fr) 76px 78px 100px 104px 104px 96px 66px 92px 72px 84px;
  min-width: 1080px;
  align-items: center;
  height: 28px;
  padding: 0 10px;
  border-bottom: 1px solid var(--border-subtle);
  white-space: nowrap;
}
.ap-tr > span {
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.ap-tr > .c-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  text-align: left;
}

/* 表头：合计在上、列名在下 */
.ap-tr--head {
  position: sticky;
  top: 0;
  z-index: 2;
  height: 48px;
  align-items: end;
  padding-bottom: 4px;
  background: var(--bg-container);
  border-bottom: 1px solid var(--border-default);
}
.ap-tr--head > span {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
}
.ap-tr--head > .c-name { align-items: flex-start; }
.ap-tr--head b { font-size: 12px; font-weight: 600; color: var(--text-primary); }
.ap-tr--head i { font-style: normal; font-size: 11px; color: var(--text-tertiary); }

.ap-tr--group { height: 30px; font-weight: 600; }
.ap-tr--group:hover,
.ap-tr--proc:hover { background: var(--bg-hover); }
.ap-tr.is-selected { background: color-mix(in srgb, var(--brand-500) 10%, transparent); }
.ap-tr--group .c-mem,
.ap-tr--proc .c-mem { color: var(--text-primary); }

.ap-caret {
  width: 0;
  height: 0;
  flex: 0 0 auto;
  border-left: 4px solid var(--text-tertiary);
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  transition: transform .12s;
}
.ap-caret.open { transform: rotate(90deg); }
.ap-tile {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: hsl(var(--tile-hue, 210) 70% 92%);
  color: hsl(var(--tile-hue, 210) 55% 34%);
  font-size: 9px;
  font-style: normal;
  font-weight: 600;
  overflow: hidden;
}
.ap-tile svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.ap-tile img { width: 12px; height: 12px; object-fit: contain; }
.ap-app { overflow: hidden; text-overflow: ellipsis; }
.ap-count { color: var(--text-tertiary); font-size: 11px; }
.ap-sub { color: var(--text-secondary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; }
.ap-indent { display: inline-block; width: 26px; }
.c-cpu.hot { color: var(--argus-io); }

.ap-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 24px;
  color: var(--text-secondary);
}
.ap-empty b { color: var(--text-primary); }
.ap-empty p { margin: 0; font-size: 12px; }

/* 右栏：卡片列，撑满高度 */
.ap-rail {
  align-self: stretch;
  min-height: 0;
  height: 100%;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-left: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.ap-rail__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: 0 0 auto;
}
.ap-rail__title { font-size: 14px; font-weight: 600; }
.ap-rail__icons { display: flex; gap: 4px; }
.ap-tip {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 1.55;
}
.ap-tip b { display: block; margin-bottom: 2px; color: var(--text-primary); font-weight: 600; }
.ap-specs { display: flex; flex-direction: column; gap: 2px; }
.ap-spec {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 2px;
  border-bottom: 1px solid var(--border-subtle);
}
.ap-spec__icon {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  font-size: 15px;
}
.ap-spec__icon.is-cpu { background: color-mix(in srgb, var(--argus-cpu) 16%, transparent); color: var(--argus-cpu); }
.ap-spec__icon.is-mem { background: color-mix(in srgb, var(--argus-mem) 16%, transparent); color: var(--argus-mem); }
.ap-spec__icon.is-io { background: color-mix(in srgb, var(--argus-io) 16%, transparent); color: var(--argus-io); }
.ap-spec__icon.is-net { background: color-mix(in srgb, var(--argus-net) 16%, transparent); color: var(--argus-net); }
.ap-spec__icon.is-gpu { background: color-mix(in srgb, var(--argus-gpu) 16%, transparent); color: var(--argus-gpu); }
.ap-spec__body { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.ap-spec b { font-size: 11px; font-weight: 600; color: var(--text-secondary); }
.ap-spec__value { font-size: 13px; color: var(--text-primary); overflow-wrap: anywhere; }
.ap-spec__value.muted { color: var(--text-tertiary); }
.ap-spec small { font-size: 11px; color: var(--text-tertiary); overflow-wrap: anywhere; white-space: pre-line; }

.ap-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 16px;
  height: 34px;
  padding: 0 12px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-container);
  color: var(--text-secondary);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
}
.ap-foot__ver { color: var(--text-tertiary); }
.ap-foot__right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.ap-pill {
  padding: 2px 10px;
  border: 1px solid var(--border-default);
  border-radius: 999px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
}
.ap-pill:hover { background: var(--bg-hover); }
.ap-admin {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--brand-500);
  color: var(--text-inverse);
  font-size: 11px;
}

/* 工具条：视图类型分段 + 隐藏系统进程 + 隐藏右栏（对照参考图右上三组） */
.ap-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
}
.ap-seg__btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 26px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}
.ap-seg__btn svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.ap-seg__btn.is-on { background: var(--bg-container); color: var(--text-primary); box-shadow: 0 1px 2px rgb(0 0 0 / .08); }
.ap-seg__btn:hover { color: var(--text-primary); }
.ap-square {
  display: grid;
  place-items: center;
  width: 34px;
  height: 30px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-container);
  color: var(--text-secondary);
  cursor: pointer;
}
.ap-square svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.ap-square.is-on { color: var(--brand-500); border-color: var(--brand-500); }
.ap-square.is-on .ap-square__fill { fill: color-mix(in srgb, var(--brand-500) 22%, transparent); }

/* 顶部实时图表 */
.ap-vitals {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.ap-vital {
  position: relative;
  padding: 8px 12px 0;
  border-right: 1px solid var(--border-subtle);
  min-height: 76px;
  overflow: hidden;
}
.ap-vital:last-child { border-right: 0; }
.ap-vital__head { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text-secondary); }
.ap-vital__dot { width: 7px; height: 7px; border-radius: 50%; background: var(--argus-cpu); }
.ap-vital.is-mem .ap-vital__dot { background: var(--argus-mem); }
.ap-vital.is-io .ap-vital__dot { background: var(--argus-io); }
.ap-vital.is-net .ap-vital__dot { background: var(--argus-net); }
.ap-vital.is-gpu .ap-vital__dot { background: var(--argus-gpu); }
.ap-vital__peak { margin-left: auto; font-size: 10px; color: var(--text-tertiary); }
.ap-vital__value {
  margin-top: 2px;
  font-size: 22px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.ap-vital__spark { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: 30px; }
.ap-vital__spark path { fill: none; stroke: var(--argus-cpu); stroke-width: 1.4; }
.ap-vital.is-mem .ap-vital__spark path { stroke: var(--argus-mem); }
.ap-vital.is-io .ap-vital__spark path { stroke: var(--argus-io); }
.ap-vital.is-net .ap-vital__spark path { stroke: var(--argus-net); }
.ap-vital.is-gpu .ap-vital__spark path { stroke: var(--argus-gpu); }

/* 排序指示 */
.ap-tr--head > span { cursor: pointer; user-select: none; }
.ap-tr--head > span:hover i { color: var(--text-secondary); }
.ap-sort { margin-left: 2px; font-size: 9px; color: var(--brand-500); }

/* 网格视图：应用卡片 */
.ap-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 10px;
  padding: 12px;
}
.ap-grid__card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--bg-container);
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}
.ap-grid__card:hover { border-color: var(--brand-500); }
.ap-tile--lg { width: 32px; height: 32px; border-radius: 8px; font-size: 14px; }
.ap-grid__name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.ap-grid__sub { display: block; font-size: 11px; color: var(--text-tertiary); }
.ap-grid__cpu { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--text-secondary); }

/* 隐藏右栏 */
.ap-body.is-rail-hidden { grid-template-columns: minmax(0, 1fr); }
.ap-body.is-rail-hidden > .ap-rail { display: none; }

/* 进程详情（右栏第二态） */
.ap-back {
  padding: 2px 8px;
  border: 1px solid var(--border-default);
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
}
.ap-back:hover { background: var(--bg-hover); color: var(--text-primary); }
.ap-detail__title { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.ap-detail__title b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-detail__title span { color: var(--text-tertiary); font-size: 11px; }
.ap-detail__cards { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ap-detail__card {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
}
.ap-detail__card b { font-size: 11px; font-weight: 600; color: var(--text-secondary); }
.ap-detail__card strong { font-size: 18px; font-variant-numeric: tabular-nums; }
.ap-detail__card small { font-size: 11px; color: var(--text-tertiary); }
.ap-kv { margin: 0; display: flex; flex-direction: column; gap: 4px; }
.ap-kv > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.ap-kv dt { color: var(--text-tertiary); font-size: 11px; }
.ap-kv dd { margin: 0; font-size: 12px; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-detail__cmd { display: flex; flex-direction: column; gap: 4px; }
.ap-detail__cmd b { font-size: 11px; color: var(--text-secondary); }
.ap-detail__cmd p {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-family: var(--font-family-mono, monospace);
  font-size: 11px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  max-height: 84px;
  overflow: auto;
}
.ap-detail__list { display: flex; flex-direction: column; gap: 2px; }
.ap-detail__list > b { font-size: 11px; color: var(--text-secondary); }
.ap-detail__list > b span { color: var(--text-tertiary); font-weight: 400; }
.ap-detail__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 3px 0;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 11px;
}
.ap-detail__row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-detail__row em { font-style: normal; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.ap-detail__empty { padding: 4px 0; color: var(--text-tertiary); font-size: 11px; }
.ap-detail__acts { display: flex; gap: 8px; justify-content: flex-end; }
</style>
