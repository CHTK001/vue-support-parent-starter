<!-- 时间轴视图：以创建→到期窗口为刻度，标出每条凭据的寿命条 -->
<template>
  <div class="tl" role="list" aria-label="凭据时间轴">
    <p v-if="!rows.length" class="tl__empty">暂无凭据</p>
    <template v-else>
      <div class="tl__axis">
        <span v-for="tick in ticks" :key="tick.ts" class="tl__tick">{{ tick.label }}</span>
      </div>
      <div v-for="lane in lanes" :key="lane.id" class="tl__lane" role="listitem" :title="lane.title">
        <button type="button" class="tl__lane-btn" :class="{ 'is-active': lane.id === activeId }" :aria-label="lane.title" @click="emit('pick', lane.row)">
          <span class="tl__name">{{ lane.name }}</span>
          <span class="tl__bar-wrap">
            <span class="tl__bar" :class="`tl__bar--${lane.state}`" :style="lane.barStyle" />
          </span>
          <span class="tl__note">{{ lane.note }}</span>
        </button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { badgeOf, absoluteTime } from "../utils/credential";
import type { CredentialRow } from "../api/oauthApi";

const props = defineProps<{
  rows: CredentialRow[];
  activeId?: string;
}>();

const emit = defineEmits<{
  (e: "pick", row: CredentialRow): void;
}>();

/** 时间窗口：最早创建 ~ 最晚到期（无到期则到 now+30 天），留 8% 边距，最短 30 天 */
const window_ = computed(() => {
  const now = Date.now();
  const DAY = 86_400_000;
  let min = now;
  let max = now + 30 * DAY;
  for (const r of props.rows) {
    if (r.createdAt) min = Math.min(min, r.createdAt);
    const end = r.expireAt && r.expireAt > 0 ? r.expireAt : now;
    max = Math.max(max, end);
  }
  if (max - min < 30 * DAY) max = min + 30 * DAY;
  const pad = (max - min) * 0.08;
  return { start: min - pad, end: max + pad };
});

const ticks = computed(() => {
  const { start, end } = window_.value;
  const out: Array<{ ts: number; label: string }> = [];
  for (let i = 0; i <= 3; i++) {
    const ts = start + ((end - start) * i) / 3;
    const d = new Date(ts);
    out.push({ ts, label: `${d.getMonth() + 1}/${d.getDate()}` });
  }
  return out;
});

interface TimelineLane {
  id: string;
  row: CredentialRow;
  name: string;
  state: string;
  note: string;
  title: string;
  barStyle: Record<string, string>;
}

const lanes = computed<TimelineLane[]>(() => {
  const { start, end } = window_.value;
  const span = end - start || 1;
  const clamp = (v: number): number => Math.max(0, Math.min(100, v));
  return props.rows.map((row) => {
    const b = badgeOf(row);
    const born = row.createdAt ?? Date.now();
    const dies = row.expireAt && row.expireAt > 0 ? row.expireAt : end;
    const left = clamp(((born - start) / span) * 100);
    const width = clamp(((dies - born) / span) * 100);
    const note = row.expireAt && row.expireAt > 0 ? `到期 ${absoluteTime(row.expireAt)}` : "长期有效";
    return {
      id: row.id,
      row,
      name: row.name || "未命名凭据",
      state: b.state,
      note,
      title: `${row.kind === "APPKEY" ? "AppKey" : "AK/SK"} ${row.name || "未命名"}，创建 ${absoluteTime(row.createdAt)}，${note}，最近使用 ${row.lastUsedAt ? absoluteTime(row.lastUsedAt) : "从未使用"}`,
      barStyle: { left: `${left}%`, width: `${Math.max(2, width)}%` },
    };
  });
});
</script>

<style scoped>
.tl {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 4px;
}

.tl__empty {
  color: var(--text-tertiary);
  font-size: 13px;
}

.tl__axis {
  display: flex;
  justify-content: space-between;
  padding-left: 120px;
  font-size: 11px;
  color: var(--text-tertiary);
}

.tl__lane {
  display: flex;
}

.tl__lane-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 6px 0;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.tl__lane-btn.is-active .tl__name {
  color: var(--brand-600);
  font-weight: 600;
}

.tl__lane-btn:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
  border-radius: var(--radius-sm);
}

.tl__name {
  flex: 0 0 108px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-primary);
}

.tl__bar-wrap {
  position: relative;
  flex: 1;
  height: 10px;
  border-radius: 5px;
  background: var(--bg-fill);
  overflow: hidden;
}

.tl__bar {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 5px;
}

.tl__bar--ok {
  background: var(--pulse-online);
}
.tl__bar--soon {
  background: var(--pulse-unknown);
}
.tl__bar--quota {
  background: var(--sev-p2-text);
}
.tl__bar--expired {
  background: var(--pulse-alarm);
}
.tl__bar--off {
  background: var(--pulse-offline);
}

.tl__note {
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--text-tertiary);
}
</style>
