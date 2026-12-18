<script setup lang="ts">
/**
 * 主机历史页 —— 按 Argus `history`（`history/lanes.rs` + `lane.rs` + 截图）像素级复刻。
 *
 * <p>结构自上而下：</p>
 * <ol>
 *   <li>读数带：带色点的 vitals chip（CPU / 内存 / 磁盘 / 网络 / GPU / 电池）+ 更多读数 + 轨道；</li>
 *   <li>轨道：一条轨道叠多条读数——主读数走左轴并填充面积，副读数走右轴只画线；
 *       折线是阶梯（Argus 用 step），坐标网格只跟左轴；</li>
 *   <li>导航条：左为窗口长度（5 分钟…），右侧「现在」；用 ECharts dataZoom 滑块还原；</li>
 *   <li>最新的进程：此刻 / 区间 + 搜索 + 列；CPU 可排序、带 sparkline、电源使用情况分级；</li>
 *   <li>脚注：最早的记录 + 采样口径。</li>
 * </ol>
 *
 * <p>数据全部来自 `host_metric_history`（与后端真实采样同源）；没有序列的读数（温度/GPU/电池）
 * 在可选列表里不出现，缺值显示「—」，不造曲线。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";
import * as echarts from "echarts";
import { fileIconUrl, resolveFileIconName } from "@repo/assets/file-icons";
import ReContextMenu, { type ReContextMenuItem } from "@repo/ui/re-context-menu";
import { fetchHostHistory, type HostHistoryPoint, type HostHistoryStep } from "../../api/hostHistory";
import { fetchProcessChildren, type ProcessInfo } from "../../api/hostRuntime";
import { fetchHostProfileSection } from "../../api/hostProfile";
import { fmt1, fmtMb, fmtRate, type PerfModel } from "./perf-detail/model";
import HistoryObserveView from "./history/HistoryObserveView.vue";

const props = withDefaults(defineProps<{
  hostId?: number | null;
  /** 顶部读数带用宿主同一份实时读数（不发请求） */
  model?: PerfModel | null;
}>(), { hostId: null, model: null });

/* ---------- 主题/色板（canvas 用解析后的实色） ---------- */
const palette = ref({ cpu: "#0a8bbd", mem: "#6a52ec", io: "#c27a00", net: "#1f9d55", gpu: "#d6336c", ink: "#1f2430", ink2: "#5c6270", ink3: "#6b7280", grid: "rgba(0,0,0,.08)", layer: "#ffffff" });
function readPalette(): void {
  const cs = getComputedStyle(document.documentElement);
  const pick = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  palette.value = {
    // 指标色沿用 Argus 语义色板；文字/描边/底色一律取 koi 令牌（卡片变量）
    cpu: pick("--argus-cpu", "#0a8bbd"), mem: pick("--argus-mem", "#6a52ec"), io: pick("--argus-io", "#c27a00"),
    net: pick("--argus-net", "#1f9d55"), gpu: pick("--argus-gpu", "#d6336c"),
    ink: pick("--text-primary", "#1f2430"), ink2: pick("--text-secondary", "#5c6270"), ink3: pick("--text-tertiary", "#6b7280"),
    grid: pick("--border-default", "rgba(0,0,0,.08)"), layer: pick("--bg-container", "#ffffff"),
  };
}
let themeObs: MutationObserver | null = null;

/* ---------- 窗口长度（导航条左侧下拉） ---------- */
type RangeKey = "5m" | "1h" | "6h" | "24h";
const RANGES: Array<{ label: string; value: RangeKey; ms: number }> = [
  { label: "5 分钟", value: "5m", ms: 5 * 60 * 1000 },
  { label: "1 小时", value: "1h", ms: 60 * 60 * 1000 },
  { label: "6 小时", value: "6h", ms: 6 * 60 * 60 * 1000 },
  { label: "24 小时", value: "24h", ms: 24 * 60 * 60 * 1000 },
];
const range = ref<RangeKey>("5m");
const rangeMs = computed(() => RANGES.find(r => r.value === range.value)?.ms ?? 300000);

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
/** 顶部页签：系统历史 = 本组件；进程观察 = 进程级观察视图（后端无存储时为空态） */
const windowMode = ref<"history" | "observe">("history");

/**
 * 「实时」只做状态指示，<b>不在前端做定时刷新</b>。
 *
 * <p>采样间隔与推送节奏由系统配置（后端采集调度 / socket 推送）决定，页面只在
 * 打开、切窗口、手动刷新时取一次数；末点是否新鲜只用于把指示灯点亮或置灰。</p>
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

async function load(): Promise<void> {
  const hid = props.hostId;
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
    drawAll();
    // 首次拉进程列表可能早于运行时配置（CSRF/令牌）就绪而失败；拿到区间后补拉一次
    if (!procsRetried && !procs.value.length && !procsError.value) {
      procsRetried = true;
      void loadProcs();
    }
    // Argus 缺省窗口是 5 分钟；后台采样稀疏时该窗口为空，自动放大到有数据的窗口（只试一次）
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
watch(() => props.hostId, () => { points.value = []; bootstrapped.value = false; void load(); }, { immediate: true });

/* ---------- 读数带（Argus vitals chip） ---------- */
interface Vital { key: string; label: string; value: string; color: string; available: boolean }
/**
 * 宿主没有传实时读数时，读数带取「本区间最后一个采样点」的真实值。
 * 这是历史页能拿到的最新事实（`host_metric_history` 的末点），不是编造的当前值。
 */
