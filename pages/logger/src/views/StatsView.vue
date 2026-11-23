<script setup lang="ts">
/**
 * 统计概览：GET /v2/logger/stats（方案 A · 指标前置）。
 * - KPI 仪表带：日志总量 / 峰值吞吐 / 错误占比 / 上榜 Logger；
 * - 吞吐趋势：轻量 SVG 面积折线（渐变填充 + 网格线，不引图表库）；
 * - 级别分布：水平条形（按 --log-level-* 着色）；
 * - Top Logger：全宽榜单（比例条 + 占比）；
 * - 支持按应用 / 实例过滤；30s 自动刷新可开关。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { LOG_LEVELS, fetchApps, fetchStats, normLevel, type LoggerAppInfo, type LoggerStats } from "../api/logger";

const stats = ref<LoggerStats | null>(null);
const loading = ref(false);
const appInfos = ref<LoggerAppInfo[]>([]);
const appFilter = ref("");
const instanceFilter = ref("");
const autoRefresh = ref(false);

/** 首次加载未返回前 KPI 显示占位符，避免把 0 误读成「没有日志」 */
const hasData = computed(() => stats.value !== null);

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

const epsPoints = computed<number[]>(() => {
  const eps = stats.value?.eps ?? [];
  return eps.map((point) => (typeof point === "number" ? point : Number(point?.count) || 0));
});

/** eps 时间轴端点：后端带 ts（毫秒数或可解析时间串）才显示 */
const epsRange = computed<[string, string] | null>(() => {
  const eps = stats.value?.eps ?? [];
  const times: number[] = [];
  for (const point of eps) {
    if (typeof point === "number") continue;
    const ts = point.ts;
    if (ts === undefined) continue;
    const ms = typeof ts === "number" ? ts : /^\d+$/.test(ts) ? Number(ts) : Date.parse(ts);
    if (Number.isFinite(ms)) times.push(ms);
  }
  if (times.length === 0) return null;
  const fmt = (ms: number) =>
    new Date(ms).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  return [fmt(Math.min(...times)), fmt(Math.max(...times))];
});

/* eps 折线几何：固定 viewBox，等比映射到像素坐标 */
const EPS_W = 560;
const EPS_H = 170;
const EPS_PAD = 10;
/** 水平网格线（25% / 50% / 75% 高度） */
const EPS_GRID_YS = [0.25, 0.5, 0.75].map((f) => Number((EPS_PAD + (EPS_H - EPS_PAD * 2) * f).toFixed(1)));

