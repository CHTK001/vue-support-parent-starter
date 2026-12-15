<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import PaymentSummary from "./PaymentSummary.vue";
import { fetchPaymentStatSummary, type PaymentStatMetric } from "../api/paymentApi";
import { fmtTime } from "../views/payCommon";
import { STAT_MENU_MODULES, usePaymentRealtime, usePaymentRealtimeConnected } from "../composables/usePaymentRealtime";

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
  /** 展示形态：cards=统计卡（默认） / band=商品页同款内联统计带 */
  variant?: "cards" | "band";
  /** band 形态的标题（默认取 scope） */
  title?: string;
}>(), { fallbackItems: () => [], scope: "统计概览", loading: false, variant: "cards", title: "" });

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

const realtimeConnected = usePaymentRealtimeConnected();
/** 连接状态文案：与统计中心同一口径，未连接显式降级为快照 */
const realtimeText = computed(() =>
  realtimeConnected.value
    ? `实时已连接${computedAt.value ? ` · 更新于 ${fmtTime(computedAt.value)}` : ""}`
    : `实时未连接，显示当前快照${computedAt.value ? ` · 更新于 ${fmtTime(computedAt.value)}` : ""}`,
);

onMounted(() => { void reload(); });
usePaymentRealtime((changed) => {
  const modules = STAT_MENU_MODULES[props.menu];
  if (modules && modules.some((module) => changed.has(module))) void reload();
});
defineExpose({ reload });
</script>

<template>
  <!-- band 形态：与商品页 .prod-stats 同款内联统计带 -->
  <section
    v-if="variant === 'band'"
    class="pay-band-stats"
    :class="{ 'is-loading': busy }"
    :aria-busy="busy"
    :aria-label="usingStat ? '后台统计口径' : scope"
  >
    <header class="pay-band-stats__head">
      <h2>{{ title || scope }}</h2>
      <span class="pay-band-stats__scope">{{ usingStat ? '后台统计口径' : scope }} · {{ realtimeText }}</span>
    </header>
    <div v-if="items.length" class="pay-band-stats__row">
      <span v-for="item in items" :key="item.label" class="pay-band-stats__item" :class="item.tone ? `is-${item.tone}` : ''">
        {{ item.label }}
        <b class="num">{{ busy ? '—' : (item.value ?? '—') }}{{ busy || !item.unit ? '' : item.unit }}</b>
      </span>
    </div>
    <div v-else class="pay-band-stats__empty">尚未成功加载统计</div>
  </section>
  <PaymentSummary v-else :loading="busy" :items="items" :scope="`${usingStat ? '后台统计口径' : scope} · ${realtimeText}`" />
</template>

<style scoped>
/* 内联统计带：与商品页 .prod-stats 同盒形（同 padding / 圆角 / 描边 / 字级） */
.pay-band-stats {
  flex: 0 0 auto;
  padding: 10px 14px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
.pay-band-stats__head {
  display: flex;
  gap: 12px;
  align-items: baseline;
  margin-bottom: 6px;
}
.pay-band-stats__head h2 { margin: 0; font-size: 15px; font-weight: 600; color: var(--text-primary); }
.pay-band-stats__scope,
.pay-band-stats__empty { font-size: 12px; color: var(--text-tertiary); }
.pay-band-stats__row { display: flex; gap: 18px; flex-wrap: wrap; font-size: 12px; color: var(--text-secondary); }
.pay-band-stats__item b { margin-left: 4px; color: var(--text-primary); }
.pay-band-stats__item.is-brand b,
.pay-band-stats__item.is-primary b { color: var(--brand-500); }
.pay-band-stats__item.is-success b { color: var(--status-success); }
.pay-band-stats__item.is-warning b { color: var(--el-color-warning); }
.pay-band-stats__item.is-danger b { color: var(--sev-p0-text); }
.pay-band-stats.is-loading { opacity: 0.85; }
</style>
