<template>
  <div class="fmail">
    <!-- 产品栏 56px：邮件/日历/联系人/文件（对齐 Flectar LayoutMetrics.product-rail-width） -->
    <nav class="fmail-rail" aria-label="产品">
      <button
        v-for="item in views"
        :key="item.key"
        type="button"
        class="fmail-rail__item"
        :class="{ 'is-on': item.key === activeView, 'is-off': !item.ready }"
        :title="item.ready ? item.label : `${item.label}（后端未接入）`"
        :aria-label="item.label"
        :aria-current="item.key === activeView ? 'page' : undefined"
        :aria-disabled="!item.ready"
        @click="pickView(item)"
      >
        <ReIcon :name="item.icon" :size="18" />
      </button>
    </nav>

    <!-- 工作区：ReLayout 侧栏 = 账号与文件夹树；主区 = 列表 + 阅读 -->
    <ReLayout
      class="fmail-layout"
      title="邮箱管理"
      icon="Message"
      storage-key="fmail.layout.v1"
      v-model:show-sidebar="sidebarVisible"
      :sidebar-width="230"
      :min-width="200"
      :max-width="340"
      :show-tabs="false"
      :show-statusbar="false"
      :right-min="560"
    >
      <template #explorer-actions>
        <ReButton
          layout="square"
          size="large"
          icon="FullScreen"
          tip="全屏打开（不套框架）"
          aria-label="全屏打开"
          @click="openFullscreen"
        />
        <ReButton
          layout="square"
          size="large"
          icon="Refresh"
          tip="刷新账号"
          aria-label="刷新账号"
          :loading="loading"
          @click="reload"
        />
        <ReButton
          layout="square"
          size="large"
          icon="Plus"
          tip="账号资产"
          aria-label="账号资产"
          @click="goAssets"
        />
      </template>

      <template #search>
        <div class="fmail-side__search">
          <ReIcon name="Search" :size="16" />
          <input v-model="query" placeholder="查找账号或文件夹" aria-label="查找账号" />
        </div>
      </template>

      <template #sidebar>
        <div class="fmail-side">
          <!-- 账号树仅邮件视图展示：日历/联系人/文件后端未接入，不渲染邮件账号 -->
          <template v-if="activeView === 'mail'">
          <!-- 侧栏顶部主动作（原版 sidebar-action-top 15 / 高 36）：可发信时为“写信”，否则为“添加账号” -->
          <button
            type="button"
            class="fmail-side__cta"
            :class="{ 'is-add': !account && !unifiedMode }"
            @click="onSideCta"
          >
            <ReIcon :name="account || unifiedMode ? 'EditPen' : 'Plus'" :size="16" />
            <span>{{ account || unifiedMode ? '写信' : '添加账号' }}</span>
          </button>
          <!-- 统一区（原版 ALL ACCOUNTS / All Inboxes）：后端聚合接口已接入，点击进入统一收件箱 -->
          <div class="fmail-side__overline fmail-side__overline--plain">全部账号</div>
          <button
            type="button"
            class="fmail-folder"
            :class="{ 'is-on': unifiedMode }"
            title="统一收件箱"
            @click="enterUnified"
          >
            <ReIcon name="Message" :size="18" class="fmail-folder__icon is-inbox" />
            <span class="fmail-folder__name">统一收件箱</span>
            <b v-if="unifiedMode && currentUnread" class="fmail-folder__count">{{ currentUnread }}</b>
          </button>
          <!-- Flectar 侧栏分组标题：小号 overline + 添加账号动作（原版 ACCOUNTS 组标签 has-action） -->
          <div class="fmail-side__overline">
            <span>账号</span>
            <button type="button" class="fmail-side__overline-add" aria-label="添加账号" title="添加账号" @click.stop="goAssets">
              <ReIcon name="Plus" :size="12" />
            </button>
          </div>
          <!-- 账号树：每个账号一个可折叠分组，组下是文件夹 -->
          <div
            v-for="group in groups.accounts"
            :key="group.account.accountId"
            class="fmail-group"
          >
            <button
              type="button"
              class="fmail-group__head"
              :class="{ 'is-on': group.account.accountId === activeId }"
              :aria-expanded="group.open"
              @click="toggleGroup(group)"
            >
              <ReIcon
                :name="group.open ? 'ArrowDown' : 'ArrowRight'"
                :size="12"
                class="fmail-group__caret"
              />
              <span class="fmail-group__dot" :class="statusClass(group.account)" aria-hidden="true"></span>
              <span class="fmail-group__main">
                <span class="fmail-group__name" :title="group.account.name || group.account.username">
                  <MailAccountBadge :account="group.account" class="fmail-group__brand" />
                  <span class="ellipsis">{{ group.account.name || group.account.username }}</span>
                </span>
                <span
                  class="fmail-group__addr"
                  :title="remarkOf(group.account) ? `${remarkOf(group.account)} · ${group.account.username}` : group.account.username"
                >{{ remarkOf(group.account) || group.account.username }}</span>
              </span>
              <ReTag v-if="badgeOf(group.account)" size="small" effect="plain" :type="badgeType(group.account)">
                {{ badgeOf(group.account) }}
              </ReTag>
              <b
                v-if="group.account.accountId === activeId && currentUnread"
                class="fmail-group__count"
                :title="`当前文件夹未读 ${currentUnread}`"
              >{{ currentUnread }}</b>
            </button>

            <!-- 文件夹：当前账号才拉，其它账号显示「点开同步」 -->
            <div v-if="group.open" class="fmail-folders">
              <template v-if="group.account.accountId === activeId && group.folders.length">
                <button
                  v-for="folder in group.folders"
                  :key="folder.key"
                  type="button"
                  class="fmail-folder"
                  :class="{ 'is-on': folder.key === activeFolder }"
                  @click="selectFolder(folder.key)"
                >
                  <ReIcon :name="folderIcon(folder.role)" :size="18" :class="['fmail-folder__icon', 'is-' + (folder.role || 'other').toLowerCase()]" />
                  <span class="fmail-folder__name">{{ folder.name }}</span>
                  <b v-if="folder.unread" class="fmail-folder__count">{{ folder.unread }}</b>
                </button>
              </template>
              <div v-else-if="group.account.accountId === activeId" class="fmail-folders__hint">
                尚未同步
              </div>
              <div v-else class="fmail-folders__hint">点账号进入后同步</div>
            </div>
          </div>

          <div v-if="loading" class="fmail-side__loading">
            <ReLoading :loading="true" text="正在读取账号" />
          </div>
          <div v-else-if="error && !groups.accounts.length" class="fmail-side__hint">
            <span>{{ error }}</span>
            <ReButton size="small" text icon="Refresh" @click="reload">重试</ReButton>
          </div>
          <div v-else-if="!groups.accounts.length" class="fmail-side__hint">
            <span v-if="groups.keyword">没有匹配“{{ groups.keyword }}”的账号或文件夹。</span>
            <span v-else>没有可收发的账号，先去「账号资产」添加。</span>
            <ReButton v-if="groups.keyword" size="small" text icon="Refresh" @click="query = ''">清空搜索</ReButton>
          </div>
          </template>
          <div v-else class="fmail-side__hint">该功能后端未接入。</div>
        </div>
      </template>

      <!-- 主区：工作台 / 未接入提示 -->
      <MailboxWorkspace
        v-if="unifiedMode || account"
        :account="account"
        :unified="unifiedMode"
        :accounts="accounts"
        :folder="activeFolder"
        :compose-request="composeRequest"
        :sidebar-collapsed="!sidebarVisible"
        :account-remark="remarkOf(account)"
        :account-address="account?.username"
        @toggle-sidebar="sidebarVisible = !sidebarVisible"
        @edit-remark="editRemark(account)"
        @unread="onUnread"
        @folders="onFolders"
        @folder-change="activeFolder = $event"
      />

      <div v-else class="fmail-empty">
        <ReIcon :name="activeView === 'mail' ? 'Message' : viewMeta().icon" :size="22" />
        <span class="fmail-empty__title">{{ emptyTitle }}</span>
        <span class="fmail-empty__desc">{{ emptyDesc }}</span>
        <ReButton
          v-if="activeView === 'mail' && error"
          size="small"
          type="primary"
          icon="Refresh"
          @click="reload"
        >
          重试读取账号
        </ReButton>
        <ReButton v-else-if="activeView === 'mail' && !accounts.length" size="small" plain icon="ArrowRight" @click="goAssets">
          前往账号资产
        </ReButton>
      </div>
    </ReLayout>
  </div>
