<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import ReErrorState from '@repo/ui/re-error-state'
const props = withDefaults(defineProps<{ source: string; code?: boolean; language?: string }>(), { code: false, language: 'vue' })
const html = ref('')
const failed = ref(false)
const pending = ref(false)
let generation = 0
async function render() {
  const ticket = ++generation
  html.value = ''
  failed.value = false
  pending.value = Boolean(props.source.trim())
  if (!pending.value) return
  try {
    const renderer = await import('./render')
    if (ticket === generation) html.value = props.code ? renderer.highlight(props.source, props.language) : renderer.renderMarkdown(props.source)
  } catch {
    if (ticket === generation) failed.value = true
  } finally {
    if (ticket === generation) pending.value = false
  }
}
watch(() => [props.source, props.code, props.language], () => { void render() }, { immediate: true })
onBeforeUnmount(() => { ++generation })
</script>

<template>
  <div class="docs-rich-text">
    <ReErrorState v-if="failed" title="文档渲染未加载" description="代码与 Markdown 渲染模块加载失败，请重试。" @retry="render" />
    <pre v-if="code"><code v-if="html" class="hljs" v-html="html" /><code v-else>{{ source }}</code></pre>
    <article v-else-if="html" class="docs-markdown" v-html="html" />
    <p v-else-if="pending" role="status">正在排版文档…</p>
    <span v-else-if="!failed && !source.trim()">—</span>
  </div>
</template>

<style>
.docs-rich-text { min-width: 0; color: var(--text-primary); font-size: 13px; line-height: 1.8; overflow-wrap: anywhere; }
.docs-rich-text pre { overflow: auto; white-space: pre; background: var(--bg-fill); border: 1px solid var(--border-default); border-radius: var(--radius-md); padding: 16px; font-size: 12px; line-height: 1.8; }
.docs-rich-text code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.docs-markdown :is(h1,h2,h3,h4) { color: var(--text-primary); line-height: 1.5; margin-block: 24px 10px; }
.docs-markdown :is(ul,ol) { padding-inline-start: 24px; }
.docs-markdown p { margin-block: 10px; }
.docs-markdown :not(pre) > code { color: var(--brand-600); background: var(--bg-fill); border-radius: var(--radius-sm); padding-inline: 4px; }
.docs-markdown blockquote { margin-inline: 0; border-inline-start: 3px solid var(--brand-500); padding-inline-start: 14px; color: var(--text-secondary); }
.docs-markdown a { color: var(--brand-500); text-underline-offset: 3px; }
.docs-markdown img { max-width: 100%; }
.docs-markdown table { display: block; max-width: 100%; overflow: auto; }
.docs-rich-text .hljs { color: var(--text-primary); }
.docs-rich-text :is(.hljs-comment,.hljs-quote) { color: var(--text-tertiary); font-style: italic; }
.docs-rich-text :is(.hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-meta) { color: var(--brand-600); }
.docs-rich-text :is(.hljs-string,.hljs-regexp,.hljs-addition) { color: var(--status-success); }
.docs-rich-text :is(.hljs-number,.hljs-attr,.hljs-attribute,.hljs-built_in) { color: var(--status-warning); }
.docs-rich-text :is(.hljs-title,.hljs-name,.hljs-tag) { color: var(--brand-500); }
.docs-rich-text :is(.hljs-deletion,.hljs-symbol,.hljs-bullet) { color: var(--status-error); }
</style>
