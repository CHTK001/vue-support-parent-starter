<script setup lang="ts">
/**
 * 统计概览：GET /v2/logger/stats/stream 完整快照（指标前置）。
 * - KPI 仪表带：日志总量 / 峰值吞吐 / 错误占比 / 上榜 Logger；
 * - 吞吐趋势：轻量 SVG 面积折线（渐变填充 + 网格线 + Y 轴刻度 + 悬浮取值，不引图表库）；
 *   后端 eps 为「近 1 小时按分钟」计数，口径标注为「条/分钟」，不是每秒速率；
 * - 级别分布：水平条形（按 --log-level-* 着色），点击下钻检索页；
 * - Top Logger：全宽榜单（比例条 + 占比），点击下钻检索页；
 * - 支持按应用 / 实例过滤；统计变化由服务端完整快照 SSE 推送，手动刷新只用于立即校准。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { LOG_LEVELS, fetchApps, fetchStats, normLevel, openStatsStream, type LoggerAppInfo, type LoggerStats } from "../api/logger";
import { formatTs } from "../utils/format";
import { goSearch } from "../utils/navigation";
import { ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReSelect from "@repo/ui/re-select";

const stats = ref<LoggerStats | null>(null);
/** 首载是否完成（含失败）：完成前不展示任何 KPI，避免把“未取到”显示成 0 */
const bootstrapped = ref(false);
const loading = ref(true);
const appInfos = ref<LoggerAppInfo[]>([]);
const appFilter = ref("");
const instanceFilter = ref("");
const statsStreamConnected = ref(false);
const statsStreamError = ref("");
let stopStatsStream: (() => void) | null = null;
let statsReqSeq = 0;
let statsStreamSeq = 0;
let disposed = false;

/** 级别分布条形：按 LOG_LEVELS 顺序排列，未知级别排尾部 */
const levelBars = computed(() => {
  const by = stats.value?.byLevel ?? {};
  const entries = Object.entries(by).map(([lv, count]) => ({ lv: normLevel(lv), count: Number(count) || 0 }));
  entries.sort((a, b) => {
    const ia = LOG_LEVELS.indexOf(a.lv);
    const ib = LOG_LEVELS.indexOf(b.lv);
    return (ia === -1 ? LOG_LEVELS.length : ia) - (ib === -1 ? LOG_LEVELS.length : ib);
  });
  const max = Math.max(1, ...entries.map((entry) => entry.count));
  const total = entries.reduce((sum, entry) => sum + entry.count, 0);
  return entries.map((entry) => ({
    ...entry,
    pct: Math.round((entry.count / max) * 100),
    share: total > 0 ? Math.round((entry.count / total) * 1000) / 10 : 0,
  }));
});

interface EpsPoint {
  value: number;
  ts: number | null;
}

const epsPoints = computed<EpsPoint[]>(() => {
  const eps = stats.value?.eps ?? [];
  return eps.map((point) => {
    const value = typeof point === "number" ? point : Number(point?.count) || 0;
    let ts: number | null = null;
    if (typeof point !== "number" && point?.ts !== undefined) {
      const raw = point.ts;
      const ms = typeof raw === "number" ? raw : /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
      if (Number.isFinite(ms)) ts = ms;
    }
    return { value, ts };
  });
});

/** eps 时间轴端点：后端带 ts（毫秒数或可解析时间串）才显示 */
const epsRange = computed<[string, string] | null>(() => {
  const times = epsPoints.value.map((p) => p.ts).filter((ts): ts is number => ts !== null);
  if (times.length === 0) return null;
  const fmt = (ms: number) =>
    new Date(ms).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  return [fmt(Math.min(...times)), fmt(Math.max(...times))];
});

/* eps 折线几何：固定 viewBox，等比映射到像素坐标；左侧留白放 Y 轴刻度文本 */
const EPS_W = 560;
const EPS_H = 170;
const EPS_PAD = 10;
const EPS_PAD_L = 46;
/** 水平网格线（25% / 50% / 75% 高度） */
const EPS_GRID_FS = [0.25, 0.5, 0.75];
const EPS_GRID_YS = EPS_GRID_FS.map((f) => Number((EPS_PAD + (EPS_H - EPS_PAD * 2) * f).toFixed(1)));

