<template>
  <div class="mx-page">
    <div class="mx-canvas">
      <MailxSidebar
        :accounts="accounts"
        :active-id="activeId"
        :unified="unified"
        :folders="folders"
        :active-folder="flaggedMode ? '__starred__' : activeFolder"
        :loading="loadingAccounts"
        :can-compose="canCompose"
        :total-unread="totalUnread"
        :unread-accounts="unreadAccounts"
        :star-key="'__starred__'"
        :draft-key="draftKey"
        :sent-key="sentKey"
        @compose="openCompose()"
        @select-unified="enterUnified"
        @select-starred="enterStarred"
        @select-account="enterAccount"
        @select-folder="selectFolder"
        @open-accounts="goAccounts"
        @open-settings="goSettings"
      />

      <main class="mx-island" :class="{ 'is-compose': composeOpen }">
        <MailxComposer
          v-if="composeOpen"
          :sender="composeSender"
          :sendable="composeSendable"
          :draftable="composeDraftable"
          :sending="sending"
          :saving-draft="savingDraft"
          :prefill="composePrefill"
          :account-id="account?.accountId || ''"
          @send="sendMail"
          @draft="saveDraft"
          @close="closeCompose"
        />
        <template v-else>
          <MailxList
            :title="listTitle"
            :messages="messages"
            :active-key="activeKey"
            :loading="loadingList"
            :syncing="syncing"
            :error="listError"
            :filter="filter"
            :selection-mode="selectionMode"
            :selected-keys="selectedKeys"
            :has-more="hasMore"
            :unread-count="unreadCount"
            :empty-title="emptyTitle"
            :empty-hint="emptyHint"
            :receipt-open="receiptOpen"
            :sync-disabled-reason="syncDisabledReason"
            @open="openMessage"
            @set-filter="setFilter"
            @refresh="refresh"
            @mark-all-read="markAllRead"
            @toggle-receipt="toggleReceipt"
            @toggle-selection="toggleSelection"
            @toggle-check="toggleCheck"
            @batch-seen="batchSeen"
            @batch-archive="batchArchive"
            @batch-delete="batchDelete"
            @load-more="loadMore"
            @quick="onQuick"
          />
          <MailxReader
            :message="detail"
            :loading="detailLoading"
            :error="detailError"
            @close="closeDetail"
            @reply="reply(false)"
            @reply-all="reply(true)"
            @forward="forward"
            @toggle-flag="toggleFlagCurrent"
            @toggle-seen="toggleSeenCurrent"
            @move="openMove"
            @delete="deleteCurrent"
            @export="exportCurrent"
            @download="downloadAttachment"
            @retry="reloadDetail"
          />
        </template>
      </main>

      <!-- 已读回执面板：最近发出的邮件是否被打开 -->
      <div v-if="receiptOpen" class="mx-receipt" role="dialog" aria-label="已读回执">
        <div class="mx-receipt__head">
          <b>已读回执</b>
          <span>HTML / Markdown 正文才计数；收件端不加载图片时没有记录</span>
          <button type="button" class="mx-icon" title="关闭" aria-label="关闭" @click="receiptOpen = false">
            <ReIcon name="Close" :size="13" />
          </button>
        </div>
        <div v-if="receiptLoading" class="mx-receipt__hint">正在读取回执…</div>
        <div v-else-if="!receiptRows.length" class="mx-receipt__hint">还没有开启回执的邮件</div>
        <div v-else class="mx-receipt__rows">
          <div v-for="row in receiptRows" :key="row.id" class="mx-receipt__row">
            <em :class="{ 'is-open': row.openCount > 0 }">{{ row.openCount > 0 ? `已打开 ${row.openCount} 次` : '未打开' }}</em>
            <span class="ellipsis" :title="row.subject || ''">{{ row.subject || '（无主题）' }}</span>
            <span class="mx-receipt__to ellipsis" :title="row.to || ''">{{ row.to || '—' }}</span>
          </div>
        </div>
      </div>

      <!-- 移动到文件夹 -->
      <div v-if="moveOpen" class="mx-move" role="dialog" aria-label="移动到文件夹">
        <div class="mx-move__head">
          <b>移动到</b>
          <button type="button" class="mx-icon" title="关闭" aria-label="关闭" @click="moveOpen = false">
            <ReIcon name="Close" :size="13" />
          </button>
        </div>
        <button
          v-for="folder in moveTargets"
          :key="folder.key"
          type="button"
          class="mx-move__item"
          @click="moveCurrent(folder.key)"
        >
          <ReIcon :name="folderIcon(folder.role)" :size="14" />
          <span class="ellipsis">{{ folder.name }}</span>
        </button>
        <div v-if="!moveTargets.length" class="mx-receipt__hint">没有可移动的目标文件夹</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * MailX 版邮箱工作台（Vue 实现）。
 *
 * <p>版式来源：MailX 桌面客户端（Apache-2.0）的邮箱界面——画布上的左侧账号/文件夹树、
 * 右侧圆角岛内的列表 + 阅读区。本实现按项目口径只照搬布局与交互，颜色全部换成本仓 koi 令牌，
 * 数据来自现有邮件后端（`/api/accounts/{id}/mailbox/**` 与 `/api/mailbox-unified/messages`），
 * 不引入 MailX 的本地存储、AI、MCP 等与当前后端无关的能力。</p>
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message } from '@repo/core';
import { downloadBlob } from '@repo/utils';
import ReIcon from '@repo/ui/re-icon';
import MailxSidebar from './MailxSidebar.vue';
import MailxList from './MailxList.vue';
import MailxReader from './MailxReader.vue';
import MailxComposer from './MailxComposer.vue';
import { listAccounts, isTempMail, isTempPhone, type SysAccount } from '../api/account';
import {
  deleteMailboxMessage,
  downloadMailboxAttachment,
  downloadMailboxMessageRaw,
  flagMailboxMessage,
  getMailboxMessage,
  getMailboxOverview,
  listMailboxMessages,
  listMailboxTracking,
  listUnifiedMailboxMessages,
  markMailboxMessageSeen,
  moveMailboxMessage,
  saveMailboxDraft,
  sendMailboxMessage,
  type MailboxAttachment,
  type MailboxFolder,
  type MailboxMessage,
  type MailboxOverview,
  type MailboxSendRequest,
  type MailTrackingRecord,
} from '../api/mailbox';
import { confirmThen } from '../../shared/confirmThen';
import { folderIcon, rowKey, subjectOf } from './mailx-format';
import { clearComposeDraft } from './mailx-draft';
import { rememberAddresses } from './mailx-addressbook';

