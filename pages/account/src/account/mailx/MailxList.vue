<template>
  <section class="mx-list" aria-label="邮件列表">
    <header class="mx-list__head">
      <div class="mx-list__title-row">
        <h1 class="mx-list__title ellipsis" :title="title">{{ title }}</h1>
        <button
          type="button"
          class="mx-hbtn"
          :class="{ 'is-on': selectionMode }"
          @click="$emit('toggle-selection')"
        >{{ selectionMode ? '取消选择' : '选择' }}</button>
      </div>
      <div class="mx-list__tools">
        <div class="mx-seg" role="radiogroup" aria-label="筛选">
          <button
            v-for="opt in filterOptions"
            :key="opt.value"
            type="button"
            class="mx-seg__item"
            :class="{ 'is-on': filter === opt.value }"
            role="radio"
            :aria-checked="filter === opt.value"
            @click="$emit('set-filter', opt.value)"
          >{{ opt.label }}</button>
        </div>
        <span class="mx-list__spacer" />
        <template v-if="selectionMode">
          <button type="button" class="mx-icon" :title="`标为已读（${selectedKeys?.length ?? 0}）`" aria-label="批量标为已读" :disabled="!selectedKeys?.length" @click="$emit('batch-seen')">
            <ReIcon name="Message" :size="15" />
          </button>
          <button type="button" class="mx-icon" title="归档选中" aria-label="批量归档" :disabled="!selectedKeys?.length" @click="$emit('batch-archive')">
            <ReIcon name="Box" :size="15" />
          </button>
          <button type="button" class="mx-icon is-danger" title="删除选中" aria-label="批量删除" :disabled="!selectedKeys?.length" @click="$emit('batch-delete')">
            <ReIcon name="Delete" :size="15" />
          </button>
        </template>
        <template v-else>
          <button type="button" class="mx-icon" :title="syncDisabledReason || (syncing ? '同步中…' : '同步当前文件夹')" aria-label="同步" :disabled="syncing || !!syncDisabledReason" @click="$emit('refresh')">
            <ReIcon name="Refresh" :size="15" :class="{ 'is-spin': syncing }" />
          </button>
          <button type="button" class="mx-icon" title="本文件夹全部标为已读" aria-label="全部标为已读" :disabled="!unreadCount" @click="$emit('mark-all-read')">
            <ReIcon name="CircleCheck" :size="15" />
          </button>
          <button type="button" class="mx-icon" title="已读回执" aria-label="已读回执" :aria-expanded="receiptOpen" @click="$emit('toggle-receipt')">
            <ReIcon name="View" :size="15" />
          </button>
        </template>
      </div>
    </header>

    <div v-if="error" class="mx-list__alert" role="status">
      <ReIcon name="Warning" :size="13" />
      <span class="ellipsis">{{ error }}</span>
      <button type="button" @click="$emit('refresh')">重试</button>
    </div>

    <div class="mx-list__scroll" @scroll.passive="onScroll">
      <div v-if="loading && !messages.length" class="mx-list__skeleton" aria-busy="true">
        <div v-for="n in 8" :key="n" class="mx-skel-row">
          <span class="mx-skel mx-skel--avatar" />
          <span class="mx-skel-col">
            <span class="mx-skel mx-skel--line" />
            <span class="mx-skel mx-skel--line is-short" />
          </span>
        </div>
      </div>

      <div v-else-if="!messages.length" class="mx-list__empty">
        <ReIcon name="Message" :size="26" />
        <b>{{ emptyTitle }}</b>
        <span>{{ emptyHint }}</span>
      </div>

      <div v-else class="mx-rows" role="list" :aria-busy="loading">
        <div
          v-for="msg in messages"
          :key="rowKey(msg)"
          class="mx-row"
          :class="{ 'is-on': rowKey(msg) === activeKey, 'is-unread': msg.unread, 'is-checked': isChecked(msg) }"
          role="listitem"
          tabindex="0"
          @click="onRowClick(msg)"
          @keydown.enter.prevent="onRowClick(msg)"
        >
          <i v-if="msg.unread" class="mx-row__dot" aria-hidden="true" />
          <label v-if="selectionMode" class="mx-row__check" @click.stop>
            <input type="checkbox" :checked="isChecked(msg)" :aria-label="`选择 ${subjectOf(msg)}`" @change="$emit('toggle-check', rowKey(msg))" />
          </label>
          <span class="mx-avatar" :class="`tone-${avatarTone(senderAddress(msg.from))}`" aria-hidden="true">
            {{ initialsOf(msg.from) }}
          </span>
          <div class="mx-row__main">
            <div class="mx-row__top">
              <span class="mx-row__from ellipsis">{{ senderName(msg.from) }}</span>
              <span v-if="msg.accountLabel" class="mx-row__acct" :title="msg.accountLabel">{{ msg.accountLabel }}</span>
              <span class="mx-row__spacer" />
              <ReIcon v-if="msg.flagged" name="StarFilled" :size="12" class="mx-row__flag" />
              <ReIcon v-if="msg.hasAttachment" name="Paperclip" :size="12" class="mx-row__attach" />
              <span class="mx-row__time">{{ listTime(msg.sentAt) }}</span>
            </div>
            <div class="mx-row__subject ellipsis">{{ subjectOf(msg) }}</div>
            <div v-if="previewLines > 0" class="mx-row__preview" :class="`is-lines-${previewLines}`">{{ msg.preview || '—' }}</div>
          </div>
          <div v-if="!selectionMode" class="mx-row__quick" role="toolbar" :aria-label="`快捷操作 ${subjectOf(msg)}`">
            <button type="button" class="mx-qbtn" :title="msg.flagged ? '取消星标' : '标星'" :aria-label="msg.flagged ? '取消星标' : '标星'" @click.stop="$emit('quick', 'flag', msg)">
              <ReIcon :name="msg.flagged ? 'StarFilled' : 'Star'" :size="13" />
            </button>
            <button type="button" class="mx-qbtn" :title="msg.unread ? '标为已读' : '标为未读'" :aria-label="msg.unread ? '标为已读' : '标为未读'" @click.stop="$emit('quick', 'seen', msg)">
              <ReIcon :name="msg.unread ? 'Message' : 'View'" :size="13" />
            </button>
            <button type="button" class="mx-qbtn" title="归档" aria-label="归档" @click.stop="$emit('quick', 'archive', msg)">
              <ReIcon name="Box" :size="13" />
            </button>
            <button type="button" class="mx-qbtn is-danger" title="删除" aria-label="删除" @click.stop="$emit('quick', 'delete', msg)">
              <ReIcon name="Delete" :size="13" />
            </button>
          </div>
        </div>
        <div v-if="hasMore" class="mx-list__more">
          <button type="button" :disabled="loading" @click="$emit('load-more')">{{ loading ? '加载中…' : '加载更多' }}</button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * MailX 列表栏：标题 + 选择 + 全部/未读 + 工具图标；下面是自绘两行堆叠行
 * （头像 / 发件人 + 账号标 + 时间 / 主题 / 预览）。滚动到底部触发加载更多。
 */
