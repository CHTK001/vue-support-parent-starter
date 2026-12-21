<script setup lang="ts">
/**
 * 底部通用栏 · 任务栏监控（Argus 任务栏监控风格）。
 *
 * <p>放在 `ScHostMetricsBar` 的右侧，只消费父级已拿到的实时读数（cpu/mem/disk/io），
 * 详情弹层与历史曲线通过真实接口按需补充（画像快照 + perf 扩展快照 + network + history + 进程列表）。
 * 支持四种样式（标签 / 曲线 / 胶囊 / 大数字）、读数勾选、调整位置（距托盘像素）与关闭监控，
 * 全部设置持久化到 localStorage。宽度不足时曲线样式自动退化为紧凑胶囊样式（对齐参考图）。</p>
 *
 * @author CH
 * @since 4.0.0.59
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import ReIcon from "@repo/ui/re-icon";
import DockPopover from "./dock/DockPopover.vue";
import DockSettingsPanel from "./dock/DockSettings.vue";
import { useDockFeed, type DockAdapter } from "./dock/useDockFeed";
import {
  DOCK_GROUP_COLOR,
  DOCK_GROUP_LABEL,
  DOCK_READINGS,
  loadDockSettings,
  saveDockSettings,
  type DockPopKind,
  type DockSettings as DockSettingsState,
  type DockStyle,
  type MetricGroup,
  type SettingsGroupDef,
} from "./dock/types";
import { clampPct, fmt1, fmtBytes, fmtFreq, fmtMb, fmtPct, fmtRate, fmtUptimeShort } from "./dock/format";
import type { HostHistoryPoint } from "../../api/hostHistory";

interface Props {
  hostId?: number | null;
  cpu?: number;
  mem?: number;
  disk?: number;
  memTotalMb?: number;
  diskTotalGb?: number;
  diskReadKbs?: number;
  diskWriteKbs?: number;
  netRxKbs?: number;
  netTxKbs?: number;
  hasIo?: boolean;
  hasMetrics?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  hostId: null,
  cpu: 0,
  mem: 0,
  disk: 0,
  memTotalMb: 0,
  diskTotalGb: 0,
  diskReadKbs: 0,
  diskWriteKbs: 0,
  netRxKbs: 0,
  netTxKbs: 0,
  hasIo: false,
  hasMetrics: false,
});

const emit = defineEmits<{
  (e: "history", kind: "cpu" | "mem" | "disk" | "diskio" | "net"): void;
  (e: "adjust-change", on: boolean): void;
}>();

/* ==================== 设置（持久化） ==================== */

const settings = reactive<DockSettingsState>(loadDockSettings());
watch(settings, () => saveDockSettings(settings), { deep: true });

/* ==================== 数据源 ==================== */

const feed = useDockFeed(computed(() => props.hostId ?? null));
const fstate = feed.state;
const adapters = computed<DockAdapter[]>(() => feed.adapters.value ?? []);
const perf = computed<Record<string, any> | null>(() => fstate.perf);
const info = computed<Record<string, any>>(() => {
  const raw: Record<string, any> = { ...(fstate.info ?? {}), ...(fstate.liveInfo ?? {}) };
  // 处理器温度 / 功耗 / 当前主频：画像缺失时用 perf 快照真实读数补齐（不覆盖已有值）
  const pc: any = perf.value?.cpu ?? null;
  if (raw.cpuTempC == null && pc?.temperatureC != null) raw.cpuTempC = pc.temperatureC;
  if (raw.cpuPowerW == null && pc?.powerW != null) raw.cpuPowerW = pc.powerW;
  if (raw.cpuFreqMhz == null) {
    const mhz = pc?.currentMhz ?? pc?.avgFreqMhz;
    if (mhz != null) raw.cpuFreqMhz = mhz;
  }
  return raw;
});

const metrics = computed(() => ({
  cpu: props.hasMetrics ? clampPct(props.cpu) : 0,
  mem: props.hasMetrics ? clampPct(props.mem) : 0,
  disk: props.hasMetrics ? clampPct(props.disk) : 0,
  memTotalMb: Number(props.memTotalMb) || Number(info.value.memoryTotalMb) || 0,
  diskTotalGb: Number(props.diskTotalGb) || Number(fstate.metrics.diskTotalGb) || 0,
  diskRead: Number(props.diskReadKbs) || 0,
  diskWrite: Number(props.diskWriteKbs) || 0,
  netRx: Number(props.netRxKbs) || 0,
  netTx: Number(props.netTxKbs) || 0,
  hasMetrics: props.hasMetrics,
  hasIo: props.hasIo,
}));

const uptimeSec = computed<number | null>(() => {
  const cands = [info.value.uptimeSec, fstate.liveInfo.uptimeSec, fstate.metrics.uptimeSec, fstate.liveMetrics.uptimeSec];
  for (const v of cands) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
});

const processCount = computed<number | null>(() => {
  const cands = [fstate.liveInfo.processCount, fstate.liveMetrics.processCount, fstate.info.processCount, fstate.metrics.processCount, fstate.processesTotal];
  for (const v of cands) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
});

