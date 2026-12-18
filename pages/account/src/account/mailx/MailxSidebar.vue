<template>
  <aside class="mx-side" aria-label="邮箱导航">
    <div class="mx-side__top">
      <button type="button" class="mx-side__compose" :disabled="!canCompose" @click="$emit('compose')">
        <ReIcon name="EditPen" :size="15" />
        <span>写邮件</span>
      </button>
    </div>

    <nav class="mx-side__nav" aria-label="邮箱视图">
      <button
        type="button"
        class="mx-navitem"
        :class="{ 'is-on': unified }"
        @click="$emit('select-unified')"
      >
        <ReIcon name="Message" :size="16" />
        <span class="mx-navitem__label">全部收件箱</span>
        <b v-if="totalUnread" class="mx-navitem__count">{{ totalUnread }}</b>
      </button>
      <button type="button" class="mx-navitem" :class="{ 'is-on': !unified && activeFolder === starKey }" @click="$emit('select-starred')">
        <ReIcon name="Star" :size="16" />
        <span class="mx-navitem__label">星标</span>
      </button>
      <button type="button" class="mx-navitem" :class="{ 'is-on': !unified && activeFolder === draftKey }" @click="draftKey && $emit('select-folder', draftKey)">
        <ReIcon name="EditPen" :size="16" />
        <span class="mx-navitem__label">草稿</span>
      </button>
      <button type="button" class="mx-navitem" :class="{ 'is-on': !unified && activeFolder === sentKey }" @click="sentKey && $emit('select-folder', sentKey)">
        <ReIcon name="Promotion" :size="16" />
        <span class="mx-navitem__label">已发送</span>
      </button>
    </nav>

    <div class="mx-side__overline">
      <span>邮箱</span>
      <button type="button" class="mx-side__overline-add" aria-label="添加账号" title="添加账号" @click="$emit('open-accounts')">
        <ReIcon name="Plus" :size="12" />
      </button>
    </div>

    <div class="mx-side__accounts">
      <div v-for="account in accounts" :key="account.accountId" class="mx-account">
        <button
          type="button"
          class="mx-account__row"
          :class="{ 'is-on': !unified && account.accountId === activeId }"
          @click="$emit('select-account', account.accountId)"
        >
          <ReIcon
            :name="expanded(account.accountId) ? 'ArrowDown' : 'ArrowRight'"
            :size="11"
            class="mx-account__caret"
          />
          <MailAccountBadge :account="account" />
          <span class="mx-account__name ellipsis" :title="account.name || account.username">
            {{ account.name || account.username }}
          </span>
          <b v-if="unreadOf(account.accountId)" class="mx-account__count">{{ unreadOf(account.accountId) }}</b>
        </button>
        <div v-if="expanded(account.accountId)" class="mx-account__folders">
          <template v-if="account.accountId === activeId">
            <button
              v-for="folder in sortedFolders"
              :key="folder.key"
              type="button"
              class="mx-folder"
              :class="{ 'is-on': !unified && folder.key === activeFolder }"
              @click="$emit('select-folder', folder.key)"
            >
              <ReIcon :name="folderIcon(folder.role)" :size="14" />
              <span class="ellipsis">{{ folder.name }}</span>
              <b v-if="folder.unread">{{ folder.unread }}</b>
            </button>
            <div v-if="!sortedFolders.length" class="mx-folder__hint">尚未同步</div>
          </template>
          <div v-else class="mx-folder__hint">点账号进入后同步</div>
        </div>
      </div>

      <div v-if="loading" class="mx-side__hint">正在读取账号…</div>
      <div v-else-if="!accounts.length" class="mx-side__hint">
        <span>没有可收发的账号</span>
        <button type="button" class="mx-side__link" @click="$emit('open-accounts')">去账号资产添加</button>
      </div>
    </div>

    <div ref="rootEl" class="mx-side__foot">
      <button
        type="button"
        class="mx-side__gear"
        :class="{ 'is-on': panelOpen }"
        aria-label="设置与账号"
        aria-haspopup="menu"
        :aria-expanded="panelOpen"
        title="设置与账号"
        @click="panelOpen = !panelOpen"
      >
        <ReIcon name="Setting" :size="16" />
      </button>
      <div v-if="panelOpen" class="mx-side__panel" role="menu" aria-label="设置与账号">
        <button type="button" class="mx-side__panel-item" role="menuitem" @click="pick('accounts')">
          <ReIcon name="User" :size="14" />
          <span class="mx-side__panel-copy">
            <b>账号资产</b>
            <em>新增 / 编辑收信账号</em>
          </span>
        </button>
        <button type="button" class="mx-side__panel-item" role="menuitem" @click="pick('settings')">
          <ReIcon name="Setting" :size="14" />
          <span class="mx-side__panel-copy">
            <b>系统设置</b>
            <em>参数配置与全局开关</em>
          </span>
        </button>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
