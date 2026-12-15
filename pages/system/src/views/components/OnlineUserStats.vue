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
      <!-- 口径与更新时间：一行讲清「统计什么、何时更新」，失败时保留旧值但标明已过期 -->
      <div class="ous-scope">
        <span class="ous-scope__tag">全量在线会话</span>
        <span class="ous-scope__text">
          统计不受下方表格筛选影响；登录次数按账号去重（同一账号多条会话只计一次）
          <template v-if="generatedAt"> · 更新于 {{ generatedAt }}</template>
          <template v-else> · 尚未成功加载</template>
        </span>
        <span v-if="props.error" class="ous-scope__stale">刷新失败，显示上次成功数据</span>
        <span v-else-if="props.loading" class="ous-scope__loading">更新中…</span>
        <span v-if="truncatedSampleText" class="ous-scope__stale">{{ truncatedSampleText }}</span>
        <span v-if="!loginActivityReady" class="ous-scope__stale">登录记录不可用，近 30 天统计为 0 口径</span>
      </div>

      <div class="ous-kpi">
        <div v-for="item in kpis" :key="item.key" class="ous-kpi__item">
          <span class="ous-kpi__label">{{ item.label }}</span>
          <strong class="ous-kpi__value">{{ item.value }}</strong>
          <span class="ous-kpi__hint">{{ item.hint }}</span>
        </div>
      </div>

      <div class="ous-charts">
        <!-- 登录热度：ReChart type="isometric" 立体柱图（登录类型 × 最近 7 天） -->
        <section class="ous-card">
          <header class="ous-card__head">
            <h3 class="ous-card__title">登录热度</h3>
            <span class="ous-card__sub">在线账号按登录方式，近 {{ HEAT_DAYS }} 天每日登录次数</span>
          </header>
          <ReChart
            v-if="heatData"
            type="isometric"
            :isometric="heatData"
            height="300px"
            @select="onHeatSelect"
          />
          <p v-else class="ous-card__empty">当前没有在线会话，暂时没有可统计的登录方式。</p>
        </section>

        <!-- 近 30 天登录趋势：去重账号的登录记录按天聚合（含失败） -->
        <section class="ous-card">
          <header class="ous-card__head">
            <h3 class="ous-card__title">登录趋势</h3>
            <span class="ous-card__sub">去重账号近 {{ TREND_DAYS }} 天每日登录（成功 / 失败）</span>
          </header>
          <ReChart
            v-if="hasTrendData"
            type="line"
            :option="trendOption"
            height="300px"
            @click="onTrendClick"
          />
          <p v-else class="ous-card__empty">当前在线账号近 {{ TREND_DAYS }} 天没有登录记录，暂时没有可展示的趋势。</p>
        </section>
      </div>

      <p v-if="!users.length" class="ous-note">
        在线名单为空：统计口径只含当前在线会话所对应的账号登录记录。
      </p>
      <p v-else-if="hasMissingLoginType" class="ous-note">
        登录方式未返回：部分会话未带登录方式，分组降级展示为单组总量。
      </p>
    </template>
  </section>
</template>

<script setup lang="ts">
/**
 * 在线用户统计 —— KPI + 登录热度立体柱图（ReChart `type="isometric"`）+ 近 30 天趋势。
 *
 * <p>数据全部来自父级传入的在线名单（`GET /v2/online/list` 的原始行），这里只做
 * 账号级聚合：同一账号的多条在线会话回填同一份 `loginDays`，逐行求和会按会话数
 * 重复放大，故先用 {@link aggregateOnlineAccounts} 按账号去重（同日取最大值）
 * 再算 KPI 与两张图。统计口径与表格筛选解耦：统计恒为全量在线会话，页面上方
 * 明示该口径与最后成功更新时间；刷新失败保留旧值并标「上次成功数据」。</p>
 *
 * <p>热度图按登录类型分组：`loginType` 缺失时统一归「未返回登录方式」单组，
 * 不拿「其他」冒充分组完整。图例 meta 是该组账号数（不是会话行数）。</p>
 */