/** 每页取多少封 */
const PAGE_SIZE = 30;

const route = useRoute();
const router = useRouter();

/** 账号清单（按收发能力过滤，与旧工作台同口径） */
const accounts = ref<SysAccount[]>([]);
const loadingAccounts = ref(false);

/** 路由上的当前账号（统一收件箱用保留值） */
const activeId = computed(() => String(route.query.accountId ?? '').trim());
const unified = computed(() => activeId.value === '__unified__');
const account = computed(() => accounts.value.find(item => item.accountId === activeId.value) ?? null);

/** 当前账号概览（文件夹与能力位） */
const overview = ref<MailboxOverview | null>(null);
const folders = computed<MailboxFolder[]>(() => overview.value?.folders ?? []);

/** 当前文件夹（服务端名）与星标视图 */
const activeFolder = ref('INBOX');
const flaggedMode = ref(false);

/** 列表状态 */
const messages = ref<MailboxMessage[]>([]);
const loadingList = ref(false);
const syncing = ref(false);
const listError = ref('');
const filter = ref<'all' | 'unread'>('all');
const hasMore = ref(false);

/** 详情状态 */
const activeKey = ref('');
const detail = ref<MailboxMessage | null>(null);
const detailLoading = ref(false);
const detailError = ref('');

/** 选择模式 */
const selectionMode = ref(false);
const selectedKeys = ref<string[]>([]);

/** 写信 */
const composeOpen = ref(false);
const composePrefill = ref<Partial<MailboxSendRequest> | null>(null);
const sending = ref(false);
const savingDraft = ref(false);

/** 阅读回执面板 */
const receiptOpen = ref(false);
const receiptRows = ref<MailTrackingRecord[]>([]);
const receiptLoading = ref(false);