const epsMax = computed(() => (bootstrapped.value && stats.value ? Math.max(0, ...epsPoints.value.map((p) => p.value)) : 0));
const epsTotal = computed(() => (bootstrapped.value && stats.value ? epsPoints.value.reduce((sum, p) => sum + p.value, 0) : 0));

/** 折线各点像素坐标（折线 / 面积 / 悬浮命中区共用同一映射） */
const epsCoords = computed(() => {
  const points = epsPoints.value;
  const max = epsMax.value;
  const step = points.length > 1 ? (EPS_W - EPS_PAD_L - EPS_PAD) / (points.length - 1) : 0;
  return points.map((p, index) => ({
    x: Number((EPS_PAD_L + index * step).toFixed(1)),
    y: Number((EPS_H - EPS_PAD - (p.value / max) * (EPS_H - EPS_PAD * 2)).toFixed(1)),
  }));
});

const epsPolyline = computed(() => epsCoords.value.map((c) => `${c.x},${c.y}`).join(" "));

/** 面积填充路径：折线两端落回基线 */
const epsAreaPath = computed(() => {
  const coords = epsCoords.value;
  if (coords.length === 0) return "";
  const base = EPS_H - EPS_PAD;
  const path = coords.map((c) => `L ${c.x} ${c.y}`).join(" ");
  return `M ${coords[0].x} ${base} ${path} L ${coords[coords.length - 1].x} ${base} Z`;
});

/** Y 轴刻度：网格线对应数值 + 底部 0 */
const epsYTicks = computed(() => {
  const max = epsMax.value;
  const ticks = EPS_GRID_YS.map((y, i) => ({ y, label: fmtNum(Math.round(max * EPS_GRID_FS[i])) }));
  ticks.push({ y: EPS_H - EPS_PAD, label: "0" });
  return ticks;
});

/** 悬浮取值：命中点序号 → 时间 + 数值（百分比定位，适配 preserveAspectRatio="none" 拉伸） */
const hoverIndex = ref<number | null>(null);
const hoverTip = computed<{ x: number; y: number; text: string } | null>(() => {
  const i = hoverIndex.value;
  if (i === null) return null;
  const point = epsPoints.value[i];
  const coord = epsCoords.value[i];
  if (!point || !coord) return null;
  const tsText = point.ts !== null ? formatTs(point.ts, true) : `第 ${i + 1} 点`;
  return {
    x: (coord.x / EPS_W) * 100,
    y: (coord.y / EPS_H) * 100,
    text: `${tsText} · ${fmtNum(point.value)} 条/分钟`,
  };
});

/** 日志总量：优先后端 total，缺省时按级别分布求和；首载完成前不算数，避免 0 冒充真值 */
const totalCount = computed(() => {
  if (!bootstrapped.value || !stats.value) return 0;
  if (typeof stats.value.total === "number") return stats.value.total;
  return levelBars.value.reduce((sum, bar) => sum + bar.count, 0);
});

const errorCount = computed(() => (bootstrapped.value && stats.value ? levelBars.value.find((bar) => bar.lv === "ERROR")?.count ?? 0 : 0));

const errorShare = computed(() => {
  const total = totalCount.value;
  return total > 0 ? ((errorCount.value / total) * 100).toFixed(1) : "0.0";
});

/** 是否已有真实快照（区分首载失败与确为空） */
const hasSnapshot = computed(() => bootstrapped.value && stats.value !== null);

/** 链路覆盖率（后端 traceCoverage；旧后端无字段时不展示该卡） */
const traceCoverage = computed(() => (hasSnapshot.value ? stats.value?.traceCoverage ?? null : null));
const traceCoveragePct = computed(() => {
  const ratio = Number(traceCoverage.value?.ratio ?? 0);
  return Number.isFinite(ratio) ? `${(Math.max(0, Math.min(1, ratio)) * 100).toFixed(1)}%` : "0.0%";
});

