<script setup lang="ts">
import { defineComponent, h, onErrorCaptured, ref, watch, withDirectives, vModelDynamic, type Component, type PropType, type VNode } from 'vue'
import type { DemoNode } from '../../demos'
import { previewComponent } from '../../preview-components'
import { scopedText } from './drafts'
import ReButton from '@repo/ui/re-button'

/** 事件负载可能带 echarts / THREE 实例等不可序列化对象，序列化失败时退回 String()，避免拖垮整块预览。 */
function safeSerialize(value: unknown) {
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

const props = defineProps<{ component: Component; name: string; values: Record<string, unknown>; slots: Record<string, string>; children?: DemoNode[]; events: Array<{ name: string }> }>()
const emit = defineEmits<{ update: [key: string, value: unknown]; activity: [message: string]; componentEvent: [name: string, args: unknown[]]; slotUpdate: [path: number[], key: string, value: unknown] }>()
const error = ref('')
const contextMenu = ref<{ open: (x: number, y: number) => void }>()
const quickPick = ref<{ open: (anchor?: HTMLElement) => void }>()
onErrorCaptured((e: Error) => { error.value = e.message; return false })
watch([() => props.values, () => props.slots], () => { if (error.value) error.value = '' }, { deep: true })
const ActualExample = defineComponent({
  props: { target: { type: [Object, Function] as PropType<Component>, required: true } },
  setup(p) {
    function child(node: DemoNode, path: number[] = []): VNode {
      const children = node.children?.length ? node.children.map((entry, index) => child(entry, [...path, index])) : node.slot
      const componentProps = { ...node.props }
      if (node.props && Object.prototype.hasOwnProperty.call(node.props, 'modelValue')) {
        componentProps['onUpdate:modelValue'] = (value: unknown) => {
          emit('slotUpdate', path, 'modelValue', value)
          emit('activity', `${node.name}.modelValue = ${safeSerialize(value)}`)
        }
      }
      const target = previewComponent(node.name)
      if (node.name === 'input' && node.props && Object.prototype.hasOwnProperty.call(node.props, 'modelValue')) {
        delete componentProps.modelValue
        return withDirectives(h('input', componentProps), [[vModelDynamic, node.props.modelValue]])
      }
      return typeof target === 'string'
        ? h(target, componentProps, children)
        : h(target, componentProps, children ? { default: () => children } : undefined)
    }
    return () => {
      const events: Record<string, unknown> = {}
      const modelKeys = new Set<string>()
      // update:* 是 v-model 回流通道，必须先占位，后面的 onXxx 兜底不能覆盖它，
      // 否则参数面板改值后预览收不到新值（事件历史还会照常记录，看起来像“已同步”）。
      for (const descriptor of props.events) {
        if (!descriptor.name.startsWith('update:')) continue
        const key = descriptor.name.slice('update:'.length)
        modelKeys.add(key)
        events[`onUpdate:${key}`] = (value: unknown) => {
          emit('update', key, value)
          emit('componentEvent', descriptor.name, [value])
        }
      }
      for (const key of ['modelValue', 'page', 'currentPage', 'pageSize', 'loading', 'visible', 'width']) {
        if (modelKeys.has(key)) continue
        events[`onUpdate:${key}`] = (value: unknown) => emit('update', key, value)
      }
      for (const descriptor of props.events) {
        if (descriptor.name.startsWith('update:')) continue
        const eventKey = descriptor.name.replace(/(?:^|[-:])([\w])/g, (_match, character: string) => character.toUpperCase())
        if (events[`on${eventKey}`]) continue
        events[`on${eventKey}`] = (...args: unknown[]) => {
          emit('componentEvent', descriptor.name, args)
          emit('activity', `${descriptor.name}: ${safeSerialize(args)}`)
        }
      }
      // 弹层内按钮的 click 会冒泡到根；保留 cancel/confirm 的具体结果。
      if (!['ReDialog', 'ReDrawer', 'ReProgressDialog', 'ReFilePicker'].includes(props.name) && !events.onClick) events.onClick = () => emit('activity', '已触发 click')
      events.onChange ||= (value: unknown) => emit('activity', `change: ${safeSerialize(value)}`)
      for (const eventName of ['Confirm', 'Ok', 'Cancel', 'Close']) {
        const existingHandler = events[`on${eventName}`] as ((...args: unknown[]) => void) | undefined
        events[`on${eventName}`] = (...args: unknown[]) => {
          existingHandler?.(...args)
          if (['ReDialog', 'ReDrawer', 'ReProgressDialog', 'ReFilePicker', 'ReFloatWindow'].includes(props.name)) emit('update', 'modelValue', false)
          emit('activity', `已触发 ${eventName}`)
        }
      }
      events.onSelect ||= (value: unknown) => emit('activity', `select: ${safeSerialize(value)}`)
      // 空草稿不能覆盖组件自身的 fallback（拓扑 courier/packet、节点、图例等）。
      const slots: Record<string, (scope?: Record<string, unknown>) => unknown> = Object.fromEntries(Object.entries(props.slots).filter(([key, value]) => key !== 'default' && value.trim()).map(([key, value]) => [key, (scope = {}) => h(props.name === 'ReRouterTopology' && ['courier', 'packet', 'edge-label'].includes(key) ? 'text' : 'span', scopedText(value, scope))]))
      // 子节点草稿可能解析成空数组（纯文本插槽就是这样）：空数组不能盖掉 default 文本插槽
      const draftChildren = props.children?.length
        ? props.children.map((entry, index) => child(entry, [index]))
        : undefined
      if (draftChildren || props.slots.default) slots.default = () => draftChildren ?? props.slots.default
      if (props.name === 'ReTab') {
        if (!Object.prototype.hasOwnProperty.call(props.slots, 'overview')) slots.overview = () => h('p', '这里是概览内容，点击设置切换页签。')
        if (!Object.prototype.hasOwnProperty.call(props.slots, 'settings')) slots.settings = () => h('p', '这里是设置内容。')
      }
      if (props.name === 'ReTabs') return h(p.target, { ...props.values, ...events }, { ...slots, ...(props.children === undefined && props.slots.default ? { default: (scope: Record<string, unknown>) => h('p', scopedText(props.slots.default, scope)) } : {}) })
      if (props.name === 'ReSplitLayout') return h('div', { style: { height: '240px', width: '100%' } }, [h(p.target, { ...props.values, ...events }, slots)])
      if (props.name === 'ReContextMenu') return h('div', { style: { width: '100%' } }, [h(ReButton, { onClick: (event: MouseEvent) => contextMenu.value?.open(event.clientX, event.clientY) }, () => '打开右键菜单'), h(p.target, { ...props.values, ...events, ref: contextMenu })])
      // ReQuickPick 是浮层：给一个锚点按钮，ref 调 open(anchor)；不使用 v-model:visible 以免与参数草稿冲突
      if (props.name === 'ReQuickPick') return h('div', { style: { width: '100%' } }, [h(ReButton, { onClick: (event: MouseEvent) => quickPick.value?.open?.(event.currentTarget as HTMLElement) }, () => '打开快速选择'), h(p.target, { ...props.values, ...events, ref: quickPick })])
      if (props.name === 'ReRailSplit') return h('div', { style: { display: 'flex', width: '100%', height: '160px' } }, [h('div', { style: { width: `${props.values.width}px`, background: 'var(--bg-fill)' } }, '左侧内容'), h(p.target, { ...props.values, ...events }), h('div', { style: { flex: 1 } }, '拖动分隔条调整宽度')])
      if (props.name === 'ReProgressDialog' && props.values.layout === 'floating') return h('div', { style: { width: '100%', height: '460px', transform: 'translateZ(0)' } }, [h(p.target, { ...props.values, ...events }, slots)])
      // ReCarousel 根节点是 height:100%，必须有确定高度的容器才能看到画面
      if (props.name === 'ReCarousel') return h('div', { style: { width: '100%', height: '220px' } }, [h(p.target, { ...props.values, ...events }, { ...slots, ...(props.children === undefined && props.slots.default ? { default: (scope: Record<string, unknown>) => h('span', scopedText(props.slots.default, scope)) } : {}) })])
      return h(p.target, { ...props.values, ...events }, slots)
    }
  },
})
</script>
<template>
  <p v-if="error" role="alert" class="docs-example-error">示例加载失败：{{ error }}。请检查下方必填参数和组件接入说明。</p>
  <ActualExample v-else :target="component" />
</template>
