<script setup lang="ts">
/**
 * 主机性能总览（复刻 Argus「性能」页）。
 *
 * <p>五张大卡：CPU / 内存 / 磁盘 / 网络 / GPU。每张卡左边是当前读数与副指标，右边是
 * 最近若干次采样的面积曲线；卡片右上角的放大按钮复用 {@link ProfilePopout}，把同一份
 * 数据放到弹窗里看大图。</p>
 *
 * <p>历史曲线来自本页会话内的采样：宿主每次推送/刷新时把当前值推进来，组件按
 * `TREND_POINTS` 保留最近一段。样本不足 2 个时画「采样中」占位而不是画一条假线。
 * 真正的长期历史（可回溯、可保存）属于「历史记录」那一项，这里只做实时趋势。</p>
 *
 * <p>通道给不出的指标（CPU 温度/功耗、GPU 温度/功耗等）在副指标位置明确写
 * 「通道未提供」，不臆造数值；主频 / 每核占用 / GPU 占用 / 分页缓冲等通道能给的
 * 字段按真值展示。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import ProfilePopout from "./ProfilePopout.vue";
import { clampPct, fmt1 } from "../../utils/hostProfileUi";

const props = withDefaults(defineProps<{
  /** CPU 使用率（%），整机满量程 100 */
  cpuUsage?: number | null;
  /** 逻辑核数 */
  cpuCores?: number | null;
  /** 每个逻辑核的占用率（0-100，下标即核序号）；通道未提供为 null */
  cpuCoreUsage?: number[] | null;
  /** CPU 当前主频（MHz）；通道未提供为 null */
  cpuFreqMhz?: number | null;
  /** CPU 温度（℃）；通道未提供为 null */
  cpuTempC?: number | null;
  /** CPU 功耗（W）；通道未提供为 null */
  cpuPowerW?: number | null;
  /** GPU 占用率（0-100）；通道未提供为 null */
  gpuPercent?: number | null;
  /** GPU 温度（℃）；通道未提供为 null */
  gpuTempC?: number | null;
  /** GPU 功耗（W）；通道未提供为 null */
  gpuPowerW?: number | null;
  /** 页面文件已用 / 总量（MB） */
  pagefileUsedMb?: number | null;
  pagefileTotalMb?: number | null;
  /** 内存已用 / 总量（MB）与使用率 */
  memUsedMb?: number | null;
  memTotalMb?: number | null;
  memPercent?: number | null;
  /** 磁盘读 / 写速率（KB/s） */
  diskReadKbs?: number | null;
  diskWriteKbs?: number | null;
  /** 磁盘使用率（%）：首页没有 IO 速率时用它兜底展示 */
  diskPercent?: number | null;
  /** 网络收 / 发（KB/s） */
  netRxKb?: number | null;
  netTxKb?: number | null;
  /** GPU 型号文本（通道只给型号，不给占用） */
  gpuText?: string;
  /** 各指标的历史采样点 */
  cpuHist?: number[];
  memHist?: number[];
  diskReadHist?: number[];
  diskWriteHist?: number[];
  /** 网络合计收发（通道只按单值采样，收发拆分只有当前值） */
  netHist?: number[];
  /** 紧凑模式：不渲染曲线区（资产页主页没有历史源，只保留读数与副指标） */
  compact?: boolean;
}>(), {
  cpuUsage: null,
  cpuCores: null,
  cpuCoreUsage: null,
  cpuFreqMhz: null,
  cpuTempC: null,
  cpuPowerW: null,
  gpuPercent: null,
  gpuTempC: null,
  gpuPowerW: null,
  pagefileUsedMb: null,
  pagefileTotalMb: null,
  memUsedMb: null,
  memTotalMb: null,
  memPercent: null,
  diskReadKbs: null,
  diskWriteKbs: null,
  diskPercent: null,
  netRxKb: null,
  netTxKb: null,
  gpuText: "",
  cpuHist: () => [],
  memHist: () => [],
  diskReadHist: () => [],
  diskWriteHist: () => [],
  netHist: () => [],
  compact: false,
});

/* ---------- 主题跟随：ReChart 只认显式 light / dark ---------- */

const isDark = ref(false);
let themeObserver: MutationObserver | null = null;

