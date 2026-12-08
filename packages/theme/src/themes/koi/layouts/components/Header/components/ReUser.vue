<template>
  <div class="user-container">
    <el-popover
      v-model:visible="menuOpen"
      placement="bottom-end"
      :width="288"
      trigger="click"
      :show-arrow="false"
      :offset="8"
      popper-class="koi-user-popover"
      role="menu"
      @hide="clearHighlights"
    >
      <template #reference>
        <button
          type="button"
          class="user-avatar-ring"
          :aria-label="`${userName} 账户菜单`"
          :style="{ padding: `${Math.min(frameSpill(32), 8)}px ${frameSpill(32)}px` }"
        >
          <span class="user-avatar-frame" :style="{ top: Math.min(3, Math.max(0, frameSpill(32) - 8)) + 'px' }">
            <span v-if="avatarFrameVisible" class="user-avatar-frame-layer" :style="avatarFrameStyle(32)"></span>
            <span v-else class="koi-avatar-default-frame" :style="defaultAvatarFrame(32)"></span>
            <!-- alt：el-image 内部渲染 <img> 但不自带 alt，缺了会命中 axe image-alt -->
            <el-image class="user-avatar" fit="cover" :src="avatar" :alt="userName"></el-image>
            <OrnamentBadge :size="12" />
          </span>
        </button>
      </template>

      <div class="user-menu" role="menu" aria-label="账户菜单" @pointerleave="clearHighlights">
        <p class="user-menu__section">账户</p>
        <div class="user-menu__list">
          <span class="user-menu__highlight" aria-hidden="true" :style="highlightStyle('account')"></span>
          <button
            type="button"
            class="user-menu__item user-menu__item--account"
            :class="{ 'is-static': !canOpenProfile }"
            role="menuitemradio"
            aria-checked="true"
            :aria-disabled="!canOpenProfile || undefined"
            @pointerenter="setHighlight('account', $event)"
            @focus="setHighlight('account', $event)"
            @click="openProfile"
          >
            <span class="user-menu__avatar" :style="{ padding: frameSpill(36) + 'px' }">
              <span v-if="avatarFrameVisible" class="user-avatar-card-layer" :style="avatarFrameStyle(36)"></span>
              <span v-else class="koi-avatar-default-frame" :style="defaultAvatarFrame(36)"></span>
              <el-image class="user-avatar-card" fit="cover" :src="avatar" :alt="userName"></el-image>
              <OrnamentBadge :size="14" />
            </span>
            <span class="user-menu__text">
              <b class="user-name" :style="nameplateStyle()">{{ userName }}</b>
              <small>{{ userPhone || "当前账号" }}</small>
            </span>
            <svg class="user-menu__check" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M4 9.5l3.5 3.5L14 6" />
            </svg>
          </button>
        </div>

        <div class="user-menu__sep" role="separator"></div>
        <p class="user-menu__section">操作</p>
        <div class="user-menu__list">
          <span class="user-menu__highlight" aria-hidden="true" :style="highlightStyle('actions')"></span>
          <button
            v-for="action in actions"
            :key="action.command"
            type="button"
            class="user-menu__item"
            :class="{ 'user-menu__item--danger': action.danger }"
            :disabled="action.disabled"
            role="menuitem"
            @pointerenter="setHighlight('actions', $event)"
            @focus="setHighlight('actions', $event)"
            @click="runAction(action.command)"
          >
            <span class="user-menu__icon">
              <el-icon :size="19"><component :is="action.icon" /></el-icon>
            </span>
            <span class="user-menu__label">{{ action.label }}</span>
          </button>
        </div>
      </div>
    </el-popover>
  </div>
</template>

<script setup lang="ts">
import { message, hasRouter, getRouter } from "@repo/core";
import { computed, onMounted, reactive, ref, type Component } from "vue";
import { useI18n } from "vue-i18n";

import { User, Lock, RefreshRight, SwitchButton } from "@element-plus/icons-vue";
import {
  clearSessionStorage,
  resolveUserDisplayInfo,
  getAccessToken,
  clearAuthCacheKeepToken,
} from "@repo/utils";
import { resetRouter, registerDynamicRoutes } from "@repo/pinia";
import { LOGIN_URL, getConfig } from "@repo/config";
import { defaultAvatarUrl } from "@repo/assets";
import { useRouter } from "vue-router";
import useAuthStore from "@repo/pinia/modules/auth";
import useUserStore from "@repo/pinia/modules/user";
import useTabsStore from "@repo/pinia/modules/tabs";
import useKeepAliveStore from "@repo/pinia/modules/keepAlive";
import KoiLockScreen from "../../LockScreen/index.vue";
import { useWornAvatarFrame } from "@repo/theme/koi/components/useWornAvatarFrame";
import OrnamentBadge from "@repo/theme/koi/components/ornaments/OrnamentBadge.vue";
import { nameplateStyle, syncOrnaments } from "@repo/theme/koi/components/ornaments/store";

