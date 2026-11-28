<script setup lang="ts">
/** AI 页面菜单项适配层；实际浮层统一使用 @repo/ui 的 ReContextMenu。 */
import { computed, type Component } from 'vue'
import ReContextMenu from '@repo/ui/re-context-menu'
import type { ReContextMenuItem } from '@repo/ui/re-context-menu'

export interface ContextMenuItem {
  label: string
  icon?: Component
  divider?: boolean
  disabled?: boolean
  onClick: () => void
}

const props = defineProps<{
  visible: boolean
  x: number
  y: number
  items: ContextMenuItem[]
}>()

const emit = defineEmits<{
  close: []
}>()

const menuItems = computed<ReContextMenuItem[]>(() => {
  const result: ReContextMenuItem[] = []
  props.items.forEach((item, index) => {
    if (item.divider && index > 0) result.push({ separator: true })
    result.push({
      label: item.label,
      icon: item.icon as Component | undefined,
      command: String(index),
      disabled: item.disabled,
    })
  })
  return result
})

function onSelect(command: string): void {
  props.items[Number(command)]?.onClick()
}
</script>

<template>
  <ReContextMenu
    :visible="visible"
    :x="x"
    :y="y"
    :items="menuItems"
    @select="onSelect"
    @close="emit('close')"
  />
</template>
