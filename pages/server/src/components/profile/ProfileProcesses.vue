<script setup lang="ts">
/**
 * 进程分区 —— 资源排名列表 + 固定详情区。
 *
 * <p>设计意图：进程页最常见的问题是「谁在吃 CPU / 内存」，所以默认按占用降序排成横向条，
 * 一眼看出头部；条长按当前指标的最大值归一，而不是按 100%，否则 CPU 5% 的进程会全部看起来一样长。
 * 点击行在详情区显示命令行、路径、父进程、启动时间、线程与子进程，保留重启 / 结束 / 内存分析入口。</p>
 *
 * <p>字段来自 {@code ProcessRowVO}：pid / ppid / name / user / cpu / memory / threads / startTime / command / path。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useId, watch } from "vue";
import { message } from "@repo/core";
import ReContextMenu, { type ReContextMenuItem } from "@repo/ui/re-context-menu";
import {
  fmt1,
  fmtMemory,
  leadTileOf,
  numOf,
  processTone,
  type Tone,
} from "../../utils/hostProfileUi";
import { fetchProcessChildren, fetchProcessParent, fetchProcessThreads, fetchProcesses, releaseMemory, type ThreadInfo } from "../../api/hostRuntime";
import { fetchHighlightRules, type HighlightRule } from "../../api/hostProfile";
import { highlightStyleOf, highlightRulesVersion } from "../../utils/hostHighlight";
import ProfileSectionShell from "./ProfileSectionShell.vue";
import ProfileProcessProperties from "./ProfileProcessProperties.vue";
import ProfileProcessTune from "./ProfileProcessTune.vue";
import ProfileProcessDetail from "./ProfileProcessDetail.vue";
import ProfileColumnDialog from "./ProfileColumnDialog.vue";
import ProcessHostSpec, { type HostSpec } from "./ProcessHostSpec.vue";
import {
  PROCESS_COLUMNS,
  PROCESS_COLUMN_BY_ID,
  defaultProcessColumns,
  processCellText,
  type ProcessColumnId,
} from "./processColumns";
import type { StripItem } from "./types";
import { usageColor } from "../../utils/hostMetricUi";
import { clampPct, fmtMb, fmtRate, type PerfModel } from "./perf-detail/model";

interface Props {
  rows: Record<string, any>[];
  keyword?: string;
  loading?: boolean;
  error?: string;
  /** 后端分页状态，透传给外壳 */
  paged?: boolean;
  page?: number;
  pageSize?: number;
  total?: number;
  truncated?: boolean;
  /** 正在执行动作的行键（restart-<pid> / kill-<pid>），用于禁用按钮 */
  busyKey?: string;
  /** 批量动作进行中的进度文案（如「结束中 3/12…」），驱动进度横幅与按钮禁用 */
  busyText?: string;
  /** 目标主机 ID，用于拉取线程/子进程 */
  hostId?: number;
  /** 主机规格（右侧「本机配置」卡；父级不传时该卡各字段显示未采集） */
  spec?: HostSpec | null;
  /** 顶部 vitals 带的数据（与性能页同源；不传则不显示该带） */
  vitals?: PerfModel | null;
}

const props = withDefaults(defineProps<Props>(), {
  keyword: "",
  loading: false,
  error: "",
  paged: true,
  page: 1,
  pageSize: 10,
  total: 0,
  truncated: false,
  busyKey: "",
  busyText: "",
  hostId: undefined as number | undefined,
});

const emit = defineEmits<{
  (e: "search", keyword: string): void;
  (e: "commit", keyword: string): void;
  (e: "page", delta: number): void;
  (e: "refresh"): void;
  (e: "restart", row: Record<string, any>): void;
  (e: "kill", row: Record<string, any>): void;
  /** 批量动作：一次选择多行时由父级统一确认一次，避免弹 N 个确认框 */
  (e: "restart-many", rows: Record<string, any>[]): void;
  (e: "kill-many", rows: Record<string, any>[]): void;
  /** 挂起 / 恢复进程（只改运行态） */
  (e: "suspend", row: Record<string, any>): void;
  (e: "resume", row: Record<string, any>): void;
  /** 优先级 / 亲和设置完成，父级据此提示 */
  (e: "tuned", message: string): void;
  (e: "analyze"): void;
  (e: "open-vitals", key: "cpu" | "mem" | "disk" | "net" | "gpu"): void;
  (e: "open-observe", row: Record<string, any>): void;
}>();

/** 排名依据：CPU 还是内存 */
const metric = ref<"cpu" | "mem">("cpu");

/** Argus vitals 带：默认显示，本地可关（BandMode 的 auto/show/hide 在 Web 端只保留显隐） */
const vitalsVisible = ref(true);

type VitalKey = "cpu" | "mem" | "disk" | "net" | "gpu";
interface VitalCard {
  key: VitalKey;
  label: string;
  figure: string;
  unit: string;
  detail: string;
  scaleTop: string;
  hist: number[];
  flex: number;
}
const vitalCards = computed<VitalCard[]>(() => {
  const m = props.vitals;
  if (!m) return [];
  const cards: VitalCard[] = [
    {
      key: "cpu",
      label: "CPU",
      figure: m.cpuUsage == null ? "—" : fmt1(clampPct(m.cpuUsage)),
      unit: m.cpuUsage == null ? "" : "%",
      detail: [m.cpuFreqMhz ? `${Math.round(m.cpuFreqMhz / 10) / 100} GHz` : "", m.cpuTempC != null ? `${fmt1(m.cpuTempC)} ℃` : "", m.cpuPowerW != null ? `${fmt1(m.cpuPowerW)} W` : ""].filter(Boolean).join(" · "),
      scaleTop: "100%",
      hist: m.cpuHist,
      flex: 1.3,
    },
    {
      key: "mem",
      label: "内存",
      figure: m.memUsedMb != null ? fmtMb(m.memUsedMb) : "—",
      unit: m.memTotalMb ? `/ ${fmtMb(m.memTotalMb)}` : "",
      detail: m.memPercent == null ? "" : `${fmt1(clampPct(m.memPercent))}%`,
      scaleTop: m.memTotalMb ? fmtMb(m.memTotalMb) : "—",
      hist: m.memHist,
      flex: 1,
    },
    {
      key: "disk",
      label: "磁盘",
      figure: fmtRate(m.diskReadKbs),
      unit: "",
      detail: `写入 ${fmtRate(m.diskWriteKbs)}`,
      scaleTop: "传输速率",
      hist: m.diskReadHist,
      flex: 1,
    },
    {
      key: "net",
      label: "网络",
      figure: fmtRate(m.netRxKb),
      unit: "",
      detail: `发送 ${fmtRate(m.netTxKb)}`,
      scaleTop: "收发速率",
      hist: m.netRxHist,
      flex: 1,
    },
  ];
  if (m.gpuPercent != null || m.gpuText?.trim()) {
    cards.push({
      key: "gpu",
      label: "GPU",
      figure: m.gpuPercent == null ? "—" : fmt1(clampPct(m.gpuPercent)),
      unit: m.gpuPercent == null ? "" : "%",
      detail: m.gpuText?.trim() ?? "",
      scaleTop: "100%",
      hist: [],
      flex: 1,
    });
  }
  return cards;
});

function vitalSpark(hist: number[]): string {
  const list = (hist ?? []).slice(-48);
  if (list.length < 2) return "";
  const max = Math.max(...list, 1);
  const step = 100 / (list.length - 1);
  return list.map((v, i) => `${(i * step).toFixed(1)},${(100 - (Number(v) / max) * 100).toFixed(1)}`).join(" ");
}

/* ---------- 列配置（定义见 processColumns.ts，设置按本机持久化） ---------- */

const COLUMN_STORE_KEY = "monitor:host-profile:process-columns";

/** 列选择弹窗是否展开 */
const columnDialogOpen = ref(false);

/** 当前启用的列（含顺序）；固定列始终在最前 */
const columns = ref<ProcessColumnId[]>(loadColumns());

/**
 * 读取本机记住的列配置。
 *
 * <p>只接受已知列名并把固定列补齐在最前：旧版本、被手改过的值、以及已删除的列
 * 都不能把栅格拼坏。</p>
 */
function loadColumns(): ProcessColumnId[] {
  const fixedIds = PROCESS_COLUMNS.filter(c => c.fixed).map(c => c.id);
  try {
    const raw = localStorage.getItem(COLUMN_STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return defaultProcessColumns();
    const known = parsed.filter((k: unknown): k is ProcessColumnId =>
      typeof k === "string" && !!PROCESS_COLUMN_BY_ID[k]);
    if (!known.length) return defaultProcessColumns();
    return [...fixedIds, ...known.filter(id => !fixedIds.includes(id))];
  } catch {
    return defaultProcessColumns();
  }
}

/** 弹窗确定后写入并持久化 */
function applyColumns(next: ProcessColumnId[]): void {
  const fixedIds = PROCESS_COLUMNS.filter(c => c.fixed).map(c => c.id);
  columns.value = [...fixedIds, ...next.filter(id => !fixedIds.includes(id))];
  try {
    localStorage.setItem(COLUMN_STORE_KEY, JSON.stringify(columns.value));
  } catch {
    // 存储不可用（隐私模式）时本次会话仍生效，不阻断
  }
}

/** 当前可见列的定义（按顺序） */
const visibleDefs = computed(() =>
  columns.value
    .map(id => PROCESS_COLUMN_BY_ID[id])
    .filter((c): c is NonNullable<typeof c> => !!c));

/**
 * 按可见列拼出栅格。
 *
 * <p>固定前三格：勾选框 / 展开箭头 / 进程图标；其后逐列取定义里的宽度。
 * 表头与行共用同一个 CSS 变量，任一处顺序改动都必须同步这里。</p>
 */
const procCols = computed(() => {
  const wide: string[] = ["18px", "14px", "28px"];
  const mid: string[] = ["18px", "12px", "26px"];
  for (const col of visibleDefs.value) {
    wide.push(col.widthWide);
    mid.push(col.widthMid);
  }
  return {
    "--proc-cols-wide": wide.join(" "),
    "--proc-cols-mid": mid.join(" "),
    "--proc-cols-narrow": mid.join(" "),
  } as Record<string, string>;
});

/** 行内某列的展示文本 */
function cellText(row: Record<string, any>, columnId: ProcessColumnId): string {
  const def = PROCESS_COLUMN_BY_ID[columnId];
  return def ? processCellText(row, def) : "—";
}

/** 该列是否可点表头排序 */
function sortableOf(id: ProcessColumnId): "value" | "name" | "pid" | "user" | null {
  if (id === "name") return "name";
  if (id === "pid") return "pid";
  if (id === "user") return "user";
  if (id === "cpu" || id === "memory") return "value";
  return null;
}

/** 点击表头：CPU / 内存列顺带切换排名依据 */
function sortColumn(id: ProcessColumnId): void {
  const key = sortableOf(id);
  if (!key) return;
  if (id === "cpu") metric.value = "cpu";
  if (id === "memory") metric.value = "mem";
  sortBy(key);
}

/** 该列当前是否是激活的排序列 */
function isSorted(id: ProcessColumnId): boolean {
  const key = sortableOf(id);
  return !!key && sortKey.value === key;
}

/** 该列排序方向箭头 */
function caretOfColumn(id: ProcessColumnId): string {
  const key = sortableOf(id);
  return key ? caretOf(key) : "";
}

/**
 * 承载占用条的列：当前排名指标所在的列。
 *
 * <p>条长按本页最大值归一，放在指标列里比单开一列省宽度（Argus 也是这么排的）。</p>
 */
const metricColumn = computed<ProcessColumnId>(() => (metric.value === "cpu" ? "cpu" : "memory"));

/** 该列是否渲染占用条 */
function hasBar(id: ProcessColumnId): boolean {
  return id === metricColumn.value;
}

/* ---------- 每进程 CPU 趋势（本页会话内自行采样，不依赖后端） ---------- */

/** 每个进程保留的采样点数量 */
const TREND_POINTS = 24;
/** pid → 最近的 CPU 百分比序列 */
const trendMap = ref<Map<number, number[]>>(new Map());

/**
 * 每次进程列表刷新时记录一轮 CPU。
 *
 * <p>趋势只在本页会话内有效（重新进入页面从空开始）；取不到 CPU 的进程不记，
 * 避免在曲线上画出假的 0。</p>
 */
function recordTrend(): void {
  const next = new Map<number, number[]>();
  for (const row of props.rows) {
    const pid = numOf(row.pid);
    if (pid <= 0) continue;
    const raw = Number(row.cpu);
    if (!Number.isFinite(raw)) continue;
    const value = Math.max(0, Math.min(100, raw));
    const history = trendMap.value.get(pid) ?? [];
    next.set(pid, [...history, value].slice(-TREND_POINTS));
  }
  trendMap.value = next;
}

/**
 * 生成迷你曲线的 SVG polyline 坐标。
 *
 * @param pid 进程号
 * @return {@code x,y x,y} 点串；样本不足 2 个时返回空串
 */
function sparkPoints(pid: number): string {
  const series = trendMap.value.get(pid) ?? [];
  if (series.length < 2) return "";
  const width = 60;
  const height = 16;
  const max = Math.max(10, ...series);
  return series
    .map((v, i) => `${(i / (series.length - 1)) * width},${height - (v / max) * height}`)
    .join(" ");
}

/** 表头排序键：value 跟随当前指标（CPU/内存），另支持进程名 / PID / 用户 */
const sortKey = ref<"value" | "name" | "pid" | "user">("value");
/** 排序方向：数值列默认降序（占用最高的在前） */
const sortDir = ref<"asc" | "desc">("desc");

/**
 * 点击表头排序：同键切换方向，换键按列型给默认方向（数值列降序、文本列升序在前）。
 *
 * @param key 表头列标识
 */
function sortBy(key: "value" | "name" | "pid" | "user"): void {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === "asc" ? "desc" : "asc";
    return;
  }
  sortKey.value = key;
  sortDir.value = key === "name" || key === "user" ? "asc" : "desc";
}

