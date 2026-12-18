<template>
  <div class="mx-compose" role="dialog" aria-label="写邮件">
    <header class="mx-compose__bar">
      <span class="mx-compose__title">写邮件</span>
      <span class="mx-compose__spacer" />
      <button type="button" class="mx-icon" title="关闭" aria-label="关闭" @click="$emit('close')">
        <ReIcon name="Close" :size="16" />
      </button>
    </header>

    <div v-if="restoredAt" class="mx-compose__restore" role="status">
      <ReIcon name="EditPen" :size="13" />
      <span class="mx-compose__restore-text">已恢复 {{ restoredLabel }} 未发送的内容（自动草稿）</span>
      <button type="button" class="mx-compose__restore-reset" @click="discardDraft">清空重写</button>
    </div>

    <div class="mx-compose__fields">
      <div class="mx-field">
        <span class="mx-field__label">收件人</span>
        <div class="mx-addr">
          <input
            v-model="form.to"
            class="mx-input"
            placeholder="a@example.com，多个用逗号分隔"
            autocomplete="off"
            aria-label="收件人"
            @input="onAddressInput('to')"
            @focus="onAddressInput('to')"
            @blur="hideSuggest('to')"
            @keydown.down.prevent="moveSuggest('to', 1)"
            @keydown.up.prevent="moveSuggest('to', -1)"
            @keydown.enter.prevent="pickSuggest('to')"
            @keydown.esc.stop="hideSuggest('to')"
          />
          <ul v-if="suggest.to.length" class="mx-suggest" role="listbox" aria-label="收件人补全">
            <li v-for="(item, index) in suggest.to" :key="item.address">
              <button
                type="button"
                class="mx-suggest__item"
                :class="{ 'is-on': index === active.to }"
                role="option"
                :aria-selected="index === active.to"
                @mousedown.prevent="applySuggest('to', item)"
              >
                <span class="ellipsis">{{ item.address }}</span>
                <em>{{ item.count }} 次</em>
              </button>
            </li>
          </ul>
        </div>
      </div>
      <div class="mx-field">
        <span class="mx-field__label">抄送</span>
        <div class="mx-addr">
          <input
            v-model="form.cc"
            class="mx-input"
            placeholder="可空，多个用逗号分隔"
            autocomplete="off"
            aria-label="抄送"
            @input="onAddressInput('cc')"
            @focus="onAddressInput('cc')"
            @blur="hideSuggest('cc')"
            @keydown.down.prevent="moveSuggest('cc', 1)"
            @keydown.up.prevent="moveSuggest('cc', -1)"
            @keydown.enter.prevent="pickSuggest('cc')"
            @keydown.esc.stop="hideSuggest('cc')"
          />
          <ul v-if="suggest.cc.length" class="mx-suggest" role="listbox" aria-label="抄送补全">
            <li v-for="(item, index) in suggest.cc" :key="item.address">
              <button
                type="button"
                class="mx-suggest__item"
                :class="{ 'is-on': index === active.cc }"
                role="option"
                :aria-selected="index === active.cc"
                @mousedown.prevent="applySuggest('cc', item)"
              >
                <span class="ellipsis">{{ item.address }}</span>
                <em>{{ item.count }} 次</em>
              </button>
            </li>
          </ul>
        </div>
      </div>
      <div class="mx-compose__hint">发送成功后，收件人与抄送会按当前账号记住；下次输入几个字符即可补全。</div>
      <div class="mx-field">
        <span class="mx-field__label">模板</span>
        <MessageTemplateSelect
          v-model="templateCode"
          kind="EMAIL"
          class="mx-template"
          placeholder="从模板管理选一封邮件模板（可选）"
          @change="applyTemplate"
        />
        <span class="mx-field__hint">模板来自「模板管理 → 消息模板（邮件）」</span>
      </div>
      <div class="mx-field">
        <span class="mx-field__label">主题</span>
        <input v-model="form.subject" class="mx-input" placeholder="邮件主题" autocomplete="off" aria-label="主题" />
      </div>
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
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import ReIcon from '@repo/ui/re-icon';
import ReSegmented from '@repo/ui/re-segmented';
import type { MailboxSendRequest } from '../api/mailbox';
import { markdownToHtml, plainToHtml } from './mailx-format';
import MailxBodyEditor from './MailxBodyEditor.vue';
import MessageTemplateSelect from '../../template/components/MessageTemplateSelect.vue';
import type { MessageTemplate } from '../../template/api/messageTemplateApi';
import { clearComposeDraft, loadComposeDraft, saveComposeDraft } from './mailx-draft';
import { suggestAddresses, type AddressEntry } from './mailx-addressbook';