/** GPU 摘要（仅当通道提供 GPU 时才出现 GPU 组）：温度 / 核心频率 / 功耗 / 风扇取快照里的真实读数 */
const gpuInfo = computed<{
  name: string; usage: number | null; vmem: number | null;
  temp: number | null; freq: number | null; power: number | null; fan: number | null;
} | null>(() => {
  const list: any[] = Array.isArray(perf.value?.gpus) ? perf.value!.gpus : [];
  const g = list[0] ?? null;
  const name = String(g?.name ?? info.value.gpu ?? "").trim();
  if (!g && !name) return null;
  const numeric = (v: unknown): number | null => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
  const usage = numeric(g?.usagePercent ?? info.value.gpuPercent);
  const hasMem = g && (g.memoryUsed != null || g.sharedUsed != null);
  const vmem = hasMem ? (Number(g.memoryUsed) || 0) + (Number(g.sharedUsed) || 0) : null;
  return {
    name: name || "GPU",
    usage,
    vmem,
    temp: numeric(g?.temperatureC ?? info.value.gpuTempC),
    freq: numeric(g?.coreFreqMhz),
    power: numeric(g?.powerW ?? info.value.gpuPowerW),
    fan: numeric(g?.fanPercent),
  };
});

/* ==================== 实时采样序列（本页打开后累积） ==================== */

const liveSeries = reactive({
  cpu: [] as number[],
  mem: [] as number[],
  diskRead: [] as number[],
  diskWrite: [] as number[],
  netRx: [] as number[],
  netTx: [] as number[],
  gpu: [] as number[],
});

function pushCap(arr: number[], v: unknown): void {
  const n = Number(v);
  if (!Number.isFinite(n)) return;
  const last = arr[arr.length - 1];
  if (last === n) return;
  arr.push(n);
  if (arr.length > 40) arr.splice(0, arr.length - 40);
}

let lastLiveHost: number | null = null;
watch(
  () => [props.hostId, props.cpu, props.mem, props.diskReadKbs, props.diskWriteKbs, props.netRxKbs, props.netTxKbs, props.hasMetrics, props.hasIo, gpuInfo.value?.usage] as const,
  () => {
    const hid = props.hostId ?? null;
    if (hid !== lastLiveHost) {
      lastLiveHost = hid;
      liveSeries.cpu.length = 0;
      liveSeries.mem.length = 0;
      liveSeries.diskRead.length = 0;
      liveSeries.diskWrite.length = 0;
      liveSeries.netRx.length = 0;
      liveSeries.netTx.length = 0;
      liveSeries.gpu.length = 0;
    }
    if (props.hasMetrics) {
      pushCap(liveSeries.cpu, props.cpu);
      pushCap(liveSeries.mem, props.mem);
    }
    if (props.hasIo) {
      pushCap(liveSeries.diskRead, props.diskReadKbs);
      pushCap(liveSeries.diskWrite, props.diskWriteKbs);
      pushCap(liveSeries.netRx, props.netRxKbs);
      pushCap(liveSeries.netTx, props.netTxKbs);
    }
    if (gpuInfo.value?.usage != null) pushCap(liveSeries.gpu, gpuInfo.value.usage);
  },
  { immediate: true },
);

/* ==================== 读数选择（含动态主网卡） ==================== */

/** 当前选中的网络读数 key：显式勾选的 net.*（且在当前主机可用）否则回落到主网卡 / 全部网卡 */
const netKey = computed<string>(() => {
  const keys = Object.keys(settings.readings).filter(k => k.startsWith("net.") && settings.readings[k]);
  for (const k of keys) {
    if (k === "net.all" || adapters.value.some(a => `net.${a.key}` === k)) return k;
  }
  return adapters.value.length ? `net.${adapters.value[0].key}` : "net.all";
});
const netAdapter = computed<DockAdapter | null>(() => {
  const k = netKey.value;
  if (k === "net.all") return null;
  return adapters.value.find(a => `net.${a.key}` === k) ?? null;
});
const netPrefix = computed(() => netAdapter.value?.label ?? "网络");

const settingsGroups = computed<SettingsGroupDef[]>(() => {
  const fixed = (g: MetricGroup) => DOCK_READINGS
    .filter(r => r.group === g)
    .map(r => ({ key: r.key, label: r.label, checked: !!settings.readings[r.key] }));
  const netItems: SettingsGroupDef["items"] = [
    { key: "net.all", label: "全部网卡", checked: netKey.value === "net.all" },
    ...adapters.value.map(a => ({
      key: `net.${a.key}`,
      label: a.label,
      checked: netKey.value === `net.${a.key}`,
    })),
  ];
  return [
    { key: "cpu", label: DOCK_GROUP_LABEL.cpu, color: DOCK_GROUP_COLOR.cpu, items: fixed("cpu") },
    { key: "mem", label: DOCK_GROUP_LABEL.mem, color: DOCK_GROUP_COLOR.mem, items: fixed("mem") },
    { key: "gpu", label: DOCK_GROUP_LABEL.gpu, color: DOCK_GROUP_COLOR.gpu, items: fixed("gpu") },
    { key: "disk", label: DOCK_GROUP_LABEL.disk, color: DOCK_GROUP_COLOR.disk, items: fixed("disk") },
    { key: "net", label: DOCK_GROUP_LABEL.net, color: DOCK_GROUP_COLOR.net, items: netItems },
    { key: "other", label: DOCK_GROUP_LABEL.other, color: DOCK_GROUP_COLOR.other, items: fixed("other") },
  ];
});

function toggleReading(key: string): void {
  if (key.startsWith("net.")) {
    for (const k of Object.keys(settings.readings)) {
      if (k.startsWith("net.")) delete settings.readings[k];
    }
    settings.readings[key] = true;
    return;
  }
  settings.readings[key] = !settings.readings[key];
}

/* ==================== 卡片数据 ==================== */

interface DockRow { label: string; value: string; primary?: boolean }
interface DockCard { key: string; label: string; group: MetricGroup; kind: DockPopKind | null; color: string; rows: DockRow[] }