/** 表头排序指示符：未排序 ⇅，升序 ↑，降序 ↓ */
function caretOf(key: "value" | "name" | "pid" | "user"): string {
  if (sortKey.value !== key) return "⇅";
  return sortDir.value === "asc" ? "↑" : "↓";
}

/** 页内排序：后端已按页返回，这里只决定「当前页内」的先后 */
function applySort(list: ProcView[]): void {
  const dir = sortDir.value === "asc" ? 1 : -1;
  if (sortKey.value === "name") {
    list.sort((a, b) => dir * String(a.raw.name ?? "").localeCompare(String(b.raw.name ?? ""), "zh-CN"));
  } else if (sortKey.value === "pid") {
    list.sort((a, b) => dir * (a.pid - b.pid));
  } else if (sortKey.value === "user") {
    list.sort((a, b) => dir * String(a.raw.user ?? "").localeCompare(String(b.raw.user ?? ""), "zh-CN"));
  } else {
    list.sort((a, b) => dir * (a.value - b.value));
  }
}

/** PID 过滤关键字（本地过滤当前页） */
const pidFilter = ref("");

/** 行色图例默认折叠，点击「颜色说明」展开 */
const legendOpen = ref(false);

/** 当前查看的进程；只改变详情区，保持排名列表稳定。 */
const expandedPid = ref<number | null>(null);
/** 固定详情区与列表共用当前行；翻页后不保留已离开当前结果的进程。 */
const inspectorId = `process-inspector-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

/** 后端线程列表缓存：pid → ThreadInfo[] */
const threadsMap = ref<Map<number, ThreadInfo[]>>(new Map());
/** 后端子进程列表缓存：pid → ProcessInfo[] */
const childrenMap = ref<Map<number, Record<string, any>[]>>(new Map());
/** 后端父进程缓存：pid → 父进程行（null 表示父进程已退出 / 无权限） */
const parentMap = ref<Map<number, Record<string, any> | null>>(new Map());
/** 父进程查询失败的 pid（与「父进程已退出」区分，避免版本不匹配时误报） */
const parentFailed = ref<Set<number>>(new Set());
/** 子进程查询失败的 pid（旧后端全表扫描超时等，与「没有子进程」区分） */
const childrenFailed = ref<Set<number>>(new Set());
/** 线程查询失败的 pid（接口不可达/超时，与「无线程」区分） */
const threadsFailed = ref<Set<number>>(new Set());
/** 本次会话内被挂起的 pid：进程列表不返回挂起态，只能记在本地用于切换按钮语义 */
const pausedPids = ref<Set<number>>(new Set());
/** 正在拉取详情的 pid（防重复请求） */
const loadingDetail = ref<number | null>(null);

/** 行视图：把等级、图标、当前指标值一次算好 */
interface ProcView {
  raw: Record<string, any>;
  pid: number;
  tone: Tone;
  tile: { brand: string; bg: string; glyph: string; letter: string };
  value: number;
  valueText: string;
  ratio: number;
  /** 子进程树层级（仅展开区子进程行使用） */
  _depth?: number;
  /** 应用分组键（同名进程收成一组时才设置） */
  groupKey?: string;
  /** 该组的进程总数（仅组头行有值，>1 才显示角标） */
  groupSize?: number;
  /** 该组当前是否已展开 */
  groupExpanded?: boolean;
  /** 组内成员的缩进层级（仅展开后的成员行有值） */
  groupDepth?: number;
  /** 组头行的聚合读数（已格式化；按列 id 索引） */
  groupAgg?: Record<string, string>;
}

/** 字节数 → B/KB/MB/GB（用于组聚合列） */
function fmtAggBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${i === 0 ? Math.round(value) : Math.round(value * 10) / 10} ${units[i]}`;
}

/**
 * 一组进程的合计读数。
 *
 * <p>与 Argus 的分组行一致：组头显示该组的 CPU / 内存 / 磁盘读写 / IO / 线程合计，
 * 让人不进组也能看出「这一组整体在吃多少」。任一成员缺该字段就按 0 计（组内求和语义）。</p>
 *
 * @param members 同组进程
 * @return 列 id → 格式化文本
 */
function aggregateOf(members: ProcView[]): Record<string, string> {
  const sum = (pick: (r: Record<string, any>) => unknown): number => {
    let total = 0;
    for (const m of members) {
      const value = Number(pick(m.raw));
      if (Number.isFinite(value)) total += value;
    }
    return total;
  };
  const read = sum(r => r.ioReadBytes);
  const write = sum(r => r.ioWriteBytes);
  const memMb = sum(r => r.memory);
  return {
    // 组头行不显示具体 PID（它代表一整组）
    pid: "",
    cpu: `${Math.round(sum(r => r.cpu) * 10) / 10}%`,
    memory: memMb >= 1024 ? `${Math.round(memMb / 1024 * 10) / 10} GB` : `${Math.round(memMb)} MB`,
    diskRead: fmtAggBytes(read),
    diskWrite: fmtAggBytes(write),
    io: fmtAggBytes(read + write),
    threads: String(sum(r => r.threads ?? r.threadCount)),
  };
}

/**
 * 已展开的应用分组键。
 *
 * <p>默认折叠：同名进程（如多个 node.exe）收成一行并在名称右侧给出计数，与任务管理器
 * 的「应用分组」一致。折叠只影响**渲染**，`view` 仍是完整列表，选中、排序、
 * 检查器与子进程树都按真实进程计算，不会因为折叠丢数据。</p>
 */
const expandedGroups = ref<Set<string>>(new Set());

/** 分组键：按进程名归并（大小写不敏感），没有名字时退回 pid 自成一组 */
function groupKeyOf(raw: Record<string, any>): string {
  const name = String(raw?.name ?? "").trim().toLowerCase();
  return name || `pid:${numOf(raw?.pid)}`;
}

/** 展开 / 折叠一个应用分组 */
function toggleGroup(key: string): void {
  const next = new Set(expandedGroups.value);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  expandedGroups.value = next;
}

const view = computed<ProcView[]>(() => {
  // PID 过滤：本地过滤当前页
  const pf = pidFilter.value.trim().toLowerCase();
  const filteredRows = pf
    ? props.rows.filter(r => String(numOf(r.pid)).toLowerCase().includes(pf))
    : props.rows;
  const list = filteredRows.map(raw => {
    const pid = numOf(raw.pid);
    const value = metric.value === "cpu" ? numOf(raw.cpu) : numOf(raw.memory);
    return {
      raw,
      pid,
      tone: processTone(raw),
      tile: leadTileOf("processes", raw),
      value,
      valueText: metric.value === "cpu" ? `${fmt1(raw.cpu)}%` : fmtMemory(raw.memory),
      ratio: 0,
    };
  });
  // 条长按最大值归一：头部满格，尾部才看得出差距；最大值为 0 时全部空条
  const max = list.reduce((m, it) => (it.value > m ? it.value : m), 0);
  list.forEach(it => { it.ratio = max > 0 ? it.value / max * 100 : 0; });
  // 表头排序：后端已按页返回，这里只决定「当前页内」的先后
  applySort(list);
  return list;
});
/**
 * 进程视图模式（对齐图 4 的三个切换按钮）：
 * {@code flat} 平铺、{@code tree} 按父子关系嵌套、{@code detail} 按应用分组折叠。
 */
type ProcessViewMode = "flat" | "tree" | "detail";

const VIEW_MODES: Array<{ key: ProcessViewMode; label: string; icon: string }> = [
  { key: "flat", label: "列表", icon: "Menu" },
  { key: "tree", label: "进程树", icon: "Operation" },
  { key: "detail", label: "详细信息（按应用分组）", icon: "Grid" },
];

/** 当前视图模式 */
const viewMode = ref<ProcessViewMode>("detail");

/**
 * 按父子关系把列表转成进程树。
 *
 * <p>以「ppid 不在本页」的进程为根（跨页父子在这里断链，按根处理），逐层缩进输出。
 * 深度上限 12 层，防止异常数据里的环把页面递归爆栈。</p>
 */
function buildProcessTree(rows: ProcView[]): ProcView[] {
  const byPid = new Map<number, ProcView>();
  for (const r of rows) byPid.set(r.pid, r);
  const children = new Map<number, ProcView[]>();
  const roots: ProcView[] = [];
  for (const r of rows) {
    const ppid = numOf(r.raw.ppid);
    if (ppid > 0 && ppid !== r.pid && byPid.has(ppid)) {
      const list = children.get(ppid);
      if (list) list.push(r);
      else children.set(ppid, [r]);
    } else {
      roots.push(r);
    }
  }
  const out: ProcView[] = [];
  const walk = (node: ProcView, depth: number): void => {
    if (depth > 12) return;
    out.push(depth > 0 ? { ...node, groupDepth: depth } : node);
    for (const child of children.get(node.pid) ?? []) walk(child, depth + 1);
  };
  for (const root of roots) walk(root, 0);
  return out;
}

/**
 * 渲染用行列表：按当前视图模式产出。
 *
 * <p>{@code detail} 把同名进程按「应用」折叠成一行（组头带计数角标与聚合读数）；
 * {@code tree} 按真实父子关系嵌套；{@code flat} 就是后端返回的扁平列表。</p>
 */
const displayRows = computed<ProcView[]>(() => {
  if (viewMode.value === "flat") return view.value;
  if (viewMode.value === "tree") return buildProcessTree(view.value);
  const buckets = new Map<string, ProcView[]>();
  const order: string[] = [];
  for (const p of view.value) {
    const key = groupKeyOf(p.raw);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(p);
    } else {
      buckets.set(key, [p]);
      order.push(key);
    }
  }
  const out: ProcView[] = [];
  for (const key of order) {
    const members = buckets.get(key) ?? [];
    if (members.length === 1) {
      out.push(members[0]);
      continue;
    }
    const expanded = expandedGroups.value.has(key);
    out.push({ ...members[0], groupKey: key, groupSize: members.length, groupExpanded: expanded, groupAgg: aggregateOf(members) });
    if (expanded) {
      for (const m of members.slice(1)) {
        out.push({ ...m, groupKey: key, groupDepth: 1 });
      }
    }
  }
  return out;
});

const inspectedProcess = computed(() => view.value.find(p => p.pid === expandedPid.value) ?? null);

/**
 * pid → 本页内的后代进程数（名称右侧的分组计数徽标用）。
 *
 * <p>按 ppid 关系回溯每一条进程的所有祖先，一次遍历就把「每个父进程有多少后代」算齐，
 * 避免在模板里对每行都跑一遍深搜。跨页的父子装配不到，这里只统计本页可见关系。</p>
 */
const childCountMap = computed<Map<number, number>>(() => {
  const map = new Map<number, number>();
  const byPid = new Map<number, ProcView>();
  for (const p of view.value) byPid.set(p.pid, p);
  for (const p of view.value) {
    let parent = numOf(p.raw?.ppid);
    let guard = 0;
    while (parent > 0 && guard < 8) {
      map.set(parent, (map.get(parent) ?? 0) + 1);
      const up = byPid.get(parent);
      if (!up) break;
      parent = numOf(up.raw?.ppid);
      guard += 1;
    }
  }
  return map;
});

/** 该进程在本页内的后代数量 */
function pageChildCount(pid: number): number {
  return childCountMap.value.get(pid) ?? 0;
}

/** 当前检视的进程是否已被本次会话挂起 */
const inspectedPaused = computed(() => {
  const pid = inspectedProcess.value?.pid;
  return pid != null && pausedPids.value.has(pid);
});