</template>

<script setup lang="ts">
/**
 * 邮箱工作台（Flectar Mail 版式）：产品栏 + 侧栏账号树 + 列表 + 阅读区。
 *
 * <p>度量对齐 Flectar 的 {@code LayoutMetrics}：产品栏 56px、侧栏 230px（可拖）、
 * 列表 390px、分隔线 1px。产品栏四个入口里只有「邮件」已接后端，
 * 日历 / 联系人 / 文件按项目铁律「后端未支持就不展示数据」置灰并给出明确提示，
 * 不渲染假内容。</p>
 *
 * <p>账号清单按「收发能力」过滤（邮箱 / 临时邮箱 / 短信 / 手机号），不按单一 kind；
 * 账号增删改仍归账号资产页（唯一门户）。</p>
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message } from '@repo/core';
import ReButton from '@repo/ui/re-button';
import ReIcon from '@repo/ui/re-icon';
import ReLayout from '@repo/ui/re-layout';
import ReLoading from '@repo/ui/re-loading';
import ReTag from '@repo/ui/re-tag';
import '@repo/ui/surface';
import { ElMessageBox } from 'element-plus';
import MailboxWorkspace from '../components/MailboxWorkspace.vue';
import MailAccountBadge from '../components/MailAccountBadge.vue';
import {
  getAccount,
  isTempMail,
  isTempPhone,
  listAccounts,
  updateAccount,
  type SysAccount,
} from '../api/account';
import type { MailboxFolder } from '../api/mailbox';

const route = useRoute();
const router = useRouter();

/** 产品栏入口（仅邮件已接后端） */
const views = [
  { key: 'mail', label: '邮件', icon: 'Message', ready: true },
  { key: 'calendar', label: '日历', icon: 'Calendar', ready: false },
  { key: 'contacts', label: '联系人', icon: 'User', ready: false },
  { key: 'files', label: '文件', icon: 'Folder', ready: false },
];
/** 当前产品视图 */
const activeView = ref('mail');