/** 移动面板 */
const moveOpen = ref(false);

/** 草稿箱 / 已发送的服务端文件夹名（按角色推导，找不到用常见名） */
const draftKey = computed(() => folders.value.find(item => (item.role || '').toUpperCase() === 'DRAFT')?.key || 'Drafts');
const sentKey = computed(() => folders.value.find(item => (item.role || '').toUpperCase() === 'SENT')?.key || 'Sent');
const archiveKey = computed(() => folders.value.find(item => (item.role || '').toUpperCase() === 'ARCHIVE')?.key || '');

/** 可写能力（发信 / 草稿 / 标记 / 删除 / 移动） */
const canCompose = computed(() => !unified.value && account.value?.kind === 'EMAIL');
const syncDisabledReason = computed(() => !unified.value && !account.value?.accountId ? '请先添加邮箱账号' : '');
const composeSender = computed(() => overview.value?.address || account.value?.username || account.value?.name || '');
const composeSendable = computed(() => !!overview.value?.sendable);
const composeDraftable = computed(() => !!overview.value?.draftable);

/** 列表标题：统一收件箱 / 星标 / 文件夹名 */
const listTitle = computed(() => {
  if (unified.value) return '全部收件箱';
  if (flaggedMode.value) return '星标';
  return folders.value.find(item => item.key === activeFolder.value)?.name || '收件箱';
});

/** 当前文件夹未读数 */
const unreadCount = computed(() => folders.value.find(item => item.key === activeFolder.value)?.unread || 0);
const totalUnread = computed(() => (unified.value ? 0 : unreadCount.value));

/** 按账号的未读数（只有当前账号能取到真实值，其余不伪造） */
const unreadAccounts = computed<Record<string, number>>(() => {
  const result: Record<string, number> = {};
  if (!unified.value && account.value?.accountId) {
    const inbox = folders.value.find(item => (item.role || '').toUpperCase() === 'INBOX');
    result[account.value.accountId] = inbox?.unread || 0;
  }
  return result;
});

/** 空态文案 */
const emptyTitle = computed(() => {
  if (listError.value) return '读取失败';
  return filter.value === 'unread' ? '没有未读邮件' : '这个文件夹还没有邮件';
});
const emptyHint = computed(() => {
  if (listError.value) return '检查账号连接后重试';
  return '新邮件到达后可点右上角同步';
});

/** 可移动目标（排除当前文件夹） */
const moveTargets = computed(() => folders.value.filter(item => item.key !== activeFolder.value));

/**
 * 判断账号是否可收发（与账号资产一致：邮箱 / 临时邮箱 / 短信 / 手机号，停用排除）。
 *
 * @param item 账号
 */
function mailboxCapable(item: SysAccount): boolean {
  const kind = String(item.kind || '');
  return item.status !== 0 && (kind === 'EMAIL' || kind === 'SMS' || kind === 'PHONE' || isTempMail(item) || isTempPhone(item));
}

/**
 * 读取账号清单。
 */
async function loadAccounts(): Promise<void> {
  loadingAccounts.value = true;
  try {
    const all = (await listAccounts()) ?? [];
    accounts.value = all.filter(mailboxCapable);
  } catch (e: any) {
    accounts.value = [];
    message.error(e?.message || '读取账号失败');
  } finally {
    loadingAccounts.value = false;
  }
}

/**
 * 进入某个账号：写回路由并加载概览与首屏列表。
 *
 * @param id 账号标识
 */
async function enterAccount(id: string): Promise<void> {
  if (!id) return;
  await router.replace({ query: { ...route.query, accountId: id } });
  activeFolder.value = 'INBOX';
  flaggedMode.value = false;
  await refreshAll();
}

/** 进入统一收件箱 */
async function enterUnified(): Promise<void> {
  await router.replace({ query: { ...route.query, accountId: '__unified__' } });
  flaggedMode.value = false;
  activeFolder.value = 'INBOX';
  await refreshAll();
}

/** 星标视图（当前账号按服务端 flagged 过滤） */
async function enterStarred(): Promise<void> {
  if (unified.value || !account.value) {
    message.info('星标需要先选择一个账号');
    return;
  }
  flaggedMode.value = true;
  await syncList(true);
}