/**
 * 切换挂起 / 恢复。
 *
 * <p>进程列表不返回挂起态，因此「已挂起」只在本组件内记忆；刷新页面后按钮回到「挂起」，
 * 对已挂起的进程再点一次也只是幂等挂起，不会造成状态错乱。</p>
 *
 * @param row 目标进程行
 */
function togglePause(row: Record<string, any>): void {
  const pid = Number(row?.pid ?? 0);
  if (pid <= 0) return;
  const next = new Set(pausedPids.value);
  if (next.has(pid)) {
    next.delete(pid);
    pausedPids.value = next;
    emit("resume", row);
  } else {
    next.add(pid);
    pausedPids.value = next;
    emit("suspend", row);
  }
}

/**
 * 结束进程树：子进程 + 自身一次性交给父级。
 *
 * <p>复用 `kill-many` 通道而不是再开一个事件：父级对批量结束只弹一次确认、逐条执行，
 * 语义正是「结束整棵树」，不必让调用方为树形再写一套确认与回滚。</p>
 *
 * @param row 树根进程行
 */
function killTreeOf(row: Record<string, any>): void {
  const pid = numOf(row?.pid);
  const children = pid > 0 ? childrenOf(pid) : [];
  emit("kill-many", [...children.map(c => c.raw), row]);
}

watch(() => props.rows, () => {
  if (expandedPid.value != null && !props.rows.some(r => numOf(r.pid) === expandedPid.value)) expandedPid.value = null;
});
// 趋势采样：列表每刷新一轮记一次，供「趋势 · CPU」列画迷你曲线
watch(() => props.rows, recordTrend, { immediate: true });

/**
 * 某进程的子进程（当前页内 ppid 关联）。
 *
 * <p>展开区展示的是「进程树的下层」而非详情文本：谁的 ppid 指向该 pid，
 * 谁就是它的子进程。当前页是后端按页返回的，跨页父子装配不到，这里只输出页内
 * 可见的子树；详情文本移到 hover 浮层。</p>
 *
 * @param pid 父进程 pid
 */
function childrenOf(pid: number): ProcView[] {
  if (!pid || pid <= 0) return [];
  const seen = new Set<number>();
  const children: ProcView[] = [];
  // 递归搜集：子进程还有自己的子进程（孙进程）也一并列出来，形成缩进层级
  const walk = (parent: number, depth: number): void => {
    if (depth > 4) return;
    for (const v of view.value) {
      if (seen.has(v.pid)) continue;
      if (numOf(v.raw.ppid) === parent) {
        seen.add(v.pid);
        children.push({ ...v, _depth: depth });
        walk(v.pid, depth + 1);
      }
    }
  };
  walk(pid, 0);
  return children;
}

/** 聚合条：进程数、内存合计、最高 CPU、最高内存 */
const strip = computed<StripItem[]>(() => {
  const rows = props.rows;
  let memTotal = 0;
  let cpuMax = 0;
  let memMax = 0;
  for (const r of rows) {
    memTotal += numOf(r.memory);
    cpuMax = Math.max(cpuMax, numOf(r.cpu));
    memMax = Math.max(memMax, numOf(r.memory));
  }
  const count = props.paged ? props.total : rows.length;
  return [
    { label: "进程数", value: `${count} 个` },
    { label: "本页内存合计", value: fmtMemory(memTotal) },
    { label: "最高 CPU", value: `${fmt1(cpuMax)}%`, tone: cpuMax >= 85 ? "bad" : cpuMax >= 50 ? "warn" : "" },
    { label: "最高内存", value: fmtMemory(memMax), tone: memMax >= 4096 ? "bad" : memMax >= 1024 ? "warn" : "" },
  ];
});

/**
 * Argus 进程表头总计（每列标签上方一行，15px）。
 *
 * <p>只用已有真实源：名称=台账总数；CPU/内存=宿主整机值；磁盘读/写与 I/O
 * 只在后端已回传逐进程累计字节时求本页和；GPU/网络/线程/句柄没有整机或逐进程
 * 源时留空，不拿本页进程字段冒充整机总量。</p>
 */
const headerTotals = computed<Record<string, string>>(() => {
  const rows = props.rows;
  const count = props.paged ? props.total : rows.length;
  const numOrNull = (v: unknown): number | null => {
    const n = Number(v);
    return v == null || v === "" || !Number.isFinite(n) ? null : n;
  };
  const sumBytes = (key: string): number | null => {
    let total: number | null = null;
    for (const r of rows) {
      const n = numOrNull(r[key]);
      if (n == null) continue;
      total = (total ?? 0) + n;
    }
    return total;
  };
  const fmtBytesTotal = (v: number | null): string => {
    if (v == null) return "—";
    if (v < 1024) return `${Math.round(v)} B`;
    const units = ["KB", "MB", "GB", "TB", "PB"];
    let n = v / 1024;
    let i = 0;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i += 1;
    }
    return `${Math.round(n * 10) / 10} ${units[i]}`;
  };
  const read = sumBytes("ioReadBytes");
  const write = sumBytes("ioWriteBytes");
  const m = props.vitals;
  return {
    name: count > 0 ? `${count} 个进程` : "",
    cpu: m?.cpuUsage == null ? "" : `${fmt1(clampPct(m.cpuUsage))}%`,
    memory: m?.memPercent == null ? "" : `${fmt1(clampPct(m.memPercent))}%`,
    diskRead: fmtBytesTotal(read),
    diskWrite: fmtBytesTotal(write),
    io: read == null || write == null ? "—" : fmtBytesTotal(read + write),
  };
});

function toggleRow(pid: number): void {
  if (expandedPid.value === pid) {
    expandedPid.value = null;
    return;
  }
  expandedPid.value = pid;
  loadDetail(pid);
}

/** 完整进程表短缓存：老后端没有 /parent 时用它按 ppid 反查父进程 */
let fullListCache: { hostId?: number; at: number; rows: Record<string, any>[] } | null = null;

/** 拉取当前主机完整进程表（5 秒内复用，避免连续展开多行时重复全表扫描） */
async function fullProcessList(): Promise<Record<string, any>[]> {
  const now = Date.now();
  if (fullListCache && fullListCache.hostId === props.hostId && now - fullListCache.at < 5000) {
    return fullListCache.rows;
  }
  const res = await fetchProcesses({ page: 1, pageSize: 10000, hostId: props.hostId });
  const rows = (res?.list ?? []) as Record<string, any>[];
  fullListCache = { hostId: props.hostId, at: now, rows };
  return rows;
}

/**
 * 解析启动该进程的父进程行。
 *
 * <p>新后端有 {@code /parent}；旧部署没有该端点（404），退回一次性拉完整进程表
 * 按 ppid 反查。两条路都失败才返回 ok=false，由 UI 显示「查询失败」，
 * 不能把接口失败误报成「父进程已退出」。</p>
 *
 * @param pid  进程号
 * @param ppid 父进程号
 * @returns ok=false 表示查询失败；rows 最多一条
 */
async function loadParent(pid: number, ppid: number): Promise<{ ok: boolean; rows: Record<string, any>[] }> {
  if (ppid <= 0) return { ok: true, rows: [] };
  try {
    const rows = await fetchProcessParent(pid, props.hostId);
    return { ok: true, rows: rows as Record<string, any>[] };
  } catch {
    // 旧后端无 /parent：退化为完整进程表反查
  }
  try {
    const all = await fullProcessList();
    return { ok: true, rows: all.filter(r => numOf(r.pid) === ppid).slice(0, 1) };
  } catch {
    return { ok: false, rows: [] };
  }
}

/** 拉取进程的线程、子进程与父进程详情（后端 API，跨页可见） */
async function loadDetail(pid: number): Promise<void> {
  if (loadingDetail.value === pid) return;
  // 已缓存则跳过
  if (threadsMap.value.has(pid) && childrenMap.value.has(pid) && parentMap.value.has(pid)) return;
  loadingDetail.value = pid;
  const self = props.rows.find(r => numOf(r.pid) === pid);
  const ppid = numOf(self?.ppid);
  // 三路独立落地：子进程全表扫描可能很慢（旧后端 Windows 实测 >30s），
  // 不能让它拖住线程和父进程的展示，否则详情区一直停在「查询中」。
  const threadsTask = fetchProcessThreads(pid, props.hostId)
    .then(rows => { threadsMap.value.set(pid, rows); threadsFailed.value.delete(pid); })
    .catch(() => { threadsMap.value.set(pid, []); threadsFailed.value.add(pid); });
  const childrenTask = fetchProcessChildren(pid, props.hostId)
    .then(rows => { childrenMap.value.set(pid, rows); childrenFailed.value.delete(pid); })
    .catch(() => { childrenMap.value.set(pid, []); childrenFailed.value.add(pid); });
  const parentTask = loadParent(pid, ppid).then(res => {
    if (res.ok) {
      parentMap.value.set(pid, (res.rows?.[0] as Record<string, any> | undefined) ?? null);
      parentFailed.value.delete(pid);
    } else {
      parentMap.value.delete(pid);
      parentFailed.value.add(pid);
    }
  });
  try {
    await Promise.allSettled([threadsTask, childrenTask, parentTask]);
  } finally {
    if (loadingDetail.value === pid) loadingDetail.value = null;
  }
}

/** 后端父进程行；null 表示父进程已退出或无权限读取 */
function parentOf(pid: number): Record<string, any> | null {
  return parentMap.value.get(pid) ?? null;
}

/**
 * 父进程展示文本：回答「谁启动的」。
 *
 * <p>父进程行拿不到时明确写出「已退出或无权限」，不要只显示一个孤立的 PID，
 * 也不要用同名进程冒充。</p>
 *
 * @param p 进程行
 * @returns 父进程名 · 属主（PID）；无父进程时为「—」
 */
function parentLabel(p: ProcView): string {
  const ppid = numOf(p.raw.ppid);
  if (ppid <= 0) return "—";
  if (!parentMap.value.has(p.pid) && !parentFailed.value.has(p.pid)) return "查询中…";
  if (parentFailed.value.has(p.pid)) return `PID ${ppid}（查询失败）`;
  const parent = parentOf(p.pid);
  if (!parent) return `PID ${ppid}（已退出或无权限）`;
  const name = String(parent.name ?? "未命名进程");
  const user = String(parent.user ?? "").trim();
  return `${name}${user ? ` · ${user}` : ""}（PID ${ppid}）`;
}

/** 父进程悬浮说明：命令行优先，回退可执行路径 */
function parentTitle(p: ProcView): string {
  const parent = parentOf(p.pid);
  if (!parent) return "";
  return String(parent.command || parent.path || "");
}

/** 后端子进程优先，本地页内子进程兜底 */
function backendChildren(pid: number): Record<string, any>[] {
  return childrenMap.value.get(pid) ?? [];
}

/** 线程展开开关：超过 15 个线程时先折叠 */
const threadExpanded = ref(false);

/** 后端线程列表 */
function threadsOf(pid: number): ThreadInfo[] {
  return threadsMap.value.get(pid) ?? [];
}

/** 线程内存：新后端带 memoryUnit=MB；旧后端无该字段时按百分比兼容展示，0/空显示「—」 */
function threadMemText(t: ThreadInfo): string {
  if (!t.memory) return "—";
  if (t.memoryUnit === "MB") return fmtMemory(t.memory);
  return `${fmt1(t.memory)}%`;
}

/** 线程状态色调 */
function threadStateTone(state?: string): string {
  const s = String(state ?? "").toUpperCase();
  if (s === "RUNNABLE") return "t-ok";
  if (s === "BLOCKED" || s === "WAITING") return "t-warn";
  if (s === "TIMED_WAITING" || s === "SLEEPING") return "t-mute";
  return "t-mute";
}

/** 合并后端子进程与本地页内子进程 */
function allChildrenOf(pid: number): ProcView[] {
  const backend = backendChildren(pid);
  if (backend.length) {
    // 后端子进程构建 ProcView
    return backend.map(raw => {
      const value = metric.value === "cpu" ? numOf(raw.cpu) : numOf(raw.memory);
      return {
        raw,
        pid: numOf(raw.pid),
        tone: processTone(raw),
        tile: leadTileOf("processes", raw),
        value,
        valueText: metric.value === "cpu" ? `${fmt1(raw.cpu)}%` : fmtMemory(raw.memory),
        ratio: 0,
      };
    });
  }
  // 兜底：本地页内子进程
  return childrenOf(pid);
}

/** 可重启的前提是拿得到命令行：拿不到就没法按原样拉起 */
function canRestart(row: Record<string, any>): boolean {
  return numOf(row.pid) > 0 && String(row.command ?? "").trim() !== "";
}

