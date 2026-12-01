<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, reactive, ref, shallowRef, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import metadata, { components } from 'virtual:re-component-docs'
import LiveExample from './LiveExample.vue'
import ReButton from '@repo/ui/re-button'
import ReInput from '@repo/ui/re-input'
import ReInputNumber from '@repo/ui/re-input-number'
import ReSelect from '@repo/ui/re-select'
import ReSegmented from '@repo/ui/re-segmented'
import ReRailSplit, { readRailWidth } from '@repo/ui/re-rail-split'
import ReErrorState from '@repo/ui/re-error-state'
import { guides } from './guides'
import { categories, examples, exampleCode, requirements, cloneExample, compatibilityAliases, componentRelations } from './catalog'
import { showcaseLinks } from '../../router'
import type { DemoNode } from '../../demos'
import type { DocProp } from './types'

const route = useRoute()
const DocsRichText = defineAsyncComponent(() => import('./DocsRichText.vue'))
const DocsApi = defineAsyncComponent(() => import('./DocsApi.vue'))
const router = useRouter()
const search = ref('')
const apiSearch = ref('')
const propSearch = ref('')
const railWidth = ref(readRailWidth('re-docs.props-width.v1', 320))
const previewSurface = ref('container')
const surfaceOptions = [{ label: '容器', value: 'container' }, { label: '页面', value: 'page' }, { label: '填充', value: 'fill' }]
const booleanOptions = [{ label: '关闭', value: false }, { label: '开启', value: true }]
const tabOptions = [{ value: 'preview', label: '预览与参数' }, { value: 'api', label: '完整 API' }, { value: 'code', label: '使用代码' }, { value: 'guide', label: '接入说明' }]
const tab = ref('preview')
const requestedComponent = computed(() => typeof route.query.component === 'string' ? route.query.component : '')
const selected = computed(() => metadata.find(item => item.name === requestedComponent.value) || metadata.find(item => item.name === 'ReButton')!)
const guide = computed(() => guides[selected.value.name])
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  const exactAlias = compatibilityAliases.has(search.value.trim())
  return metadata.filter(item => {
    // Compatibility names remain routable and searchable, but do not create a
    // second default card beside their canonical implementation.
    if (compatibilityAliases.has(item.name) && !exactAlias && !compatibilityAliases.has(requestedComponent.value)) return false
    const haystack = `${item.name} ${guides[item.name]?.title ?? ''} ${categories.get(item.name) ?? ''} ${examples.get(item.name)?.note ?? ''}`.toLowerCase()
    return haystack.includes(query)
  })
})
const groups = computed(() => [...new Set(filtered.value.map(item => categories.get(item.name) || '其他组件'))].map(title => ({ title, items: filtered.value.filter(item => (categories.get(item.name) || '其他组件') === title) })))
// 徽标口径 = 侧栏默认可见的组件数；兼容别名默认不单列，计数时排除，避免「数字对不上列表」。
const componentCount = computed(() => metadata.filter(item => !compatibilityAliases.has(item.name)).length)
const controls = computed(() => selected.value.props.filter(prop => `${prop.name} ${prop.description} ${prop.type}`.toLowerCase().includes(propSearch.value.trim().toLowerCase())))
const relatedComponents = computed(() => componentRelations.get(selected.value.name) || [])
const requiredMissingProps = computed(() => selected.value.props.filter(prop => prop.required && !ownsValue(prop.name) && defaultValue(prop) === undefined))
const editableSlots = computed(() => [...new Set([...selected.value.slots, ...(selected.value.name === 'ReTab' ? ['overview', 'settings'] : []), ...(selected.value.name === 'ReSplitLayout' ? ['panel'] : [])])].filter(slot => /^[A-Za-z][\w-]*$/.test(slot)))
const values = reactive<Record<string, unknown>>({})
const slots = reactive<Record<string, string>>({})
const functionSources = reactive<Record<string, string>>({})
const jsonErrors = reactive<Record<string, string>>({})
const target = shallowRef<Component>()
const loading = ref(false)
const failure = ref('')
const activity = ref('')
const copied = ref(false)
const eventHistory = ref<Array<{ name: string; detail: string }>>([])
const previewRevision = ref(0)
const previewBlocked = computed(() => selected.value.name === 'ReKit' || selected.value.name === 'ReElementPicker' || Boolean(requirements[selected.value.name]))
const overlay = computed(() => ['ReDialog', 'ReDrawer', 'ReFloatWindow', 'ReProgressDialog', 'ReFilePicker'].includes(selected.value.name))
const slotChildren = computed(() => {
  try {
    const value: unknown = JSON.parse(slots.default || '')
    return Array.isArray(value) ? value as DemoNode[] : undefined
  } catch {
    return undefined
  }
})
const slotJsonError = computed(() => {
  const draft = slots.default?.trim()
  if (!draft || (!draft.startsWith('[') && !draft.startsWith('{'))) return ''
  try {
    const parsed: unknown = JSON.parse(draft)
    if (!Array.isArray(parsed)) return '组合插槽需要 JSON 节点数组；当前预览按文本处理。'
    const invalid = parsed.some(item => !item || typeof item !== 'object' || typeof (item as DemoNode).name !== 'string')
    return invalid ? '组合插槽 JSON 中每个节点都需要 name 字段；当前预览按文本处理。' : ''
  } catch {
    return '组合插槽 JSON 格式无效；当前预览按文本处理，生成代码不会创建组件树。'
  }
})
const code = computed(() => exampleCode(selected.value.name, values, slots, selected.value.events, functionSources))

