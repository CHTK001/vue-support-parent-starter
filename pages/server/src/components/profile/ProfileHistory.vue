<script setup lang="ts">
/**
 * 主机历史页 —— 按 Argus `history`（`history/lanes.rs` + `lane.rs` + 截图）像素级复刻。
 *
 * <p>整体只有上下两部分：上面「读数带 + 轨道图（含底部时间窗口与迷你进度条）」，
 * 下面「最新的进程」，两者之间是可拖拽调整高度的分隔条。页面不画背景卡片。</p>
 *
 * <p>数据全部来自 `host_metric_history` 与 `profile/{id}/processes`；缺通道的读数显示「—」，
 * 不造曲线。URL 带 `demo=1` 时启用演示数据（与后端接口同形，用于界面预览），
 * 顶栏会明示「演示数据」，真实请求链路不受影响。</p>
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import * as echarts from "echarts";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReTable, { type ReTableColumn } from "@repo/ui/re-table";
import ReContextMenu, { type ReContextMenuItem } from "@repo/ui/re-context-menu";
import ReSegmented from "@repo/ui/re-segmented";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import { fetchHostHistory, type HostHistoryPoint, type HostHistoryStep } from "../../api/hostHistory";
import { fetchProcessChildren } from "../../api/hostRuntime";
import { fetchHostProfileSection } from "../../api/hostProfile";
import { hostAssetsSse } from "../../services/realtime";
import { fmt1, fmtMb, fmtRate, type PerfModel } from "./perf-detail/model";
import { processGlyphPath, processIconUrl, processTileHue, processTileStyle } from "./processIcon";
import { cpuHeatStyle, loadHeat, memHeatStyle, type HeatConfig } from "./processHeat";

const props = withDefaults(defineProps<{
  hostId?: number | null;
  embedded?: boolean;
  /** 顶部读数带用宿主同一份实时读数（不发请求） */
  model?: PerfModel | null;
}>(), { hostId: null, embedded: false, model: null });

const emit = defineEmits<{
  /** 嵌在主机资产工作区时：请求宿主切到同一主机的「进程 / 指标监控」页签 */
  (e: "open-processes"): void;
}>();

const route = useRoute();
const router = useRouter();

/** 演示模式：URL 带 demo=1 时启用（与后端接口同形，页面明示「演示数据」） */
const demo = computed(() => {
  const raw = route.query.demo;
  const v = Array.isArray(raw) ? raw[0] : raw;
  return String(v ?? "") === "1" || String(v ?? "").toLowerCase() === "true";
});

/* ---------- 主题/色板（canvas 用解析后的实色） ---------- */
const palette = ref({
  cpu: "#0a8bbd", mem: "#6a52ec", io: "#c27a00", net: "#1f9d55", gpu: "#d6336c", warm: "#f59e0b",
  ink: "#1f2430", ink2: "#5c6270", ink3: "#6b7280", grid: "rgba(0,0,0,.08)", layer: "#ffffff",
});
function readPalette(): void {
  const cs = getComputedStyle(document.documentElement);
  const pick = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  palette.value = {
    cpu: pick("--argus-cpu", "#0a8bbd"), mem: pick("--argus-mem", "#6a52ec"), io: pick("--argus-io", "#c27a00"),
    net: pick("--argus-net", "#1f9d55"), gpu: pick("--argus-gpu", "#d6336c"), warm: pick("--status-warning", "#f59e0b"),
    ink: pick("--text-primary", "#1f2430"), ink2: pick("--text-secondary", "#5c6270"), ink3: pick("--text-tertiary", "#6b7280"),
    grid: pick("--border-default", "rgba(0,0,0,.08)"), layer: pick("--bg-container", "#ffffff"),
  };
}
let themeObs: MutationObserver | null = null;

/* ---------- 窗口长度（轨道底部左侧下拉） ---------- */
type RangeKey = "5m" | "1h" | "6h" | "24h";
const RANGES: Array<{ label: string; value: RangeKey; ms: number }> = [
  { label: "5 分钟", value: "5m", ms: 5 * 60 * 1000 },
  { label: "1 小时", value: "1h", ms: 60 * 60 * 1000 },
  { label: "6 小时", value: "6h", ms: 6 * 60 * 60 * 1000 },
  { label: "24 小时", value: "24h", ms: 24 * 60 * 60 * 1000 },
];
const range = ref<RangeKey>("5m");
const rangeMs = computed(() => RANGES.find(r => r.value === range.value)?.ms ?? 300000);
const rangeLabel = computed(() => RANGES.find(r => r.value === range.value)?.label ?? "");
const rangeOptions = RANGES.map(r => ({ label: r.label, value: r.value }));

function pickStep(ms: number): HostHistoryStep {
  if (ms <= 2 * 60 * 60 * 1000) return "raw";
  if (ms <= 24 * 60 * 60 * 1000) return "1m";
  return "5m";
}
function isoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/* ---------- 顶部模式（系统历史 / 进程观察） ---------- */
const windowMode = ref<"history" | "observe">("history");
const WINDOW_MODE_OPTIONS: Array<{ label: string; value: "history" | "observe" }> = [
  { label: "系统历史", value: "history" },
  { label: "进程观察", value: "observe" },
];
function onWindowModeChange(v: string | number | boolean): void {
  windowMode.value = v === "observe" ? "observe" : "history";
}
/**
 * 「实时」只做状态指示，<b>不在前端做定时刷新</b>：采样间隔与推送节奏由系统配置决定。
 */
const live = computed(() => {
  const last = points.value.length ? tsOf(String(points.value[points.value.length - 1].time)) : NaN;
  return Number.isFinite(last) && Date.now() - last <= 90_000;
});
/** 实时锁定：区间选择（框选/时间窗/区间模式）或点击「锁定」后冻结 X 轴走时；「现在」/已锁定按钮解除 */
const liveLocked = ref(false);
function lockLive(): void {
  if (liveLocked.value) return;
  liveLocked.value = true;
}
function unlockLive(returnNow = true): void {
  if (!liveLocked.value) return;
  liveLocked.value = false;
  clockNow.value = Date.now();
  if (returnNow) {
    for (const c of charts.values()) {
      if (!c.isDisposed()) c.dispatchAction({ type: "dataZoom", start: 0, end: 100 });
    }
  }
  tickClockAxis();
  if (!demo.value) void load(true);
}
function toggleLiveLock(): void {
  if (liveLocked.value) { returnToLatest(); return; }
  lockLive();
  for (const c of charts.values()) if (!c.isDisposed()) c.dispatchAction({ type: "hideTip" });
}

/* ---------- 数据 ---------- */
const historyPoints = shallowRef<HostHistoryPoint[]>([]);
const loading = ref(false);
const bootstrapped = ref(false);
const error = ref("");
const earliest = ref<string>("");
/** 进程列表是否已补拉过一次（避免首次与区间请求竞态导致长期空白） */
let procsRetried = false;
/** 默认窗口为空时是否已尝试自动放大到有数据的窗口（只试一次） */
let escalated = false;

/* ---------- 演示数据（demo=1 时启用，与后端接口字段同形） ---------- */
interface DemoHostPoint extends HostHistoryPoint {
  /** 仅演示模式提供：真实后端 host_metric_history 暂无温度序列 */
  cpuTempC?: number | null;
}
function seeded(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
function round1(v: number): number { return Math.round(v * 10) / 10; }
function buildDemoPoints(key: RangeKey): DemoHostPoint[] {
  const conf: Record<RangeKey, { span: number; step: number }> = {
    "5m": { span: 300, step: 5 },
    "1h": { span: 3600, step: 60 },
    "6h": { span: 21600, step: 300 },
    "24h": { span: 86400, step: 900 },
  };
  const { span, step } = conf[key];
  const n = Math.floor(span / step) + 1;
  const nowSec = Math.floor(Date.now() / 1000);
  const out: DemoHostPoint[] = [];
  for (let idx = 0; idx < n; idx++) {
    const t = nowSec - (n - 1 - idx) * step;
    // 平滑周期扰动 [-1,1]：此前按每 3 点取随机阶跃，曲线呈台阶/锐拐；改成低频正弦叠加让序列本身连续
    const wave = (phase: number) => Math.sin(idx * 0.29 + phase) * 0.62 + Math.sin(idx * 0.11 + phase * 2.3) * 0.38;
    // 注意：ECharts 的 smoothMonotone:'x' 会把每个数据点的控制点 y 压成水平（cpy1=y / nextCpy0=y），反而画出阶梯折线；平滑曲线只用 smooth 数值，不传 smoothMonotone
    const cpuV = Math.max(32, Math.min(100, 68 + Math.sin(idx / 9) * 20 + wave(1.1) * 7));
    const memV = 19850 + Math.sin(idx / 11) * 700 + wave(2.3) * 240;
    const diskLoad = Math.max(0, 0.5 + Math.sin(idx / 5.2 + 0.4) * 0.5 + wave(4.1) * 0.18);
    const diskRV = (8 + diskLoad * 300) * 1024;
    const diskWV = (2 + (wave(5.2) * 0.5 + 0.5) * 8) * 1024;
    const netRV = (1.2 + (wave(6.4) * 0.5 + 0.5) * 2.6 + Math.sin(idx / 12 + 0.3) * 0.4) * 1024;
    const netTV = (0.4 + (wave(7.5) * 0.5 + 0.5) * 0.9) * 1024;
    const gpuV = Math.max(5, Math.min(62, 28 + Math.sin(idx / 7) * 10 + wave(8.6) * 6));
    const tempV = 54 + Math.sin(idx / 10) * 6 + wave(9.7) * 2.4 + (cpuV - 68) * 0.06;
    out.push({
      time: isoLocal(new Date(t * 1000)),
      cpuPercent: round1(cpuV),
      memPercent: round1((memV / 32000) * 100),
      memUsedMb: Math.round(memV),
      diskPercent: round1((diskRV / 1024 / 1024) * 100),
      diskReadKbs: round1(diskRV),
      diskWriteKbs: round1(diskWV),
      netRxKb: round1(netRV),
      netTxKb: round1(netTV),
      processCount: 248 + Math.round((wave(10.4) * 0.5 + 0.5) * 12),
      threadCount: 2080 + Math.round((wave(11.5) * 0.5 + 0.5) * 60),
      gpuPercent: round1(gpuV),
      cpuMax: round1(cpuV),
      memMax: round1((memV / 32000) * 100),
      diskMax: round1((diskRV / 1024 / 1024) * 100),
      cpuTempC: round1(tempV),
    });
  }
  return out;
}

async function load(silent = false): Promise<void> {
  const hid = props.hostId;
  if (demo.value) {
    loading.value = false; error.value = "";
    historyPoints.value = buildDemoPoints(range.value);
    earliest.value = historyPoints.value.length ? String(historyPoints.value[0].time) : "";
    bootstrapped.value = true;
    await nextTick();
    drawAll();
    if (!procs.value.length) fillDemoProcs();
    return;
  }
  if (!hid) { historyPoints.value = []; bootstrapped.value = true; return; }
  if (!silent) { loading.value = true; error.value = ""; }
  try {
    const to = new Date();
    const from = new Date(to.getTime() - rangeMs.value);
    const res = await fetchHostHistory(hid, { from: isoLocal(from), to: isoLocal(to), step: pickStep(rangeMs.value) });
    historyPoints.value = Array.isArray(res) ? res : [];
    if (historyPoints.value.length && (!earliest.value || !silent)) earliest.value = String(historyPoints.value[0].time ?? "");
    if (silent) error.value = "";
  } catch (e) {
    if (!silent) error.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
  } finally {
    if (!silent) loading.value = false;
    bootstrapped.value = true;
    await nextTick();
    drawAll();
    if (silent) return;
    if (!procsRetried && !procs.value.length && !procsError.value) {
      procsRetried = true;
      void loadProcs();
    }
    if (!historyPoints.value.length && range.value !== "24h" && !escalated) {
      escalated = true;
      try {
        const to = new Date();
        const from = new Date(to.getTime() - 24 * 3600 * 1000);
        const probe = await fetchHostHistory(hid, { from: isoLocal(from), to: isoLocal(to), step: "1m" });
        if (Array.isArray(probe) && probe.length) { range.value = "24h"; return; }
      } catch { /* 探测失败保持当前窗口与空态 */ }
    }
  }
}
/* ---------- 读数带（Argus vitals：第二行纯文本指标，悬停出「+」新建轨道） ---------- */
interface Vital { key: string; laneKey: LaneKey | null; label: string; value: string; color: string; available: boolean }
const lastPoint = computed<HostHistoryPoint | null>(() => (points.value.length ? points.value[points.value.length - 1] : null));
/** 实时 GPU 占用补位：历史帧 gpuPercent 为空时读画像 gpus 分区（后端有 utilization 时） */
const gpuLive = ref<number | null>(null);
async function loadGpuLive(): Promise<void> {
  const hid = props.hostId;
  if (demo.value || !hid) { gpuLive.value = null; return; }
  try {
    const res = await fetchHostProfileSection(hid, "gpus");
    const rows = (Array.isArray(res) ? res : (res?.rows ?? [])) as Array<Record<string, unknown>>;
    const vals = rows.map(r => num(r.utilization ?? r.usage ?? r.gpuPercent)).filter((v): v is number => v != null);
    gpuLive.value = vals.length ? vals[0] : null;
  } catch { gpuLive.value = null; }
}
function unitText(v: number | null | undefined, unit: Unit): string {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  if (unit === "pct") return `${fmt1(v)}%`;
  if (unit === "mb") return fmtMb(v);
  if (unit === "temp") return `${fmt1(v)}°C`;
  return fmtRate(v);
}
const vitals = computed<Vital[]>(() => {
  const m = windowMode.value === "observe" ? null : props.model;
  const p = lastPoint.value;
  const c = palette.value;
  const cpu = m?.cpuUsage ?? p?.cpuPercent ?? null;
  const memMb = m?.memUsedMb ?? p?.memUsedMb ?? null;
  const disk = m?.diskReadKbs ?? p?.diskReadKbs ?? null;
  const net = m?.netRxKb ?? p?.netRxKb ?? null;
  const gpu = m?.gpuPercent ?? p?.gpuPercent ?? gpuLive.value ?? null;
  return [
    { key: "cpu", laneKey: "cpu", label: "CPU", value: unitText(cpu, "pct"), color: c.cpu, available: true },
    { key: "mem", laneKey: "mem", label: "内存", value: unitText(memMb, "mb"), color: c.mem, available: true },
    { key: "disk", laneKey: "disk", label: "磁盘", value: unitText(disk, "rate"), color: c.io, available: true },
    { key: "net", laneKey: "net", label: "网络", value: unitText(net, "rate"), color: c.net, available: true },
    { key: "gpu", laneKey: "gpu", label: "GPU", value: unitText(gpu, "pct"), color: c.gpu, available: gpu != null },
    { key: "bat", laneKey: null, label: "电池", value: "—", color: c.ink3, available: false },
  ];
});

/* ---------- 轨道定义 ---------- */
type ColorKey = "cpu" | "mem" | "io" | "net" | "gpu" | "warm";
type Unit = "pct" | "rate" | "mb" | "temp";
type LaneKey = "cpu" | "mem" | "disk" | "net" | "gpu";
/** 默认态（未选中任何指标）的聚合轨道 key：全部指标叠画在同一张图里 */
const OVERVIEW_KEY = "__all__";
type LaneDefKey = LaneKey | typeof OVERVIEW_KEY;
interface SecondaryDef {
  label: string;
  unit: Unit;
  colorKey: ColorKey;
  read: (p: HostHistoryPoint) => number | null | undefined;
}
interface LaneDef {
  key: LaneDefKey;
  label: string;
  unit: Unit;
  colorKey: ColorKey;
  read: (p: HostHistoryPoint) => number | null | undefined;
  secondary?: SecondaryDef;
}
const LANE_CATALOG: LaneDef[] = [
  {
    key: "cpu", label: "CPU 使用率", unit: "pct", colorKey: "cpu", read: p => p.cpuPercent,
    secondary: { label: "CPU 温度", unit: "temp", colorKey: "warm", read: p => p.cpuTempC },
  },
  { key: "mem", label: "内存使用量", unit: "mb", colorKey: "mem", read: p => p.memUsedMb },
  {
    key: "disk", label: "磁盘读写", unit: "rate", colorKey: "io", read: p => p.diskReadKbs,
    secondary: { label: "写入", unit: "rate", colorKey: "warm", read: p => p.diskWriteKbs },
  },
  {
    key: "net", label: "网络", unit: "rate", colorKey: "net", read: p => p.netRxKb,
    secondary: { label: "发送", unit: "rate", colorKey: "gpu", read: p => p.netTxKb },
  },
  { key: "gpu", label: "GPU 使用率", unit: "pct", colorKey: "gpu", read: p => p.gpuPercent },
];

/** 「全部指标」同图：5 项主读数叠画；% 指标走左轴，磁盘/网络速率同走右轴（fmtRate） */
interface OverviewSeriesDef {
  key: LaneKey;
  label: string;
  short: string;
  colorKey: ColorKey;
  unit: Unit;
  axis: 0 | 1;
  read: (p: HostHistoryPoint) => number | null | undefined;
  /** 悬浮窗第二行分解说明（内存已用 / 磁盘读写分解 / 网络收发分解） */
  sub?: (p: HostHistoryPoint) => string;
}
function sumSeries(
  a: (p: HostHistoryPoint) => number | null | undefined,
  b: (p: HostHistoryPoint) => number | null | undefined,
): (p: HostHistoryPoint) => number | null {
  return (p: HostHistoryPoint): number | null => {
    const av = num(a(p));
    const bv = num(b(p));
    return av == null && bv == null ? null : (av ?? 0) + (bv ?? 0);
  };
}
const OVERVIEW_SERIES: OverviewSeriesDef[] = [
  { key: "cpu", label: "CPU 使用率", short: "CPU", colorKey: "cpu", unit: "pct", axis: 0, read: p => p.cpuPercent },
  {
    key: "mem", label: "内存使用率", short: "内存", colorKey: "mem", unit: "pct", axis: 0, read: p => p.memPercent,
    sub: p => `已用 ${fmtMb(p.memUsedMb)}`,
  },
  {
    key: "disk", label: "磁盘读写", short: "磁盘", colorKey: "io", unit: "rate", axis: 1,
    read: sumSeries(p => p.diskReadKbs, p => p.diskWriteKbs),
    sub: p => `读取 ${fmtRate(p.diskReadKbs)} · 写入 ${fmtRate(p.diskWriteKbs)}`,
  },
  {
    key: "net", label: "网络收发", short: "网络", colorKey: "net", unit: "rate", axis: 1,
    read: sumSeries(p => p.netRxKb, p => p.netTxKb),
    sub: p => `接收 ${fmtRate(p.netRxKb)} · 发送 ${fmtRate(p.netTxKb)}`,
  },
  { key: "gpu", label: "GPU 使用率", short: "GPU", colorKey: "gpu", unit: "pct", axis: 0, read: p => p.gpuPercent },
];
const overviewDef: LaneDef = { key: OVERVIEW_KEY, label: "全部指标", unit: "pct", colorKey: "cpu", read: p => p.cpuPercent };
/** 默认不选任何指标（laneKeys 为空）→ 全部指标同图；选中后每条指标一条轨道，与原来一致 */
const laneKeys = ref<string[]>([]);
const lanes = computed(() => laneKeys.value.map(k => LANE_CATALOG.find(d => d.key === k)).filter((d): d is LaneDef => !!d));
const isOverview = computed(() => laneKeys.value.length === 0);
const activeLaneDefs = computed<LaneDef[]>(() => (isOverview.value ? [overviewDef] : lanes.value));
/** 当前时间窗内有数据的概览序列（全 null 的通道不画，避免伪造 0 线） */
const overviewActiveSeries = computed<OverviewSeriesDef[]>(() => {
  const pts = points.value;
  if (!pts.length) return [];
  return OVERVIEW_SERIES.filter(s => pts.some(p => num(s.read(p)) != null));
});

function addLane(key: string): void {
  if (!key || laneKeys.value.includes(key)) return;
  laneKeys.value = [...laneKeys.value, key];
  // 新增轨道与区间选择 / 点击图钉共用同一锁定入口：激活实时锁定（顶栏「实时 · 已锁定」/锁定按钮）
  lockLive();
}
/** 点击读数带指标：选中→显示该指标轨道；再点取消；全部取消后回到「全部指标」同图 */
function toggleVitalLane(key: string | null): void {
  if (!key) return;
  laneKeys.value = laneKeys.value.includes(key)
    ? laneKeys.value.filter(k => k !== key)
    : [...laneKeys.value, key];
}
function removeLane(key: string): void { laneKeys.value = laneKeys.value.filter(k => k !== key); }
/** 「+ 轨道」菜单（ReContextMenu，锚定在按钮下方） */
const addOpen = ref(false);
const addMenuPos = ref({ x: 0, y: 0 });
function toggleAddMenu(e: MouseEvent): void {
  if (addOpen.value) { addOpen.value = false; return; }
  const rect = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect();
  if (rect) addMenuPos.value = { x: Math.min(rect.left, Math.max(8, window.innerWidth - 180)), y: rect.bottom + 4 };
  addOpen.value = true;
}
const laneAddItems = computed<ReContextMenuItem[]>(() => LANE_CATALOG.map(d => {
  const on = laneKeys.value.includes(d.key);
  return { label: d.label, command: `lane:${d.key}`, checked: on, disabled: on, hint: on ? "已开" : undefined };
}));
function onLaneAddSelect(command: string): void {
  addOpen.value = false;
  if (command.startsWith("lane:")) addLane(command.slice(5));
}
/** 隐藏某条轨道的右轴副读数（点击副读数 chip 关闭） */
const secHidden = ref<Record<string, boolean>>({});
function toggleSec(key: string): void { secHidden.value = { ...secHidden.value, [key]: !secHidden.value[key] }; }
function secVisible(def: LaneDef): boolean {
  if (!def.secondary || secHidden.value[def.key]) return false;
  return points.value.some(p => num(def.secondary!.read(p)) != null);
}
function secNow(def: LaneDef): string {
  const p = lastPoint.value;
  if (!p || !def.secondary) return "—";
  return unitText(num(def.secondary.read(p)), def.secondary.unit);
}
function laneNow(def: LaneDef): string {
  const p = lastPoint.value;
  return p ? unitText(num(def.read(p)), def.unit) : "—";
}

/* ---------- 画图 ---------- */
const charts = new Map<string, echarts.ECharts>();
const chartEls = new Map<string, HTMLElement>();
/** 实时走时的当前时刻：x 轴时间窗口按它推进（无数据也持续移动），y 轴仅在数据到达时更新 */
const clockNow = ref(Date.now());
let clockTimer: ReturnType<typeof setInterval> | null = null;
let sseOff: Array<() => void> = [];
let liveReloadTimer: ReturnType<typeof setTimeout> | null = null;

function setEl(key: string, el: unknown): void {
  if (el instanceof HTMLElement) { chartEls.set(key, el); ensureChart(key); return; }
  if (el == null) {
    const ro = chartObs.get(key);
    if (ro) ro.disconnect();
    const c = charts.get(key);
    if (c && !c.isDisposed()) c.dispose();
    charts.delete(key); chartEls.delete(key); chartObs.delete(key);
  }
}
function ensureChart(key: string): void {
  const el = chartEls.get(key); if (!el) return;
  let c = charts.get(key);
  if (!c || c.isDisposed()) {
    c = echarts.init(el, undefined, { renderer: "canvas" });
    charts.set(key, c);
    const def = activeLaneDefs.value.find(d => d.key === key);
    if (def) c.setOption(laneOption(def) as echarts.EChartsOption, true);
    // 容器尺寸随轨道/分隔条变化时重算，避免画布停在初始化时的 0 尺寸或旧高度
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => { if (!c!.isDisposed()) c!.resize(); });
      ro.observe(el);
      chartObs.set(key, ro);
    }
  }
}
const chartObs = new Map<string, ResizeObserver>();
function disposeCharts(): void {
  for (const ro of chartObs.values()) ro.disconnect();
  chartObs.clear();
  for (const c of charts.values()) if (!c.isDisposed()) c.dispose();
  charts.clear();
  chartEls.clear();
}
function tsOf(t: string): number { const v = new Date(t).getTime(); return Number.isFinite(v) ? v : NaN; }
function num(v: unknown): number | null { const n = Number(v); return v == null || !Number.isFinite(n) ? null : n; }

