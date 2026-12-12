<template>
  <div class="pay-page pay-page--stat-config">
    <div class="pay-card">
      <PayTableState :bootstrapped="ready" :error="loadError" @retry="load">
      <ReTable
        table-id="payment-stat-config"
        :data="viewRows"
        :columns="columns"
        :loading="loading"
        :toolbar="false"
        :search="false"
      >
        <template #metrics="{ row }">{{ row.metricCount }}</template>
        <template #enabled="{ row }">
          <ReTag :type="row.enabled ? 'success' : 'info'" size="small">
            {{ row.enabled ? "启用" : "停用" }}
          </ReTag>
        </template>
        <template #actions="{ row }">
          <ReButton layout="square" :type="row.enabled ? 'warning' : 'success'" :icon="row.enabled ? 'SwitchButton' : 'CircleCheck'" :tip="row.enabled ? '停用' : '启用'" :aria-label="row.enabled ? '停用' : '启用'" :loading="busyKey === row.menuKey" :disabled="busyKey !== null" @click="toggle(row)" />
        </template>
      </ReTable>
      </PayTableState>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { ElMessage } from "element-plus";
import PayTableState from "../components/PayTableState.vue";
import { fetchPaymentStatConfigs, savePaymentStatConfig, type PaymentStatConfigVO } from "../api/paymentApi";

const rows = ref<PaymentStatConfigVO[]>([]);
/** 正在启停的菜单键：同一时刻只允许一行保存请求在途。 */
const busyKey = ref<string | null>(null);
const loading = ref(false);
/** 首载完成标志（含失败），用于骨架屏与错误态 */
const ready = ref(false);
const loadError = ref("");

/** 菜单键 → 中文名（后端配置只回菜单键，页面按名称展示，未命中回落键本身）。 */
const MENU_LABELS: Record<string, string> = {
  coupons: "用户优惠券",
  merchant: "商户配置",
  "payment-orders": "支付订单",
  products: "商品管理",
  "profit-sharing": "分账管理",
  reconciliation: "渠道对账",
  refunds: "退款管理",
  transactions: "交易流水",
  "wallet-accounts": "钱包管理",
  "wallet-logs": "钱包流水",
  "wallet-orders": "钱包订单",
  withdrawals: "提现审核",
};
const WINDOW_LABELS: Record<string, string> = {
  TODAY: "今日",
  YESTERDAY: "昨日",
  WEEK: "近 7 天",
  MONTH: "近 30 天",
  ALL: "全部",
};

/** 展示行：补中文名、窗口文案与指标数，界面不直接暴露内部键。 */
const viewRows = computed(() => rows.value.map((row) => ({
  ...row,
  label: row.menuLabel || MENU_LABELS[row.menuKey] || row.menuKey,
  windowLabel: WINDOW_LABELS[String(row.windowType ?? "")] || row.windowType || "—",
  metricCount: row.metricKeys?.length ?? 0,
})));

const columns = [
  { prop: "label", label: "菜单", minWidth: 160 },
  { prop: "windowLabel", label: "窗口", width: 110 },
  { prop: "intervalSeconds", label: "间隔(秒)", width: 110 },
  { prop: "metricCount", label: "指标数", width: 100, slot: "metrics" },
  { prop: "enabled", label: "状态", width: 100, slot: "enabled" },
  { prop: "actions", label: "操作", width: 90, slot: "actions" },
];

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    rows.value = await fetchPaymentStatConfigs();
  } catch (error) {
    rows.value = [];
    loadError.value = error instanceof Error ? error.message : "统计配置加载失败";
  } finally {
    loading.value = false;
    ready.value = true;
  }
}

async function toggle(row: PaymentStatConfigVO): Promise<void> {
  if (busyKey.value !== null) return;
  busyKey.value = row.menuKey;
  try {
    await savePaymentStatConfig({
      menuKey: row.menuKey,
      metricKeys: row.metricKeys ?? [],
      windowType: row.windowType ?? "DAY",
      intervalSeconds: row.intervalSeconds ?? 60,
      enabled: !row.enabled,
    });
    await load();
    ElMessage.success("统计配置已保存");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  } finally {
    busyKey.value = null;
  }
}
onMounted(() => { void load(); });
</script>

<style scoped>
.pay-page--stat-config { height: 100%; min-height: 0; }
.pay-page--stat-config > .pay-card { display: flex; flex: 1 1 0; flex-direction: column; min-height: 0; }
</style>
