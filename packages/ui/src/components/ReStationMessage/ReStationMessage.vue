<script setup lang="ts">
/**
 * 站内消息徽标组件（ReStationMessage）
 *
 * 基于 @repo/pinia 的 useMessageStore 管理站内消息（列表 / 未读数 / 已读游标）。
 * 数据来源：
 *   - HTTP：初始化时经 createApp 注入的 stationMessageAdapter 拉取分页历史 / 未读 / 已读
 *   - Socket：bindStationMessageSocket 将实时推送写入 store
 * 不注入 adapter 时（后端接口未就绪）静默降级为仅实时推送。
 *
 * UI 采用通知中心面板：铃铛 + 未读徽标 + 全部/未读筛选 + 列表 + 全部已读；
 * 颜色全部引用 koi 令牌，不引入页面私有色值。
 */
import { computed, ref, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { Bell, Refresh } from "@element-plus/icons-vue";
import { storeToRefs } from "pinia";
import { useRouter } from "vue-router";
import { useMessageStore } from "@repo/pinia";
import { getConfig } from "@repo/config";
import { getStationMessageAdapter, message } from "@repo/core";
import ReErrorState from "../ReErrorState";

const props = withDefaults(
  defineProps<{
    /** 弹出层标题 */
    title?: string;
    /** 弹出层宽度（px） */
    width?: number;
    /**
     * 渲染形态：
     *  - toolbar（默认）：顶栏铃铛（PageHeader 右侧，message.toolbarEnabled）
     *  - floating：右下角浮球（message.floatingEnabled）
     * 两个形态功能一致，可按配置同时各挂一个实例。
     */
    mode?: "toolbar" | "floating";
  }>(),
  {
    title: "站内消息",
    width: 340,
    mode: "toolbar",
  },
);

/** 是否右下角浮窗形态（弹出层向上展开、触发器固定在视口右下） */
const isFloating = computed(() => props.mode === "floating");
/** 弹出层展开方向：浮窗向上，顶栏向下 */
const popoverPlacement = computed(() => (isFloating.value ? "top-end" : "bottom-end"));
/** 徽标数量上限（app.yaml `message.maxUnread`，默认 99，超出显示 `99+`） */
const badgeMax = computed(() => {
  const max = getConfig().message?.maxUnread;
  return typeof max === "number" && max > 0 ? max : 99;
});

const messageStore = useMessageStore();
const { messages, unread, latest, loading, bootstrapped, error, unreadError, hasMore } = storeToRefs(messageStore);

const popoverVisible = ref(false);
/** 是否存在站内消息适配器（后端未启用 message 查询时为 false，隐藏同步/禁用已读） */
const adapterReady = ref(false);
/** 当前筛选页签：全部 / 未读（站内消息只有已读状态，没有“提及”维度） */
const activeTab = ref<"all" | "unread">("all");
const triggerRef = ref<HTMLButtonElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
/** 新消息到达时播放一次铃铛摆动；徽标做一次弹跳 */
const ringing = ref(false);
const badgePop = ref(false);
let ringTimer: ReturnType<typeof setTimeout> | undefined;
let popTimer: ReturnType<typeof setTimeout> | undefined;

/** 当前页签下的消息 */
const visibleMessages = computed(() =>
  activeTab.value === "unread" ? messages.value.filter((item) => isUnread(item)) : messages.value,
);
/** 徽标文案（超过上限显示 `99+`） */
const badgeText = computed(() =>
  unread.value > badgeMax.value ? `${badgeMax.value}+` : String(unread.value),
);
/** 铃铛的无障碍名称（含未读数；未读数同步失败时明确告知，避免把旧值当准） */
const bellLabel = computed(() => {
  const parts = [props.title];
  if (unread.value > 0) {
    parts.push(`${unread.value} 条未读`);
  }
  if (unreadError.value) {
    parts.push("未读数可能不是最新");
  }
  return parts.join("，");
});

// 收到新消息时更新铃铛摆动与列表（首条不计，避免初始化误报）。
// 顶栏与右下角浮窗可能同时各挂一个实例（两个独立开关），同一条新消息只允许提醒一次：
// 通知游标放模块级，两个实例的 watch 先后触发时，后者命中同一游标即跳过。
let lastNotifiedKey: string | number | null = null;
// 同一条消息对象的引用游标：兜底推送消息缺 id/sendTime（key 为 null）时，双实例仍不重复弹。
let lastNotifiedRef: unknown = null;
function stationMessageKey(msg: {
  id?: number | string;
  sendTime?: string;
  subject?: string;
}): string | number | null {
  if (msg.id !== undefined) {
    return msg.id;
  }
  return msg.sendTime ? `${msg.sendTime}|${msg.subject ?? ""}` : null;
}
let initialized = false;
watch(
  latest,
  (msg) => {
    if (!msg) {
      return;
    }
    const key = stationMessageKey(msg);
    if (!initialized) {
      initialized = true;
      lastNotifiedKey = key;
      lastNotifiedRef = msg;
      return;
    }
    if ((key !== null && key === lastNotifiedKey) || msg === lastNotifiedRef) {
      return;
    }
    lastNotifiedKey = key;
    lastNotifiedRef = msg;
    // 通知中心口径：新消息不再弹独立 toast，统一进列表并让铃铛摆动 / 徽标弹跳
    // （减少动效时由 CSS 关闭动画，未读数与列表状态不变）
    ringing.value = true;
    badgePop.value = true;
    if (ringTimer) clearTimeout(ringTimer);
    if (popTimer) clearTimeout(popTimer);
    ringTimer = setTimeout(() => { ringing.value = false; }, 900);
    popTimer = setTimeout(() => { badgePop.value = false; }, 450);
  },
  { deep: false },
);

onMounted(() => {
  adapterReady.value = !!getStationMessageAdapter();
  // 存在 adapter 且未初始化时：拉取历史 + 刷新未读
  if (adapterReady.value && !messageStore.initialized) {
    void loadMessages();
  }
});

onBeforeUnmount(() => {
  if (ringTimer) clearTimeout(ringTimer);
  if (popTimer) clearTimeout(popTimer);
});

/** 打开面板时列表过期判定（毫秒）：短时开合不重复拉取，避免重置分页窗口 */
const STALE_MS = 60_000;

/**
 * 拉取历史 + 刷新未读。
 * 返回历史列表是否真正发起了加载（false = 无适配器 / 本次被单飞跳过），
 * 调用方据此决定要不要反馈「已同步」，避免什么都没拉就说成功。
 */
async function loadMessages(force = false): Promise<boolean> {
  if (!getStationMessageAdapter()) {
    return false;
  }
  // 非强制刷新时：本次会话已成功加载过则跳过，避免每次打开面板都转圈。
  // 失败（initialized 仍为 false）时下次打开会重试，符合「失败可重试」的预期。
  if (!force && messageStore.initialized) {
    return false;
  }
  const [loaded] = await Promise.all([messageStore.loadHistory(), messageStore.refreshUnread()]);
  return loaded;
}

/** 失败态 / 顶部提示条的重试：强制重新拉取 */
async function handleRetry() {
  await loadMessages(true);
}

/** 加载更早的消息（触底 / 底部「加载更早的消息」） */
async function handleLoadMore() {
  await messageStore.loadMore();
}

/** 面板显示时：向服务端对齐一次（未读数 + 首页列表），再定位焦点 */
async function handleShow() {
  // 每次打开都回到列表层（详情是面板内的二级视图）
  detail.value = null;
  if (getStationMessageAdapter()) {
    // 其他应用没有 AI 控制台的 60s 轮询，只靠挂载首载会让徽标长期停在旧值，
    // 所以打开面板时对齐一次；但短时间内反复开合不该重复拉取（会重置分页窗口、
    // 打断滚动位置），用 STALE_MS 做门槛，SOCKET/轮询/同步按钮仍可立即刷新。
    const stale = Date.now() - messageStore.lastLoadedAt > STALE_MS;
    if (stale) {
      await loadMessages(true);
    } else {
      void messageStore.refreshUnread();
    }
  }
  // 弹层被 Teleport 到 body，Tab 顺序不经过它；打开后把焦点放到第一个页签，
  // 键盘用户可直接在面板内操作，Esc 收起并回到铃铛。
  await nextTick();
  panelRef.value?.querySelector<HTMLElement>(".u074-tab")?.focus({ preventScroll: true });
}

/** 手动同步按钮：强制重新拉取历史与未读；失败按真实原因提示，不假成功 */
async function handleSync() {
  if (!getStationMessageAdapter()) {
    return;
  }
  const loaded = await loadMessages(true);
  if (messageStore.error) {
    message.error(`同步失败：${messageStore.error}`);
    return;
  }
  if (!loaded) {
    // 已有一次加载在途（单飞跳过）或未真正请求：不谎报「已同步」
    message.info("消息正在刷新，请稍候");
    return;
  }
  if (messageStore.unreadError) {
    message.warning(`消息已同步，但未读数获取失败：${messageStore.unreadError}`);
    return;
  }
  message.success("已同步");
}

/** 全部已读 */
async function handleMarkAllRead() {
  if (!getStationMessageAdapter()) {
    return;
  }
  await messageStore.markAllRead();
  if (messageStore.error) {
    message.error(`标记已读失败：${messageStore.error}`);
    return;
  }
  message.success("已全部标记为已读");
}

/** 判断消息是否未读：后端字段 readStatus（0 未读 / 1 已读），兼容 isRead */
function isUnread(message: unknown): boolean {
  const msg = (message ?? {}) as { readStatus?: number; isRead?: boolean };
  if (typeof msg.readStatus === "number") {
    return msg.readStatus !== 1;
  }
  return msg.isRead !== true;
}

/** 面板内相对时间：刚刚 / N 分钟前 / N 小时前 / 昨天 HH:mm / MM-DD HH:mm */
function relativeTime(sendTime?: string): string {
  if (!sendTime) return "";
  const time = new Date(sendTime.replace(" ", "T"));
  const ms = time.getTime();
  if (!Number.isFinite(ms)) return sendTime;
  const diff = Date.now() - ms;
  // 服务端时钟可能略快于本机（验收实测偏差 ~10s）：小幅“未来”按刚刚，明显未来才显示原值
  if (diff < 0) return diff > -300_000 ? "刚刚" : sendTime;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  const hh = String(time.getHours()).padStart(2, "0");
  const mm = String(time.getMinutes()).padStart(2, "0");
  if (diff < 172_800_000) return `昨天 ${hh}:${mm}`;
  const date = `${String(time.getMonth() + 1).padStart(2, "0")}-${String(time.getDate()).padStart(2, "0")}`;
  return time.getFullYear() === new Date().getFullYear()
    ? `${date} ${hh}:${mm}`
    : `${time.getFullYear()}-${date} ${hh}:${mm}`;
}

/** 消息行的无障碍名称 */
function rowLabel(msg: { subject?: string; content?: string; sendTime?: string }): string {
  return [
    msg.subject || "站内消息",
    msg.content || "",
    relativeTime(msg.sendTime),
    isUnread(msg) ? "未读" : "",
  ].filter(Boolean).join("，");
}

/** 关闭面板并把焦点还给铃铛（Esc / 点击消息后） */
async function closePanel() {
  popoverVisible.value = false;
  detail.value = null;
  await nextTick();
  triggerRef.value?.focus({ preventScroll: true });
}

const router = useRouter();

/** 消息详情：面板内的二级视图（不再跳 Element Plus 对话框，保持通知中心观感） */
const detail = ref<{ id?: number | string; subject?: string; content?: string; sendTime?: string } | null>(null);
/** 从详情返回时把焦点还给原消息行 */
const lastRowId = ref<string>("");

/** 打开详情并把焦点移到返回按钮 */
async function openDetail(msg: {
  id?: number | string;
  subject?: string;
  content?: string;
  sendTime?: string;
}) {
  detail.value = msg;
  lastRowId.value = msg.id !== undefined ? String(msg.id) : "";
  await nextTick();
  panelRef.value?.querySelector<HTMLElement>(".u074-back")?.focus({ preventScroll: true });
}

/** 详情返回列表，焦点回到原行（找不到则回到第一个页签） */
async function closeDetail() {
  detail.value = null;
  await nextTick();
  const row = lastRowId.value
    ? panelRef.value?.querySelector<HTMLElement>(`.u074-row[data-id="${lastRowId.value}"]`)
    : null;
  (row ?? panelRef.value?.querySelector<HTMLElement>(".u074-tab"))?.focus({ preventScroll: true });
}

/** Esc：详情层先退回列表，列表层再收起面板 */
function handleEsc() {
  if (detail.value) {
    void closeDetail();
    return;
  }
  void closePanel();
}

/** 点击消息项：标记该消息（及更早）已读；有跳转链接则路由跳转，否则在面板内展开详情 */
async function handleItemClick(msg: {
  id?: number | string;
  subject?: string;
  content?: string;
  sendTime?: string;
  url?: string;
}) {
  if (msg.id !== undefined) {
    await messageStore.markAllRead(msg.id);
  }
  if (msg.url && msg.url.trim()) {
    popoverVisible.value = false;
    detail.value = null;
    let target = msg.url.trim();
    // 外部 http(s) 链接：新标签页打开
    if (/^https?:\/\//i.test(target)) {
      window.open(target, "_blank", "noopener");
      return;
    }
    // 兼容把部署前缀 /system 一并写入的情况：路由 base 已含 /system，需去掉，否则 404
    if (target.startsWith("/system/")) {
      target = target.slice("/system".length);
    }
    try {
      await router.push(target);
    } catch {
      // 非法/不可达路由时忽略，保留在当前页
    }
    return;
  }
  await openDetail(msg);
}
</script>

<template>
  <el-popover
    v-model:visible="popoverVisible"
    :placement="popoverPlacement"
    :width="width"
    trigger="click"
    :show-arrow="false"
    :offset="12"
    :popper-class="isFloating ? 'u074-pop u074-pop--floating' : 'u074-pop'"
    @show="handleShow"
  >
    <template #reference>
      <div :class="['u074-entry', { 'is-floating': isFloating }]">
        <button
          ref="triggerRef"
          type="button"
          class="u074-bell"
          :class="{ ring: ringing }"
          :title="title"
          :aria-label="bellLabel"
          :aria-expanded="popoverVisible"
        >
          <svg viewBox="0 0 22 22" aria-hidden="true">
            <path d="M5.5 15V10a5.5 5.5 0 0 1 11 0v5l1.5 1.5h-14zM9 18.5a2 2 0 0 0 4 0" />
          </svg>
          <span class="u074-badge" :class="{ zero: unread === 0, 'is-pop': badgePop }" aria-hidden="true">{{ badgeText }}</span>
        </button>
      </div>
    </template>

    <div ref="panelRef" class="u074-pan" role="region" aria-label="站内消息列表" @keydown.esc.stop.prevent="handleEsc">
      <template v-if="!detail">
      <div class="u074-ph" role="tablist" aria-label="消息筛选">
        <button
          type="button"
          class="u074-tab"
          role="tab"
          :aria-selected="activeTab === 'all'"
          @click="activeTab = 'all'"
        >全部</button>
        <button
          type="button"
          class="u074-tab"
          role="tab"
          :aria-selected="activeTab === 'unread'"
          @click="activeTab = 'unread'"
        >未读<span v-if="unread > 0" class="u074-tab-count">{{ unread }}</span></button>
        <button type="button" class="u074-all" :disabled="!adapterReady || unread === 0" @click="handleMarkAllRead">全部已读</button>
        <button
          v-if="adapterReady"
          type="button"
          class="u074-sync"
          :class="{ 'is-loading': loading, 'is-warning': !!unreadError }"
          :disabled="loading"
          aria-label="同步消息"
          :title="unreadError ? `未读数同步失败：${unreadError}` : '同步消息'"
          @click="handleSync"
        >
          <el-icon :size="14"><Refresh /></el-icon>
        </button>
      </div>

      <ul class="u074-list" aria-live="polite">
        <!-- 首次加载：与真实行同盒形的骨架，避免先闪一帧「暂无站内消息」。
             仅在没有本地快照时显示——刷新后列表已从持久化水合，直接展示旧快照更稳，静默对齐。 -->
        <li
          v-if="adapterReady && !bootstrapped && !messages.length"
          class="u074-boot"
          role="status"
          aria-busy="true"
          aria-label="正在加载站内消息"
        >
          <span v-for="n in 3" :key="n" class="u074-skel" aria-hidden="true">
            <span class="u074-skel__av"></span>
            <span class="u074-skel__tx">
              <span class="u074-skel__line" :style="{ width: n === 2 ? '48%' : '72%' }"></span>
              <span class="u074-skel__line u074-skel__line--sm" :style="{ width: n === 1 ? '88%' : '36%' }"></span>
            </span>
          </span>
        </li>
        <template v-else>
          <!-- 已有快照但同步失败：保留旧列表，顶部给就地重试（不把失败说成「没有消息」） -->
          <li v-if="error && visibleMessages.length" class="u074-alert" role="alert">
            <span class="u074-alert__text">同步失败：{{ error }}</span>
            <button type="button" class="u074-alert__retry" :disabled="loading" @click="handleRetry">重试</button>
          </li>
          <li v-for="(item, index) in visibleMessages" :key="item.id ?? `${item.sendTime ?? ''}-${index}`" class="u074-it">
            <button
              type="button"
              class="u074-row"
              :class="{ read: !isUnread(item) }"
              :data-id="item.id !== undefined ? String(item.id) : undefined"
              :aria-label="rowLabel(item)"
              @click="handleItemClick(item)"
            >
              <span class="u074-av" aria-hidden="true"><el-icon :size="16"><Bell /></el-icon></span>
              <span class="u074-tx">
                <b>{{ item.subject || "站内消息" }}</b>
                <span v-if="item.content" class="u074-desc">{{ item.content }}</span>
                <small>{{ relativeTime(item.sendTime) }}</small>
              </span>
              <span class="u074-dot" aria-hidden="true"></span>
            </button>
          </li>
          <li v-if="!visibleMessages.length && error" class="u074-error">
            <ReErrorState
              size="compact"
              type="error"
              title="消息加载失败"
              :description="error"
              retry-text="重试"
              :loading="loading"
              @retry="handleRetry"
            />
          </li>
          <li v-else-if="!visibleMessages.length" class="u074-empty">
            <el-icon :size="30"><Bell /></el-icon>
            <b>{{ activeTab === "unread" ? "没有未读消息" : "暂无站内消息" }}</b>
            <span v-if="!loading">{{ adapterReady ? "点击右上角同步按钮拉取最新消息" : "当前部署未启用站内消息服务" }}</span>
          </li>
          <li v-if="hasMore && activeTab === 'all' && !error" class="u074-more">
            <button
              type="button"
              class="u074-more__btn"
              :disabled="loading"
              :title="`已加载 ${messages.length} / ${messageStore.total} 条`"
              @click="handleLoadMore"
            >{{ loading ? "加载中…" : "加载更早的消息" }}</button>
          </li>
        </template>
      </ul>
      </template>

      <!-- 二级视图：消息详情（Esc 先回列表，再收起面板；返回后焦点回到原行） -->
      <div v-else class="u074-detail" role="group" :aria-label="detail.subject || '消息详情'">
        <div class="u074-detail__bar">
          <button type="button" class="u074-back" aria-label="返回消息列表" @click="closeDetail">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
            返回
          </button>
          <small>{{ relativeTime(detail.sendTime) }}</small>
        </div>
        <h3 class="u074-detail__title">{{ detail.subject || "站内消息" }}</h3>
        <div class="u074-detail__body" tabindex="0">{{ detail.content || "暂无内容" }}</div>
      </div>
    </div>
  </el-popover>
</template>

<style lang="scss" scoped>
/* 通知中心：铃铛 + 面板。颜色全部引用 koi 令牌；动效曲线沿用 #074 的 spring。 */
$spring: cubic-bezier(0.34, 1.45, 0.64, 1);

.u074-entry {
  display: inline-flex;
  align-items: center;

  &.is-floating {
    position: fixed;
    right: 24px;
    bottom: 24px;
    z-index: 2000;
  }
}

.u074-bell {
  position: relative;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  display: grid;
  place-items: center;
  /* 顶栏入口不画外圈/不垫底色：与搜索、便签、主题等线图标保持一致（2026-12-01 用户口径）。
     浮动形态（右下角）在下面单独恢复品牌底与圆角。 */
  background: transparent;
  color: var(--text-primary);
  box-shadow: none;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
}

.u074-bell:hover { background: var(--bg-hover); }
.u074-bell:active { transform: scale(0.9); }
.u074-bell:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 3px; }

