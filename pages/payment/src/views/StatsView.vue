<!-- 统计中心：订单 / 商品 / 退款 / 用户 / 钱包的趋势、分类、预测与雷达图（真实接口数据）。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ReSegmented from "@repo/ui/re-segmented";
import ChartGrid from "../components/ChartGrid.vue";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import {
  aggregateByDay, barLineOption, forecast, forecastOption, groupByName, lineOption, pieOption, radarOption,
} from "./chartOptions";
import {
  fetchOrderPage, fetchProductPage, fetchRefundPage, fetchTransactionPage, fetchWalletAccountPage,
  type OrderVO,
} from "../api/paymentApi";
import { displayName, NAME_PLACEHOLDERS } from "./payCommon";

const TABS: Array<{ label: string; value: string }> = [
  { label: "订单", value: "orders" },
  { label: "商品", value: "products" },
  { label: "退款", value: "refunds" },
  { label: "用户", value: "users" },
  { label: "钱包", value: "wallets" },
];
const tab = ref("orders");
const loading = ref(false);
const orders = ref<OrderVO[]>([]);
const products = ref<Array<Record<string, unknown>>>([]);
const refunds = ref<Array<Record<string, unknown>>>([]);
const transactions = ref<Array<Record<string, unknown>>>([]);
const wallets = ref<Array<Record<string, unknown>>>([]);

function num(value: unknown): number { const n = Number(value); return Number.isFinite(n) ? n : 0; }

async function load(): Promise<void> {
  loading.value = true;
  try {
    const [orderPage, productPage, refundPage, transactionPage, walletPage] = await Promise.all([
      fetchOrderPage({ page: 1, size: 200 }),
      fetchProductPage({ page: 1, size: 200 }),
      fetchRefundPage({ pageNum: 1, pageSize: 200 }),
      fetchTransactionPage({ pageNum: 1, pageSize: 200 }),
      fetchWalletAccountPage({ pageNum: 1, pageSize: 200 }),
    ]);
    orders.value = orderPage.data ?? [];
    products.value = (productPage.data ?? []) as unknown as Array<Record<string, unknown>>;
    refunds.value = (refundPage.data ?? []) as unknown as Array<Record<string, unknown>>;
    transactions.value = (transactionPage.data ?? []) as unknown as Array<Record<string, unknown>>;
    wallets.value = (walletPage.data ?? []) as unknown as Array<Record<string, unknown>>;
  } finally { loading.value = false; }
}