/**
 * 切换文件夹。
 *
 * @param key 服务端文件夹名
 */
async function selectFolder(key: string): Promise<void> {
  if (unified.value) return;
  activeFolder.value = key;
  flaggedMode.value = false;
  closeDetail();
  await syncList(true);
}

/**
 * 加载概览（文件夹与能力位）。
 */
async function loadOverview(): Promise<void> {
  if (!account.value?.accountId) {
    overview.value = null;
    return;
  }
  try {
    overview.value = await getMailboxOverview(account.value.accountId);
  } catch (e: any) {
    overview.value = null;
    listError.value = e?.message || '读取邮箱概览失败';
  }
}

/**
 * 拉一页列表。
 *
 * @param reset true=重头拉（首屏/切文件夹/切筛选），false=追加
 */
async function syncList(reset: boolean): Promise<void> {
  if (!unified.value && !account.value?.accountId) {
    messages.value = [];
    return;
  }
  if (reset) {
    loadingList.value = true;
    listError.value = '';
  }
  try {
    const params = {
      folder: unified.value ? 'INBOX' : activeFolder.value,
      limit: PAGE_SIZE,
      offset: reset ? 0 : messages.value.length,
      unreadOnly: filter.value === 'unread' ? true : undefined,
      flaggedOnly: flaggedMode.value ? true : undefined,
    };
    if (unified.value) {
      const page = await listUnifiedMailboxMessages(params);
      const rows = page?.messages ?? [];
      messages.value = reset ? rows : [...messages.value, ...rows];
      hasMore.value = !!page?.hasMore;
      if (page?.failures?.length) {
        listError.value = `${page.failures.length} 个账号取信失败：${page.failures.map(item => item.reason).filter(Boolean).slice(0, 2).join('；')}`;
      }
    } else {
      const rows = (await listMailboxMessages(account.value!.accountId, params)) ?? [];
      messages.value = reset ? rows : [...messages.value, ...rows];
      hasMore.value = rows.length >= PAGE_SIZE;
    }
  } catch (e: any) {
    listError.value = e?.message || '收取邮件失败';
    if (reset) messages.value = [];
  } finally {
    loadingList.value = false;
  }
}

/** 追加下一页 */
async function loadMore(): Promise<void> {
  if (loadingList.value || !hasMore.value) return;
  await syncList(false);
}

/** 工具栏同步：重读概览 + 首屏列表（唯一主动连 IMAP 的入口） */
async function refresh(): Promise<void> {
  if (syncing.value) return;
  syncing.value = true;
  try {
    await loadOverview();
    await syncList(true);
  } finally {
    syncing.value = false;
  }
}

/** 进入账号 / 统一收件箱后的首载 */
async function refreshAll(): Promise<void> {
  closeDetail();
  clearSelection();
  await loadOverview();
  await syncList(true);
}

/**
 * 切换全部 / 未读筛选。
 *
 * @param value 筛选值
 */
function setFilter(value: 'all' | 'unread'): void {
  filter.value = value;
  void syncList(true);
}

/**
 * 打开一封邮件（统一收件箱按行所属账号取详情）。
 *
 * @param msg 列表行
 */
async function openMessage(msg: MailboxMessage): Promise<void> {
  const accountId = String(msg.accountId || account.value?.accountId || '');
  if (!accountId) return;
  activeKey.value = rowKey(msg);
  detail.value = msg;
  detailError.value = '';
  detailLoading.value = true;
  try {
    const full = await getMailboxMessage(accountId, msg.id, msg.folder || (unified.value ? 'INBOX' : activeFolder.value));
    detail.value = { ...msg, ...full };
    if (full?.unread !== false && msg.unread) {
      void markSeen(accountId, msg, true);
    }
  } catch (e: any) {
    detailError.value = e?.message || '读取邮件失败';
  } finally {
    detailLoading.value = false;
  }
}

/** 重新读取当前详情 */
async function reloadDetail(): Promise<void> {
  const current = detail.value;
  if (current) await openMessage(current);
}

/** 关闭详情 */
function closeDetail(): void {
  activeKey.value = '';
  detail.value = null;
  detailError.value = '';
}