/** 账号（已过滤收发能力） */
const accounts = ref<SysAccount[]>([]);
/** 账号树展开状态 */
const openGroups = ref<Record<string, boolean>>({});
/** 当前账号 */
const account = ref<SysAccount | null>(null);
/** 当前文件夹 */
const activeFolder = ref('');
/** 侧栏主按钮触发写信的请求序号（每次点击 +1，工作台 watch 后进入写信） */
const composeRequest = ref(0);
/** 侧栏是否显示（工具栏 leading 折叠/展开，原版 mail_sidebar_collapsed） */
const sidebarVisible = ref(true);
/** 当前账号的文件夹 */
const folders = ref<MailboxFolder[]>([]);
/** 搜索词 */
const query = ref('');
/** 加载中 */
const loading = ref(false);
/** 错误 */
const error = ref('');

/** 路由上的账号 id（统一模式用 __unified__ 占位） */
const activeId = computed(() => String(route.query.accountId ?? '').trim());
const unifiedMode = computed(() => activeId.value === '__unified__');

/** 账号树（按侧栏搜索词过滤账号；文件夹在展开后按名过滤） */
const groups = computed(() => {
  const q = query.value.trim().toLowerCase();
  const filteredAccounts = q
    ? accounts.value.filter(item => [item.name, item.username, badgeOf(item)]
      .filter(Boolean)
      .some(v => String(v).toLowerCase().includes(q)))
    : accounts.value;
  const visibleFolders = q
    ? folders.value.filter(folder => folder.name.toLowerCase().includes(q) || folder.key.toLowerCase().includes(q))
    : folders.value;
  return {
    accounts: filteredAccounts.map(item => ({
      account: item,
      open: openGroups.value[item.accountId] ?? item.accountId === activeId.value,
      folders: item.accountId === activeId.value ? visibleFolders : [],
    })),
    sourceCount: accounts.value.length,
    keyword: q,
  };
});