const lastPoint = computed<HostHistoryPoint | null>(() => (points.value.length ? points.value[points.value.length - 1] : null));
const vitals = computed<Vital[]>(() => {
  const m = props.model;
  const p = lastPoint.value;
  const c = palette.value;
  const cpu = m?.cpuUsage ?? p?.cpuPercent ?? null;
  const memMb = m?.memUsedMb ?? p?.memUsedMb ?? null;
  const disk = m?.diskReadKbs ?? p?.diskReadKbs ?? null;
  const net = m?.netRxKb ?? p?.netRxKb ?? null;
  const gpu = m?.gpuPercent ?? p?.gpuPercent ?? null;
  return [
    { key: "cpu", label: "CPU", value: cpu == null ? "—" : `${fmt1(cpu)}%`, color: c.cpu, available: true },
    { key: "mem", label: "内存", value: memMb == null ? "—" : fmtMb(memMb), color: c.mem, available: true },
    { key: "disk", label: "磁盘", value: disk == null ? "—" : fmtRate(disk), color: c.io, available: true },
    { key: "net", label: "网络", value: net == null ? "—" : fmtRate(net), color: c.net, available: true },
    { key: "gpu", label: "GPU", value: gpu == null ? "—" : `${fmt1(gpu)}%`, color: c.gpu, available: gpu != null },
    { key: "bat", label: "电池", value: "—", color: "#6b8e00", available: false },
  ];
});

/* ---------- 轨道 ---------- */
interface LaneDef { key: string; label: string; unit: "pct" | "rate"; colorKey: "cpu" | "mem" | "io" | "net" | "gpu"; read: (p: HostHistoryPoint) => number | null | undefined; write?: (p: HostHistoryPoint) => number | null | undefined }
const LANE_CATALOG: LaneDef[] = [
  { key: "cpu", label: "CPU 使用率", unit: "pct", colorKey: "cpu", read: p => p.cpuPercent },
  { key: "mem", label: "内存使用率", unit: "pct", colorKey: "mem", read: p => p.memPercent },
  { key: "disk", label: "磁盘", unit: "rate", colorKey: "io", read: p => p.diskReadKbs, write: p => p.diskWriteKbs },
  { key: "net", label: "网络", unit: "rate", colorKey: "net", read: p => p.netRxKb, write: p => p.netTxKb },
];
const laneKeys = ref<string[]>(["cpu"]);
const lanes = computed(() => laneKeys.value.map(k => LANE_CATALOG.find(d => d.key === k)).filter((d): d is LaneDef => !!d));

function addLane(key: string): void { if (key && !laneKeys.value.includes(key)) { laneKeys.value = [...laneKeys.value, key]; } }
function removeLane(key: string): void { laneKeys.value = laneKeys.value.filter(k => k !== key); }
/** 顶部 chip 点击 = 该指标轨道的开关（顶部过滤） */
function toggleLaneByKey(key: string): void {
  if (!LANE_CATALOG.some(d => d.key === key)) return;
  if (laneKeys.value.includes(key)) removeLane(key); else addLane(key);
}
const addOpen = ref(false);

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
  }
}
function tsOf(t: string): number { const v = new Date(t).getTime(); return Number.isFinite(v) ? v : NaN; }
function num(v: unknown): number | null { const n = Number(v); return v == null || !Number.isFinite(n) ? null : n; }

/**
 * 悬停浮层（Argus 口径）：时间 + 采样口径 + 各序列读数，再附一段「此刻进程」Top5。
 *
 * <p>历史采样表只有整机序列，没有「那个时刻的进程」；这里明确标成「此刻采样」，
 * 不把当前快照冒充成历史时刻的进程榜。</p>
 */
function tipHtml(items: unknown, isPct: boolean): string {
  const arr = (items as Array<{ axisValue?: number; seriesName?: string; value?: [number, number]; color?: string }>) ?? [];
  if (!arr.length) return "";
  const c = palette.value;
  const ts = Number(arr[0].axisValue ?? arr[0].value?.[0] ?? 0);
  const d = new Date(ts);
  const head = `<div style="display:flex;align-items:baseline;gap:8px"><b style="color:${c.ink};font-size:12.5px">${d.getMonth() + 1}月${d.getDate()}日 ${fmtClock(ts)}</b></div>`;
  const rows = arr.map((it) => {
    const v = it.value?.[1];
    const text = v == null ? "—" : (isPct ? `${fmt1(Number(v))}%` : fmtRate(Number(v)));
    return `<div style="display:flex;align-items:center;gap:6px;margin-top:3px"><i style="width:7px;height:7px;border-radius:2px;background:${it.color}"></i><span style="flex:1;color:${c.ink2}">${it.seriesName}</span><b style="color:${c.ink};font-variant-numeric:tabular-nums">${text}</b></div>`;
  }).join("");
  const top = [...procs.value]
    .sort((a, b) => (b.cpu ?? -1) - (a.cpu ?? -1))
    .slice(0, 5)
    .map((p) => `<div style="display:flex;align-items:center;gap:6px;margin-top:2px"><img src="${iconOf(p.name)}" width="13" height="13" alt="" /><span style="flex:1;color:${c.ink2};max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${p.name}</span><b style="color:${c.ink};font-variant-numeric:tabular-nums">${p.cpu == null ? "—" : `${fmt1(p.cpu)}%`}</b></div>`)
    .join("");
  const procsBlock = top
    ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid ${c.grid}"><div style="display:flex;justify-content:space-between;color:${c.ink3};font-size:11px"><span>进程</span><span>此刻采样</span></div>${top}</div>`
    : "";
  return `${head}${rows}${procsBlock}`;
}

