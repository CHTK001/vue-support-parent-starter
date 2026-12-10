<!-- 到期窗口：按剩余天数分档（待处理 = 即将到期 + 已过期 + 额度用尽） -->
<template>
  <section class="ew" aria-label="到期窗口">
    <header class="ew__head">
      <span class="ew__title">待处理</span>
      <span class="ew__count">{{ pending.length }}</span>
    </header>
    <p v-if="!pending.length" class="ew__empty">没有需要处理的凭据</p>
    <ul v-else class="ew__list">
      <li v-for="item in pending" :key="item.row.id" class="ew__item" :class="`ew__item--${item.state}`">
        <button type="button" class="ew__pick" @click="emit('pick', item.row)">
          <span class="ew__name" :title="item.row.name">{{ item.row.name || "未命名凭据" }}</span>
          <span class="ew__tag">{{ item.label }}</span>
          <span class="ew__remain">{{ item.remain }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { badgeOf, remainText, type CredentialState } from "../utils/credential";
import type { CredentialRow } from "../api/oauthApi";

const props = defineProps<{
  rows: CredentialRow[];
}>();

const emit = defineEmits<{
  (e: "pick", row: CredentialRow): void;
}>();

interface PendingItem {
  row: CredentialRow;
  state: CredentialState;
  label: string;
  remain: string;
}

/** 待处理 = 即将到期 / 已过期 / 额度用尽（三者的共同语义是「需要人工介入」） */
const pending = computed<PendingItem[]>(() => {
  const out: PendingItem[] = [];
  for (const row of props.rows) {
    const b = badgeOf(row);
    if (b.state === "ok" || b.state === "off") continue;
    out.push({
      row,
      state: b.state,
      label: b.text,
      remain: b.state === "quota" ? b.quotaText : remainText(row),
    });
  }
  // 紧迫度：过期 > 额度用尽 > 即将到期
  const order: Record<string, number> = { expired: 0, quota: 1, soon: 2 };
  return out.sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9));
});
</script>

<style scoped>
.ew {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}

.ew__head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ew__title {
  font-size: 12px;
  color: var(--text-tertiary);
}

.ew__count {
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--text-secondary);
  background: var(--bg-fill);
}

.ew__empty {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}

.ew__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 260px;
  overflow-y: auto;
}

.ew__pick {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--ease-out);
}

.ew__pick:hover {
  border-color: var(--border-strong);
}

.ew__pick:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.ew__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-primary);
}

.ew__tag {
  flex: 0 0 auto;
  font-size: 11px;
}

.ew__item--expired .ew__tag {
  color: var(--sev-p1-text);
}
.ew__item--quota .ew__tag {
  color: var(--sev-p2-text);
}
.ew__item--soon .ew__tag {
  color: var(--sev-p3-text);
}

.ew__remain {
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--text-tertiary);
}
</style>