/** 空态标题（失败优先于空账号：读取失败不是“没有账号”，不能误导去新增） */
const emptyTitle = computed(() => {
  if (activeView.value !== 'mail') return `${viewMeta().label}未接入`;
  if (error.value) return '读取账号失败';
  return accounts.value.length ? '从左侧选择一个账号' : '还没有可用的邮箱账号';
});

/** 空态说明 */
const emptyDesc = computed(() => {
  if (activeView.value !== 'mail') {
    return '该功能的协议后端（CalDAV / CardDAV / WebDAV）尚未接入，本页不展示演示数据。';
  }
  if (error.value) return `${error.value}。请检查后端服务后重试，账号可能仍然存在。`;
  return accounts.value.length
    ? '点击左侧任意账号开始收发邮件或短信。'
    : '请先在「账号资产」里添加邮箱或短信账号，再回到这里。';
});

/**
 * 是否具备收发能力（与后端 AccountInboxProvider 口径一致）。
 *
 * @param item 账号
 */
function isMailboxCapable(item: SysAccount): boolean {
  if (item.status === 0) return false;
  const kind = String(item.kind || '');
  return kind === 'EMAIL' || kind === 'SMS' || kind === 'PHONE' || isTempMail(item) || isTempPhone(item);
}

/** 读取账号 */
async function loadAccounts(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const all = (await listAccounts()) ?? [];
    accounts.value = all.filter(isMailboxCapable);
  } catch (e: any) {
    accounts.value = [];
    error.value = e?.message || '读取账号失败';
  } finally {
    loading.value = false;
  }
}

/** 按路由解析当前账号（统一模式不解析单账号） */
async function resolve(): Promise<void> {
  const id = activeId.value;
  error.value = '';
  if (unifiedMode.value) {
    account.value = null;
    folders.value = [];
    await loadAccounts();
    return;
  }
  if (!id) {
    account.value = null;
    folders.value = [];
    await loadAccounts();
    return;
  }
  loading.value = true;
  try {
    account.value = await getAccount(id);
    openGroups.value = { ...openGroups.value, [id]: true };
    await loadAccounts();
  } catch (e: any) {
    account.value = null;
    await loadAccounts();
    error.value = e?.message || '该账号不可用';
  } finally {
    loading.value = false;
  }
}