/** 悬浮窗时间标题右侧的采样间隔（由当前序列相邻点间隔中位数推导） */
function sampleIntervalText(): string {
  const pts = points.value;
  if (pts.length < 2) return "";
  const ts = pts.map(p => tsOf(String(p.time))).filter(Number.isFinite).sort((a, b) => a - b);
  const diffs: number[] = [];
  for (let i = 1; i < ts.length; i++) { const d = (ts[i] - ts[i - 1]) / 1000; if (d > 0) diffs.push(d); }
  if (!diffs.length) return "";
  diffs.sort((a, b) => a - b);
  const med = diffs[Math.floor(diffs.length / 2)];
  return med >= 60 ? `每 ${Math.max(1, Math.round(med / 60))} 分钟读数` : `每 ${Math.max(1, Math.round(med))} 秒读数`;
}

/** 悬浮窗进程 Top5：按当前轨道指标排序与格式化；进程观察模式只列观察对象 PID 及其子进程 */
function tipProcRows(def: LaneDef): Array<{ p: ProcRow; text: string; v: number }> {
  let rows: ProcRow[] = procs.value;
  if (windowMode.value === "observe") {
    const pid = observePid.value;
    const root = pid ? procs.value.find(p => p.pid === pid) : undefined;
    const kids = pid ? (childRows.value.get(pid) ?? []) : [];
    rows = [...(root ? [root] : []), ...kids];
  }
  const metricKey = def.key === OVERVIEW_KEY ? "cpu" : def.key;
  const metricOf = (p: ProcRow): number | null => {
    if (metricKey === "cpu") return p.cpu ?? null;
    if (metricKey === "mem") return p.memMb ?? null;
    if (metricKey === "disk") return p.diskKb ?? null;
    if (metricKey === "net") return p.netKb ?? null;
    return p.gpu ?? null;
  };
  const fmt = (v: number): string => {
    if (metricKey === "cpu" || metricKey === "gpu") return `${fmt1(v)}%`;
    if (metricKey === "mem") return fmtMb(v);
    return fmtRate(v);
  };
  const out: Array<{ p: ProcRow; text: string; v: number }> = [];
  for (const p of rows) {
    const v = metricOf(p);
    if (v == null || !Number.isFinite(v)) continue;
    out.push({ p, v, text: fmt(v) });
  }
  return out.sort((a, b) => b.v - a.v).slice(0, 5);
}

/** 悬浮窗一行读数（可带第二行分解说明，如 读取/写入、接收/发送） */
function tipRowHtml(color: string, name: string, valueText: string, sub?: string): string {
  const c = palette.value;
  const main = `<div style="display:flex;align-items:center;gap:6px;margin-top:4px"><i style="width:7px;height:7px;border-radius:2px;background:${color}"></i><span style="flex:1;color:${c.ink2}">${name}</span><b style="color:${c.ink};font-variant-numeric:tabular-nums">${valueText}</b></div>`;
  const subline = sub ? `<div style="margin:2px 0 0 13px;color:${c.ink3};font-size:11px">${sub}</div>` : "";
  return main + subline;
}

/** 悬停浮层：时间 + 采样间隔 + 各序列读数（读写/收发分解）+ 按轨道指标的进程 Top5 + 操作提示 */
function tipHtml(items: unknown, def: LaneDef): string {
  const arr = (items as Array<{ axisValue?: number; seriesName?: string; value?: [number, number]; color?: string }>) ?? [];
  if (!arr.length) return "";
  const c = palette.value;
  const ts = Number(arr[0].axisValue ?? arr[0].value?.[0] ?? 0);
  const d = new Date(ts);
  const iv = sampleIntervalText();
  const head = `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px"><b style="color:${c.ink};font-size:12.5px">${d.getMonth() + 1}月${d.getDate()}日 ${fmtClock(ts)}</b><span style="color:${c.ink3};font-size:10.5px;white-space:nowrap">${iv}</span></div>`;
  const byName = (n?: string) => (n ? arr.find(it => it.seriesName === n) : undefined);
  let rows = "";
  if ((def.key === "disk" || def.key === "net") && def.secondary) {
    const main = byName(def.label) ?? arr[0];
    const sec = byName(def.secondary.label);
    const a = num(main?.value?.[1]), b = num(sec?.value?.[1]);
    const total = (a ?? 0) + (b ?? 0);
    const sub = def.key === "disk"
      ? `读取 ${unitText(a, "rate")} · 写入 ${unitText(b, "rate")}`
      : `接收 ${unitText(a, "rate")} · 发送 ${unitText(b, "rate")}`;
    rows = tipRowHtml(main?.color ?? c[def.colorKey], def.label, unitText(total, def.unit), sub);
  } else {
    rows = arr.map((it) => {
      const v = it.value?.[1];
      const sec = def.secondary;
      const unit = sec && it.seriesName === sec.label ? sec.unit : def.unit;
      return tipRowHtml(it.color ?? c.ink3, String(it.seriesName ?? ""), v == null ? "—" : unitText(Number(v), unit));
    }).join("");
  }
  const top = tipProcRows(def)
    .map(({ p, text }) => `<div style="display:flex;align-items:center;gap:6px;margin-top:3px">${procIconHtml(p.name)}<span style="flex:1;color:${c.ink2};max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${p.name}</span><b style="color:${c.ink};font-variant-numeric:tabular-nums">${text}</b></div>`)
    .join("");
  const procsBlock = top
    ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid ${c.grid}"><div style="display:flex;justify-content:space-between;color:${c.ink3};font-size:11px"><span>进程</span><span>此刻采样</span></div>${top}</div>`
    : "";
  const foot = `<div style="margin-top:8px;padding-top:6px;border-top:1px solid ${c.grid};color:${c.ink3};font-size:10.5px">单击可固定 · 右键单击回到最新 · Esc 清除</div>`;
  return `${head}${rows}${procsBlock}${foot}`;
}

function nearestPointByTs(ts: number): HostHistoryPoint | null {
  let best: HostHistoryPoint | null = null;
  let bd = Infinity;
  for (const p of points.value) {
    const dd = Math.abs(tsOf(String(p.time)) - ts);
    if (dd < bd) { bd = dd; best = p; }
  }
  return best;
}

/** 默认「全部指标」单图悬停浮层：时间 + 采样间隔 + 5 项指标读数（内存已用 / 磁盘读写 / 网络收发分解）+ 进程 Top5 */
function overviewTipHtml(items: unknown): string {
  const arr = (items as Array<{ axisValue?: number; seriesName?: string; value?: [number, number]; color?: string }>) ?? [];
  if (!arr.length) return "";
  const c = palette.value;
  const ts = Number(arr[0].axisValue ?? arr[0].value?.[0] ?? 0);
  const d = new Date(ts);
  const iv = sampleIntervalText();
  const head = `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px"><b style="color:${c.ink};font-size:12.5px">${d.getMonth() + 1}月${d.getDate()}日 ${fmtClock(ts)}</b><span style="color:${c.ink3};font-size:10.5px;white-space:nowrap">${iv}</span></div>`;
  const p = nearestPointByTs(ts);
  const rows = overviewActiveSeries.value.map((s) => {
    const it = arr.find(x => x.seriesName === s.label);
    const raw = it?.value?.[1] ?? (p ? s.read(p) : null);
    const v = raw == null ? null : Number(raw);
    const valText = v == null || !Number.isFinite(v) ? "—" : unitText(v, s.unit);
    const sub = p && s.sub ? s.sub(p) : undefined;
    return tipRowHtml(c[s.colorKey], s.label, valText, sub);
  }).join("");
  const top = tipProcRows(LANE_CATALOG[0])
    .map(({ p: row, text }) => `<div style="display:flex;align-items:center;gap:6px;margin-top:3px">${procIconHtml(row.name)}<span style="flex:1;color:${c.ink2};max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${row.name}</span><b style="color:${c.ink};font-variant-numeric:tabular-nums">${text}</b></div>`)
    .join("");
  const procsBlock = top
    ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid ${c.grid}"><div style="display:flex;justify-content:space-between;color:${c.ink3};font-size:11px"><span>进程（按 CPU）</span><span>此刻采样</span></div>${top}</div>`
    : "";
  const foot = `<div style="margin-top:8px;padding-top:6px;border-top:1px solid ${c.grid};color:${c.ink3};font-size:10.5px">单击可固定 · 右键单击回到最新 · Esc 清除</div>`;
  return `${head}${rows}${procsBlock}${foot}`;
}

function axisLabelOf(unit: Unit) {
  return (v: number) => (unit === "pct" ? `${Math.round(v)}%` : unit === "mb" ? fmtMb(v) : unit === "temp" ? `${Math.round(v)}°C` : fmtRate(v));
}

/**
 * 历史序列连线口径：
 * - 首个有效读数之前（缺值或 0）一律保持 0，形成从 0 起步的连线；
 * - 一旦有数据，后续缺值或 0 延续上一个有效值（顺延），不回落断线；
 * - 右侧一直顺延到当前时刻（x 轴右缘），x 轴每秒走时也持续延长。
 */
function connectedSeriesData(
  read: (p: HostHistoryPoint) => number | null | undefined,
  start: number,
  end: number,
): [number, number][] {
  const pts = points.value
    .map(p => ({ t: tsOf(String(p.time)), v: num(read(p)) }))
    .filter(d => Number.isFinite(d.t) && d.t >= start && d.t <= end)
    .sort((a, b) => a.t - b.t);
  const out: [number, number][] = [[start, 0]];
  let started = false;
  let last = 0;
  for (const p of pts) {
    const v = p.v;
    if (!started) {
      if (v == null || v === 0) {
        out.push([p.t, 0]);
      } else {
        started = true;
        last = v;
        out.push([p.t, v]);
      }
    } else if (v == null || v === 0) {
      out.push([p.t, last]);
    } else {
      last = v;
      out.push([p.t, v]);
    }
  }
  out.push([end, last]);
  // 同秒重复点合并（保留后写入的值），避免 ECharts 时间轴出现重复 x
  const merged: [number, number][] = [];
  for (const item of out) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev[0] - item[0]) < 1) merged[merged.length - 1] = item;
    else merged.push(item);
  }
  return merged;
}

function laneOption(def: LaneDef): Record<string, unknown> {
  const c = palette.value;
  const now = clockNow.value;
  const start = now - rangeMs.value;
  const isPct = def.unit === "pct";
  const color = c[def.colorKey];
  const isAll = def.key === OVERVIEW_KEY;
  const gridRight = isAll ? 82 : 56;
  // 平滑只用 smooth 数值；不要传 smoothMonotone:'x'（它把每个点控制点 y 压平，曲线会变成阶梯折线）
  let series: Array<Record<string, unknown>> = [];
  let yAxis: Array<Record<string, unknown>> = [];
  if (isAll) {
    // 默认「全部指标」同图：CPU/内存/GPU 走左轴 0~100%，磁盘/网络速率同走右轴（fmtRate）
    const active = overviewActiveSeries.value;
    series = active.map((s) => {
      const sc = c[s.colorKey];
      return {
        name: s.label, type: "line", smooth: 0.5, symbol: "circle", symbolSize: 5,
        data: connectedSeriesData(s.read, start, now), showSymbol: false, connectNulls: true,
        yAxisIndex: s.axis,
        lineStyle: { color: sc, width: 1.5 }, itemStyle: { color: sc },
        areaStyle: { color: sc, opacity: 0.12 },
      };
    });
    yAxis = [{
      type: "value", min: 0, max: 100, splitNumber: 4,
      axisLabel: { color: c.ink3, fontSize: 11, formatter: (v: number) => `${Math.round(v)}%` },
      splitLine: { lineStyle: { color: c.grid, type: [4, 4] } },
    }];
    if (active.some(s => s.axis === 1)) {
      yAxis.push({
        type: "value", position: "right", splitNumber: 4, alignTicks: true,
        axisLabel: { color: c.ink3, fontSize: 11, formatter: (v: number) => fmtRate(v) },
        splitLine: { show: false },
      });
    }
  } else {
    const readData = connectedSeriesData(def.read, start, now);
    series = [{
      name: def.label, type: "line", smooth: 0.5, symbol: "circle", symbolSize: 5, data: readData, showSymbol: false, connectNulls: true,
      lineStyle: { color, width: 1.5 }, itemStyle: { color },
      areaStyle: { color, opacity: 0.12 },
    }];
    yAxis = [{
      type: "value", min: isPct ? 0 : undefined, max: isPct ? 100 : undefined, splitNumber: 4,
      axisLabel: { color: c.ink3, fontSize: 11, formatter: axisLabelOf(def.unit) },
      splitLine: { lineStyle: { color: c.grid, type: [4, 4] } },
    }];
    if (secVisible(def) && def.secondary) {
      const sec = def.secondary;
      const secColor = c[sec.colorKey];
      const secData = connectedSeriesData(sec.read, start, now);
      series.push({
        name: sec.label, type: "line", smooth: 0.5, symbol: "circle", symbolSize: 5, yAxisIndex: 1, data: secData, showSymbol: false, connectNulls: true,
        lineStyle: { color: secColor, width: 1.5 }, itemStyle: { color: secColor },
      });
      yAxis.push({
        type: "value", position: "right", splitNumber: 4, alignTicks: true,
        axisLabel: { color: secColor, fontSize: 11, formatter: axisLabelOf(sec.unit) },
        splitLine: { show: false },
      });
    }
  }
  return {
    animation: false,
    backgroundColor: "transparent",
    grid: { left: 56, right: gridRight, top: 10, bottom: 58 },
    tooltip: {
      trigger: "axis",
      confine: true,
      axisPointer: { type: "line", lineStyle: { color: c.ink3, type: [4, 4] } },
      backgroundColor: c.layer,
      borderColor: c.grid,
      borderWidth: 1,
      padding: [8, 10],
      extraCssText: "border-radius:8px;box-shadow:0 6px 20px rgb(0 0 0 / .12);",
      formatter: (items: unknown) => (isAll ? overviewTipHtml(items) : tipHtml(items, def)),
    },
    xAxis: {
      type: "time",
      min: clockNow.value - rangeMs.value,
      max: clockNow.value,
      axisLine: { lineStyle: { color: c.grid } },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { color: c.ink3, fontSize: 11, hideOverlap: true, formatter: (v: number) => { const d = new Date(v); const p = (n: number) => String(n).padStart(2, "0"); return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; } },
    },
    yAxis,
    dataZoom: [
      { type: "inside", filterMode: "none", moveOnMouseMove: false, zoomOnMouseWheel: true },
      {
        type: "slider", height: 22, bottom: 4, left: 104, right: isAll ? 82 : 62,
        borderColor: "transparent", backgroundColor: "transparent",
        fillerColor: "rgba(10,139,189,.10)", handleStyle: { color: c.cpu, borderColor: c.cpu },
        dataBackground: { lineStyle: { color: c.grid, width: 1 }, areaStyle: { color: "rgba(10,139,189,.10)" } },
        selectedDataBackground: { lineStyle: { color: c.cpu, width: 1 }, areaStyle: { color: "rgba(10,139,189,.16)" } },
        moveHandleSize: 0, showDetail: false, brushSelect: false,
      },
    ],
    series,
  };
}