const cards = computed<DockCard[]>(() => {
  const r = settings.readings;
  const out: DockCard[] = [];
  const cpuUsage = !!r["cpu.usage"];
  const cpuTemp = !!r["cpu.temp"];
  const cpuFreq = !!r["cpu.freq"];
  const cpuPower = !!r["cpu.power"];
  if (cpuUsage || cpuTemp || cpuFreq || cpuPower) {
    const rows: DockRow[] = [];
    if (cpuUsage) rows.push({ label: "CPU", value: metrics.value.hasMetrics ? fmtPct(metrics.value.cpu) : "—", primary: true });
    if (cpuTemp) rows.push({ label: cpuUsage ? "温度" : "CPU温度", value: info.value.cpuTempC == null ? "—" : `${fmt1(info.value.cpuTempC)}°C`, primary: !cpuUsage });
    if (cpuFreq) rows.push({ label: cpuUsage ? "频率" : "CPU频率", value: info.value.cpuFreqMhz != null ? fmtFreq(info.value.cpuFreqMhz) : fmtFreq(perf.value?.cpu?.baseMhz), primary: !cpuUsage && !cpuTemp });
    if (cpuPower) rows.push({ label: cpuUsage ? "功耗" : "CPU功耗", value: info.value.cpuPowerW == null ? "—" : `${fmt1(info.value.cpuPowerW)}W`, primary: !cpuUsage && !cpuTemp && !cpuFreq });
    out.push({ key: "cpu", label: "CPU", group: "cpu", kind: "cpu", color: DOCK_GROUP_COLOR.cpu, rows });
  }

  const memUsage = !!r["mem.usage"];
  const memUsed = !!r["mem.used"];
  if (memUsage || memUsed) {
    const rows: DockRow[] = [];
    if (memUsage) rows.push({ label: "内存", value: metrics.value.hasMetrics ? fmtPct(metrics.value.mem) : "—", primary: true });
    if (memUsed) {
      const total = metrics.value.memTotalMb;
      const usedMb = Number(info.value.memoryUsedMb) || (total > 0 ? (total * metrics.value.mem) / 100 : 0);
      rows.push({ label: memUsage ? "用量" : "内存用量", value: usedMb > 0 ? fmtMb(usedMb) : "—", primary: !memUsage });
    }
    out.push({ key: "mem", label: "内存", group: "mem", kind: "mem", color: DOCK_GROUP_COLOR.mem, rows });
  }

  if (gpuInfo.value) {
    const g = gpuInfo.value;
    const rows: DockRow[] = [];
    if (r["gpu.usage"]) rows.push({ label: "GPU", value: g.usage == null ? "—" : fmtPct(g.usage), primary: true });
    if (r["gpu.vmem"]) rows.push({ label: "显存", value: g.vmem == null ? "—" : fmtBytes(g.vmem), primary: !r["gpu.usage"] });
    if (r["gpu.temp"]) rows.push({ label: r["gpu.usage"] ? "温度" : "GPU温度", value: g.temp == null ? "—" : `${fmt1(g.temp)}°C`, primary: !r["gpu.usage"] && !r["gpu.vmem"] });
    if (r["gpu.freq"]) rows.push({ label: r["gpu.usage"] ? "频率" : "GPU频率", value: g.freq == null ? "—" : fmtFreq(g.freq), primary: !r["gpu.usage"] && !r["gpu.vmem"] && !r["gpu.temp"] });
    if (r["gpu.power"]) rows.push({ label: r["gpu.usage"] ? "功耗" : "GPU功耗", value: g.power == null ? "—" : `${fmt1(g.power)}W`, primary: !r["gpu.usage"] && !r["gpu.vmem"] && !r["gpu.temp"] && !r["gpu.freq"] });
    if (r["gpu.fan"]) rows.push({ label: r["gpu.usage"] ? "风扇" : "GPU风扇", value: g.fan == null ? "—" : `${Math.round(g.fan)}%`, primary: false });
    if (rows.length) out.push({ key: "gpu", label: "GPU", group: "gpu", kind: "gpu", color: DOCK_GROUP_COLOR.gpu, rows });
  }

  const diskIo = !!r["disk.io"];
  const diskActive = !!r["disk.active"];
  const diskTemp = !!r["disk.temp"];
  if (diskIo || diskActive || diskTemp) {
    const rows: DockRow[] = [];
    if (diskIo) {
      rows.push({ label: "读", value: fmtRate(metrics.value.hasIo ? metrics.value.diskRead : null), primary: true });
      rows.push({ label: "写", value: fmtRate(metrics.value.hasIo ? metrics.value.diskWrite : null) });
    }
    if (diskActive) {
      const d: any = Array.isArray(perf.value?.disks) ? [...(perf.value!.disks as any[])].sort((a, b) => (Number(b?.activePercent) || 0) - (Number(a?.activePercent) || 0))[0] : null;
      rows.push({ label: diskIo ? "活动" : "磁盘活动", value: d?.activePercent == null ? "—" : fmtPct(d.activePercent), primary: !diskIo });
    }
    if (diskTemp) {
      // 多块盘取最高温度（与「活动」取最忙一块盘同一口径）
      const temps = Array.isArray(perf.value?.disks)
        ? (perf.value!.disks as any[])
          .map(x => (x?.temperatureC != null && Number.isFinite(Number(x.temperatureC)) ? Number(x.temperatureC) : null))
          .filter((v): v is number => v != null)
        : [];
      const t = temps.length ? Math.max(...temps) : null;
      rows.push({ label: diskIo ? "温度" : "磁盘温度", value: t == null ? "—" : `${fmt1(t)}°C`, primary: !diskIo && !diskActive });
    }
    out.push({ key: "disk", label: "磁盘", group: "disk", kind: "disk", color: DOCK_GROUP_COLOR.disk, rows });
  }

  // 网络：始终跟随当前选中的网络读数（至少一个）
  {
    const rows: DockRow[] = [
      { label: `${netPrefix.value}↓`, value: fmtRate(metrics.value.hasIo ? metrics.value.netRx : null), primary: true },
      { label: `${netPrefix.value}↑`, value: fmtRate(metrics.value.hasIo ? metrics.value.netTx : null) },
    ];
    out.push({ key: "net", label: "网络", group: "net", kind: "net", color: DOCK_GROUP_COLOR.net, rows });
  }

  if (r["other.uptime"]) {
    out.push({
      key: "other", label: "其他", group: "other", kind: null, color: DOCK_GROUP_COLOR.other,
      rows: [{ label: "运行", value: uptimeSec.value ? fmtUptimeShort(uptimeSec.value) : "—", primary: true }],
    });
  }
  for (const c of out) {
    if (c.rows.length && !c.rows.some(row => row.primary)) c.rows[0].primary = true;
  }
  return out;
});

