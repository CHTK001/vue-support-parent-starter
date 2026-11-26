<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import metadata, { components } from 'virtual:re-component-docs'
import LiveExample from './LiveExample.vue'
import { categories, examples, exampleCode, requirements, cloneExample } from './catalog'
import type { DocProp } from './types'
const route = useRoute(), router = useRouter()
const search = ref(''), apiSearch = ref(''), tab = ref('preview')
const selected = computed(() => metadata.find(item => item.name === route.query.component) || metadata.find(item => item.name === 'ReButton')!)
const filtered = computed(() => metadata.filter(item => (item.name + categories.get(item.name) + examples.get(item.name)?.note).toLowerCase().includes(search.value.toLowerCase())))
const groups = computed(() => [...new Set(filtered.value.map(item => categories.get(item.name) || '其他组件'))].map(title => ({ title, items: filtered.value.filter(item => (categories.get(item.name) || '其他组件') === title) })))
const propsList = computed(() => selected.value.props.filter(p => (p.name + p.description + p.type).toLowerCase().includes(apiSearch.value.toLowerCase())))
const values = reactive<Record<string, unknown>>({}), jsonErrors = reactive<Record<string, string>>({})
const target = shallowRef<Component>(), loading = ref(false), failure = ref(''), activity = ref(''), copied = ref(false)
const slotText = ref(''), revision = ref(0)
const code = computed(() => exampleCode(selected.value.name, values, slotText.value, examples.get(selected.value.name)?.children))
const controls = computed(() => selected.value.props.filter(p => !/url|src|action|endpoint|icon|auth|storage|formatter|parser|loader|beforeClose/i.test(p.name) && (p.options.length || ['String', 'Number', 'Boolean', 'string', 'number', 'boolean'].includes(p.type) || p.name in values)))
const overlay = computed(() => ['ReDialog', 'ReDrawer', 'ReFloatWindow', 'ReProgressDialog', 'ReFilePicker'].includes(selected.value.name))
let generation = 0, copyTimer: ReturnType<typeof setTimeout> | undefined, loadingTimer: ReturnType<typeof setTimeout> | undefined
function pick(name: string) { void router.replace({ query: { ...route.query, component: name } }) }
function scalarDefault(prop: DocProp) {
  if (prop.default === 'true') return true
  if (prop.default === 'false') return false
  if (prop.default && /^-?\d+(\.\d+)?$/.test(prop.default)) return Number(prop.default)
  if (prop.default && /^(["']).*\1$/.test(prop.default)) return prop.default.slice(1, -1)
  return undefined
}
async function load() {
  const ticket = ++generation, name = selected.value.name
  revision.value++; clearTimeout(loadingTimer)
  target.value = undefined; loading.value = true; failure.value = ''; activity.value = ''; apiSearch.value = ''; copied.value = false
  Object.keys(values).forEach(key => delete values[key]); Object.keys(jsonErrors).forEach(key => delete jsonErrors[key])
  for (const prop of selected.value.props) {
    const value = scalarDefault(prop)
    if (value !== undefined && ['disabled', 'loading', 'clearable'].includes(prop.name)) values[prop.name] = value
  }
  Object.assign(values, cloneExample(examples.get(name)?.props || {}))
  slotText.value = examples.get(name)?.slot || ''
  if (requirements[name]) { loading.value = false; return }
  try { const module = await components[name](); if (ticket === generation) target.value = module.default }
  catch (error) { if (ticket === generation) failure.value = error instanceof Error ? error.message : String(error) }
  finally { if (ticket === generation) loading.value = false }
}
watch(() => selected.value.name, () => { tab.value = 'preview'; void load() }, { immediate: true })
function update(key: string, value: unknown) { values[key] = value; activity.value = `${key} = ${JSON.stringify(value)}` }
function jsonUpdate(key: string, text: string) {
  try { values[key] = JSON.parse(text); delete jsonErrors[key] } catch { jsonErrors[key] = '请输入有效 JSON；预览保留上次有效值。' }
}
function showLoading() { values.loading = true; clearTimeout(loadingTimer); loadingTimer = setTimeout(() => { values.loading = false }, 2000) }
async function copy() {
  try { await navigator.clipboard.writeText(code.value); copied.value = true; clearTimeout(copyTimer); copyTimer = setTimeout(() => { copied.value = false }, 1600) }
  catch { activity.value = '复制未成功，请选择代码手动复制。' }
}
function darkToggle() {
  const dark = document.documentElement.classList.toggle('dark')
  document.documentElement.setAttribute('data-vxe-ui-theme', dark ? 'dark' : 'light')
}
onBeforeUnmount(() => { ++generation; clearTimeout(copyTimer); clearTimeout(loadingTimer) })
</script>

<template>
  <div class="docs-page">
    <aside class="docs-aside" aria-label="组件目录">
      <div class="docs-brand"><span class="docs-brand__symbol">Re</span><div><strong>组件文档</strong><small>Vue 3 · Vite · Koi</small></div><span class="docs-count">{{ metadata.length }}</span></div>
      <label class="docs-search"><span class="sr-only">搜索组件</span><input v-model="search" type="search" placeholder="搜索组件 / 分类" /></label>
      <nav class="docs-list"><section v-for="group in groups" :key="group.title"><h2>{{ group.title }}</h2><button v-for="item in group.items" :key="item.name" class="docs-item" :class="{ active: selected.name === item.name }" :aria-current="selected.name === item.name ? 'page' : undefined" @click="pick(item.name)">{{ item.name }}<span v-if="selected.name === item.name" aria-hidden="true">↗</span></button></section><p v-if="!filtered.length" class="docs-muted">没有找到组件，试试其他关键词。</p></nav>
    </aside>
    <main class="docs-main">
      <header class="docs-heading"><div><div class="docs-eyebrow">{{ categories.get(selected.name) || '组件参考' }}</div><h1>{{ selected.name }}</h1><p>{{ examples.get(selected.name)?.note || '查看实际组件效果、公开参数与使用代码。' }}</p></div><button class="docs-button" @click="darkToggle">切换明暗</button></header>
      <div class="docs-tabs" aria-label="文档内容"><button v-for="item in [{ key: 'preview', label: '预览与参数' }, { key: 'code', label: '使用代码' }, { key: 'guide', label: '接入说明' }]" :key="item.key" :aria-pressed="tab === item.key" :class="{ active: tab === item.key }" @click="tab = item.key">{{ item.label }}</button><code>{{ selected.props.length }} Props · {{ selected.events.length }} Events · {{ selected.slots.length }} Slots</code></div>
      <template v-if="tab === 'preview'">
        <section class="docs-preview-section" aria-label="实时预览">
          <header class="docs-section-heading"><h2>实时预览</h2><button class="docs-button" @click="load">重置示例</button></header>
          <div v-if="overlay || selected.name === 'ReLoading'" class="docs-preview-actions"><button class="docs-button docs-button--primary" @click="overlay ? update('modelValue', true) : showLoading()">{{ overlay ? '打开示例' : '展示加载' }}</button><span class="docs-muted">使用实际组件，可反复打开和关闭</span></div>
          <div class="docs-preview" :class="{ 'docs-preview--wide': /Table|Chart|Topology|Graph|Three|Map/.test(selected.name) }" :aria-busy="loading">
            <span v-if="loading" class="docs-pending" role="status">正在加载组件…</span>
            <p v-else-if="failure" role="alert">{{ failure }} <button class="docs-button" @click="load">重试</button></p>
            <p v-else-if="requirements[selected.name]" class="docs-requirement">{{ requirements[selected.name] }}</p>
            <LiveExample v-else-if="target" :key="selected.name + revision" :component="target" :name="selected.name" :values="values" :slot-text="slotText" :children="examples.get(selected.name)?.children" @update="update" @activity="activity = $event" />
          </div>
          <output class="docs-activity" aria-live="polite">{{ activity || (values.modelValue !== undefined ? `modelValue = ${JSON.stringify(values.modelValue)}` : '操作组件后，这里显示交互结果。') }}</output>
        </section>
        <details class="docs-controls" open><summary>交互调参 <span>修改后立即作用于上方组件</span></summary><div class="docs-controls-grid">
          <label v-if="selected.slots.includes('default')" class="docs-control">默认插槽文字<input v-model="slotText" aria-label="默认插槽文字" /></label>
          <label v-for="prop in controls" :key="prop.name" class="docs-control"><span>{{ prop.name }}</span>
            <select v-if="prop.options.length" :aria-label="prop.name" :value="values[prop.name] ?? scalarDefault(prop) ?? ''" @change="update(prop.name, ($event.target as HTMLSelectElement).value)"><option value="" disabled>使用默认值</option><option v-for="option in prop.options" :key="option" :value="option">{{ option || '(空字符串)' }}</option></select>
            <input v-else-if="/^(boolean|Boolean)$/.test(prop.type)" :aria-label="prop.name" type="checkbox" :checked="Boolean(values[prop.name] ?? scalarDefault(prop))" @change="update(prop.name, ($event.target as HTMLInputElement).checked)" />
            <input v-else-if="/^(number|Number)$/.test(prop.type)" :aria-label="prop.name" type="number" :value="values[prop.name] ?? scalarDefault(prop)" @input="($event.target as HTMLInputElement).value !== '' && update(prop.name, Number(($event.target as HTMLInputElement).value))" />
            <textarea v-else-if="typeof values[prop.name] === 'object' && values[prop.name] !== null" :aria-label="prop.name" :value="JSON.stringify(values[prop.name], null, 2)" spellcheck="false" @change="jsonUpdate(prop.name, ($event.target as HTMLTextAreaElement).value)" />
            <input v-else-if="typeof values[prop.name] !== 'function'" :aria-label="prop.name" :value="values[prop.name] ?? scalarDefault(prop) ?? ''" @input="update(prop.name, ($event.target as HTMLInputElement).value)" /><code v-else>函数参数见使用代码</code>
            <small v-if="jsonErrors[prop.name]" role="alert">{{ jsonErrors[prop.name] }}</small>
          </label>
        </div></details>
        <section class="docs-api" aria-label="API 参数">
          <header class="docs-section-heading"><h2>Props <span>{{ selected.props.length }}</span></h2><input v-model="apiSearch" type="search" placeholder="查找参数" aria-label="查找参数" /></header>
          <p v-if="selected.note" class="docs-muted">{{ selected.note }}</p>
          <div class="docs-table-scroll"><table><thead><tr><th>参数</th><th>说明</th><th>类型</th><th>默认值</th></tr></thead><tbody><tr v-for="prop in propsList" :key="prop.name"><td><code>{{ prop.name }}</code><small v-if="prop.required" class="docs-required">必填</small></td><td>{{ prop.description || '公开属性，详见接入说明与源码定义。' }}</td><td><code>{{ prop.type }}</code></td><td><code>{{ prop.default ?? '—' }}</code></td></tr></tbody></table></div>
          <p v-if="!selected.props.length" class="docs-muted">该入口未独立声明 Props，请通过安装说明接入；底层参数以源码与透传契约为准。</p><p v-else-if="!propsList.length" class="docs-muted">没有匹配的参数。</p>
          <h2>Events <span>{{ selected.events.length }}</span></h2><div v-if="selected.events.length" class="docs-table-scroll"><table><thead><tr><th>事件名</th><th>回调参数</th><th>说明</th></tr></thead><tbody><tr v-for="event in selected.events" :key="event.name"><td><code>{{ event.name }}</code></td><td><code>{{ event.type }}</code></td><td>{{ event.description || '由组件触发' }}</td></tr></tbody></table></div><p v-else class="docs-muted">未独立声明事件。透传监听请参考接入说明。</p>
          <h2>Slots <span>{{ selected.slots.length }}</span></h2><div class="docs-slots"><code v-for="slot in selected.slots" :key="slot">#{{ slot }}</code><span v-if="!selected.slots.length" class="docs-muted">未独立声明插槽。</span></div>
        </section>
      </template>
      <section v-else-if="tab === 'code'" class="docs-code"><header class="docs-section-heading"><div><h2>Vue 单文件组件</h2><p class="docs-muted">代码与当前预览参数同步，可复制到业务页面。</p></div><button class="docs-button" @click="copy">{{ copied ? '已复制' : '复制代码' }}</button></header><pre><code>{{ code }}</code></pre></section>
      <section v-else class="docs-guide"><h2>接入说明</h2><p>此文档站是独立 Vite 应用。组件实现统一来自 <code>@repo/ui</code>，业务应用通过 <code>createContextApp(...).ui({ components: [...] })</code> 按需安装，或使用组件的独立导出。</p><p>源码：<code>{{ selected.source || 'packages/ui/src/install.ts' }}</code></p><p v-if="requirements[selected.name]">{{ requirements[selected.name] }}</p><p v-if="categories.get(selected.name) === 'AI 业务组件'" class="docs-muted">AI 组件需要宿主注入真实服务。文档站不提供业务接口，提交与历史记录等网络功能需在接入后验证。</p><pre v-if="selected.readme" class="docs-readme">{{ selected.readme }}</pre><p v-else class="docs-muted">参数来自实际源码声明；结合使用代码与必填参数完成接入。</p></section>
    </main>
  </div>
</template>

<style scoped>
.docs-page { display:grid; grid-template-columns:240px minmax(0,1fr); min-height:calc(100dvh - 90px); color:var(--text-primary); background:var(--bg-container); border-radius:var(--radius-lg); }
.docs-aside { display:flex; flex-direction:column; min-width:0; border-right:1px solid var(--border-default); }
.docs-brand { display:flex; align-items:center; gap:12px; padding:22px 18px; }.docs-brand__symbol { display:grid; place-items:center; width:36px; height:36px; background:var(--brand-500); color:var(--el-color-white); border-radius:var(--radius-md); font-weight:700; }.docs-brand strong { display:block; font-size:15px; }.docs-brand small { display:block; color:var(--text-tertiary); font-size:11px; margin-top:3px; }.docs-count { margin-left:auto; font-size:12px; color:var(--text-tertiary); }
.docs-search { display:block; margin:0 14px 12px; }.docs-search input { width:100%; }.docs-list { overflow:auto; max-height:calc(100dvh - 235px); padding:0 10px 24px; position:sticky; top:8px; }.docs-list h2 { margin:22px 10px 8px; font-size:11px; color:var(--text-tertiary); letter-spacing:.08em; }.docs-item { display:flex; align-items:center; justify-content:space-between; width:100%; border:0; padding:9px 12px; background:transparent; color:var(--text-secondary); text-align:left; font:inherit; font-size:13px; cursor:pointer; border-radius:var(--radius-sm); }.docs-item:hover { background:var(--bg-hover); }.docs-item.active { color:var(--brand-500); background:var(--el-color-primary-light-9); font-weight:600; }
.docs-main { min-width:0; padding:28px clamp(18px,3vw,44px) 48px; }.docs-heading { display:flex; align-items:center; justify-content:space-between; gap:16px; }.docs-eyebrow { color:var(--brand-500); font-size:12px; }.docs-heading h1 { font-size:30px; letter-spacing:-.04em; margin:8px 0; }.docs-heading p { color:var(--text-secondary); font-size:13px; line-height:1.6; margin:8px 0 20px; }.docs-tabs { display:flex; align-items:center; gap:24px; border-bottom:1px solid var(--border-default); margin-bottom:28px; }.docs-tabs button { border:0; background:transparent; color:var(--text-secondary); padding:12px 0; font:inherit; font-size:13px; cursor:pointer; border-bottom:2px solid transparent; }.docs-tabs button.active { color:var(--brand-500); border-bottom-color:var(--brand-500); }.docs-tabs>code { margin-left:auto; font-size:11px; color:var(--text-tertiary); }
.docs-section-heading { display:flex; align-items:center; justify-content:space-between; gap:16px; }.docs-main h2 { font-size:16px; font-weight:600; margin:0 0 16px; }.docs-main h2 span { font-size:12px; color:var(--text-tertiary); font-weight:400; }.docs-section-heading h2 { margin:0; }.docs-preview { min-height:180px; display:flex; align-items:center; justify-content:center; position:relative; padding:28px 0; min-width:0; }.docs-preview>* { max-width:100%; }.docs-preview--wide { display:block; }.docs-preview-actions { display:flex; gap:12px; align-items:center; margin-top:20px; }.docs-preview :deep(.re-loader) { min-height:160px; width:100%; }.docs-preview :deep(.re-image-compare) { height:260px; }.docs-preview :deep(.re-input),.docs-preview :deep(.el-select),.docs-preview :deep(.re-select) { width:min(340px,100%); }.docs-activity { display:block; min-height:34px; font-size:12px; color:var(--text-tertiary); border-top:1px solid var(--border-default); padding:12px 0; overflow-wrap:anywhere; }
.docs-controls { border-top:1px solid var(--border-default); padding:18px 0 24px; }.docs-controls summary { font-size:14px; font-weight:600; cursor:pointer; }.docs-controls summary span { color:var(--text-tertiary); font-size:12px; font-weight:400; margin-left:12px; }.docs-controls-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:18px 24px; margin-top:20px; }.docs-control { display:flex; flex-direction:column; align-items:flex-start; gap:8px; font-size:12px; color:var(--text-secondary); min-width:0; }.docs-control input:not([type=checkbox]),.docs-control select,.docs-control textarea { width:100%; }.docs-control textarea { min-height:74px; font-size:11px; font-family:monospace; }.docs-control small { color:var(--status-error); }.docs-page input,.docs-page select,.docs-page textarea { border:1px solid var(--border-default); border-radius:var(--radius-sm); background:var(--bg-container); color:var(--text-primary); padding:8px 10px; box-sizing:border-box; font:inherit; min-width:0; }.docs-page input[type=checkbox] { width:17px; height:17px; accent-color:var(--brand-500); }.docs-page :is(input,select,textarea,button):focus-visible { outline:2px solid var(--brand-500); outline-offset:3px; }
.docs-button { border:1px solid var(--border-default); background:var(--bg-container); color:var(--text-primary); border-radius:var(--radius-sm); font:inherit; font-size:12px; padding:7px 12px; cursor:pointer; white-space:nowrap; }.docs-button:hover { background:var(--bg-hover); }.docs-button--primary { background:var(--brand-500); color:var(--el-color-white); border-color:var(--brand-500); }.docs-api { border-top:1px solid var(--border-default); padding-top:24px; }.docs-api>h2 { margin-top:28px; }.docs-muted,.docs-requirement { font-size:12px; color:var(--text-secondary); line-height:1.7; }.docs-table-scroll { overflow:auto; margin-top:16px; }.docs-page table { width:100%; border-collapse:collapse; font-size:12px; text-align:left; }.docs-page th { color:var(--text-tertiary); font-weight:500; background:var(--bg-fill); }.docs-page td,.docs-page th { border-bottom:1px solid var(--border-default); padding:13px 12px; vertical-align:top; }.docs-page td:first-child { min-width:110px; }.docs-page td:nth-child(2) { min-width:220px; }.docs-page td code { font-size:11px; overflow-wrap:anywhere; white-space:pre-wrap; }.docs-page td:nth-child(3) { min-width:160px; max-width:320px; }.docs-required { display:block; color:var(--status-warning); font-size:10px; margin-top:4px; }.docs-slots { display:flex; flex-wrap:wrap; gap:8px; }.docs-slots code { background:var(--bg-fill); border-radius:var(--radius-sm); padding:6px 10px; font-size:12px; }.docs-code pre,.docs-readme { background:var(--bg-fill); border-radius:var(--radius-md); padding:20px; font-size:12px; line-height:1.8; overflow:auto; }.docs-guide p { font-size:13px; line-height:1.8; }.docs-readme { white-space:pre-wrap; overflow-wrap:anywhere; }.docs-pending { display:flex; align-items:center; gap:10px; color:var(--text-secondary); font-size:13px; }.docs-pending::before { content:''; width:16px; height:16px; border:2px solid var(--border-default); border-top-color:var(--brand-500); border-radius:50%; animation:docs-spin .7s linear infinite; }@keyframes docs-spin { to { transform:rotate(360deg); } }.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
@media(max-width:900px) { .docs-page { grid-template-columns:185px minmax(0,1fr); }.docs-tabs { gap:18px; }.docs-tabs>code { display:none; } }
@media(max-width:600px) { .docs-page { display:block; }.docs-aside { border-right:0; border-bottom:1px solid var(--border-default); }.docs-brand { padding:14px; }.docs-list { display:flex; max-height:130px; position:static; gap:18px; }.docs-list section { min-width:145px; }.docs-list h2 { margin:6px 10px; }.docs-main { padding:22px 16px; }.docs-heading h1 { font-size:25px; }.docs-preview-actions { flex-wrap:wrap; }.docs-controls-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }.docs-controls summary span { display:block; margin:6px 0 0; }.docs-heading { align-items:flex-start; }.docs-tabs { gap:20px; } }
@media(prefers-reduced-motion:reduce) { .docs-pending::before { animation:none; } }
</style>