function drawAll(): void {
  const active = activeLaneDefs.value;
  const activeKeys = new Set<string>(active.map(d => d.key));
  // 切换「全部指标 ↔ 指标轨道」后清理已卸载图表的实例/观察器，避免陈旧 canvas 与时刻更新冲突
  for (const [k, c] of [...charts]) {
    if (activeKeys.has(k)) continue;
    const ro = chartObs.get(k);
    if (ro) ro.disconnect();
    if (c && !c.isDisposed()) c.dispose();
    charts.delete(k); chartEls.delete(k); chartObs.delete(k);
  }
  for (const def of active) {
    ensureChart(def.key);
    const c = charts.get(def.key);
    if (c && !c.isDisposed()) c.setOption(laneOption(def) as echarts.EChartsOption, true);
  }
}
/** x 轴时间窗按秒推进：即使没有历史点也始终显示移动的时间轴；数据点右端顺延到当前时刻，新数据到达时更新 y 轴曲线 */
function tickClockAxis(): void {
  if (liveLocked.value) return;
  clockNow.value = Date.now();
  for (const def of activeLaneDefs.value) {
    const c = charts.get(def.key);
    if (!c || c.isDisposed()) continue;
    const opt = laneOption(def);
    c.setOption({ xAxis: opt.xAxis, series: opt.series } as echarts.EChartsOption);
  }
}
/** 数据推送触发静默补拉（跟随后端推送节奏，不做单纯前端定时刷新；3 秒内合并多次事件） */
function scheduleLiveReload(): void {
  if (demo.value || liveLocked.value || liveReloadTimer) return;
  liveReloadTimer = setTimeout(() => {
    liveReloadTimer = null;
    if (windowMode.value !== "history") return;
    void load(true);
  }, 2500);
}
function resizeAll(): void { for (const c of charts.values()) if (!c.isDisposed()) c.resize(); }

/* ---------- 进程区（最新的进程） ---------- */
interface ProcRow {
  name: string; pid?: number; cpu?: number | null; memMb?: number | null; diskKb?: number | null;
  netKb?: number | null; gpu?: number | null; power?: string; instances?: number; desc?: string; threads?: number;
}
const procs = ref<ProcRow[]>([]);
const procMode = ref<"now" | "range">("now");
const procKeyword = ref("");
const procsLoading = ref(false);
const procsError = ref("");
/** 单元格热度阈值：与进程页共用 localStorage("argus:process-heat") 的配置 */
const heat = ref<HeatConfig>(loadHeat());

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function mapProc(r: Record<string, unknown>): ProcRow {
  const descRaw = typeof r.description === "string" && r.description.trim()
    ? r.description.trim()
    : (typeof r.user === "string" && r.user.trim() ? r.user.trim() : undefined);
  // 后端 ProcessRowVO 的字段：cpu / memory(MB) / ioReadBytes / ioWriteBytes / networkRxKb / networkTxKb / gpuPercent / threads；
  // 兼容 Agent 通道与旧字段名（cpuPercent / memoryMb / netRxKb …），避免表内数据列大面积缺失。
  const memDirect = num(r.memMb ?? r.memoryMb ?? r.workingSetMb ?? r.memory);
  const memBytes = num(r.memoryBytes);
  const memMb = memDirect != null ? memDirect : (memBytes != null && memBytes > 0 ? memBytes / 1048576 : null);
  const netRx = num(r.networkRxKb ?? r.netRxKb ?? r.netRxKbs ?? r.netKb);
  const netTx = num(r.networkTxKb ?? r.netTxKb ?? r.netTxKbs);
  const netKb = netRx == null && netTx == null ? null : toNum(netRx) + toNum(netTx);
  const powerRaw = r.powerUsage ?? r.power ?? r.powerLevel;
  const threads = num(r.threads ?? r.threadCount);
  return {
    name: String(r.name ?? r.processName ?? "—"),
    pid: Number(r.pid ?? 0) || undefined,
    cpu: num(r.cpuPercent ?? r.cpuUsage ?? r.cpu),
    memMb: memMb == null ? undefined : memMb,
    diskKb: num(r.diskReadKbs ?? r.diskKb ?? r.ioReadKb),
    netKb,
    gpu: num(r.gpuPercent ?? r.gpuPercentage),
    instances: Number(r.instances ?? 0) || undefined,
    power: typeof powerRaw === "string" && powerRaw.trim() ? powerRaw.trim() : undefined,
    desc: descRaw,
    threads: threads == null ? undefined : threads,
  };
}

/* ---- 真实进程累计 I/O → 磁盘读写速率（与进程页同一算法：两次采样差值） ---- */
let procPrevSample = new Map<number, { read: number; write: number; at: number }>();
let procRateProbeScheduled = false;

/* ---- 演示进程（与后端 ProcessInfo 字段同形；仅 demo=1 使用） ---- */
interface DemoProcDef {
  name: string; pid: number; desc?: string; instances?: number; cpu: number; memMb: number;
  diskKb?: number; netKb?: number; gpu?: number; power?: string;
  kids?: Array<{ name: string; pid: number; cpu: number; memMb: number }>;
}
const DEMO_PROCS: DemoProcDef[] = [
  { name: "chrome.exe", pid: 4212, desc: "Google LLC", instances: 17, cpu: 17, memMb: 461.9, diskKb: 8, netKb: 0.4, gpu: 4, power: "高", kids: [
    { name: "chrome.exe", pid: 5236, cpu: 6.2, memMb: 142 }, { name: "chrome.exe", pid: 6188, cpu: 4.4, memMb: 98 },
  ] },
  { name: "QwenWorkCN.exe", pid: 1684, desc: "DingTalk", instances: 13, cpu: 13, memMb: 2867, diskKb: 3788, netKb: 4300, gpu: 2, power: "高", kids: [
    { name: "QwenWorkCN.exe", pid: 9032, cpu: 5.1, memMb: 648 },
  ] },
  { name: "java.exe", pid: 9548, desc: "OpenJDK Platform binary", instances: 2, cpu: 9.4, memMb: 612, diskKb: 120, netKb: 120, gpu: 0, power: "中" },
  { name: "node.exe", pid: 19044, desc: "Node.js", instances: 3, cpu: 3.7, memMb: 3420, diskKb: 64, netKb: 210, gpu: 0, power: "中", kids: [
    { name: "node.exe", pid: 20012, cpu: 1.8, memMb: 1120 }, { name: "node.exe", pid: 20188, cpu: 0.9, memMb: 862 },
  ] },
  { name: "msedge.exe", pid: 7208, desc: "Microsoft Corporation", instances: 6, cpu: 6.4, memMb: 1180, diskKb: 12, netKb: 880, gpu: 0, power: "中" },
  { name: "svchost.exe", pid: 1928, desc: "Microsoft Corporation", instances: 81, cpu: 4.7, memMb: 910.3, diskKb: 0, netKb: 2, gpu: 0, power: "低" },
  { name: "magpie-bun.exe", pid: 26476, desc: "OpenChamber", instances: 2, cpu: 3.0, memMb: 3456, diskKb: 0, netKb: 36, gpu: 0, power: "中" },
  { name: "SearchIndexer.exe", pid: 2312, desc: "Microsoft Corporation", cpu: 2.0, memMb: 143.6, diskKb: 4, netKb: 0, gpu: 0, power: "低" },
  { name: "Everything.exe", pid: 5120, desc: "voidtools", instances: 2, cpu: 1.8, memMb: 518.3, diskKb: 6860, netKb: 0, gpu: 0, power: "低" },
  { name: "dwm.exe", pid: 1180, desc: "Microsoft Corporation", instances: 2, cpu: 1.6, memMb: 328.8, diskKb: 0, netKb: 0, gpu: 15, power: "高" },
  { name: "System", pid: 4, desc: "NT Kernel & System", cpu: 1.5, memMb: 0.4, diskKb: 2, netKb: 0.8, gpu: 0, power: "低" },
  { name: "OpenChamber.exe", pid: 20488, desc: "OpenChamber", instances: 7, cpu: 1.4, memMb: 920.5, diskKb: 2, netKb: 410, gpu: 0, power: "低" },
  { name: "explorer.exe", pid: 3720, desc: "Microsoft Corporation", instances: 3, cpu: 1.0, memMb: 96.4, diskKb: 4, netKb: 1, gpu: 0.6, power: "低" },
  { name: "powershell.exe", pid: 17332, desc: "Microsoft Corporation", instances: 4, cpu: 0.9, memMb: 82.1, diskKb: 0, netKb: 0, gpu: 0, power: "低" },
  { name: "WXWorkWeb.exe", pid: 8840, desc: "Tencent", instances: 8, cpu: 0.5, memMb: 50.4, diskKb: 0, netKb: 14, gpu: 0, power: "低" },
  { name: "Teams.exe", pid: 6612, desc: "Microsoft Corporation", instances: 5, cpu: 0.4, memMb: 210.7, diskKb: 0, netKb: 40, gpu: 0, power: "低" },
];
function fillDemoProcs(): void {
  procsLoading.value = false; procsError.value = "";
  procs.value = DEMO_PROCS.map(d => ({
    name: d.name, pid: d.pid, cpu: d.cpu, memMb: d.memMb, diskKb: d.diskKb ?? 0, netKb: d.netKb ?? 0,
    gpu: d.gpu ?? 0, power: d.power, instances: d.instances, desc: d.desc,
  }));
}

function applyProcRows(rows: Array<Record<string, unknown>>, scheduleProbe = false): void {
  heat.value = loadHeat();
  const now = Date.now();
  const prev = procPrevSample;
  const nextSample = new Map<number, { read: number; write: number; at: number }>();
  let anyIo = false;
  procs.value = rows.map((r) => {
    const p = mapProc(r);
    if (p.pid) {
      // 只有后端真给了累计 IO 才参与速率换算；通道未提供时保持 null（显示「—」），不写成 0
      const readRaw = num(r.ioReadBytes);
      const writeRaw = num(r.ioWriteBytes);
      const hasIo = readRaw != null || writeRaw != null;
      if (hasIo) anyIo = true;
      const a = prev.get(p.pid);
      if (hasIo && a) {
        const sec = (now - a.at) / 1000;
        if (sec >= 0.4) {
          const read = toNum(readRaw);
          const write = toNum(writeRaw);
          const deltaKb = ((read - a.read) + (write - a.write)) / 1024;
          if (deltaKb >= 0) p.diskKb = Math.round((deltaKb / sec) * 10) / 10;
        }
      }
      if (hasIo) nextSample.set(p.pid, { read: toNum(readRaw), write: toNum(writeRaw), at: now });
    }
    return p;
  });
  procPrevSample = nextSample;
  procsError.value = "";
  // 首次只有累计值：初始化请求成功后补采一次换算出磁盘速率（SSE 推送不额外发请求，后续由推送差值继续更新）
  if (scheduleProbe && anyIo && !prev.size && !procRateProbeScheduled) {
    procRateProbeScheduled = true;
    window.setTimeout(() => { if (!demo.value) void loadProcs(); }, 1600);
  }
}

async function loadProcs(): Promise<void> {
  heat.value = loadHeat();
  if (demo.value) { fillDemoProcs(); return; }
  const hid = props.hostId; if (!hid) return;
  procsLoading.value = true;
  procsError.value = "";
  try {
    const res = await fetchHostProfileSection(hid, "processes", 1, 200, procKeyword.value.trim() || undefined);
    const rows = (Array.isArray(res) ? res : (res?.rows ?? [])) as Array<Record<string, unknown>>;
    applyProcRows(rows, true);
  } catch (e) {
    // 初始化拉取失败/超时不能清空推送已写入的进程表；只有确实没有数据时才展示失败重试
    if (!procs.value.length) {
      procs.value = [];
      procsError.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
      if (!procsRetried) {
        procsRetried = true;
        window.setTimeout(() => { void loadProcs(); }, 3000);
      }
    }
  } finally { procsLoading.value = false; }
}