/* ==================== 趋势曲线 ==================== */

function histVals(hist: HostHistoryPoint[], pick: (p: HostHistoryPoint) => number): number[] {
  const out: number[] = [];
  for (const p of hist ?? []) {
    const v = pick(p);
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}

const seriesByKind = computed<Record<DockPopKind, number[]>>(() => {
  const hist = fstate.history ?? [];
  const lv = liveSeries;
  const merge = (a: number[], b: number[]) => [...a, ...b].slice(-60);
  const diskSum = (arr: number[]) => arr.reduce((s, v) => s + v, 0);
  // 实时磁盘/网络只有逐项数组：按索引合并 read + write / rx + tx
  const combine = (x: number[], y: number[]) => x.map((v, i) => v + (y[i] ?? 0));
  return {
    cpu: merge(histVals(hist, p => Number(p.cpuPercent)), lv.cpu),
    mem: merge(histVals(hist, p => Number(p.memPercent)), lv.mem),
    disk: merge(histVals(hist, p => (Number(p.diskReadKbs) || 0) + (Number(p.diskWriteKbs) || 0)), combine(lv.diskRead, lv.diskWrite)),
    net: merge(histVals(hist, p => (Number(p.netRxKb) || 0) + (Number(p.netTxKb) || 0)), combine(lv.netRx, lv.netTx)),
    gpu: merge(histVals(hist, p => Number(p.gpuPercent)), lv.gpu),
  };
});

function sparkOf(vals: number[], fallback: number | null): { line: string; area: string } {
  let list = vals.slice(-40);
  if (!list.length) list = fallback == null ? [] : [fallback, fallback];
  else if (list.length === 1) list = [list[0], list[0]];
  if (!list.length) return { line: "", area: "" };
  const max = Math.max(...list, 1) * 1.12;
  const n = list.length;
  const pts = list.map((v, i) => {
    const x = n === 1 ? 50 : (i / (n - 1)) * 100;
    const y = 30 - Math.max(0, Math.min(1, (Number(v) || 0) / max)) * 28 - 1;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  });
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");
  return { line, area: `${line} L100,30 L0,30 Z` };
}

function cardSpark(card: DockCard): { line: string; area: string } {
  if (!card.kind) return { line: "", area: "" };
  const fallback = card.kind === "cpu" ? (props.hasMetrics ? metrics.value.cpu : null)
    : card.kind === "mem" ? (props.hasMetrics ? metrics.value.mem : null)
      : card.kind === "disk" ? (props.hasIo ? metrics.value.diskRead + metrics.value.diskWrite : null)
        : card.kind === "net" ? (props.hasIo ? metrics.value.netRx + metrics.value.netTx : null)
          : gpuInfo.value?.usage ?? null;
  return sparkOf(seriesByKind.value[card.kind] ?? [], fallback);
}

/* ==================== 宽度自适应（窄 → 胶囊） ==================== */

const rootRef = ref<HTMLElement | null>(null);
const compact = ref(false);
let ro: ResizeObserver | null = null;
const naturalGap = ref(0);

function measureCompact(): void {
  const el = rootRef.value;
  if (!el) return;
  // 按整个底部条的可用宽度判断：窄 → 胶囊（每组仅保留主读数）；宽 → 曲线卡片（参考图）
  const strip = el.closest(".as-work__bottom") as HTMLElement | null;
  const avail = strip ? strip.clientWidth : el.getBoundingClientRect().width;
  if (!(avail > 0)) { compact.value = false; return; }
  // 曲线卡片（卡片内容 + 迷你曲线 + 间距）加上左侧概要/连接信息的预估宽度；
  // 勾选的读数越多所需宽度越大，余量不足时降级胶囊，避免撑出底部条。
  const list = cards.value;
  const cardCount = Math.max(1, list.length);
  const tallest = list.reduce((m, c) => Math.max(m, c.rows.length), 1);
  const curveNeed = cardCount * 190 + Math.max(0, tallest - 1) * 18 + 90 + 240;
  compact.value = avail < Math.max(980, curveNeed);
}

/**
 * 估算「未偏移时」指标块右缘到工作区底部条右缘的固定间距：
 * 底部条右内边距 + Dock 开关宽度 + 间隙（不依赖当前 margin-right，偏移后仍稳定）。
 */
function measureNaturalGap(): void {
  const el = rootRef.value;
  const strip = el?.closest(".as-work__bottom") as HTMLElement | null;
  if (!el || !strip) { naturalGap.value = 0; return; }
  const cs = getComputedStyle(strip);
  const padR = parseFloat(cs.paddingRight) || 0;
  const gap = parseFloat((cs as any).columnGap || cs.gap) || 0;
  const foot = strip.querySelector(".as-work__foot") as HTMLElement | null;
  const footW = foot ? foot.getBoundingClientRect().width : 0;
  naturalGap.value = Math.round(padR + footW + (foot ? gap : 0));
}

const effectiveStyle = computed<DockStyle>(() => {
  if (settings.style === "curve" && compact.value) return "capsule";
  return settings.style;
});

/* ==================== 调整位置（距托盘） ==================== */

const adjusting = ref(false);
const dragExtra = ref(0);
const prevTrayPx = ref<number | null>(null);
const adjustPos = reactive({ left: 0, bottom: 0 });
let dragState: { startX: number; startExtra: number; maxExtra: number } | null = null;

const savedExtra = computed(() => {
  if (settings.trayPx == null) return 0;
  return Math.max(0, Math.round(settings.trayPx - naturalGap.value));
});
const extraPx = computed(() => {
  if (adjusting.value) return dragExtra.value;
  if (settings.trayPx == null) return 0;
  return savedExtra.value;
});
const trayNow = computed(() => Math.round(naturalGap.value + extraPx.value));

function maxExtraOf(): number {
  const el = rootRef.value;
  const parent = el?.parentElement as HTMLElement | null;
  if (!el || !parent) return 0;
  const pr = parent.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  return Math.max(0, Math.round(pr.width - er.width - 4));
}

function placeAdjustPanel(): void {
  const el = rootRef.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  adjustPos.left = Math.max(8, Math.min(r.left, window.innerWidth - 336));
  adjustPos.bottom = Math.max(8, window.innerHeight - r.top + 10);
}

function startAdjust(): void {
  settingsOpen.value = false;
  dropPopover();
  prevTrayPx.value = settings.trayPx;
  adjusting.value = true;
  dragExtra.value = savedExtra.value;
  emit("adjust-change", true);
  nextTick(() => {
    placeAdjustPanel();
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragEnd);
  });
}