/** 读取当前主题（koi 用 html.dark 表达暗色） */
function syncTheme(): void {
  isDark.value = document.documentElement.classList.contains("dark");
}

onMounted(() => {
  syncTheme();
  themeObserver = new MutationObserver(syncTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});

onBeforeUnmount(() => {
  themeObserver?.disconnect();
  themeObserver = null;
});

/** ReChart 的主题取值 */
const chartTheme = computed<"light" | "dark">(() => (isDark.value ? "dark" : "light"));

/* ---------- 每张卡的放大弹窗开关 ---------- */

type CardKey = "cpu" | "mem" | "disk" | "net" | "gpu";

const popout = reactive<Record<CardKey, boolean>>({
  cpu: false,
  mem: false,
  disk: false,
  net: false,
  gpu: false,
});

/* ---------- 文本格式 ---------- */

/** KB/s → 人类可读速率 */
function fmtRate(kb: unknown): string {
  const v = Number(kb);
  if (kb == null || !Number.isFinite(v) || v < 0) return "—";
  if (v >= 1024 * 1024) return `${Math.round((v / 1024 / 1024) * 10) / 10} GB/s`;
  if (v >= 1024) return `${Math.round((v / 1024) * 10) / 10} MB/s`;
  return `${Math.round(v)} KB/s`;
}

/** MB → GB/MB */
function fmtMb(mb: unknown): string {
  const v = Number(mb);
  if (mb == null || !Number.isFinite(v) || v < 0) return "—";
  return v >= 1024 ? `${Math.round((v / 1024) * 10) / 10} GB` : `${Math.round(v)} MB`;
}

/** 采样点 → 类目轴（只标序号，采样间隔由宿主决定） */
function catsOf(len: number): string[] {
  return Array.from({ length: len }, (_, i) => String(i + 1));
}

/** 有真值时给数值 + 单位，否则给「通道未提供」；主频带 GHz 升档 */
function fmtFreq(mhz: number | null | undefined): string {
  const v = Number(mhz);
  if (mhz == null || !Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1000) return `${Math.round(v / 10) / 100} GHz`;
  return `${Math.round(v)} MHz`;
}

/** 每核占用条（核序号 + 0-100 的占用率），只在通道给出数组时渲染 */
const coreBars = computed<Array<{ idx: number; pct: number }>>(() => {
  const list = props.cpuCoreUsage;
  if (!Array.isArray(list) || list.length === 0) return [];
  return list
    .map((v, idx) => ({ idx, pct: clampPct(v) }))
    .filter(c => Number.isFinite(c.pct));
});

/** 一张性能卡的渲染数据 */
interface PerfCard {
  key: CardKey;
  name: string;
  color: string;
  value: string;
  unit: string;
  subs: string[];
  series: Array<{ name: string; data: number[] }>;
  categories: string[];
}

/** 五张卡的数据（顺序即展示顺序） */
const cards = computed<PerfCard[]>(() => {
  const cpu = [
    { name: "CPU", data: props.cpuHist },
  ];
  const diskSeries = [
    { name: "读取", data: props.diskReadHist },
    { name: "写入", data: props.diskWriteHist },
  ];
  const netSeries = [
    { name: "合计", data: props.netHist },
  ];
  return [
    {
      key: "cpu",
      name: "CPU",
      color: "var(--metric-cpu)",
      value: props.cpuUsage == null ? "—" : `${fmt1(clampPct(props.cpuUsage))}`,
      unit: props.cpuUsage == null ? "" : "%",
      subs: [
        props.cpuCores ? `${props.cpuCores} 个逻辑核` : "核数未采集",
        [
          props.cpuFreqMhz != null ? `主频 ${fmtFreq(props.cpuFreqMhz)}` : null,
          props.cpuTempC != null ? `温度 ${fmt1(props.cpuTempC)}℃` : null,
          props.cpuPowerW != null ? `功耗 ${fmt1(props.cpuPowerW)}W` : null,
        ].filter((s): s is string => s != null).join(" · ")
          || "主频 / 温度 / 功耗：通道未提供",
      ],
      series: cpu,
      categories: catsOf(props.cpuHist.length),
    },
    {
      key: "mem",
      name: "内存",
      color: "var(--metric-mem)",
      // 有「已用/总量」就显示绝对值（性能页口径），只有百分比时（资产页）显示百分比
      value: props.memUsedMb != null
        ? fmtMb(props.memUsedMb)
        : (props.memPercent == null ? "—" : `${fmt1(clampPct(props.memPercent))}%`),
      unit: props.memTotalMb ? ` / ${fmtMb(props.memTotalMb)}` : "",
      subs: [
        props.memPercent == null ? "使用率未采集" : `使用率 ${fmt1(clampPct(props.memPercent))}%`,
        [
          props.pagefileUsedMb != null || props.pagefileTotalMb != null
            ? `分页缓冲 ${props.pagefileUsedMb != null ? Math.round(props.pagefileUsedMb) + " MB" : "—"} / ${props.pagefileTotalMb != null ? Math.round(props.pagefileTotalMb) + " MB" : "—"}`
            : null,
        ].filter((s): s is string => s != null).join(" · ")
          || "提交内存 / 分页缓冲：通道未提供",
      ],
      series: [{ name: "使用率", data: props.memHist }],
      categories: catsOf(props.memHist.length),
    },
    {
      key: "disk",
      name: "磁盘",
      color: "var(--metric-disk)",
      // 有 IO 速率就显示速率（性能页口径），没有就回落使用率（首页只有使用率）
      value: (() => {
        const rate = fmtRate(props.diskReadKbs);
        if (rate !== "—") return rate;
        return props.diskPercent == null ? "—" : `${fmt1(clampPct(props.diskPercent))}%`;
      })(),
      unit: "",
      subs: [
        props.diskPercent == null ? `写入 ${fmtRate(props.diskWriteKbs)}` : `使用率 ${fmt1(clampPct(props.diskPercent))}%`,
        "单盘明细见「磁盘」分区",
      ],
      series: diskSeries,
      categories: catsOf(Math.max(props.diskReadHist.length, props.diskWriteHist.length)),
    },
    {
      key: "net",
      name: "网络",
      color: "var(--metric-net)",
      value: fmtRate(props.netRxKb),
      unit: "",
      subs: [
        `发送 ${fmtRate(props.netTxKb)}`,
        "以上为全机合计；每进程收发通道未提供",
      ],
      series: netSeries,
      categories: catsOf(props.netHist.length),
    },
    {
      key: "gpu",
      name: "GPU",
      color: "var(--metric-gpu)",
      value: props.gpuPercent == null ? "—" : `${fmt1(clampPct(props.gpuPercent))}`,
      unit: props.gpuPercent == null ? "" : "%",
      subs: [
        props.gpuText ? `型号 ${props.gpuText}` : "型号未采集",
        [
          props.gpuTempC != null ? `温度 ${fmt1(props.gpuTempC)}℃` : null,
          props.gpuPowerW != null ? `功耗 ${fmt1(props.gpuPowerW)}W` : null,
        ].filter((s): s is string => s != null).join(" · ")
          || "温度 / 功耗：通道未提供",
      ],
      series: [],
      categories: [],
    },
  ];
});

/** 卡片是否有可画的历史（少于 2 点不画线） */
function chartable(card: PerfCard): boolean {
  return card.series.some(s => s.data.length >= 2);
}

/** 该卡系列里最长的历史长度（弹窗标题用） */
function sampleCount(card: PerfCard): number {
  return card.series.reduce((m, s) => Math.max(m, s.data.length), 0);
}
</script>

<template>
  <div class="perf">
    <article v-for="card in cards" :key="card.key" class="perf-card" :class="`perf-card--${card.key}`">
      <header class="perf-card__head">
        <span class="perf-card__dot" :style="{ background: card.color }" aria-hidden="true"></span>
        <span class="perf-card__name">{{ card.name }}</span>
        <span class="perf-card__now pf-mono">{{ card.value }}<small>{{ card.unit }}</small></span>
        <!-- 放大：同一份数据的大图，按钮与弹窗都由 ProfilePopout 提供 -->
        <ProfilePopout
          v-model="popout[card.key]"
          :title="`${card.name} · 性能详情`"
          :disabled="!chartable(card)"
          :tip="chartable(card) ? '放大查看' : '还没有足够的采样点'"
        >
          <div class="perf-big">
            <div class="perf-big__head">
              <b class="perf-big__val">{{ card.value }}</b><small>{{ card.unit }}</small>
              <span class="perf-big__n">共 {{ sampleCount(card) }} 个采样点</span>
            </div>
            <ReChart
              type="area"
              :categories="card.categories"
              :series="card.series"
              :theme="chartTheme"
              height="360px"
              :engine-selector="false"
            />
            <ul class="perf-card__subs">
              <li v-for="s in card.subs" :key="s">{{ s }}</li>
            </ul>
          </div>
        </ProfilePopout>
      </header>

      <div class="perf-card__body">
        <div class="perf-card__readout">
          <b class="perf-card__val">{{ card.value }}</b><small class="perf-card__unit">{{ card.unit }}</small>
          <!-- 每核占用：cpuCoreUsage 有值才渲染，每核一根竖条，颜色走 --metric-cpu -->
          <div
            v-if="card.key === 'cpu' && coreBars.length"
            class="perf-card__cores"
            role="img"
            :aria-label="`每核 CPU 占用：共 ${coreBars.length} 核，最高 ${fmt1(Math.max(...coreBars.map(c => c.pct)))}%`"
          >
            <div
              v-for="bar in coreBars"
              :key="bar.idx"
              class="perf-core"
              :title="`核 ${bar.idx}：${fmt1(bar.pct)}%`"
            >
              <i class="perf-core__bar" :style="{ height: `${Math.max(2, bar.pct)}%` }"></i>
            </div>
          </div>
        </div>
        <div v-if="!compact" class="perf-card__chart">
          <ReChart
            v-if="chartable(card)"
            type="area"
            :categories="card.categories"
            :series="card.series"
            :theme="chartTheme"
            height="64px"
            :engine-selector="false"
            :not-merge="false"
          />
          <p v-else class="perf-card__empty">采样中 · ≥2 点显示曲线</p>
        </div>
      </div>

      <ul class="perf-card__subs">
        <li v-for="s in card.subs" :key="s">{{ s }}</li>
      </ul>
    </article>
  </div>
</template>

<style scoped lang="scss">
.perf {
  /* Argus 式：顶部一行 5 张等宽窄卡（紧凑密度，不留大空框） */
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--space-2);
  min-height: 0;
}
@media (max-width: 1280px) {
  .perf { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 860px) {
  .perf { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.perf-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  height: 150px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  overflow: hidden;
}
.perf.perf--ready .perf-card { height: 150px; }
/* GPU 卡没有曲线，占满一行的视觉空洞不如让它和其它卡同高 */
.perf-card--gpu .perf-card__chart {
  display: none;
}

.perf-card__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 22px;
}
.perf-card__dot {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-full, 50%);
  flex: none;
}
.perf-card__name {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
  flex: 1;
  min-width: 0;
}
.perf-card__now {
  font-size: var(--font-size-small);
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
}
.perf-card__now small {
  margin-left: 2px;
  font-size: var(--font-size-caption);
  font-weight: 400;
  color: var(--text-tertiary);
}

.perf-card__body {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-2);
  min-height: 64px;
}

.perf-card__readout {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}
.perf-card__val {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -.02em;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
  line-height: 1.1;
}
.perf-card__unit {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.perf-card__chart {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 56px;
  max-width: 58%;
}
.perf-card__empty {
  margin: 0;
  display: grid;
  place-items: center;
  min-height: 56px;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-sm);
  padding: 0 var(--space-2);
  text-align: center;
}

/* 每核占用条：只在通道给出 cpuCoreUsage 时渲染，一根一核；收进读数列下缘，不再单独占一行大空框 */
.perf-card__cores {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 28px;
  min-width: 0;
}
.perf-core {
  flex: 1 1 0;
  min-width: 0;
  height: 100%;
  display: flex;
  align-items: flex-end;
  background: var(--bg-fill);
  border-radius: 2px;
}
.perf-core__bar {
  display: block;
  width: 100%;
  background: var(--metric-cpu);
  border-radius: 2px;
}

.perf-card__subs {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.45;
}
.perf-card__subs li {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.perf-big {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}
.perf-big__head {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
}
.perf-big__val {
  font-size: clamp(26px, 3vw, 34px);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.perf-big__n {
  margin-left: auto;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
</style>