/**
 * 在本地把某一行的已读状态与概览未读数一起更新。
 *
 * @param key 行键
 * @param seen 是否已读
 */
function applySeen(key: string, seen: boolean): void {
  const row = messages.value.find(item => rowKey(item) === key);
  if (row) row.unread = !seen;
  if (detail.value && rowKey(detail.value) === key) detail.value.unread = !seen;
  const folder = folders.value.find(item => item.key === activeFolder.value);
  if (folder && typeof folder.unread === 'number') {
    folder.unread = Math.max(0, folder.unread + (seen ? -1 : 1));
  }
}

/**
 * 标记已读 / 未读（服务端 + 本地）。
 *
 * @param accountId 所属账号
 * @param msg 邮件
 * @param seen 目标状态
 */
async function markSeen(accountId: string, msg: MailboxMessage, seen: boolean): Promise<void> {
  try {
    await markMailboxMessageSeen(accountId, msg.id, msg.folder || activeFolder.value, seen);
    applySeen(rowKey(msg), seen);
  } catch (e: any) {
    message.error(e?.message || '标记已读失败');
  }
}

/** 详情：切换已读 */
async function toggleSeenCurrent(): Promise<void> {
  const msg = detail.value;
  if (!msg) return;
  await markSeen(String(msg.accountId || account.value?.accountId || ''), msg, !!msg.unread);
}

/** 详情：切换星标 */
async function toggleFlagCurrent(): Promise<void> {
  const msg = detail.value;
  if (!msg) return;
  const accountId = String(msg.accountId || account.value?.accountId || '');
  const target = !msg.flagged;
  try {
    await flagMailboxMessage(accountId, msg.id, msg.folder || activeFolder.value, target);
    msg.flagged = target;
    const row = messages.value.find(item => rowKey(item) === rowKey(msg));
    if (row) row.flagged = target;
  } catch (e: any) {
    message.error(e?.message || '标星失败');
  }
}

/** 详情：删除（确认后执行，取消零请求） */
async function deleteCurrent(): Promise<void> {
  const msg = detail.value;
  if (!msg) return;
  const ok = await confirmThen(message.confirm, `确认删除「${subjectOf(msg)}」？删除后无法从本界面恢复。`, '删除邮件');
  if (!ok) return;
  const accountId = String(msg.accountId || account.value?.accountId || '');
  try {
    await deleteMailboxMessage(accountId, msg.id, msg.folder || activeFolder.value);
    messages.value = messages.value.filter(item => rowKey(item) !== rowKey(msg));
    closeDetail();
    message.success('已删除');
  } catch (e: any) {
    message.error(e?.message || '删除失败');
  }
}

/** 详情：导出 .eml 原文 */
async function exportCurrent(): Promise<void> {
  const msg = detail.value;
  if (!msg) return;
  const accountId = String(msg.accountId || account.value?.accountId || '');
  try {
    const blob = await downloadMailboxMessageRaw(accountId, msg.id, msg.folder || activeFolder.value);
    downloadBlob(blob, `${subjectOf(msg).replace(/[\\/:*?"<>|]/g, '_')}.eml`);
  } catch (e: any) {
    message.error(e?.message || '导出原文失败');
  }
}

/**
 * 下载附件。
 *
 * @param file 附件元数据
 */
async function downloadAttachment(file: MailboxAttachment): Promise<void> {
  const msg = detail.value;
  if (!msg) return;
  const accountId = String(msg.accountId || account.value?.accountId || '');
  try {
    const blob = await downloadMailboxAttachment(accountId, msg.id, file.index, msg.folder || activeFolder.value);
    downloadBlob(blob, file.name);
  } catch (e: any) {
    message.error(e?.message || '下载附件失败');
  }
}

/** 打开移动面板 */
function openMove(): void {
  moveOpen.value = true;
}

/**
 * 移动到目标文件夹。
 *
 * @param target 目标服务端文件夹名
 */
async function moveCurrent(target: string): Promise<void> {
  const msg = detail.value;
  if (!msg) return;
  const accountId = String(msg.accountId || account.value?.accountId || '');
  try {
    await moveMailboxMessage(accountId, msg.id, msg.folder || activeFolder.value, target);
    messages.value = messages.value.filter(item => rowKey(item) !== rowKey(msg));
    closeDetail();
    moveOpen.value = false;
    message.success('已移动');
  } catch (e: any) {
    message.error(e?.message || '移动失败');
  }
}