/** 是否僵尸进程：只剩进程表项，重启/结束都无效 */
function isZombie(row: Record<string, any> | null | undefined): boolean {
  return /^z/i.test(String(row?.state ?? "").trim());
}

/**
 * 行前部底色（按状态）：
 * 僵尸 > 结束中 > 无主 > 运行 / 睡眠 / 其它，均引用 koi 语义令牌。
 * 负载高低不再染行底色，由占用条与数值表达。
 */
function rowToneClass(p: ProcView): string {
  if (isZombie(p.raw)) return "t-zombie";
  if (isDying(p)) return "t-dying";
  if (p.raw?.orphan) return "t-ownerless";
  return stateRowClass(p.raw);
}

/** 结束动作进行中：单行结束按 kill-<pid> 匹配；批量结束 busyKey 固定为 kill-many，用选择集判断 */
function isDying(p: ProcView): boolean {
  if (props.busyKey === `kill-${p.pid}`) return true;
  return props.busyKey === "kill-many" && selected.value.has(p.pid);
}

/** 状态 → 行色：运行=天蓝、睡眠=湖蓝、停止/空闲/不可中断=浅黄；无状态列的通道（Windows）按运行处理，pid=0（Idle）归空闲 */
function stateRowClass(row: Record<string, any> | null | undefined): string {
  if (numOf(row?.pid) === 0) return "t-idle";
  const s = String(row?.state ?? "").trim().charAt(0).toUpperCase();
  if (s === "S") return "t-sleep";
  if (s === "D" || s === "T" || s === "I") return "t-idle";
  return "t-run";
}

/** 行级动作反馈：单行动作按 pid 精确匹配（kill-<pid>/restart-<pid>），命中即整行降透明度并挂「结束中…」胶囊 */
function busyLabelOf(p: ProcView): string {
  if (props.busyKey === `kill-${p.pid}`) return "结束中…";
  if (props.busyKey === `restart-${p.pid}`) return "重启中…";
  return "";
}

/** 状态展示文本：空状态说明该通道没有这一列（Windows），不显示成异常 */
function stateLabelOf(row: Record<string, any> | null | undefined): string {
  if (row && numOf(row.pid) === 0) return '空闲进程';
  const s = String(row?.state ?? "").trim();
  if (!s) return "—";
  const map: Record<string, string> = { R: "运行", S: "睡眠", D: "不可中断", T: "已停止", Z: "僵尸", I: "空闲" };
  const key = s.charAt(0).toUpperCase();
  return map[key] ? `${map[key]}（${s}）` : s;
}

/* ==================== 多选：单击 / Shift 区间 / 全选 ==================== */

/**
 * 已勾选的行（按 pid）。
 *
 * <p>用 pid 集合而不是行引用：翻页 / 刷新后行对象会整体换新，持有引用会让
 * 「已选 3 个」停留在上一页的对象上，接着点批量结束就会打到已经不存在的 pid。</p>
 */
/** 高亮规则（按主机 + 全局） */
const highlightRules = ref<HighlightRule[]>([]);

async function loadHighlightRules(): Promise<void> {
  if (props.hostId == null) {
    highlightRules.value = [];
    return;
  }
  try {
    highlightRules.value = await fetchHighlightRules(props.hostId);
  } catch {
    highlightRules.value = [];
  }
}

watch(() => props.hostId, () => { void loadHighlightRules(); }, { immediate: true });
// 规则编辑器保存后自增版本号：不换主机也要重新拉一次，否则着色要等切分区或刷新
watch(highlightRulesVersion, () => { void loadHighlightRules(); });

/** 命中第一条启用规则即着色；匹配失败不影响行渲染 */
function rowHighlightStyle(p: ProcView): Record<string, string> {
  const raw = p.raw as Record<string, any>;
  return highlightStyleOf(highlightRules.value, {
    name: raw.name,
    cmdline: raw.command ?? raw.cmdline,
    user: raw.user,
  });
}

const selected = ref<Set<number>>(new Set());

/** Shift 区间的锚点（上一次不带修饰键点中的行） */
const anchorPid = ref(-1);

/** 已选行的原始数据（批量动作要用命令行等字段） */
const selectedRows = computed(() => view.value.filter(v => selected.value.has(v.pid)).map(v => v.raw));

/** 本页是否全选 / 部分选中（决定表头复选框的 indeterminate） */
const allSelected = computed(() => view.value.length > 0 && view.value.every(v => selected.value.has(v.pid)));
const someSelected = computed(() => !allSelected.value && view.value.some(v => selected.value.has(v.pid)));

/**
 * 勾选 / 取消一行。
 *
 * <p>Shift 走「锚点到当前行的区间」：这是文件管理器与任务管理器的共同习惯，
 * 也是用户明确要的那个手势。锚点只在非 Shift 点击时移动，否则连续 Shift 会越选越偏。</p>
 *
 * @param pid   行 pid
 * @param shift 是否按住了 Shift
 */
function toggleSelect(pid: number, shift: boolean): void {
  const keys = view.value.map(v => v.pid);
  const next = new Set(selected.value);
  if (shift && anchorPid.value >= 0) {
    const a = keys.indexOf(anchorPid.value);
    const b = keys.indexOf(pid);
    if (a >= 0 && b >= 0) {
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(keys[i]);
      selected.value = next;
      return;
    }
  }
  if (next.has(pid)) next.delete(pid);
  else next.add(pid);
  anchorPid.value = pid;
  selected.value = next;
}

/**
 * 全选 / 清空本页。
 *
 * @param checked 表头复选框状态
 */
function selectAll(checked: boolean): void {
  selected.value = checked ? new Set(view.value.map(v => v.pid)) : new Set();
  anchorPid.value = checked ? (view.value[0]?.pid ?? -1) : -1;
}

/** 清空选择（切页、刷新、点「清除选择」都走这里） */
function clearSelection(): void {
  if (!selected.value.size) return;
  selected.value = new Set();
  anchorPid.value = -1;
}

// 行集合一换（翻页 / 刷新 / 重新检索），选择就必须归零：
// 留着旧 pid 会让「结束所选」打到上一页那些已经看不到的行。
watch(() => props.rows, clearSelection);

/* ==================== 复制 ==================== */

/**
 * 复制文本到剪贴板。
 *
 * <p>非安全上下文（http + 非 localhost）没有 navigator.clipboard，回退到
 * 临时 textarea + execCommand，否则内网 HTTP 部署下所有复制项都静默失效。</p>
 *
 * @param text  文本
 * @param label 提示用的内容名
 */
async function copyText(text: string, label: string): Promise<void> {
  const value = String(text ?? "");
  if (!value) {
    message.warning(`${label}为空，没有可复制的内容`);
    return;
  }
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    try {
      const el = document.createElement("textarea");
      el.value = value;
      el.setAttribute("readonly", "");
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      ok = document.execCommand("copy");
      document.body.removeChild(el);
    } catch {
      ok = false;
    }
  }
  if (ok) message.success(`${label}已复制`);
  else message.warning("复制失败，请用属性框里的命令行手动选择");
}

/* ==================== 行右键菜单 ==================== */

/** 菜单状态 */
const ctxMenu = reactive<{ visible: boolean; x: number; y: number; row: Record<string, any> | null }>({
  visible: false,
  x: 0,
  y: 0,
  row: null,
});

/** 子菜单项：command 用于回调定位，action 由本组件执行 */
interface CtxSubItem {
  label: string;
  command: string;
  disabled?: boolean;
  action?: () => void;
}

/** 菜单项：label 为空表示分隔线 */
interface CtxItem {
  label: string;
  icon?: string;
  danger?: boolean;
  disabled?: boolean;
  /** 右侧说明文字 */
  hint?: string;
  /** 右侧快捷键提示（Del / Enter 等，仅提示，实际按键由页面接） */
  shortcut?: string;
  /** 子菜单；有值时渲染 ▶ 并 hover 展开 */
  children?: CtxSubItem[];
  /** 叶子项命令 */
  command?: string;
  action?: () => void;
}

/**
 * 菜单项按当前选择动态生成。
 *
 * <p>右键点在一个「已被多选」的行上时，结束/重启作用于整个选择；
 * 点在未选中的行上则先把选择收成这一行 —— 与资源管理器一致，
 * 否则用户会以为「我只是右键看看」，结果批量杀了 8 个进程。</p>
 */
const ctxItems = computed<CtxItem[]>(() => {
  const row = ctxMenu.row;
  const multi = !!row && selected.value.size > 1 && selected.value.has(numOf(row.pid));
  const n = multi ? selected.value.size : 1;
  return [
    {
      label: multi ? `结束全部 ${n} 个进程` : "结束进程",
      icon: "CircleClose",
      danger: true,
      shortcut: "Del",
      disabled: !!props.busyKey || !!props.busyText,
      action: () => rowCommand("kill"),
    },
    {
      label: "设置优先级",
      icon: "Odometer",
      children: [{ label: "打开优先级 / 亲和设置…", command: "tune", disabled: !row || numOf(row.pid) <= 0, action: () => rowCommand("tune") }],
    },
    {
      label: "I/O 优先级",
      icon: "Files",
      children: [{ label: "采集通道未提供该指标", command: "na-io", disabled: true }],
    },
    {
      label: "内存优先级",
      icon: "Coin",
      children: [{ label: "采集通道未提供该指标", command: "na-mem", disabled: true }],
    },
    {
      label: "效率模式",
      icon: "Sunny",
      children: [{ label: "采集通道未提供该指标", command: "na-eco", disabled: true }],
    },
    {
      label: pausedPids.value.has(numOf(row?.pid)) ? "恢复进程" : "暂停进程",
      icon: pausedPids.value.has(numOf(row?.pid)) ? "VideoPlay" : "VideoPause",
      disabled: !row || numOf(row.pid) <= 0 || !!props.busyKey || !!props.busyText,
      action: () => rowCommand(pausedPids.value.has(numOf(row?.pid)) ? "resume" : "suspend"),
    },
    {
      label: "添加规则",
      icon: "MagicStick",
      hint: "在主机设置的高亮规则中配置",
      disabled: true,
    },
    {
      label: "观察进程",
      icon: "View",
      hint: "切到「历史」页签的进程观察视图",
      disabled: !row || numOf(row.pid) <= 0,
      action: () => rowCommand("observe"),
    },
    { label: "", action: () => undefined },
    {
      label: "展开",
      icon: "ArrowDown",
      disabled: !row,
      action: () => rowCommand("expand"),
    },
    {
      label: "窗口",
      icon: "Monitor",
      children: [{ label: "远程主机不支持窗口操作", command: "na-win", disabled: true }],
    },
    {
      label: "打开文件位置",
      icon: "FolderOpened",
      hint: "远程主机无法在本机打开",
      disabled: true,
    },
    {
      label: "复制",
      icon: "CopyDocument",
      children: [
        { label: "复制名称", command: "copy-name", disabled: !row, action: () => rowCommand("copy-name") },
        { label: "复制 PID", command: "copy-pid", disabled: !row, action: () => rowCommand("copy-pid") },
        { label: "复制命令行", command: "copy-command", disabled: !row || !String(row.command ?? "").trim(), action: () => rowCommand("copy-command") },
        { label: "复制可执行路径", command: "copy-path", disabled: !row || !String(row.path ?? "").trim(), action: () => rowCommand("copy-path") },
      ],
    },
    {
      label: `复制“${String(row?.name ?? "名称")}”`,
      icon: "CopyDocument",
      disabled: !row,
      action: () => rowCommand("copy-name"),
    },
    { label: "", action: () => undefined },
    {
      label: "详细信息",
      icon: "InfoFilled",
      shortcut: "Enter",
      disabled: !row,
      action: () => rowCommand("props"),
    },
    {
      label: "重启进程",
      icon: "RefreshRight",
      disabled: !row || !canRestart(row) || !!props.busyKey || !!props.busyText,
      action: () => rowCommand("restart"),
    },
    { label: "内存分析", icon: "DataAnalysis", action: () => rowCommand("analyze") },
    {
      label: "释放内存",
      icon: "MagicStick",
      hint: "释放工作集，不结束进程",
      disabled: !row || numOf(row.pid) <= 0 || !!props.busyKey || !!props.busyText,
      action: () => rowCommand("release-memory"),
    },
  ];
});

/** 属性弹框状态：行数据单独存一份，弹框打开期间列表刷新不影响已打开的对象 */
const propsVisible = ref(false);
const propsRow = ref<Record<string, any> | null>(null);

/** 优先级 / 亲和调整弹框 */
const tuneVisible = ref(false);
const tuneRow = ref<Record<string, any> | null>(null);

function closeRowContextMenu(): void {
  if (!ctxMenu.visible) return;
  ctxMenu.visible = false;
  ctxMenu.row = null;
}

