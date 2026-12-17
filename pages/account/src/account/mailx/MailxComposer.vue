<template>
  <div class="mx-compose" role="dialog" aria-label="写邮件">
    <header class="mx-compose__bar">
      <span class="mx-compose__title">写邮件</span>
      <span class="mx-compose__spacer" />
      <button type="button" class="mx-icon" title="关闭" aria-label="关闭" @click="$emit('close')">
        <ReIcon name="Close" :size="16" />
      </button>
    </header>

    <div class="mx-compose__fields">
      <label class="mx-field">
        <span class="mx-field__label">收件人</span>
        <input v-model="form.to" class="mx-input" placeholder="a@example.com，多个用逗号分隔" autocomplete="off" />
      </label>
      <label class="mx-field">
        <span class="mx-field__label">抄送</span>
        <input v-model="form.cc" class="mx-input" placeholder="可空，多个用逗号分隔" autocomplete="off" />
      </label>
      <label class="mx-field">
        <span class="mx-field__label">主题</span>
        <input v-model="form.subject" class="mx-input" placeholder="邮件主题" autocomplete="off" />
      </label>
      <label class="mx-field">
        <span class="mx-field__label">正文格式</span>
        <ReSegmented
          :model-value="form.contentType"
          :options="contentTypeOptions"
          size="small"
          aria-label="正文格式"
          @update:model-value="setContentType"
        />
        <span class="mx-field__hint" title="HTML 用富文本组件编辑；Markdown 边写边预览；两者都能注入已读回执">HTML 组件 / Markdown</span>
      </label>
      <label class="mx-field">
        <span class="mx-field__label">已读回执</span>
        <ReSegmented
          :model-value="form.tracking ? 'on' : 'off'"
          :options="trackingOptions"
          size="small"
          aria-label="已读回执"
          @update:model-value="setTracking"
        />
        <span
          class="mx-field__hint"
          :title="form.contentType === 'text'
            ? '纯文本正文不注入回执：先切到 HTML 或 Markdown'
            : '在正文尾部注入 1×1 像素（HTML img），收件人打开邮件时回访本站并计数；很多邮箱默认不加载远程图片，未记录不等于未读'"
        >{{ form.contentType === 'text' ? '纯文本不注入' : '像素 + 打开计数' }}</span>
      </label>
      <MailxBodyEditor v-model="form.content" :mode="form.contentType" placeholder="正文内容" />
    </div>

    <footer class="mx-compose__foot">
      <span class="mx-compose__sender">发件账号：{{ sender || '—' }}<template v-if="!sendable">（该账号未配置发信能力）</template></span>
      <button v-if="draftable" type="button" class="mx-btn" :disabled="savingDraft" @click="onDraft">
        {{ savingDraft ? '保存中…' : '存草稿' }}
      </button>
      <button type="button" class="mx-btn is-primary" :disabled="sending || !sendable" @click="onSend">
        {{ sending ? '发送中…' : '发送' }}
      </button>
    </footer>
  </div>
</template>

<script setup lang="ts">
/**
 * MailX 写信面板：收件人 / 抄送 / 主题 / 正文，正文格式（纯文本 / HTML）与阅读回执开关。
 *
 * <p>回执只在 HTML 正文生效（后端注入 1×1 像素）；纯文本时开关仍是用户意图，
 * 但界面明确提示「不注入」，发起时也不会带 tracking。</p>
 */
import { reactive, watch } from 'vue';
import ReIcon from '@repo/ui/re-icon';
import ReSegmented from '@repo/ui/re-segmented';
import type { MailboxSendRequest } from '../api/mailbox';
import { markdownToHtml, plainToHtml } from './mailx-format';
import MailxBodyEditor from './MailxBodyEditor.vue';

const props = defineProps<{
  sender?: string;
  sendable?: boolean;
  draftable?: boolean;
  sending?: boolean;
  savingDraft?: boolean;
  prefill?: Partial<MailboxSendRequest> | null;
}>();

const emit = defineEmits<{
  (e: 'send', payload: MailboxSendRequest): void;
  (e: 'draft', payload: MailboxSendRequest): void;
  (e: 'close'): void;
}>();

interface ComposeForm {
  to: string;
  cc: string;
  subject: string;
  content: string;
  contentType: 'text' | 'html' | 'markdown';
  tracking: boolean;
}

const form = reactive<ComposeForm>({
  to: '',
  cc: '',
  subject: '',
  content: '',
  contentType: 'text',
  tracking: true,
});

const contentTypeOptions = [
  { label: '纯文本', value: 'text' },
  { label: 'HTML', value: 'html' },
  { label: 'Markdown', value: 'markdown' },
];

const trackingOptions = [
  { label: '开启', value: 'on' },
  { label: '关闭', value: 'off' },
];

