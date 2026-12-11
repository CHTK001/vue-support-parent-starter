<script setup lang="ts">
/**
 * 内存条分区（SMBIOS 物理内存模块）。
 *
 * <p>后端 `memory-modules` 返回 `{ slot, capacity, memoryType, speedMhz, manufacturer, serial }`，
 * `capacity` 是字节。插槽为空说明该通道读不到 SMBIOS 信息，按缺失呈现而不是编造型号。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed } from "vue";
import ProfileSectionShell from "./ProfileSectionShell.vue";
import type { StripItem } from "./types";

interface Props {
  rows: Record<string, any>[];
  keyword?: string;
  loading?: boolean;
  error?: string;
}

const props = withDefaults(defineProps<Props>(), {
  keyword: "",
  loading: false,
  error: "",
});

const emit = defineEmits<{
  (e: "search", keyword: string): void;
  (e: "commit", keyword: string): void;
  (e: "refresh"): void;
}>();

interface MemRow {
  key: string;
  slot: string;
  capacityText: string;
  capacityBytes: number;
  type: string;
  speed: string;
  vendor: string;
  serial: string;
}

/** 字节 → GB（保留一位小数） */
function fmtCapacity(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  return `${Math.round((bytes / 1024 / 1024 / 1024) * 10) / 10} GB`;
}

const items = computed<MemRow[]>(() => {
  const kw = String(props.keyword || "").trim().toLowerCase();
  return (props.rows || [])
    .map((r, i) => {
      const bytes = Number(r.capacity ?? r.sizeBytes ?? 0);
      const type = String(r.memoryType ?? r.type ?? "").trim();
      const speed = Number(r.speedMhz ?? r.speed ?? 0);
      return {
        key: String(r.slot ?? i) + "#" + i,
        slot: String(r.slot ?? "未命名插槽").trim() || "未命名插槽",
        capacityText: fmtCapacity(bytes),
        capacityBytes: Number.isFinite(bytes) ? bytes : 0,
        type: type || "类型未提供",
        speed: speed > 0 ? `${speed} MT/s` : "频率未提供",
        vendor: String(r.manufacturer ?? r.vendor ?? "").trim() || "厂商未提供",
        serial: String(r.serial ?? "").trim() || "—",
      };
    })
    .filter(r => !kw || `${r.slot} ${r.type} ${r.vendor} ${r.serial}`.toLowerCase().includes(kw));
});

const totalBytes = computed(() => items.value.reduce((sum, r) => sum + r.capacityBytes, 0));

const strip = computed<StripItem[]>(() => [
  { label: "插槽", value: `${items.value.length} 条` },
  { label: "总容量", value: fmtCapacity(totalBytes.value) },
  {
    label: "规格",
    value: items.value[0]?.type ?? "—",
    sub: items.value[0] && items.value[0].speed !== "频率未提供" ? items.value[0].speed : undefined,
  },
]);
</script>

<template>
  <ProfileSectionShell
    :strip="strip"
    :keyword="keyword"
    :loading="loading"
    :error="error"
    :has-rows="items.length > 0"
    :total="items.length"
    unit="条"
    keyword-placeholder="插槽 / 厂商 / 序列号"
    empty-text="该主机的采集通道没有回传 SMBIOS 内存模块信息"
    @search="emit('search', $event)"
    @commit="emit('commit', $event)"
    @refresh="emit('refresh')"
  >
    <div class="mm-table" role="table" aria-label="物理内存模块">
      <div class="mm-row mm-row--head" role="row">
        <span role="columnheader">插槽</span>
        <span role="columnheader">容量</span>
        <span role="columnheader">类型</span>
        <span role="columnheader">速率</span>
        <span role="columnheader">厂商</span>
        <span role="columnheader">序列号</span>
      </div>
      <div v-for="r in items" :key="r.key" class="mm-row" role="row">
        <span class="mm-slot pf-mono" role="cell" :title="r.slot">{{ r.slot }}</span>
        <b class="mm-cap pf-mono" role="cell">{{ r.capacityText }}</b>
        <span role="cell">{{ r.type }}</span>
        <span class="pf-mono" role="cell">{{ r.speed }}</span>
        <span role="cell">{{ r.vendor }}</span>
        <span class="pf-mono mm-serial" role="cell" :title="r.serial">{{ r.serial }}</span>
      </div>
    </div>
  </ProfileSectionShell>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.mm-table {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--bg-container);
}
.mm-row {
  display: grid;
  grid-template-columns: minmax(120px, 1.1fr) 90px 90px 110px minmax(90px, 0.9fr) minmax(90px, 0.8fr);
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-top: 1px solid var(--border-subtle);
  font-size: var(--font-size-small);
  color: var(--text-secondary);
}
.mm-row:first-child {
  border-top: 0;
}
.mm-row--head {
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  font-weight: 600;
}
.mm-row:not(.mm-row--head):hover {
  background: var(--bg-hover);
}
.mm-slot {
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-cap {
  color: var(--text-primary);
  font-weight: 650;
}
.mm-serial {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (max-width: 720px) {
  .mm-row {
    grid-template-columns: 1fr 1fr;
    row-gap: var(--space-1);
  }
  .mm-row--head { display: none; }
}
</style>
