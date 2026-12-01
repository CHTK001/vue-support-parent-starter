<script setup lang="ts">
import { computed } from 'vue'
import DocsRichText from './DocsRichText.vue'
import type { DocMeta, DocProp } from './types'

const props = withDefaults(defineProps<{ meta: DocMeta; query?: string }>(), { query: '' })
const matches = (...values: Array<string | undefined>) => values.join(' ').toLowerCase().includes(props.query.trim().toLowerCase())
const propMatches = (field: DocProp) => matches(field.name, field.type, field.description, field.source)
const fields = computed(() => props.meta.props.filter(propMatches))
const events = computed(() => props.meta.events.filter(item => matches(item.name, item.type, item.description)))
const slots = computed(() => props.meta.slotDetails.filter(item => matches(item.name, item.type, item.description, item.bindings.join(' '))))
const methods = computed(() => props.meta.methods.filter(item => matches(item.name, item.type, item.description)))
const structures = computed(() => props.meta.structures.map(item => ({ ...item, fields: matches(item.name, item.description) ? item.fields : item.fields.filter(propMatches) })).filter(item => item.fields.length))
const count = computed(() => fields.value.length + events.value.length + slots.value.length + methods.value.length + structures.value.length)
/** 可选值展示：脚本侧拼装，避免模板内联 .map 回调丢类型 */
const optionValues = (prop: DocProp): string => prop.options.map(option => JSON.stringify(option.value)).join(' / ')
</script>

<template>
  <div class="docs-contract">
    <p class="docs-contract__note">类型与默认值读取当前公开实现及其继承声明。<code>—</code> 表示源码没有显式默认值；底层组件的隐式默认值不在这里猜测。ref API 区分方法与公开状态，不包含未公开的内部函数。</p>
    <p v-for="note in meta.passthrough" :key="note" class="docs-contract__note">{{ note }}</p>
    <p v-if="!count" class="docs-contract__note" role="status">没有匹配的 API，请调整搜索词。</p>
    <section v-if="fields.length">
      <h2>参数 <small>{{ fields.length }} 项</small></h2>
      <div class="docs-contract__scroll" tabindex="0" aria-label="参数表，横向滚动查看">
        <table><thead><tr><th>名称 / 声明来源</th><th>类型 / 值域</th><th>默认值</th><th>用途</th></tr></thead><tbody>
          <tr v-for="field in fields" :key="field.name"><td><code>{{ field.name }}</code><strong v-if="field.required" class="docs-contract__required">必填</strong><small>{{ field.source }}</small></td><td><code>{{ field.type }}</code><span v-if="field.options.length" class="docs-contract__options">可选值：{{ optionValues(field) }}</span></td><td><code>{{ field.default ?? '—' }}</code></td><td><DocsRichText :source="field.description" /></td></tr>
        </tbody></table>
      </div>
    </section>
    <section v-if="events.length">
      <h2>事件 <small>{{ events.length }} 项</small></h2>
      <div class="docs-contract__scroll" tabindex="0" aria-label="事件表"><table><thead><tr><th>事件名</th><th>回调参数</th><th>触发时机</th></tr></thead><tbody><tr v-for="event in events" :key="event.name"><td><code>{{ event.name }}</code></td><td><code>{{ event.type }}</code></td><td><DocsRichText :source="event.description" /></td></tr></tbody></table></div>
    </section>
    <section v-if="slots.length">
      <h2>插槽 <small>{{ slots.length }} 项</small></h2>
      <p class="docs-contract__note">动态名称在运行时生成；作用域类型未声明的项目会列出实际绑定字段，表达式不冒充 TypeScript 类型。具名插槽留空时保留组件默认内容。</p>
      <div class="docs-contract__scroll" tabindex="0" aria-label="插槽表"><table><thead><tr><th>名称</th><th>作用域参数</th><th>模板绑定</th><th>用途</th></tr></thead><tbody><tr v-for="slot in slots" :key="slot.name"><td><code>{{ slot.name }}</code><small>{{ slot.source }}</small></td><td><code>{{ slot.type }}</code></td><td><code v-if="slot.bindings.length">{{ slot.bindings.join('; ') }}</code><span v-else class="docs-contract__empty">—</span></td><td><DocsRichText :source="slot.description" /></td></tr></tbody></table></div>
    </section>
    <section v-if="methods.length">
      <h2>公开方法与状态 <small>{{ methods.length }} 项</small></h2>
      <p class="docs-contract__note">通过模板 ref 在挂载后调用；带 Ref / ComputedRef 的成员为状态，不是可调用函数。</p>
      <div class="docs-contract__scroll" tabindex="0" aria-label="公开成员表"><table><thead><tr><th>名称 / 分类</th><th>签名</th><th>用途</th></tr></thead><tbody><tr v-for="method in methods" :key="method.name"><td><code>{{ method.name }}</code><small>{{ method.kind === 'method' ? '方法' : '状态' }} · {{ method.source }}</small></td><td><code>{{ method.type }}</code></td><td><DocsRichText :source="method.description" /></td></tr></tbody></table></div>
    </section>
    <section v-if="structures.length">
      <h2>复杂配置与负载结构 <small>{{ structures.length }} 项</small></h2>
      <details v-for="structure in structures" :key="structure.name" :open="Boolean(query.trim())" class="docs-contract__structure">
        <summary><code>{{ structure.name }}</code><span>{{ structure.fields.length }} 个字段</span></summary>
        <DocsRichText v-if="structure.description" :source="structure.description" />
        <p class="docs-contract__note">{{ structure.source }}</p>
        <div class="docs-contract__scroll" tabindex="0" :aria-label="`${structure.name} 字段表`"><table><thead><tr><th>字段</th><th>类型</th><th>用途</th></tr></thead><tbody><tr v-for="field in structure.fields" :key="field.name"><td><code>{{ field.name }}</code><strong v-if="field.required" class="docs-contract__required">必填</strong><small>{{ field.source }}</small></td><td><code>{{ field.type }}</code></td><td><DocsRichText :source="field.description" /></td></tr></tbody></table></div>
      </details>
    </section>
    <p v-if="!meta.props.length && !meta.events.length && !meta.slotDetails.length && !meta.methods.length" class="docs-contract__note">该入口未声明页面组件 Props、事件、插槽或 ref API。插件安装与子组件出口请查看接入说明。</p>
  </div>