/** 外部预填（回复 / 转发）变化时同步到表单 */
watch(() => props.prefill, (prefill) => {
  if (!prefill) return;
  form.to = prefill.to || '';
  form.cc = Array.isArray(prefill.cc) ? prefill.cc.join(', ') : (prefill.cc as unknown as string) || '';
  form.subject = prefill.subject || '';
  form.content = prefill.content || '';
  const contentType = prefill.contentType === 'html' ? 'html' : 'text';
  form.contentType = contentType;
  form.tracking = prefill.tracking !== false;
}, { immediate: true });

/**
 * 切换正文格式。
 *
 * @param value text / html
 */
function setContentType(value: string | number | boolean): void {
  const next: ComposeForm['contentType'] = value === 'html' ? 'html' : value === 'markdown' ? 'markdown' : 'text';
  if (next === form.contentType) {
    return;
  }
  form.content = convertBody(form.content, form.contentType, next);
  form.contentType = next;
}

/**
 * 切换正文格式时的内容换算。
 *
 * <p>纯文本 → HTML/Markdown 直接保留文本（HTML 会转义换行）；
 * HTML/Markdown → 纯文本用 DOM 取纯文本（会丢格式，切换前提示过）。
 * Markdown → HTML 用发送时同一份 `marked` 转换，保证预览与发出的一致。</p>
 *
 * @param content 原正文
 * @param from 原格式
 * @param to 目标格式
 * @returns 换算后的正文
 */
function convertBody(content: string, from: ComposeForm['contentType'], to: ComposeForm['contentType']): string {
  const raw = content || '';
  if (from === to) {
    return raw;
  }
  if (to === 'html') {
    return from === 'markdown' ? markdownToHtml(raw) : plainToHtml(raw);
  }
  if (from === 'html') {
    return htmlToText(raw);
  }
  return raw;
}

/**
 * HTML → 纯文本（保留可见文字与换行）。
 *
 * @param html HTML 片段
 * @returns 纯文本
 */
function htmlToText(html: string): string {
  const box = document.createElement('div');
  box.innerHTML = html;
  return (box.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * 切换阅读回执。
 *
 * @param value on / off
 */
function setTracking(value: string | number | boolean): void {
  form.tracking = value === 'on';
}

/**
 * 组装提交体：HTML 时把纯文本正文转义并保留换行。
 *
 * @param withTracking 是否携带回执意图
 */
function payload(withTracking: boolean): MailboxSendRequest {
  const mode = form.contentType;
  const content = mode === 'html'
    ? form.content
    : mode === 'markdown'
      ? markdownToHtml(form.content || '')
      : form.content;
  const isHtml = mode !== 'text';
  return {
    to: form.to.trim(),
    cc: form.cc
      .split(/[,，;；\s]+/)
      .map(item => item.trim())
      .filter(Boolean),
    subject: form.subject.trim(),
    content,
    contentType: isHtml ? 'html' : 'text',
    tracking: isHtml && withTracking && form.tracking ? true : undefined,
  };
}

/** 提交发送 */
function onSend(): void {
  emit('send', payload(true));
}

/** 保存草稿（草稿不带回执意图） */
function onDraft(): void {
  emit('draft', payload(false));
}
</script>

<style scoped>
.mx-compose {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  background: var(--bg-container);
}

.mx-compose__bar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 46px;
  padding: 0 12px 0 18px;
  border-bottom: 1px solid var(--border-subtle);
}

.mx-compose__title {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 700;
}

.mx-compose__spacer {
  flex: 1;
}

.mx-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}

.mx-icon:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mx-compose__fields {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  padding: 14px 18px;
  overflow: auto;
}

.mx-field {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mx-field__label {
  flex: none;
  width: 62px;
  color: var(--text-secondary);
  font-size: 12px;
}

.mx-field__hint {
  color: var(--text-tertiary);
  font-size: 11px;
}

.mx-input,
.mx-textarea {
  flex: 1;
  width: 100%;
  padding: 7px 10px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  outline: none;
  background: var(--bg-container);
  color: var(--text-primary);
  font: 13px "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
}

.mx-input:focus,
.mx-textarea:focus {
  border-color: var(--brand-500);
}

.mx-textarea {
  flex: 1;
  min-height: 220px;
  resize: none;
  line-height: 1.6;
}

.mx-compose__foot {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: flex-end;
  padding: 10px 18px;
  border-top: 1px solid var(--border-subtle);
}

.mx-compose__sender {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-btn {
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-container);
  color: var(--text-secondary);
  font-size: 13px;
  cursor: pointer;
}

.mx-btn:hover:not(:disabled) {
  border-color: var(--brand-500);
  color: var(--brand-600);
}

.mx-btn.is-primary {
  border-color: transparent;
  background: var(--brand-600);
  color: var(--text-inverse);
  font-weight: 600;
}

.mx-btn.is-primary:hover:not(:disabled) {
  background: var(--brand-500);
  color: var(--text-inverse);
}

.mx-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