/** 账号备注：存在账号 config.remark（不新增表/列，随账号一起读写） */
function remarkOf(target: SysAccount | null | undefined): string {
  const config = target?.config as Record<string, unknown> | null | undefined;
  const value = config && typeof config === 'object' ? config.remark : '';
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 编辑当前账号备注。
 *
 * <p>备注只在本系统使用（列表头与侧栏显示，便于区分多个邮箱），不写进邮件服务器；
 * 落点是账号 {@code config.remark}，经账号更新接口随账号一起保存。</p>
 */
async function editRemark(target: SysAccount | null): Promise<void> {
  if (!target?.accountId) {
    return;
  }
  const current = remarkOf(target);
  let value: string;
  try {
    const result = await ElMessageBox.prompt('备注只保存在本系统，用于区分多个邮箱，不会写入邮件服务器。留空即清除。', `邮箱备注 · ${target.name || target.username || ''}`, {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: current,
      inputPlaceholder: '如：工作邮箱 / 客服专用（最多 40 个字符）',
      inputValidator: (input: string) => (input || '').trim().length <= 40 || '最多 40 个字符',
    });
    value = String(result?.value ?? '').trim();
  } catch {
    return;
  }
  if (value === current) {
    return;
  }
  const config: Record<string, unknown> = { ...((target.config as Record<string, unknown>) || {}) };
  if (value) {
    config.remark = value;
  } else {
    delete config.remark;
  }
  try {
    const saved = await updateAccount(target.accountId, { ...target, config });
    const next = saved && saved.accountId ? saved : { ...target, config };
    accounts.value = accounts.value.map(item => (item.accountId === next.accountId ? next : item));
    if (account.value?.accountId === next.accountId) {
      account.value = next;
    }
    message.success(value ? '备注已保存' : '备注已清除');
  } catch (e: any) {
    message.error(e?.message || '备注保存失败');
  }
}

/** 重试 */
function reload(): void {
  void resolve();}

/** 进入统一收件箱（聚合全部可见邮箱账号） */
function enterUnified(): void {
  if (unifiedMode.value) return;
  void router.replace({ query: { ...route.query, accountId: '__unified__' } });
}

/**
 * 展开 / 折叠账号分组；展开即进入该账号（写回路由并在路由监听里拉取工作台）。
 *
 * @param group 分组
 */
function toggleGroup(group: { account: SysAccount; open: boolean }): void {
  const id = group.account.accountId;
  const next = !group.open;
  openGroups.value = { ...openGroups.value, [id]: next };
  // 展开一定进入该账号：避免“点了账号只展开、主区毫无反应”的假动作
  if (next && id !== activeId.value) {
    void router.replace({ query: { ...route.query, accountId: id } });
  }
}

/**
 * 选择文件夹。
 *
 * @param key 服务端文件夹名
 */
function selectFolder(key: string): void {
  activeFolder.value = key;
}

/** 工作台回报文件夹清单（侧栏渲染用） */
function onFolders(list: MailboxFolder[]): void {
  folders.value = list;
}

/** 当前账号工作台回报的未读数（侧栏账号角标） */
const currentUnread = ref(0);

/** 工作台回报未读数 */
function onUnread(value: number): void {
  currentUnread.value = Math.max(0, Number(value) || 0);
}

/** 切换产品视图：未接入项给出明确提示，不静默无反应 */
function pickView(item: { key: string; label: string; ready: boolean }): void {
  if (!item.ready) {
    message.info(`${item.label}：后端未接入，当前仅支持邮件`);
    return;
  }
  activeView.value = item.key;
}

/** 当前视图元信息 */
function viewMeta() {
  return views.find(v => v.key === activeView.value) ?? views[0];
}

/** 跳账号资产 */
function goAssets(): void {
  void router.push('/account-assets');
}

/** 全屏打开：用 standalone 路由（不套侧边栏/顶栏），带当前账号参数 */
function openFullscreen(): void {
  const href = router.resolve({ path: '/account/mailbox-standalone', query: { ...route.query } }).href;
  window.open(href, '_blank', 'noopener');
}

/** 侧栏顶部主按钮：已选账号且可发信时进写信，否则去添加账号（原版 New email / Add an account） */
async function onSideCta(): Promise<void> {
  if (unifiedMode.value) {
    // 统一模式无预选发件账号：先选第一个可发信账号再进写信，没有则去添加账号
    const target = accounts.value.find(item => item.kind === 'EMAIL');
    if (!target) {
      goAssets();
      return;
    }
    await router.replace({ query: { ...route.query, accountId: target.accountId } });
    composeRequest.value++;
    return;
  }
  if (account.value) {
    composeRequest.value++;
    return;
  }
  goAssets();
}

/**
 * 账号状态点配色。
 *
 * @param item 账号
 */
function statusClass(item: SysAccount): string {
  return item.status === 0 ? 'is-off' : 'is-on';
}

/**
 * 账号徽标：非普通邮箱标注来源。
 *
 * @param item 账号
 */
function badgeOf(item: SysAccount): string {
  if (isTempMail(item)) return '临时';
  if (isTempPhone(item)) return '临时号';
  const kind = String(item.kind || '');
  if (kind === 'SMS') return '短信';
  if (kind === 'PHONE') return '手机号';
  return '';
}

/** 徽标配色 */
function badgeType(item: SysAccount): 'warning' | 'info' {
  return isTempMail(item) || isTempPhone(item) ? 'warning' : 'info';
}

/**
 * 文件夹图标（按角色着色，对齐 Flectar MailIconPalette）。
 *
 * @param role 文件夹角色
 */
function folderIcon(role?: string): string {
  switch (role) {
    case 'INBOX': return 'Message';
    case 'SENT': return 'Promotion';
    case 'DRAFT': return 'EditPen';
    case 'JUNK': return 'Warning';
    case 'TRASH': return 'Delete';
    case 'ARCHIVE': return 'Box';
    default: return 'Folder';
  }
}

onMounted(() => {
  void resolve();
});

watch(
  () => route.query.accountId,
  () => {
    activeFolder.value = '';
    void resolve();
  },
);
</script>

<style scoped>
/* 邮件页自有视觉基线（对齐 Flectar 度量与色板，隔离在本页，不外溢） */
.fmail {
  /* ---- Flectar LayoutMetrics：ui/design-system.slint 原值，像素级照搬 ---- */
  --fm-rail: 56px;               /* product-rail-width */
  --fm-sidebar: 230px;           /* sidebar-width */
  --fm-list: 390px;              /* list-pane-width */
  --fm-divider: 1px;             /* divider-width */
  --fm-icon: 18px;               /* icon-size */
  --fm-icon-sm: 16px;            /* small-icon-size */
  --fm-sidebar-inset: 12px;      /* sidebar-inset */
  --fm-sidebar-gutter: 12px;     /* sidebar-scrollbar-gutter */
  --fm-sidebar-action-top: 15px; /* sidebar-action-top */
  --fm-content-inset: 12px;      /* content-inset */
  --fm-row-inset: 12px;          /* list-row-inset */
  --fm-list-gutter: 12px;        /* list-scrollbar-gutter */
  --fm-toolbar-h: 64px;          /* desktop-mail-toolbar-height */
  --fm-ctl-sm: 32px;             /* small-control-height */
  --fm-ctl-md: 36px;             /* medium-control-height（desktop-icon-button-size） */
  --fm-ctl-lg: 40px;             /* control-height */
  --fm-action-h: 36px;           /* sidebar-action-height = medium-control-height */
  --fm-group-gap: 12px;          /* groups 之间的间隔 */
  --fm-group-label-h: 28px;      /* group-label-height */
  --fm-group-label-below: 4px;   /* group-label-below */
  --fm-icon-left: 22px;          /* SidebarStyle.icon-left */
  --fm-label-offset: 30px;       /* SidebarStyle.label-offset */
  --fm-branch-indent: 16px;      /* SidebarStyle.branch-indent */
  --fm-row-gap: 2px;             /* SidebarStyle.row-gap */
  --fm-account-row-h: 44px;      /* 7 + max(20,name) + max(15,detail) + 2 */
  --fm-radius: 10px;             /* container-radius（corner-base 默认 10） */
  --fm-radius-card: 8px;         /* corner-radius = base * 0.8 */
  --fm-radius-sm: 6px;           /* small-radius = base * 0.6 */
  --fm-focus: 3px;               /* focus-ring-width */

  /* ---- Flectar TypeScale：12px 基准换算为 px ---- */
  --fm-fs-micro: 10px;           /* micro 0.83rem */
  --fm-fs-overline: 11px;        /* overline 0.92rem */
  --fm-fs-caption: 12px;         /* caption 1rem */
  --fm-fs-secondary: 13px;       /* secondary 1.08rem */
  --fm-fs-body: 14px;            /* body 1.17rem */
  --fm-fs-body-lg: 15px;         /* body-large 1.25rem */
  --fm-fs-title: 21px;           /* title 1.75rem */

  /* ---- Flectar MailIconPalette：内容语义色（文件夹/星标等），非品牌与底色 ---- */
  --fm-inbox: #2f9cf4;
  --fm-starred: #f5b301;
  --fm-sent: #00a8f3;
  --fm-spam: #f59e0b;
  --fm-trash: #ff5b4d;
  --fm-archive: #8b5cf6;
  --fm-drafts: #d946ef;
  --fm-folders: #22a06b;
  --fm-other: #64748b;

  display: flex;
  flex: 1;
  min-height: 0;
  height: 100%;
  /* 背景交给外壳（与账号资产等页面一致，实测外壳 .main-content 是 #f2f3f5）；
     本页只给内容区白卡片，避免整页灰一块、与其它页面对不齐 */
  background: transparent;
}

/* ---------- 产品栏 56px ---------- */
.fmail-rail {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: var(--fm-rail);
  padding: 10px 0;
  border-right: 1px solid var(--border-default);
  background: var(--bg-container);
}

.fmail-rail__item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--fm-ctl-md);
  height: var(--fm-ctl-md);
  border: 0;
  border-radius: var(--fm-radius-card);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background 0.16s var(--ease-out, ease), color 0.16s var(--ease-out, ease);
}