.u074-entry.is-floating .u074-bell {
  width: 48px;
  height: 48px;
  background: var(--brand-500);
  color: var(--text-inverse);
  box-shadow: var(--shadow-lg);
}
.u074-entry.is-floating .u074-bell:hover { background: var(--brand-600); }

.u074-bell svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transform-origin: 50% 15%;
}

.u074-bell.ring svg { animation: u074-ring 0.9s var(--ease-out); }

@keyframes u074-ring {
  10% { transform: rotate(18deg); }
  25% { transform: rotate(-16deg); }
  40% { transform: rotate(12deg); }
  55% { transform: rotate(-8deg); }
  70% { transform: rotate(4deg); }
}

.u074-badge {
  position: absolute;
  right: -2px;
  top: -2px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--status-error);
  color: var(--text-inverse);
  font-size: 10px;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
  box-shadow: 0 0 0 2px var(--bg-container);
  font-variant-numeric: tabular-nums;
  transition: transform 0.4s $spring;
}
.u074-badge.zero { transform: scale(0); }
.u074-badge.is-pop { animation: u074-pop 0.45s $spring; }

@keyframes u074-pop {
  0% { transform: scale(1); }
  55% { transform: scale(1.35); }
  100% { transform: scale(1); }
}

.u074-pan {
  display: flex;
  flex-direction: column;
  max-height: min(480px, calc(100vh - 120px));
  border-radius: var(--radius-xl);
  background: var(--bg-container);
  box-shadow: 0 0 0 1px var(--border-default), var(--shadow-lg);
  overflow: hidden;
  transform-origin: calc(100% - 28px) 0;
  animation: u074-pan-in 0.45s $spring;
}