/** 回复 / 回复全部 / 转发（预填写信） */
function reply(all: boolean): void {
  const msg = detail.value;
  if (!msg) return;
  const quote = msg.content && msg.contentType === 'text'
    ? `\n\n--- 原邮件 ---\n${msg.content}`
    : '';
  openCompose({
    to: all ? [msg.from, msg.cc].filter(Boolean).join(', ') : (msg.replyTo || msg.from || ''),
    subject: msg.subject ? (msg.subject.startsWith('Re:') ? msg.subject : `Re: ${msg.subject}`) : 'Re:',
    content: quote,
    contentType: 'text',
  });
}

/** 转发 */
function forward(): void {
  const msg = detail.value;
  if (!msg) return;
  openCompose({
    to: '',
    subject: msg.subject ? (msg.subject.startsWith('Fwd:') ? msg.subject : `Fwd: ${msg.subject}`) : 'Fwd:',
    content: msg.content && msg.contentType === 'text' ? `\n\n--- 转发邮件 ---\n${msg.content}` : '',
    contentType: 'text',
  });
}

/**
 * 打开写信面板。
 *
 * @param prefill 预填内容（回复 / 转发）
 */
function openCompose(prefill?: Partial<MailboxSendRequest>): void {
  if (!canCompose.value) {
    message.info('当前视图不支持写信：请选择一个邮箱账号');
    return;
  }
  composePrefill.value = prefill ?? null;
  composeOpen.value = true;
}

/** 关闭写信 */
function closeCompose(): void {
  composeOpen.value = false;
  composePrefill.value = null;
}

/**
 * 发送邮件（真实 SMTP，成功后回到列表并刷新）。
 *
 * @param payload 提交体
 */
async function sendMail(payload: MailboxSendRequest): Promise<void> {
  const accountId = account.value?.accountId;
  if (!accountId || sending.value) return;
  if (!payload.to) {
    message.warning('请填写收件人');
    return;
  }
  if (!payload.content?.trim()) {
    message.warning('请填写正文');
    return;
  }
  sending.value = true;
  try {
    const result = await sendMailboxMessage(accountId, payload);
    if (result?.success) {
      message.success(result.tracked ? '邮件已发送（已开启已读回执）' : '邮件已发送');
      // 发出去过的地址按当前用户记住（下次写信补全），并清掉本地自动草稿
      rememberAddresses(payload.to);
      rememberAddresses(payload.cc ?? []);
      clearComposeDraft(accountId);
      closeCompose();
      activeFolder.value = sentKey.value;
      await syncList(true);
    } else {
      message.error(result?.message || '发送失败');
    }
  } catch (e: any) {
    message.error(e?.message || '发送失败');
  } finally {
    sending.value = false;
  }
}

/**
 * 保存草稿（草稿箱服务端追加一封）。
 *
 * @param payload 提交体
 */
async function saveDraft(payload: MailboxSendRequest): Promise<void> {
  const accountId = account.value?.accountId;
  if (!accountId || savingDraft.value) return;
  if (!payload.to && !payload.subject && !payload.content) {
    message.warning('草稿还是空的');
    return;
  }
  savingDraft.value = true;
  try {
    await saveMailboxDraft(accountId, payload);
    rememberAddresses(payload.to);
    rememberAddresses(payload.cc ?? []);
    clearComposeDraft(accountId);
    message.success('已存入草稿箱');
    closeCompose();
    activeFolder.value = draftKey.value;
    await syncList(true);
  } catch (e: any) {
    message.error(e?.message || '保存草稿失败');
  } finally {
    savingDraft.value = false;
  }
}

/**
 * 行内快捷动作（星标 / 已读 / 归档 / 删除）。
 *
 * @param action 动作
 * @param msg 邮件行
 */