.fmail-rail__item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.fmail-rail__item.is-on {
  background: var(--brand-50);
  color: var(--brand-600);
}

.fmail-rail__item.is-off {
  /* 未接入项也要一眼看见（原 0.45 透明度在白栏上几乎消失，用户反馈「只看到一个」）：
     改用弱化文字色 + 轻微底纹，保留可点（点击给出「后端未接入」提示） */
  color: var(--text-tertiary, var(--text-secondary));
  opacity: 1;
  cursor: help;
}

.fmail-rail__item.is-off:hover {
  color: var(--text-secondary);
  background: var(--bg-hover);
}

/* ---------- 工作区 ---------- */
.fmail-layout {
  flex: 1;
  min-width: 0;
  min-height: 0;
  /* ReLayout 根默认画 --bg-container（白），与内部 --bg-fill 的侧栏形成两块底色；
     这里统一透明继承外壳页面底色，内容区（列表+阅读）单独给白卡片 */
  background: transparent;
}

/* 侧栏融入页面底色（透明继承外壳），只留右侧发丝分隔 */
.fmail-layout :deep(.re-layout__sidebar) {
  background: transparent;
  border-right: 1px solid var(--border-default);
}

/* 内容区（列表 + 阅读）作为白卡片，对齐 Flectar 的「灰底窗口 + 白色内容面板」 */
.fmail-layout :deep(.re-layout__main) {
  background: var(--bg-container);
}