const topLoggers = computed(() => {
  const list = (stats.value?.topLoggers ?? []).map((item) => ({
    logger: item.logger || "-",
    count: Number(item.count) || 0,
  }));
  const max = Math.max(1, ...list.map((item) => item.count));
  const total = list.reduce((sum, item) => sum + item.count, 0);
  return list.map((item) => ({
    ...item,
    pct: Math.round((item.count / max) * 100),
    share: total > 0 ? ((item.count / total) * 100).toFixed(1) : "0",
  }));
});

function fmtNum(value: number): string {
  return value.toLocaleString("en-US");
}

const router = useRouter();
const route = useRoute();

/** 筛选 URL 同步：setup 恢复 app/instance，变更后回写（空值不进 query） */
let syncingStatsFromRoute = false;
function syncStatsQueryToUrl(): void {
  if (syncingStatsFromRoute) return;
  const query: Record<string, string> = {};
  if (appFilter.value) query.app = appFilter.value;
  if (instanceFilter.value) query.instance = instanceFilter.value;
  void router.replace({ query }).catch(() => {});
}

function presetStatsFromRoute(): void {
  syncingStatsFromRoute = true;
  try {
    appFilter.value = String(route.query.app ?? "");
    instanceFilter.value = String(route.query.instance ?? "");
  } finally {
    syncingStatsFromRoute = false;
  }
}
presetStatsFromRoute();

/** 级别条形下钻：带当前应用 / 实例过滤跳检索页查该级别日志 */
function drillLevel(level: string): void {
  goSearch(router, {
    app: appFilter.value || undefined,
    instance: instanceFilter.value || undefined,
    level,
  });
}

/** Top Logger 下钻：走精确 Logger 过滤，避免关键字子串多命中 */
function drillLogger(logger: string): void {
  goSearch(router, {
    app: appFilter.value || undefined,
    instance: instanceFilter.value || undefined,
    logger,
  });
}

/** 链路覆盖率下钻：跳检索页只看带链路事件 */
function drillCoverage(): void {
  goSearch(router, {
    app: appFilter.value || undefined,
    instance: instanceFilter.value || undefined,
    hasTrace: true,
  });
}

/** 应用选项（去重） */
const appOptions = computed<string[]>(() =>
  Array.from(new Set(appInfos.value.map((item) => item.app || "").filter(Boolean))),
);

/** 实例选项：选中应用时只列该应用实例，未选应用时列全部 */
const instanceOptions = computed<string[]>(() => {
  const list = appFilter.value ? appInfos.value.filter((item) => item.app === appFilter.value) : appInfos.value;
  return Array.from(new Set(list.map((item) => item.instance || "").filter(Boolean)));
});

/** 过滤变化后重建完整快照订阅；应用变化时复位不再适用的实例条件。 */
watch([appFilter, instanceFilter], () => {
  if (syncingStatsFromRoute) return;
  if (instanceFilter.value && !instanceOptions.value.includes(instanceFilter.value)) {
    instanceFilter.value = "";
    return; // 复位会再次触发本 watch，由下一次触发完成重查
  }
  syncStatsQueryToUrl();
  restartStatsStream();
});

function stopStream(): void {
  statsStreamSeq++;
  stopStatsStream?.();
  stopStatsStream = null;
  statsStreamConnected.value = false;
}

function restartStatsStream(): void {
  stopStream();
  const streamSeq = statsStreamSeq;
  const requestedApp = appFilter.value;
  const requestedInstance = instanceFilter.value;
  const isCurrent = () => !disposed && streamSeq === statsStreamSeq
    && appFilter.value === requestedApp && instanceFilter.value === requestedInstance;
  statsReqSeq++;
  stats.value = null;
  bootstrapped.value = false;
  loading.value = true;
  statsStreamError.value = "";
  stopStatsStream = openStatsStream({
    app: appFilter.value || undefined,
    instance: instanceFilter.value || undefined,
    onSnapshot: (next) => {
      if (!isCurrent()) return;
      // Invalidate an older in-flight /stats response so it cannot replace this newer snapshot.
      statsReqSeq++;
      stats.value = next;
      bootstrapped.value = true;
      loading.value = false;
      statsStreamError.value = "";
    },
    onStatsError: (message) => {
      if (!isCurrent()) return;
      statsStreamError.value = message || "统计快照暂不可用";
      bootstrapped.value = true;
      loading.value = false;
    },
    onOpen: () => { if (isCurrent()) statsStreamConnected.value = true; },
    onHeartbeat: () => { if (isCurrent()) statsStreamConnected.value = true; },
    onError: () => {
      if (!isCurrent()) return;
      statsStreamConnected.value = false;
      bootstrapped.value = true;
      loading.value = false;
    },
  });
}

