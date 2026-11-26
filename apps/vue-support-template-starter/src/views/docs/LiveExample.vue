<script setup lang="ts">
import { defineComponent, h, onErrorCaptured, ref, resolveComponent, type Component, type PropType, type VNode } from 'vue'
import type { DemoNode } from '../../demos'
const props = defineProps<{ component: Component; name: string; values: Record<string, unknown>; slotText: string; children?: DemoNode[] }>()
const emit = defineEmits<{ update: [key: string, value: unknown]; activity: [message: string] }>()
const error = ref('')
onErrorCaptured((e: Error) => { error.value = e.message; return false })
const ActualExample = defineComponent({
  props: { target: { type: [Object, Function] as PropType<Component>, required: true } },
  setup(p) {
    function child(node: DemoNode): VNode {
      return h(/^[a-z]/.test(node.name) ? node.name : resolveComponent(node.name), node.props, { default: () => node.children?.map(child) || node.slot })
    }
    return () => {
      const events: Record<string, unknown> = {}
      for (const key of ['modelValue', 'currentPage', 'pageSize', 'loading', 'visible']) events[`onUpdate:${key}`] = (value: unknown) => emit('update', key, value)
      events.onClick = () => emit('activity', '已触发 click')
      events.onChange = (value: unknown) => emit('activity', `change: ${JSON.stringify(value)}`)
      events.onConfirm = () => { emit('update', 'modelValue', false); emit('activity', '已确认，示例已关闭') }
      const slots: Record<string, () => unknown> = {}
      if (props.slotText || props.children?.length) slots.default = () => props.children?.map(child) || props.slotText
      if (props.name === 'ReTab' || props.name === 'ReTabs') { slots.overview = () => h('p', '这里是概览内容，点击设置切换页签。'); slots.settings = () => h('p', '这里是设置内容。') }
      if (props.name === 'ReSplitLayout') { slots.left = () => '左侧内容'; slots.right = () => '右侧内容' }
      return h(p.target, { ...props.values, ...events }, slots)
    }
  },
})
</script>
<template>
  <p v-if="error" role="alert" class="docs-example-error">示例加载失败：{{ error }}。请检查下方必填参数和组件接入说明。</p>
  <ActualExample v-else :target="component" />
</template>