const charts = computed<Array<{ title: string; option: Record<string, unknown> }>>(() => {
  if (tab.value === "orders") {
    const trend = aggregateByDay(orders.value, (row) => row.payTime ?? row.createdAt, (row) => num(row.paidAmount ?? row.orderAmount));
    const byStatus = groupByName(orders.value, (row) => row.statusDesc ?? String(row.status ?? "未知"), () => 1);
    return [
      { title: "每日订单金额", option: lineOption(trend.dates, trend.values, "金额", "每日订单金额") },
      { title: "订单状态分布", option: pieOption(byStatus, "订单状态") },
      { title: "状态数量与金额", option: barLineOption(byStatus.map((i) => i.name), byStatus.map((i) => i.value), byStatus.map((i) => i.value), "订单状态") },
      { title: "金额预测", option: forecastOption(trend.dates, trend.values, forecast(trend.values), "订单金额预测") },
    ];
  }
  if (tab.value === "products") {
    const sales = groupByName(products.value, (row) => String(row.name ?? "未命名"), (row) => num(row.saleAmount));
    const trend = aggregateByDay(orders.value, (row) => row.payTime ?? row.createdAt, (row) => num(row.paidAmount));
    return [
      { title: "商品销售额占比", option: pieOption(sales, "商品销售额") },
      { title: "销售趋势", option: lineOption(trend.dates, trend.values, "销售额", "销售趋势") },
      { title: "销量排行", option: barLineOption(sales.slice(0, 8).map((i) => i.name), sales.slice(0, 8).map((i) => i.value), sales.slice(0, 8).map((i) => i.value), "商品销量") },
      { title: "商品画像", option: radarOption([
        { name: "售价", max: Math.max(...products.value.map((p) => num(p.unitPrice)), 1) },
        { name: "销量", max: Math.max(...products.value.map((p) => num(p.saleCount)), 1) },
        { name: "销售额", max: Math.max(...products.value.map((p) => num(p.saleAmount)), 1) },
        { name: "库存", max: Math.max(...products.value.map((p) => num(p.stockQuantity)), 1) },
      ], [num(products.value[0]?.unitPrice), num(products.value[0]?.saleCount), num(products.value[0]?.saleAmount), num(products.value[0]?.stockQuantity)], "商品画像") },
    ];
  }
  if (tab.value === "refunds") {
    const trend = aggregateByDay(refunds.value, (row) => String(row.refundTime ?? row.createdAt ?? ""), (row) => num(row.refundAmount));
    const byStatus = groupByName(refunds.value, (row) => String(row.statusDesc ?? row.status ?? "未知"), () => 1);
    return [
      { title: "退款金额趋势", option: lineOption(trend.dates, trend.values, "退款金额", "退款趋势") },
      { title: "退款状态比例", option: pieOption(byStatus, "退款状态") },
      { title: "退款原因分类", option: barLineOption(byStatus.map((i) => i.name), byStatus.map((i) => i.value), byStatus.map((i) => i.value), "退款状态") },
      { title: "退款预测", option: forecastOption(trend.dates, trend.values, forecast(trend.values), "退款预测") },
    ];
  }
  if (tab.value === "users") {
    const byUser = groupByName(orders.value, (row) => displayName(row.userName, NAME_PLACEHOLDERS.user), (row) => num(row.paidAmount ?? row.orderAmount));
    const trend = aggregateByDay(orders.value, (row) => row.payTime ?? row.createdAt, (row) => num(row.paidAmount));
    return [
      { title: "用户支付排行", option: pieOption(byUser.slice(0, 10), "用户支付金额") },
      { title: "支付趋势", option: lineOption(trend.dates, trend.values, "金额", "支付趋势") },
      { title: "用户笔数与金额", option: barLineOption(byUser.slice(0, 8).map((i) => i.name), byUser.slice(0, 8).map((i) => i.value), byUser.slice(0, 8).map((i) => i.value), "用户支付") },
      { title: "交易流水趋势", option: lineOption(aggregateByDay(transactions.value, (row) => String(row.createdAt ?? ""), (row) => num(row.amount)).dates, aggregateByDay(transactions.value, (row) => String(row.createdAt ?? ""), (row) => num(row.amount)).values, "流水", "流水趋势") },
    ];
  }
  const trend = aggregateByDay(transactions.value, (row) => String(row.createdAt ?? ""), (row) => num(row.amount));
  const byType = groupByName(transactions.value, (row) => String(row.transactionType ?? "其他"), (row) => num(row.amount));
  return [
    { title: "流水趋势", option: lineOption(trend.dates, trend.values, "金额", "钱包流水") },
    { title: "收支比例", option: pieOption(byType, "收支类型") },
    { title: "账户余额分布", option: barLineOption(wallets.value.slice(0, 10).map((w) => displayName(String(w.userName ?? ""), NAME_PLACEHOLDERS.user)), wallets.value.slice(0, 10).map((w) => num(w.balance)), wallets.value.slice(0, 10).map((w) => num(w.frozenBalance)), "钱包余额") },
    { title: "流水预测", option: forecastOption(trend.dates, trend.values, forecast(trend.values), "流水预测") },
  ];
});

usePaymentRealtimeRefresh(["orders", "orderStates", "refunds", "walletOrders", "stocks"], () => { void load(); });
onMounted(() => { void load(); });
</script>

<template>
  <div class="pay-page pay-page--stats">
    <div class="stats-toolbar">
      <ReSegmented :model-value="tab" :options="TABS" aria-label="统计分类" @change="(v: string | number | boolean) => tab = String(v)" />
      <span>数据来源：真实订单 / 商品 / 退款 / 流水 / 钱包接口</span>
    </div>
    <div v-if="loading" class="stats-loading">统计加载中…</div>
    <div v-else class="stats-body"><ChartGrid :charts="charts" /></div>
  </div>
</template>

<style scoped>
.pay-page--stats { height: 100%; min-height: 0; }
.stats-toolbar { display: flex; align-items: center; gap: 16px; font-size: 12px; color: var(--text-tertiary); }
.stats-body { flex: 1 1 0; min-height: 0; }
.stats-loading { font-size: 12px; color: var(--text-tertiary); padding: 16px; }
</style>
