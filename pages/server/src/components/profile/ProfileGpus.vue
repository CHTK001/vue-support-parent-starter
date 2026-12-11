<script setup lang="ts">
/**
 * GPU 分区（显示适配器）。
 *
 * <p>后端 `gpus` 走 `EnumDisplayDevicesW` 枚举；在没有显示适配器、或远程会话拿不到
 * 设备上下文时会回 `success=false`（例如「EnumDisplayDevicesW 未枚举到显示适配器」）。
 * 这种能力缺口由外壳按真实原因呈现，**不在这里补一行假显卡**。</p>
 *
 * <p>行字段按后端实际可能给出的键取值：`name / vendor / driverVersion / memoryBytes /
 * utilization / temperature`，缺哪个显示「通道未提供该字段」。</p>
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

interface GpuRow {
  key: string;
  name: string;
  vendor: string;
  driver: string;
  memory: string;
  util: number | null;
  temp: number | null;
}

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "通道未提供";
  if (bytes >= 1024 ** 3) return `${Math.round((bytes / 1024 ** 3) * 10) / 10} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

const items = computed<GpuRow[]>(() => {
  const kw = String(props.keyword || "").trim().toLowerCase();
  return (props.rows || [])
    .map((r, i) => {
      const mem = Number(r.memoryBytes ?? r.memory ?? r.vramBytes ?? 0);
      const util = Number(r.utilization ?? r.usage ?? r.gpuPercent);
      const temp = Number(r.temperature ?? r.tempC);
      return {
        key: String(r.name ?? i) + "#" + i,
        name: String(r.name ?? r.model ?? "未命名显示适配器").trim(),
        vendor: String(r.vendor ?? r.manufacturer ?? "").trim() || "通道未提供",
        driver: String(r.driverVersion ?? r.driver ?? "").trim() || "通道未提供",
        memory: fmtBytes(mem),
        util: Number.isFinite(util) ? Math.max(0, Math.min(100, util)) : null,
        temp: Number.isFinite(temp) ? temp : null,
      };
    })
    .filter(r => !kw || `${r.name} ${r.vendor} ${r.driver}`.toLowerCase().includes(kw));
});

const strip = computed<StripItem[]>(() => [
  { label: "显示适配器", value: `${items.value.length} 块` },
  { label: "型号", value: items.value[0]?.name ?? "—" },
  {
    label: "显存",
    value: items.value[0]?.memory ?? "—",
    sub: items.value[0]?.driver && items.value[0].driver !== "通道未提供" ? `驱动 ${items.value[0].driver}` : undefined,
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
    unit="块"
    keyword-placeholder="型号 / 厂商 / 驱动"
    empty-text="该主机没有回传显示适配器信息"
    @search="emit('search', $event)"
    @commit="emit('commit', $event)"
    @refresh="emit('refresh')"
  >
    <div class="gpu-list">
      <article v-for="r in items" :key="r.key" class="gpu-card">
        <header class="gpu-card__head">
          <ReIcon name="Monitor" :size="16" />
          <strong :title="r.name">{{ r.name }}</strong>
          <span class="gpu-card__vendor">{{ r.vendor }}</span>
        </header>
        <dl class="gpu-card__meta">
          <div><dt>显存</dt><dd class="pf-mono">{{ r.memory }}</dd></div>
          <div><dt>驱动</dt><dd class="pf-mono">{{ r.driver }}</dd></div>
          <div>
            <dt>占用</dt>
            <dd class="pf-mono">{{ r.util == null ? "通道未提供" : r.util + "%" }}</dd>
          </div>
          <div>
            <dt>温度</dt>
            <dd class="pf-mono">{{ r.temp == null ? "通道未提供" : Math.round(r.temp) + " ℃" }}</dd>
          </div>
        </dl>
      </article>
    </div>
  </ProfileSectionShell>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.gpu-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.gpu-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.gpu-card__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--font-size-small);
  min-width: 0;
}
.gpu-card__head strong {
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gpu-card__vendor {
  margin-left: auto;
  flex: none;
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.gpu-card__meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: var(--space-2);
  margin: 0;
}
.gpu-card__meta > div {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  min-width: 0;
}
.gpu-card__meta dt {
  font-size: 10.5px;
  color: var(--text-tertiary);
}
.gpu-card__meta dd {
  margin: 0;
  font-size: var(--font-size-small);
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