async function onQuick(action: 'flag' | 'seen' | 'archive' | 'delete', msg: MailboxMessage): Promise<void> {
  const accountId = String(msg.accountId || account.value?.accountId || '');
  if (!accountId) return;
  const folder = msg.folder || activeFolder.value;
  try {
    if (action === 'flag') {
      const target = !msg.flagged;
      await flagMailboxMessage(accountId, msg.id, folder, target);
      msg.flagged = target;
      return;
    }
    if (action === 'seen') {
      await markSeen(accountId, msg, !!msg.unread);
      return;
    }
    if (action === 'archive') {
      if (!archiveKey.value) {
        message.warning('该邮箱没有归档文件夹');
        return;
      }
      await moveMailboxMessage(accountId, msg.id, folder, archiveKey.value);
      messages.value = messages.value.filter(item => rowKey(item) !== rowKey(msg));
      return;
    }
    const ok = await confirmThen(message.confirm, `确认删除「${subjectOf(msg)}」？删除后无法从本界面恢复。`, '删除邮件');
    if (!ok) return;
    await deleteMailboxMessage(accountId, msg.id, folder);
    messages.value = messages.value.filter(item => rowKey(item) !== rowKey(msg));
    if (detail.value && rowKey(detail.value) === rowKey(msg)) closeDetail();
  } catch (e: any) {
    message.error(e?.message || '操作失败');
  }
}

/** 选择模式开关 */
function toggleSelection(): void {
  selectionMode.value = !selectionMode.value;
  if (!selectionMode.value) selectedKeys.value = [];
}

/**
 * 勾选 / 取消勾选一行。
 *
 * @param key 行键
 */
function toggleCheck(key: string): void {
  selectedKeys.value = selectedKeys.value.includes(key)
    ? selectedKeys.value.filter(item => item !== key)
    : [...selectedKeys.value, key];
}

/** 清空勾选 */
function clearSelection(): void {
  selectedKeys.value = [];
  selectionMode.value = false;
}

/**
 * 取勾选中的行。
 */
function selectedRows(): MailboxMessage[] {
  const wanted = new Set(selectedKeys.value);
  return messages.value.filter(item => wanted.has(rowKey(item)));
}

/** 批量标为已读 */
async function batchSeen(): Promise<void> {
  const rows = selectedRows().filter(item => item.unread);
  if (!rows.length) {
    message.info('选中的邮件都已是已读');
    return;
  }
  for (const row of rows) {
    await markSeen(String(row.accountId || account.value?.accountId || ''), row, true);
  }
  clearSelection();
  message.success(`已标为已读 ${rows.length} 封`);
}

/** 批量归档（没有归档文件夹时给出明确原因） */
async function batchArchive(): Promise<void> {
  if (!archiveKey.value) {
    message.warning('该邮箱没有归档文件夹');
    return;
  }
  const rows = selectedRows();
  for (const row of rows) {
    const accountId = String(row.accountId || account.value?.accountId || '');
    await moveMailboxMessage(accountId, row.id, row.folder || activeFolder.value, archiveKey.value).catch(() => undefined);
  }
  const keys = new Set(rows.map(rowKey));
  messages.value = messages.value.filter(item => !keys.has(rowKey(item)));
  clearSelection();
  message.success(`已归档 ${rows.length} 封`);
}

/** 批量删除（确认后执行） */
async function batchDelete(): Promise<void> {
  const rows = selectedRows();
  if (!rows.length) return;
  const ok = await confirmThen(message.confirm, `确认删除选中的 ${rows.length} 封邮件？删除后无法从本界面恢复。`, '批量删除');
  if (!ok) return;
  for (const row of rows) {
    const accountId = String(row.accountId || account.value?.accountId || '');
    await deleteMailboxMessage(accountId, row.id, row.folder || activeFolder.value).catch(() => undefined);
  }
  const keys = new Set(rows.map(rowKey));
  messages.value = messages.value.filter(item => !keys.has(rowKey(item)));
  clearSelection();
  message.success(`已删除 ${rows.length} 封`);
}

/** 本文件夹全部标为已读（先拉未读页再逐封标记，与服务端口径一致） */
async function markAllRead(): Promise<void> {
  if (unified.value || !account.value?.accountId) {
    message.info('统一收件箱请逐封标记');
    return;
  }
  try {
    const rows = await listMailboxMessages(account.value.accountId, {
      folder: activeFolder.value,
      limit: 200,
      offset: 0,
      unreadOnly: true,
    });
    const list = rows ?? [];
    for (const row of list) {
      await markMailboxMessageSeen(account.value.accountId, row.id, activeFolder.value, true);
    }
    await syncList(true);
    message.success(list.length ? `已标为已读 ${list.length} 封` : '本文件夹没有未读邮件');
  } catch (e: any) {
    message.error(e?.message || '全部已读失败');
  }
}

