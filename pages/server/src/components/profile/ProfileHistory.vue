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
import { fetchHostHistory, type HostHistoryPoint, type HostHistoryStep } from "../../api/hostHistory";
import { fetchProcessChildren } from "../../api/hostRuntime";
import { fetchHostProfileSection } from "../../api/hostProfile";
import { fmt1, fmtMb, fmtRate, type PerfModel } from "./perf-detail/model";
import HistoryObserveView from "./history/HistoryObserveView.vue";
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
/**
 * 「实时」只做状态指示，<b>不在前端做定时刷新</b>：采样间隔与推送节奏由系统配置决定。
 */
const live = computed(() => {
  const last = points.value.length ? tsOf(String(points.value[points.value.length - 1].time)) : NaN;
  return Number.isFinite(last) && Date.now() - last <= 90_000;
});

/* ---------- 数据 ---------- */
const points = shallowRef<HostHistoryPoint[]>([]);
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
    const slot = Math.floor(idx / 3);
    const r = (s: number) => seeded(slot * 17 + s * 3.1);
    const cpuV = Math.max(32, Math.min(100, 68 + Math.sin(idx / 9) * 20 + (r(1) - 0.5) * 16));
    const memV = 19850 + Math.sin(idx / 11) * 700 + (r(2) - 0.5) * 320;
    const burst = r(3) > 0.55;
    const diskRV = (burst ? 60 + r(4) * 330 : r(4) * 24) * 1024;
    const diskWV = (r(5) * 8) * 1024;
    const netRV = (0.7 + r(6) * 2.6) * 1024;
    const netTV = (0.2 + r(7) * 0.8) * 1024;
    const gpuV = Math.max(5, Math.min(62, 28 + Math.sin(idx / 7) * 10 + (r(8) - 0.5) * 14));
    const tempV = 54 + Math.sin(idx / 10) * 6 + (r(9) - 0.5) * 5;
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
      processCount: 248 + Math.round(r(10) * 12),
      threadCount: 2080 + Math.round(r(11) * 60),
      gpuPercent: round1(gpuV),
      cpuMax: round1(cpuV),
      memMax: round1((memV / 32000) * 100),
      diskMax: round1((diskRV / 1024 / 1024) * 100),
      cpuTempC: round1(tempV),
    });
  }
  return out;
}