let generation = 0
let copyTimer: ReturnType<typeof setTimeout> | undefined
let loadingTimer: ReturnType<typeof setTimeout> | undefined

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
  if (/\b(number|Number)\b/.test(prop.type)) return 0
  if (/\[\]|\b(Array|ReadonlyArray)\b/.test(prop.type)) return []
  if (/\b(object|Object|Record|Map|Set)\b|^\s*\{/.test(prop.type)) return {}
  return ''
}

function controlKind(prop: DocProp): 'options' | 'boolean' | 'number' | 'date' | 'json' | 'function' | 'text' {
  if (prop.options.length) return 'options'
  if (typeof values[prop.name] === 'function' || /=>|\bFunction\b/.test(prop.type)) return 'function'
  if (/\b(boolean|Boolean|true|false)\b/.test(prop.type)) return 'boolean'
  if (/\b(number|Number)\b/.test(prop.type)) return 'number'
  if (/\bDate\b/.test(prop.type)) return 'date'
  if (typeof values[prop.name] === 'object' && values[prop.name] !== null || /\[\]|\b(Array|ReadonlyArray|Record|Map|Set|object|Object)\b|^\s*\{/.test(prop.type)) return 'json'
  return 'text'
}

function dateInputValue(prop: DocProp) {
  const value = controlValue(prop)
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10)
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString().slice(0, 10)
  return ''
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
  const name = selected.value.name
  previewRevision.value++
  clearTimeout(loadingTimer)
  target.value = undefined
  loading.value = true
  failure.value = ''
  activity.value = ''
  apiSearch.value = ''
  propSearch.value = ''
  copied.value = false
  eventHistory.value = []
  Object.keys(values).forEach(key => delete values[key])
  Object.keys(slots).forEach(key => delete slots[key])
  Object.keys(functionSources).forEach(key => delete functionSources[key])
  Object.keys(jsonErrors).forEach(key => delete jsonErrors[key])

  const example = examples.get(name)
  Object.assign(values, cloneExample(example?.props || {}))
  for (const prop of selected.value.props) {
    if (!ownsValue(prop.name)) {
      const value = defaultValue(prop)
      if (value !== undefined && ['disabled', 'loading', 'clearable'].includes(prop.name)) values[prop.name] = value
    }
    const value = values[prop.name]
    if (typeof value === 'function') functionSources[prop.name] = value.toString()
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
    return
  }

  try {
    const module = await components[name]()
    if (ticket === generation) target.value = module.default
  } catch (error) {
    if (ticket === generation) failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    if (ticket === generation) loading.value = false
  }
}