/** 打开 / 关闭阅读回执面板 */
async function toggleReceipt(): Promise<void> {
  receiptOpen.value = !receiptOpen.value;
  if (!receiptOpen.value) return;
  if (!account.value?.accountId) {
    receiptRows.value = [];
    return;
  }
  receiptLoading.value = true;
  try {
    receiptRows.value = (await listMailboxTracking(account.value.accountId, 20)) ?? [];
  } catch (e: any) {
    receiptRows.value = [];
    message.error(e?.message || '读取已读回执失败');
  } finally {
    receiptLoading.value = false;
  }
}

/** 跳账号资产 */
function goAccounts(): void {
  void router.push('/account/assets');
}

/** 跳设置（账号页没有独立设置，回工作台顶部能力受限时给提示） */
function goSettings(): void {
  void router.push('/system/config');
}

// 路由里的账号变化（含从统一收件箱切回单账号）时重新加载
watch(() => activeId.value, () => {
  if (activeId.value) void refreshAll();
});

onMounted(async () => {
  await loadAccounts();
  if (activeId.value) {
    await refreshAll();
    return;
  }
  // 默认进「真实邮箱」账号：临时邮箱往往没有文件夹/已发送，进去只会看到空列表
  const preferred = accounts.value.find(item => item.kind === 'EMAIL' && !isTempMail(item) && !!item.username)
    ?? accounts.value[0];
  if (preferred) await enterAccount(preferred.accountId);
});
</script>

<style scoped>
/* 画布（最底层）：品牌色调的深一档底色，让右侧圆角岛浮起来。
 * 四层色阶：画布（brand 混 --bg-page）→ 账号树白卡（--bg-container）
 * → 列表列（brand 6% 混白）→ 阅读区纯白（--bg-container）。 */
.mx-page {
  display: flex;
  height: 100%;
  min-height: 0;
  background:
    radial-gradient(900px 480px at 6% -12%, color-mix(in srgb, var(--brand-500) 26%, transparent), transparent 68%),
    radial-gradient(760px 420px at 104% -6%, color-mix(in srgb, var(--brand-500) 18%, transparent), transparent 62%),
    color-mix(in srgb, var(--brand-500) 16%, var(--bg-page));
}

.mx-canvas {
  position: relative;
  display: flex;
  flex: 1;
  gap: 10px;
  min-height: 0;
  padding: 10px;
}

.mx-island {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  background: var(--bg-container);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}

.mx-island.is-compose {
  display: flex;
}

.mx-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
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

.mx-receipt,
.mx-move {
  position: absolute;
  top: 56px;
  right: 26px;
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 380px;
  max-height: 420px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  background: var(--bg-container);
  box-shadow: var(--shadow-lg);
}

.mx-move {
  top: 50%;
  right: 50%;
  transform: translate(50%, -50%);
  width: 260px;
}

.mx-receipt__head,
.mx-move__head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mx-receipt__head b,
.mx-move__head b {
  flex: none;
  font-size: 13px;
}

.mx-receipt__head span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mx-receipt__hint {
  padding: 8px 2px;
  color: var(--text-tertiary);
  font-size: 12px;
}

.mx-receipt__rows {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
}

.mx-receipt__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 2px;
  border-top: 1px solid var(--border-subtle);
  font-size: 12px;
}

.mx-receipt__row em {
  flex: none;
  width: 82px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: 11px;
  font-style: normal;
  line-height: 18px;
  text-align: center;
}

.mx-receipt__row em.is-open {
  background: var(--brand-50);
  color: var(--brand-600);
  font-weight: 600;
}

.mx-receipt__row span {
  flex: 1;
  min-width: 0;
}

.mx-receipt__to {
  flex: 0 1 130px !important;
  color: var(--text-tertiary);
}

.mx-move__item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

.mx-move__item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
</style>