const lockScreenRef = ref<InstanceType<typeof KoiLockScreen> | null>(null);
const { t } = useI18n();

const toolbarConfig = computed(() => getConfig().other.toolbar);

/** 头像菜单显隐（点击打开，与设计稿的账户菜单一致） */
const menuOpen = ref(false);

const authStore = useAuthStore();
const userStore = useUserStore();
const tabsStore = useTabsStore();
const keepAliveStore = useKeepAliveStore();
const router = useRouter();

// 用户展示信息：复用 @repo/utils.resolveUserDisplayInfo 统一多数据源合并
const display = computed(() =>
  resolveUserDisplayInfo({
    authLoginUser: authStore.loginUser as Record<string, unknown>,
    userStoreInfo: userStore.userInfo as Record<string, unknown>,
  }),
);

// 用户姓名：优先登录态昵称，其次账号，最后框架 storage 用户信息
const userName = computed(() => {
  const d = display.value;
  return d.username || userStore.nickname || userStore.username || "未知用户";
});
// 手机号码：复用 display.phone
const userPhone = computed(() => display.value.phone);
// 用户头像：登录态头像优先，其次 storage，最后默认占位
const avatar = computed(
  () =>
    authStore.loginUser?.avatar ||
    display.value.avatar ||
    defaultAvatarUrl,
);
// 头像框：开关 + 显示位 + 帧内容三重判断，与侧栏布局 / 个人中心共用同一实现
const {
  visible: avatarFrameVisible,
  layerStyle: avatarFrameStyle,
  spillPx: frameSpill,
  defaultStyle: defaultAvatarFrame,
} = useWornAvatarFrame();
// 是否已登录：accessToken 存在即视为登录态（应对 token 过期但路由未拦截的边界场景）
const isLoggedIn = computed(() => Boolean(userStore.accessToken || userStore.token || getAccessToken()));

/** 账户行是否可进入个人中心（未登录或个人中心被关闭时只展示当前账号） */
const canOpenProfile = computed(() => isLoggedIn.value && Boolean(toolbarConfig.value.userMenu.personalCenter));

/** 鼠标/焦点所在行的滑动高亮；两个列表各自维护一条高亮条 */
type MenuHighlight = { top: number; height: number } | null;
const highlights = reactive<{ account: MenuHighlight; actions: MenuHighlight }>({
  account: null,
  actions: null,
});

/**
 * 记录当前行位置，驱动列表内的滑动高亮条。
 *
 * <p>用 offsetTop 而不是 getBoundingClientRect：高亮条绝对定位在列表内，
 * 行相对列表的偏移不受浮层滚动/缩放影响。</p>
 */
function setHighlight(section: "account" | "actions", event: Event): void {
  const item = event.currentTarget as HTMLElement | null;
  if (!item) return;
  // 两个列表各自只有一条高亮：进入一个列表时清掉另一个，避免两条同时亮。
  if (section === "account") highlights.actions = null;
  else highlights.account = null;
  highlights[section] = { top: item.offsetTop, height: item.offsetHeight };
}

function clearHighlights(): void {
  highlights.account = null;
  highlights.actions = null;
}

function highlightStyle(section: "account" | "actions"): Record<string, string> {
  const current = highlights[section];
  return {
    transform: `translateY(${current?.top ?? 0}px)`,
    height: `${current?.height ?? 0}px`,
    opacity: current ? "1" : "0",
  };
}

// 登录后的全局入口：拉一次饰品目录与我佩戴（开关关闭时内部直接早退，不发请求）
onMounted(() => {
  void syncOrnaments();
});

