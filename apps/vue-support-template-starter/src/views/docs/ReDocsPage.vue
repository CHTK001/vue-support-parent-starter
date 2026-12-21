<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import componentIndexList, { components, loadMeta } from 'virtual:re-component-docs'
import LiveExample from './LiveExample.vue'
import ReButton from '@repo/ui/re-button'
import ReInput from '@repo/ui/re-input'
import ReInputNumber from '@repo/ui/re-input-number'
import ReSelect from '@repo/ui/re-select'
import ReSegmented from '@repo/ui/re-segmented'
import ReErrorState from '@repo/ui/re-error-state'
import { guides } from './guides'
import { categories, examples, exampleCode, exampleFunctionSources, requirements, cloneExample, compatibilityAliases, componentRelations, OVERLAY_MODEL_KEY } from './catalog'
import { localDateInput, parseSlotDraft } from './drafts'
import { showcaseLinks } from '../../router'
import type { DemoNode } from '../../demos'
import type { DocIndexEntry, DocMeta, DocProp } from './types'

const route = useRoute()
const DocsRichText = defineAsyncComponent(() => import('./DocsRichText.vue'))
const DocsApi = defineAsyncComponent(() => import('./DocsApi.vue'))
const router = useRouter()
const search = ref('')
const apiSearch = ref('')
const propSearch = ref('')
const previewSurface = ref('container')
const surfaceOptions = [{ label: '容器', value: 'container' }, { label: '页面', value: 'page' }, { label: '填充', value: 'fill' }]
const booleanOptions = [{ label: '关闭', value: false }, { label: '开启', value: true }]
// 命令架构：内容面板六 tab（原顶部四页签「预览与参数/完整 API/使用代码/接入说明」下沉，
// 参数/插槽/事件并入同组；标签带数量徽标，与数据同源）
const panelOptions = computed(() => [
  { value: 'params', label: `参数 ${selected.value.props.length || indexEntry.value.props}` },
  { value: 'slots', label: `插槽 ${selected.value.slots.length || indexEntry.value.slotCount}` },
  { value: 'events', label: `事件 ${selected.value.events.length || indexEntry.value.events}` },
  { value: 'api', label: '完整 API' },
  { value: 'guide', label: '接入说明' },
])
const tab = ref('params')
const commandWrap = ref<HTMLElement | null>(null)
const requestedComponent = computed(() => typeof route.query.component === 'string' ? route.query.component : '')
const indexEntry = computed(() => componentIndexList.find(item => item.name === requestedComponent.value) || componentIndexList.find(item => item.name === 'ReButton')!)

/** 完整契约按组件懒加载（见 docs.plugin.ts 的 virtual:re-component-meta:*）。 */
const metaCache = new Map<string, DocMeta>()
const metaPromise = new Map<string, Promise<DocMeta | undefined>>()
const EMPTY_META: DocMeta = {
  name: '', source: '', note: '', readme: '', props: [], events: [], slots: [],
  slotDetails: [], methods: [], structures: [], passthrough: [],
}
function placeholderMeta(entry?: DocIndexEntry): DocMeta {
  if (!entry) return { ...EMPTY_META }
  return {
    ...EMPTY_META,
    name: entry.name,
    source: entry.source,
    note: entry.note,
    slots: entry.slots,
    passthrough: entry.passthrough,
  }
}
function loadComponentMeta(name: string): Promise<DocMeta | undefined> {
  const cached = metaCache.get(name)
  if (cached) return Promise.resolve(cached)
  const pending = metaPromise.get(name)
  if (pending) return pending
  const promise = loadMeta(name).then((meta) => {
    if (meta) metaCache.set(name, meta)
    metaPromise.delete(name)
    return meta
  }).catch((error) => {
    metaPromise.delete(name)
    throw error
  })
  metaPromise.set(name, promise)
  return promise
}

/** 当前组件完整契约（懒加载）；未加载时用索引条目占位，保证目录/标题先渲染。 */
const selected = ref<DocMeta>(placeholderMeta(indexEntry.value))
const metaLoading = ref(false)
const metaError = ref('')
const guide = computed(() => guides[selected.value.name])
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  const matchingAlias = Boolean(query) && [...compatibilityAliases.keys()].some(name => name.toLowerCase().includes(query))
  return componentIndexList.filter(item => {
    // Compatibility names remain routable and searchable, but do not create a
    // second default card beside their canonical implementation.
    if (compatibilityAliases.has(item.name) && !matchingAlias && item.name !== requestedComponent.value) return false
    const haystack = `${item.name} ${guides[item.name]?.title ?? ''} ${categories.get(item.name) ?? ''} ${examples.get(item.name)?.note ?? ''}`.toLowerCase()
    return haystack.includes(query)
  })
})
/** 分类口径与侧栏分组一致：未分类组件统一归「其他组件」组，面包屑与预览眉标同用该回退，避免目录与面包屑对不上。 */
function categoryOf(name: string): string {
  return categories.get(name) || '其他组件'
}

const groups = computed(() => [...new Set(filtered.value.map(item => categoryOf(item.name)))].map(title => ({ title, items: filtered.value.filter(item => categoryOf(item.name) === title) })))
// 徽标口径 = 侧栏默认可见的组件数；兼容别名默认不单列，计数时排除，避免「数字对不上列表」。
const componentCount = computed(() => componentIndexList.filter(item => !compatibilityAliases.has(item.name)).length)
const controls = computed(() => selected.value.props.filter(prop => `${prop.name} ${prop.description} ${prop.type}`.toLowerCase().includes(propSearch.value.trim().toLowerCase())))
/**
 * 参数分组（方案 3「参数工作台」）：按语义把完整 props 分组折叠，组内顺序保持源码声明顺序；
 * 值域组在最前并默认展开，其余组默认展开到首屏可达（参数不多时全部展开）。
 */