/* ---- 列显示配置：「列」菜单（此刻 / 区间 各一套，持久化；恢复默认列） ---- */
interface ColDef { prop: string; label: string; kind: "text" | "power"; width: number; align: "left" | "right"; sort: string; defOn: boolean }
const NOW_COLS: ColDef[] = [
  { prop: "cpu", label: "CPU", kind: "text", width: 60, align: "right", sort: "cpu", defOn: true },
  { prop: "mem", label: "内存", kind: "text", width: 80, align: "right", sort: "mem", defOn: true },
  { prop: "disk", label: "磁盘", kind: "text", width: 88, align: "right", sort: "disk", defOn: true },
  { prop: "net", label: "网络", kind: "text", width: 84, align: "right", sort: "net", defOn: true },
  { prop: "gpu", label: "GPU", kind: "text", width: 52, align: "right", sort: "gpu", defOn: true },
  { prop: "power", label: "电源使用情况", kind: "power", width: 100, align: "left", sort: "power", defOn: true },
];
/** 「区间」显示的列（顺序 / 文案与 Argus 列菜单一致；默认勾选同截图） */
const RANGE_COLS: ColDef[] = [
  { prop: "cpuAvg", label: "CPU 平均", kind: "text", width: 78, align: "right", sort: "cpuAvg", defOn: true },
  { prop: "cpuMax", label: "CPU 最高", kind: "text", width: 78, align: "right", sort: "cpuMax", defOn: true },
  { prop: "memMax", label: "内存最高", kind: "text", width: 82, align: "right", sort: "memMax", defOn: true },
  { prop: "diskRW", label: "磁盘读写量", kind: "text", width: 94, align: "right", sort: "diskRW", defOn: true },
  { prop: "diskRead", label: "磁盘读取量", kind: "text", width: 94, align: "right", sort: "diskRead", defOn: false },
  { prop: "diskWrite", label: "磁盘写入量", kind: "text", width: 94, align: "right", sort: "diskWrite", defOn: false },
  { prop: "ioOps", label: "I/O 量", kind: "text", width: 78, align: "right", sort: "ioOps", defOn: false },
  { prop: "netRW", label: "网络收发量", kind: "text", width: 94, align: "right", sort: "netRW", defOn: true },
  { prop: "gpuAvg", label: "GPU 平均", kind: "text", width: 68, align: "right", sort: "gpuAvg", defOn: true },
  { prop: "gpuMemMax", label: "专用 GPU 内存最高", kind: "text", width: 118, align: "right", sort: "gpuMemMax", defOn: false },
  { prop: "power", label: "电源使用情况", kind: "power", width: 98, align: "left", sort: "power", defOn: true },
  { prop: "duration", label: "记录时长", kind: "text", width: 86, align: "right", sort: "duration", defOn: true },
  { prop: "threads", label: "线程", kind: "text", width: 52, align: "right", sort: "threads", defOn: false },
  { prop: "handles", label: "句柄", kind: "text", width: 52, align: "right", sort: "handles", defOn: false },
];
const COL_KEY = "argus:history-cols";
function defaultColVis(): Record<string, Record<string, boolean>> {
  const mk = (cols: ColDef[]) => {
    const o: Record<string, boolean> = { _trend: true };
    for (const c of cols) o[c.prop] = c.defOn;
    return o;
  };
  return { now: mk(NOW_COLS), range: mk(RANGE_COLS) };
}
function loadColVis(): Record<string, Record<string, boolean>> {
  const d = defaultColVis();
  try {
    const raw = localStorage.getItem(COL_KEY);
    const j = raw ? JSON.parse(raw) as Record<string, Record<string, unknown>> : null;
    if (j && typeof j === "object") {
      for (const m of ["now", "range"] as const) {
        const src = j[m];
        if (src && typeof src === "object") {
          for (const k of Object.keys(d[m])) if (typeof src[k] === "boolean") d[m][k] = src[k] as boolean;
        }
      }
    }
  } catch { /* 忽略 */ }
  return d;
}
const colVis = ref<Record<string, Record<string, boolean>>>(loadColVis());
const colMenuOpen = ref(false);
const colMenuPos = ref({ x: 0, y: 0 });
function saveColVis(): void { try { localStorage.setItem(COL_KEY, JSON.stringify(colVis.value)); } catch { /* 忽略 */ } }
function isColOn(prop: string): boolean { return colVis.value[procMode.value]?.[prop] !== false; }
function toggleCol(prop: string): void {
  const m = procMode.value;
  colVis.value = { ...colVis.value, [m]: { ...colVis.value[m], [prop]: !isColOn(prop) } };
  saveColVis();
}
function resetCols(): void {
  const m = procMode.value;
  colVis.value = { ...colVis.value, [m]: { ...defaultColVis()[m] } };
  saveColVis();
}
/* ---- 表头右键菜单（开关默认开启，持久化 localStorage） ---- */
const HEADER_CTX_KEY = "argus:history-header-ctx";
function loadHeaderCtxEnabled(): boolean {
  try { const raw = localStorage.getItem(HEADER_CTX_KEY); return raw == null ? true : raw !== "0"; } catch { return true; }
}
const headerCtxEnabled = ref<boolean>(loadHeaderCtxEnabled());
function toggleHeaderCtx(): void {
  headerCtxEnabled.value = !headerCtxEnabled.value;
  try { localStorage.setItem(HEADER_CTX_KEY, headerCtxEnabled.value ? "1" : "0"); } catch { /* 忽略 */ }
}
const headerMenu = ref<{ visible: boolean; x: number; y: number; idx: number }>({ visible: false, x: 0, y: 0, idx: -1 });
/** 表格列宽模式：「自动宽度」= 清除自定义列宽回默认；「全宽」= 撑满容器（ReTable fill） */
const tableFullWidth = ref(false);
const tableKey = ref(0);
function resetTableWidths(): void {
  try {
    const k = Object.keys(localStorage).find(x => x.includes("re-table:argus-history-processes"));
    if (k) {
      const raw = localStorage.getItem(k);
      const j = raw ? JSON.parse(raw) as Record<string, unknown> : null;
      if (j && typeof j === "object") { j.widths = {}; localStorage.setItem(k, JSON.stringify(j)); }
      else localStorage.removeItem(k);
    }
  } catch { /* 忽略 */ }
  tableKey.value += 1;
}
const headerMenuItems = computed<ReContextMenuItem[]>(() => {
  const idx = headerMenu.value.idx;
  const col = activeCols.value[idx];
  if (!col) return [];
  return [
    { label: "升序排序", command: "hdr:asc", icon: "SortUp" },
    { label: "降序排序", command: "hdr:desc", icon: "SortDown" },
    { label: `隐藏“${col.label}”列`, command: "hdr:hide", disabled: col.kind === "name", icon: "Hide" },
    { label: "自动调整此列宽度", command: "hdr:autofit", disabled: true, icon: "Switch" },
    { separator: true },
    { label: "选择列...", command: "hdr:select", icon: "Operation" },
    { label: "自动宽度", command: "hdr:auto-width", checked: !tableFullWidth.value },
    { label: "全宽", command: "hdr:full-width", checked: tableFullWidth.value },
    { separator: true },
    { label: "恢复默认列", command: "hdr:reset", icon: "RefreshLeft" },
  ];
});
function onHeaderMenuSelect(command: string): void {
  const idx = headerMenu.value.idx;
  const pos = { x: headerMenu.value.x, y: headerMenu.value.y };
  headerMenu.value = { ...headerMenu.value, visible: false };
  const col = activeCols.value[idx];
  if (!col) return;
  if (command === "hdr:asc") { sortKey.value = col.sort; sortDesc.value = false; return; }
  if (command === "hdr:desc") { sortKey.value = col.sort; sortDesc.value = true; return; }
  if (command === "hdr:hide") {
    if (col.kind === "name") return;
    toggleCol(col.prop === "trend" ? "_trend" : col.prop);
    return;
  }
  if (command === "hdr:select") { colMenuPos.value = pos; colMenuOpen.value = true; return; }
  if (command === "hdr:auto-width") { tableFullWidth.value = false; resetTableWidths(); return; }
  if (command === "hdr:full-width") { tableFullWidth.value = true; resetTableWidths(); return; }
  if (command === "hdr:reset") { resetCols(); tableFullWidth.value = false; return; }
}
/** 「列」菜单：复用 @repo/ui 的 ReContextMenu（带勾选列，锚定在按钮下方） */
function toggleColMenu(e: MouseEvent): void {
  if (colMenuOpen.value) { colMenuOpen.value = false; return; }
  const rect = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect();
  if (rect) colMenuPos.value = { x: Math.min(rect.left, Math.max(8, window.innerWidth - 230)), y: rect.bottom + 4 };
  colMenuOpen.value = true;
}
const colMenuItems = computed<ReContextMenuItem[]>(() => {
  const defs = procMode.value === "range" ? RANGE_COLS : NOW_COLS;
  const items: ReContextMenuItem[] = defs.map(c => ({
    label: c.label, command: `col:${c.prop}`, checked: isColOn(c.prop),
  }));
  items.push({ separator: true });
  items.push({ label: "趋势迷你曲线", command: "col:_trend", checked: isColOn("_trend") });
  items.push({ separator: true });
  items.push({ label: "表头右键菜单", command: "col:__hdrctx", checked: headerCtxEnabled.value });
  items.push({ separator: true });
  items.push({ label: "恢复默认列", command: "col:__reset" });
  return items;
});
function onColMenuSelect(command: string): void {
  colMenuOpen.value = false;
  if (command === "col:__reset") { resetCols(); return; }
  if (command === "col:__hdrctx") { toggleHeaderCtx(); return; }
  if (command.startsWith("col:")) toggleCol(command.slice(4));
}

/* ---- 排序：所有表头可点击 ---- */
const sortKey = ref<string>("cpu");
const sortDesc = ref(true);
const POWER_RANK: Record<string, number> = { "低": 1, "中": 2, "高": 3, "非常高": 4 };
function toggleSort(key: string): void {
  if (sortKey.value === key) sortDesc.value = !sortDesc.value;
  else { sortKey.value = key; sortDesc.value = key !== "name"; }
}
function cmpVal(a: number | string | null, b: number | string | null, dir: number): number {
  if (typeof a === "string" || typeof b === "string") return String(a ?? "").localeCompare(String(b ?? "")) * dir;
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return (Number(a) - Number(b)) * dir;
}
function nowSortOf(p: ProcRow, key: string): number | string | null {
  if (key === "name") return p.name.toLowerCase();
  if (key === "power") return POWER_RANK[p.power ?? ""] ?? null;
  const field: Record<string, keyof ProcRow> = { cpu: "cpu", mem: "memMb", disk: "diskKb", net: "netKb", gpu: "gpu" };
  const f = field[key];
  if (!f) return null;
  const v = p[f];
  return v == null ? null : Number(v);
}
const shownProcs = computed(() => {
  const kw = procKeyword.value.trim().toLowerCase();
  let base = procs.value;
  if (windowMode.value === "observe") {
    const pid = observePid.value;
    base = pid ? base.filter(p => p.pid === pid) : [];
  }
  const list = base.filter(p => !kw || p.name.toLowerCase().includes(kw) || (p.desc ?? "").toLowerCase().includes(kw));
  const k = sortKey.value;
  const dir = sortDesc.value ? -1 : 1;
  return [...list].sort((a, b) => cmpVal(nowSortOf(a, k), nowSortOf(b, k), dir)).slice(0, 120);
});

/* ---- 区间聚合行（demo 有采样；真实后端只提供此刻快照，区间为空态） ---- */
interface RangeRow {
  name: string; pid?: number; desc?: string; instances?: number; power?: string;
  cpuAvg: number | null; cpuMax: number | null; memMaxMb: number | null;
  diskRW: number | null; diskRead: number | null; diskWrite: number | null; ioOps: number | null;
  netRW: number | null; gpuAvg: number | null; gpuMemMax: number | null;
  duration: number | null; threads: number | null; handles: number | null;
  trend: number[];
}
function fmtBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "—";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}
function fmtDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return "—";
  const s = Math.max(0, Math.round(sec));
  if (s >= 3600) return `${Math.floor(s / 3600)} 小时 ${Math.floor((s % 3600) / 60)} 分`;
  if (s >= 60) return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
  return `${s} 秒`;
}
function buildDemoRange(src: DemoProcDef[] = DEMO_PROCS): RangeRow[] {
  const iv = selectedInterval.value;
  const winSec = Math.max(5, Math.round((iv ? iv.end - iv.start : rangeMs.value) / 1000));
  const seedOff = iv ? Math.abs(Math.floor((iv.start + iv.end) / 1000)) % 997 : 0;
  return src.map((d, i) => {
    const r = (s: number) => seeded(i * 31 + s + seedOff * 0.17);
    const baseCpu = d.cpu ?? 0;
    const cpuAvg = round1(baseCpu * (0.72 + r(1) * 0.25));
    const cpuMax = round1(baseCpu * (1.12 + r(2) * 0.5));
    const memMaxMb = Math.round((d.memMb ?? 0) * (1.03 + r(3) * 0.08) * 10) / 10;
    const duration = Math.min(winSec, 60 + Math.round(r(4) * winSec));
    const perSecRead = (d.diskKb ?? 0) * 1024;
    const diskRead = Math.round(perSecRead * (0.25 + r(5) * 0.6) * duration);
    const diskWrite = Math.round(perSecRead * (0.12 + r(6) * 0.35) * duration * 0.45);
    const netRW = Math.round((d.netKb ?? 0) * (0.3 + r(7) * 0.5) * duration * 1024);
    const gpuAvg = round1((d.gpu ?? 0) * (0.78 + r(8) * 0.35));
    const gpuMemMax = (d.gpu ?? 0) > 0 ? Math.round((64 + r(9) * 460) * 10) / 10 : 0;
    const ioOps = Math.max(0, Math.round(((d.diskKb ?? 0) + (d.netKb ?? 0)) * duration / (18 + r(10) * 60)));
    const threads = 4 + Math.round(r(11) * 64);
    const handles = 40 + Math.round(r(12) * 760);
    const trend = [0.55, 0.72, 0.6, 0.95, 0.78, 1.0, 0.7].map(s => round1(Math.max(0, cpuAvg * s)));
    return {
      name: d.name, pid: d.pid, desc: d.desc, instances: d.instances, power: d.power,
      cpuAvg, cpuMax, memMaxMb, diskRW: diskRead + diskWrite, diskRead, diskWrite, ioOps,
      netRW, gpuAvg, gpuMemMax, duration, threads, handles, trend,
    };
  });
}
const rangeRows = computed<RangeRow[]>(() => {
  if (!demo.value) return [];
  if (windowMode.value === "observe") {
    const t = observeTarget.value;
    const def = t ? DEMO_PROCS.find(d => d.pid === t.pid) : null;
    if (!def) return [];
    const kids: DemoProcDef[] = (def.kids ?? []).map(k => ({ name: k.name, pid: k.pid, desc: def.desc, instances: 1, cpu: k.cpu, memMb: k.memMb, diskKb: 0, netKb: 0, gpu: 0, power: "低" }));
    return buildDemoRange([def, ...kids]);
  }
  return buildDemoRange();
});
function rangeSortOf(r: RangeRow, key: string): number | string | null {
  if (key === "name") return r.name.toLowerCase();
  if (key === "power") return POWER_RANK[r.power ?? ""] ?? null;
  if (key === "trend") return r.cpuAvg;
  const v = (r as unknown as Record<string, unknown>)[key];
  return v == null ? null : Number(v);
}
const shownRange = computed<RangeRow[]>(() => {
  const kw = procKeyword.value.trim().toLowerCase();
  const list = rangeRows.value.filter(r => !kw || r.name.toLowerCase().includes(kw) || (r.desc ?? "").toLowerCase().includes(kw));
  const k = sortKey.value;
  const dir = sortDesc.value ? -1 : 1;
  return [...list].sort((a, b) => cmpVal(rangeSortOf(a, k), rangeSortOf(b, k), dir)).slice(0, 120);
});
const PROC_MODE_OPTIONS: Array<{ label: string; value: "now" | "range" }> = [
  { label: "此刻", value: "now" },
  { label: "区间", value: "range" },
];
function onProcModeChange(v: string | number | boolean): void {
  setProcMode(v === "range" ? "range" : "now");
}
function setProcMode(m: "now" | "range"): void {
  if (m === "now") {
    if (procMode.value === "now") return;
    returnToLatest();
    return;
  }
  if (procMode.value === "range") return;
  procMode.value = "range";
  colMenuOpen.value = false;
  sortKey.value = "cpuAvg";
  sortDesc.value = true;
  // 区间模式锁定实时（冻结时间轴），切回此刻恢复实时走时
  lockLive();
}

/** 渲染行：父行 + （展开时）子进程 / 加载 / 空 / 失败提示行 */
interface ViewRow { key: string; row: ProcRow; depth: number; note?: boolean; error?: boolean }
const viewRows = computed<ViewRow[]>(() => {
  const out: ViewRow[] = [];
  for (const p of shownProcs.value) {
    const key = `${p.name}-${p.pid ?? out.length}`;
    out.push({ key, row: p, depth: 0 });
    if (!p.pid || !expandedPids.value.has(p.pid)) continue;
    if (childLoading.value.has(p.pid)) { out.push({ key: key + "-loading", row: { name: "正在读取子进程…" }, depth: 1, note: true }); continue; }
    const err = childErrors.value.get(p.pid);
    if (err) { out.push({ key: key + "-err", row: { name: `子进程读取失败：${err}` }, depth: 1, note: true, error: true }); continue; }
    const kids = childRows.value.get(p.pid) ?? [];
    if (!kids.length) { out.push({ key: key + "-empty", row: { name: "该进程没有子进程" }, depth: 1, note: true }); continue; }
    kids.forEach((k, i) => out.push({ key: `${key}-c-${k.pid ?? i}`, row: k, depth: 1 }));
  }
  return out;
});

/** 每行 sparkline（趋势列）：用该进程 CPU 的当前值画一段趋势，紫色折线 + 面积填充 */
/** 用 Catmull-Rom→三次贝塞尔把折线点转成平滑曲线路径 */
function smoothSvgPath(pts: Array<[number, number]>): string {
  if (!pts.length) return "";
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}
function sparkCurve(cpu?: number | null): Array<[number, number]> {
  const v = cpu == null ? 0 : Math.max(2, Math.min(100, cpu));
  const amp = 3 + Math.min(7, v / 8);
  const seq = [0.4, 0.7, 0.5, 1.0, 0.6, 0.85, 0.55, 0.7];
  return seq.map((s, i) => [Math.round((i / (seq.length - 1)) * 56), Math.round(15 - s * amp)]);
}
function sparkPoints(cpu?: number | null): string {
  return smoothSvgPath(sparkCurve(cpu));
}
function sparkArea(cpu?: number | null): string {
  return `${sparkPoints(cpu)} L 56 18 L 0 18 Z`;
}

/* ---------- ReTable（与进程页同一官方表格组件）：列 schema / 行模型 / 热度 ---------- */
interface ReCol {
  prop: string;
  kind: "name" | "trend" | "text" | "power";
  label: string;
  sort: string;
  width?: number;
  minWidth?: number;
  align: "left" | "right";
}
/** 当前模式可见列（名称固定第一列；趋势列由「趋势迷你曲线」开关控制；其余读列菜单) */
const activeCols = computed<ReCol[]>(() => {
  const mode = procMode.value;
  const defs = mode === "now" ? NOW_COLS : RANGE_COLS;
  const out: ReCol[] = [{ prop: "name", kind: "name", label: "名称", sort: "name", minWidth: mode === "now" ? 280 : 220, align: "left" }];
  if (isColOn("_trend")) out.push({ prop: "trend", kind: "trend", label: "趋势", sort: mode === "now" ? "cpu" : "cpuAvg", width: 72, align: "left" });
  for (const c of defs) {
    if (!isColOn(c.prop)) continue;
    out.push({ prop: c.prop, kind: c.kind, label: c.label, sort: c.sort, width: c.width, align: c.align });
  }
  return out;
});
const reColumns = computed<ReTableColumn[]>(() => activeCols.value.map(c => ({
  prop: c.prop,
  label: c.label,
  width: c.width,
  minWidth: c.minWidth ?? c.width,
  align: c.align,
  slot: `col-${c.prop}`,
  headerSlot: `hdr-${c.prop}`,
  showOverflowTooltip: false,
  resizable: true,
})) as ReTableColumn[]);

interface ReProcRow extends Record<string, unknown> {
  id: string;
  kind: "proc" | "note";
  depth: number;
  error?: boolean;
  expandable: boolean;
  row: ProcRow;
  power?: string;
  texts: Record<string, string>;
  sparkPoints: string;
  sparkArea: string;
  heat: Record<string, Record<string, string> | undefined>;
}
function trendLine(vals: number[]): string {
  const v = vals.length ? vals : [0];
  const max = Math.max(1, ...v);
  const n = v.length;
  const pts: Array<[number, number]> = v.map((x, i) => [Math.round((i / Math.max(1, n - 1)) * 56), Math.round(16 - (x / max) * 12)]);
  return smoothSvgPath(pts);
}
function trendAreaLine(vals: number[]): string { return `${trendLine(vals)} L 56 18 L 0 18 Z`; }