/** 退出登录 */
const handleLayout = async () => {
  // 先通知后端吊销令牌，再清理本地状态，否则旧令牌在服务端仍然可用
  await userStore.logOut();
  // 清除 sessionStorage
  clearSessionStorage();
  // 清除 tabs 数据
  tabsStore.$reset();
  // 清除 keepAlive 缓存
  keepAliveStore.$reset();
  // 清除 auth store 数据[重置为初始状态]
  authStore.$reset();
  // 退出登录，必须使用replace把页面缓存刷掉。
  // 应用侧登录页路由（与框架守卫的 `config.route.loginPath` 对齐）
  const loginUrl = getConfig().route?.loginPath || LOGIN_URL;
  // 应用运行在 hash 模式（#/login）：直接在 pathname 上 replace（如 /login）会
  // 丢掉 hash，SPA 只能落回首页、到不了登录页。优先走已注入的 vue-router，由它
  // 按 hash 格式拼装目标（/login -> /#/login）；无 router（React/未挂载）时才退
  // 化为整页 replace，拼上 base 保证子路径部署时不跳出应用（见 httpCrypto.ts gotoLogin）。
  const gotoLogin = (): void => {
    if (hasRouter()) {
      const router = getRouter();
      // 已在登录页时跳过重复导航（幂等），避免 NavigationDuplicated 与死循环
      if (router.currentRoute.value.path !== loginUrl) {
        void router.replace(loginUrl).catch(() => {
          /* 重复/取消导航，忽略即可 */
        });
      }
      return;
    }
    const base = import.meta.env.BASE_URL || "/";
    window.location.replace(base + loginUrl.replace(/^\//, ""));
  };
  gotoLogin();
};

/** 清除缓存中（防重复点击） */
const clearingCache = ref(false);

/**
 * 清除本地缓存并重新拉取菜单 / 用户信息覆盖缓存（原地生效，不刷新页面）
 *
 * 流程：
 *   1. clearAuthCacheKeepToken 清菜单 / 布局 / 用户信息缓存，但保留 token（无需重新登录）；
 *   2. resetRouter 先用旧菜单表移除已注册的动态路由（否则新菜单重名会被跳过、无法真正生效）；
 *   3. 重新查询菜单、当前用户信息：写入 store 并覆盖 storage 缓存（cache-aside 回写）；
 *   4. registerDynamicRoutes 把新菜单原地注册回 layout，侧边栏 / 权限 / 面包屑即时生效；
 *   5. 若当前页面已不在新菜单中，回首页，避免停留在已移除的路由上。
 */
const handleClearCache = async () => {
  if (clearingCache.value) return;
  clearingCache.value = true;
  try {
    // ① 删除缓存（保留 token）
    clearAuthCacheKeepToken();
    // ② 用旧菜单移除动态路由（必须在重新拉取菜单之前）
    resetRouter();
    // ③ 重新拉取菜单 / 用户信息并覆盖缓存
    await authStore.listRouters();
    await authStore.getLoginUserInfo(true);
    // ④ 原地重建动态路由
    registerDynamicRoutes(router, authStore.menuList, "layout");
    // ⑤ 当前路由已被移除时回首页
    const current = router.currentRoute.value;
    if (current.name && !router.hasRoute(current.name)) {
      await router.replace(getConfig().route.homePath || "/home");
    }
    message.success("缓存已清理，菜单已刷新");
  } catch (e) {
    message.error((e as Error)?.message ?? "缓存清理失败，请重试");
  } finally {
    clearingCache.value = false;
  }
};

/** 账户菜单操作项（按配置与登录态生成，图标与设计稿的操作区一致） */
type UserMenuAction = {
  command: "koiMine" | "lock" | "clearCache" | "logout";
  label: string;
  icon: Component;
  danger?: boolean;
  disabled?: boolean;
};

const actions = computed<UserMenuAction[]>(() => {
  const list: UserMenuAction[] = [];
  if (isLoggedIn.value && toolbarConfig.value.userMenu.personalCenter) {
    list.push({ command: "koiMine", label: t("header.personalCenter"), icon: User });
  }
  if (isLoggedIn.value && toolbarConfig.value.userMenu.lock) {
    list.push({ command: "lock", label: "锁屏", icon: Lock });
  }
  if (isLoggedIn.value) {
    list.push({ command: "clearCache", label: "清除缓存", icon: RefreshRight, disabled: clearingCache.value });
  }
  list.push({ command: "logout", label: t("header.logout"), icon: SwitchButton, danger: true });
  return list;
});

/** 当前账号行：进入个人中心并收起菜单 */
function openProfile(): void {
  if (!canOpenProfile.value) return;
  menuOpen.value = false;
  handleCommand("koiMine");
}

/** 操作行：先收起菜单，再执行原有命令 */
async function runAction(command: UserMenuAction["command"]): Promise<void> {
  if (command === "clearCache") {
    await handleClearCache();
    menuOpen.value = false;
    return;
  }
  menuOpen.value = false;
  handleCommand(command);
}

// 下拉折叠
const handleCommand = (command: string | number) => {
  switch (command) {
    case "koiMine":
      router.push(getConfig().route.personagePath || "/personage");
      break;
    case "lock":
      window.dispatchEvent(new CustomEvent("lock:screen"));
      break;
    case "logout":
      handleLayout();
      break;
  }
};
</script>

<style lang="scss" scoped>
// 用户容器
.user-container {
  margin-left: 6px;
  position: relative;
  display: flex;
  align-items: center;
}

// 头像环形边框占位（预留后续边框样式能力）
// 水平预留完整破框空间；垂直留白最多 8px，防止透明画布撑高固定高度的顶栏
.user-avatar-ring {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 9999px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  transition:
    border-color 0.3s var(--ease-out),
    box-shadow 0.3s var(--ease-out);

  &:hover {
    border-color: var(--border-default);
  }

  &:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }
}

// 用户头像
.user-avatar {
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  cursor: pointer;
  flex-shrink: 0;
  transition: transform 0.3s var(--ease-out);

  &:hover {
    transform: scale(1.05);
  }
}

.user-avatar-frame {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.user-avatar-frame-layer {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  background-size: 100% 100%;
  background-repeat: no-repeat;
  background-position: center;
  pointer-events: none;
}

// 卡片内头像
.user-avatar-card {
  width: 36px;
  height: 36px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.user-avatar-card-layer {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  background-size: 100% 100%;
  background-repeat: no-repeat;
  background-position: center;
  pointer-events: none;
}

// ===== 账户菜单（点击头像弹出） =====
.user-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--text-primary);
}

.user-menu__section {
  margin: 6px 10px;
  font-size: 11.5px;
  font-weight: 750;
  letter-spacing: 0.06em;
  line-height: 1.4;
  color: var(--text-tertiary);
}

.user-menu__list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* 跟随指针/焦点的滑动高亮条：位置由行 offsetTop 计算，切换时不整块重绘 */
.user-menu__highlight {
  position: absolute;
  inset: 0 0 auto;
  height: 0;
  border-radius: var(--radius-lg);
  background: var(--bg-fill);
  opacity: 0;
  pointer-events: none;
  transition:
    transform 0.3s var(--ease-spring),
    height 0.3s var(--ease-spring),
    opacity 0.2s var(--ease-out);
}

.user-menu__item {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 52px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14.5px;
  font-weight: 630;
  line-height: 1.2;
  text-align: left;
  cursor: pointer;
  transition: color 0.2s var(--ease-out);

  &:focus-visible {
    outline: 2px solid var(--brand-500);
    outline-offset: -2px;
  }

  &:disabled {
    color: var(--text-tertiary);
    cursor: not-allowed;

    .user-menu__icon {
      color: var(--text-tertiary);
    }
  }
}

.user-menu__item--account {
  height: 56px;

  &.is-static {
    cursor: default;
  }
}

.user-menu__item--danger {
  color: var(--status-error);

  .user-menu__icon {
    color: var(--status-error);
  }
}

.user-menu__icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  color: var(--text-secondary);
}

.user-menu__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-menu__text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;

  b {
    overflow: hidden;
    color: var(--text-primary);
    font-size: 14.5px;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  small {
    overflow: hidden;
    color: var(--text-tertiary);
    font-size: 12px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.user-menu__check {
  width: 18px;
  height: 18px;
  flex: none;
  fill: none;
  stroke: var(--brand-500);
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.user-menu__avatar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.user-menu__sep {
  height: 1px;
  margin: 6px 10px;
  background: var(--border-subtle);
}

@media (prefers-reduced-motion: reduce) {
  .user-avatar,
  .user-menu__highlight,
  .user-menu__item {
    transition: none;
  }
}
</style>

<!-- 浮层外壳 teleport 到 body，样式不能挂在 scoped 块里 -->
<style lang="scss">
.koi-user-popover.el-popover.el-popper {
  padding: 8px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-xl);
  background: var(--bg-container);
  box-shadow: var(--shadow-overlay);
  color: var(--text-primary);
}
</style>
