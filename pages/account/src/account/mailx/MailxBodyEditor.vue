<template>
  <div class="mx-editor" :class="`is-${mode}`">
    <ReRichText
      v-if="mode === 'html'"
      v-model="text"
      class="mx-editor__rich"
      :placeholder="placeholder || '正文内容（支持标题 / 加粗 / 列表 / 引用 / 链接 / 图片）'"
    />
    <div v-else-if="mode === 'markdown'" class="mx-editor__md">
      <textarea
        v-model="text"
        class="mx-editor__source"
        spellcheck="false"
        :placeholder="placeholder || 'Markdown 正文，例如 ## 标题、**加粗**、- 列表、[链接](https://example.com)'"
      ></textarea>
      <div class="mx-editor__preview" aria-label="Markdown 预览">
        <div class="mx-editor__preview-body markdown-body" v-html="previewHtml"></div>
      </div>
    </div>
    <textarea
      v-else
      v-model="text"
      class="mx-editor__source is-plain"
      :placeholder="placeholder || '正文内容'"
    ></textarea>
  </div>
</template>

<script setup lang="ts">
/**
 * 写信正文编辑器：纯文本 / HTML（TipTap 富文本组件）/ Markdown（源码 + 实时预览）。
 *
 * <p>三种模式共用同一个 `v-model`：切模式时由写信面板做格式换算，
 * 组件只负责渲染与回传当前正文。Markdown 用 `marked` 转 HTML（发送时也走同一份转换），
 * 预览只在本地渲染，不会把脚本带进邮件。</p>
 */
import { computed, ref, watch } from 'vue';
import ReRichText from '@repo/ui/re-rich-text';
import { markdownToHtml } from './mailx-format';

const props = defineProps<{
  modelValue: string;
  mode: 'text' | 'html' | 'markdown';
  placeholder?: string;
}>();

const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>();

/** 当前正文（HTML 模式下是 HTML，其余是源码） */
const text = ref(props.modelValue || '');

watch(() => props.modelValue, (value) => {
  if (value !== text.value) {
    text.value = value || '';
  }
});

watch(text, (value) => {
  emit('update:modelValue', value);
});

/** Markdown 预览 HTML（本地安全子集渲染，不执行脚本） */
const previewHtml = computed(() => markdownToHtml(text.value || ''));
</script>

<style scoped>
.mx-editor {
  display: flex;
  flex: 1;
  min-height: 0;
}

.mx-editor__rich {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.mx-editor__rich :deep(.re-rich-text) {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.mx-editor__rich :deep(.re-rich-text__content) {
  flex: 1;
  min-height: 220px;
  overflow: auto;
}

.mx-editor__md {
  display: flex;
  flex: 1;
  gap: 10px;
  min-height: 0;
}

.mx-editor__source {
  flex: 1;
  min-width: 0;
  min-height: 220px;
  padding: 10px 12px;
  border: 1px solid var(--border-default);
  border-radius: 10px;
  outline: none;
  background: var(--bg-container);
  color: var(--text-primary);
  font: 13px/1.65 "SFMono-Regular", Consolas, "Microsoft YaHei", monospace;
  resize: none;
}

.mx-editor__source.is-plain {
  font: 13.5px/1.7 "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
}

.mx-editor__source:focus {
  border-color: var(--brand-500);
}

.mx-editor__preview {
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--bg-fill);
}

.mx-editor__preview-body {
  color: var(--text-primary);
  font: 13.5px/1.7 "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
  word-break: break-word;
}

.mx-editor__preview-body :deep(h1),
.mx-editor__preview-body :deep(h2),
.mx-editor__preview-body :deep(h3) {
  margin: 0.6em 0 0.4em;
  font-weight: 700;
  line-height: 1.35;
}

.mx-editor__preview-body :deep(p) {
  margin: 0.4em 0;
}

.mx-editor__preview-body :deep(ul),
.mx-editor__preview-body :deep(ol) {
  margin: 0.4em 0;
  padding-left: 1.4em;
}

.mx-editor__preview-body :deep(blockquote) {
  margin: 0.5em 0;
  padding-left: 10px;
  border-left: 2px solid var(--border-default);
  color: var(--text-secondary);
}

.mx-editor__preview-body :deep(code) {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--bg-hover);
  font-family: Consolas, monospace;
  font-size: 0.92em;
}

.mx-editor__preview-body :deep(pre) {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--bg-hover);
  overflow: auto;
}

.mx-editor__preview-body :deep(a) {
  color: var(--brand-600);
}

.mx-editor__preview-body :deep(img) {
  max-width: 100%;
  height: auto;
}

.mx-editor__preview-body :deep(hr) {
  border: 0;
  border-top: 1px solid var(--border-subtle);
  margin: 0.8em 0;
}
</style>