function onAdjustPointerDown(e: PointerEvent): void {
  if (!adjusting.value) return;
  e.preventDefault();
  e.stopPropagation();
  dragState = { startX: e.clientX, startExtra: dragExtra.value, maxExtra: maxExtraOf() };
}

function onDragMove(e: PointerEvent): void {
  if (!dragState) return;
  const next = dragState.startExtra + (dragState.startX - e.clientX);
  dragExtra.value = Math.max(0, Math.min(dragState.maxExtra, Math.round(next)));
  placeAdjustPanel();
}

function onDragEnd(): void {
  if (!dragState) return;
  dragState = null;
  // 吸附：贴近两端边界时贴边（右缘 / 读数全部显示的最远处）
  const max = maxExtraOf();
  if (dragExtra.value <= 10) dragExtra.value = 0;
  else if (dragExtra.value >= max - 10) dragExtra.value = max;
  placeAdjustPanel();
}

function finishAdjust(): void {
  if (!adjusting.value) return;
  const extra = dragExtra.value;
  settings.trayPx = extra <= 0 ? null : Math.round(naturalGap.value + extra);
  adjusting.value = false;
  dragState = null;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragEnd);
  emit("adjust-change", false);
  nextTick(() => { naturalGap.value = 0; measureNaturalGap(); });
}

function cancelAdjust(): void {
  if (!adjusting.value) return;
  adjusting.value = false;
  dragState = null;
  dragExtra.value = 0;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragEnd);
  emit("adjust-change", false);
}

function resetAdjust(): void {
  settings.trayPx = null;
  dragExtra.value = 0;
  adjusting.value = false;
  dragState = null;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragEnd);
  emit("adjust-change", false);
  nextTick(() => { naturalGap.value = 0; measureNaturalGap(); });
}

/* ==================== 详情弹层 ==================== */

const pop = reactive<{ open: boolean; kind: DockPopKind; left: number; bottom: number; pinned: boolean }>({
  open: false, kind: "cpu", left: 0, bottom: 0, pinned: false,
});
let hideTimer: ReturnType<typeof setTimeout> | null = null;

function clearHide(): void {
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
}

function openPop(kind: DockPopKind, el: HTMLElement | null, pin = false): void {
  if (!el || adjusting.value) return;
  clearHide();
  const r = el.getBoundingClientRect();
  const width = 328;
  pop.kind = kind;
  pop.left = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8));
  pop.bottom = Math.max(8, window.innerHeight - r.top + 10);
  pop.open = true;
  if (pin) pop.pinned = true;
  // 真实接口刷新（有节流）与进程懒加载
  void feed.refreshLight();
  void feed.ensureProcesses();
}

function scheduleClose(): void {
  clearHide();
  if (pop.pinned) return;
  hideTimer = setTimeout(() => { pop.open = false; }, 180);
}

function dropPopover(): void {
  clearHide();
  pop.open = false;
  pop.pinned = false;
}

function onCardEnter(card: DockCard, e: Event): void {
  if (!card.kind || adjusting.value) return;
  openPop(card.kind, e.currentTarget as HTMLElement);
}

function onCardLeave(): void {
  scheduleClose();
}

function onCardClick(card: DockCard, e: Event): void {
  if (!card.kind || adjusting.value) return;
  if (pop.open && pop.kind === card.kind && pop.pinned) { dropPopover(); return; }
  openPop(card.kind, e.currentTarget as HTMLElement, true);
}

/* ==================== 设置面板 ==================== */

const settingsOpen = ref(false);
const settingsPos = reactive({ left: 0, bottom: 0 });
const settingsRef = ref<any>(null);
const adjustRef = ref<HTMLElement | null>(null);

