<template>
  <section class="mx-reader" aria-label="邮件详情">
    <header class="mx-reader__bar">
      <div class="mx-reader__actions">
        <button type="button" class="mx-icon" title="回复" aria-label="回复" :disabled="!ready" @click="$emit('reply')">
          <ReIcon name="ChatDotRound" :size="15" />
        </button>
        <button type="button" class="mx-icon" title="回复全部" aria-label="回复全部" :disabled="!ready" @click="$emit('reply-all')">
          <ReIcon name="ChatLineRound" :size="15" />
        </button>
        <button type="button" class="mx-icon" title="转发" aria-label="转发" :disabled="!ready" @click="$emit('forward')">
          <ReIcon name="Promotion" :size="15" />
        </button>
        <span class="mx-reader__sep" />
        <button type="button" class="mx-icon" :title="message?.flagged ? '取消星标' : '标星'" :aria-label="message?.flagged ? '取消星标' : '标星'" :disabled="!ready" @click="$emit('toggle-flag')">
          <ReIcon :name="message?.flagged ? 'StarFilled' : 'Star'" :size="15" :class="{ 'is-flagged': message?.flagged }" />
        </button>
        <button type="button" class="mx-icon" :title="message?.unread ? '标为已读' : '标为未读'" :aria-label="message?.unread ? '标为已读' : '标为未读'" :disabled="!ready" @click="$emit('toggle-seen')">
          <ReIcon :name="message?.unread ? 'Message' : 'View'" :size="15" />
        </button>
        <button type="button" class="mx-icon" title="移动到文件夹" aria-label="移动到文件夹" :disabled="!ready" @click="$emit('move')">
          <ReIcon name="Folder" :size="15" />
        </button>
        <button type="button" class="mx-icon" title="导出原文" aria-label="导出原文" :disabled="!ready" @click="$emit('export')">
          <ReIcon name="Download" :size="15" />
        </button>
        <button type="button" class="mx-icon is-danger" title="删除" aria-label="删除" :disabled="!ready" @click="$emit('delete')">
          <ReIcon name="Delete" :size="15" />
        </button>
      </div>
      <button type="button" class="mx-icon" title="关闭" aria-label="关闭" @click="$emit('close')">
        <ReIcon name="Close" :size="16" />
      </button>
    </header>

    <div v-if="loading" class="mx-reader__state">
      <span class="mx-reader__spinner" aria-hidden="true" />
      <span>正在读取邮件…</span>
    </div>
    <div v-else-if="error" class="mx-reader__state is-error" role="status">
      <ReIcon name="Warning" :size="16" />
      <span>{{ error }}</span>
      <button type="button" @click="$emit('retry')">重试</button>
    </div>

    <article v-else-if="message" class="mx-reader__body">
      <h2 class="mx-reader__subject">{{ subjectOf(message) }}</h2>

      <div class="mx-reader__meta">
        <span class="mx-avatar" :class="`tone-${avatarTone(senderAddress(message.from))}`" aria-hidden="true">
          {{ initialsOf(message.from) }}
        </span>
        <div class="mx-reader__who">
          <div class="mx-reader__from">
            <b>{{ senderName(message.from) }}</b>
            <span class="mx-reader__addr">&lt;{{ senderAddress(message.from) }}&gt;</span>
          </div>
          <div class="mx-reader__to" :title="`收件人：${message.to || '—'}`">
            收件人：{{ message.to || '—' }}<template v-if="message.cc"> · 抄送：{{ message.cc }}</template>
          </div>
        </div>
        <span class="mx-reader__date">{{ fullTime(message.sentAt) }}</span>
      </div>

      <div v-if="message.attachments?.length" class="mx-reader__files">
        <button
          v-for="file in message.attachments"
          :key="file.index + '-' + file.name"
          type="button"
          class="mx-file"
          :disabled="file.index < 0"
          :title="file.index < 0 ? '该收信来源只提供附件名，暂不支持下载' : `下载 ${file.name}`"
          @click="file.index >= 0 && $emit('download', file)"
        >
          <ReIcon name="Paperclip" :size="13" />
          <span class="ellipsis">{{ file.name }}</span>
          <em v-if="file.size && file.size > 0">{{ sizeText(file.size) }}</em>
        </button>
      </div>

      <div class="mx-reader__content">
        <iframe
          v-if="message.contentType === 'html'"
          class="mx-reader__frame"
          sandbox="allow-same-origin allow-popups"
          referrerpolicy="no-referrer"
          :srcdoc="htmlDocument"
          :title="`正文：${subjectOf(message)}`"
        ></iframe>
        <pre v-else class="mx-reader__text">{{ message.content || message.preview || '（无正文）' }}</pre>
      </div>
    </article>

    <div v-else class="mx-reader__state">
      <ReIcon name="Message" :size="26" />
      <span>从左侧选择一封邮件开始阅读</span>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * MailX 阅读区：工具条 + 主题 + 发件人/收件人/时间 + 附件 + 正文。
 *
 * <p>HTML 正文放沙箱 iframe（`srcdoc`，禁止脚本与同源脚本执行），
 * 与列表共用同一套时间/名称口径；加载与失败状态都显式渲染，不留空白。</p>
 */
