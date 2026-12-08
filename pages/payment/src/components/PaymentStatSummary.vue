<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import PaymentSummary from "./PaymentSummary.vue";
import { fetchPaymentStatSummary, type PaymentStatMetric } from "../api/paymentApi";
import { fmtTime } from "../views/payCommon";
import { STAT_MENU_MODULES, usePaymentRealtime } from "../composables/usePaymentRealtime";

interface SummaryItem {
  label: string;
  value: string | number | null;
  unit?: string;
  tone?: string;
}

const props = withDefaults(defineProps<{
  menu: string;
  fallbackItems?: ReadonlyArray<SummaryItem>;
  scope?: string;
  loading?: boolean;
}>(), { fallbackItems: () => [], scope: "统计概览", loading: false });

const stats = ref<SummaryItem[] | null>(null);
const computedAt = ref<string | null>(null);
const statLoading = ref(false);

function toItems(raw: PaymentStatMetric[] | null | undefined): SummaryItem[] {
  return (raw ?? [])
    .filter((metric) => !!metric && typeof metric.label === "string" && metric.label.trim() !== "")
    .map((metric) => ({ label: metric.label, value: metric.value ?? null, unit: metric.unit ?? undefined, tone: metric.tone ?? undefined }));
}

const usingStat = computed(() => (stats.value?.length ?? 0) > 0);
const items = computed<ReadonlyArray<SummaryItem>>(() => usingStat.value ? (stats.value as SummaryItem[]) : props.fallbackItems);
const busy = computed(() => statLoading.value || (!usingStat.value && props.loading));

async function reload(): Promise<void> {
  if (!props.menu) return;
  statLoading.value = true;
  try {
    const summary = await fetchPaymentStatSummary(props.menu);
    const next = toItems(summary?.metrics);
    stats.value = next.length ? next : null;
    computedAt.value = summary?.computedAt ?? null;
  } catch {
    stats.value = null;
    computedAt.value = null;
  } finally {
    statLoading.value = false;
  }
}

onMounted(() => { void reload(); });
usePaymentRealtime((changed) => {
  const modules = STAT_MENU_MODULES[props.menu];
  if (modules && modules.some((module) => changed.has(module))) void reload();
});
defineExpose({ reload });
</script>

<template>
  <PaymentSummary :loading="busy" :items="items" :scope="usingStat ? '后台统计口径' : scope" />
</template>