function openSettings(): void {
  if (adjusting.value) return;
  dropPopover();
  const el = rootRef.value;
  if (el) {
    const r = el.getBoundingClientRect();
    settingsPos.left = Math.max(8, Math.min(r.right - 372, window.innerWidth - 380));
    settingsPos.bottom = Math.max(8, window.innerHeight - r.top + 10);
  }
  settingsOpen.value = true;
}

function toggleSettings(): void {
  if (settingsOpen.value) settingsOpen.value = false;
  else openSettings();
}

function setStyle(style: DockStyle): void {
  settings.style = style;
}

function disableDock(): void {
  settings.enabled = false;
  settingsOpen.value = false;
  dropPopover();
}

function enableDock(): void {
  settings.enabled = true;
  nextTick(() => { measureCompact(); naturalGap.value = 0; measureNaturalGap(); });
}

/* ==================== 全局事件 ==================== */

function onDocPointerDown(e: PointerEvent): void {
  const t = e.target as Node | null;
  if (!t) return;
  // 调整位置：点其他位置也会完成（参考图提示）
  if (adjusting.value) {
    const inDock = rootRef.value && rootRef.value.contains(t);
    const inPanel = adjustRef.value && adjustRef.value.contains(t);
    if (!inDock && !inPanel) finishAdjust();
    return;
  }
  if (settingsOpen.value) {
    const inDock = rootRef.value && rootRef.value.contains(t);
    const panelEl = (settingsRef.value?.$el as Node | undefined) ?? null;
    const inPanel = !!panelEl && panelEl.contains(t);
    if (!inDock && !inPanel) settingsOpen.value = false;
  }
  if (pop.open) {
    const inPop = (t as HTMLElement).closest?.(".mdp");
    const inDock = rootRef.value && rootRef.value.contains(t);
    if (!inPop && !inDock) dropPopover();
  }
}

function onDocKeydown(e: KeyboardEvent): void {
  if (e.key !== "Escape") return;
  if (adjusting.value) { cancelAdjust(); return; }
  if (settingsOpen.value) { settingsOpen.value = false; return; }
  if (pop.open) dropPopover();
}

function onWindowResize(): void {
  measureCompact();
  if (adjusting.value) placeAdjustPanel();
  if (settingsOpen.value) openSettings();
  if (pop.open) dropPopover();
}

onMounted(() => {
  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("keydown", onDocKeydown, true);
  window.addEventListener("resize", onWindowResize);
  if (typeof ResizeObserver !== "undefined" && rootRef.value) {
    ro = new ResizeObserver(() => measureCompact());
    ro.observe(rootRef.value);
    const strip = rootRef.value.closest(".as-work__bottom") as HTMLElement | null;
    if (strip) ro.observe(strip);
  }
  nextTick(() => { measureCompact(); naturalGap.value = 0; measureNaturalGap(); });
});

// 读数勾选/动态 GPU 卡变化时重新评估宽度
watch(
  () => cards.value.map(c => `${c.group}:${c.rows.length}`).join("|"),
  () => { nextTick(measureCompact); },
);

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onDocPointerDown, true);
  document.removeEventListener("keydown", onDocKeydown, true);
  window.removeEventListener("resize", onWindowResize);
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragEnd);
  ro?.disconnect();
  clearHide();
  if (adjusting.value) emit("adjust-change", false);
});

const popAdapter = computed<DockAdapter | null>(() => netAdapter.value);
</script>