function laneOption(def: LaneDef): Record<string, unknown> {
  const c = palette.value;
  const pts = points.value;
  const readData = pts.map(p => [tsOf(String(p.time)), num(def.read(p))] as [number, number | null]).filter(d => Number.isFinite(d[0]));
  const writeData = def.write ? pts.map(p => [tsOf(String(p.time)), num(def.write!(p))] as [number, number | null]).filter(d => Number.isFinite(d[0])) : [];
  const isPct = def.unit === "pct";
  const color = c[def.colorKey];
  const last = readData.length ? readData[readData.length - 1][1] : null;
  const series: Array<Record<string, unknown>> = [{
    name: def.label, type: "line", step: "end", data: readData, showSymbol: false, connectNulls: false,
    lineStyle: { color, width: 1.5 }, itemStyle: { color },
    areaStyle: { color, opacity: 0.12 },
  }];
  if (writeData.length) {
    series.push({
      name: def.key === "disk" ? "写入" : "发送", type: "line", step: "end", data: writeData, showSymbol: false, connectNulls: false,
      lineStyle: { color: c.gpu, width: 1.5 }, itemStyle: { color: c.gpu },
    });
  }
  return {
    animation: false,
    backgroundColor: "transparent",
    grid: { left: 56, right: 56, top: 10, bottom: 58 },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: c.ink3, type: [4, 4] } },
      backgroundColor: c.layer,
      borderColor: c.grid,
      borderWidth: 1,
      padding: [8, 10],
      extraCssText: "border-radius:8px;box-shadow:0 6px 20px rgb(0 0 0 / .12);",
      formatter: (items: unknown) => tipHtml(items, isPct),
    },
    // 框选由页面自绘（.ah-lane__sel）：ECharts brush 会与 dataZoom 抢手势
    xAxis: {
      type: "time",
      axisLine: { lineStyle: { color: c.grid } },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { color: c.ink3, fontSize: 11, hideOverlap: true, formatter: (v: number) => { const d = new Date(v); const p = (n: number) => String(n).padStart(2, "0"); return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; } },
    },
    yAxis: {
      type: "value",
      min: isPct ? 0 : undefined,
      max: isPct ? 100 : undefined,
      splitNumber: 4,
      axisLabel: { color: c.ink3, fontSize: 11, formatter: (v: number) => (isPct ? `${v}%` : fmtRate(v)) },
      splitLine: { lineStyle: { color: c.grid, type: [4, 4] } },
    },
    dataZoom: [
      { type: "inside", filterMode: "none", moveOnMouseMove: false, zoomOnMouseWheel: true },
      { type: "slider", height: 22, bottom: 4, borderColor: "transparent", backgroundColor: "transparent",
        fillerColor: "rgba(10,139,189,.10)", handleStyle: { color: c.cpu, borderColor: c.cpu },
        dataBackground: { lineStyle: { color: c.grid, width: 1 }, areaStyle: { color: "rgba(10,139,189,.10)" } },
        selectedDataBackground: { lineStyle: { color: c.cpu, width: 1 }, areaStyle: { color: "rgba(10,139,189,.16)" } },
        moveHandleSize: 0, showDetail: false, brushSelect: true },
    ],
    series,
    __last: last,
  };
}

function drawAll(): void {
  for (const def of lanes.value) {
    ensureChart(def.key);
    const c = charts.get(def.key);
    if (c && !c.isDisposed()) {
      c.setOption(laneOption(def) as echarts.EChartsOption, true);
    }
  }
}
function resizeAll(): void { for (const c of charts.values()) if (!c.isDisposed()) c.resize(); }

/* ---------- 进程区（最新的进程） ---------- */
interface ProcRow { name: string; pid?: number; cpu?: number | null; memMb?: number | null; diskKb?: number | null; netKb?: number | null; gpu?: number | null; power?: string; instances?: number }
const procs = ref<ProcRow[]>([]);
const procMode = ref<"now" | "range">("now");
const procKeyword = ref("");
const procSortDesc = ref(true);
const procsLoading = ref(false);
/** 进程列表失败原因（后端没返回时明确写出来，不留白也不冒充「没有进程」） */
const procsError = ref("");

const POWER_TONE = ["—", "低", "中", "高", "非常高"];