/**
 * MailX 侧栏：顶部写邮件、视图入口（全部收件箱 / 星标 / 草稿 / 已发送）、
 * 「邮箱」分组下的账号树（服务商徽标 + 未读数 + 展开文件夹）。
 *
 * <p>底部收成一颗设置图标：点开才是「账号资产 / 系统设置」浮层，
 * 把常驻的两行入口让给账号树，纵向空间更宽松。</p>
 *
 * <p>纯展示 + 事件，不发请求：账号、文件夹与未读数都由工作台传入，
 * 保证列表、侧栏、阅读区共用同一份数据。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import ReIcon from '@repo/ui/re-icon';
import MailAccountBadge from '../components/MailAccountBadge.vue';
import type { SysAccount } from '../api/account';
import type { MailboxFolder } from '../api/mailbox';
import { folderIcon } from './mailx-format';

const props = defineProps<{
  accounts: SysAccount[];
  activeId: string;
  unified: boolean;
  folders: MailboxFolder[];
  activeFolder: string;
  loading?: boolean;
  canCompose?: boolean;
  totalUnread?: number;
  unreadAccounts?: Record<string, number>;
  expandedIds?: string[];
  starKey?: string;
  draftKey?: string;
  sentKey?: string;
}>();

const emit = defineEmits<{
  (e: 'compose'): void;
  (e: 'select-unified'): void;
  (e: 'select-starred'): void;
  (e: 'select-account', id: string): void;
  (e: 'select-folder', key: string): void;
  (e: 'open-accounts'): void;
  (e: 'open-settings'): void;
}>();

/** 侧栏底部根节点（点外部收起浮层用） */
const rootEl = ref<HTMLElement | null>(null);

/** 底部设置浮层是否展开 */
const panelOpen = ref(false);

/**
 * 浮层入口：账号资产 / 系统设置。
 *
 * @param target 目标入口
 */
function pick(target: 'accounts' | 'settings'): void {
  panelOpen.value = false;
  if (target === 'accounts') {
    emit('open-accounts');
    return;
  }
  emit('open-settings');
}

/**
 * 点浮层外部收起。
 *
 * @param event 点击事件
 */
function onDocumentClick(event: MouseEvent): void {
  if (!panelOpen.value) return;
  const host = rootEl.value;
  if (host && !host.contains(event.target as Node)) panelOpen.value = false;
}

/**
 * Esc 收起浮层。
 *
 * @param event 键盘事件
 */
function onDocumentKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') panelOpen.value = false;
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onDocumentKey);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onDocumentKey);
});


/** 文件夹按语义排序（收件箱 / 已发送 / 草稿 / 归档 …） */
const sortedFolders = computed(() => {
  const rank = (folder: MailboxFolder) => {
    const role = (folder.role || '').toUpperCase();
    return ['INBOX', 'SENT', 'DRAFT', 'ARCHIVE', 'JUNK', 'TRASH'].indexOf(role) + (role ? 0 : 9);
  };
  return [...props.folders].sort((left, right) => rank(left) - rank(right));
});

/**
 * 账号是否展开：当前账号默认展开，其余按外部记录。
 *
 * @param id 账号标识
 */