<template>
  <div
    ref="rootRef"
    class="md"
    :class="['md--' + effectiveStyle, { 'md--adjusting': adjusting, 'md--compact': compact, 'md--off': !settings.enabled }]"
    :style="{ marginRight: extraPx + 'px' }"
    role="group"
    aria-label="主机指标任务栏监控"
    @contextmenu.prevent="openSettings"
  >
    <!-- 关闭后：保留一个轻量开启入口，避免用户找不到重新打开 -->
    <button v-if="!settings.enabled" type="button" class="md__enable" title="开启任务栏监控" @click="enableDock">
      任务栏监控已关闭 · 开启
    </button>

    <template v-else>
      <div
        v-for="card in cards"
        :key="card.key"
        class="md-g"
        :class="[`md-g--${card.group}`, { 'md-g--interactive': !!card.kind }]"
        :style="{ '--md-tone': card.color }"
        :data-kind="card.kind || card.group"
        @mouseenter="onCardEnter(card, $event)"
        @mouseleave="onCardLeave"
        @click="onCardClick(card, $event)"
        @pointerdown="adjusting ? onAdjustPointerDown($event) : null"
      >
        <!-- 曲线：卡片 + 右侧迷你曲线 -->
        <template v-if="effectiveStyle === 'curve'">
          <span class="md-card__info">
            <span v-for="(row, i) in card.rows" :key="i" class="md-row" :class="{ 'is-primary': row.primary }">
              <span class="md-row__label" :style="row.primary ? { color: card.color } : undefined">{{ row.label }}</span>
              <b class="md-row__val pf-mono">{{ row.value }}</b>
            </span>
          </span>
          <svg v-if="card.kind" class="md-card__spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
            <path v-if="cardSpark(card).area" :d="cardSpark(card).area" class="md-card__area" />
            <path v-if="cardSpark(card).line" :d="cardSpark(card).line" class="md-card__line" />
          </svg>
        </template>

        <!-- 胶囊：圆角胶囊，紧凑一行 -->
        <template v-else-if="effectiveStyle === 'capsule'">
          <span class="md-pill__inner">
            <span v-for="(row, i) in card.rows" :key="i" class="md-pill__row" :class="{ 'is-primary': row.primary }">
              <span class="md-pill__dot" v-if="i === 0 && card.group !== 'disk' && card.group !== 'net'" :style="{ background: card.color }" />
              <span class="md-pill__label" :style="{ color: card.color }">{{ row.label }}</span>
              <b class="md-pill__val pf-mono">{{ row.value }}</b>
            </span>
          </span>
        </template>

        <!-- 标签：纯文字 -->
        <template v-else-if="effectiveStyle === 'label'">
          <span v-for="(row, i) in card.rows" :key="i" class="md-lab__row" :class="{ 'is-primary': row.primary }">
            <span class="md-lab__label" :style="{ color: card.color }">{{ row.label }}</span>
            <b class="md-lab__val pf-mono">{{ row.value }}</b>
          </span>
        </template>

        <!-- 大数字：小标签 + 大号数值 -->
        <template v-else>
          <span v-for="(row, i) in card.rows" :key="i" class="md-big__item" :class="{ 'is-primary': row.primary }">
            <small :style="{ color: card.color }">{{ row.label }}</small>
            <b class="pf-mono">{{ row.value }}</b>
          </span>
        </template>
      </div>

      <button
        type="button"
        class="md__gear"
        title="任务栏监控设置"
        aria-label="任务栏监控设置"
        @click.stop="toggleSettings"
      >
        <ReIcon name="Setting" :size="13" />
      </button>
    </template>

    <!-- 详情弹层 -->
    <Teleport to="body">
      <DockPopover
        v-if="pop.open"
        :kind="pop.kind"
        :info="info"
        :perf="perf"
        :metrics="metrics"
        :feed="fstate"
        :live-series="liveSeries"
        :adapter="popAdapter"
        :process-count="processCount"
        :left="pop.left"
        :bottom="pop.bottom"
        @history="(k) => emit('history', k)"
        @retry-processes="feed.ensureProcesses(true)"
        @pointer-enter="clearHide"
        @pointer-leave="scheduleClose"
      />
    </Teleport>

    <!-- 自定义面板 -->
    <Teleport to="body">
      <DockSettingsPanel
        v-if="settingsOpen"
        ref="settingsRef"
        :settings="settings"
        :groups="settingsGroups"
        :left="settingsPos.left"
        :bottom="settingsPos.bottom"
        @set-style="setStyle"
        @toggle-reading="toggleReading"
        @adjust="startAdjust"
        @disable="disableDock"
        @close="settingsOpen = false"
      />
    </Teleport>

    <!-- 调整位置面板（距托盘 + 恢复默认 / 取消 / 完成） -->
    <Teleport to="body">
      <div v-if="adjusting" ref="adjustRef" class="md-adj" :style="{ left: adjustPos.left + 'px', bottom: adjustPos.bottom + 'px' }" role="dialog" aria-label="调整监控位置">
        <div class="md-adj__head">
          <span class="md-adj__dist">距托盘 <b class="pf-mono">{{ trayNow }} px</b></span>
          <span class="md-adj__btns">
            <button type="button" class="md-adj__btn" @click="resetAdjust">恢复默认</button>
            <button type="button" class="md-adj__btn" @click="cancelAdjust">取消</button>
            <button type="button" class="md-adj__btn is-primary" @click="finishAdjust">完成</button>
          </span>
        </div>
        <p class="md-adj__desc">拖动监控调整位置，在边缘与读数全部显示的最远处吸附；单击其他位置也会完成。</p>
      </div>
    </Teleport>
  </div>
</template>

<style scoped lang="scss">
/* ===== 根（底色/文字全部走 koi 令牌，明暗自适应） ===== */
.md {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  min-width: 0;
  max-width: 100%;
  min-height: 38px;
  padding: 4px 2px;
  white-space: nowrap;
  color: var(--text-primary);
  font-size: 12px;
  transition: margin-right 0.12s var(--ease-out, ease);
}
.md--adjusting { transition: none; cursor: grab; }
/* 调整位置时整块虚线框（对应参考图）：框在指标块整体上，不逐卡描边 */
.md.md--adjusting {
  outline: 1.5px dashed var(--brand-500);
  outline-offset: 2px;
  border-radius: 8px;
}
.md--adjusting:active { cursor: grabbing; }

.md__enable {
  padding: 3px 10px;
  border: 1px solid var(--border-default);
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}
.md__enable:hover { background: var(--bg-hover); color: var(--text-primary); }

.md-g { display: inline-flex; align-items: center; min-width: 0; }
.md-g--interactive { cursor: pointer; }
.md-g:focus-visible, .md__gear:focus-visible, .md__enable:focus-visible { outline: var(--focus-ring); outline-offset: -2px; }

.pf-mono { font-family: var(--font-mono, ui-monospace, Consolas, monospace); font-variant-numeric: tabular-nums; }