</template>

<style scoped>
.docs-contract { min-width: 0; }
.docs-contract section { margin-block: 26px; }
.docs-contract h2 { color: var(--text-primary); font-size: 16px; }
.docs-contract h2 small { margin-inline-start: 8px; font-size: 12px; font-weight: 400; color: var(--text-tertiary); }
.docs-contract__note { color: var(--text-secondary); font-size: 12px; line-height: 1.8; overflow-wrap: anywhere; }
.docs-contract__scroll { max-width: 100%; overflow: auto; }
.docs-contract table { border-collapse: collapse; width: 100%; text-align: left; font-size: 12px; }
.docs-contract :is(th, td) { padding: 10px 12px; border-bottom: 1px solid var(--border-default); vertical-align: top; }
.docs-contract th { background: var(--bg-fill); color: var(--text-secondary); font-weight: 600; }
.docs-contract td:first-child { min-width: 140px; }
.docs-contract td:nth-child(2) { min-width: 220px; max-width: 420px; }
.docs-contract td:last-child { min-width: 220px; }
.docs-contract code { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11px; }
.docs-contract td > small { display: block; color: var(--text-tertiary); font-size: 10px; margin-block-start: 5px; overflow-wrap: anywhere; }
.docs-contract__required { display: inline-block; margin-inline-start: 6px; color: var(--status-warning); font-size: 10px; }
.docs-contract__options { display: block; color: var(--text-secondary); margin-block-start: 6px; }
.docs-contract__empty { color: var(--text-tertiary); }
.docs-contract__structure { margin-block: 12px; border-block-end: 1px solid var(--border-default); }
.docs-contract__structure summary { display: flex; justify-content: space-between; gap: 16px; cursor: pointer; padding-block: 10px; }
.docs-contract__structure summary span { color: var(--text-tertiary); font-size: 12px; }
.docs-contract :deep(.docs-markdown p) { margin: 0; font-size: 12px; }
</style>
