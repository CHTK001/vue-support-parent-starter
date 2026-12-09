<!-- 统计中心：整屏指挥大屏，全部指标与图表来自真实接口数据，无 mock。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReEcharts from "@repo/ui/re-echarts";
import ReErrorState from "@repo/ui/re-error-state";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import {
  aggregateByDay, barOption, forecast, forecastOption, groupByName, lineOption, pieOption, radarOption, topNWithOther,
} from "./chartOptions";
import {
  fetchOrderPage, fetchProductPage, fetchRefundPage, fetchTransactionPage, fetchWalletAccountPage,
  type OrderVO,
} from "../api/paymentApi";
import { displayName, NAME_PLACEHOLDERS } from "./payCommon";

interface Panel {
  key: string;
  title: string;
  caption: string;
  wide?: boolean;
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
function stripTitle(option: Record<string, unknown>): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...option };
  delete rest.title;
  return rest;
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
  const paidOrders = list.filter((row) => num(row.paidAmount) > 0 || num(row.orderAmount) > 0);
  const paidCount = paidOrders.length;
  const productSales = products.value.reduce((sum, row) => sum + num(row.saleAmount), 0);
  const walletBalance = wallets.value.reduce((sum, row) => sum + num(row.balance), 0);
  return {
    orderCount: list.length,
    orderTotal,
    paidTotal,
    refundTotal,
    successRate: list.length ? paidCount / list.length : 0,
    averageOrder: paidCount ? paidTotal / paidCount : 0,
    productSales,
    walletBalance,
    refundCount: refunds.value.length,
  };
});

const kpis = computed(() => [
  { label: "订单数", value: String(metrics.value.orderCount), hint: "数据窗口内订单" },
  { label: "订单总额", value: money(metrics.value.orderTotal), hint: "订单金额合计" },
  { label: "已付金额", value: money(metrics.value.paidTotal), hint: "实收合计" },
  { label: "支付成功率", value: rate(metrics.value.successRate), hint: "已付订单 / 全部订单" },
  { label: "客单价", value: money(metrics.value.averageOrder), hint: "已付金额 / 已付订单" },
  { label: "退款金额", value: money(metrics.value.refundTotal), hint: `${metrics.value.refundCount} 笔退款` },
  { label: "商品销售额", value: money(metrics.value.productSales), hint: "按商品售卖统计" },
  {
    label: "钱包余额",
    value: walletUnavailable.value ? "—" : money(metrics.value.walletBalance),
    hint: walletUnavailable.value ? "钱包账户接口未开放" : "账户余额合计",
  },
]);

const panels = computed<Panel[]>(() => {
  const orderTrend = aggregateByDay(orders.value, (row) => row.payTime ?? row.createdAt, (row) => num(row.paidAmount ?? row.orderAmount));
  const refundTrend = aggregateByDay(refunds.value, (row) => String(row.refundTime ?? row.createdAt ?? ""), (row) => num(row.refundAmount));
  const flowTrend = aggregateByDay(transactions.value, (row) => String(row.createdAt ?? ""), (row) => num(row.amount));
  const byStatus = groupByName(orders.value, (row) => row.statusDesc ?? String(row.status ?? "未知"), () => 1);
  const byProduct = groupByName(products.value, (row) => String(row.name ?? "未命名"), (row) => num(row.saleAmount));
  const byUser = groupByName(orders.value, (row) => displayName(row.userName, NAME_PLACEHOLDERS.user), (row) => num(row.paidAmount ?? row.orderAmount));
  const topProducts = byProduct.slice(0, 8);
  const topUsers = byUser.slice(0, 8);
  return [
    { key: "order-trend", title: "每日订单金额趋势", caption: "按支付/创建日期聚合", wide: true, option: stripTitle(lineOption(orderTrend.dates, orderTrend.values, "金额", "每日订单金额")) },
    { key: "status", title: "订单状态分布", caption: "状态机实时分布", option: stripTitle(pieOption(topNWithOther(byStatus), "订单状态")) },
    { key: "refund", title: "退款金额趋势", caption: "按退款时间聚合", option: stripTitle(lineOption(refundTrend.dates, refundTrend.values, "退款金额", "退款趋势")) },
    { key: "product-sales", title: "商品销售额 Top 8", caption: "按商品售卖金额", option: stripTitle(barOption(topProducts.map((i) => i.name), topProducts.map((i) => i.value), "商品销售额")) },
    { key: "forecast", title: "订单金额预测", caption: "移动平均窗口 3 · 未来 7 天", option: stripTitle(forecastOption(orderTrend.dates, orderTrend.values, forecast(orderTrend.values), "金额预测")) },
    { key: "wallet-flow", title: "钱包流水趋势", caption: "按流水创建时间聚合", option: stripTitle(lineOption(flowTrend.dates, flowTrend.values, "流水", "钱包流水")) },
    { key: "user-rank", title: "用户支付排行 Top 8", caption: "按用户支付金额", option: stripTitle(pieOption(topNWithOther(topUsers, 8), "用户支付")) },
    {
      key: "product-radar", title: "商品经营画像", caption: "售价 / 销量 / 销售额 / 库存 / 折扣",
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

usePaymentRealtimeRefresh(["orders", "orderStates", "refunds", "walletOrders", "stocks"], () => { if (bootstrapped.value) void load(); });
onMounted(() => { void load(); });
</script>

<template>
  <div class="pay-page pay-page--stats">
    <header class="dash-head">
      <div class="dash-title">
        <h1>支付统计中心</h1>
        <p>订单 / 商品 / 退款 / 流水 / 钱包 · 真实接口数据 · 实时刷新</p>
      </div>
      <div class="dash-head__meta">
        <span v-if="degraded.length">部分数据源不可用：{{ degraded.join("、") }}</span>
        <span v-else-if="updatedAt">更新于 {{ updatedAt }}</span>
        <ReButton :loading="loading" icon="RefreshRight" tip="刷新统计" aria-label="刷新统计" @click="load">刷新</ReButton>
      </div>
    </header>

    <section class="dash-kpis" aria-label="核心指标">
      <article v-for="item in kpis" :key="item.label" class="dash-kpi">
        <span class="dash-kpi__label">{{ item.label }}</span>
        <b class="dash-kpi__value">{{ item.value }}</b>
        <span class="dash-kpi__hint">{{ item.hint }}</span>
      </article>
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
        </header>
        <div class="dash-panel__body">
          <ReEcharts :option="panel.option" height="100%" />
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
.dash-head__meta { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--text-tertiary); white-space: nowrap; }
.dash-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.dash-kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.dash-kpi__label { font-size: 12px; color: var(--text-tertiary); }
.dash-kpi__value { font-size: 20px; font-weight: 700; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.dash-kpi__hint { font-size: 11px; color: var(--text-tertiary); }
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
.dash-panel__head span { display: block; margin-top: 2px; font-size: 11px; color: var(--text-tertiary); }
.dash-panel__body { min-height: 220px; height: 220px; margin-top: 6px; }
.dash-panel--wide .dash-panel__body { height: 240px; }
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