@keyframes u074-pan-in {
  from { opacity: 0; transform: scale(0.92) translateY(-4px); }
}

.u074-ph {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 12px 10px 8px;
  border-bottom: 1px solid var(--border-subtle);
}

.u074-tab {
  height: 30px;
  padding: 0 11px;
  border: 0;
  border-radius: 9999px;
  background: none;
  color: var(--text-tertiary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
.u074-tab[aria-selected="true"] {
  background: var(--text-primary);
  color: var(--bg-container);
}
.u074-tab:focus-visible,
.u074-all:focus-visible,
.u074-sync:focus-visible,
.u074-row:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }

.u074-tab-count {
  margin-left: 4px;
  font-size: 11px;
  font-weight: 700;
  opacity: 0.8;
}

.u074-all {
  margin-left: auto;
  padding: 4px 6px;
  border: 0;
  background: none;
  color: var(--brand-500);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.u074-all:disabled { color: var(--text-tertiary); cursor: default; }

.u074-sync {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: none;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
.u074-sync:hover { background: var(--bg-hover); color: var(--text-primary); }
.u074-sync:disabled { cursor: default; opacity: 0.7; }
.u074-sync.is-loading .el-icon { animation: u074-spin 0.9s linear infinite; }
.u074-sync.is-warning { color: var(--status-warning); }

@keyframes u074-spin { to { transform: rotate(360deg); } }

.u074-list {
  flex: 1;
  min-height: 0;
  list-style: none;
  margin: 0;
  padding: 6px;
  overflow-y: auto;
  max-height: 400px;
}

.u074-it { display: block; }

.u074-row {
  display: flex;
  gap: 10px;
  width: 100%;
  padding: 10px;
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  text-align: left;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-out);
}
.u074-row:hover { background: var(--bg-hover); }

.u074-av {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--brand-500) 12%, var(--bg-fill));
  color: var(--brand-500);
}

