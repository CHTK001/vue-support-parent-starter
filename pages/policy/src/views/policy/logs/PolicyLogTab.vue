<script setup lang="ts">
/**
 * 日志管理（策略工作区第 9 个分区）
 *
 * <p>只订阅、不造数：各实现（访问名单 / 消息头 / 模块配置 / 命中统计）在动作成功或命中计数
 * 变化时经 {@code ./log/policyEvents} 推事件过来，这里按到达顺序铺成工作台日志，支持来源
 * 过滤、暂停（缓冲不丢）、清空与重新拉一次命中汇总。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import { policyHitCounts } from "../../../api/policyApi";
import { onPolicyLog, type PolicyLogEvent, type PolicyLogSource } from "../log/policyEvents";

const { t } = useI18n();

const events = ref<PolicyLogEvent[]>([]);
const paused = ref(false);
const pending = ref(0);
const filter = ref<string>("all");
const seeded = ref(false);
const listEl = ref<HTMLElement>();

const SOURCE_LABEL: Record<PolicyLogSource, string> = {
  access: t("policy.log.source.access"),
  header: t("policy.log.source.header"),
  center: t("policy.log.source.center"),
  hit: t("policy.log.source.hit"),
  system: t("policy.log.source.system"),
};

const filterOptions = computed(() => [
  { label: t("policy.log.filter.all"), value: "all" },
  { label: SOURCE_LABEL.access, value: "access" },
  { label: SOURCE_LABEL.header, value: "header" },
  { label: SOURCE_LABEL.center, value: "center" },
  { label: SOURCE_LABEL.hit, value: "hit" },
]);

const rows = computed(() =>
  filter.value === "all" ? events.value : events.value.filter((e) => e.source === filter.value),
);

function push(entry: PolicyLogEvent): void {
  if (paused.value) {
    pending.value += 1;
    events.value = [entry, ...events.value].slice(0, 300);
    return;
  }
  events.value = [entry, ...events.value].slice(0, 300);
  requestAnimationFrame(() => {
    if (listEl.value) listEl.value.scrollTop = 0;
  });
}

let off: (() => void) | null = null;

onMounted(async () => {
  off = onPolicyLog(push);
  // 首屏种子：后端 PolicyHitCollector 的真实累计计数（不是伪造的历史）
  const res = await policyHitCounts().catch(() => null);
  const counts = (res?.data ?? {}) as Record<string, number>;
  const seeds = Object.entries(counts)
    .filter(([, v]) => Number(v) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, 20)
    .map(([key, v], i) => ({
      id: -1 - i,
      at: new Date().toISOString(),
      source: "hit" as PolicyLogSource,
      event: t("policy.log.event.hitSnapshot"),
      detail: `${key} = ${v}`,
    }));
  events.value = seeds;
  seeded.value = true;
});

onBeforeUnmount(() => {
  off?.();
});

function togglePause(): void {
  paused.value = !paused.value;
  if (!paused.value) pending.value = 0;
}

function clearAll(): void {
  events.value = [];
  pending.value = 0;
}

async function reloadSeed(): Promise<void> {
  seeded.value = false;
  const res = await policyHitCounts().catch(() => null);
  const counts = (res?.data ?? {}) as Record<string, number>;
  const seeds = Object.entries(counts)
    .filter(([, v]) => Number(v) > 0)
    .slice(0, 20)
    .map(([key, v], i) => ({
      id: -1 - i,
      at: new Date().toISOString(),
      source: "hit" as PolicyLogSource,
      event: t("policy.log.event.hitSnapshot"),
      detail: `${key} = ${v}`,
    }));
  events.value = [...seeds, ...events.value].slice(0, 300);
  seeded.value = true;
}

const fmt = (iso: string): string => (iso || "").slice(11, 19);
</script>

<template>
  <section class="policy-view">
    <div class="policy-view__head">
      <div>
        <span class="policy-section__eyebrow">EVENT LOG</span>
        <h2>{{ t("policy.nav.logs.label") }}</h2>
        <p>{{ t("policy.log.desc") }}</p>
      </div>
      <div class="plog-actions">
        <ReSegmented v-model="filter" :options="filterOptions" />
        <ReButton layout="modern" icon="Refresh" @click="reloadSeed">{{ t("policy.log.reload") }}</ReButton>
        <ReButton layout="modern" :type="paused ? 'primary' : 'default'" icon="VideoPause" @click="togglePause">
          {{ paused ? t("policy.log.resume") : t("policy.log.pause") }}
        </ReButton>
        <ReButton layout="modern" type="danger" icon="Delete" @click="clearAll">{{ t("policy.log.clear") }}</ReButton>
      </div>
    </div>

    <div ref="listEl" class="plog-list" role="log" aria-live="polite">
      <p v-if="!rows.length" class="policy-table-empty">
        {{ seeded ? t("policy.log.empty") : t("policy.log.loading") }}
      </p>
      <div v-for="row in rows" :key="row.id" class="plog-row">
        <span class="plog-row__time">{{ fmt(row.at) }}</span>
        <ReTag effect="light" round size="small">{{ SOURCE_LABEL[row.source] }}</ReTag>
        <b class="plog-row__event">{{ row.event }}</b>
        <span class="plog-row__detail">{{ row.detail }}</span>
      </div>
    </div>

    <p v-if="paused" class="plog-paused">{{ t("policy.log.pausedHint", { count: pending }) }}</p>
  </section>
</template>

<style lang="scss">
@use "../../policyShared.scss";
</style>

<style scoped>
.plog-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.plog-list {
  flex: 1 1 auto;
  min-height: 240px;
  overflow: auto;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-container);
}

.plog-row {
  display: grid;
  grid-template-columns: 72px 88px minmax(96px, 160px) minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 12px;
  color: var(--text-secondary);
}

.plog-row:last-child { border-bottom: none; }

.plog-row__time {
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.plog-row__event { color: var(--text-primary); font-weight: 600; }

.plog-row__detail {
  min-width: 0;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.plog-paused {
  margin: 6px 0 0;
  color: var(--brand-500);
  font-size: 12px;
}
</style>