const nowRows = computed<ReProcRow[]>(() => viewRows.value.map((r) => {
  const p = r.row; const note = !!r.note;
  return {
    id: r.key,
    kind: note ? "note" : "proc",
    depth: r.depth,
    error: r.error,
    expandable: !note && r.depth === 0 && !!p.pid,
    row: p,
    power: p.power,
    texts: {
      cpu: p.cpu == null ? "—" : fmt1(p.cpu),
      mem: p.memMb == null ? "—" : fmtMb(p.memMb),
      disk: p.diskKb == null ? "—" : fmtRate(p.diskKb),
      net: p.netKb == null ? "—" : fmtRate(p.netKb),
      gpu: p.gpu == null ? "—" : fmt1(p.gpu),
      power: p.power ?? "—",
    },
    sparkPoints: sparkPoints(p.cpu),
    sparkArea: sparkArea(p.cpu),
    heat: {
      cpu: cpuHeatStyle(heat.value, p.cpu),
      mem: memHeatStyle(heat.value, p.memMb),
    },
  };
}));
const rangeTableRows = computed<ReProcRow[]>(() => shownRange.value.map((r, i) => ({
  id: `range-${r.name}-${r.pid ?? i}`,
  kind: "proc",
  depth: 0,
  expandable: false,
  row: {
    name: r.name, pid: r.pid, desc: r.desc, instances: r.instances, power: r.power,
    cpu: r.cpuAvg, memMb: r.memMaxMb, threads: r.threads ?? undefined,
  },
  power: r.power,
  texts: {
    cpuAvg: r.cpuAvg == null ? "—" : `${fmt1(r.cpuAvg)}%`,
    cpuMax: r.cpuMax == null ? "—" : `${fmt1(r.cpuMax)}%`,
    memMax: r.memMaxMb == null ? "—" : fmtMb(r.memMaxMb),
    diskRW: fmtBytes(r.diskRW),
    diskRead: fmtBytes(r.diskRead),
    diskWrite: fmtBytes(r.diskWrite),
    ioOps: r.ioOps == null ? "—" : `${r.ioOps} 次`,
    netRW: fmtBytes(r.netRW),
    gpuAvg: r.gpuAvg == null ? "—" : `${fmt1(r.gpuAvg)}%`,
    gpuMemMax: r.gpuMemMax == null ? "—" : fmtMb(r.gpuMemMax),
    power: r.power ?? "—",
    duration: fmtDuration(r.duration),
    threads: r.threads == null ? "—" : String(r.threads),
    handles: r.handles == null ? "—" : String(r.handles),
  },
  sparkPoints: trendLine(r.trend),
  sparkArea: trendAreaLine(r.trend),
  heat: {
    cpuAvg: cpuHeatStyle(heat.value, r.cpuAvg),
    cpuMax: cpuHeatStyle(heat.value, r.cpuMax),
    memMax: memHeatStyle(heat.value, r.memMaxMb),
  },
})));
const tableRows = computed<ReProcRow[]>(() => (procMode.value === "range" ? rangeTableRows.value : nowRows.value));
const reData = computed<Array<Record<string, unknown>>>(() => tableRows.value as unknown as Array<Record<string, unknown>>);
const reRowMap = computed(() => new Map(tableRows.value.map(r => [r.id, r] as const)));

function cellText(row: ReProcRow, prop: string): string { return row.texts[prop] ?? ""; }
function powerToneClass(power?: string): string {
  return power === "非常高" ? "is-vhigh" : power === "高" ? "is-high" : power === "中" ? "is-mid" : power === "低" ? "is-low" : "is-none";
}
function isColSorted(col: ReCol): boolean { return sortKey.value === col.sort; }

/** 表头点击排序（与进程页同一做法：ReTable 表头列 → 列定义 → 切换排序） */
function onReTableClick(e: MouseEvent): void {
  const t = e.target as HTMLElement | null;
  if (!t || t.closest(".ah-expand")) return;
  const th = t.closest(".vxe-header--column") as HTMLElement | null;
  if (!th) return;
  const wrap = t.closest(".ah-ptable");
  if (!wrap) return;
  const idx = Array.from(wrap.querySelectorAll(".vxe-header--column")).indexOf(th);
  const col = activeCols.value[idx];
  if (col) toggleSort(col.sort);
}
/** 行右键：按 rowid 反查进程行；表头右键：打开列菜单（开关默认开启） */
function onReTableCtx(e: MouseEvent): void {
  const t = e.target as HTMLElement | null;
  if (!t) return;
  const th = t.closest(".vxe-header--column") as HTMLElement | null;
  if (th) {
    if (!headerCtxEnabled.value) return;
    const wrap = t.closest(".ah-ptable");
    if (!wrap) return;
    e.preventDefault();
    const idx = Array.from(wrap.querySelectorAll(".vxe-header--column")).indexOf(th);
    if (!activeCols.value[idx]) return;
    headerMenu.value = { visible: true, x: e.clientX, y: e.clientY, idx };
    return;
  }
  const tr = t.closest(".vxe-body--row") as HTMLElement | null;
  if (!tr) return;
  const rec = reRowMap.value.get(tr.getAttribute("rowid") || "");
  if (!rec || rec.kind !== "proc") return;
  e.preventDefault();
  openProcMenu(e, rec.row);
}

/* ---------- 演示：进程观察（demo=1 时填充观察对象与实例，真实模式保持空态） ---------- */
const DEMO_OBSERVATIONS = [
  {
    id: "demo:magpie-bun.exe", name: "magpie-bun.exe", path: "D:\\tools\\magpie\\magpie-bun.exe", running: true,
    metrics: { workingSetMb: 3456, commitMb: 3512, cpu: 3.0, gpu: 0, diskKb: 0, netKb: 36 },
    instances: [
      { pid: 26476, startedAt: "12月19日 09:12", lastAt: "12月19日 12:33", durationSec: 12060, points: 2412 },
      { pid: 21844, startedAt: "12月18日 16:40", lastAt: "12月19日 08:05", durationSec: 55500, points: 11100 },
    ],
  },
  {
    id: "demo:node.exe", name: "node.exe", path: "C:\\Program Files\\nodejs\\node.exe", running: true,
    metrics: { workingSetMb: 3420, commitMb: 3600, cpu: 3.7, gpu: 0, diskKb: 64, netKb: 210 },
    instances: [
      { pid: 19044, startedAt: "12月19日 08:50", lastAt: "12月19日 12:33", durationSec: 13380, points: 2676 },
    ],
  },
];
const observeObservations = computed(() => (demo.value ? DEMO_OBSERVATIONS : []));

/* ---------- 进程观察：复用同一套历史 UI，仅过滤到观察对象 PID 及其子进程 ---------- */
type DemoObservation = (typeof DEMO_OBSERVATIONS)[number];
interface ObserveOption { id: string; name: string; pid: number; path?: string; obs: DemoObservation }
const observeOptions = computed<ObserveOption[]>(() => observeObservations.value
  .map(o => ({ id: o.id, name: o.name, path: o.path, pid: Number(o.instances?.[0]?.pid ?? 0), obs: o }))
  .filter(o => o.pid > 0));
const observePid = ref<number | null>(null);
const observeTarget = computed<ObserveOption | null>(() => observeOptions.value.find(o => o.pid === observePid.value) ?? observeOptions.value[0] ?? null);
watch(observeOptions, (opts) => {
  if (!opts.some(o => o.pid === observePid.value)) observePid.value = opts[0]?.pid ?? null;
}, { immediate: true });

/** 演示：按观察对象的指标生成与整机历史同形的采样序列（真实后端暂无进程级历史） */
function buildObservePoints(o: ObserveOption, key: RangeKey): HostHistoryPoint[] {
  const conf: Record<RangeKey, { span: number; step: number }> = {
    "5m": { span: 300, step: 5 },
    "1h": { span: 3600, step: 60 },
    "6h": { span: 21600, step: 300 },
    "24h": { span: 86400, step: 900 },
  };
  const { span, step } = conf[key];
  const n = Math.floor(span / step) + 1;
  const nowSec = Math.floor(Date.now() / 1000);
  const m = o.obs.metrics ?? {};
  const baseCpu = Number(m.cpu ?? 0), baseMem = Number(m.workingSetMb ?? 0);
  const baseDisk = Number(m.diskKb ?? 0), baseNet = Number(m.netKb ?? 0), baseGpu = Number(m.gpu ?? 0);
  const out: HostHistoryPoint[] = [];
  for (let idx = 0; idx < n; idx++) {
    const t = nowSec - (n - 1 - idx) * step;
    const w = (s: number, amp: number) => 1 - amp / 2 + seeded(idx * 13 + s * 3.7) * amp;
    out.push({
      time: isoLocal(new Date(t * 1000)),
      cpuPercent: round1(Math.max(0, baseCpu * w(1, 0.36))),
      memPercent: null,
      memUsedMb: round1(baseMem * w(2, 0.06)),
      diskPercent: null,
      diskReadKbs: round1(baseDisk * w(3, 0.4)),
      diskWriteKbs: round1(baseDisk * 0.35 * w(4, 0.5)),
      netRxKb: round1(baseNet * w(5, 0.5)),
      netTxKb: round1(baseNet * 0.55 * w(6, 0.5)),
      processCount: null,
      threadCount: null,
      gpuPercent: round1(baseGpu * w(7, 0.4)),
      cpuTempC: null,
      cpuMax: null, memMax: null, diskMax: null,
    });
  }
  return out;
}
const observePoints = computed<HostHistoryPoint[]>(() => {
  if (windowMode.value !== "observe" || !demo.value) return [];
  const o = observeTarget.value;
  return o ? buildObservePoints(o, range.value) : [];
});
/** 当前视图使用的采样：系统历史 = 整机历史；进程观察 = 观察对象（与其子进程）的采样 */
const points = computed<HostHistoryPoint[]>(() => (windowMode.value === "observe" ? observePoints.value : historyPoints.value));

/* ---------- 进程图标：复用进程页的图标解析（官方图标 + 族字形 + 色块底） ---------- */
/** 浮层 HTML 里用的进程小图标（与表格 tile 同源） */
function procIconHtml(name: string): string {
  const hue = processTileHue(name);
  const bg = `background:hsl(${hue} 70% 92%);color:hsl(${hue} 55% 34%)`;
  const url = processIconUrl(name);
  if (url) {
    return `<span style="display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;border-radius:3px;${bg}"><img src="${url}" width="10" height="10" alt="" /></span>`;
  }
  return `<span style="display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;border-radius:3px;${bg}"><svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="${processGlyphPath(name)}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>`;
}

/* ---------- 子进程（展开箭头 → /ms/system/process/{pid}/children） ---------- */
const childRows = ref<Map<number, ProcRow[]>>(new Map());
const expandedPids = ref<Set<number>>(new Set());
/** 进程观察模式自动展开过的 PID；切回系统历史时收起，避免污染整机进程表的展开态 */
const observeAutoExpanded = new Set<number>();
const childLoading = ref<Set<number>>(new Set());
const childErrors = ref<Map<number, string>>(new Map());

async function loadChildRows(pid: number): Promise<ProcRow[]> {
  if (childRows.value.has(pid)) return childRows.value.get(pid) ?? [];
  if (childLoading.value.has(pid)) return [];
  const loading = new Set(childLoading.value); loading.add(pid); childLoading.value = loading;
  try {
    let list: ProcRow[];
    if (demo.value) {
      const def = DEMO_PROCS.find(d => d.pid === pid);
      list = (def?.kids ?? []).map(k => ({ name: k.name, pid: k.pid, cpu: k.cpu, memMb: k.memMb, diskKb: 0, netKb: 0, gpu: 0 }));
    } else {
      const raw = (await fetchProcessChildren(pid, props.hostId ?? undefined)) as unknown as Array<Record<string, unknown>>;
      list = (Array.isArray(raw) ? raw : []).map(mapProc);
    }
    const next = new Map(childRows.value);
    next.set(pid, list);
    childRows.value = next;
    const errs = new Map(childErrors.value); errs.delete(pid); childErrors.value = errs;
    return list;
  } catch (e) {
    const errs = new Map(childErrors.value);
    errs.set(pid, e instanceof Error && e.message ? e.message : "子进程读取失败");
    childErrors.value = errs;
    return [];
  } finally {
    const l = new Set(childLoading.value); l.delete(pid); childLoading.value = l;
  }
}
async function toggleChildren(pid?: number): Promise<void> {
  if (!pid) return;
  const open = new Set(expandedPids.value);
  if (open.has(pid)) { open.delete(pid); expandedPids.value = open; return; }
  await loadChildRows(pid);
  open.add(pid); expandedPids.value = open;
}
/** 进程观察模式：自动载入并展开目标 PID 的子进程，使底部表格显示「该 PID 及其子进程」 */
async function expandObserveTarget(): Promise<void> {
  if (windowMode.value !== "observe") return;
  const pid = observePid.value; if (!pid) return;
  const list = await loadChildRows(pid);
  if (list.length) { observeAutoExpanded.add(pid); const open = new Set(expandedPids.value); open.add(pid); expandedPids.value = open; }
}
watch([windowMode, observePid, () => procs.value.length], () => {
  if (windowMode.value === "observe") void expandObserveTarget();
}, { immediate: true });

/* ---------- 进程行右键（在图表上显示曲线 / 转到进程 / 复制名称与 PID） ---------- */
const procMenu = ref<{ visible: boolean; x: number; y: number; row: ProcRow | null }>({ visible: false, x: 0, y: 0, row: null });
function openProcMenu(e: MouseEvent, row: ProcRow): void {
  e.preventDefault();
  procMenu.value = { visible: true, x: e.clientX, y: e.clientY, row };
}
const procMenuItems = computed<ReContextMenuItem[]>(() => {
  const row = procMenu.value.row;
  return [
    // 后端没有进程级历史采样，曲线项如实置灰并说明原因，不伪造一条曲线
    { label: "在图表上显示曲线", command: "curve", disabled: true, title: "后端未提供进程级历史采样（host_metric_history 只有整机序列）" },
    { label: "转到进程", command: "goto", disabled: !row?.pid },
    { label: "复制名称与 PID", command: "copy", disabled: !row },
  ];
});
async function onProcMenuSelect(command: string): Promise<void> {
  const row = procMenu.value.row;
  procMenu.value = { ...procMenu.value, visible: false };
  if (!row) return;
  if (command === "goto") {
    void router.push({ name: "HostDetail", params: { id: String(props.hostId ?? "") } });
    return;
  }
  if (command === "copy") {
    const textToCopy = row.pid ? `${row.name} (PID ${row.pid})` : row.name;
    try { await navigator.clipboard.writeText(textToCopy); } catch {
      const ta = document.createElement("textarea");
      ta.value = textToCopy; document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); document.body.removeChild(ta);
    }
  }
}

/* ---------- 框选区间 → 「放大到所选」 / 图表锁定与底部区间联动 ---------- */
const brushRange = ref<{ start: number; end: number } | null>(null);
/** 点击「放大到所选」后锁定的区间（数据行区间统计沿用该区间；解除锁定后清空） */
const zoomRange = ref<{ start: number; end: number } | null>(null);
const sel = ref<{ key: string; x1: number; x2: number } | null>(null);
const pinnedTip = ref<{ key: string; html: string; x: number; y: number } | null>(null);
/** 点击图表固定的图钉（竖线 + 顶部图钉图标），关闭（点图钉 / Esc / 右键 / 现在）回到最新 */
const pinMark = ref<{ key: string; x: number; ts: number } | null>(null);
let brushJustEnded = false;
let selDragging = false;
/** 当前选中的区间（框选优先；放大后沿用 zoomRange）——底部「区间」表按此时长与种子统计，实现画图与底部联动 */
const selectedInterval = computed<{ start: number; end: number } | null>(() => brushRange.value ?? zoomRange.value);
const intervalLabel = computed(() => {
  const iv = selectedInterval.value;
  if (!iv) return "";
  const sec = Math.max(1, Math.round((iv.end - iv.start) / 1000));
  const dur = sec >= 60 ? `${Math.floor(sec / 60)} 分 ${sec % 60} 秒` : `${sec} 秒`;
  return `所选区间 ${fmtClock(iv.start)} – ${fmtClock(iv.end)}（${dur}）`;
});