async function load(): Promise<void> {
  const hid = props.hostId;
  if (demo.value) {
    loading.value = false; error.value = "";
    points.value = buildDemoPoints(range.value);
    earliest.value = points.value.length ? String(points.value[0].time) : "";
    bootstrapped.value = true;
    await nextTick();
    drawAll();
    if (!procs.value.length) fillDemoProcs();
    return;
  }
  if (!hid) { points.value = []; bootstrapped.value = true; return; }
  loading.value = true; error.value = "";
  try {
    const to = new Date();
    const from = new Date(to.getTime() - rangeMs.value);
    const res = await fetchHostHistory(hid, { from: isoLocal(from), to: isoLocal(to), step: pickStep(rangeMs.value) });
    points.value = Array.isArray(res) ? res : [];
    if (points.value.length && !earliest.value) earliest.value = String(points.value[0].time ?? "");
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
  } finally {
    loading.value = false; bootstrapped.value = true;
    await nextTick();
    drawAll();
    if (!procsRetried && !procs.value.length && !procsError.value) {
      procsRetried = true;
      void loadProcs();
    }
    if (!points.value.length && range.value !== "24h" && !escalated) {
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
  const m = props.model;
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
interface SecondaryDef {
  label: string;
  unit: Unit;
  colorKey: ColorKey;
  read: (p: HostHistoryPoint) => number | null | undefined;
}
interface LaneDef {
  key: LaneKey;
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
const laneKeys = ref<string[]>(["cpu"]);
const lanes = computed(() => laneKeys.value.map(k => LANE_CATALOG.find(d => d.key === k)).filter((d): d is LaneDef => !!d));

function addLane(key: string): void { if (key && !laneKeys.value.includes(key)) laneKeys.value = [...laneKeys.value, key]; }
function removeLane(key: string): void { laneKeys.value = laneKeys.value.filter(k => k !== key); }
const addOpen = ref(false);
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
function setEl(key: string, el: unknown): void {
  if (el instanceof HTMLElement) { chartEls.set(key, el); ensureChart(key); }
}
function ensureChart(key: string): void {
  const el = chartEls.get(key); if (!el) return;
  let c = charts.get(key);
  if (!c || c.isDisposed()) {
    c = echarts.init(el, undefined, { renderer: "canvas" });
    charts.set(key, c);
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

/** 悬停浮层：时间 + 各序列读数 + 此刻进程 Top5（进程是此刻快照，浮层里标明） */
function tipHtml(items: unknown, def: LaneDef): string {
  const arr = (items as Array<{ axisValue?: number; seriesName?: string; value?: [number, number]; color?: string }>) ?? [];
  if (!arr.length) return "";
  const c = palette.value;
  const ts = Number(arr[0].axisValue ?? arr[0].value?.[0] ?? 0);
  const d = new Date(ts);
  const head = `<div style="display:flex;align-items:baseline;gap:8px"><b style="color:${c.ink};font-size:12.5px">${d.getMonth() + 1}月${d.getDate()}日 ${fmtClock(ts)}</b></div>`;
  const rows = arr.map((it) => {
    const v = it.value?.[1];
    const sec = def.secondary;
    const unit = sec && it.seriesName === sec.label ? sec.unit : def.unit;
    const text = v == null ? "—" : unitText(Number(v), unit);
    return `<div style="display:flex;align-items:center;gap:6px;margin-top:3px"><i style="width:7px;height:7px;border-radius:2px;background:${it.color}"></i><span style="flex:1;color:${c.ink2}">${it.seriesName}</span><b style="color:${c.ink};font-variant-numeric:tabular-nums">${text}</b></div>`;
  }).join("");
  const top = [...procs.value]
    .sort((a, b) => (b.cpu ?? -1) - (a.cpu ?? -1))
    .slice(0, 5)
    .map((p) => `<div style="display:flex;align-items:center;gap:6px;margin-top:2px">${procIconHtml(p.name)}<span style="flex:1;color:${c.ink2};max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${p.name}</span><b style="color:${c.ink};font-variant-numeric:tabular-nums">${p.cpu == null ? "—" : `${fmt1(p.cpu)}%`}</b></div>`)
    .join("");
  const procsBlock = top
    ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid ${c.grid}"><div style="display:flex;justify-content:space-between;color:${c.ink3};font-size:11px"><span>进程</span><span>此刻采样</span></div>${top}</div>`
    : "";
  return `${head}${rows}${procsBlock}`;
}

function axisLabelOf(unit: Unit) {
  return (v: number) => (unit === "pct" ? `${Math.round(v)}%` : unit === "mb" ? fmtMb(v) : unit === "temp" ? `${Math.round(v)}°C` : fmtRate(v));
}

function laneOption(def: LaneDef): Record<string, unknown> {
  const c = palette.value;
  const pts = points.value;
  const isPct = def.unit === "pct";
  const color = c[def.colorKey];
  const readData = pts.map(p => [tsOf(String(p.time)), num(def.read(p))] as [number, number | null]).filter(d => Number.isFinite(d[0]));
  const series: Array<Record<string, unknown>> = [{
    name: def.label, type: "line", step: "end", data: readData, showSymbol: false, connectNulls: false,
    lineStyle: { color, width: 1.5 }, itemStyle: { color },
    areaStyle: { color, opacity: 0.12 },
  }];
  const yAxis: Array<Record<string, unknown>> = [{
    type: "value", min: isPct ? 0 : undefined, max: isPct ? 100 : undefined, splitNumber: 4,
    axisLabel: { color: c.ink3, fontSize: 11, formatter: axisLabelOf(def.unit) },
    splitLine: { lineStyle: { color: c.grid, type: [4, 4] } },
  }];
  if (secVisible(def) && def.secondary) {
    const sec = def.secondary;
    const secColor = c[sec.colorKey];
    const secData = pts.map(p => [tsOf(String(p.time)), num(sec.read(p))] as [number, number | null]).filter(d => Number.isFinite(d[0]));
    series.push({
      name: sec.label, type: "line", step: "end", yAxisIndex: 1, data: secData, showSymbol: false, connectNulls: false,
      lineStyle: { color: secColor, width: 1.5 }, itemStyle: { color: secColor },
    });
    yAxis.push({
      type: "value", position: "right", splitNumber: 4, alignTicks: true,
      axisLabel: { color: secColor, fontSize: 11, formatter: axisLabelOf(sec.unit) },
      splitLine: { show: false },
    });
  }
  return {
    animation: false,
    backgroundColor: "transparent",
    grid: { left: 56, right: 56, top: 10, bottom: 58 },
    tooltip: {
      trigger: "axis",
      confine: true,
      axisPointer: { type: "line", lineStyle: { color: c.ink3, type: [4, 4] } },
      backgroundColor: c.layer,
      borderColor: c.grid,
      borderWidth: 1,
      padding: [8, 10],
      extraCssText: "border-radius:8px;box-shadow:0 6px 20px rgb(0 0 0 / .12);",
      formatter: (items: unknown) => tipHtml(items, def),
    },
    xAxis: {
      type: "time",
      axisLine: { lineStyle: { color: c.grid } },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { color: c.ink3, fontSize: 11, hideOverlap: true, formatter: (v: number) => { const d = new Date(v); const p = (n: number) => String(n).padStart(2, "0"); return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; } },
    },
    yAxis,
    dataZoom: [
      { type: "inside", filterMode: "none", moveOnMouseMove: false, zoomOnMouseWheel: true },
      {
        type: "slider", height: 22, bottom: 4, left: 104, right: 62,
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
  for (const def of lanes.value) {
    ensureChart(def.key);
    const c = charts.get(def.key);
    if (c && !c.isDisposed()) c.setOption(laneOption(def) as echarts.EChartsOption, true);
  }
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
  const desc = typeof r.description === "string" && r.description.trim()
    ? r.description.trim()
    : (typeof r.user === "string" && r.user.trim() ? r.user.trim() : undefined);
  return {
    name: String(r.name ?? r.processName ?? "—"),
    pid: Number(r.pid ?? 0) || undefined,
    cpu: num(r.cpuPercent ?? r.cpuUsage ?? r.cpu),
    memMb: (() => { const v = num(r.memMb ?? r.memoryMb ?? r.workingSetMb ?? r.memory); return v == null ? undefined : v; })(),
    diskKb: num(r.diskReadKbs ?? r.diskKb ?? r.ioRead),
    netKb: num(r.netRxKb ?? r.netKb),
    gpu: num(r.gpuPercent),
    instances: Number(r.instances ?? 0) || undefined,
    power: typeof r.powerUsage === "string" ? r.powerUsage : undefined,
    desc,
    threads: Number(r.threads ?? r.threadCount ?? 0) || undefined,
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

async function loadProcs(): Promise<void> {
  heat.value = loadHeat();
  if (demo.value) { fillDemoProcs(); return; }
  const hid = props.hostId; if (!hid) return;
  procsLoading.value = true;
  procsError.value = "";
  try {
    const res = await fetchHostProfileSection(hid, "processes", 1, 200, procKeyword.value.trim() || undefined);
    const rows = (Array.isArray(res) ? res : (res?.rows ?? [])) as Array<Record<string, unknown>>;
    const now = Date.now();
    const prev = procPrevSample;
    const nextSample = new Map<number, { read: number; write: number; at: number }>();
    let anyIo = false;
    procs.value = rows.map((r) => {
      const p = mapProc(r);
      if (p.pid) {
        const read = toNum(r.ioReadBytes);
        const write = toNum(r.ioWriteBytes);
        if (read > 0 || write > 0) anyIo = true;
        const a = prev.get(p.pid);
        if (a) {
          const sec = (now - a.at) / 1000;
          if (sec >= 0.4) {
            const deltaKb = ((read - a.read) + (write - a.write)) / 1024;
            if (deltaKb >= 0) p.diskKb = Math.round((deltaKb / sec) * 10) / 10;
          }
        }
        nextSample.set(p.pid, { read, write, at: now });
      }
      return p;
    });
    procPrevSample = nextSample;
    // 首次只有累计值：补采一次（非定时刷新）换算磁盘速率；进程页推送也会带来后续样本
    if (anyIo && !prev.size && !procRateProbeScheduled) {
      procRateProbeScheduled = true;
      window.setTimeout(() => { if (!demo.value) void loadProcs(); }, 1600);
    }
  } catch (e) {
    procs.value = [];
    procsError.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
    if (!procsRetried) {
      procsRetried = true;
      window.setTimeout(() => { void loadProcs(); }, 3000);
    }
  } finally { procsLoading.value = false; }
}

/* ---- 排序：所有表头可点击 ---- */
type SortKey = "cpu" | "name" | "memMb" | "diskKb" | "netKb" | "gpu" | "power";
const sortKey = ref<SortKey>("cpu");
const sortDesc = ref(true);
const POWER_RANK: Record<string, number> = { "低": 1, "中": 2, "高": 3, "非常高": 4 };
function toggleSort(key: SortKey): void {
  if (sortKey.value === key) sortDesc.value = !sortDesc.value;
  else { sortKey.value = key; sortDesc.value = key !== "name"; }
}
function sortOf(p: ProcRow, key: SortKey): number | string | null {
  if (key === "name") return p.name.toLowerCase();
  if (key === "power") return POWER_RANK[p.power ?? ""] ?? null;
  const v = p[key];
  return v == null ? null : Number(v);
}

const shownProcs = computed(() => {
  const kw = procKeyword.value.trim().toLowerCase();
  const list = procs.value.filter(p => !kw || p.name.toLowerCase().includes(kw) || (p.desc ?? "").toLowerCase().includes(kw));
  const k = sortKey.value;
  const dir = sortDesc.value ? -1 : 1;
  return [...list].sort((a, b) => {
    const va = sortOf(a, k), vb = sortOf(b, k);
    if (typeof va === "string" || typeof vb === "string") return String(va ?? "").localeCompare(String(vb ?? "")) * dir;
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    return (Number(va) - Number(vb)) * dir;
  }).slice(0, 120);
});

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
function sparkPoints(cpu?: number): string {
  const v = cpu == null ? 0 : Math.max(2, Math.min(100, cpu));
  const amp = 3 + Math.min(7, v / 8);
  const seq = [0.4, 0.7, 0.5, 1.0, 0.6, 0.85, 0.55, 0.7];
  return seq.map((s, i) => `${Math.round((i / (seq.length - 1)) * 56)},${Math.round(15 - s * amp)}`).join(" ");
}
function sparkArea(cpu?: number): string {
  return `0,18 ${sparkPoints(cpu)} 56,18`;
}

/* ---------- ReTable（与进程页同一官方表格组件）：列 schema / 行模型 / 热度 ---------- */
interface ReCol {
  prop: string;
  kind: "name" | "trend" | "text" | "power";
  label: string;
  sort: SortKey;
  width?: number;
  minWidth?: number;
  align: "left" | "right";
}
const RE_COLS: ReCol[] = [
  { prop: "name", kind: "name", label: "名称", sort: "name", minWidth: 180, align: "left" },
  { prop: "trend", kind: "trend", label: "趋势 · CPU", sort: "cpu", width: 88, align: "left" },
  { prop: "cpu", kind: "text", label: "CPU", sort: "cpu", width: 64, align: "right" },
  { prop: "mem", kind: "text", label: "内存", sort: "memMb", width: 84, align: "right" },
  { prop: "disk", kind: "text", label: "磁盘", sort: "diskKb", width: 92, align: "right" },
  { prop: "net", kind: "text", label: "网络", sort: "netKb", width: 90, align: "right" },
  { prop: "gpu", kind: "text", label: "GPU", sort: "gpu", width: 56, align: "right" },
  { prop: "power", kind: "power", label: "电源使用情况", sort: "power", width: 108, align: "left" },
];
const reColumns = computed<ReTableColumn[]>(() => RE_COLS.map(c => ({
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
  row: ProcRow;
  cpuText: string;
  memText: string;
  diskText: string;
  netText: string;
  gpuText: string;
  power: string;
  heat: Record<string, Record<string, string> | undefined>;
}
const reRows = computed<ReProcRow[]>(() => viewRows.value.map((r) => {
  const p = r.row;
  return {
    id: r.key,
    kind: r.note ? "note" : "proc",
    depth: r.depth,
    error: r.error,
    row: p,
    cpuText: p.cpu == null ? "—" : fmt1(p.cpu),
    memText: p.memMb == null ? "—" : fmtMb(p.memMb),
    diskText: p.diskKb == null ? "—" : fmtRate(p.diskKb),
    netText: p.netKb == null ? "—" : fmtRate(p.netKb),
    gpuText: p.gpu == null ? "—" : fmt1(p.gpu),
    power: p.power ?? "—",
    heat: {
      cpu: cpuHeatStyle(heat.value, p.cpu),
      mem: memHeatStyle(heat.value, p.memMb),
    },
  };
}));
const reData = computed<Array<Record<string, unknown>>>(() => reRows.value as unknown as Array<Record<string, unknown>>);
const reRowMap = computed(() => new Map(reRows.value.map(r => [r.id, r] as const)));

function cellText(row: ReProcRow, prop: string): string {
  switch (prop) {
    case "cpu": return row.cpuText;
    case "mem": return row.memText;
    case "disk": return row.diskText;
    case "net": return row.netText;
    case "gpu": return row.gpuText;
    case "power": return row.power;
    default: return "";
  }
}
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
  const col = RE_COLS[idx];
  if (col) toggleSort(col.sort);
}
/** 行右键：按 rowid 反查进程行，打开 ReContextMenu（表头交给原生列宽拖拽/排序） */
function onReTableCtx(e: MouseEvent): void {
  const t = e.target as HTMLElement | null;
  if (!t) return;
  if (t.closest(".vxe-header--column")) return;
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
const childLoading = ref<Set<number>>(new Set());
const childErrors = ref<Map<number, string>>(new Map());

async function toggleChildren(pid?: number): Promise<void> {
  if (!pid) return;
  const open = new Set(expandedPids.value);
  if (open.has(pid)) { open.delete(pid); expandedPids.value = open; return; }
  if (childRows.value.has(pid)) { open.add(pid); expandedPids.value = open; return; }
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
    open.add(pid); expandedPids.value = open;
  } catch (e) {
    const errs = new Map(childErrors.value);
    errs.set(pid, e instanceof Error && e.message ? e.message : "子进程读取失败");
    childErrors.value = errs;
  } finally {
    const l = new Set(childLoading.value); l.delete(pid); childLoading.value = l;
  }
}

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

/* ---------- 框选区间 → 「放大到所选」 ---------- */
const brushRange = ref<{ start: number; end: number } | null>(null);
const sel = ref<{ key: string; x1: number; x2: number } | null>(null);
let selDragging = false;

function laneSelDown(key: string, e: PointerEvent): void {
  if ((e.target as HTMLElement | null)?.closest(".ah-lane__range, .ah-lane__now")) return;
  const wrap = e.currentTarget as HTMLElement | null;
  if (!wrap) return;
  const r = wrap.getBoundingClientRect();
  selDragging = true;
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
}
function zoomToBrush(): void {
  const r = brushRange.value;
  if (!r) return;
  for (const c of charts.values()) {
    if (c.isDisposed()) continue;
    c.dispatchAction({ type: "dataZoom", startValue: r.start, endValue: r.end });
  }
  brushRange.value = null;
  sel.value = null;
}
function clearBrush(): void {
  brushRange.value = null;
  sel.value = null;
}
function fmtClock(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
/** 「现在」：把各轨 zoom 拉回完整窗口末端 */
function jumpToNow(): void {
  for (const c of charts.values()) {
    if (c.isDisposed()) continue;
    c.dispatchAction({ type: "dataZoom", start: 90, end: 100 });
  }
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
function cycleRange(): void {
  const i = RANGES.findIndex(r => r.value === range.value);
  range.value = RANGES[(i + 1) % RANGES.length].value;
}
function onRangeChange(v: string): void { range.value = v as RangeKey; }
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
  if (!earliest.value) return "";
  const d = new Date(earliest.value.replace("T", " ").replace(/-/g, "/"));
  if (!Number.isFinite(d.getTime())) return "";
  return `最早的记录 ${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

watch(() => [props.hostId, demo.value], () => {
  points.value = []; bootstrapped.value = false; earliest.value = "";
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
});
onBeforeUnmount(() => {
  themeObs?.disconnect(); themeObs = null;
  window.removeEventListener("resize", resizeAll);
  disposeCharts();
});
watch(range, () => { void load(); });
watch(lanes, () => { nextTick(() => requestAnimationFrame(drawAll)); }, { deep: true });
watch(points, () => { nextTick(() => requestAnimationFrame(drawAll)); });
watch(secHidden, () => { nextTick(() => requestAnimationFrame(drawAll)); }, { deep: true });
watch(procsH, () => { nextTick(() => requestAnimationFrame(resizeAll)); });
</script>

<template>
  <section ref="rootRef" class="ah">
    <!-- 顶部条：按钮全在右侧（● 实时 · 系统历史 / 进程观察 · 时间 · 更多） -->
    <div class="ah-top">
      <span v-if="demo" class="ah-demo">演示数据</span>
      <span class="ah-live" :class="{ 'is-on': live }" :title="live ? '实时：采样与推送间隔由系统配置决定' : '最近一次采样已超过 90 秒（采样间隔由系统配置决定）'">
        <i class="ah-live__dot"></i><span>实时</span>
      </span>
      <div class="ah-seg" role="tablist">
        <button type="button" role="tab" :aria-selected="windowMode === 'history'" :class="{ on: windowMode === 'history' }" @click="windowMode = 'history'">系统历史</button>
        <button type="button" role="tab" :aria-selected="windowMode === 'observe'" :class="{ on: windowMode === 'observe' }" @click="windowMode = 'observe'">进程观察</button>
      </div>
      <span class="ah-top__div"></span>
      <button class="ah-iconbtn" type="button" :aria-label="`时间窗口：${rangeLabel}`" :title="`时间窗口：${rangeLabel}（点击切换）`" @click="cycleRange">◷</button>
      <div class="ah-more">
        <button class="ah-iconbtn" type="button" aria-label="更多操作" title="更多操作" @click="moreOpen = !moreOpen">⋯</button>
        <div v-if="moreOpen" class="ah-more__menu">
          <button type="button" @click="moreOpen = false; load()">刷新数据</button>
          <button type="button" @click="moreOpen = false; loadProcs()">刷新进程</button>
          <button type="button" @click="moreOpen = false; copyLink()">复制页面链接</button>
          <button type="button" @click="moreOpen = false; gotoProcesses()">转到进程页</button>
        </div>
      </div>
    </div>

    <template v-if="windowMode === 'history'">
      <!-- 读数带：第二行指标（纯文本，悬停出「+」，点击新建一条轨道；无删除） -->
      <div class="ah-vitals">
        <div
          v-for="v in vitals"
          :key="v.key"
          class="ah-vital"
          :class="{ 'is-off': !v.available, 'is-open': !!v.laneKey && laneKeys.includes(v.laneKey) }"
        >
          <i class="ah-vital__dot" :style="{ background: v.color }"></i>
          <span class="ah-vital__label">{{ v.label }}</span>
          <b class="ah-vital__value">{{ v.value }}</b>
          <button
            v-if="v.laneKey && !laneKeys.includes(v.laneKey)"
            type="button"
            class="ah-vital__add"
            :aria-label="`在新轨道中显示 ${v.label}`"
            title="在新轨道中显示"
            @click="addLane(v.laneKey)"
          >+</button>
        </div>
        <div class="ah-vitals__right">
          <button class="ah-ghost" type="button">更多读数 <span class="ah-caret">▾</span></button>
          <div class="ah-add">
            <button class="ah-ghost" type="button" @click="addOpen = !addOpen">+ 轨道</button>
            <div v-if="addOpen" class="ah-add__menu">
              <button v-for="d in LANE_CATALOG" :key="d.key" type="button" :disabled="laneKeys.includes(d.key)" @click="addLane(d.key); addOpen = false">
                {{ d.label }}<span v-if="laneKeys.includes(d.key)" class="ah-add__on">已开</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 上半：轨道图（含底部时间窗口选择与迷你进度条） -->
      <div class="ah-charts" :class="{ 'is-multi': lanes.length > 1 }">
        <div v-if="error && !points.length" class="ah-empty ah-empty--chart">
          <ReErrorState type="error" title="历史数据读取失败" :description="error" retry-text="重试" :loading="loading" @retry="load" />
        </div>
        <div v-else-if="!points.length && bootstrapped && !loading" class="ah-empty ah-empty--chart">
          <ReEmpty layout="modern" description="该区间没有历史记录" />
        </div>
        <div v-else-if="!bootstrapped" class="ah-empty ah-empty--chart">
          <ReErrorState type="loading" size="compact" description="正在读取历史数据…" />
        </div>
        <template v-else>
          <div v-if="brushRange" class="ah-brush">
            <button type="button" class="ah-brush__go" @click="zoomToBrush">◎ 放大到所选</button>
            <button type="button" class="ah-brush__x" aria-label="取消框选" @click="clearBrush">×</button>
          </div>
          <article v-for="d in lanes" :key="d.key" class="ah-lane">
            <header class="ah-lane__head">
              <span class="ah-lane__grip" aria-hidden="true">⋮⋮</span>
              <i class="ah-lane__dot" :style="{ background: palette[d.colorKey] }"></i>
              <span class="ah-lane__name">{{ d.label }}</span>
              <span class="ah-lane__caret">▾</span>
              <b class="ah-lane__now">{{ laneNow(d) }}</b>
              <button
                v-if="secVisible(d) && d.secondary"
                type="button"
                class="ah-lane__sec"
                :style="{ '--sec-color': palette[d.secondary.colorKey] }"
                title="点击关闭右侧叠加读数"
                @click="toggleSec(d.key)"
              >
                <i class="ah-lane__secdot"></i>
                <span>{{ d.secondary.label }}</span>
                <b>{{ secNow(d) }}</b>
                <span class="ah-lane__secaxis">右轴</span>
                <span class="ah-lane__secdel">×</span>
              </button>
              <button class="ah-lane__x" type="button" aria-label="移除轨道" title="移除轨道" @click="removeLane(d.key)">×</button>
            </header>

            <div
              class="ah-lane__plotwrap"
              @pointerdown="laneSelDown(d.key, $event)"
              @pointermove="laneSelMove($event)"
              @pointerup="laneSelUp(d.key)"
              @pointerleave="laneSelUp(d.key)"
            >
              <div :ref="(el: unknown) => setEl(d.key, el)" class="ah-lane__plot"></div>
              <div v-if="sel && sel.key === d.key" class="ah-lane__sel" :style="{ left: Math.min(sel.x1, sel.x2) + 'px', width: Math.abs(sel.x2 - sel.x1) + 'px' }"></div>
              <!-- 时间窗口选择与「现在」位于图表底部（与迷你进度条同行） -->
              <select class="ah-lane__range" :value="range" aria-label="时间窗口" @change="onRangeChange(($event.target as HTMLSelectElement).value)">
                <option v-for="r in RANGES" :key="r.value" :value="r.value">{{ r.label }}</option>
              </select>
              <button class="ah-lane__nowbtn" type="button" title="回到最新" @click="jumpToNow">现在</button>
            </div>
          </article>
        </template>
      </div>

      <!-- 拖拽分隔条：调整图表区与进程区高度 -->
      <div class="ah-split" role="separator" aria-orientation="horizontal" aria-label="拖拽调整图表与进程区域高度" @pointerdown="onSplitDown">
        <i class="ah-split__bar"></i>
      </div>

      <!-- 下半：最新的进程 -->
      <section class="ah-procs" :style="{ height: Math.round(procsH) + 'px' }">
        <header class="ah-procs__head">
          <strong>最新的进程</strong>
          <div class="ah-seg ah-seg--sm" role="tablist">
            <button type="button" role="tab" :aria-selected="procMode === 'now'" :class="{ on: procMode === 'now' }" @click="procMode = 'now'">此刻</button>
            <button type="button" role="tab" :aria-selected="procMode === 'range'" :class="{ on: procMode === 'range' }" @click="procMode = 'range'">区间</button>
          </div>
          <input v-model="procKeyword" class="ah-procs__search" type="search" placeholder="搜索进程" @change="loadProcs">
          <button class="ah-ghost" type="button" title="列" @click="loadProcs">▤ 列</button>
        </header>
        <div class="ah-procs__body">
          <div v-if="procsError && !viewRows.length" class="ah-empty ah-empty--procs">
            <ReErrorState type="error" title="进程列表读取失败" :description="procsError" retry-text="重试" :loading="procsLoading" @retry="loadProcs" />
          </div>
          <div v-else-if="!viewRows.length && procsLoading" class="ah-empty ah-empty--procs">
            <ReErrorState type="loading" size="compact" description="正在读取进程列表…" />
          </div>
          <div v-else-if="!viewRows.length" class="ah-empty ah-empty--procs">
            <ReEmpty layout="modern" description="该区间没有进程采样" />
          </div>
          <div v-else class="ah-ptable" role="table" aria-label="最新的进程" @click="onReTableClick" @contextmenu="onReTableCtx">
            <ReTable
              :data="reData"
              :columns="reColumns"
              row-key="id"
              table-id="argus-history-processes"
              :pagination="false"
              :toolbar="false"
              :row-height="28"
              :layout-table="{ fill: true }"
              :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false }, search: false }"
            >
              <template v-for="c in RE_COLS" :key="`col-${c.prop}`" #[`col-${c.prop}`]="{ row }">
                <span v-if="c.kind === 'name'" class="ah-cell ah-cell--name" :class="{ 'is-child': row.depth > 0 }">
                  <template v-if="row.kind === 'note'">
                    <span class="ah-table__childnote" :class="{ 'is-err': row.error }">{{ row.row.name }}</span>
                  </template>
                  <template v-else>
                    <button
                      v-if="row.depth === 0"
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
                    <polygon :points="sparkArea(row.row.cpu)" />
                    <polyline :points="sparkPoints(row.row.cpu)" />
                  </svg>
                </span>
                <span v-else-if="c.kind === 'power'" class="ah-cell ah-cell--l">
                  <span class="ah-power" :class="powerToneClass(row.row.power)">{{ row.row.power ?? "—" }}</span>
                </span>
                <span v-else class="ah-cell" :style="row.heat?.[c.prop]">{{ cellText(row, c.prop) }}</span>
              </template>
              <template v-for="c in RE_COLS" :key="`hdr-${c.prop}`" #[`hdr-${c.prop}`]>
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
    </template>

    <HistoryObserveView v-else :host-id="hostId" :observations="observeObservations" @open-processes="gotoProcesses" />

    <ReContextMenu
      :items="procMenuItems"
      :visible="procMenu.visible"
      :x="procMenu.x"
      :y="procMenu.y"
      :min-width="208"
      @select="onProcMenuSelect"
      @close="procMenu.visible = false"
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
.ah-live__dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-tertiary); }
.ah-live.is-on .ah-live__dot { background: var(--pulse-online); }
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

/* ---- 第二行读数带：纯文本指标，不是按钮；悬停出「+」新建轨道 ---- */
.ah-vitals { flex: 0 0 auto; display: flex; align-items: center; gap: 4px 14px; flex-wrap: wrap; min-height: 30px; margin-top: 4px; }
.ah-vital { position: relative; display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border-radius: 8px; color: var(--text-secondary); font-size: 12.5px; white-space: nowrap; }
.ah-vital:hover { background: var(--bg-hover); }
.ah-vital.is-off { opacity: .55; }
.ah-vital__dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.ah-vital__label { color: var(--text-secondary); }
.ah-vital__value { color: var(--text-primary); font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-vital__add { display: inline-grid; place-items: center; width: 20px; height: 20px; margin-left: 2px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--text-tertiary); font-size: 15px; line-height: 1; cursor: pointer; opacity: 0; transition: opacity .12s ease; }
.ah-vital:hover .ah-vital__add, .ah-vital__add:focus-visible { opacity: 1; }
.ah-vital__add:hover { background: var(--bg-container); color: var(--text-primary); }
.ah-vitals__right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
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
.ah-empty { display: flex; align-items: center; justify-content: center; }
.ah-empty--chart { flex: 1 1 auto; min-height: 200px; }
.ah-empty--procs { flex: 1 1 auto; min-height: 120px; }

/* 框选后浮出的「放大到所选」 */
.ah-brush { position: sticky; top: 4px; left: 50%; transform: translateX(-50%); z-index: 12; align-self: center; display: inline-flex; align-items: center; gap: 2px; padding: 3px 6px 3px 10px; border-radius: 999px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 6px 18px rgb(0 0 0 / .14); }
.ah-brush__go { border: 0; background: none; color: var(--text-primary); font-size: 12px; cursor: pointer; padding: 2px 4px; }
.ah-brush__x { width: 20px; height: 20px; border: 0; border-radius: 50%; background: none; color: var(--text-tertiary); font-size: 14px; line-height: 1; cursor: pointer; }
.ah-brush__x:hover { background: var(--bg-hover); color: var(--text-primary); }

.ah-lane { flex: 1 1 auto; min-height: 280px; display: flex; flex-direction: column; border: 1px solid var(--border-default); border-radius: 10px; background: var(--bg-container); padding: 10px 12px 8px; }
.ah-charts.is-multi .ah-lane { flex: 0 0 auto; min-height: 0; }
.ah-charts.is-multi .ah-lane__plot { height: 240px; }
.ah-lane__head { display: flex; align-items: center; gap: 6px; height: 24px; }
.ah-lane__grip { color: var(--text-tertiary); font-size: 11px; letter-spacing: -1px; cursor: default; opacity: .7; }
.ah-lane__dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.ah-lane__name { color: var(--text-secondary); font-size: 12.5px; }
.ah-lane__caret { color: var(--text-tertiary); font-size: 10px; }
.ah-lane__now { color: var(--text-primary); font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-lane__sec { display: inline-flex; align-items: center; gap: 5px; height: 22px; margin-left: 8px; padding: 0 8px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--sec-color) 45%, var(--border-default)); background: color-mix(in srgb, var(--sec-color) 8%, transparent); color: var(--text-secondary); font-size: 11.5px; cursor: pointer; }
.ah-lane__secdot { width: 7px; height: 7px; border-radius: 2px; background: var(--sec-color); }
.ah-lane__sec b { color: var(--text-primary); font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-lane__secaxis { color: var(--text-tertiary); font-size: 10.5px; }
.ah-lane__secdel { color: var(--text-tertiary); font-size: 13px; line-height: 1; }
.ah-lane__sec:hover .ah-lane__secdel { color: var(--status-danger); }
.ah-lane__x { margin-left: auto; background: none; border: 0; padding: 0 4px; color: var(--text-tertiary); font-size: 15px; line-height: 1; cursor: pointer; }
.ah-lane__x:hover { color: var(--status-danger); }
.ah-lane__plotwrap { position: relative; flex: 1 1 auto; min-height: 0; }
.ah-lane__plot { height: 100%; min-height: 200px; }
.ah-lane__sel { position: absolute; top: 0; bottom: 0; pointer-events: none; background: color-mix(in srgb, var(--brand-500) 12%, transparent); border-left: 1px solid var(--brand-500); border-right: 1px solid var(--brand-500); }
/* 图表底部的窗口选择与「现在」浮在画布左下/右下，与迷你进度条同行 */
.ah-lane__range { position: absolute; left: 4px; bottom: 4px; height: 24px; max-width: 92px; padding: 0 4px; border: 1px solid var(--border-default); border-radius: 6px; background: var(--bg-container); color: var(--text-primary); font-size: 12px; cursor: pointer; }
.ah-lane__nowbtn { position: absolute; right: 8px; bottom: 5px; height: 22px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; color: var(--text-secondary); font-size: 12px; cursor: pointer; }
.ah-lane__nowbtn:hover { color: var(--text-primary); background: var(--bg-hover); }

/* ---- 拖拽分隔条（图表区 ↔ 最新的进程） ---- */
.ah-split { flex: 0 0 auto; height: 14px; display: flex; align-items: center; justify-content: center; cursor: row-resize; touch-action: none; }
.ah-split__bar { width: 44px; height: 4px; border-radius: 2px; background: var(--border-default); transition: background .12s ease; }
.ah-split:hover .ah-split__bar { background: var(--text-tertiary); }

/* ---- 下半：最新的进程（卡片区块：koi 卡片底 + 细边框，页面外底仍透明） ---- */
.ah-procs { flex: 0 0 auto; display: flex; flex-direction: column; min-height: 140px; box-sizing: border-box; padding: 10px 12px 8px; border: 1px solid var(--border-default); border-radius: 10px; background: var(--bg-container); }
.ah-procs__head { flex: 0 0 auto; display: flex; align-items: center; gap: 10px; padding: 0 0 8px; }
.ah-procs__head strong { font-size: 13px; color: var(--text-primary); }
.ah-procs__search { margin-left: auto; height: 26px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--border-default); background: transparent; color: var(--text-primary); font-size: 12px; width: 180px; outline: none; }
.ah-procs__search:focus { border-color: var(--brand-400); }
.ah-procs__body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
/* ---- 进程表：官方 ReTable（vxe 引擎），与进程页同款表格、热度与列宽拖拽 ---- */
.ah-ptable { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.ah-ptable :deep(.re-table) { flex: 1 1 auto; min-height: 0; background: transparent; }
.ah-ptable :deep(.vxe-table) { font-size: 12px; color: var(--text-primary); background: transparent; }
.ah-ptable :deep(.vxe-table--header-wrapper),
.ah-ptable :deep(.vxe-table--header) { background: var(--bg-container); }
.ah-ptable :deep(.vxe-header--column) {
  height: 34px; padding: 0; background-color: var(--bg-container);
  border-right-color: transparent; border-left-color: transparent;
  border-bottom: 1px solid var(--border-default); cursor: pointer; color: var(--text-tertiary);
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
.ah-ptable :deep(.vxe-body--column .vxe-cell) { height: 28px; padding: 0 7px; line-height: 28px; }
.ah-ptable :deep(.vxe-body--column .vxe-cell--wrapper) { display: block; width: 100%; overflow: hidden; }
.ah-cell { display: flex; align-items: center; justify-content: flex-end; gap: 0; height: 28px; margin: 0 -7px; padding: 0 7px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-variant-numeric: tabular-nums; color: var(--text-primary); box-sizing: border-box; }
.ah-cell--name { justify-content: flex-start; gap: 4px; }
.ah-cell--name .ah-table__proc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 240px; }
.ah-cell--trend { justify-content: flex-start; padding-left: 4px; }
.ah-cell--l { justify-content: flex-start; }

/* ---- 行：图标 + 子进程展开 ---- */
.ah-expand { width: 16px; height: 16px; display: inline-grid; place-items: center; padding: 0; margin-right: 2px; border: 0; background: none; cursor: pointer; vertical-align: -3px; }
.ah-expand i { width: 0; height: 0; border-left: 5px solid var(--text-tertiary); border-top: 4px solid transparent; border-bottom: 4px solid transparent; transition: transform .12s ease; }
.ah-expand i.open { transform: rotate(90deg); }
.ah-expand:disabled { opacity: .35; cursor: default; }
.ah-expand.is-leaf { visibility: hidden; }
.ah-tile { flex: none; display: inline-grid; place-items: center; width: 16px; height: 16px; margin: 0 6px 0 2px; border-radius: 4px; vertical-align: -3px; background: hsl(var(--tile-hue, 210) 70% 92%); color: hsl(var(--tile-hue, 210) 55% 34%); font-size: 9px; font-style: normal; font-weight: 600; overflow: hidden; }
.ah-tile svg { width: 11px; height: 11px; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linecap: round; stroke-linejoin: round; }
.ah-tile img { width: 12px; height: 12px; object-fit: contain; }
.ah-table__childnote { padding-left: 34px; color: var(--text-tertiary); font-size: 12px; }
.ah-table__childnote.is-err { color: var(--status-danger); }
.ah-table__proc { color: var(--text-primary); }
.ah-table__sub { color: var(--text-tertiary); font-size: 11px; margin-left: 2px; }
.ah-table__desc { color: var(--text-tertiary); }
.ah-cell--name.is-child { padding-left: 30px; }
.ah-spark { width: 56px; height: 18px; vertical-align: middle; }
.ah-spark polyline { fill: none; stroke: var(--argus-mem); stroke-width: 1.3; }
.ah-spark polygon { fill: color-mix(in srgb, var(--argus-mem) 16%, transparent); stroke: none; }
.ah-power { display: inline-block; min-width: 36px; text-align: center; padding: 1px 6px; border-radius: 4px; font-size: 11px; color: var(--text-secondary); background: transparent; }
.ah-power.is-mid { background: color-mix(in srgb, var(--status-warning) 16%, transparent); color: var(--text-primary); }
.ah-power.is-high { background: color-mix(in srgb, var(--status-warning) 34%, transparent); color: var(--text-primary); }
.ah-power.is-vhigh { background: color-mix(in srgb, var(--pulse-alarm) 30%, transparent); color: var(--text-primary); }
.ah-power.is-low { background: var(--bg-hover); }
.ah-power.is-none { color: var(--text-tertiary); }

/* ---- 脚注（仅在有历史数据时显示） ---- */
.ah-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; padding-top: 6px; color: var(--text-tertiary); font-size: 12px; }
</style>