.u074-tx {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
  font-size: 13px;
  line-height: 1.45;
  color: var(--text-secondary);
}
.u074-tx b {
  color: var(--text-primary);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.u074-desc {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.u074-tx small {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-tertiary);
}

.u074-dot {
  flex: none;
  width: 8px;
  height: 8px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--brand-500);
  transition: transform 0.35s $spring, opacity 0.25s var(--ease-out);
}
.u074-row.read .u074-dot { transform: scale(0); opacity: 0; }
.u074-row.read .u074-tx b { color: var(--text-tertiary); }

/* 详情二级视图（同一面板内，不弹全局对话框） */
.u074-detail {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px 16px;
  min-height: 0;
}

.u074-detail__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.u074-back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: 9999px;
  background: none;
  color: var(--brand-500);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-out);
}
.u074-back:hover { background: var(--bg-hover); }
.u074-back:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
.u074-back svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.u074-detail__bar small {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-tertiary);
}

.u074-detail__title {
  margin: 0;
  font-size: 15px;
  line-height: 1.4;
  color: var(--text-primary);
}

.u074-detail__body {
  max-height: 300px;
  overflow-y: auto;
  padding-right: 2px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.u074-detail__body:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

/* 首次加载骨架：与真实消息行同盒形（34px 头像 + 两行文本），底部不出现假空态 */
.u074-boot {
  display: grid;
  gap: 2px;
  padding: 4px 0;
}

.u074-skel {
  display: flex;
  gap: 10px;
  padding: 10px;
}

.u074-skel__av {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 50%;
}

.u074-skel__tx {
  flex: 1;
  min-width: 0;
  display: grid;
  align-content: center;
  gap: 8px;
  padding: 2px 0;
}

.u074-skel__av,
.u074-skel__line {
  background: linear-gradient(
    90deg,
    var(--bg-fill) 25%,
    var(--bg-hover) 37%,
    var(--bg-fill) 63%
  );
  background-size: 400% 100%;
  animation: u074-shimmer 1.4s ease-in-out infinite;
}

.u074-skel__line {
  height: 10px;
  border-radius: var(--radius-sm);
}
.u074-skel__line--sm { height: 8px; }

@keyframes u074-shimmer {
  from { background-position: 100% 50%; }
  to { background-position: 0 50%; }
}

/* 已有快照但同步失败：单行提示条，不挤占列表 */
.u074-alert {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 4px 2px;
  padding: 6px 8px;
  border: 1px solid var(--status-error-border);
  border-radius: var(--radius-md);
  background: var(--status-error-bg);
  color: var(--status-error-text);
  font-size: 12px;
  line-height: 1.4;
}

.u074-alert__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.u074-alert__retry {
  flex: none;
  padding: 2px 8px;
  border: 0;
  border-radius: 9999px;
  background: var(--bg-container);
  color: var(--status-error-text);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.u074-alert__retry:disabled { cursor: default; opacity: 0.7; }

/* 失败态：交给统一 ReErrorState（紧凑版），不手写错误文案 + 裸按钮 */
.u074-error { padding: 0; }

.u074-more {
  display: grid;
  padding: 4px 6px 8px;
}

.u074-more__btn {
  height: 30px;
  border: 1px dashed var(--border-default);
  border-radius: 9999px;
  background: none;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out);
}
.u074-more__btn:hover {
  border-color: var(--brand-500);
  background: var(--bg-hover);
  color: var(--brand-500);
}
.u074-more__btn:disabled { cursor: default; opacity: 0.7; }
.u074-more__btn:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}