const epsPolyline = computed(() => {
  const points = epsPoints.value;
  if (points.length === 0) return "";
  const max = Math.max(1, ...points);
  const step = points.length > 1 ? (EPS_W - EPS_PAD * 2) / (points.length - 1) : 0;
  return points
    .map((value, index) => {
      const x = EPS_PAD + index * step;
      const y = EPS_H - EPS_PAD - (value / max) * (EPS_H - EPS_PAD * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
});

/** 面积填充路径：折线两端落回基线 */
const epsAreaPath = computed(() => {
  const points = epsPoints.value;
  if (points.length === 0) return "";
  const max = Math.max(1, ...points);
  const step = points.length > 1 ? (EPS_W - EPS_PAD * 2) / (points.length - 1) : 0;
  const base = EPS_H - EPS_PAD;
  const coords = points.map((value, index) => {
    const x = EPS_PAD + index * step;
    const y = base - (value / max) * (base - EPS_PAD);
    return [x.toFixed(1), y.toFixed(1)] as const;
  });
  const path = coords.map(([x, y]) => `L ${x} ${y}`).join(" ");
  return `M ${coords[0][0]} ${base} ${path} L ${coords[coords.length - 1][0]} ${base} Z`;
});

const epsMax = computed(() => Math.max(1, ...epsPoints.value));
const epsTotal = computed(() => epsPoints.value.reduce((sum, value) => sum + value, 0));

/** 日志总量：优先后端 total，缺省时按级别分布求和 */
const totalCount = computed(() => {
  if (typeof stats.value?.total === "number") return stats.value.total;
  return levelBars.value.reduce((sum, bar) => sum + bar.count, 0);
});

const errorCount = computed(() => levelBars.value.find((bar) => bar.lv === "ERROR")?.count ?? 0);

const errorShare = computed(() => {
  const total = totalCount.value;
  return total > 0 ? ((errorCount.value / total) * 100).toFixed(1) : "0.0";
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

/** 空数据显示占位符 */
function fmtOrDash(value: number): string {
  return hasData.value ? fmtNum(value) : "—";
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

/** 服务端过滤条件变化：重新拉取统计；应用变化收窄实例选项，失效实例过滤复位 */
watch([appFilter, instanceFilter], () => {
  if (instanceFilter.value && !instanceOptions.value.includes(instanceFilter.value)) {
    instanceFilter.value = "";
    return; // 复位会再次触发本 watch，由下一次触发完成重查
  }
  load();
});

/** 自动刷新：30s 轮询，开关切换即重建定时器；统计为轻查询，无需节流 */
let refreshTimer: ReturnType<typeof setInterval> | null = null;
function stopRefresh(): void {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
}
watch(autoRefresh, (on) => {
  stopRefresh();
  if (on) {
    refreshTimer = setInterval(() => {
      if (!loading.value) load();
    }, 30_000);
  }
});
onBeforeUnmount(stopRefresh);

async function load(): Promise<void> {
  loading.value = true;
  try {
    stats.value = await fetchStats(appFilter.value || undefined, instanceFilter.value || undefined);
  } catch {
    // 错误提示由 http 层统一弹出
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  load();
  try {
    appInfos.value = (await fetchApps()) ?? [];
  } catch {
    // 错误提示由 http 层统一弹出
  }
});
</script>

<template>
  <div class="stats-view logger-scope">
    <div class="stats-toolbar">
      <div class="stats-filters">
        <el-select v-model="appFilter" clearable filterable placeholder="全部应用" style="width: 180px">
          <el-option v-for="app in appOptions" :key="app" :label="app" :value="app" />
        </el-select>
        <el-select v-model="instanceFilter" clearable filterable placeholder="全部实例" style="width: 200px">
          <el-option v-for="ins in instanceOptions" :key="ins" :label="ins" :value="ins" />
        </el-select>
        <el-switch v-model="autoRefresh" active-text="30s 自动刷新" />
      </div>
      <el-button size="small" plain :loading="loading" @click="load">刷新</el-button>
    </div>

    <!-- KPI 仪表带 -->
    <div class="stats-kpis">
      <div class="kpi-card">
        <span class="kpi-label">日志总量</span>
        <span class="kpi-value">{{ fmtOrDash(totalCount) }}</span>
        <span class="kpi-sub">统计窗口内全部级别</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">峰值吞吐</span>
        <span class="kpi-value">{{ fmtOrDash(epsMax) }}<i class="kpi-unit">eps</i></span>
        <span class="kpi-sub">区间合计 {{ hasData ? fmtNum(epsTotal) : "—" }}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">错误占比</span>
        <span class="kpi-value" :class="{ 'is-bad': hasData && errorCount > 0 }">
          {{ hasData ? `${errorShare}%` : "—" }}
        </span>
        <span class="kpi-sub">ERROR {{ hasData ? fmtNum(errorCount) : "—" }} 条</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">上榜 Logger</span>
        <span class="kpi-value">{{ hasData ? fmtNum(topLoggers.length) : "—" }}</span>
        <span class="kpi-sub">Top Logger 榜单条目</span>
      </div>
    </div>

    <div class="stats-board">
      <!-- 吞吐趋势（自绘 SVG 面积折线） -->
      <div class="logger-card stat-card">
        <h3 class="stat-title">
          吞吐趋势（eps）
          <span class="stat-chips">
            <span class="stat-chip">峰值 <b>{{ fmtOrDash(epsMax) }}</b></span>
            <span class="stat-chip">合计 <b>{{ hasData ? fmtNum(epsTotal) : "—" }}</b></span>
          </span>
        </h3>
        <el-empty v-if="epsPoints.length === 0" description="暂无数据" :image-size="60" />
        <template v-else>
          <svg
            class="eps-svg"
            :viewBox="`0 0 ${EPS_W} ${EPS_H}`"
            preserveAspectRatio="none"
            role="img"
            aria-label="每秒日志条数趋势"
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
              :x1="EPS_PAD"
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
          </svg>
          <div v-if="epsRange" class="eps-axis">
            <span>{{ epsRange[0] }}</span>
            <span>{{ epsRange[1] }}</span>
          </div>
        </template>
      </div>

      <!-- 级别分布 -->
      <div class="logger-card stat-card">
        <h3 class="stat-title">级别分布<span class="stat-meta">按条数</span></h3>
        <el-empty v-if="levelBars.length === 0" description="暂无数据" :image-size="60" />
        <div v-for="bar in levelBars" :key="bar.lv" class="level-bar-row">
          <span class="level-bar-label">{{ bar.lv }}</span>
          <div class="level-bar-track">
            <div class="level-bar-fill" :class="`level-fill--${bar.lv.toLowerCase()}`" :style="{ width: `${bar.pct}%` }"></div>
          </div>
          <span class="level-bar-value">{{ bar.count }}（{{ bar.share }}%）</span>
        </div>
      </div>
    </div>

    <!-- Top Logger 榜单（全宽） -->
    <div class="logger-card stat-card">
      <h3 class="stat-title">Top Logger<span class="stat-meta">按条数</span></h3>
      <el-empty v-if="topLoggers.length === 0" description="暂无数据" :image-size="60" />
      <div v-for="(item, index) in topLoggers" :key="item.logger" class="top-row">
        <span class="top-rank">{{ index + 1 }}</span>
        <span class="top-logger" :title="item.logger">{{ item.logger }}</span>
        <div class="top-track">
          <div class="top-fill" :style="{ width: `${item.pct}%` }"></div>
        </div>
        <span class="top-count">{{ fmtNum(item.count) }}<i class="top-share">{{ item.share }}%</i></span>
      </div>
    </div>
  </div>
</template>