watch(() => selected.value.name, (name) => {
  tab.value = 'preview'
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

/*
 * 参数控件的绑定收口：模板内联箭头在类型程序里拿不到上下文类型（TS7006），
 * 这里统一返回带类型的处理函数，模板只写 `onXxx(prop)` 或 `optionChoices(prop)`。
 */
function optionChoices(prop: DocProp): Array<{ label: string; value: number }> {
  return prop.options.map((option, index) => ({ label: option.label || '空字符串', value: index }))
}

function onOptionPick(prop: DocProp) {
  return (value: unknown) => updateOption(prop, value)
}

function onPropValue(prop: DocProp) {
  return (value: unknown) => update(prop.name, value)
}

function onPropDate(prop: DocProp) {
  return (value: unknown) => updateDate(prop, value)
}

function onPropJson(prop: DocProp) {
  return (value: unknown) => updateJson(prop.name, String(value ?? ''))
}

function onPropFunction(prop: DocProp) {
  return (value: unknown) => updateFunctionSource(prop.name, String(value ?? ''))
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
  if (typeof value === 'function') functionSources[prop.name] = value.toString()
  else delete functionSources[prop.name]
  delete jsonErrors[prop.name]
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

onBeforeUnmount(() => {
  ++generation
  clearTimeout(copyTimer)
  clearTimeout(loadingTimer)
})
</script>

<template>
  <div class="docs-page">
    <aside class="docs-aside" aria-label="组件目录">
      <div class="docs-brand">
        <span class="docs-brand__symbol">Re</span>
        <div><strong>Vue 组件文档</strong><small>独立开发环境 · Vite</small></div>
        <span class="docs-count">{{ componentCount }}</span>
      </div>
      <ReInput v-model="search" class="docs-search" aria-label="搜索组件" placeholder="搜索中文名称 / 组件 / 分类" clearable />
      <nav class="docs-list">
        <section v-for="group in groups" :key="group.title">
          <h2>{{ group.title }}</h2>
          <ReButton v-for="item in group.items" :key="item.name" layout="el" text class="docs-item" :class="{ active: selected.name === item.name }" :aria-current="selected.name === item.name ? 'page' : undefined" @click="pick(item.name)">
            <span class="docs-item__name">{{ guides[item.name]?.title || item.name }}<small>{{ item.name }}</small></span><span v-if="compatibilityAliases.has(item.name)" class="docs-item__badge">兼容</span>
          </ReButton>
        </section>
        <p v-if="!filtered.length" class="docs-muted">没有找到组件，试试其他关键词。</p>
        <section class="docs-showcase">
          <h2>专项展厅</h2>
          <RouterLink v-for="link in showcaseLinks" :key="link.path" :to="link.path" class="docs-showcase__link">
            <span class="docs-item__name">{{ link.label }}<small>{{ link.description }}</small></span>
          </RouterLink>
        </section>
      </nav>
    </aside>

    <main class="docs-main">
      <header class="docs-heading">
        <div>
          <div class="docs-eyebrow">{{ categories.get(selected.name) || '组件参考' }}</div>
          <h1>{{ guide?.title }} <small>{{ selected.name }}</small></h1>
          <p>{{ guide?.purpose || examples.get(selected.name)?.note }}</p>
          <p v-if="compatibilityAliases.get(selected.name)" class="docs-alias-note">兼容入口：与 <ReButton layout="el" link @click="pick(compatibilityAliases.get(selected.name)!)">{{ compatibilityAliases.get(selected.name) }}</ReButton> 共用实现和契约；新代码推荐使用该主入口。</p>
          <nav v-if="relatedComponents.length" class="docs-related" aria-label="相似组件">
            <span>相关组件</span>
            <ReButton v-for="relation in relatedComponents" :key="relation.name" layout="el" text @click="pick(relation.name)">
              <strong>{{ relation.name }}</strong><small>{{ relation.reason }}</small>
            </ReButton>
          </nav>
        </div>
        <div class="docs-heading__actions">
          <ReButton layout="el" @click="openShowcase('/overview')">组件总览</ReButton>
          <ReButton layout="el" @click="openShowcase('/bigscreen')">大屏展厅</ReButton>
          <ReButton layout="el" @click="openLoginDemo">登录页示例</ReButton>
          <ReButton layout="el" @click="darkToggle">切换明暗</ReButton>
        </div>
      </header>

      <div class="docs-tabs" aria-label="文档内容">
        <ReSegmented v-model="tab" :options="tabOptions" aria-label="文档内容" />
        <code>{{ selected.props.length }} 参数 · {{ selected.events.length }} 事件 · {{ selected.slots.length }} 插槽</code>
      </div>

      <template v-if="tab === 'preview'">
        <p v-if="guide" class="docs-api-note">{{ guide.selection }}</p>
        <div class="docs-playground">
        <aside class="docs-prop-rail" :style="{ width: railWidth + 'px' }" aria-label="参数设置">
        <details class="docs-controls" open>
          <summary>参数设置 <span>{{ controls.length }} / {{ selected.props.length }} 项</span></summary>
          <ReInput v-model="propSearch" placeholder="筛选参数名称 / 说明" aria-label="筛选参数" clearable />
          <div class="docs-controls-grid">
            <div v-for="prop in controls" :key="prop.name" class="docs-control">
              <div class="docs-control__label"><span>{{ prop.name }}<small v-if="prop.required" class="docs-required">必填</small></span><ReButton layout="el" link size="small" @click="resetProp(prop)">恢复示例</ReButton></div>
              <ReSegmented v-if="controlKind(prop) === 'options' && prop.options.length === 2" :model-value="optionIndex(prop)" :options="optionChoices(prop)" :aria-label="prop.name" block @update:model-value="onOptionPick(prop)" />
              <ReSelect v-else-if="controlKind(prop) === 'options'" :model-value="optionIndex(prop)" :options="optionChoices(prop)" :aria-label="prop.name" filterable @update:model-value="onOptionPick(prop)" />
              <ReSegmented v-else-if="controlKind(prop) === 'boolean'" :model-value="Boolean(controlValue(prop))" :options="booleanOptions" :aria-label="prop.name" block @update:model-value="onPropValue(prop)" />
              <ReInputNumber v-else-if="controlKind(prop) === 'number'" :model-value="controlValue(prop) as number" :aria-label="prop.name" @update:model-value="onPropValue(prop)" />
              <ReInput v-else-if="controlKind(prop) === 'date'" type="date" :aria-label="prop.name" :model-value="dateInputValue(prop)" @update:model-value="onPropDate(prop)" />
              <ReInput v-else-if="controlKind(prop) === 'json'" type="textarea" :aria-label="prop.name" :model-value="jsonInputValue(prop)" :rows="4" spellcheck="false" @change="onPropJson(prop)" />
              <ReInput v-else-if="controlKind(prop) === 'function'" type="textarea" :aria-label="`${prop.name} 函数源码`" :model-value="functionSources[prop.name] || (values[prop.name] as Function | undefined)?.toString() || ''" :rows="4" spellcheck="false" @update:model-value="onPropFunction(prop)" />
              <ReInput v-else :aria-label="prop.name" :model-value="String(controlValue(prop) ?? '')" :placeholder="prop.required ? '此参数为必填项' : '使用组件默认值'" @update:model-value="onPropValue(prop)" />
              <small class="docs-control__type" :title="prop.type">{{ valueSource(prop) }} · {{ prop.type }}<template v-if="prop.default !== null"> · 默认 {{ prop.default }}</template></small>
              <small v-if="prop.description" class="docs-control__description">{{ prop.description }}</small>
              <small v-if="controlKind(prop) === 'function'" class="docs-control__hint">代码草稿只写入生成结果；预览保留示例中的回调。</small>
              <small v-if="jsonErrors[prop.name]" class="docs-control__error" role="alert">{{ jsonErrors[prop.name] }}</small>
            </div>
            <p v-if="!controls.length" class="docs-muted">没有匹配的公开参数。</p>
          </div>
        </details>
        </aside>
        <ReRailSplit v-model:width="railWidth" :min="260" :max="560" :default-width="320" :right-min="600" storage-key="re-docs.props-width.v1" label="调整参数栏宽度" />
        <div class="docs-preview-rail">
        <section class="docs-preview-section" aria-label="实时预览">
          <header class="docs-section-heading"><div><h2>实时预览</h2><p class="docs-muted">修改参数和插槽后，预览和代码共同读取当前草稿。未传入参数由组件自身决定。</p></div><ReButton layout="el" @click="load">重置示例</ReButton></header>
          <ReSegmented v-model="previewSurface" :options="surfaceOptions" aria-label="预览背景" size="small" />
          <div v-if="overlay || selected.name === 'ReLoading'" class="docs-preview-actions">
            <ReButton layout="el" type="primary" @click="overlay ? update('modelValue', true) : showLoading()">{{ overlay ? '打开示例' : '展示加载' }}</ReButton>
            <span class="docs-muted">使用实际组件，可以反复打开与关闭</span>
          </div>
          <p v-if="requirements[selected.name]" class="docs-requirement" role="note">{{ requirements[selected.name] }}</p>
          <div class="docs-preview" :class="[{ 'docs-preview--wide': /Table|Chart|Topology|Graph|Three|Map/.test(selected.name) }, `docs-preview--${previewSurface}`]" :aria-busy="loading">
            <span v-if="loading" class="docs-pending" role="status">正在加载组件…</span>
            <ReErrorState v-else-if="failure" title="组件未加载" :description="failure" @retry="load" />
            <p v-else-if="previewBlocked" class="docs-requirement">{{ selected.name === 'ReKit' ? 'ReKit 是 Vue 插件而不是页面组件，请在接入说明查看可直接使用的安装入口。' : selected.name === 'ReElementPicker' ? '元素选择器会捕获宿主页面的鼠标操作。为保证文档导航正常，文档页不启动该全局行为；可在业务页面按接入说明启用。' : '该示例需要宿主服务，文档页不会伪造服务或触发业务请求；可通过下方参数与代码草稿完成配置。' }}</p>
            <LiveExample v-else-if="target" :key="selected.name + previewRevision" :component="target" :name="selected.name" :values="values" :slots="slots" :children="slotChildren" :events="selected.events" @update="update" @activity="activity = $event" @component-event="recordEvent" @slot-update="updateSlotChild" />
          </div>
          <output class="docs-activity" aria-live="polite">{{ activity || (values.modelValue !== undefined ? `modelValue = ${displayValue(values.modelValue)}` : '操作组件后，这里显示交互和事件结果。') }}</output>
        </section>

        <details class="docs-controls docs-slot-controls" open>
          <summary>插槽内容 <span>{{ editableSlots.length }} 项 · 支持文本与组合示例 JSON</span></summary>
          <div class="docs-controls-grid">
            <div v-for="slot in editableSlots" :key="slot" class="docs-control docs-control--slot">
              <span>{{ slot === 'default' ? '默认插槽' : `#${slot}` }}</span>
              <ReInput v-model="slots[slot]" type="textarea" :rows="3" :aria-label="`${slot} 插槽内容`" :placeholder="slot === 'default' ? '文本或组合组件 JSON；留空保留组件默认内容' : '留空保留组件默认内容'" spellcheck="false" />
            </div>
            <p v-if="!editableSlots.length" class="docs-muted">该组件没有可编辑的静态插槽。</p>
            <p v-if="slotJsonError" class="docs-slot-error" role="alert">{{ slotJsonError }}</p>
          </div>
        </details>

        <section class="docs-events" aria-label="交互事件">
          <header class="docs-section-heading"><div><h2>实时事件</h2><p class="docs-muted">文档根据组件公开事件记录实际收到的回调。</p></div><span>{{ eventHistory.length }} 条</span></header>
          <ol v-if="eventHistory.length" class="docs-event-list"><li v-for="(event, index) in eventHistory.slice(0, 6)" :key="`${event.name}-${index}`"><code>{{ event.name }}</code><span>{{ event.detail }}</span></li></ol>
          <p v-else class="docs-muted">尚未触发事件。</p>
        </section>
        </div>
        </div>
      </template>

      <section v-else-if="tab === 'api'" class="docs-api" aria-label="API 参数">
        <ReInput v-model="apiSearch" placeholder="查找参数 / 事件 / 插槽 / 方法 / 配置字段" aria-label="查找完整 API" clearable />
        <DocsApi :meta="selected" :query="apiSearch" />
      </section>

      <section v-else-if="tab === 'code'" class="docs-code">
        <header class="docs-section-heading"><div><h2>Vue 使用代码</h2><p class="docs-muted">代码使用当前 Props、插槽和事件草稿；自定义回调以源码形式输出。</p></div><ReButton layout="el" type="primary" :disabled="requiredMissingProps.length > 0" @click="copy">{{ copied ? '已复制' : '复制代码' }}</ReButton></header>
        <p v-if="requiredMissingProps.length" class="docs-slot-error" role="alert">请先填写必填参数：{{ missingPropNames() }}。当前输出仅供参考，补齐前不可复制。</p>
        <DocsRichText :source="code" code />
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
    </main>
  </div>
</template>

<style scoped>
.docs-page { display:grid; grid-template-columns:248px minmax(0,1fr); min-height:100dvh; color:var(--text-primary); background:var(--bg-page); }
.docs-aside { display:flex; flex-direction:column; min-width:0; max-height:100dvh; position:sticky; top:0; border-right:1px solid var(--border-default); background:var(--bg-container); }
.docs-brand { display:flex; align-items:center; gap:12px; padding:20px 18px; }.docs-brand__symbol { display:grid; place-items:center; width:36px; height:36px; background:var(--brand-500); color:var(--text-inverse); border-radius:var(--radius-md); font-weight:700; }.docs-brand strong { display:block; font-size:14px; }.docs-brand small { display:block; color:var(--text-tertiary); font-size:11px; margin-top:3px; }.docs-count { margin-left:auto; font-size:12px; color:var(--text-tertiary); }
.docs-search { display:block; margin:0 14px 12px; }.docs-list { overflow:auto; padding:0 10px 24px; }.docs-list h2 { margin:22px 10px 8px; font-size:11px; color:var(--text-tertiary); letter-spacing:.08em; }.docs-item { display:flex; align-items:center; justify-content:flex-start; gap:8px; width:100%; border:0; padding:9px 12px; background:transparent; color:var(--text-secondary); text-align:left; font:inherit; font-size:13px; cursor:pointer; border-radius:var(--radius-sm); }.docs-item > span:first-child { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }.docs-item > span:last-child { margin-left:auto; }.docs-item:hover { background:var(--bg-hover); }.docs-item.active { color:var(--brand-500); background:var(--brand-50); font-weight:600; }.docs-item__badge { flex:none; padding:2px 6px; border:1px solid var(--border-default); border-radius:999px; color:var(--text-tertiary); font-size:10px; font-weight:500; line-height:1.2; }
.docs-showcase { margin-top:6px; padding-top:4px; border-top:1px dashed var(--border-default); }
.docs-showcase__link { display:flex; align-items:center; gap:8px; padding:9px 12px; border-radius:var(--radius-sm); color:var(--text-secondary); font-size:13px; text-decoration:none; }
.docs-showcase__link .docs-item__name { min-width:0; }
.docs-showcase__link small { display:block; margin-top:2px; color:var(--text-tertiary); font-size:11px; line-height:1.5; white-space:normal; }
.docs-showcase__link:hover { background:var(--bg-hover); color:var(--text-primary); }
.docs-showcase__link:focus-visible { outline:2px solid var(--brand-500); outline-offset:2px; }
.docs-main { min-width:0; padding:26px clamp(18px,3vw,44px) 48px; }.docs-heading { display:flex; align-items:center; justify-content:space-between; gap:16px; } .docs-heading__actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }.docs-eyebrow { color:var(--brand-500); font-size:12px; }.docs-heading h1 { font-size:28px; letter-spacing:-.04em; margin:7px 0; }.docs-heading p { color:var(--text-secondary); font-size:13px; line-height:1.6; margin:8px 0 20px; }.docs-alias-note { margin-top:-12px!important; color:var(--text-tertiary)!important; }.docs-alias-note button { border:0; padding:0; background:transparent; color:var(--brand-500); font:inherit; cursor:pointer; }.docs-related { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin:-6px 0 18px; }.docs-related>span { color:var(--text-tertiary); font-size:11px; }.docs-related button { display:flex; align-items:center; gap:7px; padding:5px 9px; border:1px solid var(--border-default); border-radius:var(--radius-sm); background:var(--bg-container); color:var(--text-primary); cursor:pointer; }.docs-related button:hover { border-color:var(--brand-500); background:var(--bg-hover); }.docs-related strong { color:var(--brand-500); font-size:11px; }.docs-related small { color:var(--text-tertiary); font-size:10px; }.docs-tabs { display:flex; align-items:center; gap:24px; border-bottom:1px solid var(--border-default); margin-bottom:26px; }.docs-tabs button { border:0; background:transparent; color:var(--text-secondary); padding:12px 0; font:inherit; font-size:13px; cursor:pointer; border-bottom:2px solid transparent; }.docs-tabs button.active { color:var(--brand-500); border-bottom-color:var(--brand-500); }.docs-tabs>code { margin-left:auto; font-size:11px; color:var(--text-tertiary); }
.docs-section-heading { display:flex; align-items:center; justify-content:space-between; gap:16px; }.docs-section-heading p { margin:7px 0 0; }.docs-main h2 { font-size:16px; font-weight:600; margin:0 0 14px; }.docs-main h2 span { font-size:12px; color:var(--text-tertiary); font-weight:400; }.docs-preview { min-height:190px; display:flex; align-items:center; justify-content:center; position:relative; padding:24px 0; min-width:0; }.docs-preview>* { max-width:100%; }.docs-preview--wide { display:block; }.docs-preview-actions { display:flex; gap:12px; align-items:center; margin-top:16px; }.docs-preview :deep(.re-loader) { min-height:160px; width:100%; }.docs-preview :deep(.re-image-compare) { height:260px; }.docs-preview :deep(.re-input),.docs-preview :deep(.el-select),.docs-preview :deep(.re-select) { width:min(340px,100%); }.docs-activity { display:block; min-height:20px; font-size:12px; color:var(--text-tertiary); border-top:1px solid var(--border-default); padding:10px 0; overflow-wrap:anywhere; }
.docs-controls,.docs-events { border-top:1px solid var(--border-default); padding:17px 0 22px; }.docs-controls summary { font-size:14px; font-weight:600; cursor:pointer; }.docs-controls summary span { color:var(--text-tertiary); font-size:12px; font-weight:400; margin-left:12px; }.docs-controls-grid { display:grid; grid-template-columns:minmax(0,1fr); gap:20px; margin-top:18px; }.docs-control { display:flex; flex-direction:column; align-items:stretch; gap:7px; font-size:12px; color:var(--text-secondary); min-width:0; }.docs-control__label { display:flex; justify-content:space-between; align-items:center; gap:8px; }.docs-control__label>span { display:flex; align-items:center; gap:6px; overflow-wrap:anywhere; }.docs-control :deep(.el-select),.docs-control :deep(.el-input-number),.docs-control :deep(.rm-number) { width:100%; }.docs-control__type { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-tertiary); }.docs-control__description,.docs-control__hint { white-space:normal; line-height:1.7; color:var(--text-secondary); }.docs-control__hint { color:var(--text-tertiary); }.docs-control__error { color:var(--status-error); }.docs-required { color:var(--status-warning); font-size:10px; }
.docs-slot-error { grid-column: 1 / -1; margin: 0; padding: 9px 11px; border-radius: var(--radius-sm); background: var(--bg-fill); color: var(--status-error); font-size: 12px; line-height: 1.5; }
.docs-api-note { margin: 12px 0; padding: 10px 12px; border-left: 2px solid var(--brand-500); border-radius: var(--radius-sm); background: var(--bg-fill); color: var(--text-secondary); font-size: 12px; line-height: 1.7; }
.docs-playground { display:flex; align-items:flex-start; min-width:0; }.docs-prop-rail { flex:none; min-width:0; max-width:50%; max-height:calc(100dvh - 36px); overflow:auto; position:sticky; top:18px; scrollbar-gutter:stable; }.docs-prop-rail>.docs-controls { border-top:0; padding-top:0; }.docs-prop-rail>.docs-controls>:nth-child(2) { margin-top:16px; }.docs-preview-rail { flex:1; min-width:0; display:flex; flex-direction:column; gap:18px; }.docs-preview-section { display:flex; flex-direction:column; align-items:stretch; gap:16px; }.docs-preview-section>:nth-child(2) { align-self:flex-start; }.docs-preview { box-sizing:border-box; padding:24px; border:1px solid var(--border-default); border-radius:var(--radius-md); }.docs-preview--container { background:var(--bg-container); }.docs-preview--page { background:var(--bg-page); }.docs-preview--fill { background:var(--bg-fill); }.docs-preview-rail .docs-controls-grid { grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); }.docs-controls :deep(.el-textarea__inner) { font-family:ui-monospace,monospace; font-size:12px; }.docs-tabs { padding-block:12px; gap:16px; flex-wrap:wrap; }.docs-heading h1 small { font-size:14px; font-weight:400; color:var(--text-tertiary); letter-spacing:normal; }.docs-guide :is(ol,ul) { padding-left:22px; color:var(--text-secondary); font-size:13px; line-height:1.9; }.docs-guide>h2 { margin-top:26px; }
.docs-button { border:1px solid var(--border-default); background:var(--bg-container); color:var(--text-primary); border-radius:var(--radius-sm); font:inherit; font-size:12px; padding:7px 12px; cursor:pointer; white-space:nowrap; }.docs-button:hover { background:var(--bg-hover); }.docs-button:disabled { border-color:var(--border-default); background:var(--bg-fill); color:var(--text-tertiary); cursor:not-allowed; }.docs-button--primary { background:var(--brand-500); color:var(--text-inverse); border-color:var(--brand-500); }.docs-api { min-width:0; }.docs-api>h2 { margin-top:30px; }.docs-muted,.docs-requirement { font-size:12px; color:var(--text-secondary); line-height:1.7; }.docs-requirement { width:100%; margin:8px 0; padding:10px 12px; border-radius:var(--radius-sm); background:var(--bg-fill); }.docs-table-scroll { overflow:auto; margin-top:16px; }.docs-page table { width:100%; border-collapse:collapse; font-size:12px; text-align:left; }.docs-page th { color:var(--text-tertiary); font-weight:500; background:var(--bg-fill); }.docs-page td,.docs-page th { border-bottom:1px solid var(--border-default); padding:12px 11px; vertical-align:top; }.docs-page td:first-child { min-width:100px; }.docs-page td:nth-child(2) { min-width:180px; }.docs-page td code { font-size:11px; overflow-wrap:anywhere; white-space:pre-wrap; }.docs-page td:nth-child(3) { min-width:150px; max-width:320px; }.docs-slots { display:flex; flex-wrap:wrap; gap:8px; }.docs-slots code { background:var(--bg-fill); border-radius:var(--radius-sm); padding:6px 10px; font-size:12px; }.docs-code pre,.docs-readme { max-height:calc(100dvh - 240px); background:var(--bg-fill); border-radius:var(--radius-md); padding:20px; font-size:12px; line-height:1.8; overflow:auto; }.docs-code pre { margin-top:18px; }.docs-guide p { font-size:13px; line-height:1.8; }.docs-readme { white-space:pre-wrap; overflow-wrap:anywhere; }.docs-pending { display:flex; align-items:center; gap:10px; color:var(--text-secondary); font-size:13px; }.docs-pending::before { content:''; width:16px; height:16px; border:2px solid var(--border-default); border-top-color:var(--brand-500); border-radius:50%; animation:docs-spin .7s linear infinite; }@keyframes docs-spin { to { transform:rotate(360deg); } }.docs-event-list { display:grid; gap:7px; list-style:none; padding:0; margin:16px 0; }.docs-event-list li { display:grid; grid-template-columns:minmax(120px,auto) minmax(0,1fr); gap:12px; padding:8px 0; border-bottom:1px solid var(--border-subtle); font-size:12px; }.docs-event-list code { color:var(--brand-500); }.docs-event-list span { overflow-wrap:anywhere; color:var(--text-secondary); }.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
@media(max-width:1200px) { .docs-playground { flex-direction:column; gap:24px; }.docs-prop-rail { width:100%!important; max-width:none; max-height:none; position:static; }.docs-playground>:deep(.re-rail-split) { display:none; }.docs-prop-rail .docs-controls-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }.docs-preview-rail { width:100%; } }
@media(max-width:900px) { .docs-page { grid-template-columns:210px minmax(0,1fr); }.docs-tabs { gap:16px; }.docs-tabs>code { display:none; }.docs-main { padding-inline:20px; }.docs-heading { align-items:flex-start; flex-direction:column; } }
@media(max-width:640px) { .docs-page { display:block; }.docs-aside { position:relative; max-height:38dvh; border-right:0; border-bottom:1px solid var(--border-default); }.docs-brand { padding:12px 14px; }.docs-list { display:flex; gap:18px; overflow:auto; padding:0 12px 14px; }.docs-list section { min-width:150px; }.docs-list h2 { margin:6px 10px; }.docs-main { padding:22px 16px 34px; }.docs-heading h1 { font-size:24px; }.docs-preview-actions { flex-wrap:wrap; }.docs-controls-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }.docs-controls summary span { display:block; margin:6px 0 0; }.docs-heading { align-items:flex-start; }.docs-tabs { gap:14px; overflow:auto; }.docs-tabs button { white-space:nowrap; }.docs-section-heading { align-items:flex-start; }.docs-event-list li { grid-template-columns:1fr; gap:4px; } }
@media(max-width:480px) { .docs-prop-rail .docs-controls-grid,.docs-preview-rail .docs-controls-grid { grid-template-columns:minmax(0,1fr); }.docs-preview { padding:16px; }.docs-heading h1 small { display:block; margin-top:6px; } }
@media(prefers-reduced-motion:reduce) { .docs-pending::before { animation:none; } }
</style>
