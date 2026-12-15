<script setup lang="ts">
import type { Component } from 'vue'
import { ArrowRight, Cpu } from '@element-plus/icons-vue'

/** 只负责草稿能力图与编辑定位；配置、接口和保存状态由 AgentSettings 持有。 */
defineProps<{
  modelValue: string
  agentName: string
  identityChanged: boolean
  identityChangedCount?: number
  nodes: {
    id: string
    label: string
    value: string
    detail: string
    icon: Component
    changed: boolean
    changedCount?: number
  }[]
}>()
defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <div class="agent-map" role="group" aria-label="草稿能力图，选择节点编辑配置">
    <svg class="agent-map__connections" viewBox="0 0 440 300" preserveAspectRatio="none" aria-hidden="true">
      <path d="M96 44 L220 150 L344 44 M96 150 L220 150 L344 150 M96 256 L220 150 L344 256" />
    </svg>

    <button
      v-for="node in nodes"
      :key="node.id"
      type="button"
      class="agent-map__node"
      :class="[`agent-map__node--${node.id}`, { 'is-active': modelValue === node.id }]"
      :aria-pressed="modelValue === node.id"
      :aria-label="`${node.label}：${node.value}${node.changedCount ? `，${node.changedCount} 项未保存` : ''}，编辑配置`"
      aria-controls="agent-workbook-editor"
      @click="$emit('update:modelValue', node.id)"
    >
      <span class="agent-map__node-label">
        <el-icon aria-hidden="true"><component :is="node.icon" /></el-icon>
        {{ node.label }}
        <span v-if="node.changedCount" class="agent-map__change-count" :aria-label="`${node.label}有 ${node.changedCount} 项未保存`">{{ node.changedCount }}</span>
        <span v-else-if="node.changed" class="agent-map__changed" aria-label="有未保存的改动" />
      </span>
      <strong>{{ node.value }}</strong>
      <small>{{ node.detail }}</small>
    </button>

    <button
      type="button"
      class="agent-map__identity"
      :class="{ 'is-active': modelValue === 'identity' }"
      :aria-pressed="modelValue === 'identity'"
      aria-controls="agent-workbook-editor"
      :aria-label="`Agent 名称：${agentName || '尚未配置'}${identityChangedCount ? `，${identityChangedCount} 项未保存` : ''}，编辑名称`"
      @click="$emit('update:modelValue', 'identity')"
    >
      <span class="agent-map__emblem"><el-icon aria-hidden="true"><Cpu /></el-icon></span>
      <span class="agent-map__identity-label">会话 Agent · 草稿</span>
      <strong :title="agentName || '尚未配置名称'">{{ agentName || '选择 Agent' }}</strong>
      <span class="agent-map__identity-link">
        编辑唯一名称
        <span v-if="identityChangedCount" class="agent-map__change-count" :aria-label="`运行时身份有 ${identityChangedCount} 项未保存`">{{ identityChangedCount }}</span>
        <span v-else-if="identityChanged" class="agent-map__changed" aria-label="有未保存的改动" />
        <el-icon aria-hidden="true"><ArrowRight /></el-icon>
      </span>
    </button>
  </div>
</template>

<style scoped>
.agent-map {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  grid-template-rows: minmax(88px, auto) minmax(88px, auto) minmax(88px, auto);
  gap: var(--space-2) var(--space-6);
  isolation: isolate;
}

.agent-map__connections {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: var(--border-default);
  stroke-width: 1.5;
  pointer-events: none;
  z-index: -1;
}

.agent-map button {
  min-width: 0;
  cursor: pointer;
  font: inherit;
  text-align: left;
  color: var(--text-primary);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  transition:
    transform var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out),
    background-color var(--duration-fast) var(--ease-out);
}

.agent-map button:hover {
  transform: translateY(-2px);
  border-color: var(--brand-400);
}

.agent-map button:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: -2px;
  box-shadow: var(--focus-ring);
}

.agent-map button.is-active {
  border-color: var(--brand-400);
  background: var(--brand-50);
}

.agent-map__node {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
  padding: var(--space-3);
}

.agent-map__node--prompts { grid-area: 1 / 1; }
.agent-map__node--tools { grid-area: 1 / 2; }
.agent-map__node--collaboration { grid-area: 2 / 1; }
.agent-map__node--thinking { grid-area: 2 / 2; }
.agent-map__node--decision { grid-area: 3 / 1; }
.agent-map__node--limits { grid-area: 3 / 2; }

.agent-map__node-label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--font-size-small);
}

.agent-map__node-label .el-icon { color: var(--brand-600); }
.agent-map__node strong { font-size: var(--font-size-body); font-weight: 600; }
.agent-map__node small { font-size: var(--font-size-caption); line-height: 1.6; color: var(--text-tertiary); }
.agent-map__node strong, .agent-map__node small { overflow-wrap: anywhere; }

.agent-map__identity {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 1;
  width: 46%;
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3) var(--space-2);
  box-shadow: var(--shadow-md);
}

.agent-map__emblem {
  display: grid;
  place-items: center;
  width: var(--space-8);
  height: var(--space-8);
  border-radius: var(--radius-lg);
  color: var(--brand-600);
  background: var(--brand-50);
  font-size: var(--font-size-heading);
}

.agent-map__identity-label { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.agent-map__identity strong {
  max-width: 100%;
  font-size: var(--font-size-title);
  font-weight: 650;
  line-height: 1.5;
  overflow-wrap: anywhere;
  text-align: center;
}
.agent-map__identity-link {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  color: var(--brand-600);
  font-size: var(--font-size-caption);
}
.agent-map__changed {
  display: inline-block;
  width: 6px;
  height: 6px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--status-warning);
}
.agent-map__change-count {
  flex-shrink: 0;
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--sev-p2-bg);
  border: 1px solid var(--sev-p2-border);
  color: var(--sev-p2-text);
  font-size: var(--font-size-caption);
  font-weight: 600;
  line-height: 1.4;
  text-align: center;
}

@media (prefers-reduced-motion: reduce) {
  .agent-map button { transition: none; }
  .agent-map button:hover { transform: none; }
}
</style>