function onRowContextMenu(e: MouseEvent, p: ProcView): void {
  e.preventDefault();
  // 右键落点决定了「动作作用在谁身上」：点在未选中的行上就只选它
  if (!selected.value.has(p.pid)) {
    selected.value = new Set([p.pid]);
    anchorPid.value = p.pid;
  }
  ctxMenu.visible = true;
  ctxMenu.x = e.clientX;
  ctxMenu.y = e.clientY;
  ctxMenu.row = p.raw;
}

type RowCommand = "restart" | "kill" | "kill-tree" | "analyze" | "props" | "copy-name" | "copy-pid" | "copy-command"
  | "copy-path" | "suspend" | "resume" | "tune" | "release-memory" | "expand" | "observe";

function rowCommand(cmd: RowCommand): void {
  // 先取出目标行再关菜单：关闭菜单会清空 ctxMenu.row
  const row = ctxMenu.row;
  const many = !!row && selected.value.size > 1 && selected.value.has(numOf(row.pid));
  const rows = many ? selectedRows.value : row ? [row] : [];
  closeRowContextMenu();
  if (!row) return;
  switch (cmd) {
    case "props":
      propsRow.value = row;
      propsVisible.value = true;
      return;
    case "restart":
      if (many) emit("restart-many", rows);
      else emit("restart", row);
      return;
    case "suspend":
      emit("suspend", row);
      return;
    case "resume":
      emit("resume", row);
      return;
    case "expand": {
      // 「展开」= 展开该行详情（线程 / 子进程）；分组展开仍走名称右侧的计数角标
      const pid = numOf(row.pid);
      if (pid > 0) toggleRow(pid);
      return;
    }
    case "observe":
      // 后端尚无进程观察存储：只切到历史页进程观察视图的真实空态，不伪造已开始记录
      emit("open-observe", row);
      return;
    case "kill-tree":
      killTreeOf(row);
      return;
    case "copy-path":
      void copyText(String(row.path ?? ""), "可执行路径");
      return;
    case "tune":
      tuneRow.value = row;
      tuneVisible.value = true;
      return;
    case "kill":
      if (many) emit("kill-many", rows);
      else emit("kill", row);
      return;
    case "analyze":
      emit("analyze");
      return;
    case "copy-name":
      void copyText(String(row.name ?? ""), "进程名");
      return;
    case "copy-pid":
      void copyText(String(numOf(row.pid)), "PID");
      return;
    case "copy-command":
      void copyText(String(row.command ?? ""), "命令行");
      return;
    case "release-memory":
      void releaseProcessMemory(row);
      return;
    default:
  }
}



/** 释放单个进程工作集：二次确认后调用后端，进程不会被结束 */
async function releaseProcessMemory(row: Record<string, any>): Promise<void> {
  const pid = numOf(row.pid);
  if (pid <= 0 || props.hostId == null) return;
  try {
    await message.confirm(
      `将释放进程「${row.name ?? pid}」(PID ${pid}) 的工作集，进程不会结束。是否继续？`,
      "释放内存确认",
    );
  } catch {
    return;
  }
  try {
    const res = await releaseMemory(props.hostId, pid);
    if (res?.success) message.success(res.message || "已释放内存");
    else message.error(res?.message || "释放内存失败");
  } catch (e: any) {
    message.error(e?.message || "释放内存失败");
  }
}

const contextMenuItems = computed<ReContextMenuItem[]>(() => ctxItems.value.map((item, index) => ({
  label: item.label,
  icon: item.icon,
  danger: item.danger,
  disabled: item.disabled,
  hint: item.hint,
  shortcut: item.shortcut,
  separator: !item.label,
  // 叶子项用「扁平下标」定位，子菜单项用自身 command 定位
  command: String(index),
  children: item.children,
})));

/**
 * 菜单选择回调。
 *
 * <p>叶子项回传的是扁平下标，子菜单项回传的是它自己的 command —— 两条路径分开处理，
 * 否则子菜单点了会落到「下标越界」分支上什么都不发生。</p>
 */
function onContextMenuSelect(command: string): void {
  const index = Number(command);
  if (Number.isInteger(index) && index >= 0 && index < ctxItems.value.length) {
    const item = ctxItems.value[index];
    if (!item?.children) {
      item?.action?.();
      return;
    }
  }
  for (const item of ctxItems.value) {
    const child = item.children?.find(c => c.command === command);
    if (child?.action) {
      child.action();
      return;
    }
  }
}
</script>