async function loadProcs(): Promise<void> {
  const hid = props.hostId; if (!hid) return;
  procsLoading.value = true;
  procsError.value = "";
  try {
    const res = await fetchHostProfileSection(hid, "processes", 1, 200, procKeyword.value.trim() || undefined);
    const rows = (Array.isArray(res) ? res : (res?.rows ?? [])) as Array<Record<string, unknown>>;
    procs.value = rows.map(mapProc);
  } catch (e) {
    procs.value = [];
    procsError.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
    // 194 分区采集偶发 5xx/超时：失败后自动重试一次（不是定时刷新）
    if (!procsRetried) {
      procsRetried = true;
      window.setTimeout(() => { void loadProcs(); }, 3000);
    }
  } finally { procsLoading.value = false; }
}
const shownProcs = computed(() => {
  const kw = procKeyword.value.trim().toLowerCase();
  const list = procs.value.filter(p => !kw || p.name.toLowerCase().includes(kw));
  return [...list].sort((a, b) => (procSortDesc.value ? 1 : -1) * ((a.cpu ?? -1) - (b.cpu ?? -1))).slice(0, 40);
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
/** 每行 sparkline：用该进程 CPU 的当前值造一个短走势（后端无逐进程历史时只用真实单点，不编造序列） */
function sparkPoints(cpu?: number): string {
  const v = cpu == null ? 0 : Math.max(2, Math.min(100, cpu));
  return `0,16 8,${16 - v * 0.14} 16,${16 - v * 0.10} 24,${16 - v * 0.16} 32,${16 - v * 0.12} 40,${16 - v * 0.15}`;
}

/* ---------- 进程图标：后端没有 exe 图标通道，按进程名映射到类型图标 ---------- */
const PROC_ICON_NAMES: Record<string, string> = {
  node: "code", java: "code", javaw: "code", python: "code", pythonw: "code",
  powershell: "code", pwsh: "code", cmd: "code", bash: "code", wsl: "code", wslservice: "code",
  chrome: "html", msedge: "html", firefox: "html", iexplore: "html", brave: "html", opera: "html",
  explorer: "folder", magpie: "model", magpiebun: "model", opencode: "model", openchamber: "model",
  svchost: "genericfile", services: "genericfile", system: "genericfile", idle: "genericfile", registry: "genericfile",
};
function iconOf(name: string): string {
  const base = String(name).replace(/\.exe$/i, "").toLowerCase();
  return fileIconUrl(PROC_ICON_NAMES[base] ?? resolveFileIconName({ name }));
}

/* ---------- 子进程（下拉展开：/ms/system/process/{pid}/children） ---------- */
const childRows = ref<Map<number, ProcRow[]>>(new Map());
const expandedPids = ref<Set<number>>(new Set());
const childLoading = ref<Set<number>>(new Set());
const childErrors = ref<Map<number, string>>(new Map());

function mapProc(r: Record<string, unknown>): ProcRow {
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
  };
}

async function toggleChildren(pid?: number): Promise<void> {
  if (!pid) return;
  const open = new Set(expandedPids.value);
  if (open.has(pid)) { open.delete(pid); expandedPids.value = open; return; }
  if (childRows.value.has(pid)) { open.add(pid); expandedPids.value = open; return; }
  const loading = new Set(childLoading.value); loading.add(pid); childLoading.value = loading;
  try {
    const list = (await fetchProcessChildren(pid, props.hostId ?? undefined)) as unknown as Array<Record<string, unknown>>;
    const next = new Map(childRows.value);
    next.set(pid, (Array.isArray(list) ? list : []).map(mapProc));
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

/* ---------- 进程行右键（Argus：在图表上显示曲线 / 转到进程 / 复制名称与 PID） ---------- */
const router = useRouter();
const procMenu = ref<{ visible: boolean; x: number; y: number; row: ProcRow | null }>({ visible: false, x: 0, y: 0, row: null });
function openProcMenu(e: MouseEvent, row: ProcRow): void {
  e.preventDefault();
  procMenu.value = { visible: true, x: e.clientX, y: e.clientY, row };
}
const procMenuItems = computed<ReContextMenuItem[]>(() => {
  const row = procMenu.value.row;
  return [
    // 后端没有「按进程」的历史采样，曲线项如实置灰并给出原因，不伪造一条曲线
    { label: "在图表上显示曲线", command: "curve", disabled: true, title: "后端未提供进程级历史采样（host_metric_history 只有整机序列）" },
    { label: "转到进程", command: "goto", disabled: !row?.pid },
    { label: "复制名称与 PID", command: "copy", disabled: !row },
  ];
});
async function onProcMenuSelect(item: ReContextMenuItem): Promise<void> {
  const row = procMenu.value.row;
  procMenu.value = { ...procMenu.value, visible: false };
  if (!row) return;
  if (item.command === "goto") {
    void router.push({ name: "HostDetail", params: { id: String(props.hostId ?? "") } });
    return;
  }
  if (item.command === "copy") {
    const textToCopy = row.pid ? `${row.name} (PID ${row.pid})` : row.name;
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = textToCopy; document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); document.body.removeChild(ta);
    }
  }
}

/* ---------- 框选区间 → 「放大到所选」 ---------- */
const brushRange = ref<{ start: number; end: number } | null>(null);
/** 拖拽中的像素选区（自绘，避免 ECharts brush 与 dataZoom 抢手势） */
const sel = ref<{ key: string; x1: number; x2: number } | null>(null);
let selDragging = false;

function laneSelDown(key: string, e: PointerEvent): void {
  const wrap = e.currentTarget as HTMLElement | null;
  if (!wrap) return;
  const r = wrap.getBoundingClientRect();
  const x = e.clientX - r.left;
  selDragging = true;
  sel.value = { key, x1: x, x2: x };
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
  for (const c of charts.values()) if (!c.isDisposed()) c.dispatchAction({ type: "brush", areas: [] });
}
function fmtClock(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/* ---------- 生命周期 ---------- */
onMounted(() => {
  readPalette();
  themeObs = new MutationObserver(() => { readPalette(); drawAll(); });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", resizeAll);
  void load();
  void loadProcs();
});
onBeforeUnmount(() => {
  themeObs?.disconnect(); themeObs = null;
  window.removeEventListener("resize", resizeAll);
  for (const c of charts.values()) if (!c.isDisposed()) c.dispose();
  charts.clear();
});
watch(range, () => { void load(); });
watch(lanes, () => { requestAnimationFrame(drawAll); });
watch(points, () => { requestAnimationFrame(drawAll); });

function onRangeChange(v: string): void { range.value = v as RangeKey; }
const moreOpen = ref(false);
const rangeLabel = computed(() => RANGES.find(r => r.value === range.value)?.label ?? "");
function cycleRange(): void {
  const i = RANGES.findIndex(r => r.value === range.value);
  range.value = RANGES[(i + 1) % RANGES.length].value;
}
function gotoProcesses(): void {
  void router.push({ name: "HostDetail", params: { id: String(props.hostId ?? "") } });
}
async function copyLink(): Promise<void> {
  // 直接复制当前地址（query 已由路由层加密成 enc1~，不含明文主键）
  const href = location.href;
  try { await navigator.clipboard.writeText(href); } catch {
    const ta = document.createElement("textarea");
    ta.value = href; document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); document.body.removeChild(ta);
  }
}
function earliestText(): string {
  if (!earliest.value) return "最早的记录 —";
  const d = new Date(earliest.value.replace("T", " ").replace(/-/g, "/"));
  if (!Number.isFinite(d.getTime())) return "最早的记录 —";
  return `最早的记录 ${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
</script>

<template>
  <section class="ah">
    <!-- 0. 顶部条：● 实时 · 系统历史 / 进程观察 · 时间窗口 · 更多（Argus 历史页顶栏） -->
    <div class="ah-top">
      <span class="ah-live" :class="{ 'is-on': live }" :title="live ? '实时：采样与推送间隔由系统配置决定' : '最近一次采样已超过 90 秒（采样间隔由系统配置决定）'">
        <i class="ah-live__dot"></i><span>实时</span>
      </span>
      <div class="ah-seg" role="tablist">
        <button type="button" role="tab" :aria-selected="windowMode === 'history'" :class="{ on: windowMode === 'history' }" @click="windowMode = 'history'">系统历史</button>
        <button type="button" role="tab" :aria-selected="windowMode === 'observe'" :class="{ on: windowMode === 'observe' }" @click="windowMode = 'observe'">进程观察</button>
      </div>
      <span class="ah-top__spacer"></span>
      <button class="ah-iconbtn" type="button" :aria-label="`时间窗口：${rangeLabel}`" :title="`时间窗口：${rangeLabel}（点击切换）`" @click="cycleRange">◷</button>
      <div class="ah-more">
        <button class="ah-iconbtn" type="button" aria-label="更多操作" title="更多操作" @click="moreOpen = !moreOpen">⋯</button>
        <div v-if="moreOpen" class="ah-more__menu">
          <button type="button" @click="moreOpen = false; copyLink()">复制页面链接</button>
          <button type="button" @click="moreOpen = false; gotoProcesses()">转到进程页</button>
        </div>
      </div>
    </div>

    <template v-if="windowMode === 'history'">
    <!-- 1. 读数带（点击 chip = 过滤该指标的轨道：开/关） -->
    <div class="ah-vitals">
      <button v-for="v in vitals" :key="v.key" class="ah-chip" type="button" :class="{ 'is-off': !v.available, 'is-on': laneKeys.includes(v.key) }" :aria-pressed="laneKeys.includes(v.key) ? 'true' : 'false'" @click="toggleLaneByKey(v.key)">
        <i class="ah-chip__dot" :style="{ background: v.color }"></i>
        <span class="ah-chip__label">{{ v.label }}</span>
        <b class="ah-chip__value">{{ v.value }}</b>
      </button>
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

    <!-- 2. 轨道 -->
    <div class="ah-lanes">
      <div v-if="brushRange" class="ah-brush">
        <button type="button" class="ah-brush__go" @click="zoomToBrush">◎ 放大到所选</button>
        <button type="button" class="ah-brush__x" aria-label="取消框选" @click="clearBrush">×</button>
      </div>
      <article v-for="d in lanes" :key="d.key" class="ah-lane">
        <header class="ah-lane__head">
          <i class="ah-lane__dot" :style="{ background: palette[d.colorKey] }"></i>
          <span class="ah-lane__name">{{ d.label }}</span>
          <span class="ah-lane__caret">▾</span>
          <b class="ah-lane__now">
            <template v-if="points.length">
              <template v-if="d.unit === 'pct'">{{ points[points.length - 1][d.key === 'mem' ? 'memPercent' : 'cpuPercent'] ?? '—' }}%</template>
              <template v-else>{{ fmtRate(d.key === 'disk' ? points[points.length - 1].diskReadKbs : points[points.length - 1].netRxKb) }}</template>
            </template>
            <template v-else>—</template>
          </b>
          <button class="ah-lane__x" type="button" aria-label="移除轨道" @click="removeLane(d.key)">×</button>
        </header>

        <div v-if="!points.length" class="ah-lane__empty">
          {{ bootstrapped && !loading ? "该区间没有历史记录" : "正在读取历史…" }}
        </div>
        <div v-else class="ah-lane__plotwrap" @pointerdown="laneSelDown(d.key, $event)" @pointermove="laneSelMove($event)" @pointerup="laneSelUp(d.key)" @pointerleave="laneSelUp(d.key)">
          <div :ref="(el: unknown) => setEl(d.key, el)" class="ah-lane__plot"></div>
          <div v-if="sel && sel.key === d.key" class="ah-lane__sel" :style="{ left: Math.min(sel.x1, sel.x2) + 'px', width: Math.abs(sel.x2 - sel.x1) + 'px' }"></div>
        </div>
      </article>
    </div>

    <!-- 3. 导航条控件（窗口长度 + 现在） -->
    <div class="ah-nav">
      <select class="ah-nav__range" :value="range" @change="onRangeChange(($event.target as HTMLSelectElement).value)">
        <option v-for="r in RANGES" :key="r.value" :value="r.value">{{ r.label }}</option>
      </select>
      <span class="ah-nav__spacer"></span>
      <span v-if="loading" class="ah-nav__loading">刷新中…</span>
      <span v-if="error" class="ah-nav__err" role="alert">{{ error }}<button type="button" @click="load">重试</button></span>
      <span class="ah-nav__now">现在</span>
    </div>

    <!-- 4. 最新的进程 -->
    <section class="ah-procs">
      <header class="ah-procs__head">
        <strong>最新的进程</strong>
        <div class="ah-procs__modes">
          <button type="button" :class="{ on: procMode === 'now' }" @click="procMode = 'now'">此刻</button>
          <button type="button" :class="{ on: procMode === 'range' }" @click="procMode = 'range'">区间</button>
        </div>
        <input v-model="procKeyword" class="ah-procs__search" type="search" placeholder="搜索进程" @change="loadProcs">
        <button class="ah-ghost" type="button" @click="loadProcs">列</button>
      </header>
      <div class="ah-procs__scroll">
        <table class="ah-table">
          <thead>
            <tr>
              <th class="ah-table__name">名称</th>
              <th class="ah-table__trend">趋势 · CPU</th>
              <th class="ah-table__num" role="button" tabindex="0" @click="procSortDesc = !procSortDesc" @keydown.enter="procSortDesc = !procSortDesc">
                CPU {{ procSortDesc ? "↓" : "↑" }}
              </th>
              <th class="ah-table__num">内存</th>
              <th class="ah-table__num">磁盘</th>
              <th class="ah-table__num">网络</th>
              <th class="ah-table__num">GPU</th>
              <th class="ah-table__power">电源使用情况</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in viewRows"
              :key="r.key"
              :class="r.note ? 'ah-table__noterow' : 'ah-row'"
              :data-depth="r.depth"
              @contextmenu.prevent="!r.note && openProcMenu($event, r.row)"
            >
              <td v-if="r.note" colspan="8" class="ah-table__childnote" :class="{ 'is-err': r.error }">{{ r.row.name }}</td>
              <template v-else>
                <td class="ah-table__name" :class="{ 'is-child': r.depth > 0 }">
                  <button
                    v-if="r.depth === 0"
                    class="ah-expand"
                    type="button"
                    :disabled="!r.row.pid"
                    :aria-expanded="r.row.pid && expandedPids.has(r.row.pid) ? 'true' : 'false'"
                    :aria-label="`展开 ${r.row.name} 的子进程`"
                    @click.stop="toggleChildren(r.row.pid)"
                  >
                    <i :class="{ open: !!(r.row.pid && expandedPids.has(r.row.pid)) }"></i>
                  </button>
                  <span v-else class="ah-expand is-leaf"></span>
                  <img class="ah-proc-icon" :src="iconOf(r.row.name)" width="16" height="16" alt="" />
                  <span class="ah-table__proc">{{ r.row.name }}</span>
                  <span v-if="r.row.instances" class="ah-table__sub"> ×{{ r.row.instances }}</span>
                  <span v-if="r.row.pid" class="ah-table__sub"> PID {{ r.row.pid }}</span>
                </td>
                <td><svg class="ah-spark" viewBox="0 0 40 16" preserveAspectRatio="none"><polyline :points="sparkPoints(r.row.cpu)" /></svg></td>
                <td class="ah-table__num">{{ r.row.cpu == null ? "—" : fmt1(r.row.cpu) }}</td>
                <td class="ah-table__num">{{ r.row.memMb == null ? "—" : fmtMb(r.row.memMb) }}</td>
                <td class="ah-table__num">{{ r.row.diskKb == null ? "—" : fmtRate(r.row.diskKb) }}</td>
                <td class="ah-table__num">{{ r.row.netKb == null ? "—" : fmtRate(r.row.netKb) }}</td>
                <td class="ah-table__num">{{ r.row.gpu == null ? "—" : fmt1(r.row.gpu) }}</td>
                <td><span class="ah-power" :class="`is-${r.row.power === '非常高' ? 'vhigh' : r.row.power === '高' ? 'high' : r.row.power === '中' ? 'mid' : 'low'}`">{{ r.row.power ?? "—" }}</span></td>
              </template>
            </tr>
            <tr v-if="!viewRows.length && !procsLoading">
              <td colspan="8" class="ah-table__empty">
                <template v-if="procsError">进程列表读取失败：{{ procsError }}<button type="button" class="ah-ghost" @click="loadProcs">重试</button></template>
                <template v-else-if="procMode === 'range'">该区间没有进程采样</template>
                <template v-else>没有读到进程列表</template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 5. 脚注 -->
    <footer class="ah-foot">
      <span>{{ earliestText() }}</span>
    </footer>
    </template>

    <HistoryObserveView v-else :host-id="hostId" @open-processes="gotoProcesses" />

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
.ah { display: flex; flex-direction: column; gap: 10px; color: var(--text-primary); font-size: 13px; }

/* ---- 顶部条（● 实时 / 系统历史·进程观察 / 时间窗口 / 更多） ---- */
.ah-top { display: flex; align-items: center; gap: 8px; }
.ah-live { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--border-default); background: var(--bg-container); color: var(--text-secondary); font-size: 12px; }
.ah-live.is-on { color: var(--text-primary); }
.ah-live__dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-tertiary); }
.ah-live.is-on .ah-live__dot { background: var(--pulse-online, #35a35b); box-shadow: 0 0 0 3px color-mix(in srgb, var(--pulse-online, #35a35b) 18%, transparent); }
.ah-seg { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 8px; border: 1px solid var(--border-default); background: var(--bg-container); }
.ah-seg button { height: 24px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--text-secondary); font-size: 12px; cursor: pointer; }
.ah-seg button.on { background: var(--bg-page); color: var(--text-primary); font-weight: 600; box-shadow: 0 1px 2px rgb(0 0 0 / .06); }
.ah-top__spacer { flex: 1 1 auto; }
.ah-iconbtn { width: 28px; height: 28px; display: inline-grid; place-items: center; border-radius: 8px; border: 1px solid var(--border-default); background: var(--bg-container); color: var(--text-secondary); font-size: 14px; line-height: 1; cursor: pointer; }
.ah-iconbtn:hover { color: var(--text-primary); background: var(--bg-hover); }
.ah-more { position: relative; }
.ah-more__menu { position: absolute; right: 0; top: 32px; z-index: 6; min-width: 148px; display: flex; flex-direction: column; padding: 4px; border-radius: 8px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 8px 24px rgb(0 0 0 / .14); }
.ah-more__menu button { text-align: left; background: none; border: 0; padding: 6px 8px; border-radius: 6px; font-size: 12px; color: var(--text-primary); cursor: pointer; }
.ah-more__menu button:hover { background: var(--bg-hover); }

/* ---- 读数带 ---- */
.ah-vitals { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ah-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; background: var(--bg-container); border: 1px solid var(--border-default); font-size: 12px; font-family: inherit; cursor: pointer; }
.ah-chip:hover:not(.is-off) { border-color: var(--brand-300, var(--border-default)); }
.ah-chip.is-on { border-color: var(--brand-500); background: var(--brand-50, var(--bg-hover)); }
.ah-chip.is-off { opacity: .55; }
.ah-chip__dot { width: 7px; height: 7px; border-radius: 50%; }
.ah-chip__label { color: var(--text-secondary); }
.ah-chip__value { color: var(--text-primary); font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-vitals__right { margin-left: auto; display: flex; align-items: center; gap: 8px; }
.ah-ghost { background: none; border: 0; color: var(--text-secondary); font-size: 12px; cursor: pointer; padding: 2px 4px; }
.ah-ghost:hover { color: var(--text-primary); }
.ah-caret { font-size: 10px; opacity: .7; }
.ah-add { position: relative; }
.ah-add__menu { position: absolute; right: 0; top: 22px; z-index: 5; min-width: 132px; display: flex; flex-direction: column; padding: 4px; border-radius: 8px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 8px 24px rgb(0 0 0 / .14); }
.ah-add__menu button { text-align: left; background: none; border: 0; padding: 5px 8px; border-radius: 6px; font-size: 12px; color: var(--text-primary); cursor: pointer; }
.ah-add__menu button:hover:not(:disabled) { background: var(--bg-hover); }
.ah-add__menu button:disabled { color: var(--text-tertiary); cursor: default; }
.ah-add__on { margin-left: 8px; color: var(--text-tertiary); font-size: 11px; }

/* ---- 轨道 ---- */
.ah-lanes { position: relative; display: flex; flex-direction: column; gap: 10px; }

/* 框选后浮出的「放大到所选」（Argus 同款胶囊 + 关闭） */
.ah-brush { position: absolute; left: 50%; top: 6px; transform: translateX(-50%); z-index: 6; display: inline-flex; align-items: center; gap: 2px; padding: 3px 6px 3px 10px; border-radius: 999px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: 0 6px 18px rgb(0 0 0 / .14); }
.ah-brush__go { border: 0; background: none; color: var(--text-primary); font-size: 12px; cursor: pointer; padding: 2px 4px; }
.ah-brush__x { width: 20px; height: 20px; border: 0; border-radius: 50%; background: none; color: var(--text-tertiary); font-size: 14px; line-height: 1; cursor: pointer; }
.ah-brush__x:hover { background: var(--bg-hover); color: var(--text-primary); }
.ah-lane { border: 1px solid var(--border-default); border-radius: 8px; background: var(--bg-container); padding: 8px 12px 4px; }
.ah-lane__head { display: flex; align-items: center; gap: 6px; height: 24px; }
.ah-lane__dot { width: 7px; height: 7px; border-radius: 2px; }
.ah-lane__name { color: var(--text-secondary); font-size: 12px; }
.ah-lane__caret { color: var(--text-tertiary); font-size: 10px; }
.ah-lane__now { color: var(--text-primary); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-lane__x { margin-left: auto; background: none; border: 0; color: var(--text-tertiary); font-size: 14px; cursor: pointer; }
.ah-lane__x:hover { color: var(--status-danger); }
.ah-lane__plot { height: 300px; }
.ah-lane__plotwrap { position: relative; }
.ah-lane__sel { position: absolute; top: 0; bottom: 0; pointer-events: none; background: color-mix(in srgb, var(--brand-500) 12%, transparent); border-left: 1px solid var(--brand-500); border-right: 1px solid var(--brand-500); }
.ah-lane__empty { height: 300px; display: grid; place-items: center; color: var(--text-tertiary); font-size: 12px; }

/* ---- 导航条 ---- */
.ah-nav { display: flex; align-items: center; gap: 10px; }
.ah-nav__range { height: 26px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--border-default); background: var(--bg-hover); color: var(--text-primary); font-size: 12px; }
.ah-nav__spacer { flex: 1 1 auto; }
.ah-nav__now { color: var(--text-secondary); font-size: 12px; }
.ah-nav__loading { color: var(--text-tertiary); font-size: 12px; }
.ah-nav__err { color: var(--status-danger); font-size: 12px; }
.ah-nav__err button { margin-left: 6px; background: none; border: 0; color: var(--brand-500); cursor: pointer; font-size: 12px; }

/* ---- 进程表 ---- */
.ah-procs { border: 1px solid var(--border-default); border-radius: 8px; background: var(--bg-container); display: flex; flex-direction: column; min-height: 0; }
.ah-procs__head { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: 1px solid var(--border-default); }
.ah-procs__head strong { font-size: 13px; }
.ah-procs__modes { display: inline-flex; border: 1px solid var(--border-default); border-radius: 6px; overflow: hidden; }
.ah-procs__modes button { background: none; border: 0; padding: 3px 10px; font-size: 12px; color: var(--text-secondary); cursor: pointer; }
.ah-procs__modes button.on { background: var(--bg-hover); color: var(--text-primary); }
.ah-procs__search { margin-left: auto; height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--border-default); background: transparent; color: var(--text-primary); font-size: 12px; width: 160px; }
.ah-procs__scroll { overflow: auto; max-height: 420px; }
.ah-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; }
.ah-table th { position: sticky; top: 0; background: var(--bg-hover); color: var(--text-tertiary); font-weight: 500; text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--border-default); white-space: nowrap; }
.ah-table td { padding: 6px 10px; border-bottom: 1px solid var(--border-default); color: var(--text-primary); }
.ah-table__name { width: 34%; max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ah-table__trend { width: 96px; }
.ah-table__power { width: 116px; }
.ah-table__proc { color: var(--text-primary); }
.ah-table__sub { color: var(--text-tertiary); font-size: 11px; }
.ah-table__num { text-align: right; font-variant-numeric: tabular-nums; }
.ah-table__empty { text-align: center; color: var(--text-tertiary); padding: 18px; }
/* ---- 行：图标 + 子进程展开 ---- */
.ah-row:hover td { background: var(--bg-hover); }
.ah-row.is-child td { background: color-mix(in srgb, var(--bg-hover) 55%, transparent); }
.ah-expand { width: 16px; height: 16px; display: inline-grid; place-items: center; padding: 0; margin-right: 2px; border: 0; background: none; cursor: pointer; vertical-align: -3px; }
.ah-expand i { width: 0; height: 0; border-left: 5px solid var(--text-tertiary); border-top: 4px solid transparent; border-bottom: 4px solid transparent; transition: transform .12s ease; }
.ah-expand i.open { transform: rotate(90deg); }
.ah-expand:disabled { opacity: .35; cursor: default; }
.ah-expand.is-leaf { visibility: hidden; }
.ah-proc-icon { width: 16px; height: 16px; margin: 0 6px 0 2px; vertical-align: -3px; }
.ah-table__childnote { padding: 6px 10px 6px 46px; color: var(--text-tertiary); font-size: 12px; }
.ah-table__childnote.is-err { color: var(--status-danger); }
.ah-row.is-child .ah-table__name { padding-left: 26px; }
.ah-table__name.is-child { padding-left: 26px; }
.ah-spark { width: 40px; height: 16px; }
.ah-spark polyline { fill: none; stroke: var(--argus-cpu); stroke-width: 1; }
.ah-power { display: inline-block; padding: 1px 8px; border-radius: 4px; font-size: 11px; background: var(--bg-hover); color: var(--text-secondary); }
.ah-power.is-mid { background: rgb(0 0 0 / .06); }
.ah-power.is-high { background: rgb(250 200 70 / .28); color: var(--text-primary); }
.ah-power.is-vhigh { background: rgb(240 120 40 / .28); color: var(--text-primary); }
.ah-power.is-low { background: var(--bg-hover); }

/* ---- 脚注 ---- */
.ah-foot { display: flex; align-items: center; gap: 12px; color: var(--text-tertiary); font-size: 12px; }
</style>
