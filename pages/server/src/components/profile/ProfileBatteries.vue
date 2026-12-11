<script setup lang="ts">
/**
 * 电池分区（笔记本 / UPS）。
 *
 * <p>后端 `batteries` 返回 `{ name, percentage, state }`，`percentage` 为 0-100 整数，
 * `state` 是 charging / discharging / full 之类的英文枚举。没有电池的台机会回空数组，
 * 此处按「无电池」空态呈现，不伪造一台。</p>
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

interface BatteryRow {
  key: string;
  name: string;
  pct: number | null;
  state: string;
  stateText: string;
}

const STATE_TEXT: Record<string, string> = {
  charging: "充电中",
  discharging: "放电中",
  full: "已充满",
  empty: "已耗尽",
  unknown: "状态未知",
};

const items = computed<BatteryRow[]>(() => {
  const kw = String(props.keyword || "").trim().toLowerCase();
  return (props.rows || [])
    .map((r, i) => {
      const raw = Number(r.percentage ?? r.percent ?? r.level);
      const state = String(r.state ?? r.status ?? "unknown").toLowerCase();
      return {
        key: String(r.name ?? i) + "#" + i,
        name: String(r.name ?? "电池").trim() || "电池",
        pct: Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : null,
        state,
        stateText: STATE_TEXT[state] ?? String(r.state ?? "状态未知"),
      };
    })
    .filter(r => !kw || `${r.name} ${r.stateText}`.toLowerCase().includes(kw));
});

const avg = computed(() => {
  const list = items.value.filter(r => r.pct != null).map(r => Number(r.pct));
  if (!list.length) return "—";
  return `${Math.round(list.reduce((a, b) => a + b, 0) / list.length)}%`;
});

const strip = computed<StripItem[]>(() => [
  { label: "电池", value: `${items.value.length} 块` },
  { label: "平均电量", value: avg.value },
  {
    label: "状态",
    value: items.value.length ? [...new Set(items.value.map(r => r.stateText))].join(" / ") : "—",
  },
]);

function toneOf(r: BatteryRow): "warn" | "danger" | "ok" {
  if (r.pct == null) return "ok";
  if (r.pct <= 10) return "danger";
  if (r.pct <= 25) return "warn";
  return "ok";
}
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
    keyword-placeholder="电池名称 / 状态"
    empty-text="该主机没有接通电池（台式机或未安装 UPS 属正常）"
    @search="emit('search', $event)"
    @commit="emit('commit', $event)"
    @refresh="emit('refresh')"
  >
    <div class="bat-grid">
      <article v-for="r in items" :key="r.key" class="bat-card" :class="`t-${toneOf(r)}`">
        <header class="bat-card__head">
          <ReIcon name="Odometer" :size="16" />
          <strong :title="r.name">{{ r.name }}</strong>
          <span class="bat-card__state">{{ r.stateText }}</span>
        </header>
        <div class="bat-card__body">
          <span class="bat-card__pct pf-mono">{{ r.pct == null ? "—" : r.pct + "%" }}</span>
          <div class="bat-card__bar" role="progressbar" :aria-valuenow="r.pct ?? 0" aria-valuemin="0" aria-valuemax="100" :aria-label="r.name + ' 电量'">
            <i :style="{ width: (r.pct ?? 0) + '%' }" />
          </div>
        </div>
      </article>
    </div>
  </ProfileSectionShell>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.bat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--space-2);
}
.bat-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  min-width: 0;
}
.bat-card__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--font-size-small);
  min-width: 0;
}
.bat-card__head strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
}
.bat-card__state {
  margin-left: auto;
  flex: none;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.bat-card__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.bat-card__pct {
  font-size: var(--font-size-title);
  font-weight: 650;
  color: var(--text-primary);
}
.bat-card__bar {
  height: 6px;
  border-radius: 3px;
  background: var(--bg-fill);
  overflow: hidden;
}
.bat-card__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--brand-500);
  transition: width var(--ease-out) 0.2s;
}
.bat-card.t-warn .bat-card__bar i { background: var(--sev-p2-text); }
.bat-card.t-warn .bat-card__pct { color: var(--sev-p2-text); }
.bat-card.t-danger .bat-card__bar i { background: var(--sev-p1-text); }
.bat-card.t-danger .bat-card__pct { color: var(--sev-p1-text); }
@media (prefers-reduced-motion: reduce) {
  .bat-card__bar i { transition: none; }
}
</style>