const props = defineProps<{
  sender?: string;
  sendable?: boolean;
  draftable?: boolean;
  sending?: boolean;
  savingDraft?: boolean;
  prefill?: Partial<MailboxSendRequest> | null;
  /** 发件账号标识：本地自动草稿与地址簿按账号分键 */
  accountId?: string;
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

/** 地址补全：两个字段各自的候选与键盘高亮下标 */
const suggest = reactive<{ to: AddressEntry[]; cc: AddressEntry[] }>({ to: [], cc: [] });
const active = reactive<{ to: number; cc: number }>({ to: -1, cc: -1 });

/** 选中的邮件模板编码（只作记录；主题与正文已回填，用户可继续改） */
const templateCode = ref('');

/**
 * 选中邮件模板：把模板主题与正文回填到表单。
 *
 * <p>正文里的 <code>{{变量}}</code> 原样带入——本面板没有变量表单，
 * 用户直接在正文里改成实际值；正文看起来是 HTML 时自动切到 HTML 模式，
 * 保留模板里的排版。清空选择时不动已填内容。</p>
 *
 * @param template 选中的模板（清空 / 手填编码时为 undefined）
 */
function applyTemplate(template?: MessageTemplate): void {
  if (!template) return;
  if (template.templateSubject) {
    form.subject = template.templateSubject;
  }
  const content = template.templateContent || '';
  if (!content) return;
  form.content = content;
  form.contentType = /<[a-z][\s\S]*>/i.test(content) ? 'html' : 'text';
}

/** 本地自动草稿的恢复时间（0 = 没有恢复，不显示提示条） */
const restoredAt = ref(0);

/** 草稿自动保存定时器 */
let draftTimer: ReturnType<typeof setTimeout> | null = null;

/** 恢复提示里的时间文案 */
const restoredLabel = computed(() => (restoredAt.value ? new Date(restoredAt.value).toLocaleString() : ''));

/**
 * 取输入串最后一个分隔符之后的片段（补全的检索词）。
 *
 * @param raw 输入串
 * @returns 检索词
 */
function lastToken(raw: string): string {
  const parts = String(raw || '').split(/[,;，；]/);
  return (parts[parts.length - 1] || '').trim();
}

/**
 * 输入 / 聚焦时刷新候选。
 *
 * @param field 收件人 or 抄送
 */
function onAddressInput(field: 'to' | 'cc'): void {
  const token = lastToken(field === 'to' ? form.to : form.cc);
  suggest[field] = token ? suggestAddresses(token) : [];
  active[field] = suggest[field].length ? 0 : -1;
}

/**
 * 收起候选（失焦 / Esc）。
 *
 * @param field 收件人 or 抄送
 */
function hideSuggest(field: 'to' | 'cc'): void {
  suggest[field] = [];
  active[field] = -1;
}

/**
 * 键盘上下移动候选高亮。
 *
 * @param field 收件人 or 抄送
 * @param delta 方向
 */
function moveSuggest(field: 'to' | 'cc', delta: number): void {
  const list = suggest[field];
  if (!list.length) return;
  active[field] = (active[field] + delta + list.length) % list.length;
}

/**
 * 回车确认当前高亮项。
 *
 * @param field 收件人 or 抄送
 */
function pickSuggest(field: 'to' | 'cc'): void {
  const list = suggest[field];
  if (!list.length) return;
  const index = active[field] >= 0 ? active[field] : 0;
  applySuggest(field, list[index]);
}

/**
 * 把候选写回输入框：替换正在输入的最后一个片段，并补上分隔符。
 *
 * @param field 收件人 or 抄送
 * @param entry 选中的地址
 */
function applySuggest(field: 'to' | 'cc', entry: AddressEntry): void {
  const raw = field === 'to' ? form.to : form.cc;
  const parts = String(raw || '').split(/[,;，；]/);
  parts[parts.length - 1] = entry.address;
  form[field] = `${parts.map(item => item.trim()).filter(Boolean).join(', ')}, `;
  hideSuggest(field);
}

/** 丢弃恢复出来的草稿，回到空白写信 */
function discardDraft(): void {
  clearComposeDraft(props.accountId);
  form.to = '';
  form.cc = '';
  form.subject = '';
  form.content = '';
  form.contentType = 'text';
  form.tracking = true;
  templateCode.value = '';
  restoredAt.value = 0;
}

// 输入防抖落本地草稿：关掉面板 / 刷新页面后还能接上
watch(form, () => {
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    saveComposeDraft(props.accountId, {
      at: Date.now(),
      to: form.to,
      cc: form.cc,
      subject: form.subject,
      content: form.content,
      contentType: form.contentType,
      tracking: form.tracking,
    });
  }, 700);
}, { deep: true });

onMounted(() => {
  const draft = loadComposeDraft(props.accountId);
  if (!draft) return;
  // 回复 / 转发带来的预填优先，不覆盖成上次的未发送内容
  if (form.to || form.subject || form.content) return;
  form.to = draft.to;
  form.cc = draft.cc;
  form.subject = draft.subject;
  form.content = draft.content;
  form.contentType = draft.contentType;
  form.tracking = draft.tracking;
  restoredAt.value = draft.at || Date.now();
});

onBeforeUnmount(() => {
  if (draftTimer) clearTimeout(draftTimer);
});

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

/* 本地自动草稿的恢复提示条 */
.mx-compose__restore {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 18px 0;
  padding: 6px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--brand-50);
  color: var(--brand-600);
  font-size: 12px;
}

.mx-compose__restore-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-compose__restore-reset {
  flex: none;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  text-decoration: underline;
  cursor: pointer;
}

/* 地址输入 + 补全浮层 */
.mx-addr {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
}

/* 邮件模板下拉：与其它字段同宽 */
.mx-template {
  flex: 1;
  min-width: 0;
}

.mx-suggest {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  left: 0;
  z-index: 20;
  margin: 0;
  padding: 4px;
  list-style: none;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--bg-container);
  box-shadow: var(--shadow-lg);
}

.mx-suggest__item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-primary);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

.mx-suggest__item.is-on,
.mx-suggest__item:hover {
  background: var(--brand-50);
}

.mx-suggest__item span {
  flex: 1;
  min-width: 0;
}

.mx-suggest__item em {
  flex: none;
  color: var(--text-tertiary);
  font-size: 11px;
  font-style: normal;
}

.mx-compose__hint {
  margin: -2px 0 0 72px;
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
