<script setup lang="ts">
/**
 * 主机画像「历史」页（复刻 Argus 的历史记录分区）。
 *
 * <p>与「性能」页的区别：Performance 只画本页会话内的实时采样，这里画的是后端
 * {@code host_metric_history} 里长期持久化的记录——可回溯 1 小时到 30 天，
 * 并在曲线上拖拽框选后放大到下钻区间。</p>
 *
 * <p>数据完全来自 {@link fetchHostHistory}，该区间没有记录时明确显示「该区间没有历史记录」，
 * 不造任何示例数据。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import ReChart from "@repo/ui/re-chart";
import ReButton from "@repo/ui/re-button";
import ReSegmented from "@repo/ui/re-segmented";
import ReSkeleton from "@repo/ui/re-skeleton";
import ProfilePopout from "./ProfilePopout.vue";
import HistoryObserveView from "./history/HistoryObserveView.vue";
import { fetchHostHistory, type HostHistoryPoint, type HostHistoryStep } from "../../api/hostHistory";

const props = withDefaults(defineProps<{
  /** 主机 id（画像分区共用） */
  hostId?: number | null;
  /** 外部直接打开时的初始视图（进程右键「观察进程」用） */
  initialView?: "system" | "process";
}>(), {
  hostId: null,
  initialView: "system",
});

const emit = defineEmits<{
  /** 请求父级切到「进程」页签（观察空态「前往进程列表」） */
  (e: "open-processes"): void;
}>();

/* ---------- 视图切换：系统历史 / 进程观察（图 6 右上） ---------- */

type HistoryView = "system" | "process";
const view = ref<HistoryView>(props.initialView);
watch(() => props.initialView, v => { view.value = v; });
const VIEW_OPTIONS = [
  { label: "系统历史", value: "system" },
  { label: "进程观察", value: "process" },
];

/* ---------- 时间范围与聚合粒度 ---------- */

type RangeKey = "1h" | "6h" | "24h" | "7d" | "30d";

const RANGE_OPTIONS: Array<{ label: string; value: RangeKey }> = [
  { label: "1 小时", value: "1h" },
  { label: "6 小时", value: "6h" },
  { label: "24 小时", value: "24h" },
  { label: "7 天", value: "7d" },
  { label: "30 天", value: "30d" },
];