/* ---------- 侧栏 ---------- */
.fmail-side {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--fm-sidebar-action-top) var(--fm-sidebar-inset) 12px;
  height: 100%;
  min-height: 0;
  overflow: auto;
}

.fmail-side__cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: var(--fm-action-h);
  margin-bottom: 6px;
  border: 0;
  border-radius: var(--fm-radius-card);
  background: var(--brand-500);
  color: var(--text-inverse);
  font-size: var(--fm-fs-body);
  font-weight: 600;
  cursor: pointer;
}

.fmail-side__cta:hover {
  background: var(--brand-600);
}

.fmail-side__overline-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-left: auto;
  padding: 0;
  border: 0;
  border-radius: var(--fm-radius-sm);
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
}

.fmail-side__overline-add:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.fmail-side__search {
  display: flex;
  align-items: center;
  gap: 7px;
  height: var(--fm-ctl-sm);
  padding: 0 var(--fm-sidebar-inset);
  border: 1px solid var(--border-subtle);
  border-radius: var(--fm-radius-sm);
  background: var(--bg-fill);
  color: var(--text-tertiary);
}

.fmail-side__search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}

.fmail-side__search input::placeholder {
  color: var(--text-tertiary);
}

.fmail-side__hint {
  padding: 14px 6px;
  color: var(--text-tertiary);
  font-size: 12px;
}