/* ===== 曲线样式（宽） ===== */
.md--curve .md-g {
  position: relative;
  gap: 8px;
  height: auto;
  min-height: 44px;
  padding: 4px 10px;
  box-sizing: border-box;
  border-radius: 8px;
  background: var(--bg-fill);
  overflow: hidden;
  transition: background-color 0.14s ease;
}
.md--curve .md-g:hover { background: var(--bg-hover); }
.md-card__info { display: flex; flex-direction: column; gap: 2px; min-width: 0; z-index: 1; }
.md-row { display: inline-flex; align-items: baseline; gap: 5px; line-height: 1.15; white-space: nowrap; }
.md-row__label { font-size: 11px; color: var(--text-secondary); }
.md-row.is-primary .md-row__label { font-size: 11.5px; font-weight: 600; }
.md-row__val { font-size: 13.5px; font-weight: 700; color: var(--text-primary); }
.md-row:not(.is-primary) .md-row__val { font-size: 11px; font-weight: 600; color: var(--text-secondary); }
.md-card__spark { flex: none; width: 78px; height: 32px; align-self: center; opacity: 0.95; }
.md-card__line { fill: none; stroke: var(--md-tone); stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.md-card__area { fill: var(--md-tone); opacity: 0.18; stroke: none; }

/* ===== 胶囊样式（紧凑，宽度不足时曲线自动退化到此形态） ===== */
.md--capsule .md-g {
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--bg-fill);
  transition: background-color 0.14s ease;
}
.md--capsule .md-g:hover { background: var(--bg-hover); }
.md-pill__inner { display: inline-flex; align-items: baseline; gap: 8px; white-space: nowrap; }
.md-pill__row { display: inline-flex; align-items: baseline; gap: 5px; }
.md-pill__dot { width: 6px; height: 6px; border-radius: 50%; flex: none; align-self: center; }
.md-pill__label { font-size: 11.5px; font-weight: 600; }
.md-pill__val { font-size: 12px; font-weight: 600; color: var(--text-primary); }
.md-g--disk .md-pill__row,
.md-g--net .md-pill__row { gap: 5px; }
.md-g--disk .md-pill__label,
.md-g--net .md-pill__label { font-size: 11px; }
.md-g--disk .md-pill__row + .md-pill__row,
.md-g--net .md-pill__row + .md-pill__row { margin-left: 2px; }

/* ===== 标签样式 ===== */
.md--label .md-g { gap: 4px; padding: 0 4px; font-size: 12px; }
.md-lab__row { display: inline-flex; align-items: baseline; gap: 4px; }
.md-lab__label { font-weight: 600; }
.md-lab__val { margin-right: 6px; font-weight: 600; color: var(--text-primary); }

/* ===== 大数字样式 ===== */
.md--big .md-g { gap: 10px; padding: 0 6px; }
.md-big__item { display: inline-flex; flex-direction: column; align-items: flex-start; line-height: 1.05; }
.md-big__item small { font-size: 10px; font-weight: 600; }
.md-big__item b { font-size: 18px; font-weight: 700; color: var(--text-primary); }

/* ===== 设置齿轮（悬停显形） ===== */
.md__gear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin-left: -2px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}
.md:hover .md__gear,
.md__gear:focus-visible { opacity: 1; }
.md__gear:hover { background: var(--bg-hover); color: var(--text-primary); }

/* ===== 调整位置面板 ===== */
.md-adj {
  position: fixed;
  z-index: 3400;
  width: 320px;
  max-width: calc(100vw - 16px);
  padding: 10px 12px 9px;
  border: 1px solid var(--el-border-color-lighter, var(--border-default));
  border-radius: 10px;
  background: var(--el-bg-color-overlay, var(--bg-container));
  box-shadow: var(--shadow-lg, 0 8px 24px rgb(0 0 0 / 0.2));
  color: var(--el-text-color-primary, var(--text-primary));
  font-size: 12px;
}
.md-adj__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.md-adj__dist { font-size: 12.5px; color: var(--el-text-color-regular, var(--text-secondary)); white-space: nowrap; }
.md-adj__dist b { margin-left: 3px; font-size: 13px; color: var(--el-text-color-primary, var(--text-primary)); }
.md-adj__btns { display: inline-flex; align-items: center; gap: 4px; }
.md-adj__btn {
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--el-border-color-lighter, var(--border-default));
  border-radius: 5px;
  background: var(--el-bg-color, var(--bg-container));
  color: var(--el-text-color-regular, var(--text-secondary));
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}
.md-adj__btn:hover { border-color: var(--el-border-color, var(--border-default)); color: var(--el-text-color-primary, var(--text-primary)); }
.md-adj__btn.is-primary { border-color: var(--brand-500, var(--el-color-primary)); background: var(--brand-500, var(--el-color-primary)); color: var(--text-inverse, #fff); }
.md-adj__btn.is-primary:hover { background: var(--brand-600, var(--el-color-primary)); color: var(--text-inverse, #fff); }
.md-adj__desc { margin: 8px 0 0; color: var(--el-text-color-secondary, var(--text-secondary)); font-size: 11.5px; line-height: 1.55; }

/* 紧凑模式（底部条可用宽度不足）：进一步收紧间距，只保留每组主读数，保证不出现横向溢出 */
.md--compact { gap: 5px; }
.md--compact.md--capsule .md-g { height: 26px; padding: 0 7px; }
.md--compact .md-pill__inner { gap: 5px; }
.md--compact .md-pill__row { gap: 3px; }
.md--compact .md-pill__val { font-size: 11.5px; }
.md--compact .md-pill__row:not(.is-primary),
.md--compact .md-lab__row:not(.is-primary),
.md--compact .md-big__item:not(.is-primary),
.md--compact .md-row:not(.is-primary) { display: none; }
.md--compact .md-lab__val { margin-right: 0; }
.md--compact .md__gear { width: 18px; height: 18px; margin-left: -3px; }
.md--compact .md__enable { padding: 2px 8px; font-size: 11px; }

/* 极窄容器：优先保住 CPU / 内存 / 网络等核心读数，隐藏次要分组 */
@container (max-width: 720px) {
  .md--compact .md-g--gpu,
  .md--compact .md-g--other { display: none; }
}
@container (max-width: 520px) {
  .md--compact .md-g--disk { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .md, .md-g, .md__gear { transition: none; }
}
</style>