import { computed, defineAsyncComponent } from "vue";
import type { ReChartIsometricData } from "@repo/ui/re-chart";
import type { OnlineUser } from "../../api/types";
import {
  aggregateOnlineAccounts,
  loginTypeKey,
  loginTypeLabel,
  normalizeLoginType,
  sumAccountsOnDay,
  sumAccountsOnDayByType,
  type OnlineAccountStat,
} from "../../utils/onlineStats";

/**
 * ReChart 的默认导出是 defineThemeComponent 异步壳，本身已是异步组件；
 * 这里再包一层 async 组件，页面首屏不必等图表引擎（主题 chunk + SVG 子视图）。
 */
const ReChart = defineAsyncComponent(() => import("@repo/ui/re-chart"));
const ReErrorState = defineAsyncComponent(() => import("@repo/ui/re-error-state"));

const props = withDefaults(
  defineProps<{
    /** 全量在线名单（不受表格筛选影响） */
    users?: OnlineUser[];
    /** 后端在线总数（会话口径）；为空时回落到名单长度 */
    total?: number | null;
    /** 首次/刷新加载中 */
    loading?: boolean;
    /** 加载失败原因（非空时保留旧数据并提示已过期） */
    error?: string | null;
    /** 最后一次成功加载时刻（父级在每次成功取数后传入） */
    generatedAt?: string | null;
    /** 样本是否被后端上限截断（截断时口径行提示样本/总数） */
    truncated?: boolean;
    /** 登录历史是否可用（不可用时近 30 天统计明示不可用） */
    loginActivityReady?: boolean;
  }>(),
  { users: () => [], total: null, loading: false, error: null, generatedAt: null, truncated: false, loginActivityReady: true },
);

const emit = defineEmits<{
  retry: [];
  /** 立体柱点击下钻：按登录方式筛选表格（空串=全部） */
  "heat-select": [payload: { loginTypeKey: string; loginTypeLabel: string; dayKey: string; metricKey: string; value: number }];
  /** 趋势点击下钻：按日期筛选表格（日期 + 指标） */
  "trend-select": [payload: { dayKey: string; metricKey: string; value: number }];
}>();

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

/**
 * 首载骨架：loading 中、还没有任何数据、且从未成功取数（generatedAt 为空）时显示。
 * 只看 loading 会在「父级初始 loading=false」时闪一帧真实 0；generatedAt 由父级
 * 每次成功取数后写入，失败保留上次值，故用它区分「未取数」与「确实为空」。
 */
const showBoot = computed(
  () => props.loading && props.users.length === 0 && !props.generatedAt,
);

/** 在线会话数（同一用户可有多条会话，按行计） */
const sessionCount = computed(() => props.users.length);

/** 截断提示：样本数小于总数时明示，避免拿样本冒充全量 */
const truncatedSampleText = computed(() => {
  if (!props.truncated) return "";
  const total = props.total == null ? null : Number(props.total);
  if (total == null || !Number.isFinite(total)) return "仅显示部分在线会话（样本已截断）";
  return `仅显示 ${sessionCount.value} / ${total} 个在线会话（样本已截断）`;
});

/** 去重账号（统计聚合的唯一真源：KPI / 热度图 / 趋势共用） */
const accounts = computed<OnlineAccountStat[]>(() => aggregateOnlineAccounts(props.users));

/** 独立用户数（去重账号数） */
const uniqueUserCount = computed(() => accounts.value.length);

/** 名次按「今天」的日期键判断今日登录 */
const todayKey = computed(() => recentDayKeys(1)[0]);

/** 近 30 天登录次数（账号去重后求和） */
const loginTotal = computed(() => {
  let sum = 0;
  for (const account of accounts.value) {
    for (const day of account.days.values()) sum += day.total;
  }
  return sum;
});

/** 今日登录（成功口径合计拆分见趋势图；KPI 只给总量） */
const todayLoginTotal = computed(() => sumAccountsOnDay(accounts.value, todayKey.value).total);

/** 近 30 天失败率（分母为 0 时不显示） */
const failRate = computed(() => {
  if (!loginTotal.value) return null;
  let fail = 0;
  for (const account of accounts.value) {
    for (const day of account.days.values()) fail += day.fail;
  }
  return fail / loginTotal.value;
});