/* Flectar 侧栏分组标题（overline）与加载态 */
.fmail-side__overline {
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 8px 4px;
  color: var(--text-tertiary);
  font-size: var(--fm-fs-overline);
  font-weight: 600;
  letter-spacing: 0.6px;
  text-transform: uppercase;
}

.fmail-side__loading {
  padding: 8px 4px;
}

/* 账号分组 */
.fmail-group__head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 18px;
  width: 100%;
  height: var(--fm-account-row-h);
  padding: 3px 8px 4px var(--fm-icon-left);
  border: 0;
  border-radius: var(--fm-radius-card);
  background: transparent;
  color: var(--text-primary);
  font-size: var(--fm-fs-body);
  text-align: left;
  cursor: pointer;
}

.fmail-group__head:hover {
  background: var(--bg-hover);
}

.fmail-group__head.is-on {
  background: var(--brand-50);
}

.fmail-group__caret {
  flex: none;
  color: var(--text-tertiary);
}

.fmail-group__dot {
  position: absolute;
  left: 6px;
  top: 50%;
  margin-top: -3.5px;
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.fmail-group__dot.is-on {
  background: var(--pulse-online, var(--el-color-success));
}

.fmail-group__dot.is-off {
  background: var(--pulse-offline, var(--el-color-info));
}

.fmail-group__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.fmail-group__name {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fm-fs-body);
  font-weight: 600;
}

/* 服务商徽标不参与省略（名字过长只截文本） */
.fmail-group__brand {
  flex: none;
}

.fmail-group__addr {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-tertiary);
  font-size: var(--fm-fs-overline);
}

/* 文件夹行：原版左距 = icon-left(22) + branch-indent(16)，图标 18，标签偏移 30 */
.fmail-folders {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 2px 0 6px;
  padding-left: calc(var(--fm-icon-left) + var(--fm-branch-indent));
  gap: 2px;
}

.fmail-folder {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: var(--fm-ctl-sm);
  padding: 0 8px 0 0;
  border: 0;
  border-radius: var(--fm-radius-card);
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--fm-fs-body);
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}

.fmail-folder:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.fmail-folder.is-on {
  background: var(--brand-50);
  color: var(--brand-600);
  font-weight: 600;
}

.fmail-folder.is-off {
  opacity: 0.55;
  cursor: not-allowed;
}

.fmail-folder__off {
  flex: none;
  color: var(--text-tertiary);
  font-size: var(--fm-fs-micro);
}

.fmail-folder__icon {
  flex: none;
}

/* 语义色：对齐 Flectar MailIconPalette（收件箱蓝 / 星标黄 / 已发送青 / 垃圾橙 / 删除红 / 归档紫） */
.fmail-folder__icon.is-inbox { color: var(--fm-inbox); }
.fmail-folder__icon.is-sent { color: var(--fm-sent); }
.fmail-folder__icon.is-draft { color: var(--fm-drafts); }
.fmail-folder__icon.is-junk { color: var(--fm-spam); }
.fmail-folder__icon.is-trash { color: var(--fm-trash); }
.fmail-folder__icon.is-archive { color: var(--fm-archive); }

.fmail-folder__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fmail-folder__count,
.fmail-group__count {
  flex: none;
  min-width: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--brand-500);
  color: var(--text-inverse);
  font-size: var(--fm-fs-overline);
  line-height: 15px;
  text-align: center;
}

.fmail-folders__hint {
  padding: 4px 8px;
  color: var(--text-tertiary);
  font-size: var(--fm-fs-overline);
}

/* ---------- 空态 ---------- */
.fmail-empty {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 10px;
  margin: 24px;
  min-height: 240px;
  color: var(--text-secondary);
}

.fmail-empty__title {
  color: var(--text-primary);
  font-size: 15px;
  font-weight: 600;
}

.fmail-empty__desc {
  max-width: 380px;
  color: var(--text-tertiary);
  font-size: 13px;
  line-height: 1.7;
  text-align: center;
}
</style>
