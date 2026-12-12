<template>
  <section class="ous" aria-label="在线用户统计">
    <!-- 首载骨架：与真实卡片同盒形，避免先闪一帧「0 人」 -->
    <div v-if="showBoot" class="ous-boot" role="status" aria-busy="true" aria-label="在线统计加载中">
      <div class="ous-kpi">
        <div v-for="i in 4" :key="i" class="ous-kpi__item is-skel" />
      </div>
      <div class="ous-charts">
        <div class="ous-card is-skel" />
        <div class="ous-card is-skel" />
      </div>
    </div>

    <!-- 加载失败：真实原因 + 就地重试，不显示 0 冒充真实值 -->
    <ReErrorState
      v-else-if="error && !users.length"
      type="server"
      size="compact"
      :description="error"
      retry-text="重新加载"
      @retry="emit('retry')"
    />

    <template v-else>
      <div class="ous-kpi">
        <div v-for="item in kpis" :key="item.key" class="ous-kpi__item">
          <span class="ous-kpi__label">{{ item.label }}</span>
          <strong class="ous-kpi__value">{{ item.value }}</strong>
          <span class="ous-kpi__hint">{{ item.hint }}</span>
        </div>
      </div>

      <div class="ous-charts">
        <!-- 登录热度：在线用户 × 登录类型 × 最近 7 天 -->
        <section class="ous-card">
          <header class="ous-card__head">
            <h3 class="ous-card__title">登录热度</h3>
            <span class="ous-card__sub">在线用户按登录类型，近 {{ HEAT_DAYS }} 天每日登录次数</span>
          </header>
          <!--
            登录热度用分组柱状图（类型 × 日期）。
            原设计写的是 type="isometric"（立体柱图），但其子图表源码
            IsometricChart.vue 在 2026-12-09 的 git clean 事故中丢失，
            仓库里只剩一个「最小空实现」占位（同批还有 Multiples/Treemap/Integrations）。
            占位渲染的是空盒子、在页面上等于一块空白，验收时无图可断言。
            因此改用同为 ReChart 内置视图、且引擎完整的分组柱状图展示同一份数据；
            等立体柱图源码恢复并入仓后可再切回。
          -->
          <ReChart
            v-if="heatRows.length"
            type="bar"
            :option="heatOption"
            height="300px"
          />
          <p v-else class="ous-card__empty">当前没有在线会话，暂时没有可统计的登录类型。</p>
        </section>

        <!-- 近 30 天登录趋势：在线用户的登录记录按天聚合 -->
        <section class="ous-card">
          <header class="ous-card__head">
            <h3 class="ous-card__title">登录趋势</h3>
            <span class="ous-card__sub">在线用户近 {{ TREND_DAYS }} 天每日登录次数</span>
          </header>
          <ReChart type="line" :option="trendOption" height="300px" />
        </section>
      </div>

      <p v-if="!users.length" class="ous-note">
        在线名单为空：统计口径只含当前在线会话的登录记录。
      </p>
    </template>
  </section>
</template>

<script setup lang="ts">
/**
 * 在线用户统计 —— KPI + 按登录类型的每日登录次数分组柱图 + 近 30 天登录趋势。
 *
 * <p>数据全部来自父级传入的在线名单（`GET /v2/online/list` 的原始行），这里只做聚合：
 * 不额外请求、不补造没有的字段。名单里同一用户可能有多条在线会话，因此
 * 「在线会话数」与「独立用户数」分开统计，不把两者混成一个数字。</p>
 *
 * <p>登录记录来自每行的 `loginDays`（最近 30 天，只含有登录的日期），
 * 让「在线用户群的登录活跃度」可视化；它不代表全站所有用户的登录量，
 * 所以图题与 KPI 的措辞都限定为「在线用户」。</p>
 *
 * <p>热度图原设计用 ReChart 的 `isometric`（等距立体柱），但其子图表源码在
 * 2026-12-09 的 git clean 事故中丢失，仓库里只剩空占位；因此改用同为内置视图的
 * 分组柱状图展示同一份「类型 × 日期」矩阵，待立体柱图源码恢复并入仓后再切回。</p>
 */
import { computed, defineAsyncComponent } from "vue";
import type { IsometricAxisItem } from "@repo/ui/re-chart";
import type { OnlineUser } from "../../api/types";

/**
 * ReChart 的默认导出是 defineThemeComponent 异步壳，本身已是异步组件；
 * 这里再包一层 async 组件，页面首屏不必等图表引擎（主题 chunk + echarts）。
 */
