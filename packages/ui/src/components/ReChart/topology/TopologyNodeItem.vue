<script setup lang="ts">
import { useId } from 'vue'
import type { TopologyNode } from '../types'

defineOptions({ name: 'TopologyNodeItem' })
defineSlots<Record<string, (scope: Record<string, unknown>) => unknown>>()
defineProps<{
  node: TopologyNode
  parent?: TopologyNode
  isCollapsed: (node: TopologyNode) => boolean
  toggle: (node: TopologyNode) => void
  nodeColor: (node: TopologyNode) => string
  register: (id: string, el: unknown) => void
}>()
const childrenId = `topology-children-${useId()}`
</script>

<template>
  <div class="re-chart-topology__item" :class="{ 'is-group': !!node.children?.length, 'is-expanded': !!node.children?.length && !isCollapsed(node) }">
    <div :ref="el => register(node.id, el)" class="re-chart-topology__node"
      :class="[`is-${node.status || 'idle'}`, { 'is-group-head': !!node.children?.length, 're-chart-topology__child': !!parent }]"
      :style="{ '--topology-node-color': nodeColor(node) }" :data-node-id="node.id">
      <slot v-if="parent && !node.children?.length" name="child" :node="node" :parent="parent">
        <div class="re-chart-topology__node-head">
          <span class="re-chart-topology__icon"><slot name="node-icon" :node="node"><span class="re-chart-topology__node-dot" /></slot></span>
          <span class="re-chart-topology__node-label" :title="node.label">{{ node.label }}</span>
        </div>
        <div v-if="node.detail" class="re-chart-topology__node-detail" :title="node.detail">{{ node.detail }}</div>
        <div v-if="node.meta?.length || node.badge" class="re-chart-topology__node-meta">
          <span v-if="node.badge" class="re-chart-topology__chip">{{ node.badge }}</span>
          <span v-for="m in node.meta?.slice(0, 2)" :key="m" class="re-chart-topology__chip">{{ m }}</span>
        </div>
      </slot>
      <slot v-else name="node" :node="node" :collapsed="isCollapsed(node)" :toggle="() => toggle(node)">
        <button v-if="node.children?.length" type="button" class="re-chart-topology__group-toggle"
          :aria-expanded="!isCollapsed(node)" :aria-controls="childrenId"
          :aria-label="`${isCollapsed(node) ? '展开' : '收起'}${node.label}`" @click="toggle(node)">
          <span class="re-chart-topology__icon"><slot name="node-icon" :node="node"><span class="re-chart-topology__node-dot" /></slot></span>
          <span class="re-chart-topology__node-label" :title="node.label">{{ node.label }}</span>
          <span class="re-chart-topology__group-count">{{ node.children.length }}</span>
          <span class="re-chart-topology__chevron" :class="{ 'is-open': !isCollapsed(node) }" aria-hidden="true">⌄</span>
        </button>
        <div v-else class="re-chart-topology__node-head">
          <span class="re-chart-topology__icon"><slot name="node-icon" :node="node"><span class="re-chart-topology__node-dot" /></slot></span>
          <span class="re-chart-topology__node-label" :title="node.label">{{ node.label }}</span>
        </div>
        <div v-if="node.detail" class="re-chart-topology__node-detail" :title="node.detail">{{ node.detail }}</div>
        <div v-if="node.meta?.length || node.badge" class="re-chart-topology__node-meta">
          <span v-if="node.badge" class="re-chart-topology__chip">{{ node.badge }}</span>
          <span v-for="m in node.meta?.slice(0, 2)" :key="m" class="re-chart-topology__chip">{{ m }}</span>
        </div>
      </slot>
      <div v-if="node.statusText" class="re-chart-topology__status">{{ node.statusText }}</div>
      <slot name="node-footer" :node="node" />
    </div>
    <div v-if="node.children?.length && !isCollapsed(node)" :id="childrenId" class="re-chart-topology__children" role="group" :aria-label="node.label">
      <TopologyNodeItem v-for="child in node.children" :key="child.id" :node="child" :parent="node"
        :is-collapsed="isCollapsed" :toggle="toggle" :node-color="nodeColor" :register="register">
        <template v-for="(_, name) in $slots" :key="name" #[name]="scope"><slot :name="name" v-bind="scope" /></template>
      </TopologyNodeItem>
    </div>
  </div>
</template>