function laneSelDown(key: string, e: PointerEvent): void {
  if ((e.target as HTMLElement | null)?.closest(".ah-lane__range, .ah-lane__nowbtn, .ah-brush, .ah-pin__icon")) return;
  const wrap = e.currentTarget as HTMLElement | null;
  if (!wrap) return;
  const r = wrap.getBoundingClientRect();
  selDragging = true;
  brushJustEnded = false;
  sel.value = { key, x1: e.clientX - r.left, x2: e.clientX - r.left };
}
function laneSelMove(e: PointerEvent): void {
  if (!selDragging || !sel.value) return;
  const wrap = e.currentTarget as HTMLElement | null;
  if (!wrap) return;
  const r = wrap.getBoundingClientRect();
  sel.value = { ...sel.value, x2: e.clientX - r.left };
}
function laneSelUp(key: string): void {
  if (!selDragging) return;
  selDragging = false;
  const s = sel.value;
  const c = charts.get(key);
  if (!s || !c || c.isDisposed() || Math.abs(s.x2 - s.x1) < 6) { sel.value = null; return; }
  const toTs = (px: number): number | null => {
    const v = c.convertFromPixel({ xAxisIndex: 0 }, px) as unknown;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const a = toTs(Math.min(s.x1, s.x2));
  const b = toTs(Math.max(s.x1, s.x2));
  if (a == null || b == null) { sel.value = null; return; }
  brushRange.value = { start: Math.min(a, b), end: Math.max(a, b) };
  zoomRange.value = null;
  pinMark.value = null;
  pinnedTip.value = null;
  brushJustEnded = true;
  // 区间选择即锁定实时并联动底部「区间」表（表按所选区间时长/种子统计）
  setProcMode("range");
  lockLive();
}
function zoomToBrush(): void {
  const r = brushRange.value;
  if (!r) return;
  zoomRange.value = { start: r.start, end: r.end };
  lockLive();
  for (const c of charts.values()) {
    if (c.isDisposed()) continue;
    c.dispatchAction({ type: "dataZoom", startValue: r.start, endValue: r.end });
  }
  brushRange.value = null;
  sel.value = null;
  pinnedTip.value = null;
  pinMark.value = null;
}
/** 「放大到所选」胶囊水平居中于选区（并夹在轨道框内） */
function brushBtnLeft(key: string): number {
  const s = sel.value;
  if (!s) return 8;
  const wrapW = chartEls.get(key)?.clientWidth ?? 1000;
  const center = (s.x1 + s.x2) / 2;
  const half = 72;
  return Math.max(half + 4, Math.min(center, Math.max(half + 4, wrapW - half - 4)));
}
function clearBrush(): void {
  // × 取消框选 = 解除锁定并回到当前最新
  returnToLatest();
}
function fmtClock(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
/** 「现在」/ 锁定按钮关闭 / 取消框选 / 取消图钉：解除锁定，清除选区与固定标记，回到当前最新窗口 */
function returnToLatest(): void {
  brushRange.value = null;
  sel.value = null;
  zoomRange.value = null;
  pinnedTip.value = null;
  pinMark.value = null;
  clearHoverDots();
  hideAllTips();
  if (procMode.value !== "now") {
    procMode.value = "now";
    colMenuOpen.value = false;
    sortKey.value = "cpu";
    sortDesc.value = true;
  }
  if (liveLocked.value) {
    unlockLive(true);
  } else {
    clockNow.value = Date.now();
    for (const c of charts.values()) {
      if (c.isDisposed()) continue;
      c.dispatchAction({ type: "dataZoom", start: 0, end: 100 });
    }
    tickClockAxis();
  }
}
function jumpToNow(): void {
  returnToLatest();
}

/* ---------- 悬停圆点（与 Argus 一致：光标/数据点处各序列色点）+ 右键回最新 + Esc 清除 ---------- */
const hoverDots = ref<Record<string, Array<{ x: number; y: number; color: string }>>>({});
let hoverSig = "";
function hideAllTips(): void {
  for (const c of charts.values()) if (!c.isDisposed()) c.dispatchAction({ type: "hideTip" });
}
function clearHoverDots(): void {
  hoverSig = "";
  if (Object.keys(hoverDots.value).length) hoverDots.value = {};
}
function onPlotMove(key: string, e: PointerEvent): void {
  laneSelMove(e);
  if (selDragging) { if (hoverDots.value[key]?.length) { const n = { ...hoverDots.value }; delete n[key]; hoverDots.value = n; } return; }
  const target = e.target as HTMLElement | null;
  if (target?.closest(".ah-lane__range, .ah-lane__nowbtn, .ah-brush")) { if (hoverDots.value[key]?.length) { const n = { ...hoverDots.value }; delete n[key]; hoverDots.value = n; } return; }
  const wrap = e.currentTarget as HTMLElement | null;
  const c = charts.get(key);
  const def = activeLaneDefs.value.find(d => d.key === key);
  if (!wrap || !c || c.isDisposed() || !def) return;
  const wr = wrap.getBoundingClientRect();
  const px = e.clientX - wr.left;
  const rawTs = c.convertFromPixel({ xAxisIndex: 0 }, px) as unknown;
  const ts = Number(rawTs);
  if (!Number.isFinite(ts)) return;
  const pts = points.value;
  if (!pts.length) return;
  let best: HostHistoryPoint | null = null; let bd = Infinity; let bi = -1;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.abs(tsOf(String(pts[i].time)) - ts);
    if (d < bd) { bd = d; best = pts[i]; bi = i; }
  }
  if (!best) return;
  const secShown = !!(def.secondary && secVisible(def));
  const sig = `${key}|${bi}|${def.key === OVERVIEW_KEY ? `all${overviewActiveSeries.value.length}` : secShown ? 1 : 0}|${pts.length}`;
  if (sig === hoverSig) return;
  hoverSig = sig;
  const cpal = palette.value;
  const dots: Array<{ x: number; y: number; color: string }> = [];
  const pointTs = tsOf(String(best.time));
  const addDot = (read: (p: HostHistoryPoint) => number | null | undefined, seriesIndex: number, colorKey: ColorKey) => {
    const rv = read(best!); const val = Number(rv);
    if (rv == null || !Number.isFinite(val)) return;
    const xy = c.convertToPixel({ seriesIndex }, [pointTs, val]) as unknown;
    if (Array.isArray(xy) && xy.length >= 2) {
      const dx = Number(xy[0]), dy = Number(xy[1]);
      if (Number.isFinite(dx) && Number.isFinite(dy) && dy >= 0 && dy <= wr.height) dots.push({ x: dx, y: dy, color: cpal[colorKey] });
    }
  };
  if (def.key === OVERVIEW_KEY) {
    overviewActiveSeries.value.forEach((s, si) => addDot(s.read, si, s.colorKey));
  } else {
    addDot(def.read, 0, def.colorKey);
    if (secShown && def.secondary) addDot(def.secondary.read, 1, def.secondary.colorKey);
  }
  hoverDots.value = { ...hoverDots.value, [key]: dots };
}
function onPlotLeave(key: string): void {
  laneSelUp(key);
  const n = { ...hoverDots.value }; delete n[key]; hoverDots.value = n; hoverSig = "";
}
/** 固定悬浮窗（点击图表固定） */
function tipForPoint(def: LaneDef, p: HostHistoryPoint): string {
  const c = palette.value;
  const ts = tsOf(String(p.time));
  if (def.key === OVERVIEW_KEY) {
    const items: Array<{ axisValue: number; seriesName: string; value: [number, number]; color: string }> =
      overviewActiveSeries.value.map((s) => {
        const v = s.read(p);
        return { axisValue: ts, seriesName: s.label, value: [ts, v == null ? 0 : Number(v)], color: c[s.colorKey] };
      });
    return overviewTipHtml(items);
  }
  const items: Array<{ axisValue: number; seriesName: string; value: [number, number]; color: string }> = [{
    axisValue: ts, seriesName: def.label, value: [ts, Number(def.read(p) ?? 0)], color: c[def.colorKey],
  }];
  if (def.secondary && secVisible(def)) {
    const v = num(def.secondary.read(p));
    if (v != null) items.push({ axisValue: ts, seriesName: def.secondary.label, value: [ts, v], color: c[def.secondary.colorKey] });
  }
  return tipHtml(items, def);
}
function onPlotClick(key: string, e: MouseEvent): void {
  if (brushJustEnded) { brushJustEnded = false; return; }
  const target = e.target as HTMLElement | null;
  if (target?.closest(".ah-lane__range, .ah-lane__nowbtn, .ah-brush")) return;
  const wrap = e.currentTarget as HTMLElement | null;
  const c = charts.get(key);
  const def = activeLaneDefs.value.find(d => d.key === key);
  if (!wrap || !c || c.isDisposed() || !def) return;
  if (pinnedTip.value?.key === key) { returnToLatest(); return; }
  const r = wrap.getBoundingClientRect();
  const px = e.clientX - r.left;
  const raw = c.convertFromPixel({ xAxisIndex: 0 }, px) as unknown;
  const ts = Number(raw);
  if (!Number.isFinite(ts)) return;
  let best: HostHistoryPoint | null = null; let bd = Infinity;
  for (const p of points.value) { const dd = Math.abs(tsOf(String(p.time)) - ts); if (dd < bd) { bd = dd; best = p; } }
  if (!best) return;
  // 点击即锁定图表：图钉竖线落在最近数据点 x 上，并固定浮层；关闭后回到最新
  let pinX = px;
  const pv = def.read(best); const pn = Number(pv);
  if (pv != null && Number.isFinite(pn)) {
    const xy = c.convertToPixel({ seriesIndex: 0 }, [tsOf(String(best.time)), pn]) as unknown;
    if (Array.isArray(xy) && xy.length >= 2 && Number.isFinite(Number(xy[0]))) pinX = Number(xy[0]);
  } else {
    const xy = c.convertToPixel({ xAxisIndex: 0 }, tsOf(String(best.time))) as unknown;
    const nx = Number(xy); if (Number.isFinite(nx)) pinX = nx;
  }
  const maxLeft = Math.max(8, r.width - 246);
  pinMark.value = { key, x: pinX, ts: tsOf(String(best.time)) };
  pinnedTip.value = { key, html: tipForPoint(def, best), x: Math.max(8, Math.min(pinX + 12, maxLeft)), y: 8 };
  lockLive();
  for (const cc of charts.values()) if (!cc.isDisposed()) cc.dispatchAction({ type: "hideTip" });
}
function onPlotCtx(e: MouseEvent): void {
  e.preventDefault();
  returnToLatest();
}
function onGlobalKeydown(e: KeyboardEvent): void {
  if (e.key === "Escape") returnToLatest();
}

/* ---------- 上下拖拽调整高度（图表区 ↔ 最新的进程） ---------- */
const rootRef = ref<HTMLElement | null>(null);
const procsH = ref<number>(360);
let savedH: number | null = null;
try {
  const raw = Number(localStorage.getItem("monitor:host-history:procs-h"));
  if (Number.isFinite(raw) && raw >= 140) savedH = raw;
} catch { /* 隐身模式忽略 */ }
if (savedH != null) procsH.value = savedH;

function clampProcsH(h: number): number {
  const rootH = rootRef.value?.clientHeight ?? 800;
  const top = 140;
  const max = Math.max(top, rootH - 280);
  return Math.min(max, Math.max(top, h));
}
function onSplitDown(e: PointerEvent): void {
  e.preventDefault();
  const startY = e.clientY;
  const startH = procsH.value;
  const move = (ev: PointerEvent): void => { procsH.value = clampProcsH(startH - (ev.clientY - startY)); };
  const up = (): void => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    try { localStorage.setItem("monitor:host-history:procs-h", String(Math.round(procsH.value))); } catch { /* 忽略 */ }
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

/* ---------- 其它 ---------- */
const moreOpen = ref(false);
const moreMenuPos = ref({ x: 0, y: 0 });
const MORE_MENU_ITEMS: ReContextMenuItem[] = [
  { label: "刷新数据", command: "refresh" },
  { label: "刷新进程", command: "refresh-procs" },
  { label: "复制页面链接", command: "copy-link" },
  { label: "转到进程页", command: "goto-procs" },
];
function toggleMoreMenu(e: MouseEvent): void {
  if (moreOpen.value) { moreOpen.value = false; return; }
  const rect = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect();
  if (rect) moreMenuPos.value = { x: Math.max(8, rect.right - 168), y: rect.bottom + 4 };
  moreOpen.value = true;
}
function onMoreMenuSelect(command: string): void {
  moreOpen.value = false;
  if (command === "refresh") void load();
  else if (command === "refresh-procs") void loadProcs();
  else if (command === "copy-link") void copyLink();
  else if (command === "goto-procs") gotoProcesses();
}
function cycleRange(): void {
  const i = RANGES.findIndex(r => r.value === range.value);
  range.value = RANGES[(i + 1) % RANGES.length].value;
  lockLive();
}
function onRangeChange(v: string | number): void { range.value = String(v) as RangeKey; lockLive(); }
function gotoProcesses(): void {
  if (props.embedded) { emit("open-processes"); return; }
  void router.push({ path: "/assets", query: { hostId: String(props.hostId ?? ""), tab: "processes" } });
}
async function copyLink(): Promise<void> {
  const href = location.href;
  try { await navigator.clipboard.writeText(href); } catch {
    const ta = document.createElement("textarea");
    ta.value = href; document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); document.body.removeChild(ta);
  }
}
function earliestText(): string {
  const iso = windowMode.value === "observe" ? String(points.value[0]?.time ?? "") : earliest.value;
  if (!iso) return "";
  const d = new Date(iso.replace("T", " ").replace(/-/g, "/"));
  if (!Number.isFinite(d.getTime())) return "";
  return `最早的记录 ${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

watch(() => [props.hostId, demo.value], () => {
  historyPoints.value = []; bootstrapped.value = false; earliest.value = "";
  procs.value = []; procsError.value = ""; gpuLive.value = null;
  procPrevSample = new Map(); procRateProbeScheduled = false;
  if (demo.value) { void load(); fillDemoProcs(); } else { void load(); void loadProcs(); void loadGpuLive(); }
}, { immediate: true });

/* ---------- 生命周期 ---------- */
onMounted(() => {
  readPalette();
  themeObs = new MutationObserver(() => { readPalette(); drawAll(); });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", resizeAll);
  window.addEventListener("keydown", onGlobalKeydown);
  // x 轴时间窗每秒推进（纯 UI 走时，不拉接口）；有新数据时由窗口推送触发静默补拉更新 y 轴
  clockTimer = setInterval(tickClockAxis, 1000);
  hostAssetsSse.open();
  sseOff.push(hostAssetsSse.onHostSummary((p) => {
    if (Number(p.hostId) === Number(props.hostId)) scheduleLiveReload();
  }));
  sseOff.push(hostAssetsSse.onHostSection((p) => {
    if (Number(p.hostId) !== Number(props.hostId)) return;
    if (p.section === "processes") {
      // 下方「最新的进程」随 host-section 推送更新；初始化仍由 loadProcs() 拉取全量
      if (demo.value || procKeyword.value.trim()) return;
      const data: any = p.data;
      const rows = (Array.isArray(data) ? data : (Array.isArray(data?.rows) ? data.rows : [])) as Array<Record<string, unknown>>;
      if (rows.length) {
        applyProcRows(rows, false);
        procsLoading.value = false;
      }
      return;
    }
    if (p.section === "info" || p.section === "perf") scheduleLiveReload();
  }));
  nextTick(() => { drawAll(); tickClockAxis(); });
});
onBeforeUnmount(() => {
  themeObs?.disconnect(); themeObs = null;
  window.removeEventListener("resize", resizeAll);
  window.removeEventListener("keydown", onGlobalKeydown);
  if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
  if (liveReloadTimer) { clearTimeout(liveReloadTimer); liveReloadTimer = null; }
  for (const off of sseOff) {
    try { off(); } catch { /* 忽略取消订阅异常 */ }
  }
  sseOff = [];
  hostAssetsSse.close();
  disposeCharts();
});
watch(range, () => {
  if (brushRange.value || zoomRange.value) { brushRange.value = null; sel.value = null; zoomRange.value = null; pinnedTip.value = null; pinMark.value = null; }
  void load();
});
watch(windowMode, async () => {
  if (windowMode.value === "history" && observeAutoExpanded.size) {
    const open = new Set(expandedPids.value);
    for (const pid of observeAutoExpanded) open.delete(pid);
    expandedPids.value = open;
    observeAutoExpanded.clear();
  }
  await nextTick();
  drawAll();
  tickClockAxis();
  requestAnimationFrame(resizeAll);
});
watch(activeLaneDefs, () => { nextTick(() => requestAnimationFrame(drawAll)); }, { deep: true });
watch(points, () => { clearHoverDots(); pinnedTip.value = null; pinMark.value = null; nextTick(() => requestAnimationFrame(drawAll)); });
watch(secHidden, () => { nextTick(() => requestAnimationFrame(drawAll)); }, { deep: true });
watch(procsH, () => { nextTick(() => requestAnimationFrame(resizeAll)); });
</script>

<template>
  <section ref="rootRef" class="ah">
    <!-- 顶部条：按钮全在右侧（● 实时 · 系统历史 / 进程观察 · 时间 · 更多） -->
    <div class="ah-top">
      <span v-if="demo" class="ah-demo">演示数据</span>
      <span class="ah-live" :class="{ 'is-on': live, 'is-locked': liveLocked }" :title="liveLocked ? '实时已锁定：时间轴停在锁定时刻，点击「已锁定」或「现在」解除' : (live ? '实时：采样与推送间隔由系统配置决定' : '最近一次采样已超过 90 秒（采样间隔由系统配置决定）')">
        <i class="ah-live__dot"></i><span>{{ liveLocked ? "实时 · 已锁定" : "实时" }}</span>
      </span>
      <ReButton
        class="ah-lockbtn"
        size="small"
        :type="liveLocked ? 'primary' : 'default'"
        :plain="!liveLocked"
        :icon="liveLocked ? 'Lock' : 'Unlock'"
        :aria-pressed="liveLocked ? 'true' : 'false'"
        :title="liveLocked ? '实时已锁定：点击解除并回到现在' : '锁定实时：冻结当前时间窗'"
        @click="toggleLiveLock"
      >{{ liveLocked ? "已锁定" : "锁定" }}</ReButton>
      <ReSegmented
        class="ah-mode"
        :model-value="windowMode"
        :options="WINDOW_MODE_OPTIONS"
        @change="onWindowModeChange"
      />
      <span class="ah-top__div"></span>
      <ReButton
        layout="square"
        icon="Clock"
        :tip="`时间窗口：${rangeLabel}（点击切换）`"
        :aria-label="`时间窗口：${rangeLabel}`"
        @click="cycleRange"
      />
      <ReButton
        layout="square"
        icon="MoreFilled"
        tip="更多操作"
        aria-label="更多操作"
        @click="toggleMoreMenu"
      />
    </div>

    <!-- 进程观察：选择观察对象（PID）；下方读数带/轨道/进程表与「系统历史」同一套 UI，数据只过滤到该 PID 及其子进程 -->
    <div v-if="windowMode === 'observe'" class="ah-obs">
      <span class="ah-obs__label">观察进程</span>
      <div v-if="observeOptions.length" class="ah-obs__list" role="listbox" aria-label="观察进程">
        <ReButton
          v-for="o in observeOptions"
          :key="o.pid"
          size="small"
          class="ah-obschip"
          :class="{ on: o.pid === observePid }"
          :type="o.pid === observePid ? 'primary' : 'default'"
          :plain="o.pid !== observePid"
          role="option"
          :aria-selected="o.pid === observePid ? 'true' : 'false'"
          @click="observePid = o.pid"
        >
          <span class="ah-obschip__inner">
            <i class="ah-tile" :style="processTileStyle(o.name)">
              <img v-if="processIconUrl(o.name)" :src="processIconUrl(o.name)" alt="" />
              <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="processGlyphPath(o.name)" /></svg>
            </i>
            <span class="ah-obschip__name">{{ o.name }}</span>
            <span class="ah-obschip__pid">PID {{ o.pid }}</span>
          </span>
        </ReButton>
      </div>
      <template v-else>
        <span class="ah-obs__empty">暂无观察对象（在进程页右键选择「观察进程」）</span>
        <ReButton size="small" icon="Menu" :show-text="true" @click="gotoProcesses">前往进程列表</ReButton>
      </template>
      <span v-if="observeTarget?.path" class="ah-obs__path" :title="observeTarget.path">{{ observeTarget.path }}</span>
    </div>

    <!-- 读数带：默认不选→全部指标同图；点击读数选中该指标/取消选中回全部；悬停「+」新建独立轨道 -->
    <div class="ah-vitals">
        <div
          v-for="v in vitals"
          :key="v.key"
          class="ah-vital"
          :class="{ 'is-off': !v.available, 'is-open': !!v.laneKey && laneKeys.includes(v.laneKey) }"
        >
          <ReButton
            class="ah-vital__main"
            size="small"
            text
            :disabled="!v.laneKey"
            :aria-pressed="v.laneKey ? (laneKeys.includes(v.laneKey) ? 'true' : 'false') : 'false'"
            :aria-label="v.laneKey ? `${v.label}：${laneKeys.includes(v.laneKey) ? '取消选择，回到全部指标' : '单独查看该指标图表'}` : `${v.label}暂无数据`"
            :title="v.laneKey ? (laneKeys.includes(v.laneKey) ? '点击取消选择，回到全部指标' : '点击单独查看该指标图表') : `${v.label}暂无数据`"
            @click="toggleVitalLane(v.laneKey)"
          >
            <span class="ah-vital__inner">
              <i class="ah-vital__dot" :style="{ background: v.color }"></i>
              <span class="ah-vital__label">{{ v.label }}</span>
              <b class="ah-vital__value">{{ v.value }}</b>
            </span>
          </ReButton>
          <ReButton
            v-if="v.laneKey && !laneKeys.includes(v.laneKey)"
            class="ah-vital__add"
            size="small"
            text
            icon="Plus"
            :show-text="false"
            :aria-label="`在新轨道中显示 ${v.label}`"
            @click="addLane(v.laneKey)"
          >在新轨道中显示</ReButton>
        </div>
        <div class="ah-vitals__right">
          <ReButton size="small" text>更多读数</ReButton>
          <ReButton size="small" text icon="Plus" @click="toggleAddMenu">轨道</ReButton>
        </div>
      </div>

      <!-- 上半：轨道图（含底部时间窗口选择与迷你进度条）——
           始终渲染轨道与实时走时的时间轴，不以整块空态/加载占位替代画布；数据到达后只刷新 y 轴曲线 -->
      <div class="ah-charts" :class="{ 'is-multi': lanes.length > 1 }">
        <div v-if="windowMode === 'observe' && !observeOptions.length" class="ah-msg" role="status">
          <span>暂无观察对象 · 在进程页右键选择「观察进程」后在此查看该进程及其子进程</span>
        </div>
        <div v-else-if="windowMode === 'history' && error && !points.length" class="ah-msg is-err" role="status">
          <span>历史数据读取失败：{{ error }}</span>
          <ReButton class="ah-msg__btn" size="small" text type="primary" :loading="loading" @click="load()">{{ loading ? "重试中…" : "重试" }}</ReButton>
        </div>
        <div v-else-if="windowMode === 'history' && !points.length && loading" class="ah-msg" role="status">
          <i class="ah-msg__spin" aria-hidden="true"></i>
          <span>正在读取历史数据… · 时间轴持续走时，有新采样即更新曲线</span>
        </div>
        <div v-else-if="!points.length && bootstrapped" class="ah-msg" role="status">
          <span>{{ windowMode === "observe" ? "该观察对象暂无采样数据" : "当前区间暂无历史记录 · 时间轴持续走时，有新采样即更新曲线" }}</span>
        </div>
        <article v-for="d in activeLaneDefs" :key="d.key" class="ah-lane" :class="{ 'is-overview': d.key === OVERVIEW_KEY }">
          <header class="ah-lane__head">
            <template v-if="d.key === OVERVIEW_KEY">
              <i class="ah-lane__dot" :style="{ background: palette[d.colorKey] }"></i>
              <span class="ah-lane__name">{{ d.label }}</span>
              <span class="ah-lane__legend">
                <span v-for="s in overviewActiveSeries" :key="s.key" class="ah-lane__legenditem">
                  <i :style="{ background: palette[s.colorKey] }"></i>{{ s.short }}
                </span>
              </span>
              <span class="ah-lane__hint">点击上方读数可单独查看该指标</span>
            </template>
            <template v-else>
              <span class="ah-lane__grip" aria-hidden="true">⋮⋮</span>
              <i class="ah-lane__dot" :style="{ background: palette[d.colorKey] }"></i>
              <span class="ah-lane__name">{{ d.label }}</span>
              <span class="ah-lane__caret">▾</span>
              <b class="ah-lane__now">{{ laneNow(d) }}</b>
              <ReButton
                v-if="secVisible(d) && d.secondary"
                size="small"
                text
                class="ah-lane__sec"
                :style="{ '--sec-color': palette[d.secondary.colorKey] }"
                title="点击关闭右侧叠加读数"
                @click="toggleSec(d.key)"
              >
                <span class="ah-lane__sec__inner">
                  <i class="ah-lane__secdot"></i>
                  <span>{{ d.secondary.label }}</span>
                  <b>{{ secNow(d) }}</b>
                  <span class="ah-lane__secaxis">右轴</span>
                  <span class="ah-lane__secdel">×</span>
                </span>
              </ReButton>
              <ReButton class="ah-lane__x" size="small" text type="danger" aria-label="移除轨道" title="移除轨道" @click="removeLane(d.key)">×</ReButton>
            </template>
          </header>

          <div
            class="ah-lane__plotwrap"
            @pointerdown="laneSelDown(d.key, $event)"
            @pointermove="onPlotMove(d.key, $event)"
            @pointerup="laneSelUp(d.key)"
            @pointerleave="onPlotLeave(d.key)"
            @click="onPlotClick(d.key, $event)"
            @contextmenu.prevent="onPlotCtx"
          >
            <div :ref="(el: unknown) => setEl(d.key, el)" class="ah-lane__plot"></div>
            <div v-if="sel" class="ah-lane__sel" :style="{ left: Math.min(sel.x1, sel.x2) + 'px', width: Math.abs(sel.x2 - sel.x1) + 'px' }"></div>
            <i v-for="(dot, di) in (hoverDots[d.key] || [])" :key="di" class="ah-hover-dot" :style="{ left: dot.x + 'px', top: dot.y + 'px', background: dot.color }"></i>
            <div v-if="brushRange && sel && sel.key === d.key" class="ah-brush" :style="{ left: brushBtnLeft(d.key) + 'px' }">
              <ReButton size="small" text type="primary" @click="zoomToBrush">放大到所选</ReButton>
              <ReButton size="small" text aria-label="取消框选" @click="clearBrush">×</ReButton>
            </div>
            <div v-if="pinnedTip && pinnedTip.key === d.key" class="ah-pinned-tip" :style="{ left: pinnedTip.x + 'px', top: pinnedTip.y + 'px' }" v-html="pinnedTip.html"></div>
            <div v-if="pinMark && pinMark.key === d.key" class="ah-pin" :style="{ left: pinMark.x + 'px' }">
              <button type="button" class="ah-pin__icon" aria-label="解除锁定并回到最新" title="解除锁定并回到最新" @click.stop="returnToLatest">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c-3.6 0-6.5 2.9-6.5 6.5 0 4.9 6.5 12.5 6.5 12.5s6.5-7.6 6.5-12.5c0-3.6-2.9-6.5-6.5-6.5zm0 8.8a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6z" fill="currentColor" /></svg>
              </button>
            </div>
            <!-- 时间窗口选择与「现在」位于图表底部（与迷你进度条同行） -->
            <span class="ah-lane__range">
              <ReSelect
                size="small"
                :model-value="range"
                :options="rangeOptions"
                aria-label="时间窗口"
                @change="onRangeChange"
              />
            </span>
            <ReButton class="ah-lane__nowbtn" size="small" text title="回到最新" @click="jumpToNow">现在</ReButton>
          </div>
        </article>
      </div>

      <!-- 拖拽分隔条：调整图表区与进程区高度 -->
      <div class="ah-split" role="separator" aria-orientation="horizontal" aria-label="拖拽调整图表与进程区域高度" @pointerdown="onSplitDown">
        <i class="ah-split__bar"></i>
      </div>

      <!-- 下半：最新的进程 -->
      <section class="ah-procs" :style="{ height: Math.round(procsH) + 'px' }">
        <header class="ah-procs__head">
          <strong>最新的进程</strong>
          <span v-if="windowMode === 'observe' && observeTarget" class="ah-procs__filter">仅 {{ observeTarget.name }} (PID {{ observePid }}) 及其子进程</span>
          <ReSegmented
            class="ah-procseg"
            size="small"
            :model-value="procMode"
            :options="PROC_MODE_OPTIONS"
            @change="onProcModeChange"
          />
          <span v-if="intervalLabel" class="ah-procs__interval">{{ intervalLabel }}</span>
          <span class="ah-procs__search">
            <ReInput
              v-model="procKeyword"
              size="small"
              placeholder="搜索进程"
              clearable
              @change="loadProcs"
              @clear="loadProcs"
              @keyup.enter="loadProcs"
            />
          </span>
          <ReButton
            class="ah-colbtn"
            size="small"
            text
            icon="Operation"
            aria-haspopup="menu"
            :aria-expanded="colMenuOpen ? 'true' : 'false'"
            @click="toggleColMenu"
          >列</ReButton>
        </header>
        <div class="ah-procs__body">
          <template v-if="procMode === 'now'">
            <div v-if="procsError && !viewRows.length" class="ah-empty ah-empty--procs">
              <ReErrorState type="error" title="进程列表读取失败" :description="procsError" retry-text="重试" :loading="procsLoading" @retry="loadProcs" />
            </div>
            <div v-else-if="!viewRows.length && procsLoading" class="ah-empty ah-empty--procs">
              <ReErrorState type="loading" size="compact" description="正在读取进程列表…" />
            </div>
            <div v-else-if="!viewRows.length" class="ah-empty ah-empty--procs">
              <ReEmpty :description="windowMode === 'observe' ? '观察对象当前不在进程列表中' : '该区间没有进程采样'" />
            </div>
          </template>
          <div v-else-if="!rangeTableRows.length" class="ah-empty ah-empty--procs">
            <ReEmpty :description="windowMode === 'observe' ? '该观察对象暂无区间采样' : '该区间暂无进程采样（后端仅提供此刻快照）'" />
          </div>
          <div v-if="tableRows.length" class="ah-ptable" :class="{ 'is-fullwidth': tableFullWidth }" role="table" aria-label="最新的进程" @click="onReTableClick" @contextmenu="onReTableCtx">
            <ReTable
              :key="tableKey"
              :data="reData"
              :columns="reColumns"
              row-key="id"
              table-id="argus-history-processes"
              :border="false"
              :pagination="false"
              :toolbar="false"
              :row-height="28"
              :layout-table="{ fill: true }"
              :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false }, search: false }"
            >
              <template v-for="c in activeCols" :key="`col-${c.prop}`" #[`col-${c.prop}`]="{ row }">
                <span v-if="c.kind === 'name'" class="ah-cell ah-cell--name" :class="{ 'is-child': row.depth > 0 && row.kind !== 'note' }">
                  <template v-if="row.kind === 'note'">
                    <span class="ah-expand is-leaf"></span>
                    <i class="ah-tile ah-tile--blank" aria-hidden="true"></i>
                    <span class="ah-table__childnote" :class="{ 'is-err': row.error }">{{ row.row.name }}</span>
                  </template>
                  <template v-else>
                    <button
                      v-if="row.expandable"
                      class="ah-expand"
                      type="button"
                      :disabled="!row.row.pid"
                      :aria-expanded="row.row.pid && expandedPids.has(row.row.pid) ? 'true' : 'false'"
                      :aria-label="`展开 ${row.row.name} 的子进程`"
                      @click.stop="toggleChildren(row.row.pid)"
                    >
                      <i :class="{ open: !!(row.row.pid && expandedPids.has(row.row.pid)) }"></i>
                    </button>
                    <span v-else class="ah-expand is-leaf"></span>
                    <i class="ah-tile" :style="processTileStyle(row.row.name)">
                      <img v-if="processIconUrl(row.row.name)" :src="processIconUrl(row.row.name)" alt="" />
                      <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="processGlyphPath(row.row.name)" /></svg>
                    </i>
                    <span class="ah-table__proc">{{ row.row.name }}</span>
                    <span v-if="row.row.instances" class="ah-table__sub"> ×{{ row.row.instances }}</span>
                    <span v-if="row.row.desc" class="ah-table__sub ah-table__desc">{{ row.row.desc }}</span>
                    <span v-if="row.row.pid" class="ah-table__sub"> PID {{ row.row.pid }}</span>
                  </template>
                </span>
                <span v-else-if="c.kind === 'trend'" class="ah-cell ah-cell--trend">
                  <svg v-if="row.kind === 'proc'" class="ah-spark" viewBox="0 0 56 18" preserveAspectRatio="none" aria-hidden="true">
                    <path class="ah-spark__area" :d="row.sparkArea" />
                    <path class="ah-spark__line" :d="row.sparkPoints" />
                  </svg>
                </span>
                <span v-else-if="c.kind === 'power'" class="ah-cell ah-cell--l">
                  <span class="ah-power" :class="powerToneClass(row.power)">{{ row.power ?? "—" }}</span>
                </span>
                <span v-else class="ah-cell" :style="row.heat?.[c.prop]">{{ cellText(row, c.prop) }}</span>
              </template>
              <template v-for="c in activeCols" :key="`hdr-${c.prop}`" #[`hdr-${c.prop}`]>
                <span class="ah-hd" :class="{ 'ah-hd--l': c.align === 'left', 'is-on': isColSorted(c) }">
                  <i>{{ c.label }}<em v-if="isColSorted(c)" class="ah-sort">{{ sortDesc ? "▼" : "▲" }}</em></i>
                </span>
              </template>
            </ReTable>
          </div>
        </div>
        <footer v-if="points.length" class="ah-foot">
          <span>{{ earliestText() }}</span>
        </footer>
      </section>

    <ReContextMenu
      :items="procMenuItems"
      :visible="procMenu.visible"
      :x="procMenu.x"
      :y="procMenu.y"
      :min-width="208"
      @select="onProcMenuSelect"
      @close="procMenu.visible = false"
    />
    <ReContextMenu
      :items="MORE_MENU_ITEMS"
      :visible="moreOpen"
      :x="moreMenuPos.x"
      :y="moreMenuPos.y"
      :min-width="160"
      @select="onMoreMenuSelect"
      @close="moreOpen = false"
    />
    <ReContextMenu
      :items="laneAddItems"
      :visible="addOpen"
      :x="addMenuPos.x"
      :y="addMenuPos.y"
      :min-width="160"
      @select="onLaneAddSelect"
      @close="addOpen = false"
    />
    <ReContextMenu
      :items="colMenuItems"
      :visible="colMenuOpen"
      :x="colMenuPos.x"
      :y="colMenuPos.y"
      :min-width="196"
      @select="onColMenuSelect"
      @close="colMenuOpen = false"
    />
    <ReContextMenu
      :items="headerMenuItems"
      :visible="headerMenu.visible"
      :x="headerMenu.x"
      :y="headerMenu.y"
      :min-width="210"
      @select="onHeaderMenuSelect"
      @close="headerMenu.visible = false"
    />
  </section>
</template>

<style scoped lang="scss">
/* 页面整体透明底色（不用卡片背景），上下两段：图表区 + 进程区，中间拖拽分隔条 */
.ah { display: flex; flex: 1 1 auto; flex-direction: column; width: 100%; height: 100%; min-width: 0; min-height: 0; padding: 10px 16px 8px; box-sizing: border-box; background: transparent; color: var(--text-primary); font-size: 13px; overflow: hidden; }

/* ---- 顶部条：按钮在右侧 ---- */
.ah-top { flex: 0 0 auto; display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.ah-demo { margin-right: auto; padding: 2px 8px; border-radius: 6px; background: color-mix(in srgb, var(--status-warning) 16%, transparent); color: var(--status-warning); font-size: 11px; font-weight: 600; }
.ah-live { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--border-default); background: transparent; color: var(--text-secondary); font-size: 12px; }
.ah-live.is-on { color: var(--text-primary); }
.ah-live.is-locked { color: var(--brand-600); border-color: color-mix(in srgb, var(--brand-500) 45%, var(--border-default)); background: color-mix(in srgb, var(--brand-500) 8%, transparent); }
.ah-live.is-locked .ah-live__dot,
.ah-live.is-on.is-locked .ah-live__dot { background: var(--status-warning); }
.ah-live__dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-tertiary); }
.ah-live.is-on .ah-live__dot { background: var(--pulse-online); }
.ah-lockbtn { flex: 0 0 auto; }
.ah-seg { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 8px; border: 1px solid var(--border-default); background: transparent; }
.ah-seg button { height: 24px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--text-secondary); font-size: 12px; cursor: pointer; }
.ah-seg button.on { background: var(--bg-container); color: var(--text-primary); font-weight: 600; }
.ah-seg--sm button { height: 20px; padding: 0 8px; font-size: 11px; }
.ah-top__div { width: 1px; height: 18px; background: var(--border-default); margin: 0 2px; }
.ah-iconbtn { width: 28px; height: 28px; display: inline-grid; place-items: center; border-radius: 8px; border: 1px solid var(--border-default); background: transparent; color: var(--text-secondary); font-size: 14px; line-height: 1; cursor: pointer; }
.ah-iconbtn:hover { color: var(--text-primary); background: var(--bg-hover); }
.ah-more { position: relative; }
.ah-more__menu { position: absolute; right: 0; top: 32px; z-index: 20; min-width: 148px; display: flex; flex-direction: column; padding: 4px; border-radius: 8px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 8px 24px rgb(0 0 0 / .14); }
.ah-more__menu button { text-align: left; background: none; border: 0; padding: 6px 8px; border-radius: 6px; font-size: 12px; color: var(--text-primary); cursor: pointer; }
.ah-more__menu button:hover { background: var(--bg-hover); }

/* ---- 第二行读数带：点击读数=单独查看该指标轨道（再点取消回全部）；默认全部指标同图；悬停「+」新建独立轨道 ---- */
.ah-vitals { flex: 0 0 auto; display: flex; align-items: center; gap: 4px 14px; flex-wrap: wrap; min-height: 30px; margin-top: 4px; }
.ah-vital { position: relative; display: inline-flex; align-items: center; height: 26px; border-radius: 8px; color: var(--text-secondary); font-size: 12.5px; white-space: nowrap; }
.ah-vital:hover { background: var(--bg-hover); }
.ah-vital.is-open { background: var(--bg-hover); }
.ah-vital.is-open .ah-vital__label { color: var(--text-primary); }
.ah-vital.is-open .ah-vital__dot { outline: 2px solid color-mix(in srgb, var(--brand-500) 30%, transparent); outline-offset: 2px; }
.ah-vital.is-off { opacity: .55; }
.ah-vital :deep(.el-button.ah-vital__main) { height: 26px; margin: 0; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: inherit; font-size: 12.5px; font-weight: 400; }
.ah-vital :deep(.el-button.ah-vital__main:hover),
.ah-vital :deep(.el-button.ah-vital__main:focus-visible) { background: transparent; color: inherit; }
.ah-vital__inner { display: inline-flex; align-items: center; gap: 6px; }
.ah-vital__dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.ah-vital__label { color: var(--text-secondary); }
.ah-vital__value { color: var(--text-primary); font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-vital :deep(.ah-vital__add) { width: 20px; height: 20px; min-width: 20px; margin-left: -4px; margin-right: 2px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--text-tertiary); font-size: 15px; line-height: 1; opacity: 0; transition: opacity .12s ease; }
.ah-vital:hover :deep(.ah-vital__add), .ah-vital :deep(.ah-vital__add:focus-visible) { opacity: 1; }
.ah-vital :deep(.ah-vital__add:hover) { background: var(--bg-container); color: var(--text-primary); }
.ah-vitals__right { margin-left: auto; display: flex; align-items: center; gap: 6px; }
.ah-vitals__right :deep(.el-button + .el-button) { margin-left: 0; }
.ah-ghost { background: none; border: 0; color: var(--text-secondary); font-size: 12px; cursor: pointer; padding: 2px 4px; }
.ah-ghost:hover { color: var(--text-primary); }
.ah-caret { font-size: 10px; opacity: .7; }
.ah-add { position: relative; }
.ah-add__menu { position: absolute; right: 0; top: 24px; z-index: 20; min-width: 132px; display: flex; flex-direction: column; padding: 4px; border-radius: 8px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 8px 24px rgb(0 0 0 / .14); }
.ah-add__menu button { text-align: left; background: none; border: 0; padding: 5px 8px; border-radius: 6px; font-size: 12px; color: var(--text-primary); cursor: pointer; }
.ah-add__menu button:hover:not(:disabled) { background: var(--bg-hover); }
.ah-add__menu button:disabled { color: var(--text-tertiary); cursor: default; }
.ah-add__on { margin-left: 8px; color: var(--text-tertiary); font-size: 11px; }

/* ---- 上半：轨道图区（自身滚动），透明底 ---- */
.ah-charts { position: relative; flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding-top: 4px; }
/* 单轨/全部指标总览时无内部滚动需求：允许悬停/固定浮层越过图表卡片可见，不被滚动容器裁掉 */
.ah-charts:not(.is-multi) { overflow-y: visible; }
.ah-empty { display: flex; align-items: center; justify-content: center; }
.ah-empty--chart { flex: 1 1 auto; min-height: 200px; }
.ah-empty--procs { flex: 1 1 auto; min-height: 120px; }
/* 图表顶部状态提示：不替换画布，时间轴始终在走时；有数据后只更新 y 轴曲线 */
.ah-msg { flex: 0 0 auto; align-self: center; display: inline-flex; align-items: center; gap: 6px; min-height: 24px; padding: 2px 10px; border: 1px solid var(--border-subtle); border-radius: 999px; background: var(--bg-fill); color: var(--text-secondary); font-size: 11.5px; line-height: 1.4; }
.ah-msg.is-err { color: var(--status-danger); border-color: color-mix(in srgb, var(--status-danger) 35%, var(--border-subtle)); background: color-mix(in srgb, var(--status-danger) 8%, var(--bg-fill)); }
.ah-msg__spin { flex: none; width: 10px; height: 10px; border: 1.5px solid var(--border-default); border-top-color: var(--brand-500); border-radius: 50%; animation: ah-spin .8s linear infinite; }
.ah-msg .ah-msg__btn { padding: 0 2px; font-size: 11.5px; font-weight: 600; }
@keyframes ah-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ah-msg__spin { animation: none; } }

/* 框选后浮出的「放大到所选」 */
.ah-brush { position: absolute; top: 6px; left: 8px; transform: translateX(-50%); z-index: 6; display: inline-flex; align-items: center; gap: 2px; padding: 3px 6px 3px 10px; border-radius: 999px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 6px 18px rgb(0 0 0 / .14); }
.ah-brush :deep(.el-button) { height: 22px; padding: 2px 6px; font-size: 12px; }

.ah-lane { flex: 1 1 auto; min-height: 160px; display: flex; flex-direction: column; border: 1px solid var(--border-default); border-radius: 10px; background: var(--bg-container); padding: 10px 12px 8px; }
.ah-charts.is-multi .ah-lane { flex: 0 0 auto; min-height: 0; }
.ah-charts.is-multi .ah-lane__plot { height: 320px; }
.ah-lane__head { display: flex; align-items: center; gap: 6px; height: 24px; }
.ah-lane__grip { color: var(--text-tertiary); font-size: 11px; letter-spacing: -1px; cursor: default; opacity: .7; }
.ah-lane__dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.ah-lane__name { color: var(--text-secondary); font-size: 12.5px; }
.ah-lane__legend { display: inline-flex; align-items: center; gap: 10px; margin-left: 10px; color: var(--text-tertiary); font-size: 11.5px; white-space: nowrap; }
.ah-lane__legenditem { display: inline-flex; align-items: center; gap: 4px; }
.ah-lane__legenditem i { width: 7px; height: 7px; border-radius: 2px; flex: none; }
.ah-lane__hint { margin-left: auto; color: var(--text-tertiary); font-size: 11px; white-space: nowrap; }
.ah-lane__caret { color: var(--text-tertiary); font-size: 10px; }
.ah-lane__now { color: var(--text-primary); font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-lane .ah-lane__sec { height: 22px; margin-left: 8px; padding: 0 8px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--sec-color) 45%, var(--border-default)); background: color-mix(in srgb, var(--sec-color) 8%, transparent); color: var(--text-secondary); font-size: 11.5px; }
.ah-lane .ah-lane__sec:hover { border-color: color-mix(in srgb, var(--sec-color) 60%, var(--border-default)); background: color-mix(in srgb, var(--sec-color) 14%, transparent); color: var(--text-primary); }
.ah-lane__sec__inner { display: inline-flex; align-items: center; gap: 5px; }
.ah-lane__secdot { width: 7px; height: 7px; border-radius: 2px; background: var(--sec-color); }
.ah-lane__sec b { color: var(--text-primary); font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-lane__secaxis { color: var(--text-tertiary); font-size: 10.5px; }
.ah-lane__secdel { color: var(--text-tertiary); font-size: 13px; line-height: 1; }
.ah-lane__sec:hover .ah-lane__secdel { color: var(--status-danger); }
.ah-lane .ah-lane__x { margin-left: auto; min-width: 20px; padding: 0 4px; height: 22px; font-size: 15px; line-height: 1; flex: 0 0 auto; }
.ah-lane__plotwrap { position: relative; flex: 1 1 auto; min-height: 0; }
.ah-lane__plot { height: 100%; min-height: 200px; }
.ah-lane__sel { position: absolute; top: 0; bottom: 0; z-index: 2; pointer-events: none; background: color-mix(in srgb, var(--brand-500) 16%, transparent); border-left: 1px solid var(--brand-500); border-right: 1px solid var(--brand-500); }
.ah-hover-dot { position: absolute; z-index: 3; width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border-radius: 50%; pointer-events: none; box-shadow: 0 0 0 1.5px var(--bg-container); }
.ah-pinned-tip { position: absolute; z-index: 5; min-width: 190px; max-width: 240px; padding: 8px 10px; border-radius: 8px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 6px 20px rgb(0 0 0 / .12); font-size: 12px; pointer-events: none; }
.ah-pin { position: absolute; top: 0; bottom: 0; width: 0; z-index: 4; border-left: 1px solid var(--argus-cpu, var(--brand-500)); pointer-events: none; }
.ah-pin__icon { position: absolute; top: 0; left: -11px; width: 22px; height: 22px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: var(--argus-cpu, var(--brand-500)); color: var(--text-inverse, var(--bg-container)); box-shadow: 0 0 0 2px var(--bg-container); cursor: pointer; pointer-events: auto; }
.ah-pin__icon:hover { filter: brightness(1.08); }
.ah-pin__icon svg { width: 13px; height: 13px; display: block; }
/* 图表底部的窗口选择与「现在」浮在画布左下/右下，与迷你进度条同行 */
.ah-lane__range { position: absolute; left: 4px; bottom: 4px; width: 96px; z-index: 4; display: inline-flex; }
.ah-lane__range :deep(.el-select) { width: 100%; }
.ah-lane .ah-lane__nowbtn { position: absolute; right: 8px; bottom: 5px; height: 22px; padding: 0 6px; z-index: 4; color: var(--text-secondary); font-size: 12px; }
.ah-lane .ah-lane__nowbtn:hover { color: var(--text-primary); background: var(--bg-hover); }

/* ---- 拖拽分隔条（图表区 ↔ 最新的进程） ---- */
.ah-split { flex: 0 0 auto; height: 14px; display: flex; align-items: center; justify-content: center; cursor: row-resize; touch-action: none; }
.ah-split__bar { width: 44px; height: 4px; border-radius: 2px; background: var(--border-default); transition: background .12s ease; }
.ah-split:hover .ah-split__bar { background: var(--text-tertiary); }

/* ---- 下半：最新的进程（卡片区块：koi 卡片底 + 细边框，页面外底仍透明） ---- */
.ah-procs { flex: 0 0 auto; display: flex; flex-direction: column; min-height: 140px; box-sizing: border-box; padding: 10px 12px 8px; border: 1px solid var(--border-default); border-radius: 10px; background: var(--bg-container); }
.ah-procs__head { flex: 0 0 auto; display: flex; align-items: center; gap: 10px; padding: 0 0 8px; }
.ah-procs__head strong { font-size: 13px; color: var(--text-primary); }
.ah-procs__interval { color: var(--text-tertiary); font-size: 11.5px; white-space: nowrap; }
.ah-procs__filter { color: var(--text-tertiary); font-size: 11.5px; font-weight: 400; white-space: nowrap; }

/* ---- 进程观察：观察对象选择条（与历史页同一 UI，仅过滤到所选 PID 及其子进程） ---- */
.ah-obs { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; min-height: 30px; margin-top: 4px; flex-wrap: wrap; }
.ah-obs__label { color: var(--text-secondary); font-size: 12px; }
.ah-obs__list { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ah-obs__list :deep(.el-button + .el-button) { margin-left: 0; }
.ah-obs__list .ah-obschip { height: 26px; padding: 0 10px 0 6px; border-radius: 8px; font-size: 12px; }
.ah-obs__list .ah-obschip.on { font-weight: 600; }
.ah-obschip__inner { display: inline-flex; align-items: center; gap: 6px; }
.ah-obschip .ah-tile { margin: 0; }
.ah-obschip__pid { color: var(--text-tertiary); font-size: 11px; font-variant-numeric: tabular-nums; }
.ah-obschip.on .ah-obschip__pid { color: var(--text-secondary); }
.ah-obs__empty { color: var(--text-tertiary); font-size: 12px; }
.ah-obs__path { color: var(--text-tertiary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 360px; }
.ah-procseg { flex: 0 0 auto; }
.ah-colbtn { flex: 0 0 auto; }
.ah-procs__search { margin-left: auto; display: inline-flex; align-items: center; width: 190px; flex: 0 0 auto; }
.ah-procs__search :deep(.el-input) { width: 100%; }
/* ---- 「列」下拉菜单（此刻 / 区间 各自一套显示列，复刻 Argus 列菜单） ---- */
.ah-colwrap { position: relative; flex: 0 0 auto; }
.ah-colwrap .ah-ghost { padding: 2px 6px; border-radius: 6px; }
.ah-colwrap .ah-ghost:hover { background: var(--bg-hover); }
.ah-colmenu { position: absolute; right: 0; top: 28px; z-index: 40; width: 206px; padding: 8px 0 6px; border-radius: 10px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 10px 28px rgb(0 0 0 / .16); }
.ah-colmenu__title { padding: 0 14px 8px; color: var(--text-tertiary); font-size: 12px; text-align: center; }
.ah-colmenu__item { display: flex; align-items: center; gap: 8px; width: 100%; height: 28px; padding: 0 14px; border: 0; background: transparent; color: var(--text-primary); font-size: 12.5px; text-align: left; cursor: pointer; white-space: nowrap; }
.ah-colmenu__item:hover { background: var(--bg-hover); }
.ah-colmenu__check { width: 14px; flex: none; color: var(--text-primary); font-size: 12px; line-height: 1; }
.ah-colmenu__item.is-on { font-weight: 500; }
.ah-colmenu__item--reset { color: var(--text-primary); }
.ah-colmenu__sep { height: 1px; margin: 6px 0; background: var(--border-default); }
.ah-procs__body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
/* ---- 进程表：官方 ReTable（vxe 引擎），与进程页同款表格、热度与列宽拖拽 ---- */
.ah-ptable { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.ah-ptable.is-fullwidth :deep(.vxe-table) { width: 100% !important; }
.ah-ptable :deep(.re-table) { flex: 1 1 auto; min-height: 0; background: transparent; }
.ah-ptable :deep(.vxe-table) { font-size: 12px; color: var(--text-primary); background: transparent; }
.ah-ptable :deep(.vxe-table--header-wrapper),
.ah-ptable :deep(.vxe-table--header),
.ah-ptable :deep(.vxe-table--header-inner-wrapper) {
  background: var(--bg-container) !important;
  background-image: none !important;
  border: 0 !important;
  box-shadow: none !important;
}
.ah-ptable :deep(.vxe-table--header-border-line) { display: none !important; }
.ah-ptable :deep(.vxe-header--column) {
  height: 34px; padding: 0; background-color: var(--bg-container);
  border-right-color: var(--bg-container); border-left-color: var(--bg-container);
  border-bottom: 1px solid var(--bg-container); cursor: pointer; color: var(--text-tertiary);
}
.ah-ptable :deep(.vxe-header--column .vxe-cell) { height: 34px; padding: 0 8px; display: flex; align-items: center; }
.ah-ptable :deep(.vxe-header--column .vxe-cell--wrapper) { width: 100%; display: flex; }
.ah-ptable :deep(.vxe-header--column .vxe-cell--title) { max-width: 100%; }
.ah-ptable :deep(.vxe-cell--col-resizable) { border-color: transparent; background: transparent; }
.ah-ptable :deep(.vxe-cell--col-resizable:hover),
.ah-ptable :deep(.vxe-cell--col-resizable.active) { background: color-mix(in srgb, var(--brand-500) 26%, transparent); }
.ah-hd { display: flex; align-items: center; max-width: 100%; line-height: 15px; white-space: nowrap; color: var(--text-tertiary); }
.ah-hd--l { justify-content: flex-start; margin-right: auto; }
.ah-hd:not(.ah-hd--l) { justify-content: flex-end; margin-left: auto; }
.ah-hd i { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-style: normal; font-size: 11px; }
.ah-hd.is-on i { color: var(--text-primary); font-weight: 600; }
.ah-ptable :deep(.vxe-header--column:hover) .ah-hd i { color: var(--text-primary); }
.ah-sort { margin-left: 2px; font-size: 9px; font-style: normal; color: var(--brand-500); }
.ah-ptable :deep(.vxe-body--row) { height: 28px; background-color: var(--bg-container); }
.ah-ptable :deep(.vxe-body--row:hover),
.ah-ptable :deep(.vxe-table--render-default .vxe-body--row.row--hover) { background-color: var(--bg-hover); }
.ah-ptable :deep(.vxe-body--column) { padding: 0; height: 28px; background-color: transparent; }
.ah-ptable :deep(.vxe-body--column .vxe-cell) { height: 28px; padding: 0; line-height: 28px; }
.ah-ptable :deep(.vxe-body--column .vxe-cell--wrapper) { display: block; width: 100%; overflow: hidden; }
/* 无边框表格：去掉 vxe 外框线与数据行底线；表头下缘保留一条可见分隔线 */
.ah-ptable :deep(.vxe-table--border-line) { display: none; }
.ah-ptable :deep(.vxe-table--render-default.border--full .vxe-body--column),
.ah-ptable :deep(.vxe-body--column) { border: 0; }
.ah-ptable :deep(.vxe-table--render-default.border--full .vxe-header--column),
.ah-ptable :deep(.vxe-header--column) {
  /* 表头无边框线：边线宽度保留（列宽拖拽手柄几何不变），颜色全部改成底色 */
  border-top: 0 !important;
  border-left: 1px solid var(--bg-container) !important;
  border-right: 1px solid var(--bg-container) !important;
  border-bottom: 1px solid var(--bg-container) !important;
}
.ah-ptable :deep(.vxe-header--column),
.ah-ptable :deep(.vxe-body--column) { background-image: none !important; }
.ah-ptable :deep(.vxe-body--column .vxe-cell--wrapper) { display: block; width: 100%; overflow: hidden; text-align: left; }
.ah-cell { display: flex; align-items: center; justify-content: flex-end; gap: 0; width: 100%; height: 28px; margin: 0; padding: 0 7px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-variant-numeric: tabular-nums; color: var(--text-primary); box-sizing: border-box; }
.ah-cell--name { justify-content: flex-start; gap: 4px; text-align: left; }
.ah-cell--name .ah-table__proc { flex: 0 0 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 62%; }
.ah-cell--name .ah-table__sub { flex: 0 0 auto; }
.ah-cell--name .ah-table__desc { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ah-cell--trend { justify-content: flex-start; padding-left: 4px; }
.ah-cell--l { justify-content: flex-start; }

/* ---- 行：图标 + 子进程展开 ---- */
.ah-expand { flex: 0 0 16px; width: 16px; height: 16px; display: inline-grid; place-items: center; padding: 0; margin-right: 2px; border: 0; background: none; cursor: pointer; vertical-align: -3px; }
.ah-expand i { width: 0; height: 0; border-left: 5px solid var(--text-tertiary); border-top: 4px solid transparent; border-bottom: 4px solid transparent; transition: transform .12s ease; }
.ah-expand i.open { transform: rotate(90deg); }
.ah-expand:disabled { opacity: .35; cursor: default; }
.ah-expand.is-leaf { visibility: hidden; }
.ah-tile { flex: none; display: inline-grid; place-items: center; width: 16px; height: 16px; margin: 0 6px 0 2px; border-radius: 4px; vertical-align: -3px; background: hsl(var(--tile-hue, 210) 70% 92%); color: hsl(var(--tile-hue, 210) 55% 34%); font-size: 9px; font-style: normal; font-weight: 600; overflow: hidden; }
.ah-tile svg { width: 11px; height: 11px; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linecap: round; stroke-linejoin: round; }
.ah-tile img { width: 12px; height: 12px; object-fit: contain; }
.ah-tile--blank { visibility: hidden; }
.ah-table__childnote { padding-left: 0; color: var(--text-tertiary); font-size: 12px; }
.ah-table__childnote.is-err { color: var(--status-danger); }
.ah-table__proc { color: var(--text-primary); }
.ah-table__sub { color: var(--text-tertiary); font-size: 11px; margin-left: 2px; }
.ah-table__desc { color: var(--text-tertiary); }
.ah-cell--name.is-child { padding-left: 30px; }
.ah-spark { width: 56px; height: 18px; vertical-align: middle; }
.ah-spark__line { fill: none; stroke: var(--argus-mem); stroke-width: 1.3; }
.ah-spark__area { fill: color-mix(in srgb, var(--argus-mem) 16%, transparent); stroke: none; }
.ah-power { display: inline-block; min-width: 36px; text-align: center; padding: 1px 6px; border-radius: 4px; font-size: 11px; color: var(--text-secondary); background: transparent; }
.ah-power.is-mid { background: color-mix(in srgb, var(--status-warning) 16%, transparent); color: var(--text-primary); }
.ah-power.is-high { background: color-mix(in srgb, var(--status-warning) 34%, transparent); color: var(--text-primary); }
.ah-power.is-vhigh { background: color-mix(in srgb, var(--pulse-alarm) 30%, transparent); color: var(--text-primary); }
.ah-power.is-low { background: var(--bg-hover); }
.ah-power.is-none { color: var(--text-tertiary); }

/* ---- 脚注（仅在有历史数据时显示） ---- */
.ah-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; padding-top: 6px; color: var(--text-tertiary); font-size: 12px; }
</style>