const numberText = (n: number): string => n.toLocaleString("zh-CN");

const kpis = computed(() => {
  const online = props.total == null ? sessionCount.value : Number(props.total);
  const failHint =
    failRate.value == null
      ? "仅统计在线账号的登录记录（去重）"
      : `仅统计在线账号的登录记录（去重） · 失败率 ${(failRate.value * 100).toFixed(1)}%`;
  return [
    {
      key: "online",
      label: "当前在线会话",
      value: numberText(online),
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
      label: `在线账号近 ${TREND_DAYS} 天登录`,
      value: numberText(loginTotal.value),
      hint: failHint,
    },
    {
      key: "today",
      label: "今日登录",
      value: numberText(todayLoginTotal.value),
      hint: todayKey.value,
    },
  ];
});

/**
 * 登录类型分组（热度图的纵深轴）。
 *
 * 按当前会话的 `loginType` 归类，缺失统一归「未返回登录方式」；分组数没有上限
 * 则无法成图，超过 6 组时把靠后的类型并进「其他」而不是丢弃。
 * 每个分组保留成员键集合，用来把该组所有类型的登录次数加总成一行。
 */
interface HeatGroup {
  key: string;
  label: string;
  /** 该组账号数（去重口径，图例 meta 用） */
  accounts: number;
  /** 该组在线会话数（成员判定兜底） */
  sessions: number;
  typeKeys: string[];
}

const heatGroups = computed<HeatGroup[]>(() => {
  const map = new Map<string, HeatGroup>();
  // 按账号的全部在线类型计账号（多类型账号在每个出现过的组各计一次，与柱图拆分口径一致）
  for (const account of accounts.value) {
    for (const key of account.loginTypeKeys) {
      const hit = map.get(key) ?? {
        key,
        label: loginTypeLabel(key),
        accounts: 0,
        sessions: 0,
        typeKeys: [key],
      };
      hit.accounts += 1;
      map.set(key, hit);
    }
  }
  // sessions 按会话真实类型逐行计（含无账号行），避免多类型账号会话被重复归组
  for (const user of props.users) {
    const key = loginTypeKey(user.loginType);
    const hit = map.get(key) ?? {
      key,
      label: loginTypeLabel(user.loginType),
      accounts: 0,
      sessions: 0,
      typeKeys: [key],
    };
    hit.sessions += 1;
    map.set(key, hit);
  }
  const all = [...map.values()].sort((a, b) => b.accounts - a.accounts || b.sessions - a.sessions);
  if (all.length <= 6) return all;
  const head = all.slice(0, 5);
  const rest = all.slice(5);
  head.push({
    key: "OTHER_MERGED",
    label: "其他",
    accounts: rest.reduce((sum, item) => sum + item.accounts, 0),
    sessions: rest.reduce((sum, item) => sum + item.sessions, 0),
    typeKeys: rest.flatMap((item) => item.typeKeys),
  });
  return head;
});

/** 是否存在登录方式未返回的行（分组降级提示用） */
const hasMissingLoginType = computed(() =>
  props.users.some((u) => normalizeLoginType(u.loginType) === "UNKNOWN"),
);

/** 立体柱图数据：columns=近 7 天，rows=登录类型，metrics=登录次数/成功/失败 */
const heatData = computed<ReChartIsometricData | null>(() => {
  if (!props.users.length) return null;
  const keys = heatDayKeys.value;
  const columns = keys.map((key) => ({ key, label: key.slice(5) }));
  const groups = heatGroups.value;
  if (!groups.length) return null;
  const rows = groups.map((g) => ({
    key: g.key,
    label: g.label,
    meta: `${numberText(g.accounts)} 个账号`,
  }));
  const buildMatrix = (field: "total" | "success" | "fail") =>
    groups.map((g) =>
      keys.map((day) => {
        if (g.key === "OTHER_MERGED") {
          let sum = 0;
          for (const typeKey of g.typeKeys) {
            sum += sumAccountsOnDayByType(accounts.value, day, typeKey)[field];
          }
          return sum;
        }
        return sumAccountsOnDayByType(accounts.value, day, g.key)[field];
      }),
    );
  return {
    columns,
    rows,
    metrics: [
      { key: "total", label: "登录次数", values: buildMatrix("total") },
      { key: "success", label: "成功", values: buildMatrix("success") },
      { key: "fail", label: "失败", values: buildMatrix("fail") },
    ],
    unit: "次",
    note: `登录类型 × 近 ${HEAT_DAYS} 天 · 按账号去重（同账号多会话只计一次）`,
  };
});