<template>
  <ProfileSectionShell
    class="pfs--process"
    :strip="strip"
    :keyword="keyword"
    keyword-placeholder="PID / 进程名 / 用户 / 命令行"
    :loading="loading"
    :error="error"
    :has-rows="view.length > 0"
    empty-text="该主机未上报进程信息"
    unit="个进程"
    :paged="paged"
    :page="page"
    :page-size="pageSize"
    :total="total"
    :truncated="truncated"
    @search="(kw: string) => emit('search', kw)"
    @commit="(kw: string) => emit('commit', kw)"
    @page="(d: number) => emit('page', d)"
    @refresh="emit('refresh')"
  >
    <template #tools>
      <div class="proc-metric">
        <button type="button" :class="['proc-metric-btn', { on: metric === 'cpu' }]" :aria-pressed="metric === 'cpu'" @click="metric = 'cpu'" title="比较本页进程的 CPU 占用">
          <ReIcon name="Cpu" :size="14" /><span>CPU</span>
        </button>
        <button type="button" :class="['proc-metric-btn', { on: metric === 'mem' }]" :aria-pressed="metric === 'mem'" @click="metric = 'mem'" title="比较本页进程的内存占用">
          <ReIcon name="Coin" :size="14" /><span>内存</span>
        </button>
      </div>
      <div class="proc-viewmode" role="group" aria-label="进程视图">
        <button
          v-for="m in VIEW_MODES"
          :key="m.key"
          type="button"
          :class="['proc-viewmode__btn', { on: viewMode === m.key }]"
          :aria-pressed="viewMode === m.key"
          :title="m.label"
          :aria-label="m.label"
          @click="viewMode = m.key"
        >
          <ReIcon :name="m.icon" :size="14" />
        </button>
      </div>
      <div class="proc-pid-filter">
        <ReInput v-model="pidFilter" placeholder="PID" clearable prefix-icon="Search" style="width: 96px" />
      </div>
      <ReButton
        icon="Grid"
        layout="square"
        :show-text="false"
        title="选择列"
        tip="选择要显示的列并调整顺序"
        @click="columnDialogOpen = true"
      />
      <ReButton icon="DataAnalysis" layout="square" :show-text="false" title="内存分析" tip="内存分析" @click="emit('analyze')" />
      <ReButton
        v-if="vitals"
        icon="TrendCharts"
        layout="square"
        :show-text="false"
        :aria-pressed="vitalsVisible"
        :title="vitalsVisible ? '隐藏顶部性能带' : '显示顶部性能带'"
        :tip="vitalsVisible ? '隐藏顶部性能带' : '显示顶部性能带'"
        @click="vitalsVisible = !vitalsVisible"
      />
    </template>

    <!-- Argus vitals 带：CPU 1.3 份、其余各 1 份，总高 128；点卡片进性能详情 -->
    <div v-if="vitals && vitalsVisible && vitalCards.length" class="proc-vitals" role="group" aria-label="性能概览">
      <button
        v-for="card in vitalCards"
        :key="card.key"
        type="button"
        class="proc-vital"
        :style="{ flexGrow: card.flex, flexBasis: '0' }"
        :aria-label="`打开${card.label}性能详情`"
        :title="`打开${card.label}性能详情`"
        @click="emit('open-vitals', card.key)"
      >
        <span class="proc-vital__scale proc-vital__scale--top pf-mono">{{ card.scaleTop }}</span>
        <span class="proc-vital__head">
          <span class="proc-vital__label">{{ card.label }}</span>
          <span class="proc-vital__figure pf-mono">{{ card.figure }}<small v-if="card.unit">{{ card.unit }}</small></span>
        </span>
        <span class="proc-vital__detail">{{ card.detail }}</span>
        <svg v-if="vitalSpark(card.hist)" class="proc-vital__spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline :points="vitalSpark(card.hist)" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" />
        </svg>
      </button>
    </div>

    <div class="proc-workspace" :style="procCols">
      <aside class="proc-inspector" aria-label="选中进程详情">
        <template v-if="inspectedProcess">
          <!-- 头部动作：挂起/恢复 与 结束 -->
          <div class="proc-inspector__bar">
            <button
              type="button"
              class="proc-inspector__pause"
              :aria-label="inspectedPaused ? '恢复该进程' : '挂起该进程'"
              :title="inspectedPaused ? '恢复该进程' : '挂起该进程'"
              :disabled="inspectedProcess.pid <= 0 || !!busyText"
              @click="togglePause(inspectedProcess.raw)"
            ><ReIcon :name="inspectedPaused ? 'VideoPlay' : 'VideoPause'" :size="15" /></button>
            <button
              type="button"
              class="proc-inspector__end"
              aria-label="结束该进程"
              title="结束该进程"
              :disabled="inspectedProcess.pid <= 0 || busyKey === `kill-${inspectedProcess.pid}` || !!busyText"
              @click="emit('kill', inspectedProcess.raw)"
            ><ReIcon name="SwitchButton" :size="15" /></button>
            <button type="button" aria-label="完整属性" title="完整属性 · 模块 / 句柄 / 环境" @click="propsRow = inspectedProcess.raw; propsVisible = true">
              <ReIcon name="View" :size="15" />
            </button>
            <span class="proc-inspector__spacer"></span>
            <button type="button" aria-label="收起进程详情" title="收起详情" @click="expandedPid = null">
              <ReIcon name="Close" :size="15" />
            </button>
          </div>
          <ProfileProcessDetail
            :row="inspectedProcess.raw"
            :host-id="hostId"
            :paused="inspectedPaused"
            :child-count="childrenOf(inspectedProcess.pid).length"
            :cpu-spark="sparkPoints(inspectedProcess.pid)"
            :busy="!!busyText"
            @close="expandedPid = null"
            @props="propsRow = inspectedProcess.raw; propsVisible = true"
            @kill="emit('kill', inspectedProcess.raw)"
            @kill-tree="killTreeOf(inspectedProcess.raw)"
          />
        </template>
        <ProcessHostSpec v-else :spec="spec" />
        <div :id="inspectorId" class="proc-inspector__runtime"></div>
      </aside>
      <div class="proc-list">
      <!-- 表头：全选 + 逐列列名。列顺序与行内栅格共用 visibleDefs，改一处即两处生效 -->
      <!-- Argus 进程表头：总计行（15px）在上、标签行（12px）在下，总高 49px -->
      <div class="proc-head">
        <span aria-hidden="true"></span><span aria-hidden="true"></span><span aria-hidden="true"></span>
        <span
          v-for="col in visibleDefs"
          :key="`total-${col.id}`"
          :class="['proc-head__total', `proc-head__total--${col.id}`]"
          aria-hidden="true"
        >{{ headerTotals[col.id] || "" }}</span>
        <label class="proc-check" title="全选本页">
          <input
            type="checkbox"
            :checked="allSelected"
            :indeterminate.prop="someSelected"
            aria-label="全选本页进程"
            @change="selectAll(($event.target as HTMLInputElement).checked)"
          />
        </label>
        <span aria-hidden="true"></span>
        <span aria-hidden="true"></span>
        <span
          v-for="col in visibleDefs"
          :key="col.id"
          :class="['proc-head__c', `proc-head__${col.id}`, { 'proc-sort': !!sortableOf(col.id), on: isSorted(col.id) }]"
          :title="col.desc"
          @click="sortColumn(col.id)"
        >{{ col.label }}<i v-if="sortableOf(col.id)" class="proc-sort__caret">{{ caretOfColumn(col.id) }}</i></span>
      </div>

      <!-- 行色图例：与行着色口径一一对应；默认折叠，点「颜色说明」展开 -->
      <div class="proc-legend">
        <button
          type="button"
          class="proc-legend__toggle"
          :aria-expanded="legendOpen"
          title="展开 / 收起颜色说明"
          @click="legendOpen = !legendOpen"
        >
          <span class="proc-legend__swatches" aria-hidden="true"><i style="background: var(--metric-cpu)"></i><i style="background: var(--metric-net)"></i><i style="background: var(--status-success)"></i><i style="background: var(--sev-p2-text)"></i><i style="background: var(--text-primary)"></i><i style="background: var(--status-error-text)"></i></span>
          颜色说明
          <span class="proc-legend__chevron" aria-hidden="true">{{ legendOpen ? "▾" : "▸" }}</span>
        </button>
        <span v-show="legendOpen" class="proc-legend__body">
          <span class="proc-legend__item"><i class="proc-legend__dot" style="background: var(--metric-cpu)"></i>运行中</span>
          <span class="proc-legend__item"><i class="proc-legend__dot" style="background: var(--metric-net)"></i>睡眠</span>
          <span class="proc-legend__item"><i class="proc-legend__dot" style="background: var(--status-success)"></i>无主进程（父进程已退出）</span>
          <span class="proc-legend__item"><i class="proc-legend__dot" style="background: var(--sev-p2-text)"></i>已停止 / 空闲 / 不可中断</span>
          <span class="proc-legend__item"><i class="proc-legend__dot" style="background: var(--text-primary)"></i>僵尸进程</span>
          <span class="proc-legend__item"><i class="proc-legend__dot" style="background: var(--status-error-text)"></i>结束中（变红渐隐后移除）</span>
        </span>
        <span class="proc-compare-hint">条长对比本页占用 · 整机使用率见底部</span>
      </div>

      <!-- 动作进度横幅：批量结束会逐条移除行并清空选择，进度必须挂在选择之外才不会中途消失 -->
      <div v-if="busyText" class="proc-busy-banner" role="status">
        <span class="proc-busy-banner__spin" aria-hidden="true"></span>{{ busyText }}
      </div>

      <!-- 批量条：有选择时才出现，动作与右键菜单同源（都最终落到同一个 emit） -->
      <div v-if="selected.size" class="proc-batch">
        <span class="proc-batch__n">已选 <b class="pf-mono">{{ selected.size }}</b> 个</span>
        <button
          type="button"
          class="pf-btn"
          :disabled="!!busyKey || !!busyText"
          @click="emit('restart-many', selectedRows)"
        >重启所选</button>
        <button
          type="button"
          class="pf-btn is-bad"
          :disabled="!!busyKey || !!busyText"
          @click="emit('kill-many', selectedRows)"
        >结束所选</button>
        <span class="proc-batch__spacer"></span>
        <button type="button" class="pf-btn" @click="clearSelection">清除选择</button>
      </div>

      <div
        v-for="p in displayRows"
        :key="p.pid"
        :class="['proc-row', rowToneClass(p), { open: expandedPid === p.pid, picked: selected.has(p.pid), busy: !!busyLabelOf(p), group: !!p.groupSize, subgroup: !!p.groupDepth }]"
        :style="rowHighlightStyle(p)"
        @contextmenu.prevent.stop="onRowContextMenu($event, p)"
      >
            <div class="proc-main" role="button" tabindex="0" :aria-expanded="expandedPid === p.pid" :aria-controls="inspectorId" :aria-label="`查看 ${p.raw.name || '进程'}（PID ${p.pid}）详情`" @keydown.enter.prevent="propsRow = p.raw; propsVisible = true" @keydown.delete.prevent="emit('kill', p.raw)" @keydown.space.prevent="toggleRow(p.pid)" @click="($event.shiftKey ? toggleSelect(p.pid, true) : toggleRow(p.pid))">
              <label class="proc-check" @click.stop.prevent="toggleSelect(p.pid, $event.shiftKey)">
                <input
                  type="checkbox"
                  :checked="selected.has(p.pid)"
                  :aria-label="`选择 ${p.raw.name ?? ''}（PID ${p.pid}）`"
                  tabindex="-1"
                />
              </label>
              <span class="proc-caret">{{ expandedPid === p.pid ? "▾" : "▸" }}</span>

              <span v-if="p.tile.brand" class="proc-tile proc-tile--brand" v-html="p.tile.brand"></span>
              <span v-else class="proc-tile" :style="{ background: p.tile.bg }">
                <span v-if="p.tile.glyph" class="proc-glyph" v-html="p.tile.glyph"></span>
                <template v-else>{{ p.tile.letter }}</template>
              </span>

              <template v-for="col in visibleDefs" :key="col.id">
                <span v-if="col.id === 'name'" class="proc-name-cell" :style="p.groupDepth ? { paddingLeft: '18px' } : undefined">
                  <button
                    v-if="p.groupSize"
                    type="button"
                    class="proc-groupcaret"
                    :aria-expanded="p.groupExpanded"
                    :title="p.groupExpanded ? '折叠该应用' : '展开该应用下的全部进程'"
                    @click.stop="toggleGroup(p.groupKey!)"
                  >{{ p.groupExpanded ? "▾" : "▸" }}</button>
                  <span class="proc-name pf-mono pf-ellipsis">{{ p.raw.name || "—" }}</span>
                  <button
                    v-if="p.groupSize"
                    type="button"
                    class="proc-groupcount"
                    :aria-expanded="p.groupExpanded"
                    :title="`该应用共 ${p.groupSize} 个进程，点击${p.groupExpanded ? '折叠' : '展开'}`"
                    @click.stop="toggleGroup(p.groupKey!)"
                  >{{ p.groupSize }}</button>
                  <span
                    v-else-if="pageChildCount(p.pid) > 0"
                    class="proc-childcount"
                    :title="`本页内该进程有 ${pageChildCount(p.pid)} 个子进程`"
                  >{{ pageChildCount(p.pid) }}</span>
                  <span v-if="isZombie(p.raw)" class="proc-zombie pf-pill t-bad" title="进程已退出，仅剩进程表项等待父进程回收">僵尸</span>
                  <span v-if="busyLabelOf(p)" class="proc-busy pf-pill">{{ busyLabelOf(p) }}</span>
                </span>

                <!-- 指标列：数值 + 本页归一占用条；组头行只出聚合数值，不画条 -->
                <span v-else-if="hasBar(col.id)" class="proc-cell proc-cell--metric">
                  <b
                    v-if="p.groupAgg"
                    class="proc-val pf-mono"
                  >{{ p.groupAgg[col.id] }}</b>
                  <template v-else>
                    <b
                      class="proc-val pf-mono"
                      :style="{ color: col.id === 'cpu' ? (p.pid === 0 ? 'var(--text-tertiary)' : usageColor(numOf(p.raw.cpu))) : undefined }"
                    >{{ p.valueText }}</b>
                    <span class="proc-bar-wrap">
                      <span class="pf-bar"><i :style="{ width: p.ratio + '%', background: metric === 'cpu' ? (p.pid === 0 ? 'var(--text-tertiary)' : usageColor(numOf(p.raw.cpu))) : undefined }" /></span>
                    </span>
                  </template>
                </span>

                <!-- 另一枚指标列：数值或组聚合 -->
                <b
                  v-else-if="col.id === 'cpu' || col.id === 'memory'"
                  class="proc-val pf-mono"
                  :style="{ color: p.groupAgg ? undefined : (col.id === 'cpu' ? (p.pid === 0 ? 'var(--text-tertiary)' : usageColor(numOf(p.raw.cpu))) : undefined) }"
                >{{ p.groupAgg?.[col.id] ?? cellText(p.raw, col.id) }}</b>

                <!-- 趋势列：本页会话内采样的迷你曲线 -->
                <span v-else-if="col.id === 'cpuTrend'" class="proc-spark-wrap">
                  <svg class="proc-spark" viewBox="0 0 60 16" preserveAspectRatio="none" aria-hidden="true">
                    <polyline
                      v-if="!p.groupAgg"
                      :points="sparkPoints(p.pid)"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linejoin="round"
                      stroke-linecap="round"
                    />
                  </svg>
                </span>

                <span v-else class="proc-cell__text pf-mono pf-dim" :title="p.groupAgg?.[col.id] ?? cellText(p.raw, col.id)">{{ p.groupAgg?.[col.id] ?? cellText(p.raw, col.id) }}</span>
              </template>
            </div>

        <Teleport v-if="expandedPid === p.pid" :to="`#${inspectorId}`">
        <div class="proc-detail">
          <!-- 线程列表（后端 API 拉取） -->
          <div class="proc-threads">
            <div class="proc-threads__cap">
              <span>线程</span>
              <template v-if="threadsOf(p.pid).length">
                <b class="pf-mono">{{ threadsOf(p.pid).length }}</b> 个
              </template>
              <span v-if="loadingDetail === p.pid && !threadsMap.has(p.pid)" class="pf-dim proc-detail-loading">加载中…</span>
            </div>
            <template v-if="threadsOf(p.pid).length">
              <div class="proc-thread-list">
                <div class="proc-thread proc-thread--head" aria-hidden="true">
                  <span class="proc-thread__tid">TID</span>
                  <span class="proc-thread__name">名称</span>
                  <span class="proc-thread__state">状态</span>
                  <span class="proc-thread__cpu">CPU</span>
                  <span class="proc-thread__mem">内存</span>
                </div>
                <div
                  v-for="t in threadsOf(p.pid).slice(0, threadExpanded ? undefined : 15)"
                  :key="t.tid"
                  class="proc-thread"
                >
                  <span class="proc-thread__tid pf-mono pf-dim">T{{ t.tid }}</span>
                  <span class="proc-thread__name pf-mono pf-ellipsis">{{ t.name || "—" }}</span>
                  <span class="proc-thread__state pf-pill" :class="threadStateTone(t.state)">{{ t.state || "—" }}</span>
                  <b class="proc-thread__cpu pf-mono">{{ t.cpu != null ? `${fmt1(t.cpu)}%` : "—" }}</b>
                  <b class="proc-thread__mem pf-mono">{{ threadMemText(t) }}</b>
                </div>
              </div>
              <button v-if="threadsOf(p.pid).length > 15" class="proc-thread-toggle pf-btn" @click="threadExpanded = !threadExpanded">
                {{ threadExpanded ? "收起" : `展开全部 ${threadsOf(p.pid).length} 个` }}
              </button>
            </template>
            <div v-else-if="!loadingDetail || loadingDetail !== p.pid" class="proc-threads__empty">
              {{ threadsFailed.has(p.pid) ? "线程查询失败（接口超时或无权限）" : ((p.raw.threads ?? p.raw.threadCount) ? `已采集 ${p.raw.threads ?? p.raw.threadCount} 个线程（详情未拉取）` : "无线程信息") }}
            </div>
          </div>

          <!-- 子进程（后端 API 优先，本地页内兜底） -->
          <div class="proc-children">
            <div class="proc-children__cap">
              <span>子进程</span>
              <template v-if="allChildrenOf(p.pid).length">
                <b class="pf-mono">{{ allChildrenOf(p.pid).length }}</b> 个
              </template>
            </div>
            <template v-if="allChildrenOf(p.pid).length">
              <div
                v-for="c in allChildrenOf(p.pid)"
                :key="c.pid"
                class="proc-child"
                :class="rowToneClass(c)"
                :style="{ '--child-depth': c._depth ?? 0 }"
              >
                <span
                  class="proc-child__tile"
                  :class="{ 'proc-tile--brand': c.tile.brand }"
                  :style="c.tile.brand ? undefined : { background: c.tile.bg }"
                >
                  <template v-if="c.tile.brand" v-html="c.tile.brand"></template>
                  <template v-else-if="c.tile.glyph" v-html="c.tile.glyph"></template>
                  <template v-else>{{ c.tile.letter }}</template>
                </span>
                <span class="proc-child__name pf-mono pf-ellipsis">{{ c.raw.name || "—" }}</span>
                <span class="proc-child__pid pf-mono pf-dim">PID {{ c.pid }}</span>
                <b class="proc-child__cpu pf-mono">{{ fmt1(c.raw.cpu) }}%</b>
                <b class="proc-child__mem pf-mono">{{ fmtMemory(c.raw.memory) }}</b>
              </div>
            </template>
            <div v-else-if="loadingDetail === p.pid && !childrenMap.has(p.pid)" class="proc-children__empty">子进程查询中…</div>
            <div v-else class="proc-children__empty">{{ childrenFailed.has(p.pid) ? "子进程查询失败（接口超时或无权限）" : "没有检测到子进程（或无权限读取）" }}</div>
          </div>
          <div class="pf-actions proc-acts">
            <button
              class="pf-btn"
              :disabled="!canRestart(p.raw) || busyKey === `restart-${p.pid}` || !!busyText"
              :title="canRestart(p.raw) ? '' : '该进程读不到命令行，无法按原样重启'"
              @click="emit('restart', p.raw)"
            >{{ busyKey === `restart-${p.pid}` ? "重启中…" : "重启进程" }}</button>
            <button
              class="pf-btn is-bad"
              :disabled="p.pid <= 0 || busyKey === `kill-${p.pid}` || !!busyText"
              @click="emit('kill', p.raw)"
            >{{ busyKey === `kill-${p.pid}` ? "结束中…" : "结束进程" }}</button>
          </div>
        </div>
        </Teleport>
      </div>
      </div>
    </div>
  </ProfileSectionShell>
    <!-- 行右键菜单：Teleport 到 body，避免被细节区裁切 -->
    <ReContextMenu :visible="ctxMenu.visible" :x="ctxMenu.x" :y="ctxMenu.y" :items="contextMenuItems"
      @select="onContextMenuSelect" @update:visible="!$event && closeRowContextMenu()" />

    <!-- 选择列：左侧勾选 + 右侧拖动排序，确定才生效并持久化 -->
    <ProfileColumnDialog
      v-model="columnDialogOpen"
      :columns="columns"
      @confirm="applyColumns"
    />

    <!-- 进程属性：5 个可采集页签，见 ProfileProcessProperties.vue -->
    <ProfileProcessProperties
      v-model="propsVisible"
      :row="propsRow"
      :host-id="hostId"
      :rows="rows"
    />

    <!-- 优先级 / CPU 亲和调整 -->
    <ProfileProcessTune
      v-model="tuneVisible"
      :row="tuneRow"
      :host-id="hostId"
      @applied="(message: string) => { tuneVisible = false; emit('tuned', message); }"
    />
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.proc-metric {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
}
.proc-metric-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out);
}
.proc-metric-btn.on {
  background: var(--bg-container);
  color: var(--text-primary);
  font-weight: 600;
  box-shadow: var(--shadow-sm);
}