const RANGE_MS: Record<RangeKey, number> = {
  "1h": 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

const range = ref<RangeKey>("24h");

/** 按区间长度挑选聚合粒度，保证返回帧数不超过后端上限（2000） */
function pickStep(spanMs: number): HostHistoryStep {
  if (spanMs <= 2 * 60 * 60 * 1000) return "raw";
  if (spanMs <= 24 * 60 * 60 * 1000) return "1m";
  if (spanMs <= 7 * 24 * 60 * 60 * 1000) return "5m";
  return "1h";
}

/** 本地时间 → ISO 文本（不带时区，后端按本地时间解析） */
function isoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
    + `T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/* ---------- 指标多选 ---------- */

type MetricKey = "cpu" | "mem" | "disk" | "net";

const METRIC_OPTIONS: Array<{ key: MetricKey; label: string; color: string }> = [
  { key: "cpu", label: "CPU", color: "var(--metric-cpu)" },
  { key: "mem", label: "内存", color: "var(--metric-mem)" },
  { key: "disk", label: "磁盘", color: "var(--metric-disk)" },
  { key: "net", label: "网络", color: "var(--metric-net)" },
];

const metrics = ref<MetricKey[]>(["cpu", "mem"]);

function hasMetric(key: MetricKey): boolean {
  return metrics.value.includes(key);
}

function toggleMetric(key: MetricKey, enabled: boolean): void {
  const next = new Set(metrics.value);
  if (enabled) {
    next.add(key);
  } else {
    next.delete(key);
  }
  // 至少保留一项，避免整张图空掉（比画一张空白图更好理解）
  metrics.value = next.size === 0 ? [key] : Array.from(next);
}

/* ---------- 主题跟随（与 ProfilePerformance 同一口径） ---------- */

const isDark = ref(false);
/** Argus 历史页色板（canvas 用解析后的实色，明暗切换时重取） */
const palette = ref({ cpu: '', mem: '', io: '', net: '', gpu: '', ink2: '', ink3: '', grid: '' });
function readPalette(): void {
  const cs = getComputedStyle(document.documentElement);
  const pick = (n: string) => cs.getPropertyValue(n).trim();
  palette.value = {
    cpu: pick('--argus-cpu'), mem: pick('--argus-mem'), io: pick('--argus-io'), net: pick('--argus-net'), gpu: pick('--argus-gpu'),
    ink2: pick('--argus-ink-2'), ink3: pick('--argus-ink-3'), grid: pick('--argus-stroke'),
  };
}
let themeObserver: MutationObserver | null = null;

function syncTheme(): void {
  isDark.value = document.documentElement.classList.contains("dark");
  readPalette();
}

onMounted(() => {
  syncTheme();
  themeObserver = new MutationObserver(syncTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("keydown", onHistoryKeydown);
});

onBeforeUnmount(() => {
  themeObserver?.disconnect();
  themeObserver = null;
  window.removeEventListener("keydown", onHistoryKeydown);
});

const chartTheme = computed<"light" | "dark">(() => (isDark.value ? "dark" : "light"));

/* ---------- 数据加载 ---------- */

const points = ref<HostHistoryPoint[]>([]);
const loading = ref(false);
const bootstrapped = ref(false);
const error = ref("");

/** 拖拽下钻后的自定义区间；为空时用上方时间范围 */
const zoom = ref<{ from: string; to: string } | null>(null);

function buildQuery() {
  if (zoom.value) {
    const span = new Date(zoom.value.to).getTime() - new Date(zoom.value.from).getTime();
    return { from: zoom.value.from, to: zoom.value.to, step: pickStep(Math.max(span, 1)) };
  }
  const now = new Date();
  const from = new Date(now.getTime() - RANGE_MS[range.value]);
  return { from: isoLocal(from), to: isoLocal(now), step: pickStep(RANGE_MS[range.value]) };
}

async function load(): Promise<void> {
  const hostId = props.hostId;
  if (!hostId) {
    points.value = [];
    bootstrapped.value = true;
    return;
  }
  loading.value = true;
  error.value = "";
  try {
    const res = await fetchHostHistory(hostId, buildQuery());
    points.value = Array.isArray(res) ? res : [];
  } catch (e: unknown) {
    error.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

function reload(): void {
  void load();
}

function changeRange(next: string | number | boolean): void {
  range.value = next as RangeKey;
  zoom.value = null;
  void load();
}

function resetZoom(): void {
  zoom.value = null;
  void load();
}

watch(() => props.hostId, () => {
  zoom.value = null;
  void load();
}, { immediate: true });

/* ---------- 图表数据 ---------- */

/** 真实时间戳（毫秒）：横轴按时间比例定位，稀疏采样不会被等距拉伸；非法时间返回 NaN */
function tsOf(time: string): number {
  const t = new Date(time).getTime();
  return Number.isFinite(t) ? t : NaN;
}

/** 有限数值才进曲线；null 保留为 null，由 ECharts 断线，不画成 0 */
function valOf(v: number | null | undefined): number | null {
  return v == null || !Number.isFinite(Number(v)) ? null : Number(v);
}

interface HistoryLane {
  key: MetricKey;
  label: string;
  read: string;
  write?: string;
  readColor: string;
  writeColor?: string;
  readData?: Array<[number, number | null]>;
  writeData?: Array<[number, number | null]>;
  latest: string;
}

const lanes = computed<HistoryLane[]>(() => {
  const list: HistoryLane[] = [];
  const pts = points.value;
  if (hasMetric("cpu")) {
    list.push({
      key: "cpu", label: "CPU", read: "CPU 使用率", readColor: palette.value.cpu || "var(--argus-cpu)",
      readData: pts.map(p => [tsOf(p.time), valOf(p.cpuPercent)] as [number, number | null]),
      latest: pts.length ? `${pts[pts.length - 1].cpuPercent ?? "—"}%` : "—",
    });
  }
  if (hasMetric("mem")) {
    list.push({
      key: "mem", label: "内存", read: "内存使用率", readColor: palette.value.mem || "var(--argus-mem)",
      readData: pts.map(p => [tsOf(p.time), valOf(p.memPercent)] as [number, number | null]),
      latest: pts.length ? `${pts[pts.length - 1].memPercent ?? "—"}%` : "—",
    });
  }
  if (hasMetric("disk")) {
    list.push({
      key: "disk", label: "磁盘", read: "读取", write: "写入",
      readColor: palette.value.io || "var(--argus-io)", writeColor: palette.value.gpu || "var(--argus-gpu)",
      readData: pts.map(p => [tsOf(p.time), valOf(p.diskReadKbs)] as [number, number | null]),
      writeData: pts.map(p => [tsOf(p.time), valOf(p.diskWriteKbs)] as [number, number | null]),
      latest: pts.length ? `读 ${fmtRateSafe(pts[pts.length - 1].diskReadKbs)} · 写 ${fmtRateSafe(pts[pts.length - 1].diskWriteKbs)}` : "—",
    });
  }
  if (hasMetric("net")) {
    list.push({
      key: "net", label: "网络", read: "接收", write: "发送",
      readColor: palette.value.net || "var(--argus-net)", writeColor: palette.value.gpu || "var(--argus-gpu)",
      readData: pts.map(p => [tsOf(p.time), valOf(p.netRxKb)] as [number, number | null]),
      writeData: pts.map(p => [tsOf(p.time), valOf(p.netTxKb)] as [number, number | null]),
      latest: pts.length ? `收 ${fmtRateSafe(pts[pts.length - 1].netRxKb)} · 发 ${fmtRateSafe(pts[pts.length - 1].netTxKb)}` : "—",
    });
  }
  return list;
});

/** 每指标独立纵轴 + 真实时间轴；完整 option 保证横轴不是 0,1,2… 类目 */
function laneOption(lane: HistoryLane): Record<string, unknown> {
  const series: Array<Record<string, unknown>> = [];
  if (lane.readData) {
    series.push({
      name: lane.read, type: "line", data: lane.readData, showSymbol: false,
      connectNulls: false, smooth: false,
      lineStyle: { color: lane.readColor, width: 1.5 },
      itemStyle: { color: lane.readColor },
      areaStyle: { color: lane.readColor, opacity: 0.12 },
    });
  }
  if (lane.writeData) {
    series.push({
      name: lane.write ?? "写", type: "line", data: lane.writeData, showSymbol: false,
      connectNulls: false, smooth: false,
      lineStyle: { color: lane.writeColor, width: 1.5, type: "dashed" },
      itemStyle: { color: lane.writeColor },
    });
  }
  const isPercent = lane.key === "cpu" || lane.key === "mem";
  return {
    animation: false,
    legend: { show: series.length > 1, top: 0, right: 0, itemWidth: 14, itemHeight: 8, textStyle: { fontSize: 11 } },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "line" },
      formatter: (params: Array<{ seriesName?: string; value?: [number, number | null] }>) => {
        const rows = (params ?? []).map(p => {
          const v = p.value?.[1];
          const text = v == null ? "—" : isPercent ? `${v}%` : fmtRateSafe(v);
          return `${p.seriesName ?? ""}：${text}`;
        });
        return rows.join("<br/>");
      },
    },
    grid: { left: 44, right: 44, top: series.length > 1 ? 24 : 10, bottom: 8, containLabel: true },
    xAxis: {
      type: "time",
      splitLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        hideOverlap: true,
        formatter: (v: number) => {
          const d = new Date(v);
          const hh = String(d.getHours()).padStart(2, "0");
          const mm = String(d.getMinutes()).padStart(2, "0");
          return range.value === "7d" || range.value === "30d"
            ? `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`
            : `${hh}:${mm}`;
        },
      },
    },
    yAxis: {
      type: "value",
      min: isPercent ? 0 : undefined,
      max: isPercent ? 100 : undefined,
      splitLine: { lineStyle: { type: [4, 4], opacity: 0.45, color: palette.value.grid || undefined } },
      axisLabel: { color: palette.value.ink3 || undefined, formatter: (v: number) => (isPercent ? `${v}%` : fmtRateSafe(v)) },
    },
    series,
  };
}

const hasData = computed(() => points.value.length > 0 && lanes.value.some(l => (l.readData ?? []).some(([, v]) => v != null) || (l.writeData ?? []).some(([, v]) => v != null)));
const isEmpty = computed(() => bootstrapped.value && !loading.value && points.value.length === 0);
/** 未传 hostId 时不发请求，明确提示而不是显示「该区间没有记录」 */
const noHost = computed(() => !props.hostId);

/* ---------- 放大弹窗 ---------- */

const popout = ref(false);

/* ---------- 拖拽框选放大 ---------- */

const chartWrap = ref<HTMLElement | null>(null);
const selection = reactive({ active: false, startX: 0, currentX: 0 });

/**
 * 左键点击暂停于某一采样点（图 6.1）。
 * 暂停时顶部显示「回到最新」，Esc 或再点空白处恢复实时跟随。
 */
const pausedIndex = ref<number | null>(null);

/** 某个时刻在容器内的横向位置（%）：按真实时间在首尾采样点之间线性映射，不能按索引等距排布 */
function timePct(t: number): number {
  const list = points.value;
  if (list.length < 2) return 0;
  const first = new Date(list[0].time).getTime();
  const last = new Date(list[list.length - 1].time).getTime();
  if (!Number.isFinite(first) || !Number.isFinite(last) || last <= first) {
    return (pausedIndex.value ?? 0) / (list.length - 1) * 100;
  }
  return Math.min(100, Math.max(0, ((t - first) / (last - first)) * 100));
}

/** 由容器内横向比例反推最近采样点的下标（按真实时间找最近，而不是按索引等距） */
function indexAtRatio(ratio: number): number {
  const list = points.value;
  if (list.length < 2) return 0;
  const first = new Date(list[0].time).getTime();
  const last = new Date(list[list.length - 1].time).getTime();
  if (!Number.isFinite(first) || !Number.isFinite(last) || last <= first) {
    return Math.round(ratio * (list.length - 1));
  }
  const target = first + ratio * (last - first);
  let best = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (let i = 0; i < list.length; i++) {
    const t = new Date(list[i].time).getTime();
    const diff = Math.abs(t - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  return best;
}

/** 暂停标记在容器内的横向位置（%） */
const markerStyle = computed(() => {
  if (pausedIndex.value == null || points.value.length < 2) return { display: "none" } as Record<string, string>;
  const p = points.value[pausedIndex.value];
  const pct = p ? timePct(new Date(p.time).getTime()) : (pausedIndex.value / (points.value.length - 1)) * 100;
  return { left: `calc(${pct}% )` } as Record<string, string>;
});

/** 暂停点位的数据摘要（tooltip） */
const pausedPoint = computed(() => {
  if (pausedIndex.value == null) return null;
  const p = points.value[pausedIndex.value];
  return p ?? null;
});

/** KB/s → 可读速率（暂停浮层用） */
function fmtRateSafe(v: unknown): string {
  const n = Number(v);
  if (v == null || !Number.isFinite(n)) return "—";
  if (n >= 1024) return `${Math.round((n / 1024) * 10) / 10} MB/s`;
  return `${Math.round(n)} KB/s`;
}

/**  Esc 清除暂停（历史页全局键）；←/→ 在已暂停时步进一个采样点（Argus history_step 口径，Shift 步进 10 点） */
function onHistoryKeydown(ev: KeyboardEvent): void {
  if (ev.key === "Escape" && pausedIndex.value != null) {
    pausedIndex.value = null;
    return;
  }
  if (pausedIndex.value == null || points.value.length < 2) return;
  if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
  const step = ev.shiftKey ? 10 : 1;
  const next = pausedIndex.value + (ev.key === "ArrowLeft" ? -step : step);
  pausedIndex.value = Math.min(points.value.length - 1, Math.max(0, next));
}

/** 右键点击回到最新（与标记浮层「右键单击回到最新」同口径），并阻止浏览器默认菜单 */
function onChartContextMenu(ev: MouseEvent): void {
  ev.preventDefault();
  pausedIndex.value = null;
}

function localX(ev: PointerEvent): number {
  const box = chartWrap.value?.getBoundingClientRect();
  return box ? Math.min(Math.max(ev.clientX - box.left, 0), box.width) : 0;
}

/** 右键按下同样回到最新：contextmenu 挂在容器上，但 ECharts canvas 会拦截 contextmenu，pointerdown 不受影响 */
function onPointerDown(ev: PointerEvent): void {
  if (ev.button === 2) {
    ev.preventDefault();
    pausedIndex.value = null;
    return;
  }
  if (!hasData.value || points.value.length < 2) return;
  selection.startX = localX(ev);
  selection.currentX = selection.startX;
  selection.active = true;
}

function onPointerMove(ev: PointerEvent): void {
  if (!selection.active) return;
  selection.currentX = localX(ev);
}

function onPointerUp(): void {
  if (!selection.active) return;
  selection.active = false;
  const n = points.value.length;
  const box = chartWrap.value?.getBoundingClientRect();
  if (!box || box.width <= 0 || n < 2) return;
  const left = Math.min(selection.startX, selection.currentX);
  const right = Math.max(selection.startX, selection.currentX);
  // 拖拽距离过短视为点击：落在数据点上就暂停在该点（图 6.1），点空白处恢复
  if (right - left < 12) {
    const idx = indexAtRatio(left / box.width);
    pausedIndex.value = idx >= 0 && idx < n ? idx : null;
    return;
  }
  const ratio1 = left / box.width;
  const ratio2 = right / box.width;
  const i1 = Math.min(n - 1, Math.max(0, indexAtRatio(ratio1)));
  const i2 = Math.min(n - 1, Math.max(0, indexAtRatio(ratio2)));
  if (i2 <= i1) return;
  const p1 = points.value[i1];
  const p2 = points.value[i2];
  if (!p1 || !p2) return;
  zoom.value = {
    from: p1.time,
    to: p2.time,
  };
  void load();
}

const selStyle = computed(() => {
  if (!selection.active) return { display: "none" } as Record<string, string>;
  const box = chartWrap.value?.getBoundingClientRect();
  const width = box?.width ?? 1;
  const left = Math.min(selection.startX, selection.currentX);
  const right = Math.max(selection.startX, selection.currentX);
  return {
    display: "block",
    left: `${(left / width) * 100}%`,
    width: `${Math.max(1, right - left)}px`,
  } as Record<string, string>;
});

/** 当前区间文案（放大后显示下钻区间） */
const rangeText = computed(() => {
  if (zoom.value) {
    return `下钻 ${zoom.value.from.replace("T", " ")} ~ ${zoom.value.to.replace("T", " ")}`;
  }
  const opt = RANGE_OPTIONS.find(o => o.value === range.value);
  return opt ? `最近 ${opt.label}` : `最近 ${range.value}`;
});
</script>

<template>
  <div class="hist">
    <!-- 工具栏：视图切换（系统历史 / 进程观察） + 时间范围 / 指标多选 / 刷新 / 放大 -->
    <div class="hist-bar hist-bar--views">
      <ReSegmented v-model="view" :options="VIEW_OPTIONS" />
      <ReButton
        v-if="view === 'system' && pausedIndex != null"
        icon="RefreshLeft"
        :show-text="true"
        tip="回到最新（Esc）"
        @click="pausedIndex = null"
      >
        回到最新
      </ReButton>
    </div>

    <!-- 进程观察视图（后端未提供采样存储时为空态） -->
    <HistoryObserveView v-if="view === 'process'" :host-id="hostId" @open-processes="emit('open-processes')" />

    <template v-else>
    <div class="hist-bar">
      <ReSegmented
        :model-value="range"
        :options="RANGE_OPTIONS"
        @change="changeRange"
      />
      <div class="hist-metrics" role="group" aria-label="选择要显示的指标">
        <ReButton
          v-for="m in METRIC_OPTIONS"
          :key="m.key"
          :icon="m.key === 'cpu' ? 'Cpu' : m.key === 'mem' ? 'Coin' : m.key === 'disk' ? 'Files' : 'Connection'"
          :type="hasMetric(m.key) ? 'primary' : 'default'"
          :tip="`显示 / 隐藏 ${m.label}`"
          :aria-pressed="hasMetric(m.key)"
          @click="toggleMetric(m.key, !hasMetric(m.key))"
        >{{ m.label }}</ReButton>
      </div>
      <div class="hist-tools">
        <ReButton
          v-if="zoom"
          icon="RefreshLeft"
          layout="square"
          :show-text="false"
          title="重置缩放"
          tip="重置缩放"
          @click="resetZoom"
        />
        <ReButton
          icon="Refresh"
          layout="square"
          :show-text="false"
          :disabled="loading"
          :title="loading ? '刷新中…' : '刷新'"
          tip="刷新"
          @click="reload"
        />
        <ProfilePopout
          v-model="popout"
          title="主机指标历史 · 放大查看"
          :disabled="!hasData"
        >
          <div class="hist-big">
            <div class="hist-big__head">
              <span class="hist-range">{{ rangeText }}</span>
              <span class="hist-count">{{ points.length }} 个点</span>
            </div>
            <div class="hist-lanes">
              <section v-for="lane in lanes" :key="`big-${lane.key}`" class="hist-lane">
                <header class="hist-lane__head">
                  <strong>{{ lane.label }}</strong>
                  <span class="hist-lane__read">{{ lane.read }}</span>
                  <span v-if="lane.write" class="hist-lane__read">{{ lane.write }}</span>
                  <span class="hist-lane__latest pf-mono">{{ lane.latest }}</span>
                </header>
                <ReChart type="area" :option="laneOption(lane)" :theme="chartTheme" height="180px" :engine-selector="false" />
              </section>
            </div>
          </div>
        </ProfilePopout>
      </div>
    </div>

    <!-- 区间说明 -->
    <div class="hist-caption">
      <span class="hist-range">{{ rangeText }}</span>
      <span v-if="points.length" class="hist-count">{{ points.length }} 个点</span>
      <span v-if="loading && points.length" class="hist-loading">刷新中…</span>
    </div>

    <!-- 失败：原因 + 重试（首载失败时整块替换） -->
    <div v-if="error && !points.length" class="pf-error hist-error" role="alert">
      <b class="pf-error-title">查询失败</b>
      <span class="pf-error-text">{{ error }}</span>
      <ReButton class="hist-retry" icon="RefreshRight" @click="reload">重试</ReButton>
    </div>

    <!-- 加载骨架（仅首载） / 空态 / 图表 -->
    <div v-else class="hist-body">
      <ReSkeleton :loading="loading && !points.length" :rows="8" animated>
        <div v-if="error && points.length" class="pf-error hist-error" role="alert">
          <b class="pf-error-title">刷新失败</b>
          <span class="pf-error-text">{{ error }}，正在显示上次成功的数据</span>
          <ReButton class="hist-retry" icon="RefreshRight" :disabled="loading" @click="reload">重试</ReButton>
        </div>

        <div
          v-if="noHost"
          class="pf-empty hist-empty"
        >
          <span>未选择主机</span>
          <small>请在主机画像页传入 hostId 后再查看历史记录</small>
        </div>
        <div
          v-else-if="isEmpty"
          class="pf-empty hist-empty"
        >
          <span>该区间没有历史记录</span>
          <small>可切换更长的时间范围，或确认该主机的采集通道是否在持续上报</small>
        </div>
        <div
          v-else
          ref="chartWrap"
          class="hist-chart"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointerleave="onPointerUp"
          @contextmenu="onChartContextMenu"
        >
          <div class="hist-lanes">
            <section v-for="lane in lanes" :key="lane.key" class="hist-lane">
              <header class="hist-lane__head">
                <strong>{{ lane.label }}</strong>
                <span class="hist-lane__read">{{ lane.read }}</span>
                <span v-if="lane.write" class="hist-lane__read">{{ lane.write }}</span>
                <span class="hist-lane__latest pf-mono">{{ lane.latest }}</span>
              </header>
              <ReChart type="area" :option="laneOption(lane)" :theme="chartTheme" height="152px" :engine-selector="false" />
            </section>
          </div>
          <!-- 框选高亮：不拦截指针（pointer-events: none），否则拖拽与 tooltip 都会失效 -->
          <div class="hist-selection" :style="selStyle" aria-hidden="true"></div>
          <!-- 左键暂停标记：固定在选中的采样点上， Esc / 回到最新清除 -->
          <div v-if="pausedIndex != null" class="hist-marker" :style="markerStyle" aria-hidden="true">
            <i class="hist-marker__line"></i>
            <i class="hist-marker__pin"></i>
            <div class="hist-marker__tip">
              <b>{{ pausedPoint ? (pausedPoint.time ?? "").replace("T", " ") : "" }}</b>
              <span v-if="pausedPoint" class="pf-mono hist-marker__vals">
                CPU {{ pausedPoint.cpuPercent ?? "—" }}% · 内存 {{ pausedPoint.memPercent ?? "—" }}% · 磁盘读 {{ fmtRateSafe(pausedPoint.diskReadKbs) }} · 网络收 {{ fmtRateSafe(pausedPoint.netRxKb) }}
              </span>
              <small>单击可固定 · 右键单击回到最新</small>
            </div>
          </div>
        </div>

        <p v-if="!isEmpty" class="hist-note hist-note--tip">
          在曲线上按住并拖动可框选区间，松开后放大到该区间；<b>单击曲线可暂停在该时刻</b>，暂停时点「回到最新」、按 Esc 恢复，或用 ←/→ 步进（Shift 步进 10 点）。
        </p>
      </ReSkeleton>
    </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.hist {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: var(--space-2);
  min-height: 0;
}
.hist-bar--views {
  justify-content: flex-start;
}
.hist-marker {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  pointer-events: none;
  z-index: 3;
}
.hist-marker__line {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -1px;
  width: 2px;
  background: var(--argus-accent);
}
.hist-marker__pin {
  position: absolute;
  top: -6px;
  left: -7px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--argus-accent);
  border: 2px solid var(--argus-window-bg);
}
.hist-marker__tip {
  position: absolute;
  top: 10px;
  left: 10px;
  min-width: 180px;
  max-width: 260px;
  padding: var(--space-2);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-size: var(--font-size-caption);
  display: flex;
  flex-direction: column;
  gap: 2px;
  box-shadow: var(--shadow-md);
}
.hist-marker__tip b {
  color: var(--text-primary);
  font-size: var(--font-size-small);
  white-space: nowrap;
}
.hist-marker__tip small {
  color: var(--text-tertiary);
}

.hist-bar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
  flex-shrink: 0;
}

.hist-metrics {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  flex-wrap: wrap;
}

.hist-tools {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-left: auto;
}

.hist-caption {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  flex-shrink: 0;
}

.hist-range {
  color: var(--text-secondary);
}
.hist-count {
  font-variant-numeric: tabular-nums;
}
.hist-loading {
  color: var(--brand-600);
}

.hist-body {
  flex: 1 1 auto;
  min-height: 228px;
  display: flex;
  flex-direction: column;
}

.hist-chart {
  position: relative;
  flex: 1 1 auto;
  /* Argus history MIN_LANE=76 为单轨道最小高（含标题）；多轨道按选中指标逐行堆叠 */
  min-height: 228px;
  cursor: crosshair;
  touch-action: none;
}
.hist-lanes {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.hist-lane {
  min-height: 180px;
  padding: 6px 0 2px;
  border-top: 1px solid var(--argus-stroke);
}
.hist-lane:first-child { border-top: 0; }
.hist-lane__head {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: 0 2px;
  color: var(--text-secondary);
  font-size: var(--font-size-small);
}
.hist-lane__head strong { color: var(--argus-ink); font-size: 13px; }
.hist-lane__read { color: var(--argus-ink-3); font-size: 12px; }
.hist-lane__latest { margin-left: auto; color: var(--argus-ink-3); font-size: 12px; }

.hist-selection {
  position: absolute;
  top: 0;
  bottom: 0;
  pointer-events: none;
  background: var(--argus-hover);
  border-left: 1px dashed var(--argus-accent);
  border-right: 1px dashed var(--argus-accent);
}

.hist-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-height: 228px;
}
.hist-empty small {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.hist-error {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
}
.hist-retry {
  align-self: flex-start;
}

.hist-note {
  margin: var(--space-1) 0 0;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  flex-shrink: 0;
}

.hist-big {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}
.hist-big__head {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
}
.hist-big__head .hist-count {
  margin-left: auto;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
</style>
