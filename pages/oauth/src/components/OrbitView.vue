<!-- 轨道视图：按种类分泳道，节点显示状态与额度（数据同源于 badgeOf） -->
<template>
  <div class="orbit" role="list" aria-label="凭据轨道">
    <p v-if="!rows.length" class="orbit__empty">暂无凭据</p>
    <template v-else>
      <div class="orbit__legend">
        <span class="orbit__legend-item"><i class="orbit__dot orbit__dot--ok" />有效</span>
        <span class="orbit__legend-item"><i class="orbit__dot orbit__dot--soon" />即将到期</span>
        <span class="orbit__legend-item"><i class="orbit__dot orbit__dot--quota" />额度用尽</span>
        <span class="orbit__legend-item"><i class="orbit__dot orbit__dot--expired" />已过期</span>
        <span class="orbit__legend-item"><i class="orbit__dot orbit__dot--off" />停用</span>
      </div>
      <div v-for="lane in lanes" :key="lane.kind" class="orbit__lane">
        <span class="orbit__lane-label">{{ lane.label }}</span>
        <div class="orbit__nodes" role="list">
          <button
            v-for="node in lane.nodes"
            :key="node.id"
            type="button"
            role="listitem"
            class="orbit__node"
            :class="{ 'is-active': node.id === activeId }"
            :aria-label="node.aria"
            @click="emit('pick', node.row)"
          >
            <span class="orbit__node-ring" :class="`orbit__node-ring--${node.state}`" />
            <span class="orbit__node-name" :title="node.name">{{ node.name }}</span>
            <span class="orbit__node-state">{{ node.text }}</span>
            <span v-if="node.callLimit > 0" class="orbit__quota" :class="{ 'is-out': node.quotaExhausted }" :title="node.quotaText">
              <span class="orbit__quota-fill" :style="{ width: node.quotaPct }" />
            </span>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { badgeOf } from "../utils/credential";
import type { CredentialRow } from "../api/oauthApi";

const props = defineProps<{
  rows: CredentialRow[];
  activeId?: string;
}>();

const emit = defineEmits<{
  (e: "pick", row: CredentialRow): void;
}>();

interface OrbitNode {
  id: string;
  row: CredentialRow;
  name: string;
  state: string;
  text: string;
  callLimit: number;
  quotaExhausted: boolean;
  quotaText: string;
  quotaPct: string;
  aria: string;
}

const toNode = (row: CredentialRow): OrbitNode => {
  const b = badgeOf(row);
  const name = row.name || "未命名凭据";
  return {
    id: row.id,
    row,
    name,
    state: b.state,
    text: b.text,
    callLimit: b.callLimit,
    quotaExhausted: b.quotaExhausted,
    quotaText: b.quotaText,
    quotaPct: `${Math.round(b.quotaRatio * 100)}%`,
    aria: `${row.kind === "APPKEY" ? "AppKey" : "AK/SK"} ${name}，${b.text}${b.callLimit > 0 ? "，" + b.quotaText : ""}`,
  };
};

/** 按种类分泳道（全部 / AppKey / AK-SK 有数据的才显示） */
const lanes = computed(() => {
  const appkey = props.rows.filter((r) => r.kind === "APPKEY").map(toNode);
  const aksk = props.rows.filter((r) => r.kind === "AKSK").map(toNode);
  const out: Array<{ kind: string; label: string; nodes: OrbitNode[] }> = [];
  if (appkey.length) out.push({ kind: "APPKEY", label: "AppKey", nodes: appkey });
  if (aksk.length) out.push({ kind: "AKSK", label: "AK/SK", nodes: aksk });
  return out;
});
</script>

<style scoped>
.orbit {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 8px 4px;
}

.orbit__empty {
  color: var(--text-tertiary);
  font-size: 13px;
}

.orbit__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 11px;
  color: var(--text-tertiary);
}

.orbit__legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.orbit__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.orbit__dot--ok {
  background: var(--pulse-online);
}
.orbit__dot--soon {
  background: var(--pulse-unknown);
}
.orbit__dot--quota {
  background: var(--sev-p2-text);
}
.orbit__dot--expired {
  background: var(--pulse-alarm);
}
.orbit__dot--off {
  background: var(--pulse-offline);
}

.orbit__lane {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.orbit__lane-label {
  flex: 0 0 56px;
  padding-top: 8px;
  font-size: 12px;
  font-family: var(--font-family-mono);
  color: var(--text-tertiary);
}

.orbit__nodes {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.orbit__node {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 168px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--ease-out);
}

.orbit__node:hover {
  border-color: var(--border-strong);
}

.orbit__node.is-active {
  border-color: var(--brand-500);
}

.orbit__node:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.orbit__node-ring {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.orbit__node-ring--ok {
  background: var(--pulse-online);
}
.orbit__node-ring--soon {
  background: var(--pulse-unknown);
}
.orbit__node-ring--quota {
  background: var(--sev-p2-text);
}
.orbit__node-ring--expired {
  background: var(--pulse-alarm);
}
.orbit__node-ring--off {
  background: var(--pulse-offline);
}

.orbit__node-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
  word-break: break-all;
  padding-right: 16px;
}

.orbit__node-state {
  font-size: 11px;
  color: var(--text-tertiary);
}

.orbit__quota {
  margin-top: 4px;
  height: 3px;
  border-radius: 2px;
  background: var(--bg-fill);
  overflow: hidden;
}

.orbit__quota-fill {
  display: block;
  height: 100%;
  background: var(--brand-400);
}

.orbit__quota.is-out .orbit__quota-fill {
  background: var(--sev-p2-text);
}
</style>