.proc-pid-filter {
  display: inline-flex;
  align-items: center;
  margin-left: auto;
}

.proc-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  position: relative;
}
.pfs--process :deep(.pfs-body) { container-type: inline-size; }
/*
 * 进程行栅格：列配置由脚本按用户选择写入 --proc-cols / --proc-cols-mid / --proc-cols-narrow，
 * 表头与行共用同一变量，三档宽度各自一套，避免两处硬编码错位。
 */
.proc-workspace,
.proc-head,
.proc-main { --proc-cols: var(--proc-cols-wide, 18px 14px 28px minmax(96px, 150px) 1fr 82px 76px minmax(60px, 92px)); }
/* Argus vitals：band 高 128，卡面 12px 页边距、8px 圆角、1px 边框；图层在文字后 */
.proc-vitals {
  display: flex;
  height: 128px;
  margin: 0 12px 10px;
  overflow: hidden;
  flex: none;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-elevated);
}
.proc-vital {
  position: relative;
  display: block;
  min-width: 0;
  height: 100%;
  padding: 12px 16px 14px;
  border: 0;
  border-left: 1px solid var(--border-subtle);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
}
.proc-vital:first-child { border-left: 0; border-radius: 8px 0 0 8px; }
.proc-vital:last-child { border-radius: 0 8px 8px 0; }
.proc-vital:hover { background: var(--bg-hover); }
.proc-vital:active { background: var(--bg-active); }
.proc-vital:focus-visible { outline: var(--focus-ring); outline-offset: -2px; }
.proc-vital__scale {
  position: absolute;
  top: 8px;
  right: 12px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.proc-vital__head { position: relative; display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.proc-vital__label { flex: none; font-size: 12px; color: var(--text-tertiary); }
.proc-vital__figure { font-size: 34px; font-weight: 650; line-height: 1; color: var(--text-primary); white-space: nowrap; }
.proc-vital__figure small { margin-left: 2px; font-size: 15px; font-weight: 400; color: var(--text-tertiary); }
.proc-vital__detail { position: relative; display: block; margin-top: 4px; font-size: 12px; color: var(--text-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.proc-vital__spark { position: absolute; left: 0; right: 0; bottom: 10px; height: 64px; color: var(--metric-cpu); opacity: .85; pointer-events: none; }
.proc-vital:nth-child(2) .proc-vital__spark { color: var(--metric-mem); }
.proc-vital:nth-child(3) .proc-vital__spark { color: var(--metric-disk); }
.proc-vital:nth-child(4) .proc-vital__spark { color: var(--metric-net); }
.proc-vital:nth-child(5) .proc-vital__spark { color: var(--metric-gpu); }
.proc-workspace { display: grid; grid-template-columns: minmax(0, 1fr) 348px; gap: 14px; min-height: 0; height: 100%; }
.proc-workspace > .proc-list { grid-area: 1 / 1; min-width: 0; overflow: auto; padding: 1px; }
.proc-inspector { grid-area: 1 / 2; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-elevated); }
/* 检视栏顶部动作条：只放图标按钮，标题由下方详情面板自己出 */
.proc-inspector__bar { display: flex; align-items: center; gap: 2px; flex: none; padding: var(--space-2) var(--space-2) 0; }
.proc-inspector__bar > button { display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--radius-sm); color: var(--text-tertiary); background: transparent; cursor: pointer; }
.proc-inspector__bar > button:hover { color: var(--text-primary); background: var(--bg-hover); }
.proc-inspector__bar > button:disabled { opacity: .5; cursor: not-allowed; }
.proc-inspector__bar > button.proc-inspector__end:hover { color: var(--status-error-text); }
.proc-inspector__spacer { flex: 1; }
.proc-inspector > .pd { flex: 1; min-height: 0; }
/* 选中行的线程 / 子进程列表仍 Teleport 到这里：单独一块可滚动区，空时整体收起 */
.proc-inspector__runtime { flex: none; max-height: 40%; overflow: auto; border-top: 1px solid var(--border-subtle); }
.proc-inspector__runtime:empty { display: none; }
.proc-inspector__identity { padding: var(--space-4); border-bottom: 1px solid var(--border-subtle); }
.proc-inspector__eyebrow { display: flex; align-items: center; gap: var(--space-2); color: var(--text-tertiary); font-size: var(--font-size-caption); }
.proc-inspector__eyebrow button { display: grid; place-items: center; margin-left: 0; width: var(--control-height-sm); height: var(--control-height-sm); padding: 0; border: 0; border-radius: var(--radius-sm); color: var(--text-secondary); background: var(--bg-container); cursor: pointer; }
.proc-inspector__eyebrow .proc-inspector__pause { margin-left: auto; color: var(--brand-600); }
.proc-inspector__eyebrow .proc-inspector__pause:disabled { opacity: .5; cursor: not-allowed; }
.proc-inspector__eyebrow .proc-inspector__end { color: var(--status-error-text); }
.proc-inspector__eyebrow .proc-inspector__end:disabled { opacity: .5; cursor: not-allowed; }
.proc-inspector__identity > strong { display: block; margin-top: var(--space-2); font-size: var(--font-size-title); font-weight: 600; overflow-wrap: anywhere; }
.proc-inspector__meta { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-2); font-size: var(--font-size-caption); color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.proc-inspector__metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border-bottom: 1px solid var(--border-subtle); }
.proc-inspector__metrics > span { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: var(--space-2); padding: var(--space-4); }
.proc-inspector__metrics > span + span { border-left: 1px solid var(--border-subtle); }
.proc-inspector__metrics small { font-size: var(--font-size-caption); color: var(--text-tertiary); }
.proc-inspector__metrics b { grid-column: 1 / -1; font-size: var(--font-size-title); font-variant-numeric: tabular-nums; }
.proc-inspector__facts { display: flex; flex-direction: column; gap: var(--space-3); margin: 0; padding: var(--space-4); }
.proc-inspector__facts > div { display: grid; grid-template-columns: 62px 1fr; gap: var(--space-2); font-size: var(--font-size-small); }
.proc-inspector__facts dt { color: var(--text-tertiary); }
.proc-inspector__facts dd { margin: 0; overflow-wrap: anywhere; }
.proc-inspector__command { padding-inline: var(--space-4); font-size: var(--font-size-caption); color: var(--text-tertiary); }
.proc-inspector__command p { margin: var(--space-2) 0 var(--space-4); max-height: 120px; overflow: auto; overflow-wrap: anywhere; white-space: pre-wrap; color: var(--text-secondary); line-height: 1.7; }
.proc-inspector__properties { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: var(--space-2); width: 100%; min-height: var(--control-height-md); padding: var(--space-2); font: inherit; font-size: var(--font-size-caption); color: var(--brand-600); background: var(--brand-50); border: 0; border-block: 1px solid var(--border-subtle); cursor: pointer; }
.proc-inspector__empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-3); min-height: 260px; padding: var(--space-5); text-align: center; color: var(--text-tertiary); }
.proc-inspector__empty strong { font-size: var(--font-size-body); color: var(--text-secondary); }
.proc-inspector__empty span, .proc-inspector__empty small { font-size: var(--font-size-caption); line-height: 1.7; }
.proc-inspector__runtime .proc-detail { padding: var(--space-4); margin: 0; }
.proc-inspector__runtime :is(.proc-threads__cap, .proc-children__cap) { color: var(--text-secondary); }
.proc-inspector__runtime .proc-thread { flex-wrap: wrap; gap: var(--space-2); padding-block: var(--space-2); }
.proc-inspector__runtime .proc-thread__name { flex-basis: 45%; }
.proc-inspector__runtime .proc-child { flex-wrap: wrap; }
.proc-inspector__runtime .proc-acts { padding-top: var(--space-4); border-top: 1px solid var(--border-subtle); }

/* 视图切换：连体图标按钮组（列表 / 进程树 / 按应用分组），与图 4 同一形态 */
.proc-viewmode {
  display: inline-flex;
  flex: none;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.proc-viewmode__btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 26px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
}
.proc-viewmode__btn + .proc-viewmode__btn {
  border-left: 1px solid var(--border-subtle);
}
.proc-viewmode__btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.proc-viewmode__btn.on {
  background: var(--brand-50);
  color: var(--brand-600);
}

/* 列单元格：宽度由 --proc-cols 决定，内容超出省略而不是撑破网格 */
.proc-head__c,
.proc-cell,
.proc-cell__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.proc-head__c { text-align: right; }
.proc-head__name { text-align: left; }
.proc-head__c:hover { color: var(--text-primary); }
/* 指标列：数值在上、占用条在下，共用一个栅格单元 */
.proc-cell--metric { display: flex; flex-direction: column; gap: 2px; }
.proc-cell--metric .proc-val { text-align: right; }
.proc-cell__text { font-size: 11px; }
/* 迷你趋势曲线：无采样点时留空而不是画一条假线 */
.proc-spark-wrap { display: flex; align-items: center; justify-content: flex-end; min-width: 0; color: var(--metric-cpu); }
.proc-spark { display: block; width: 100%; max-width: 68px; height: 16px; overflow: visible; }

.proc-main:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; border-radius: var(--radius-sm); }
@container (min-width: 901px) {
  .proc-workspace .proc-head, .proc-workspace .proc-main { grid-template-columns: var(--proc-cols-mid, 18px 12px 26px minmax(90px, 1fr) minmax(60px, .8fr) 62px 52px); gap: var(--space-2); }
  .proc-compare-hint { width: 100%; margin-left: 0; }
}
@container (max-width: 900px) {
  .proc-workspace { display: flex; flex-direction: column; height: auto; }
  .proc-workspace > .proc-list { overflow: visible; }
  .proc-inspector { order: -1; max-height: 420px; overflow: auto; }
  .proc-inspector__empty { min-height: 160px; }
  /* 窄档沿用中间档列宽，超出部分横向滚动，不隐藏列（隐藏会造成表头与行错位） */
  .proc-workspace .proc-head, .proc-workspace .proc-main {
    grid-template-columns: var(--proc-cols-narrow, var(--proc-cols-mid, 18px 12px 26px minmax(90px, 1fr) 74px));
    gap: var(--space-2);
  }
  .proc-workspace > .proc-list { overflow-x: auto; }
}

/* 表头：与 .proc-main 同一套栅格，列宽必须逐字一致，否则表头会错位。
   Argus 进程表头总高 53px（4px + 49px 带），行内单元格横向内边距 10px。 */
.proc-head {
  display: grid;
  grid-template-columns: var(--proc-cols);
  column-gap: 0;
  row-gap: 2px;
  align-items: center;
  min-height: 53px;
  padding: 4px 0 0;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 12px;
  color: var(--text-tertiary);
}
.proc-head__total {
  min-width: 0;
  padding: 0 10px;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--text-secondary);
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.proc-head__total--name { text-align: left; }
.proc-head__c { padding: 0 10px; }
/* 表头排序：全部列可点，当前排序列高亮 */
.proc-sort {
  cursor: pointer;
  user-select: none;
}
.proc-sort:hover {
  color: var(--text-primary);
}
.proc-sort.on {
  color: var(--brand-600);
}
.proc-sort__caret {
  font-style: normal;
  font-size: 9px;
  margin-left: 2px;
  opacity: 0.75;
}

/* 批量条：与列表同一底色系，出现时不推开列表高度以外的内容 */
.proc-batch {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
  padding: 5px 8px;
  border: 1px solid var(--brand-100);
  border-radius: var(--radius-md);
  background: var(--brand-50);
  font-size: 12px;
}
.proc-batch__n {
  color: var(--text-secondary);
}
.proc-batch__n b {
  color: var(--brand-600);
}
.proc-batch__spacer {
  flex: 1;
}