interface PropGroup { id: string; title: string; props: DocProp[] }
const PROP_GROUPS: Array<{ id: string; title: string; match: (name: string) => boolean }> = [
  { id: 'binding', title: '绑定与值', match: (name) => /^(modelValue|model|value|page|currentPage|pageSize|total|visible|open)$/i.test(name) },
  { id: 'range', title: '值域与步进', match: (name) => /^(min|max|step|stepStrictly|precision|decimal|decimals|total)$/i.test(name) },
  { id: 'state', title: '状态与可用性', match: (name) => /^(disabled|readonly|loading|clearable|closable|required)$/i.test(name) },
  { id: 'appearance', title: '外观与布局', match: (name) => /^(layout|size|type|controls|controlsPosition|prefix|suffix|placeholder|height|width|border|shape|variant|density)$/i.test(name) },
]
const propGroups = computed<PropGroup[]>(() => {
  const byId = new Map(PROP_GROUPS.map(group => [group.id, { ...group, props: [] as DocProp[] }]))
  const rest: DocProp[] = []
  for (const prop of controls.value) {
    const group = PROP_GROUPS.find(item => item.match(prop.name))
    if (group) byId.get(group.id)!.props.push(prop)
    else rest.push(prop)
  }
  const groups: PropGroup[] = [...byId.values()].filter(group => group.props.length)
  if (rest.length) groups.push({ id: 'other', title: '其它参数', props: rest })
  return groups
})
const collapsedGroups = ref<Set<string>>(new Set())
function toggleGroup(id: string) {
  const next = new Set(collapsedGroups.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsedGroups.value = next
}
/** 当前预览的派生配置摘要（预览舞台下方的状态条用）。 */
const configSummary = computed(() => {
  const parts: string[] = []
  const pick = (key: string) => (ownsValue(key) ? values[key] : undefined)
  const range = [pick('min'), pick('max')].filter(value => value !== undefined).map(value => String(value))
  if (range.length === 2) parts.push(`范围 ${range[0]} – ${range[1]}`)
  if (pick('step') !== undefined) parts.push(`步长 ${String(pick('step'))}`)
  if (pick('precision') !== undefined) parts.push(`精度 ${String(pick('precision'))} 位`)
  if (pick('layout') !== undefined) parts.push(`布局 ${String(pick('layout'))}`)
  if (pick('size') !== undefined) parts.push(`尺寸 ${String(pick('size'))}`)
  return parts.join(' · ')
})
const relatedComponents = computed(() => componentRelations.get(selected.value.name) || [])
const requiredMissingProps = computed(() => selected.value.props.filter(prop => prop.required && (values[prop.name] === undefined || values[prop.name] === null || values[prop.name] === '') && !functionSources[prop.name]?.trim() && defaultValue(prop) === undefined))
const editableSlots = computed(() => [...new Set([...selected.value.slots, ...(selected.value.name === 'ReTab' ? ['overview', 'settings'] : []), ...(selected.value.name === 'ReSplitLayout' ? ['panel'] : [])])].filter(slot => /^[A-Za-z][\w-]*$/.test(slot)))
const values = reactive<Record<string, unknown>>({})
const slots = reactive<Record<string, string>>({})
const functionSources = reactive<Record<string, string>>({})
const jsonErrors = reactive<Record<string, string>>({})
const jsonModes = reactive<Record<string, boolean>>({})
const target = shallowRef<Component>()
const loading = ref(false)
const loadSlow = ref(false)
const failure = ref('')
const activity = ref('')
const copied = ref(false)
const eventHistory = ref<Array<{ name: string; detail: string }>>([])
const previewRevision = ref(0)
const previewBlocked = computed(() => selected.value.name === 'ReKit' || selected.value.name === 'ReElementPicker' || Boolean(requirements[selected.value.name]))
const overlay = computed(() => Boolean(OVERLAY_MODEL_KEY[selected.value.name]))
const slotDraft = computed(() => parseSlotDraft(slots.default || ''))
const slotChildren = computed(() => slotDraft.value.children)
const slotJsonError = computed(() => slotDraft.value.error)
const code = computed(() => exampleCode(selected.value.name, values, slots, selected.value.events, functionSources))

let generation = 0
let copyTimer: ReturnType<typeof setTimeout> | undefined
let loadingTimer: ReturnType<typeof setTimeout> | undefined
let slowTimer: ReturnType<typeof setTimeout> | undefined

function pick(name: string) {
  void router.replace({ query: { ...route.query, component: name } })
}

/** 页面示例入口：登录页模板（独立路由，不混入组件目录） */
function openLoginDemo(): void {
  void router.push({ path: '/login-demo' })
}

/** 专项展厅入口（大屏、总览、设计对比等，与 router 的 showcaseLinks 同源） */
function openShowcase(path: string): void {
  void router.push({ path })
}

function ownsValue(key: string) {
  return Object.prototype.hasOwnProperty.call(values, key)
}

function defaultValue(prop: DocProp): unknown {
  const value = prop.default?.trim()
  if (!value) return undefined
  try {
    return JSON.parse(value)
  } catch {
    const singleQuoted = value.match(/^'((?:\\.|[^'])*)'$/s)
    if (singleQuoted) return singleQuoted[1].replaceAll("\\'", "'").replaceAll('\\\\', '\\')
    const emptyFactory = value.match(/^\(\s*\)\s*=>\s*(\[\s*\]|\{\s*\})$/)
    if (emptyFactory) return JSON.parse(emptyFactory[1])
    return undefined
  }
}