function expanded(id: string): boolean {
  return id === props.activeId || (props.expandedIds ?? []).includes(id);
}

/**
 * 账号未读数（工作台按账号概览回填，缺失显示 0）。
 *
 * @param id 账号标识
 */
function unreadOf(id: string): number {
  return Math.max(0, Number(props.unreadAccounts?.[id] || 0));
}
</script>

<style scoped>
.mx-side {
  position: relative;
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 2px;
  width: 256px;
  min-height: 0;
  padding: 8px 10px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  color: var(--text-primary);
}

.mx-side__top {
  padding: 2px 2px 6px;
}

.mx-side__compose {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  width: 100%;
  height: 36px;
  border: 0;
  border-radius: 10px;
  background: var(--brand-600);
  color: var(--text-inverse);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.16s var(--ease-out, ease);
}

.mx-side__compose:hover:not(:disabled) {
  background: var(--brand-500);
}

.mx-side__compose:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.mx-side__nav {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.mx-navitem {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 32px;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.16s var(--ease-out, ease), color 0.16s var(--ease-out, ease);
}

.mx-navitem:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mx-navitem.is-on {
  background: var(--brand-50);
  color: var(--brand-600);
  font-weight: 600;
}

.mx-navitem__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-navitem__count {
  flex: none;
  min-width: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--brand-600);
  color: var(--text-inverse);
  font-size: 10px;
  line-height: 16px;
  text-align: center;
}

.mx-navitem.is-on .mx-navitem__count {
  background: var(--brand-600);
}

.mx-side__overline {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 12px 4px 4px;
  color: var(--text-tertiary);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.mx-side__overline-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-left: auto;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
}

.mx-side__overline-add:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mx-side__accounts {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.mx-account__row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 30px;
  padding: 0 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-primary);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

.mx-account__row:hover {
  background: var(--bg-hover);
}

.mx-account__row.is-on {
  background: var(--brand-50);
}

.mx-account__caret {
  flex: none;
  color: var(--text-tertiary);
}

.mx-account__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-account__count {
  flex: none;
  min-width: 16px;
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 600;
  text-align: right;
}

.mx-account__folders {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 1px 0 4px 22px;
}

.mx-folder {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 27px;
  padding: 0 7px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.mx-folder span {
  flex: 1;
  min-width: 0;
}

.mx-folder:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mx-folder.is-on {
  background: var(--brand-50);
  color: var(--brand-600);
  font-weight: 600;
}

.mx-folder b {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-tertiary);
}

.mx-folder__hint {
  padding: 3px 8px;
  color: var(--text-tertiary);
  font-size: 11px;
}

.mx-side__hint {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  color: var(--text-tertiary);
  font-size: 12px;
}

.mx-side__link {
  align-self: flex-start;
  border: 0;
  background: transparent;
  color: var(--brand-600);
  font-size: 12px;
  cursor: pointer;
}

/* 底部收成一颗设置图标 + 上弹浮层，把两行常驻入口的空间让给账号树 */
.mx-side__foot {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: flex-end;
  padding-top: 6px;
  border-top: 1px solid var(--border-subtle);
}

.mx-side__gear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background 0.16s var(--ease-out, ease), color 0.16s var(--ease-out, ease);
}

.mx-side__gear:hover,
.mx-side__gear.is-on {
  background: var(--brand-50);
  color: var(--brand-600);
}

.mx-side__panel {
  position: absolute;
  right: 10px;
  bottom: 46px;
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 216px;
  padding: 6px;
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  background: var(--bg-container);
  box-shadow: var(--shadow-lg);
}

.mx-side__panel-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  text-align: left;
  cursor: pointer;
}

.mx-side__panel-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mx-side__panel-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.mx-side__panel-copy b {
  color: var(--text-primary);
  font-size: 12.5px;
  font-weight: 600;
}

.mx-side__panel-copy em {
  color: var(--text-tertiary);
  font-size: 11px;
  font-style: normal;
}
</style>
