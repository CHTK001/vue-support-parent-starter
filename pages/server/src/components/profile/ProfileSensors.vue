<script setup lang="ts">
/**
 * 传感器分区（温度 / 风扇 / 电压 / 电流 / 功耗）。
 *
 * <p>数据来自主机画像的 `sensors` 端点，行字段为 `{ name, kind, value, unit }`。
 * 采集端读不到某些总线时该行不会出现——这里只渲染真实回传的行，并在顶部聚合条
 * 说明数量与最高温度，不补假数据。</p>
 *
 * <p>温度行按阈值着色（≥85℃ 预警、≥95℃ 危险），阈值只用于着色，不改变数值。</p>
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

/** 行规范化：只认后端真给的字段 */
interface SensorRow {
  key: string;
  name: string;
  kind: string;
  value: number | null;
  unit: string;
}

const items = computed<SensorRow[]>(() => {
  const kw = String(props.keyword || "").trim().toLowerCase();
  return (props.rows || [])
    .map((r, i) => {
      const value = Number(r.value);
      return {
        key: String(r.name ?? i) + "#" + i,
        name: String(r.name ?? r.sensor ?? "未命名传感器"),
        kind: String(r.kind ?? r.type ?? "other").toLowerCase(),
        value: Number.isFinite(value) ? value : null,
        unit: String(r.unit ?? ""),
      };
    })
    .filter(r => !kw || `${r.name} ${r.kind}`.toLowerCase().includes(kw));
});

/** kind → 中文名与图标、单位换算 */
const KIND_META: Record<string, { label: string; icon: string }> = {
  temperature: { label: "温度", icon: "Sunny" },
  fan: { label: "风扇", icon: "WindPower" },
  voltage: { label: "电压", icon: "Lightning" },
  current: { label: "电流", icon: "Odometer" },
  power: { label: "功耗", icon: "Odometer" },
  load: { label: "负载", icon: "Odometer" },
  other: { label: "其它", icon: "Aim" },
};
function metaOf(kind: string): { label: string; icon: string } {
  return KIND_META[kind] ?? KIND_META.other;
}

/** 按类型分组，保持后端顺序 */
const groups = computed<Array<{ kind: string; label: string; icon: string; rows: SensorRow[] }>>(() => {
  const map = new Map<string, SensorRow[]>();
  for (const r of items.value) {
    const list = map.get(r.kind);
    if (list) list.push(r);
    else map.set(r.kind, [r]);
  }
  return [...map.entries()].map(([kind, rows]) => ({ kind, ...metaOf(kind), rows }));
});

const temps = computed(() => items.value.filter(r => r.kind === "temperature" && r.value != null));

const strip = computed<StripItem[]>(() => {
  const out: StripItem[] = [{ label: "传感器", value: `${items.value.length} 项` }];
  if (temps.value.length) {
    const max = temps.value.reduce((a, b) => (Number(b.value) > Number(a.value) ? b : a));
    const peak = Number(max.value);
    out.push({
      label: "最高温度",
      value: `${Math.round(peak * 10) / 10} ℃`,
      sub: max.name.split("\\").pop(),
      tone: peak >= 95 ? "bad" : peak >= 85 ? "warn" : "ok",
    });
  }
  out.push({ label: "类型", value: `${groups.value.length} 类`, sub: groups.value.map(g => g.label).join(" / ") });
  return out;
});

/** 温度色阶：只对温度行生效 */
function toneOf(r: SensorRow): "" | "warn" | "danger" {
  if (r.kind !== "temperature" || r.value == null) return "";
  return r.value >= 95 ? "danger" : r.value >= 85 ? "warn" : "";
}

/** 条形宽度：温度按 0-100℃，风扇按 0-3000rpm，其它按分组最大值归一 */
function barWidth(r: SensorRow): string {
  const v = Number(r.value);
  if (!Number.isFinite(v)) return "0%";
  let max = 100;
  if (r.kind === "fan") max = 3000;
  else if (r.kind === "voltage") max = 24;
  else if (r.kind === "current") max = 100;
  else if (r.kind === "power") max = 300;
  else if (r.kind !== "temperature") {
    const peers = items.value.filter(x => x.kind === r.kind && x.value != null).map(x => Number(x.value));
    max = Math.max(...peers, 1);
  }
  return `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
}

function fmtValue(r: SensorRow): string {
  if (r.value == null) return "—";
  const v = r.value;
  const text = Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
  return `${text}${r.unit ? " " + r.unit : ""}`;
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
    unit="项"
    keyword-placeholder="传感器名称 / 类型"
    empty-text="该主机的采集通道没有回传传感器数据"
    @search="emit('search', $event)"
    @commit="emit('commit', $event)"
    @refresh="emit('refresh')"
  >
    <section v-for="g in groups" :key="g.kind" class="sen-group">
      <header class="sen-group__head">
        <ReIcon :name="g.icon" :size="14" />
        <strong>{{ g.label }}</strong>
        <span class="sen-group__count">{{ g.rows.length }}</span>
      </header>
      <div class="sen-grid">
        <article v-for="r in g.rows" :key="r.key" class="sen-card" :class="r.value == null ? 'is-null' : `t-${toneOf(r) || 'ok'}`">
          <div class="sen-card__top">
            <span class="sen-card__name" :title="r.name">{{ r.name.split("\\").pop() }}</span>
            <span class="sen-card__path" :title="r.name">{{ r.name }}</span>
          </div>
          <div class="sen-card__value pf-mono">
            <b>{{ fmtValue(r) }}</b>
          </div>
          <div class="sen-card__bar" aria-hidden="true">
            <i :style="{ width: barWidth(r) }" />
          </div>
        </article>
      </div>
    </section>
  </ProfileSectionShell>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.sen-group {
  margin-bottom: var(--space-3);
}
.sen-group__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--font-size-small);
}
.sen-group__count {
  min-width: 18px;
  padding: 0 var(--space-1);
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  text-align: center;
}
.sen-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: var(--space-2);
}
.sen-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  min-width: 0;
}
.sen-card__top {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.sen-card__name {
  font-size: var(--font-size-small);
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sen-card__path {
  font-size: 10.5px;
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sen-card__value {
  font-size: var(--font-size-title);
  font-weight: 650;
  color: var(--text-primary);
  line-height: 1.2;
}
.sen-card__bar {
  display: block;
  height: 4px;
  border-radius: 2px;
  background: var(--bg-fill);
  overflow: hidden;
}
.sen-card__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--brand-500);
  transition: width var(--ease-out) 0.2s;
}
.sen-card.t-warn {
  border-color: var(--sev-p2-border);
}
.sen-card.t-warn .sen-card__bar i { background: var(--sev-p2-text); }
.sen-card.t-warn .sen-card__value { color: var(--sev-p2-text); }
.sen-card.t-danger {
  border-color: var(--sev-p1-border);
}
.sen-card.t-danger .sen-card__bar i { background: var(--sev-p1-text); }
.sen-card.t-danger .sen-card__value { color: var(--sev-p1-text); }
.sen-card.is-null .sen-card__value { color: var(--text-tertiary); }
@media (prefers-reduced-motion: reduce) {
  .sen-card__bar i { transition: none; }
}
</style>