function controlValue(prop: DocProp): unknown {
  if (ownsValue(prop.name)) return values[prop.name]
  const fallback = defaultValue(prop)
  if (fallback !== undefined) return fallback
  if (prop.options.length) return prop.options[0].value
  if (/\b(boolean|Boolean|true|false)\b/.test(prop.type)) return false
  if (/\bDate\b/.test(prop.type)) return ''
  if (/\b(number|Number)\b/.test(prop.type)) return 0
  if (/\[\]|\b(Array|ReadonlyArray)\b/.test(prop.type)) return []
  if (/\b(object|Object|Record|Map|Set)\b|^\s*\{/.test(prop.type)) return {}
  return ''
}

function controlKind(prop: DocProp): 'options' | 'boolean' | 'number' | 'date' | 'json' | 'function' | 'text' {
  if (prop.options.length) return 'options'
  if (typeof values[prop.name] === 'function' || /^\s*\(*\s*(?:<[^>]*>\s*)?\([^)]*\)\s*=>|\bFunction\b/.test(prop.type)) return 'function'
  if (jsonModes[prop.name]) return 'json'
  const value = ownsValue(prop.name) ? values[prop.name] : defaultValue(prop)
  // 联合类型按实际草稿选控件，不能把 string | boolean 的文本误判为开关。
  if (value instanceof Date) return 'date'
  if (Array.isArray(value) || value !== null && typeof value === 'object') return 'json'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'string') return /\bDate\b/.test(prop.type) && !/\bstring\b/i.test(prop.type) ? 'date' : 'text'
  if (Array.isArray(values[prop.name]) || typeof values[prop.name] === 'object' && values[prop.name] !== null && !(values[prop.name] instanceof Date) || /^\s*\{|^\s*(?:ReadonlyArray|Array)</.test(prop.type)) return 'json'
  if (/\b(boolean|Boolean|true|false)\b/.test(prop.type)) return 'boolean'
  if (/\bDate\b/.test(prop.type)) return 'date'
  if (/\b(number|Number)\b/.test(prop.type) && !/\b(string|String)\b/.test(prop.type) || typeof values[prop.name] === 'number') return 'number'
  if (typeof values[prop.name] === 'object' && values[prop.name] !== null || /\[\]|\b(Array|ReadonlyArray|Record|Map|Set|object|Object)\b|^\s*\{/.test(prop.type)) return 'json'
  return 'text'
}

function canToggleJson(prop: DocProp) {
  return prop.type.includes('|') && !prop.options.length && controlKind(prop) !== 'function'
}

function toggleJson(prop: DocProp) {
  jsonModes[prop.name] = !jsonModes[prop.name]
  delete jsonErrors[prop.name]
}

function dateInputValue(prop: DocProp) {
  return localDateInput(controlValue(prop))
}

function jsonInputValue(prop: DocProp) {
  const value = controlValue(prop)
  return JSON.stringify(value, null, 2) ?? 'null'
}

function displayValue(value: unknown) {
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

async function load() {
  const ticket = ++generation
  const name = indexEntry.value.name
  previewRevision.value++
  clearTimeout(loadingTimer)
  clearTimeout(slowTimer)
  loadSlow.value = false
  target.value = undefined
  loading.value = true
  slowTimer = setTimeout(() => { if (ticket === generation) loadSlow.value = true }, 5000)
  metaLoading.value = true
  metaError.value = ''
  failure.value = ''
  activity.value = ''
  apiSearch.value = ''
  propSearch.value = ''
  copied.value = false
  eventHistory.value = []
  collapsedGroups.value = new Set()
  Object.keys(values).forEach(key => delete values[key])
  Object.keys(slots).forEach(key => delete slots[key])
  Object.keys(functionSources).forEach(key => delete functionSources[key])
  Object.keys(jsonErrors).forEach(key => delete jsonErrors[key])
  Object.keys(jsonModes).forEach(key => delete jsonModes[key])

  // 完整契约按组件懒加载：先用索引占位渲染目录/标题，契约到位后再初始化参数草稿。
  selected.value = metaCache.get(name) ?? placeholderMeta(indexEntry.value)
  let meta: DocMeta | undefined
  try {
    meta = await loadComponentMeta(name)
  } catch (error) {
    if (ticket === generation) {
      metaError.value = error instanceof Error ? error.message : String(error)
      metaLoading.value = false
      loading.value = false
      loadSlow.value = false
      clearTimeout(slowTimer)
    }
    return
  }
  if (ticket !== generation) return
  if (meta) selected.value = meta
  metaLoading.value = false

  const example = examples.get(name)
  Object.assign(values, cloneExample(example?.props || {}))
  for (const prop of selected.value.props) {
    if (!ownsValue(prop.name)) {
      const value = defaultValue(prop)
      if (value !== undefined && ['disabled', 'loading', 'clearable'].includes(prop.name)) values[prop.name] = value
    }
    const value = values[prop.name]
    if (typeof value === 'function') functionSources[prop.name] = exampleFunctionSources[name]?.[prop.name] ?? value.toString()
  }

  for (const slot of editableSlots.value) slots[slot] = ''
  if (example?.children) slots.default = JSON.stringify(cloneExample(example.children), null, 2)
  else if (example?.slot) slots.default = example.slot
  if (name === 'ReCarousel') slots.default = '{{ item }}'
  if (name === 'ReTabs' && !slots.default) slots.default = '这个页签的内容将随当前选择切换。'
  if (name === 'ReSplitLayout') slots.panel = '{{ activeTab.label }} 面板，可拖拽调整宽度。'
  if (name === 'ReTab') {
    slots.overview = '这里是概览内容，点击设置切换页签。'
    slots.settings = '这里是设置内容。'
  }
  if (name === 'ReKit' || name === 'ReElementPicker' || requirements[name]) {
    loading.value = false
    loadSlow.value = false
    clearTimeout(slowTimer)
    return
  }

  try {
    const module = await components[name]()
    if (ticket === generation) target.value = module.default
  } catch (error) {
    if (ticket === generation) failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    if (ticket === generation) { loading.value = false; loadSlow.value = false; clearTimeout(slowTimer) }
  }
}

watch(() => indexEntry.value.name, (name) => {
  if (tab.value === 'code') tab.value = 'params'
  void load()
  // 未知 component 时视图回落到 ReButton，URL 同步纠正，避免地址栏与内容不一致。
  const requested = requestedComponent.value
  if (requested && requested !== name) void router.replace({ query: { ...route.query, component: name } })
}, { immediate: true })

function update(key: string, value: unknown) {
  values[key] = value
  activity.value = `${key} = ${displayValue(value)}`
}

function updateSlotChild(path: number[], key: string, value: unknown) {
  try {
    const children = JSON.parse(slots.default || '[]') as DemoNode[]
    let node: DemoNode | undefined = children[path[0]]
    for (const segment of path.slice(1)) node = node?.children?.[segment]
    if (!node) return
    node.props ||= {}
    node.props[key] = value
    slots.default = JSON.stringify(children, null, 2)
    activity.value = `${node.name}.${key} 已同步到组合插槽`
  } catch {
    return
  }
}

function optionIndex(prop: DocProp) {
  const index = prop.options.findIndex(option => Object.is(option.value, controlValue(prop)))
  return index < 0 ? undefined : index
}

function updateOption(prop: DocProp, value: unknown) {
  const index = Number(value)
  const option = prop.options[index]
  if (option) update(prop.name, option.value)
}

function updateDate(prop: DocProp, draft: unknown) {
  const value = String(draft ?? '')
  update(prop.name, value ? new Date(`${value}T00:00:00`) : undefined)
}

function valueSource(prop: DocProp) {
  return ownsValue(prop.name) ? '当前草稿' : prop.default !== null ? '组件默认' : '未传入'
}

/** 选项保留原始值类型；模板事件直接传入 $event，不返回尚未执行的回调。 */
function optionChoices(prop: DocProp): Array<{ label: string; value: number }> {
  return prop.options.map((option, index) => ({ label: option.label || '空字符串', value: index }))
}

/** 必填项提示文案：在脚本侧拼装，避免模板内联 .map 回调丢类型 */
function missingPropNames(): string {
  return requiredMissingProps.value.map(prop => prop.name).join('、')
}

function recordEvent(name: string, args: unknown[]) {
  eventHistory.value.unshift({ name, detail: displayValue(args) })
  if (eventHistory.value.length > 30) eventHistory.value.length = 30
  activity.value = `${name}(${displayValue(args)})`
}

function updateJson(key: string, text: string) {
  try {
    values[key] = JSON.parse(text)
    delete jsonErrors[key]
    activity.value = `${key} 已更新`
  } catch {
    jsonErrors[key] = 'JSON 格式无效；实时预览和生成代码保留上次有效值。'
  }
}

function updateFunctionSource(key: string, source: string) {
  functionSources[key] = source
  activity.value = `${key} 的代码草稿已更新；页面不会执行输入的回调代码。`
}

function resetProp(prop: DocProp) {
  const sample = examples.get(selected.value.name)?.props || {}
  if (Object.prototype.hasOwnProperty.call(sample, prop.name)) values[prop.name] = cloneExample(sample[prop.name])
  else delete values[prop.name]
  const value = values[prop.name]
  if (typeof value === 'function') functionSources[prop.name] = exampleFunctionSources[selected.value.name]?.[prop.name] ?? value.toString()
  else delete functionSources[prop.name]
  delete jsonErrors[prop.name]
  delete jsonModes[prop.name]
  activity.value = `${prop.name} 已恢复示例值`
}

function showLoading() {
  values.loading = true
  clearTimeout(loadingTimer)
  loadingTimer = setTimeout(() => { values.loading = false }, 2000)
}

async function copy() {
  try {
    await navigator.clipboard.writeText(code.value)
    copied.value = true
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { copied.value = false }, 1600)
  } catch {
    activity.value = '复制未成功，请选择代码手动复制。'
  }
}

function darkToggle() {
  const dark = document.documentElement.classList.toggle('dark')
  document.documentElement.setAttribute('data-vxe-ui-theme', dark ? 'dark' : 'light')
}

/** 键盘优先目录：↑/↓ 切换当前组件、数字 1–9 跳组（各组首个组件）、Ctrl/⌘ K 聚焦搜索。焦点在输入类控件时不劫持。 */
function onKeydown(e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey) {
    if (e.key.toLowerCase() === 'k') {
      e.preventDefault()
      ;(commandWrap.value?.querySelector('input') as HTMLInputElement | null)?.focus()
    }
    return
  }
  if (e.altKey || e.shiftKey) return
  const target = e.target
  if (target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return
  const flat = groups.value.flatMap(group => group.items)
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!flat.length) return
    e.preventDefault()
    const delta = e.key === 'ArrowDown' ? 1 : -1
    const index = flat.findIndex(item => item.name === selected.value.name)
    const next = index < 0 ? (delta === 1 ? flat[0] : flat[flat.length - 1]) : flat[(index + delta + flat.length) % flat.length]
    pick(next.name)
  } else if (/^[1-9]$/.test(e.key)) {
    const group = groups.value[Number(e.key) - 1]
    if (group?.items.length) {
      e.preventDefault()
      pick(group.items[0].name)
    }
  }
}