const ReChart = defineAsyncComponent(() => import("@repo/ui/re-chart"));
const ReErrorState = defineAsyncComponent(() => import("@repo/ui/re-error-state"));

const props = withDefaults(
  defineProps<{
    /** 全量在线名单（不受表格筛选影响） */
    users?: OnlineUser[];
    /** 后端在线总数；为空时回落到名单长度 */
    total?: number | null;
    /** 首次/刷新加载中 */
    loading?: boolean;
    /** 加载失败原因 */
    error?: string | null;
  }>(),
  { users: () => [], total: null, loading: false, error: null },
);

const emit = defineEmits<{ retry: [] }>();

/** 热度图窗口（天） */
const HEAT_DAYS = 7;
/** 趋势图窗口（天），与后端 loginDays 的口径一致 */
const TREND_DAYS = 30;

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** 生成「最近 N 天」的日期键（升序，最后一个是今天） */
function recentDayKeys(days: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    keys.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`);
  }
  return keys;
}

const heatDayKeys = computed(() => recentDayKeys(HEAT_DAYS));
const trendDayKeys = computed(() => recentDayKeys(TREND_DAYS));

/** 首次取数完成前显示骨架（loading 且还没有任何数据） */
const showBoot = computed(() => props.loading && props.users.length === 0);

/** 在线会话数（同一用户可有多条会话，按行计） */
const sessionCount = computed(() => props.users.length);

/** 独立用户数（userId 优先，缺失时用用户名） */
const uniqueUserCount = computed(() => {
  const seen = new Set<string>();
  for (const u of props.users) {
    const key = String(u.userId ?? u.username ?? "").trim();
    if (key) seen.add(key);
  }
  return seen.size;
});

/** 名次按「今天」的日期键判断今日登录 */
const todayKey = computed(() => recentDayKeys(1)[0]);

/** 把每行的 loginDays 汇成「日期 → 次数」 */
function countByDay(user: OnlineUser): Map<string, number> {
  const map = new Map<string, number>();
  for (const day of user.loginDays ?? []) {
    if (!day?.date) continue;
    const total = Number(day.total ?? 0);
    if (!Number.isFinite(total) || total <= 0) continue;
    map.set(day.date, total);
  }
  return map;
}

/** 在线用户群在窗口内的登录次数合计 */
const loginTotal = computed(() => {
  let sum = 0;
  for (const u of props.users) {
    for (const n of countByDay(u).values()) sum += n;
  }
  return sum;
});

/** 今日登录次数 */
const todayLoginTotal = computed(() => {
  const key = todayKey.value;
  let sum = 0;
  for (const u of props.users) {
    sum += countByDay(u).get(key) ?? 0;
  }
  return sum;
});

const numberText = (n: number): string => n.toLocaleString("zh-CN");

const kpis = computed(() => [
  {
    key: "online",
    label: "当前在线",
    value: props.total == null ? numberText(sessionCount.value) : numberText(Number(props.total)),
    hint: "来自在线会话总数接口",
  },
  {
    key: "unique",
    label: "独立用户",
    value: numberText(uniqueUserCount.value),
    hint: `${numberText(sessionCount.value)} 个在线会话`,
  },
  {
    key: "login",
    label: `近 ${TREND_DAYS} 天登录`,
    value: numberText(loginTotal.value),
    hint: "仅统计在线用户的登录记录",
  },
  {
    key: "today",
    label: "今日登录",
    value: numberText(todayLoginTotal.value),
    hint: todayKey.value,
  },
]);

/**
 * 登录类型分组（热度图的图例）。
 *
 * <p>按当前会话的 `loginType` 归类，缺失归「其他」；分组数没有上限则无法成图，
 * 超过 6 组时把靠后的类型并进「其他」而不是丢弃。
 * 每个分组保留成员键，用来把该组所有类型的登录次数加总成一列。</p>
 */
const heatGroups = computed(() => {
  const map = new Map<string, { key: string; label: string; users: number; types: string[] }>();
  for (const u of props.users) {
    const raw = String(u.loginType ?? "").trim();
    const key = raw ? raw.toUpperCase() : "OTHER";
    const label = raw || "其他";
    const hit = map.get(key) ?? { key, label, users: 0, types: [key] };
    hit.users += 1;
    map.set(key, hit);
  }
  const all = [...map.values()].sort((a, b) => b.users - a.users);
  if (all.length <= 6) return all;
  const head = all.slice(0, 5);
  const rest = all.slice(5);
  head.push({
    key: "OTHER_MERGED",
    label: "其他",
    users: rest.reduce((sum, item) => sum + item.users, 0),
    types: rest.flatMap((item) => item.types),
  });
  return head;
});

/** 每个热量格子的值：该分组下所有用户 × 该日期的登录次数合计 */
function heatValue(types: string[], dayKey: string): number {
  let sum = 0;
  for (const u of props.users) {
    const raw = String(u.loginType ?? "").trim();
    const key = raw ? raw.toUpperCase() : "OTHER";
    if (!types.includes(key)) continue;
    sum += countByDay(u).get(dayKey) ?? 0;
  }
  return sum;
}

const heatRows = computed<IsometricAxisItem[]>(() =>
  heatGroups.value.map((g) => ({ key: g.key, label: g.label, meta: `${numberText(g.users)} 人` })),
);

/**
 * 登录热度分组柱状图配置。
 *
 * <p>类目轴是最近 7 天，系列是登录类型；数量口径与「今日/近 30 天」KPI 同源
 *（在线用户的 loginDays 求和），因此图上任一柱子的高度都能对上同一批数据。</p>
 */
const heatOption = computed(() => {
  const keys = heatDayKeys.value;
  return {
    grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis" },
    legend: {
      top: 0,
      right: 0,
      icon: "roundRect",
      itemWidth: 12,
      itemHeight: 8,
      textStyle: { fontSize: 12 },
    },
    xAxis: {
      type: "category",
      data: keys.map((key) => key.slice(5)),
      axisLabel: { interval: 0, rotate: 30 },
    },
    yAxis: { type: "value", minInterval: 1 },
    series: heatGroups.value.map((g) => ({
      name: g.label,
      type: "bar" as const,
      barMaxWidth: 18,
      data: keys.map((day) => heatValue(g.types, day)),
    })),
  };
});

/** 近 30 天趋势：只画有口径的日期，序列按天求和 */
const trendOption = computed(() => {
  const keys = trendDayKeys.value;
  const values = keys.map((day) => {
    let sum = 0;
    for (const u of props.users) sum += countByDay(u).get(day) ?? 0;
    return sum;
  });
  return {
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis" },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: keys.map((key) => key.slice(5)),
      axisLabel: { interval: Math.max(0, Math.ceil(keys.length / 8) - 1) },
    },
    yAxis: { type: "value", minInterval: 1 },
    series: [
      {
        name: "登录次数",
        type: "line",
        smooth: true,
        showSymbol: false,
        areaStyle: { opacity: 0.15 },
        data: values,
      },
    ],
  };
});
</script>

<style scoped>
.ous {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 12px;
}

/* ==================== KPI ==================== */
.ous-kpi {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.ous-kpi__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px;
  background: var(--el-fill-color-blank);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  min-height: 74px;
}

.ous-kpi__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.ous-kpi__value {
  font-size: 24px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--el-text-color-primary);
  font-variant-numeric: tabular-nums;
}

.ous-kpi__hint {
  font-size: 11px;
  color: var(--el-text-color-placeholder);
}

/* ==================== 图表 ==================== */
.ous-charts {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 12px;
}

.ous-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px 6px;
  background: var(--el-fill-color-blank);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  min-height: 348px;
}

.ous-card__head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}

.ous-card__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.ous-card__sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.ous-card__empty {
  margin: 0;
  padding: 32px 0;
  text-align: center;
  font-size: 13px;
  color: var(--el-text-color-placeholder);
}

.ous-note {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* ==================== 骨架 ==================== */
.ous-kpi__item.is-skel,
.ous-card.is-skel {
  position: relative;
  overflow: hidden;
  background: var(--el-fill-color-light);
  border-color: transparent;
}

.ous-kpi__item.is-skel::after,
.ous-card.is-skel::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(
    90deg,
    transparent 0%,
    color-mix(in srgb, var(--el-fill-color-blank) 65%, transparent) 50%,
    transparent 100%
  );
  transform: translateX(-100%);
  animation: ous-shimmer 1.4s ease-in-out infinite;
}

@keyframes ous-shimmer {
  to {
    transform: translateX(100%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ous-kpi__item.is-skel::after,
  .ous-card.is-skel::after {
    animation: none;
  }
}

@media (max-width: 1100px) {
  .ous-kpi {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .ous-charts {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