/** 立体柱图点击：下钻到表格按该组登录方式筛选（父级接筛选状态） */
function onHeatSelect(payload: { rowKey: string; columnKey: string; metricKey: string; value: number }) {
  const row = heatData.value?.rows.find((r) => r.key === payload.rowKey);
  emit("heat-select", {
    loginTypeKey: payload.rowKey,
    loginTypeLabel: row?.label ?? payload.rowKey,
    dayKey: payload.columnKey,
    metricKey: payload.metricKey,
    value: payload.value,
  });
}

/** 趋势点击：把 ECharts 点击载荷归一为日期 + 指标下钻 */
function onTrendClick(payload: { name?: string; seriesName?: string; value?: unknown; dataIndex?: number }) {
  const keys = trendDayKeys.value;
  let dayKey = "";
  const name = String(payload?.name ?? "").trim();
  if (name) {
    const hit = keys.find((k) => k.slice(5) === name || k === name);
    if (hit) dayKey = hit;
  }
  if (!dayKey && typeof payload?.dataIndex === "number") {
    dayKey = keys[payload.dataIndex] ?? "";
  }
  if (!dayKey) return;
  const seriesName = String(payload?.seriesName ?? "登录次数");
  const metricKey = seriesName === "成功" ? "success" : seriesName === "失败" ? "fail" : "total";
  const value = typeof payload?.value === "number" ? payload.value : 0;
  emit("trend-select", { dayKey, metricKey, value });
}

/** 近 30 天趋势是否有可展示的非零数据（无在线账号或全 0 时走卡片内空态，不画贴底空轴） */
const hasTrendData = computed(() => loginTotal.value > 0);

/** 近 30 天趋势：总量 + 成功 + 失败三条线（同源去重聚合） */
const trendOption = computed(() => {
  const keys = trendDayKeys.value;
  const totals = keys.map((day) => sumAccountsOnDay(accounts.value, day).total);
  const successes = keys.map((day) => sumAccountsOnDay(accounts.value, day).success);
  const fails = keys.map((day) => sumAccountsOnDay(accounts.value, day).fail);
  const peakIndex = totals.reduce(
    (best, v, i) => (v > totals[best] ? i : best),
    0,
  );
  const peakLabel = totals.length && totals[peakIndex] > 0 ? keys[peakIndex] : null;
  return {
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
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
        areaStyle: { opacity: 0.12 },
        data: totals,
        // 峰值标注（管理员定位异常日）：挂在总量系列上，ECharts 原生 markPoint
        ...(peakLabel
          ? {
              markPoint: {
                symbol: "pin",
                symbolSize: 42,
                itemStyle: { color: "var(--text-secondary, #5c6270)" },
                label: {
                  color: "var(--text-inverse, #fff)",
                  fontSize: 10,
                  formatter: () => peakLabel.slice(5),
                },
                data: [{ coord: [peakIndex, totals[peakIndex]] }],
              },
            }
          : {}),
      },
      {
        name: "成功",
        type: "line",
        smooth: true,
        showSymbol: false,
        data: successes,
      },
      {
        name: "失败",
        type: "line",
        smooth: true,
        showSymbol: false,
        data: fails,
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

/* ==================== 口径行 ==================== */
.ous-scope {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.ous-scope__tag {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  font-size: 11px;
  color: var(--el-text-color-regular);
}

.ous-scope__stale {
  color: var(--el-color-warning);
}

.ous-scope__loading {
  color: var(--el-color-primary);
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

@media (max-width: 640px) {
  .ous-card {
    min-height: 0;
  }
}
</style>