import ReIcon from '@repo/ui/re-icon';
import type { MailboxMessage } from '../api/mailbox';
import {
  avatarTone,
  initialsOf,
  listTime,
  rowKey,
  senderAddress,
  senderName,
  subjectOf,
} from './mailx-format';

const props = withDefaults(defineProps<{
  title: string;
  messages: MailboxMessage[];
  activeKey?: string;
  loading?: boolean;
  syncing?: boolean;
  error?: string;
  filter: 'all' | 'unread';
  selectionMode?: boolean;
  selectedKeys?: string[];
  hasMore?: boolean;
  previewLines?: 0 | 1 | 2;
  unreadCount?: number;
  emptyTitle?: string;
  emptyHint?: string;
  receiptOpen?: boolean;
  /** 同步不可执行时的业务原因；缺账号时禁用按钮并在 title 中说明。 */
  syncDisabledReason?: string;
}>(), {
  previewLines: 2,
});

const emit = defineEmits<{
  (e: 'open', msg: MailboxMessage): void;
  (e: 'set-filter', value: 'all' | 'unread'): void;
  (e: 'refresh'): void;
  (e: 'mark-all-read'): void;
  (e: 'toggle-receipt'): void;
  (e: 'toggle-selection'): void;
  (e: 'toggle-check', key: string): void;
  (e: 'batch-seen'): void;
  (e: 'batch-archive'): void;
  (e: 'batch-delete'): void;
  (e: 'load-more'): void;
  (e: 'quick', action: 'flag' | 'seen' | 'archive' | 'delete', msg: MailboxMessage): void;
}>();

const filterOptions = [
  { label: '全部', value: 'all' as const },
  { label: '未读', value: 'unread' as const },
];

/**
 * 行是否被勾选（选择态由工作台持有）。
 *
 * @param msg 邮件行
 */
function isChecked(msg: MailboxMessage): boolean {
  return (props.selectedKeys ?? []).includes(rowKey(msg));
}

/**
 * 点行：选择模式切勾选，否则打开详情。
 *
 * @param msg 邮件行
 */
function onRowClick(msg: MailboxMessage): void {
  if (props.selectionMode) {
    emit('toggle-check', rowKey(msg));
    return;
  }
  emit('open', msg);
}

/**
 * 滚动到底沿（距底 80px）触发加载更多。
 *
 * @param event 滚动事件
 */
function onScroll(event: Event): void {
  const el = event.target as HTMLElement;
  if (!el || props.loading || !props.hasMore) return;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
    emit('load-more');
  }
}
</script>

<style scoped>
/* 列表列：品牌 6% 混白，比阅读区（纯白）和画布（深品牌底）都不同，
 * 展开成独立的一列底色而不是和底色同色。 */
.mx-list {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 420px;
  min-height: 0;
  border-right: 1px solid var(--border-subtle);
  background: color-mix(in srgb, var(--brand-500) 6%, var(--bg-container));
}

.mx-list__head {
  flex: none;
  padding: 10px 14px 8px;
}

.mx-list__title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mx-list__title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  color: var(--text-primary);
}

