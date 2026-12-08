<template>
  <div class="pay-page pay-page--stat-config">
    <div class="pay-card">
      <ReTable
        table-id="payment-stat-config"
        :data="rows"
        :columns="columns"
        :loading="loading"
        :toolbar="false"
        :search="false"
      >
        <template #enabled="{ row }">
          <ReTag :type="row.enabled ? 'success' : 'info'" size="small">
            {{ row.enabled ? "启用" : "停用" }}
          </ReTag>
        </template>
        <template #actions="{ row }">
          <ReButton layout="square" :icon="row.enabled ? 'Close' : 'Check'" :tip="row.enabled ? '停用' : '启用'" :aria-label="row.enabled ? '停用' : '启用'" @click="toggle(row)" />
        </template>
      </ReTable>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { ElMessage } from "element-plus";
import { fetchPaymentStatConfigs, savePaymentStatConfig, type PaymentStatConfigVO } from "../api/paymentApi";

const rows = ref<PaymentStatConfigVO[]>([]);
const loading = ref(false);
const columns = [
  { prop: "menuKey", label: "菜单键", minWidth: 180 },
  { prop: "menuLabel", label: "名称", minWidth: 180 },
  { prop: "windowType", label: "窗口", width: 120 },
  { prop: "intervalSeconds", label: "间隔(秒)", width: 110 },
  { prop: "enabled", label: "状态", width: 100, slot: "enabled" },
  { prop: "actions", label: "操作", width: 90, slot: "actions" },
];

async function load(): Promise<void> {
  loading.value = true;
  try { rows.value = await fetchPaymentStatConfigs(); } finally { loading.value = false; }
}

async function toggle(row: PaymentStatConfigVO): Promise<void> {
  try {
    await savePaymentStatConfig({
      menuKey: row.menuKey,
      metricKeys: row.metricKeys ?? [],
      windowType: row.windowType ?? "DAY",
      intervalSeconds: row.intervalSeconds ?? 60,
      enabled: !row.enabled,
    });
    ElMessage.success("统计配置已保存");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  }
}
onMounted(() => { void load(); });
</script>

<style scoped>
.pay-page--stat-config { height: 100%; min-height: 0; }
.pay-page--stat-config > .pay-card { display: flex; flex: 1 1 0; flex-direction: column; min-height: 0; }
</style>