.u074-empty {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 40px 16px;
  text-align: center;
  color: var(--text-tertiary);
  font-size: 12px;
}
.u074-empty b { color: var(--text-secondary); font-size: 13px; font-weight: 600; }

@media (prefers-reduced-motion: reduce) {
  .u074-bell,
  .u074-badge,
  .u074-row,
  .u074-dot,
  .u074-back,
  .u074-sync { transition: none; }
  .u074-bell.ring svg,
  .u074-badge.is-pop,
  .u074-pan,
  .u074-sync.is-loading .el-icon { animation: none; }
  .u074-skel__av,
  .u074-skel__line { animation: none; }
}
</style>

<!-- 非 scoped：el-popover 气泡被 Teleport 到 body，scoped 的 [data-v] 落不到它上面；
     用 popper-class="u074-pop" 限定作用域，不影响其它弹层。 -->
<style lang="scss">
.u074-pop.el-popover {
  max-width: calc(100vw - 24px);
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}
.u074-pop .u074-pan { max-width: 100%; }
.u074-pop::before {
  content: "";
  position: absolute;
  right: 26px;
  top: -5px;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: var(--bg-container);
  box-shadow: -1px -1px 0 0 var(--border-default);
  transform: rotate(45deg);
}
.u074-pop--floating::before {
  top: auto;
  bottom: -5px;
  box-shadow: 1px 1px 0 0 var(--border-default);
}
@media (prefers-reduced-motion: reduce) {
  .u074-pop .u074-pan { animation: none; }
}
</style>
