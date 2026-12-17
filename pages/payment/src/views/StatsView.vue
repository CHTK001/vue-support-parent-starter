<!-- 统计中心：整屏指挥大屏，全部指标与图表来自真实接口数据，无 mock。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import ReEcharts from "@repo/ui/re-echarts";
import ReErrorState from "@repo/ui/re-error-state";
import { usePaymentRealtimeConnected, usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import { downloadCsv, stampSuffix } from "./payExport";
import {
  aggregateByDay, barOption, forecast, forecastOption, groupByName, lineOption, pieOption, radarOption, stripTitle, topNWithOther,
} from "./chartOptions";
import {
  ORDER_STATES, enumLabel,
  fetchOrderPage, fetchProductPage, fetchRefundPage, fetchTransactionPage, fetchWalletAccountPage,
  fetchPaymentStatConfigs, fetchPaymentStatSummary, STAT_WINDOW_TYPES,
  type PaymentStatMetric, type PaymentStatSummaryVO,
  type OrderVO,
} from "../api/paymentApi";
import { displayName, NAME_PLACEHOLDERS } from "./payCommon";

interface Panel {
  key: string;
  title: string;
  caption: string;
  wide?: boolean;
  /** 数据源是否有有效数值；false 时展示空态而不是空坐标轴 */
  hasData: boolean;
  option: Record<string, unknown>;
}

const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const updatedAt = ref("");
const orders = ref<OrderVO[]>([]);
const products = ref<Array<Record<string, unknown>>>([]);
const refunds = ref<Array<Record<string, unknown>>>([]);
const transactions = ref<Array<Record<string, unknown>>>([]);
const wallets = ref<Array<Record<string, unknown>>>([]);
/** 钱包账户列表端点后端未暴露时，单独降级而不是整页失败 */
const walletUnavailable = ref(false);
/** 其它非核心数据源失败时保留页面并提示 */
const degraded = ref<string[]>([]);
/** 后端时间轮摘要：menuKey → 指标表；拿不到时整页指标退回「最近 200 条」估算 */
const statSummaries = ref<Record<string, PaymentStatMetric[]>>({});
/** 统计配置（窗口类型 / 重算间隔 / 启停）——与「统计配置」页同源，改了这里立刻反映 */
const statWindow = ref<{ label: string; intervalSeconds: number | null } | null>(null);
const statDegraded = ref(false);

/** 取某菜单某指标的服务端读数；缺项返回 null，由调用方决定是否回落本地聚合 */
function statValue(menu: string, key: string): number | null {
  const metric = (statSummaries.value[menu] ?? []).find((item) => item.key === key);
  if (!metric || metric.value === null || metric.value === undefined) return null;
  const value = Number(metric.value);
  return Number.isFinite(value) ? value : null;
}

/** 统计摘要/配置都是「可降级」数据源：失败时整页退回本地聚合而不是报错 */
async function settleStat<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch {
    return null;
  }
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function money(value: number): string {
  return `¥${value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function rate(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

interface SourceResult<T> {
  name: string;
  error?: unknown;
  data: T[];
}

async function settleSource<T>(name: string, load: () => Promise<{ data?: T[] }>): Promise<SourceResult<T>> {
  try {
    const page = await load();
    return { name, data: (page.data ?? []) as T[] };
  } catch (error) {
    return { name, error, data: [] };
  }
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  degraded.value = [];
  try {
    const [orderResult, productResult, refundResult, transactionResult, walletResult] = await Promise.all([
      settleSource("订单", () => fetchOrderPage({ page: 1, size: 200 })),
      settleSource("商品", () => fetchProductPage({ page: 1, size: 200 })),
      settleSource("退款", () => fetchRefundPage({ pageNum: 1, pageSize: 200 })),
      settleSource("交易流水", () => fetchTransactionPage({ pageNum: 1, pageSize: 200 })),
      settleSource("钱包账户", () => fetchWalletAccountPage({ pageNum: 1, pageSize: 200 })),
    ]);
    // 并行取后端时间轮摘要与统计配置：拿到就用服务端口径，拿不到整页退回最近 200 条估算
    const [orderSummary, refundSummary, walletSummary, productSummary, statConfigs] = await Promise.all([
      settleStat<PaymentStatSummaryVO>(() => fetchPaymentStatSummary("payment-orders")),
      settleStat<PaymentStatSummaryVO>(() => fetchPaymentStatSummary("refunds")),
      settleStat<PaymentStatSummaryVO>(() => fetchPaymentStatSummary("wallet-accounts")),
      settleStat<PaymentStatSummaryVO>(() => fetchPaymentStatSummary("products")),
      settleStat(() => fetchPaymentStatConfigs()),
    ]);
    statSummaries.value = {
      "payment-orders": orderSummary?.metrics ?? [],
      refunds: refundSummary?.metrics ?? [],
      "wallet-accounts": walletSummary?.metrics ?? [],
      products: productSummary?.metrics ?? [],
    };
    statDegraded.value = !orderSummary;
    const orderConfig = (statConfigs ?? []).find((item) => item.menuKey === "payment-orders") ?? null;
    statWindow.value = orderConfig
      ? {
        label: STAT_WINDOW_TYPES.find((item) => item.value === orderConfig.windowType)?.label ?? orderConfig.windowType ?? "今日",
        intervalSeconds: orderConfig.intervalSeconds ?? null,
      }
      : null;
    orders.value = orderResult.data as OrderVO[];
    products.value = productResult.data as unknown as Array<Record<string, unknown>>;
    refunds.value = refundResult.data as unknown as Array<Record<string, unknown>>;
    transactions.value = transactionResult.data as unknown as Array<Record<string, unknown>>;
    wallets.value = walletResult.data as unknown as Array<Record<string, unknown>>;
    walletUnavailable.value = !!walletResult.error;
    degraded.value = [productResult, refundResult, transactionResult]
      .filter((item) => item.error)
      .map((item) => item.name);
    if (orderResult.error) {
      loadError.value = orderResult.error instanceof Error && orderResult.error.message
        ? orderResult.error.message
        : "网络异常或统计服务暂不可用";
    }
    updatedAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  } finally {
    bootstrapped.value = true;
    loading.value = false;
  }
}

const metrics = computed(() => {
  const list = orders.value;
  const orderTotal = list.reduce((sum, row) => sum + num(row.orderAmount), 0);
  const paidTotal = list.reduce((sum, row) => sum + num(row.paidAmount), 0);
  const refundTotal = list.reduce((sum, row) => sum + num(row.refundAmount), 0);
  // 已付订单只认实付金额 > 0，不能把「有订单金额」当成已支付
  const paidCount = list.filter((row) => num(row.paidAmount) > 0).length;
  const productSales = products.value.reduce((sum, row) => sum + num(row.saleAmount), 0);
  // 钱包账户分页返回 availableBalance；兼容历史 balance 字段
  const walletBalance = wallets.value.reduce((sum, row) => sum + num(row.availableBalance ?? row.balance), 0);
  return {
    orderCount: list.length,
    orderTotal,
    paidTotal,
    refundTotal,
    paidCount,
    successRate: list.length ? paidCount / list.length : 0,
    averageOrder: paidCount ? paidTotal / paidCount : 0,
    productSales,
    walletBalance,
    refundCount: refunds.value.length,
  };
});

/** 指标口径：优先后端时间轮摘要，未命中（或后端不可用）时回落最近 200 条聚合，并在 hint 标注来源 */
const kpis = computed(() => {
  const fallback = metrics.value;
  const orderCount = statValue("payment-orders", "orderTotal") ?? fallback.orderCount;
  const paidCount = statValue("payment-orders", "paidCount") ?? fallback.paidCount;
  const paidTotal = statValue("payment-orders", "paidAmount") ?? fallback.paidTotal;
  const refundedAmount = statValue("payment-orders", "refundedAmount") ?? fallback.refundTotal;
  const pendingCount = statValue("payment-orders", "pendingCount");
  const closedCount = statValue("payment-orders", "closedCount");
  const walletBalance = statValue("wallet-accounts", "balanceTotal");
  const productTotal = statValue("products", "productTotal");
  const enabledCount = statValue("products", "enabledCount");
  const source = statDegraded.value ? "最近 200 条估算" : "后端时间轮";
  const successRate = orderCount > 0 ? paidCount / orderCount : 0;
  const averageOrder = paidCount > 0 ? paidTotal / paidCount : 0;
  return [
    { label: "订单数", value: String(orderCount), hint: `${source} · 窗口内订单` },
    { label: "已付订单", value: String(paidCount), hint: pendingCount === null ? "实付金额 > 0 的订单" : `待支付 ${pendingCount} 笔` },
    { label: "实付金额", value: money(paidTotal), hint: `${paidCount} 笔已支付` },
    { label: "支付成功率", value: rate(successRate), hint: "已付订单 / 全部订单" },
    { label: "客单价", value: money(averageOrder), hint: "实付金额 / 已付订单" },
    {
      label: "已退金额",
      value: money(refundedAmount),
      hint: closedCount === null ? "已退金额合计" : `已关闭订单 ${closedCount} 笔`,
      tone: refundedAmount > 0 ? "warn" : "",
    },
    {
      label: "钱包可用余额",
      value: walletBalance !== null ? money(walletBalance) : walletUnavailable.value ? "—" : money(fallback.walletBalance),
      hint: walletBalance !== null ? "后端时间轮口径" : walletUnavailable.value ? "钱包账户接口未开放" : "最近 200 条估算",
    },
    {
      label: "在售商品",
      value: enabledCount !== null && productTotal !== null ? `${enabledCount}/${productTotal}` : String(products.value.length),
      hint: enabledCount !== null ? "在售 / 商品总数" : "当前商品页数量",
    },
  ];
});

/** 一组数值里是否有非零数据；空数据不画空坐标轴。 */
function hasValues(values: number[]): boolean {
  return values.some((value) => Math.abs(value) > 0);
}

const panels = computed<Panel[]>(() => {
  const orderTrend = aggregateByDay(orders.value, (row) => row.payTime ?? row.createdAt, (row) => num(row.paidAmount ?? row.orderAmount));
  const refundTrend = aggregateByDay(refunds.value, (row) => String(row.refundTime ?? row.createdAt ?? ""), (row) => num(row.refundAmount));
  const flowTrend = aggregateByDay(transactions.value, (row) => String(row.createdAt ?? ""), (row) => num(row.amount));
  const byStatus = groupByName(orders.value, (row) => {
    const label = row.statusDesc || enumLabel(ORDER_STATES, row.status);
    return !label || label === "-" ? "未知状态" : label;
  }, () => 1);
  const byProduct = groupByName(products.value, (row) => String(row.name ?? "未命名"), (row) => num(row.saleAmount));
  const byMerchant = groupByName(orders.value, (row) => displayName(row.merchantName, NAME_PLACEHOLDERS.merchant), (row) => num(row.paidAmount ?? row.orderAmount));
  const topProducts = byProduct.slice(0, 8);
  const topMerchants = byMerchant.slice(0, 8);
  return [
    { key: "order-trend", title: "每日订单金额趋势", caption: "按支付/创建日期聚合", wide: true, hasData: hasValues(orderTrend.values), option: stripTitle(lineOption(orderTrend.dates, orderTrend.values, "金额", "每日订单金额")) },
    { key: "status", title: "订单状态分布", caption: "状态机实时分布", hasData: byStatus.length > 0, option: stripTitle(pieOption(topNWithOther(byStatus), "订单状态")) },
    { key: "refund", title: "退款金额趋势", caption: "按退款时间聚合", hasData: hasValues(refundTrend.values), option: stripTitle(lineOption(refundTrend.dates, refundTrend.values, "退款金额", "退款趋势")) },
    { key: "product-sales", title: "商品销售额 Top 8", caption: "按商品售卖金额", hasData: hasValues(topProducts.map((i) => i.value)), option: stripTitle(barOption(topProducts.map((i) => i.name), topProducts.map((i) => i.value), "商品销售额")) },
    { key: "forecast", title: "订单金额预测", caption: "移动平均窗口 3 · 未来 7 天 · 仅供参考，非结算依据", hasData: hasValues(orderTrend.values), option: stripTitle(forecastOption(orderTrend.dates, orderTrend.values, forecast(orderTrend.values), "金额预测")) },
    { key: "wallet-flow", title: "钱包流水趋势", caption: "按流水创建时间聚合", hasData: hasValues(flowTrend.values), option: stripTitle(lineOption(flowTrend.dates, flowTrend.values, "流水", "钱包流水")) },
    { key: "merchant-rank", title: "商户支付排行 Top 8", caption: "按商户实付金额", hasData: hasValues(topMerchants.map((i) => i.value)), option: stripTitle(pieOption(topNWithOther(topMerchants, 8), "商户支付")) },
    {
      key: "product-radar", title: "商品经营画像", caption: "当前页首个商品：售价 / 销量 / 销售额 / 库存 / 折扣", hasData: products.value.length > 0,
      option: stripTitle(radarOption([
        { name: "售价", max: Math.max(...products.value.map((p) => num(p.unitPrice)), 1) },
        { name: "销量", max: Math.max(...products.value.map((p) => num(p.saleCount)), 1) },
        { name: "销售额", max: Math.max(...products.value.map((p) => num(p.saleAmount)), 1) },
        { name: "库存", max: Math.max(...products.value.map((p) => num(p.stockQuantity)), 1) },
        { name: "折扣", max: 1 },
      ], [num(products.value[0]?.unitPrice), num(products.value[0]?.saleCount), num(products.value[0]?.saleAmount), num(products.value[0]?.stockQuantity), num(products.value[0]?.discountRate)], "商品画像")),
    },
  ];
});

/** 空态文案：说明该面板缺什么数据，避免只显示空坐标轴。 */
const EMPTY_TEXT: Record<string, string> = {
  "order-trend": "窗口内暂无订单",
  status: "窗口内暂无订单",
  refund: "窗口内暂无退款",
  "product-sales": "商品暂无销售记录",
  forecast: "订单数据不足，暂无法预测",
  "wallet-flow": "窗口内暂无钱包流水",
  "merchant-rank": "窗口内暂无已支付商户",
  "product-radar": "暂无商品数据",
};

const router = useRouter();
const realtimeConnected = usePaymentRealtimeConnected();

function exportStats(): void {
  downloadCsv(`支付统计-${stampSuffix()}`, [
    { title: "指标", value: (r: (typeof kpis.value)[number]) => r.label },
    { title: "数值", value: (r: (typeof kpis.value)[number]) => r.value },
    { title: "口径", value: (r: (typeof kpis.value)[number]) => r.hint },
  ], kpis.value);
}

const PANEL_DRILL: Record<string, { path: string; query?: Record<string, string>; label: string }> = {
  "order-trend": { path: "/orders", label: "看订单列表" },
  status: { path: "/orders", label: "看订单列表" },
  refund: { path: "/refunds", label: "看退款列表" },
  "product-sales": { path: "/products", label: "看商品台账" },
  "wallet-flow": { path: "/transactions", label: "看交易流水" },
  "merchant-rank": { path: "/merchant-channels", label: "看商户配置" },
  "product-radar": { path: "/products", label: "看商品台账" },
};

function drillPanel(key: string): void {
  const target = PANEL_DRILL[key];
  if (target) void router.push({ path: target.path, query: target.query });
}

usePaymentRealtimeRefresh(["orders", "orderStates", "refunds", "walletOrders", "stocks"], () => { if (bootstrapped.value) void load(); });
onMounted(() => { void load(); });
</script>

<template>
  <div class="pay-page pay-page--stats">
    <header class="dash-head">
      <div class="dash-title">
        <h1>支付统计中心</h1>
        <p>订单 / 商品 / 退款 / 流水 / 钱包 · 真实接口数据 · 实时刷新</p>
        <p class="dash-title__scope">
          <template v-if="statDegraded">统计窗口：后端摘要不可用，指标按各数据源最近 200 条估算</template>
          <template v-else-if="statWindow">统计窗口：{{ statWindow.label }} · 后端时间轮每 {{ statWindow.intervalSeconds ?? 60 }} 秒重算（口径在「统计配置」调整）</template>
          <template v-else>统计窗口：后端时间轮（配置未读取到，窗口未知）</template>
        </p>
      </div>
      <div class="dash-head__meta">
        <span v-if="degraded.length">部分数据源不可用：{{ degraded.join("、") }}</span>
        <span v-else-if="!realtimeConnected" class="dash-live dash-live--off">实时未连接，显示当前快照 · 更新于 {{ updatedAt || "—" }}</span>
        <span v-else-if="updatedAt" class="dash-live"><i aria-hidden="true" />更新于 {{ updatedAt }}</span>
        <ReButton size="small" icon="Download" tip="导出当前统计指标" aria-label="导出统计 CSV" @click="exportStats">导出统计</ReButton>
        <ReButton :loading="loading" icon="RefreshRight" tip="刷新统计" aria-label="刷新统计" @click="load">刷新</ReButton>
      </div>
    </header>

    <section class="dash-kpis" aria-label="核心指标" :aria-busy="!bootstrapped">
      <template v-if="bootstrapped">
        <article v-for="item in kpis" :key="item.label" class="dash-kpi" :class="{ 'dash-kpi--warn': item.tone === 'warn' }">
          <span class="dash-kpi__label">{{ item.label }}</span>
          <b class="dash-kpi__value">{{ item.value }}</b>
          <span class="dash-kpi__hint">{{ item.hint }}</span>
        </article>
      </template>
      <!-- 首载骨架：数值未到前不显示 0，避免把「没取到」当成「确实是 0」 -->
      <template v-else>
        <article v-for="n in 8" :key="`sk-${n}`" class="dash-kpi dash-kpi--skeleton">
          <span class="dash-kpi__sk dash-kpi__sk--label" />
          <span class="dash-kpi__sk dash-kpi__sk--value" />
        </article>
      </template>
    </section>

    <ReErrorState
      v-if="bootstrapped && loadError"
      class="dash-error"
      type="error"
      title="统计服务不可用"
      :description="loadError"
      retry-text="重新加载"
      :loading="loading"
      @retry="load"
    />
    <div v-else-if="!bootstrapped" class="dash-skeleton" aria-busy="true" aria-label="统计加载中">
      <div v-for="n in 6" :key="n" class="dash-skeleton__panel" />
    </div>
    <section v-else class="dash-grid" aria-label="统计图表">
      <article
        v-for="panel in panels"
        :key="panel.key"
        class="dash-panel"
        :class="{ 'dash-panel--wide': panel.wide }"
      >
        <header class="dash-panel__head">
          <div>
            <h2>{{ panel.title }}</h2>
            <span>{{ panel.caption }}</span>
          </div>
          <ReButton
            v-if="PANEL_DRILL[panel.key]"
            layout="square"
            icon="View"
            :tip="PANEL_DRILL[panel.key].label"
            :aria-label="PANEL_DRILL[panel.key].label"
            @click="drillPanel(panel.key)"
          />
        </header>
        <div class="dash-panel__body">
          <ReEcharts v-if="panel.hasData" :option="panel.option" height="100%" />
          <div v-else class="dash-panel__empty">{{ EMPTY_TEXT[panel.key] || "暂无数据" }}</div>
        </div>
      </article>
    </section>
  </div>
</template>

<style scoped>
.pay-page--stats {
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dash-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: linear-gradient(135deg, var(--bg-container), var(--bg-fill));
}
.dash-title h1 { margin: 0; font-size: 20px; font-weight: 700; color: var(--text-primary); }
.dash-title p { margin: 4px 0 0; font-size: 12px; color: var(--text-tertiary); }
.dash-title p.dash-title__scope { font-size: 11px; }
.dash-head__meta { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--text-tertiary); white-space: nowrap; }
.dash-live { display: inline-flex; align-items: center; gap: 6px; }
.dash-live--off { color: var(--text-tertiary); }
.dash-live i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--pulse-online);
  animation: dash-live 2s ease-in-out infinite;
}
@keyframes dash-live { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .dash-live i { animation: none; } }
.dash-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.dash-kpi {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px 12px 16px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.dash-kpi::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: var(--brand-500);
  opacity: 0.85;
}
.dash-kpi--warn::before { background: var(--sev-p2-border); }
.dash-kpi__label { font-size: 12px; color: var(--text-tertiary); }
.dash-kpi__value { font-size: 22px; font-weight: 700; line-height: 1.25; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.dash-kpi__hint { font-size: 11px; color: var(--text-tertiary); }
/* KPI 首载骨架：与真实卡同盒，仅数值区占位 */
.dash-kpi--skeleton::before { opacity: 0.3; }
.dash-kpi__sk {
  display: block;
  height: 12px;
  border-radius: var(--radius-sm);
  background: linear-gradient(90deg, var(--bg-fill) 0%, var(--bg-container) 40%, var(--bg-fill) 80%);
  background-size: 220% 100%;
  animation: dash-sk-shimmer 1.3s var(--ease-out, ease-in-out) infinite;
}
.dash-kpi__sk--label { width: 42%; }
.dash-kpi__sk--value { width: 62%; height: 22px; margin-top: 6px; }
@keyframes dash-sk-shimmer {
  0% { background-position: 120% 0; }
  100% { background-position: -20% 0; }
}
@media (prefers-reduced-motion: reduce) { .dash-kpi__sk { animation: none; } }
.dash-error { flex: 1 1 auto; min-height: 260px; display: grid; place-items: center; }
.dash-skeleton { flex: 1 1 auto; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.dash-skeleton__panel {
  min-height: 240px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  animation: dash-pulse 1.4s ease-in-out infinite;
}
@keyframes dash-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
@media (prefers-reduced-motion: reduce) { .dash-skeleton__panel { animation: none; } }
.dash-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  align-content: start;
}
.dash-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 10px 12px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.dash-panel--wide { grid-column: span 2; }
.dash-panel__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.dash-panel__head h2 { margin: 0; font-size: 14px; font-weight: 600; color: var(--text-primary); }
.dash-panel__head h2::before {
  content: "";
  display: inline-block;
  width: 3px;
  height: 12px;
  margin-right: 7px;
  border-radius: 2px;
  background: var(--brand-500);
  vertical-align: -1px;
}
.dash-panel__head span { display: block; margin-top: 2px; font-size: 11px; color: var(--text-tertiary); }
.dash-panel__body { min-height: 220px; height: 220px; margin-top: 6px; }
.dash-panel--wide .dash-panel__body { height: 240px; }
.dash-panel__empty {
  height: 100%;
  display: grid;
  place-items: center;
  font-size: 12px;
  color: var(--text-tertiary);
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
}
@media (max-width: 1200px) {
  .dash-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dash-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dash-panel--wide { grid-column: span 2; }
}
@media (max-width: 780px) {
  .dash-kpis { grid-template-columns: minmax(0, 1fr); }
  .dash-grid { grid-template-columns: minmax(0, 1fr); }
  .dash-panel--wide { grid-column: span 1; }
  .dash-head { flex-direction: column; align-items: flex-start; }
}
</style>