.mx-hbtn {
  flex: none;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--border-default);
  border-radius: 999px;
  background: var(--bg-container);
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.mx-hbtn:hover,
.mx-hbtn.is-on {
  border-color: var(--brand-500);
  color: var(--brand-600);
}

.mx-list__tools {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 8px;
}

.mx-list__spacer {
  flex: 1;
}

.mx-seg {
  display: inline-flex;
  padding: 2px;
  border-radius: 999px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
}

.mx-seg__item {
  height: 22px;
  padding: 0 10px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.mx-seg__item.is-on {
  background: var(--bg-hover);
  color: var(--text-primary);
  font-weight: 600;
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
  opacity: 0.45;
  cursor: not-allowed;
}

.mx-icon.is-danger:hover:not(:disabled) {
  color: var(--status-danger, var(--pulse-alarm));
}

.is-spin {
  animation: mx-spin 0.9s linear infinite;
}

@keyframes mx-spin {
  to {
    transform: rotate(360deg);
  }
}

.mx-list__alert {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 14px 6px;
  padding: 4px 8px;
  border-radius: 8px;
  background: var(--sev-p2-bg, var(--bg-fill));
  color: var(--sev-p2-text, var(--text-secondary));
  font-size: 12px;
}

.mx-list__alert span {
  flex: 1;
  min-width: 0;
}

.mx-list__alert button {
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  text-decoration: underline;
  cursor: pointer;
}

.mx-list__scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 8px 8px;
}

.mx-row {
  position: relative;
  display: flex;
  gap: 10px;
  padding: 11px 10px 11px 16px;
  border-radius: 12px;
  cursor: pointer;
  transition: background 0.14s var(--ease-out, ease);
}

.mx-row:hover {
  background: var(--bg-container);
}

.mx-row.is-on {
  background: var(--brand-100);
}

.mx-row.is-checked {
  background: var(--brand-100);
}

.mx-row__dot {
  position: absolute;
  top: 50%;
  left: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--brand-600);
  transform: translateY(-50%);
}

.mx-row__check {
  position: absolute;
  top: 8px;
  left: 2px;
}

.mx-avatar {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: var(--text-inverse);
  font-size: 14px;
  font-weight: 600;
  text-transform: uppercase;
}

.mx-avatar.tone-0 { background: var(--brand-500); }
.mx-avatar.tone-1 { background: var(--status-success, var(--pulse-online)); }
.mx-avatar.tone-2 { background: var(--status-warning, var(--pulse-unknown)); }
.mx-avatar.tone-3 { background: var(--sev-p2-text, var(--pulse-alarm)); }
.mx-avatar.tone-4 { background: var(--brand-600); }
.mx-avatar.tone-5 { background: var(--text-tertiary); }

.mx-row__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.mx-row__top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.mx-row__from {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 55%;
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
}

.mx-row.is-unread .mx-row__from {
  font-weight: 700;
}

.mx-row__acct {
  flex: none;
  max-width: 90px;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-row__acct::before {
  content: '·';
  margin-right: 4px;
}

.mx-row__spacer {
  flex: 1;
}

.mx-row__flag {
  flex: none;
  color: var(--status-warning, var(--pulse-unknown));
}

.mx-row__attach {
  flex: none;
  color: var(--text-tertiary);
}

.mx-row__time {
  flex: none;
  color: var(--text-tertiary);
  font-size: 11.5px;
  white-space: nowrap;
}

/* 悬停快捷动作：固定在行右下角，不推挤文本 */
.mx-row__quick {
  position: absolute;
  right: 8px;
  bottom: 7px;
  display: flex;
  gap: 1px;
  padding: 2px;
  border-radius: 8px;
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.14s var(--ease-out, ease);
}

.mx-row:hover .mx-row__quick,
.mx-row:focus-within .mx-row__quick {
  opacity: 1;
  pointer-events: auto;
}

.mx-qbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}

.mx-qbtn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mx-qbtn.is-danger:hover {
  color: var(--status-danger, var(--pulse-alarm));
}

.mx-row__subject {
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
}

.mx-row__preview {
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 16px;
  overflow: hidden;
}

.mx-row__preview.is-lines-1 {
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
}

.mx-row__preview.is-lines-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.mx-list__more {
  padding: 8px;
  text-align: center;
}

.mx-list__more button {
  border: 0;
  background: transparent;
  color: var(--brand-600);
  font-size: 12px;
  cursor: pointer;
}

.mx-list__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 56px 24px;
  color: var(--text-tertiary);
  text-align: center;
}

.mx-list__empty b {
  font-size: 13px;
  color: var(--text-secondary);
}

.mx-list__empty span {
  font-size: 12px;
}

.mx-list__skeleton {
  padding: 6px 10px;
}

.mx-skel-row {
  display: flex;
  gap: 10px;
  padding: 10px 0;
}

.mx-skel {
  background: var(--bg-hover);
  border-radius: 6px;
}

.mx-skel--avatar {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 50%;
}

.mx-skel-col {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
}

.mx-skel--line {
  height: 10px;
}

.mx-skel--line.is-short {
  width: 55%;
}

@media (prefers-reduced-motion: reduce) {
  .is-spin {
    animation: none;
  }
}
</style>
