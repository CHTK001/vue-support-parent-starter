<script setup lang="ts">
import { useId } from 'vue'
import type { TopologyNode } from '../types'

defineOptions({ name: 'TopologyNodeItem' })
defineSlots<Record<string, (scope: Record<string, unknown>) => unknown>>()
const props = defineProps<{
  node: TopologyNode
  parent?: TopologyNode
  isCollapsed: (node: TopologyNode) => boolean
  toggle: (node: TopologyNode) => void
  nodeColor: (node: TopologyNode) => string
  register: (id: string, el: unknown) => void
}>()
const childrenId = `topology-children-${useId()}`

/** 卡片内交互控件（插槽可注入）自己处理点击，不冒泡触发折叠 */
function activate(e: MouseEvent | KeyboardEvent, node: TopologyNode) {
  const current = e.currentTarget as HTMLElement
  const target = e.target as HTMLElement | null
  if (target && target !== current) {
    // 只拦截 current 之外的后代交互控件；closest 命中 current 自己（卡片是 role=button）不算
    const hit = target.closest('button, a, input, select, textarea, [role="button"], [role="link"]')
    if (hit && hit !== current) return
  }
  props.toggle(node)
}
</script>

<template>
  <div class="re-chart-topology__item" :class="{ 'is-group': !!node.children?.length, 'is-expanded': !!node.children?.length && !isCollapsed(node) }"
    :style="{ '--topology-node-color': nodeColor(node) }">
    <div :ref="el => register(node.id, el)" class="re-chart-topology__node"
      :class="[`is-${node.status || 'idle'}`, { 'is-group-head': !!node.children?.length, 're-chart-topology__child': !!parent, 'is-toggleable': !!node.children?.length }]"
      :data-node-id="node.id"
      :role="node.children?.length ? 'button' : undefined"
      :tabindex="node.children?.length ? 0 : undefined"
      :aria-expanded="node.children?.length ? !isCollapsed(node) : undefined"
      :aria-controls="node.children?.length ? childrenId : undefined"
      :aria-label="node.children?.length ? `${isCollapsed(node) ? '展开' : '收起'}${node.label}` : undefined"
      @click="node.children?.length && activate($event, node)"
      @keydown.enter.prevent="node.children?.length && activate($event, node)"
      @keydown.space.prevent="node.children?.length && activate($event, node)">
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
        <div class="re-chart-topology__node-head">
          <span class="re-chart-topology__icon"><slot name="node-icon" :node="node"><span class="re-chart-topology__node-dot" /></slot></span>
          <span class="re-chart-topology__node-label" :title="node.label">{{ node.label }}</span>
          <span v-if="node.children?.length" class="re-chart-topology__group-count">{{ node.children.length }}</span>
        </div>
        <div v-if="node.detail" class="re-chart-topology__node-detail" :title="node.detail">{{ node.detail }}</div>
        <div v-if="node.meta?.length || node.badge" class="re-chart-topology__node-meta">
          <span v-if="node.badge" class="re-chart-topology__chip">{{ node.badge }}</span>
          <span v-for="m in node.meta?.slice(0, 2)" :key="m" class="re-chart-topology__chip">{{ m }}</span>
        </div>
      </slot>
      <div v-if="node.statusText" class="re-chart-topology__status">{{ node.statusText }}</div>
      <slot name="node-footer" :node="node" />
      <!-- 整卡即折叠开关：右侧 chevron 仅作状态提示，随展开态旋转；aria 语义挂在卡片上。 -->
      <svg v-if="node.children?.length" class="re-chart-topology__group-chevron"
        :class="{ 'is-expanded': !isCollapsed(node) }" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"
          stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </div>
    <div v-if="node.children?.length && !isCollapsed(node)" :id="childrenId" class="re-chart-topology__children" role="group" :aria-label="node.label">
      <TopologyNodeItem v-for="child in node.children" :key="child.id" :node="child" :parent="node"
        :is-collapsed="isCollapsed" :toggle="toggle" :node-color="nodeColor" :register="register">
        <template v-for="(_, name) in $slots" :key="name" #[name]="scope"><slot :name="name" v-bind="scope" /></template>
      </TopologyNodeItem>
    </div>
  </div>
</template>