onBeforeUnmount(() => {
  disposed = true;
  statsReqSeq++;
  stopStream();
});

async function load(): Promise<void> {
  const seq = ++statsReqSeq;
  loading.value = true;
  try {
    const next = await fetchStats(appFilter.value || undefined, instanceFilter.value || undefined);
    if (seq === statsReqSeq) {
      stats.value = next;
      bootstrapped.value = true;
    }
  } catch {
    // 错误提示由 http 层统一弹出；失败只标记首载完成，不清空已有快照
    if (seq === statsReqSeq) bootstrapped.value = true;
  } finally {
    if (seq === statsReqSeq) loading.value = false;
  }
}

onMounted(async () => {
  restartStatsStream();
  try {
    const next = (await fetchApps()) ?? [];
    if (!disposed) appInfos.value = next;
  } catch {
    // 错误提示由 http 层统一弹出
  }
});
</script>

<template>
  <div class="stats-view logger-scope">
    <div v-if="traceCoverage" class="logger-card trace-coverage-card">
      <div class="trace-coverage-head">
        <span class="trace-coverage-title">链路覆盖率</span>
        <span class="trace-coverage-value">{{ traceCoveragePct }}</span>
      </div>
      <div class="trace-coverage-track" :title="`${fmtNum(traceCoverage.traced ?? 0)} / ${fmtNum(traceCoverage.total ?? totalCount)} 条带有效链路标识`">
        <span class="trace-coverage-fill" :style="{ width: `${Math.max(0, Math.min(100, Number(traceCoverage.ratio ?? 0) * 100))}%` }"></span>
      </div>
      <div class="trace-coverage-meta">
        <span>OTel {{ fmtNum(traceCoverage.opentelemetry ?? 0) }}</span>
        <span>SkyWalking {{ fmtNum(traceCoverage.skywalking ?? 0) }}</span>
        <span>Logger {{ fmtNum(traceCoverage.logger ?? 0) }}</span>
        <span>未带链路 {{ fmtNum(Math.max(0, (traceCoverage.total ?? 0) - (traceCoverage.traced ?? 0))) }}</span>
      </div>
      <div class="trace-coverage-actions">
        <ReButton size="small" plain @click="drillCoverage">查看带链路日志</ReButton>
      </div>
    </div>

    <div class="stats-toolbar logger-card">
      <div class="stats-filters">
        <ReSelect v-model="appFilter" clearable filterable placeholder="全部应用" style="width: 180px">
          <ReOption v-for="app in appOptions" :key="app" :label="app" :value="app" />
        </ReSelect>
        <ReSelect v-model="instanceFilter" clearable filterable placeholder="全部实例" style="width: 200px">
          <ReOption v-for="ins in instanceOptions" :key="ins" :label="ins" :value="ins" />
        </ReSelect>
        <span class="stats-stream-state" :class="{ 'is-live': statsStreamConnected, 'is-error': statsStreamError }" :title="statsStreamError || '统计概要来自日志中心服务端快照 SSE'">
          <span class="stats-stream-dot"></span>
          {{ statsStreamError ? "统计快照重试中…" : statsStreamConnected ? "实时统计" : "统计连接中…" }}
        </span>
      </div>
      <ReButton size="small" plain :loading="loading" @click="load">刷新</ReButton>
    </div>

    <!-- KPI 仪表带：首载完成前显示骨架，失败显示真实错误，不把未取到显示成 0 -->
    <div v-if="!bootstrapped" class="stats-kpis stats-kpis--loading" role="status" aria-label="统计数据加载中">
      <div v-for="n in 4" :key="n" class="kpi-card kpi-card--skeleton"><span class="sk sk-label"></span><span class="sk sk-value"></span><span class="sk sk-sub"></span></div>
    </div>
    <ReErrorState
      v-else-if="!hasSnapshot"
      size="compact"
      :description="statsStreamError || '统计快照暂不可用'"
      retry-text="重试"
      @retry="restartStatsStream"
    />
    <div v-else class="stats-kpis">
      <div class="kpi-card">
        <span class="kpi-label">日志总量</span>
        <span class="kpi-value">{{ fmtNum(totalCount) }}</span>
        <span class="kpi-sub">统计窗口内全部级别</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">峰值吞吐</span>
        <span class="kpi-value">{{ fmtNum(epsMax) }}<i class="kpi-unit">条/分钟</i></span>
        <span class="kpi-sub">区间合计 {{ fmtNum(epsTotal) }} 条</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">错误占比</span>
        <span class="kpi-value" :class="{ 'is-bad': errorCount > 0 }">
          {{ errorShare }}%
        </span>
        <span class="kpi-sub">ERROR {{ fmtNum(errorCount) }} 条</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">上榜 Logger</span>
        <span class="kpi-value">{{ fmtNum(topLoggers.length) }}</span>
        <span class="kpi-sub">Top Logger 榜单条目</span>
      </div>
    </div>

    <div class="stats-board">
      <!-- 吞吐趋势（自绘 SVG 面积折线） -->
      <div class="logger-card stat-card">
        <h3 class="stat-title">
          吞吐趋势（条/分钟）
          <span class="stat-chips">
            <span class="stat-chip">峰值 <b>{{ fmtNum(epsMax) }}</b></span>
            <span class="stat-chip">合计 <b>{{ fmtNum(epsTotal) }}</b></span>
          </span>
        </h3>
        <ReEmpty v-if="!hasSnapshot" layout="el" description="统计快照不可用" :image-size="60" />
        <ReEmpty v-else-if="epsPoints.length === 0" layout="el" description="暂无数据" :image-size="60" />
        <template v-else>
          <div class="eps-wrap">
            <!-- Y 轴刻度走 HTML 层：preserveAspectRatio="none" 会拉伸 SVG 内文本，HTML 层不变形 -->
            <div class="eps-yticks" aria-hidden="true">
              <span v-for="(tick, ti) in epsYTicks" :key="ti" :style="{ top: `${(tick.y / EPS_H) * 100}%` }">
                {{ tick.label }}
              </span>
            </div>
            <svg
              class="eps-svg"
              :viewBox="`0 0 ${EPS_W} ${EPS_H}`"
              preserveAspectRatio="none"
              role="img"
              aria-label="每分钟日志条数趋势"
              @mouseleave="hoverIndex = null"
            >
              <defs>
                <linearGradient id="logger-eps-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" style="stop-color: var(--brand-500)" stop-opacity="0.2" />
                  <stop offset="1" style="stop-color: var(--brand-500)" stop-opacity="0" />
                </linearGradient>
              </defs>
              <line
                v-for="y in EPS_GRID_YS"
                :key="y"
                class="eps-grid-line"
                :x1="EPS_PAD_L"
                :y1="y"
                :x2="EPS_W - EPS_PAD"
                :y2="y"
              />
              <path :d="epsAreaPath" fill="url(#logger-eps-grad)" />
              <polyline
                :points="epsPolyline"
                fill="none"
                stroke="var(--brand-500)"
                stroke-width="2"
                stroke-linejoin="round"
                stroke-linecap="round"
                vector-effect="non-scaling-stroke"
              />
              <!-- 透明命中圆：悬浮显示该点时间与数值 -->
              <circle
                v-for="(coord, i) in epsCoords"
                :key="i"
                :cx="coord.x"
                :cy="coord.y"
                r="7"
                fill="transparent"
                class="eps-hit"
                @mouseenter="hoverIndex = i"
              />
              <circle
                v-if="hoverIndex !== null && epsCoords[hoverIndex]"
                :cx="epsCoords[hoverIndex].x"
                :cy="epsCoords[hoverIndex].y"
                r="3.5"
                fill="var(--brand-500)"
              />
            </svg>
            <div v-if="hoverTip" class="eps-tooltip" :style="{ left: `${hoverTip.x}%`, top: `${hoverTip.y}%` }">
              {{ hoverTip.text }}
            </div>
          </div>
          <div v-if="epsRange" class="eps-axis">
            <span>{{ epsRange[0] }}</span>
            <span>{{ epsRange[1] }}</span>
          </div>
        </template>
      </div>

      <!-- 级别分布 -->
      <div class="logger-card stat-card">
        <h3 class="stat-title">级别分布<span class="stat-meta">按条数</span></h3>
        <ReEmpty v-if="!hasSnapshot" layout="el" description="统计快照不可用" :image-size="60" />
        <ReEmpty v-else-if="levelBars.length === 0" layout="el" description="暂无数据" :image-size="60" />
        <button
          v-for="bar in levelBars"
          :key="bar.lv"
          type="button"
          class="level-bar-row level-bar-row--btn"
          :class="{ 'is-drillable': bar.count > 0 }"
          :disabled="bar.count <= 0"
          :title="bar.count > 0 ? `查看 ${bar.lv} 级别日志` : undefined"
          :aria-label="bar.count > 0 ? `查看 ${bar.lv} 级别日志` : `${bar.lv} 级别暂无日志`"
          @click="bar.count > 0 && drillLevel(bar.lv)"
        >
          <span class="level-bar-label">{{ bar.lv }}</span>
          <div class="level-bar-track">
            <div class="level-bar-fill" :class="`level-fill--${bar.lv.toLowerCase()}`" :style="{ width: `${bar.pct}%` }"></div>
          </div>
          <span class="level-bar-value">{{ bar.count }}（{{ bar.share }}%）</span>
        </button>
      </div>
    </div>

    <!-- Top Logger 榜单（全宽） -->
    <div class="logger-card stat-card">
      <h3 class="stat-title">Top Logger<span class="stat-meta">按条数</span></h3>
      <ReEmpty v-if="!hasSnapshot" layout="el" description="统计快照不可用" :image-size="60" />
      <ReEmpty v-else-if="topLoggers.length === 0" layout="el" description="暂无数据" :image-size="60" />
      <button
        v-for="(item, index) in topLoggers"
        :key="item.logger"
        type="button"
        class="top-row top-row--btn is-drillable"
        :title="`查看 ${item.logger} 的日志`"
        :aria-label="`查看 ${item.logger} 的日志`"
        @click="drillLogger(item.logger)"
      >
        <span class="top-rank">{{ index + 1 }}</span>
        <span class="top-logger" :title="item.logger">{{ item.logger }}</span>
        <div class="top-track">
          <div class="top-fill" :style="{ width: `${item.pct}%` }"></div>
        </div>
        <span class="top-count">{{ fmtNum(item.count) }}<i class="top-share">{{ item.share }}%</i></span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.level-bar-row--btn,