/* 复选框列：不做自定义皮肤，保留原生键盘可达与高对比 */
.proc-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.proc-check input {
  width: 13px;
  height: 13px;
  margin: 0;
  cursor: pointer;
  accent-color: var(--brand-500);
}
.proc-row {
  border-radius: var(--radius-md);
  transition: background var(--duration-fast) var(--ease-out);
}
.proc-row.picked {
  background: var(--brand-50);
  box-shadow: inset 2px 0 0 var(--brand-500);
}
.proc-row:hover {
  background: var(--brand-50);
}
.proc-row.open {
  background: var(--brand-50);
}
/* ===== 动作执行中：整行降透明度 + 名称旁「结束中…」胶囊 + 批量进度横幅 ===== */
.proc-row.busy .proc-main {
  opacity: 0.6;
}
.proc-busy {
  margin-left: 6px;
  background: var(--bg-fill);
  color: var(--text-secondary);
}
.proc-busy-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  margin: 4px 0;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 12.5px;
}
.proc-busy-banner__spin {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: var(--el-radius-full);
  border: 2px solid var(--border-default);
  border-top-color: var(--brand-500);
  animation: proc-busy-spin 0.8s linear infinite;
}
@keyframes proc-busy-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .proc-busy-banner__spin { animation: none; }
}
/* 状态由左侧窄条表达，资源占用排名保持清楚；子进程沿用同一口径。 */
.proc-row, .proc-child { color: var(--text-primary); background: var(--bg-container); border-bottom: 1px solid var(--border-subtle); }
.proc-row.t-run,
.proc-child.t-run {
  border-left: 3px solid var(--process-running);
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-running) var(--process-row-tint), var(--bg-container)) 0 30%, var(--bg-container) 43%);
}
.proc-row.t-run:hover,
.proc-row.t-run.open,
.proc-row.t-run.picked {
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-running) var(--process-row-tint-hover), var(--bg-container)) 0 30%, var(--bg-elevated) 43%);
}
.proc-row.t-sleep,
.proc-child.t-sleep {
  border-left: 3px solid var(--process-sleeping);
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-sleeping) var(--process-row-tint), var(--bg-container)) 0 30%, var(--bg-container) 43%);
}
.proc-row.t-sleep:hover,
.proc-row.t-sleep.open,
.proc-row.t-sleep.picked {
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-sleeping) var(--process-row-tint-hover), var(--bg-container)) 0 30%, var(--bg-elevated) 43%);
}
.proc-row.t-idle,
.proc-child.t-idle {
  border-left: 3px solid var(--process-idle);
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-idle) var(--process-row-tint), var(--bg-container)) 0 30%, var(--bg-container) 43%);
}
.proc-row.t-idle:hover,
.proc-row.t-idle.open,
.proc-row.t-idle.picked {
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-idle) var(--process-row-tint-hover), var(--bg-container)) 0 30%, var(--bg-elevated) 43%);
}
.proc-row.t-zombie {
  border-left: 3px solid var(--process-zombie);
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-zombie) var(--process-row-tint), var(--bg-container)) 0 30%, var(--bg-container) 43%);
  color: var(--text-primary);
}
.proc-row.t-zombie:hover,
.proc-row.t-zombie.open,
.proc-row.t-zombie.picked {
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-zombie) var(--process-row-tint-hover), var(--bg-container)) 0 30%, var(--bg-elevated) 43%);
}
.proc-row.t-zombie .proc-name,
.proc-row.t-zombie .proc-val,
.proc-row.t-zombie .proc-cell__text,
.proc-row.t-zombie .proc-caret {
  color: inherit;
}
.proc-row.t-zombie .pf-bar {
  background: var(--bg-fill);
}
.proc-row.t-ownerless,
.proc-child.t-ownerless {
  border-left: 3px solid var(--process-orphan);
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-orphan) var(--process-row-tint), var(--bg-container)) 0 30%, var(--bg-container) 43%);
  color: var(--text-primary);
}
.proc-row.t-ownerless:hover,
.proc-row.t-ownerless.open,
.proc-row.t-ownerless.picked {
  background: linear-gradient(90deg, color-mix(in srgb, var(--process-orphan) var(--process-row-tint-hover), var(--bg-container)) 0 30%, var(--bg-elevated) 43%);
}
.proc-row.t-ownerless .proc-name,
.proc-row.t-ownerless .proc-val,
.proc-row.t-ownerless .proc-cell__text,
.proc-row.t-ownerless .proc-caret {
  color: inherit;
}
/* 结束中：整行变红并呼吸渐隐，进程移除后该行消失（先变红再消失） */
.proc-row.t-dying,
.proc-child.t-dying {
  background: var(--status-error-bg);
  color: var(--status-error-text);
  border-left: 3px solid var(--status-error-text);
  animation: proc-dying 0.9s var(--ease-out) infinite;
}
.proc-row.t-dying:hover,
.proc-row.t-dying.open,
.proc-row.t-dying.picked {
  background: var(--status-error-bg);
}
@keyframes proc-dying {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.45;
  }
}
@media (prefers-reduced-motion: reduce) {
  .proc-row.t-dying,
  .proc-child.t-dying {
    animation: none;
  }
}

/* ===== 行色图例 ===== */
.proc-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  padding: 0 8px 6px;
  font-size: 11px;
  color: var(--text-secondary);
}
.proc-legend__item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.proc-legend__dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-default);
}
/* 折叠开关：常显一行小色卡 + 「颜色说明」，点击展开完整图例 */
.proc-legend__toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 2px 7px 2px 5px;
  margin-left: -5px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.proc-legend__toggle:hover {
  color: var(--text-primary);
  background: var(--bg-fill);
}
.proc-legend__swatches {
  display: inline-flex;
  align-items: center;
}
.proc-legend__swatches i {
  width: 10px;
  height: 10px;
  margin-left: -3px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-default);
}
.proc-legend__swatches i:first-child {
  margin-left: 0;
}
.proc-legend__chevron {
  font-size: 10px;
  color: var(--text-tertiary);
}
.proc-legend__body {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px 14px;
}
.proc-main {
  display: grid;
  grid-template-columns: var(--proc-cols);
  column-gap: 0;
  align-items: center;
  height: 30px;
  padding: 0;
  cursor: pointer;
}
.proc-main > * { padding-inline: 10px; }
.proc-main > .proc-check { padding-inline: 10px; }
.proc-caret {
  font-size: 10px;
  color: var(--text-tertiary);
  text-align: center;
}
.proc-tile {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-md);
  color: var(--text-inverse);
  font-size: 11px;
  font-weight: 700;
  flex: none;
}
.proc-tile--brand {
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
}
.proc-tile :deep(svg) {
  display: block;
  width: 18px;
  height: 18px;
}
.proc-glyph {
  display: inline-flex;
  line-height: 0;
}
.proc-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
}
/* 名称与「僵尸」标记共用一个栅格单元：标记单独占一格会把后面的列整体挤到下一位，
   行尾的用户列直接被换行藏掉（表头还会错位）。 */
.proc-name-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.proc-name-cell .proc-name {
  min-width: 0;
}
/* 僵尸标记：进程已退出，指标全是 0，必须靠状态点出来 */
.proc-zombie {
  flex: none;
  font-size: 11px;
  line-height: 16px;
}
.proc-zombie-text {
  color: var(--status-error-text);
  font-weight: 600;
}
/* 名称右侧的子进程计数角标：与 Argus 的应用分组一致，0 个时不渲染 */
.proc-childcount {
  flex: none;
  min-width: 16px;
  padding: 0 5px;
  border-radius: var(--radius-full, 50%);
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: 10.5px;
  line-height: 16px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
/* 应用分组：组头行的展开箭头与进程数角标（可点，与子进程角标区分） */
.proc-groupcaret {
  flex: none;
  width: 12px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 10px;
  line-height: 16px;
  text-align: center;
  cursor: pointer;
}
.proc-groupcaret:hover {
  color: var(--text-primary);
}
.proc-groupcount {
  flex: none;
  min-width: 18px;
  padding: 0 5px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-full, 50%);
  background: var(--bg-container);
  color: var(--text-secondary);
  font: inherit;
  font-size: 10.5px;
  line-height: 15px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.proc-groupcount:hover {
  border-color: var(--brand-500);
  color: var(--brand-600);
}
.proc-row.group .proc-name {
  font-weight: 650;
}
/* 组头行：与 Argus 一致用极淡品牌底标出「这一行代表一整组」 */
.proc-row.group {
  background: var(--brand-50);
}
.proc-row.group:hover,
.proc-row.group.open,
.proc-row.group.picked {
  background: var(--brand-100);
}
.proc-row.group .proc-val,
.proc-row.group .proc-cell__text {
  color: var(--text-secondary);
}
.proc-row.subgroup {
  background: var(--bg-fill);
}
.proc-bar-wrap {
  display: block;
  min-width: 0;
}
.proc-bar-wrap .pf-bar {
  height: 7px;
}
.proc-val {
  font-size: 12.5px;
  font-weight: 600;
  text-align: right;
  color: var(--text-primary);
}

.proc-detail {
  padding: 2px 12px 11px 52px;
}
.proc-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px 16px;
  margin-bottom: 10px;
}
.proc-f {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.proc-f i {
  font-style: normal;
  font-size: 11px;
  color: var(--text-tertiary);
}
.proc-f b {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
}
.proc-label {
  margin: 8px 0 4px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.proc-acts {
  margin-top: 10px;
}

/* ===== 展开区：子进程树 ===== */
.proc-children {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  background: var(--bg-fill);
  border-radius: var(--radius-md);
}
.proc-children__cap {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.proc-children__cap b {
  color: var(--text-secondary);
}
.proc-children__empty {
  padding: 10px 2px;
  font-size: 11.5px;
  color: var(--text-tertiary);
}
.proc-child {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 4px 6px 4px calc(8px + (var(--child-depth, 0) * 18px));
  border-radius: var(--radius-sm);
  transition: background var(--duration-fast) var(--ease-out);
}
.proc-child:hover {
  background: var(--bg-container);
}
.proc-child__tile {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex: none;
  border-radius: var(--radius-sm);
  color: var(--text-inverse);
  font-size: 9.5px;
  font-weight: 700;
}
/* 品牌 Logo 是彩色图形，不能压在色块上：换成中性白底 + 细边，与主列表同一口径 */
.proc-child__tile.proc-tile--brand {
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
}
.proc-child__tile :deep(svg) {
  display: block;
  width: 14px;
  height: 14px;
}
.proc-child__name {
  min-width: 0;
  flex: 1;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}
.proc-child__pid {
  flex: none;
  font-size: 10.5px;
}
.proc-child__cpu,
.proc-child__mem {
  flex: none;
  width: 58px;
  font-size: 11px;
  text-align: right;
  color: var(--text-secondary);
}
.proc-child__mem {
  color: var(--text-primary);
}

/* ===== 展开区：线程列表 ===== */
.proc-threads {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  background: var(--bg-fill);
  border-radius: var(--radius-md);
  margin-bottom: 8px;
}
.proc-threads__cap {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.proc-threads__cap b {
  color: var(--text-secondary);
}
.proc-detail-loading {
  font-size: 11px;
}
.proc-thread-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: 260px;
  overflow-y: auto;
}
.proc-thread {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 3px 4px;
  border-radius: var(--radius-sm);
  font-size: 11.5px;
}
.proc-thread:hover {
  background: var(--bg-container);
}
.proc-thread--head {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: 10px;
  pointer-events: none;
}
.proc-thread--head:hover {
  background: var(--bg-fill);
}
.proc-thread--head .proc-thread__state {
  padding: 0;
  background: none;
}
.proc-thread__tid {
  flex: none;
  width: 56px;
  font-size: 10.5px;
}
.proc-thread__name {
  min-width: 0;
  flex: 1;
  font-size: 11px;
  font-weight: 500;
}
.proc-thread__state {
  flex: none;
  font-size: 9.5px;
  padding: 1px 5px;
  border-radius: var(--radius-sm);
}
.proc-thread__cpu {
  flex: none;
  width: 52px;
  text-align: right;
  font-size: 11px;
}
.proc-thread__mem {
  flex: none;
  width: 56px;
  text-align: right;
  font-size: 11px;
}
.proc-threads__empty {
  padding: 6px 2px;
  font-size: 11.5px;
  color: var(--text-tertiary);
}
.proc-thread-toggle {
  align-self: flex-start;
  margin-top: 4px;
  font-size: 11px;
}

@media (max-width: 720px) {
  .proc-head {
    grid-template-columns: var(--proc-cols-narrow, 18px 14px 28px 1fr 74px);
  }
  .proc-main {
    grid-template-columns: var(--proc-cols-narrow, 18px 14px 28px 1fr 74px);
  }
  .proc-detail {
    padding-left: 12px;
  }
}
</style>