onMounted(() => { window.addEventListener('keydown', onKeydown) })

onBeforeUnmount(() => {
  ++generation
  clearTimeout(copyTimer)
  clearTimeout(loadingTimer)
  clearTimeout(slowTimer)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="docs-cmd">
    <header class="cmd-bar">
      <span class="cmd-bar__logo" aria-hidden="true">Re</span>
      <div class="cmd-bar__title"><strong>Vue 组件文档</strong><small>独立开发环境 · Vite</small></div>
      <span class="cmd-bar__count" :title="`已安装组件 ${componentIndexList.length} 个，含 ${componentIndexList.length - componentCount} 个兼容别名（默认不在目录单列）`">{{ componentCount }}</span>
      <div class="cmd-bar__crumb"><span>{{ categoryOf(selected.name) }}</span><b>{{ selected.name }}</b></div>
      <span ref="commandWrap" class="cmd-bar__search">
        <ReInput v-model="search" aria-label="搜索组件" placeholder="搜索组件 / 分类" clearable />
        <span class="cmd-kbd" aria-hidden="true">Ctrl K</span>
      </span>
      <div class="cmd-bar__actions">
        <ReButton layout="el" @click="openShowcase('/overview')">组件总览</ReButton>
        <ReButton layout="el" @click="openShowcase('/bigscreen')">大屏展厅</ReButton>
        <ReButton layout="el" @click="openLoginDemo">登录页示例</ReButton>
        <ReButton layout="el" @click="darkToggle">切换明暗</ReButton>
      </div>
    </header>

    <div class="cmd-body">
      <nav class="cmd-list" aria-label="组件目录">
        <section v-for="group in groups" :key="group.title">
          <h2>{{ group.title }}</h2>
          <ReButton v-for="item in group.items" :key="item.name" layout="el" text class="docs-item" :class="{ active: selected.name === item.name }" :aria-current="selected.name === item.name ? 'page' : undefined" @click="pick(item.name)">
            <span class="docs-item__name">{{ guides[item.name]?.title || item.name }}<small>{{ item.name }}</small></span><span v-if="compatibilityAliases.has(item.name)" class="docs-item__badge">兼容</span>
          </ReButton>
        </section>
        <p v-if="!filtered.length" class="docs-muted">没有找到组件，试试其他关键词。</p>
        <section class="cmd-list__showcase">
          <h2>专项展厅</h2>
          <RouterLink v-for="link in showcaseLinks" :key="link.path" :to="link.path" class="docs-showcase__link">
            <span class="docs-item__name">{{ link.label }}</span>
          </RouterLink>
        </section>
        <div class="cmd-list__keys">
          <p><span class="cmd-kbd">↑</span><span class="cmd-kbd">↓</span> 切换 · <span class="cmd-kbd">Enter</span> 打开</p>
          <p><span class="cmd-kbd">1</span>–<span class="cmd-kbd">7</span> 跳组 · <span class="cmd-kbd">Ctrl</span><span class="cmd-kbd">K</span> 聚焦搜索</p>
        </div>
      </nav>

      <main class="cmd-main">
        <!-- 方案 3「参数工作台」：左侧参数面板（按组折叠）+ 右侧大预览舞台，底部固定代码带；
             插槽/事件/API/说明收进参数面板顶部的同一行页签，避免再占用预览高度。 -->
        <div class="bench">
          <aside class="bench-params" aria-label="参数工作台">
            <header class="bench-params__head">
              <div class="bench-params__tabs">
                <ReSegmented v-model="tab" :options="panelOptions" aria-label="参数工作台页签" size="small" />
              </div>
              <p class="bench-params__note">{{ guide?.selection || guide?.purpose || examples.get(selected.name)?.note || '在左侧调整参数，右侧预览与下方代码实时更新。' }}</p>
              <p v-if="metaLoading" class="docs-muted" role="status">正在加载该组件的完整契约…</p>
              <p v-else-if="metaError" class="docs-control__error" role="alert">契约加载失败：{{ metaError }}</p>
            </header>

            <div class="bench-params__body">
              <div v-if="tab === 'params'" class="bench-params__panel">
                <ReInput v-model="propSearch" placeholder="筛选参数名称 / 说明" aria-label="筛选参数" clearable />
                <section v-for="group in propGroups" :key="group.id" class="bench-group">
                  <button type="button" class="bench-group__head" :aria-expanded="!collapsedGroups.has(group.id)" @click="toggleGroup(group.id)">
                    <span>{{ group.title }}</span><small>{{ group.props.length }} 项</small><span class="bench-group__caret" aria-hidden="true">{{ collapsedGroups.has(group.id) ? '▸' : '▾' }}</span>
                  </button>
                  <div v-show="!collapsedGroups.has(group.id)" class="bench-group__body">
                    <div v-for="prop in group.props" :key="prop.name" class="bench-control">
                      <div class="bench-control__label">
                        <span>{{ prop.name }}<small v-if="prop.required" class="docs-required">必填</small></span>
                        <span class="bench-control__actions">
                          <ReButton v-if="canToggleJson(prop)" layout="el" link size="small" :aria-label="`${prop.name} ${jsonModes[prop.name] ? '表单编辑' : 'JSON 编辑'}`" @click="toggleJson(prop)">{{ jsonModes[prop.name] ? '表单' : 'JSON' }}</ReButton>
                          <ReButton layout="el" link size="small" @click="resetProp(prop)">恢复</ReButton>
                        </span>
                      </div>
                      <ReSegmented v-if="controlKind(prop) === 'options' && prop.options.length === 2" :model-value="optionIndex(prop)" :options="optionChoices(prop)" :aria-label="prop.name" block @update:model-value="updateOption(prop, $event)" />
                      <ReSelect v-else-if="controlKind(prop) === 'options'" :model-value="optionIndex(prop)" :options="optionChoices(prop)" :aria-label="prop.name" filterable @update:model-value="updateOption(prop, $event)" />
                      <ReSegmented v-else-if="controlKind(prop) === 'boolean'" :model-value="Boolean(controlValue(prop))" :options="booleanOptions" :aria-label="prop.name" block @update:model-value="update(prop.name, $event)" />
                      <ReInputNumber v-else-if="controlKind(prop) === 'number'" :model-value="controlValue(prop) as number" :aria-label="prop.name" @update:model-value="update(prop.name, $event)" />
                      <ReInput v-else-if="controlKind(prop) === 'date'" type="date" :aria-label="prop.name" :model-value="dateInputValue(prop)" @update:model-value="updateDate(prop, $event)" />
                      <ReInput v-else-if="controlKind(prop) === 'json'" type="textarea" :aria-label="prop.name" :model-value="jsonInputValue(prop)" :rows="4" spellcheck="false" @change="updateJson(prop.name, String($event ?? ''))" />
                      <ReInput v-else-if="controlKind(prop) === 'function'" type="textarea" :aria-label="`${prop.name} 函数源码`" :model-value="functionSources[prop.name] || (values[prop.name] as Function | undefined)?.toString() || ''" :rows="4" spellcheck="false" @update:model-value="updateFunctionSource(prop.name, String($event ?? ''))" />
                      <ReInput v-else :aria-label="prop.name" :model-value="String(controlValue(prop) ?? '')" :placeholder="prop.required ? '此参数为必填项' : '使用组件默认值'" @update:model-value="update(prop.name, $event)" />
                      <small class="bench-control__meta" :title="prop.type">{{ valueSource(prop) }} · {{ prop.type }}<template v-if="prop.default !== null"> · 默认 {{ prop.default }}</template></small>
                      <small v-if="prop.description" class="bench-control__desc">{{ prop.description }}</small>
                      <small v-if="controlKind(prop) === 'function'" class="docs-control__hint">代码草稿只写入生成结果；预览保留示例中的回调。</small>
                      <small v-if="jsonModes[prop.name]" class="docs-control__hint">按声明的联合类型输入 JSON 值，如字符串需加双引号；失焦后同步预览与代码。</small>
                      <small v-if="jsonErrors[prop.name]" class="docs-control__error" role="alert">{{ jsonErrors[prop.name] }}</small>
                    </div>
                  </div>
                </section>
                <p v-if="!controls.length" class="docs-muted">没有匹配的公开参数。</p>
              </div>

              <div v-else-if="tab === 'slots'" class="bench-params__panel">
                <div class="docs-controls-grid">
                  <div v-for="slot in editableSlots" :key="slot" class="docs-control docs-control--slot">
                    <span>{{ slot === 'default' ? '默认插槽' : `#${slot}` }}</span>
                    <ReInput v-model="slots[slot]" type="textarea" :rows="3" :aria-label="`${slot} 插槽内容`" :placeholder="slot === 'default' ? '文本或组合组件 JSON；留空保留组件默认内容' : '留空保留组件默认内容'" spellcheck="false" />
                    <small v-if="slot === 'default'" class="docs-control__hint">组合 JSON 是静态组件树，节点的 slot 字符串按原文显示；作用域字段替换用于 ReTabs / ReCarousel 的纯文本模式与具名插槽。</small>
                  </div>
                  <p v-if="!editableSlots.length" class="docs-muted">该组件没有可编辑的静态插槽。</p>
                  <p v-if="slotJsonError" class="docs-slot-error" role="alert">{{ slotJsonError }}</p>
                </div>
              </div>

              <section v-else-if="tab === 'events'" class="docs-events" aria-label="交互事件">
                <header class="docs-section-heading"><div><h2>实时事件</h2><p class="docs-muted">文档根据组件公开事件记录实际收到的回调。</p></div><span>{{ eventHistory.length }} 条</span></header>
                <ol v-if="eventHistory.length" class="docs-event-list"><li v-for="(event, index) in eventHistory.slice(0, 6)" :key="`${event.name}-${index}`"><code>{{ event.name }}</code><span>{{ event.detail }}</span></li></ol>
                <p v-else class="docs-muted">尚未触发事件。</p>
              </section>

              <section v-else-if="tab === 'api'" class="docs-api" aria-label="API 参数">
                <ReInput v-model="apiSearch" placeholder="查找参数 / 事件 / 插槽 / 方法 / 配置字段" aria-label="查找完整 API" clearable />
                <DocsApi :meta="selected" :query="apiSearch" />
              </section>

              <section v-else class="docs-guide">
                <h2>接入说明</h2>
                <p>本页由 Vue 3、Vue Router 和 Vite 独立挂载，不装配业务应用路由、侧栏、顶栏或工作台。组件实现来自 <code>@repo/ui</code>，Vue 应用可按需导入单项组件。</p>
                <p>源码：<code>{{ selected.source || 'packages/ui/src/install.ts' }}</code></p>
                <p v-if="requirements[selected.name]" class="docs-muted">{{ requirements[selected.name] }}</p>
                <p v-if="categories.get(selected.name) === 'AI 业务组件'" class="docs-muted">AI 组件需要宿主注入真实服务。文档站不伪造服务结果，业务请求应在完成服务接入后验证。</p>
                <template v-if="guide">
                  <h2>用途与选型</h2><p>{{ guide.selection }}</p>
                  <h2>接入步骤</h2><ol><li v-for="step in guide.setup" :key="step">{{ step }}</li></ol>
                  <h2>场景与参数变化</h2><ul><li v-for="scene in guide.scenarios" :key="scene">{{ scene }}</li></ul>
                </template>
                <h2>最小接入示例</h2><DocsRichText :source="exampleCode(selected.name, examples.get(selected.name)?.props || {}, { default: examples.get(selected.name)?.children ? JSON.stringify(examples.get(selected.name)?.children) : examples.get(selected.name)?.slot || '' }, [], {})" code :language="selected.name === 'ReKit' ? 'typescript' : 'vue'" />
                <h2 v-if="selected.readme">组件原始说明</h2><DocsRichText v-if="selected.readme" :source="selected.readme" />
              </section>
            </div>
          </aside>

          <section class="bench-stage-wrap" aria-label="实时预览">
            <header class="cmd-preview__head">
              <div class="cmd-preview__id">
                <div class="docs-eyebrow">{{ categoryOf(selected.name) }}</div>
                <h1>{{ guide?.title }}<small>{{ selected.name }}</small></h1>
                <p>{{ guide?.purpose || examples.get(selected.name)?.note }}</p>
                <p v-if="compatibilityAliases.get(selected.name)" class="docs-alias-note">兼容入口：与 <ReButton layout="el" link @click="pick(compatibilityAliases.get(selected.name)!)">{{ compatibilityAliases.get(selected.name) }}</ReButton> 共用实现和契约；新代码推荐使用该主入口。</p>
                <nav v-if="relatedComponents.length" class="docs-related" aria-label="相似组件">
                  <span>相关组件</span>
                  <ReButton v-for="relation in relatedComponents" :key="relation.name" layout="el" text @click="pick(relation.name)">
                    <strong>{{ relation.name }}</strong><small>{{ relation.reason }}</small>
                  </ReButton>
                </nav>
              </div>
              <div class="cmd-preview__tools">
                <ReSegmented v-model="previewSurface" :options="surfaceOptions" aria-label="预览背景" size="small" />
                <ReButton layout="el" @click="load">重置示例</ReButton>
              </div>
            </header>
            <p v-if="guide" class="docs-api-note">{{ guide.selection }}</p>
            <div v-if="overlay || selected.name === 'ReLoading'" class="docs-preview-actions">
              <ReButton layout="el" type="primary" @click="overlay ? update(OVERLAY_MODEL_KEY[selected.name] ?? 'modelValue', true) : showLoading()">{{ overlay ? '打开示例' : '展示加载' }}</ReButton>
              <span class="docs-muted">使用实际组件，可以反复打开与关闭</span>
            </div>
            <p v-if="requirements[selected.name]" class="docs-requirement" role="note">{{ requirements[selected.name] }}</p>
            <div class="cmd-preview__stage bench-stage">
              <div class="docs-preview" :class="[{ 'docs-preview--wide': /Table|Chart|Topology|Graph|Three|Map/.test(selected.name) }, `docs-preview--${previewSurface}`]" :aria-busy="loading">
                <span v-if="loading" class="docs-pending" role="status">正在加载组件…<ReButton v-if="loadSlow" layout="el" size="small" @click="load">仍在加载，点此重试</ReButton></span>
                <ReErrorState v-else-if="failure" title="组件未加载" :description="failure" @retry="load" />
                <p v-else-if="previewBlocked" class="docs-requirement">{{ selected.name === 'ReKit' ? 'ReKit 是 Vue 插件而不是页面组件，请在接入说明查看可直接使用的安装入口。' : selected.name === 'ReElementPicker' ? '元素选择器会捕获宿主页面的鼠标操作。为保证文档导航正常，文档页不启动该全局行为；可在业务页面按接入说明启用。' : '该示例需要宿主服务，文档页不会伪造服务或触发业务请求；可通过下方参数与代码草稿完成配置。' }}</p>
                <LiveExample v-else-if="target" :key="selected.name + previewRevision" :component="target" :name="selected.name" :values="values" :slots="slots" :children="slotChildren" :events="selected.events" @update="update" @activity="activity = $event" @component-event="recordEvent" @slot-update="updateSlotChild" />
              </div>
            </div>
            <div class="bench-stage__foot">
              <span class="bench-stage__summary">{{ configSummary || '当前使用示例值（未改动参数）' }}</span>
              <output class="bench-stage__activity" aria-live="polite">{{ activity || (values.modelValue !== undefined ? `modelValue = ${displayValue(values.modelValue)}` : '在左侧改参数，这里同步显示结果。') }}</output>
            </div>
          </section>
        </div>

        <section class="bench-code" aria-label="使用代码">
          <header class="bench-code__head">
            <strong>使用代码</strong>
            <small>随左侧参数实时生成 · 自定义回调以源码形式输出</small>
            <span class="bench-code__actions">
              <ReButton layout="el" type="primary" :disabled="requiredMissingProps.length > 0" @click="copy">{{ copied ? '已复制' : '复制代码' }}</ReButton>
            </span>
          </header>
          <p v-if="requiredMissingProps.length" class="docs-slot-error" role="alert">请先填写必填参数：{{ missingPropNames() }}。当前输出仅供参考，补齐前不可复制。</p>
          <div class="bench-code__body">
            <DocsRichText :source="code" code />
          </div>
        </section>
      </main>
    </div>
  </div>
</template>

<style scoped>
/* ===== 命令架构壳（koi 令牌；按钮操作区统一右对齐） ===== */
.docs-cmd { height:100dvh; min-height:0; overflow:hidden; display:flex; flex-direction:column; background:var(--bg-page); color:var(--text-primary); }
.cmd-bar { flex:none; display:flex; align-items:center; gap:14px; padding:9px 16px; background:var(--bg-container); border-bottom:1px solid var(--border-default); }
.cmd-bar__logo { display:grid; place-items:center; width:34px; height:34px; flex:none; background:var(--brand-500); color:var(--text-inverse); border-radius:var(--radius-md); font-weight:700; font-size:13px; }
.cmd-bar__title strong { display:block; font-size:13px; }.cmd-bar__title small { display:block; font-size:10px; color:var(--text-tertiary); margin-top:2px; }
.cmd-bar__count { font-size:11px; color:var(--text-tertiary); border:1px solid var(--border-default); border-radius:999px; padding:1px 8px; }
.cmd-bar__crumb { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--text-secondary); flex:none; }
.cmd-bar__crumb b { font-size:13px; color:var(--text-primary); }
.cmd-bar__search { flex:1; min-width:180px; max-width:560px; display:flex; align-items:center; gap:8px; }
.cmd-bar__search > :first-child { flex:1; min-width:0; }
.cmd-kbd { flex:none; font:10px ui-monospace,monospace; color:var(--text-tertiary); background:var(--bg-container); border:1px solid var(--border-default); border-bottom-width:2px; border-radius:4px; padding:1px 6px; white-space:nowrap; }
.cmd-bar__actions { margin-left:auto; display:flex; align-items:center; gap:8px; flex:none; flex-wrap:wrap; }
.cmd-body { flex:1; display:grid; grid-template-columns:272px minmax(0,1fr); min-height:0; }
.cmd-list { background:var(--bg-container); border-right:1px solid var(--border-default); overflow:auto; padding:4px 10px 16px; display:flex; flex-direction:column; }
.cmd-list h2 { margin:18px 8px 6px; font-size:11px; color:var(--text-tertiary); letter-spacing:.08em; font-weight:600; }
.cmd-list__showcase { border-top:1px dashed var(--border-default); margin-top:10px; padding-top:6px; flex:none; }
.cmd-list__keys { position:sticky; bottom:0; background:var(--bg-container); border-top:1px solid var(--border-subtle); padding:10px 8px 2px; margin-top:auto; flex:none; }
.cmd-list__keys p { display:flex; align-items:center; gap:5px; font-size:10.5px; color:var(--text-tertiary); line-height:2.1; flex-wrap:wrap; }
.cmd-main { min-width:0; min-height:0; display:flex; flex-direction:column; }
/* 参数工作台（方案 3）：左参数面板 + 右预览 + 底部代码带 */
.bench { flex:1; min-height:0; display:grid; grid-template-columns:340px minmax(0,1fr); }
.bench-params { min-height:0; display:flex; flex-direction:column; background:var(--bg-container); border-right:1px solid var(--border-default); }
.bench-params__head { flex:none; display:flex; flex-direction:column; gap:8px; padding:10px 12px; border-bottom:1px solid var(--border-subtle); }
.bench-params__note { margin:0; font-size:11.5px; line-height:1.6; color:var(--text-secondary); }
.bench-params__body { flex:1; min-height:0; overflow:auto; padding:10px 12px 14px; }
.bench-params__panel { display:flex; flex-direction:column; gap:8px; }
.bench-group { border:1px solid var(--border-subtle); border-radius:var(--radius-md); background:var(--bg-container); }
.bench-group__head { width:100%; display:flex; align-items:center; gap:8px; padding:8px 10px; background:transparent; border:0; color:var(--text-primary); font-size:12px; font-weight:600; cursor:pointer; text-align:left; }
.bench-group__head small { color:var(--text-tertiary); font-weight:400; font-size:10.5px; }
.bench-group__caret { margin-left:auto; color:var(--text-tertiary); font-size:10px; }
.bench-group__body { display:flex; flex-direction:column; gap:10px; padding:0 10px 12px; }
.bench-control { display:flex; flex-direction:column; gap:6px; min-width:0; font-size:12px; color:var(--text-secondary); }
.bench-control :deep(.el-select),.bench-control :deep(.el-input-number),.bench-control :deep(.rm-number),.bench-control :deep(.re-input) { width:100%; }
.bench-control__label { display:flex; justify-content:space-between; align-items:center; gap:8px; }
.bench-control__label>span:first-child { display:flex; align-items:center; gap:6px; color:var(--text-primary); font-weight:500; overflow-wrap:anywhere; }
.bench-control__actions { flex:none; display:flex; align-items:center; gap:2px; }
.bench-control__meta { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-tertiary); font-size:10.5px; }
.bench-control__desc { color:var(--text-secondary); line-height:1.6; white-space:normal; }
.bench-stage-wrap { min-width:0; min-height:0; display:flex; flex-direction:column; gap:10px; padding:14px 18px 10px; background:var(--bg-page); }
.bench-stage { flex:1; min-height:220px; }
.bench-stage__foot { flex:none; display:flex; align-items:center; justify-content:space-between; gap:14px; padding:8px 12px; background:var(--bg-container); border:1px solid var(--border-subtle); border-radius:var(--radius-md); font-size:11.5px; }
.bench-stage__summary { color:var(--brand-600); font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.bench-stage__activity { color:var(--text-tertiary); overflow-wrap:anywhere; text-align:right; }
.bench-code { flex:none; display:flex; flex-direction:column; border-top:1px solid var(--border-default); background:var(--bg-fill); max-height:230px; }
.bench-code__head { flex:none; display:flex; align-items:center; gap:10px; padding:7px 14px; }
.bench-code__head strong { font-size:12px; color:var(--text-primary); }
.bench-code__head small { color:var(--text-tertiary); font-size:11px; }
.bench-code__actions { margin-left:auto; display:flex; align-items:center; }
.bench-code__body { flex:1; min-height:0; overflow:auto; padding:0 14px 8px; }
.bench-code__body :deep(pre) { margin:0; }
@media(max-width:900px) { .bench { grid-template-columns:minmax(0,1fr); } .bench-params { border-right:0; border-bottom:1px solid var(--border-default); max-height:46dvh; } .bench-code { max-height:150px; } }
.cmd-preview__head { display:flex; align-items:flex-start; justify-content:space-between; gap:14px; }
.cmd-preview__id { min-width:0; }
.docs-eyebrow { color:var(--brand-500); font-size:12px; }
.cmd-preview__id h1 { font-size:20px; letter-spacing:-.03em; margin:4px 0; font-weight:700; }
.cmd-preview__id h1 small { font-size:13px; color:var(--text-tertiary); font-weight:400; letter-spacing:0; margin-left:7px; }
.cmd-preview__id p { font-size:12px; color:var(--text-secondary); line-height:1.6; margin:4px 0 0; }
.cmd-preview__tools { display:flex; align-items:center; gap:10px; flex:none; }
.cmd-preview__stage { flex:1; min-height:0; position:relative; overflow:auto; background:var(--bg-container); border:1px solid var(--border-default); border-radius:var(--radius-lg); }
.cmd-preview__stage .docs-preview { width:100%; height:100%; min-height:0; border:0; border-radius:0; padding:26px; }
@media(max-width:1120px) { .cmd-body { grid-template-columns:240px minmax(0,1fr); } .cmd-feed { display:none; } }
@media(max-width:900px) { .cmd-body { grid-template-columns:minmax(0,1fr); } .cmd-list { display:none; } .cmd-bar__crumb { display:none; } }
@media(max-width:640px) { .cmd-bar { flex-wrap:wrap; row-gap:8px; } .cmd-bar__search { order:5; flex-basis:100%; max-width:none; } .bench-stage-wrap { padding:12px 12px 8px; } .cmd-panel__params .docs-controls-grid { grid-template-columns:minmax(0,1fr); } }
/* ===== 内容区复用规则（与旧版同源，仅换壳） ===== */
.docs-item { display:flex; align-items:center; justify-content:flex-start; gap:8px; width:100%; border:0; padding:9px 12px; background:transparent; color:var(--text-secondary); text-align:left; font:inherit; font-size:13px; cursor:pointer; border-radius:var(--radius-sm); }
.docs-item > span:first-child { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.docs-item > span:last-child { margin-left:auto; }
.docs-item:hover { background:var(--bg-hover); }
.docs-item.active { color:var(--brand-500); background:var(--brand-50); font-weight:600; }
.docs-item small { color:var(--text-tertiary); font-size:10px; }
.docs-item.active small { color:var(--brand-500); }
.docs-item__badge { flex:none; padding:2px 6px; border:1px solid var(--border-default); border-radius:999px; color:var(--text-tertiary); font-size:10px; font-weight:500; line-height:1.2; }
.docs-showcase__link { display:flex; align-items:center; gap:8px; padding:9px 12px; border-radius:var(--radius-sm); color:var(--text-secondary); font-size:13px; text-decoration:none; }
.docs-showcase__link .docs-item__name { min-width:0; }
.docs-showcase__link:hover { background:var(--bg-hover); color:var(--text-primary); }
.docs-showcase__link:focus-visible { outline:2px solid var(--brand-500); outline-offset:-2px; }
.docs-alias-note { margin-top:-10px!important; color:var(--text-tertiary)!important; }
.docs-alias-note button { border:0; padding:0; background:transparent; color:var(--brand-500); font:inherit; cursor:pointer; }
.docs-related { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-top:8px; }
.docs-related>span { color:var(--text-tertiary); font-size:11px; }
.docs-related button { display:flex; align-items:center; gap:7px; padding:5px 9px; border:1px solid var(--border-default); border-radius:var(--radius-sm); background:var(--bg-container); color:var(--text-primary); cursor:pointer; }
.docs-related button:hover { border-color:var(--brand-500); background:var(--bg-hover); }
.docs-related strong { color:var(--brand-500); font-size:11px; }
.docs-related small { color:var(--text-tertiary); font-size:10px; }
.docs-section-heading { display:flex; align-items:center; justify-content:space-between; gap:16px; }
.docs-section-heading p { margin:7px 0 0; }
.cmd-main h2 { font-size:16px; font-weight:600; margin:0 0 14px; }
.cmd-main h2 span { font-size:12px; color:var(--text-tertiary); font-weight:400; }
.docs-preview { min-height:190px; display:flex; align-items:center; justify-content:center; position:relative; padding:24px 0; min-width:0; box-sizing:border-box; }
.docs-preview>* { max-width:100%; }
.docs-preview--wide { display:block; }
.docs-preview :deep(.re-loader) { min-height:160px; width:100%; }
.docs-preview :deep(.re-image-compare) { height:260px; }
.docs-preview :deep(.re-input),.docs-preview :deep(.el-select),.docs-preview :deep(.re-select) { width:min(340px,100%); }
.docs-preview--container { background:var(--bg-container); }
.docs-preview--page { background:var(--bg-page); }
.docs-preview--fill { background:var(--bg-fill); }
.docs-preview-actions { display:flex; gap:12px; align-items:center; }
.docs-controls-grid { display:grid; grid-template-columns:minmax(0,1fr); gap:14px 24px; margin-top:12px; }
.docs-controls-grid--2 { grid-template-columns:repeat(2,minmax(0,1fr)); }
.docs-control { display:flex; flex-direction:column; align-items:stretch; gap:7px; font-size:12px; color:var(--text-secondary); min-width:0; }
.docs-control__label { display:flex; justify-content:space-between; align-items:center; gap:8px; }
.docs-control__label>span { display:flex; align-items:center; gap:6px; overflow-wrap:anywhere; }
.docs-control :deep(.el-select),.docs-control :deep(.el-input-number),.docs-control :deep(.rm-number) { width:100%; }
.docs-control__type { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-tertiary); }
.docs-control__description,.docs-control__hint { white-space:normal; line-height:1.7; color:var(--text-secondary); }
.docs-control__hint { color:var(--text-tertiary); }
.docs-control__error { color:var(--status-error); }
.docs-required { color:var(--status-warning); font-size:10px; }
.cmd-panel__params :deep(.el-textarea__inner), .bench-params__panel :deep(.el-textarea__inner) { font-family:ui-monospace,monospace; font-size:12px; }
.cmd-panel__slots :deep(.el-textarea__inner) { font-family:ui-monospace,monospace; font-size:12px; }
.docs-slot-error { grid-column:1 / -1; margin:0; padding:9px 11px; border-radius:var(--radius-sm); background:var(--bg-fill); color:var(--status-error); font-size:12px; line-height:1.5; }
.docs-api-note { margin:0; padding:10px 12px; border-left:2px solid var(--brand-500); border-radius:var(--radius-sm); background:var(--bg-fill); color:var(--text-secondary); font-size:12px; line-height:1.7; }
.docs-muted,.docs-requirement { font-size:12px; color:var(--text-secondary); line-height:1.7; }
.docs-requirement { width:100%; margin:8px 0; padding:10px 12px; border-radius:var(--radius-sm); background:var(--bg-fill); }
.docs-table-scroll { overflow:auto; margin-top:16px; }
.docs-cmd table { width:100%; border-collapse:collapse; font-size:12px; text-align:left; }
.docs-cmd th { color:var(--text-tertiary); font-weight:500; background:var(--bg-fill); }
.docs-cmd td,.docs-cmd th { border-bottom:1px solid var(--border-default); padding:12px 11px; vertical-align:top; }
.docs-cmd td:first-child { min-width:100px; }
.docs-cmd td:nth-child(2) { min-width:180px; }
.docs-cmd td code { font-size:11px; overflow-wrap:anywhere; white-space:pre-wrap; }
.docs-cmd td:nth-child(3) { min-width:150px; max-width:320px; }
.docs-slots { display:flex; flex-wrap:wrap; gap:8px; }
.docs-slots code { background:var(--bg-fill); border-radius:var(--radius-sm); padding:6px 10px; font-size:12px; }
.docs-code pre,.docs-readme { background:var(--bg-fill); border-radius:var(--radius-md); padding:20px; font-size:12px; line-height:1.8; overflow:auto; }
.docs-code pre { margin-top:18px; }
.docs-guide :is(ol,ul) { padding-left:22px; color:var(--text-secondary); font-size:13px; line-height:1.9; }
.docs-guide>h2 { margin-top:26px; }
.docs-pending { display:flex; align-items:center; gap:10px; color:var(--text-secondary); font-size:13px; }
.docs-pending::before { content:''; width:16px; height:16px; border:2px solid var(--border-default); border-top-color:var(--brand-500); border-radius:50%; animation:docs-spin .7s linear infinite; }
@keyframes docs-spin { to { transform:rotate(360deg); } }
.docs-event-list { display:grid; gap:7px; list-style:none; padding:0; margin:16px 0; }
.docs-event-list li { display:grid; grid-template-columns:minmax(120px,auto) minmax(0,1fr); gap:12px; padding:8px 0; border-bottom:1px solid var(--border-subtle); font-size:12px; }
.docs-event-list code { color:var(--brand-500); }
.docs-event-list span { overflow-wrap:anywhere; color:var(--text-secondary); }
.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
@media(prefers-reduced-motion:reduce) { .docs-pending::before { animation:none; } }
</style>