import { computed } from 'vue';
import ReIcon from '@repo/ui/re-icon';
import type { MailboxAttachment, MailboxMessage } from '../api/mailbox';
import {
  avatarTone,
  fullTime,
  initialsOf,
  senderAddress,
  senderName,
  subjectOf,
} from './mailx-format';

const props = defineProps<{
  message?: MailboxMessage | null;
  loading?: boolean;
  error?: string;
}>();

defineEmits<{
  (e: 'close'): void;
  (e: 'reply'): void;
  (e: 'reply-all'): void;
  (e: 'forward'): void;
  (e: 'toggle-flag'): void;
  (e: 'toggle-seen'): void;
  (e: 'move'): void;
  (e: 'delete'): void;
  (e: 'export'): void;
  (e: 'download', file: MailboxAttachment): void;
  (e: 'retry'): void;
}>();

/** 详情已就绪（有消息且不在加载） */
const ready = computed(() => !!props.message && !props.loading);

/**
 * HTML 正文文档：包一层基础排版，正文里的样式不污染宿主页面。
 *
 * <p>内嵌图（data URI）原样保留；外链图片由浏览器按 referrer 策略加载，
 * 是否放行交给邮件自身内容，不做二次改写。</p>
 */
const htmlDocument = computed(() => {
  const msg = props.message;
  const content = msg?.content || msg?.preview || '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8" />
<style>
  html,body{margin:0;padding:0;background:transparent;color:inherit;}
  body{font:14px/1.65 "Segoe UI","Microsoft YaHei",system-ui,sans-serif;word-break:break-word;}
  img{max-width:100%;height:auto;}
  a{color:var(--brand-600,#4b6bfb);}
  blockquote{margin:8px 0;padding-left:12px;border-left:2px solid var(--border-default,#dcdfe6);color:inherit;}
  table{max-width:100%;border-collapse:collapse;}
  pre{white-space:pre-wrap;}
</style></head><body>${content}</body></html>`;
});

/**
 * 附件大小文本（未知返回空）。
 *
 * @param size 字节数
 */
function sizeText(size: number): string {
  if (!size || size < 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}
</script>

<style scoped>
.mx-reader {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--bg-container);
}

.mx-reader__bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  height: 44px;
  padding: 0 10px;
  border-bottom: 1px solid var(--border-subtle);
}

.mx-reader__actions {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 2px;
}

.mx-reader__sep {
  width: 1px;
  height: 18px;
  margin: 0 6px;
  background: var(--border-subtle);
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

.mx-icon:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mx-icon:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.mx-icon.is-danger:hover:not(:disabled) {
  color: var(--status-danger, var(--pulse-alarm));
}

.mx-icon .is-flagged {
  color: var(--status-warning, var(--pulse-unknown));
}

.mx-reader__state {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--text-tertiary);
  font-size: 13px;
}

.mx-reader__state.is-error {
  color: var(--sev-p2-text, var(--pulse-alarm));
}

.mx-reader__state button {
  border: 0;
  background: transparent;
  color: var(--brand-600);
  font-size: 12px;
  text-decoration: underline;
  cursor: pointer;
}

.mx-reader__spinner {
  width: 18px;
  height: 18px;
  border: 2px solid var(--border-default);
  border-top-color: var(--brand-500);
  border-radius: 50%;
  animation: mx-spin 0.9s linear infinite;
}

@keyframes mx-spin {
  to {
    transform: rotate(360deg);
  }
}

.mx-reader__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 16px 22px 18px;
}

.mx-reader__subject {
  margin: 0 0 14px;
  font-size: 21px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--text-primary);
}

.mx-reader__meta {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.mx-avatar {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  color: var(--text-inverse);
  font-size: 15px;
  font-weight: 600;
  text-transform: uppercase;
}

.mx-avatar.tone-0 { background: var(--brand-500); }
.mx-avatar.tone-1 { background: var(--status-success, var(--pulse-online)); }
.mx-avatar.tone-2 { background: var(--status-warning, var(--pulse-unknown)); }
.mx-avatar.tone-3 { background: var(--sev-p2-text, var(--pulse-alarm)); }
.mx-avatar.tone-4 { background: var(--brand-600); }
.mx-avatar.tone-5 { background: var(--text-tertiary); }

.mx-reader__who {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.mx-reader__from {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 13px;
  white-space: nowrap;
}

.mx-reader__addr {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-reader__to {
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-reader__date {
  flex: none;
  color: var(--text-tertiary);
  font-size: 12px;
  white-space: nowrap;
}

.mx-reader__files {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 0 2px;
}

.mx-file {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 260px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.mx-file span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-file em {
  flex: none;
  color: var(--text-tertiary);
  font-size: 11px;
  font-style: normal;
}

.mx-file:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.mx-reader__content {
  flex: 1;
  min-height: 0;
  padding-top: 12px;
  overflow: auto;
}

.mx-reader__frame {
  width: 100%;
  height: 100%;
  min-height: 320px;
  border: 0;
  background: transparent;
}

.mx-reader__text {
  margin: 0;
  color: var(--text-primary);
  font: 13.5px/1.7 "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
  white-space: pre-wrap;
  word-break: break-word;
}

@media (prefers-reduced-motion: reduce) {
  .mx-reader__spinner {
    animation: none;
  }
}
</style>