.top-row--btn {
  width: 100%;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.level-bar-row--btn:disabled {
  cursor: default;
  opacity: 0.55;
}

.level-bar-row--btn:focus-visible,
.top-row--btn:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}

.kpi-card--skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.kpi-card--skeleton .sk {
  display: block;
  border-radius: 6px;
  background: var(--bg-fill);
}

.kpi-card--skeleton .sk-label {
  width: 72px;
  height: 12px;
}

.kpi-card--skeleton .sk-value {
  width: 96px;
  height: 28px;
}

.kpi-card--skeleton .sk-sub {
  width: 128px;
  height: 12px;
}

@media (prefers-reduced-motion: no-preference) {
  .kpi-card--skeleton .sk {
    animation: stats-sk-pulse 1.2s ease-in-out infinite;
  }
}

@keyframes stats-sk-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 1; }
}

.trace-coverage-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.trace-coverage-actions {
  display: flex;
  justify-content: flex-end;
}

.trace-coverage-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.trace-coverage-title {
  color: var(--text-secondary);
  font-size: 12px;
}

.trace-coverage-value {
  color: var(--text-primary);
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.trace-coverage-track {
  height: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--bg-fill);
}

.trace-coverage-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--brand-500);
}

.trace-coverage-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  color: var(--text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
</style>
