<script setup lang="ts">
import { defineComponent, h, onErrorCaptured, ref, resolveComponent, type Component, type PropType, type VNode } from 'vue'
import type { DemoNode } from '../../demos'
const props = defineProps<{ component: Component; name: string; values: Record<string, unknown>; slotText: string; children?: DemoNode[] }>()
const emit = defineEmits<{ update: [key: string, value: unknown]; activity: [message: string] }>()
const error = ref('')
const contextMenu = ref<{ open: (x: number, y: number) => void }>()
onErrorCaptured((e: Error) => { error.value = e.message; return false })
const ActualExample = defineComponent({
  props: { target: { type: [Object, Function] as PropType<Component>, required: true } },
  setup(p) {
    function child(node: DemoNode): VNode {
      return h(/^[a-z]/.test(node.name) ? node.name : resolveComponent(node.name), node.props, { default: () => node.children?.map(child) || node.slot })
    }
    return () => {
      const events: Record<string, unknown> = {}
      for (const key of ['modelValue', 'page', 'currentPage', 'pageSize', 'loading', 'visible', 'width']) events[`onUpdate:${key}`] = (value: unknown) => emit('update', key, value)
      // 弹层内按钮的 click 会冒泡到根；保留 cancel/confirm 的具体结果。
      if (!['ReDialog', 'ReDrawer', 'ReProgressDialog', 'ReFilePicker'].includes(props.name)) events.onClick = () => emit('activity', '已触发 click')
      events.onChange = (value: unknown) => emit('activity', `change: ${JSON.stringify(value)}`)
      events.onConfirm = () => { emit('update', 'modelValue', false); emit('activity', '已确认，示例已关闭') }
      events.onOk = () => { emit('update', 'modelValue', false); emit('activity', '已确认，示例已关闭') }
      events.onCancel = () => { emit('update', 'modelValue', false); emit('activity', '已取消，示例已关闭') }
      if (['ReDialog', 'ReDrawer', 'ReProgressDialog', 'ReFilePicker', 'ReFloatWindow'].includes(props.name)) events.onClose = () => emit('update', 'modelValue', false)
      events.onSelect = (value: unknown) => emit('activity', `select: ${JSON.stringify(value)}`)
      const slots: Record<string, () => unknown> = {}
      if (props.slotText || props.children?.length) slots.default = () => props.children?.map(child) || props.slotText
      if (props.name === 'ReTab') { slots.overview = () => h('p', '这里是概览内容，点击设置切换页签。'); slots.settings = () => h('p', '这里是设置内容。') }
      if (props.name === 'ReTabs') return h(p.target, { ...props.values, ...events }, { default: ({ tab }: { tab: { label: string } }) => h('p', tab.label + '面板内容，切换页签后保持挂载。') })
      if (props.name === 'ReSplitLayout') return h('div', { style: { height: '240px', width: '100%' } }, [h(p.target, { ...props.values, ...events }, { panel: ({ activeTab }: { activeTab: { label: string } }) => h('p', activeTab.label + '面板，可拖拽调整宽度。') })])
      if (props.name === 'ReContextMenu') return h('div', { style: { width: '100%' } }, [h('button', { class: 'docs-button', onClick: (event: MouseEvent) => contextMenu.value?.open(event.clientX, event.clientY) }, '打开右键菜单'), h(p.target, { ...props.values, ...events, ref: contextMenu })])
      if (props.name === 'ReRailSplit') return h('div', { style: { display: 'flex', width: '100%', height: '160px' } }, [h('div', { style: { width: `${props.values.width}px`, background: 'var(--bg-fill)' } }, '左侧内容'), h(p.target, { ...props.values, ...events }), h('div', { style: { flex: 1 } }, '拖动分隔条调整宽度')])
      if (props.name === 'ReProcessTask') return h('div', { style: { width: '100%', height: '460px', transform: 'translateZ(0)' } }, [h(p.target, { ...props.values, ...events })])
      // ReCarousel 根节点是 height:100%，必须有确定高度的容器才能看到画面
      if (props.name === 'ReCarousel') return h('div', { style: { width: '100%', height: '220px' } }, [h(p.target, { ...props.values, ...events }, slots)])
      return h(p.target, { ...props.values, ...events }, slots)
    }
  },
})
</script>
<template>
  <p v-if="error" role="alert" class="docs-example-error">示例加载失败：{{ error }}。请检查下方必填参数和组件接入说明。</p>
  <ActualExample v-else :target="component" />
</template>
