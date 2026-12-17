<template>
  <div class="user-container">
    <!-- Lucian UX/UI Prompt #054 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#054 -->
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
          :aria-expanded="menuOpen"
          :style="{ padding: `${Math.min(frameSpill(32), 8)}px ${frameSpill(32)}px` }"
          @keydown="handleTriggerKeydown"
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
            <span
              class="user-menu__copy"
              :class="{ 'is-copied': copyState === 'copied' }"
              role="button"
              tabindex="0"
              :aria-label="copyState === 'copied' ? '已复制个人信息' : '复制个人信息'"
              :aria-pressed="copyState === 'copied'"
              @pointerenter="(e: Event) => setHighlight('account', e)"
              @focus="(e: Event) => setHighlight('account', e)"
              @click.stop="handleCopyProfile"
              @keydown.enter.prevent.stop="handleCopyProfile"
              @keydown.space.prevent.stop="handleCopyProfile"
            >
              <span class="user-menu__copy-label user-menu__copy-label--idle">
                <el-icon :size="15"><CopyDocument /></el-icon>
                复制
              </span>
              <span class="user-menu__copy-label user-menu__copy-label--done" aria-hidden="true">
                <el-icon :size="15"><Check /></el-icon>
                已复制
              </span>
            </span>
            <svg class="user-menu__check" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M4 9.5l3.5 3.5L14 6" />
            </svg>
          </button>
        </div>

        <div v-if="showProfileExtensions" class="user-menu__sep" role="separator"></div>
        <template v-if="showProfileExtensions">
          <p class="user-menu__section">快捷入口</p>
          <div class="user-menu__list">
            <span class="user-menu__highlight" aria-hidden="true" :style="highlightStyle('extensions')"></span>
            <el-tooltip
              v-for="ext in profileExtensions"
              :key="ext.id"
              :content="ext.tip || ext.label"
              :disabled="!ext.tip"
              placement="left"
              :show-after="300"
            >
              <button
                type="button"
                class="user-menu__item"
                role="menuitem"
                :aria-label="ext.label"
                @pointerenter="setHighlight('extensions', $event)"
                @focus="setHighlight('extensions', $event)"
                @click="runProfileExtension(ext)"
              >
                <span v-if="ext.icon" class="user-menu__icon">
                  <el-icon :size="19"><component :is="ext.icon" /></el-icon>
                </span>
                <span class="user-menu__label">{{ ext.label }}</span>
                <span v-if="badgeText(ext) != null" class="user-menu__badge" :class="badgeClass(ext)">{{ badgeText(ext) }}</span>
              </button>
            </el-tooltip>
            <slot name="user-menu-extra"></slot>
          </div>
        </template>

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
import { message, hasRouter, getRouter, useProfileMenuExtensions, resolveProfileBadge, type ProfileMenuExtension, type ProfileVisibilityContext } from "@repo/core";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useSlots, watch, type Component } from "vue";
import { useI18n } from "vue-i18n";

import { User, Lock, RefreshRight, SwitchButton, CopyDocument, Check } from "@element-plus/icons-vue";
import {
  clearSessionStorage,
  resolveUserDisplayInfo,
  getAccessToken,
  clearAuthCacheKeepToken,
  copyText,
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

/** 个人入口快捷项：页面包安装时经 registerProfileMenuExtensions 登记，未登记时为空不渲染 */
const registeredProfileExtensions = useProfileMenuExtensions();
const slots = useSlots();
const hasUserMenuExtra = computed(() => Boolean(slots["user-menu-extra"]));

/** 权限可见性上下文：权限码取 userStore.perms 与 authStore.buttonList 并集，角色取 userStore.roles 与 authStore.roleList 并集 */
const visibilityContext = computed<ProfileVisibilityContext>(() => ({
  permissions: [...new Set([...(userStore.perms ?? []), ...(authStore.buttonList ?? [])])],
  roles: [...new Set([...(userStore.roles ?? []), ...(authStore.roleList ?? [])])],
  loggedIn: isLoggedIn.value,
}));

/** 按权限谓词过滤后的快捷项：谓词抛错时降级为隐藏，不冒泡到菜单渲染 */
const profileExtensions = computed(() =>
  registeredProfileExtensions.value.filter((ext) => {
    if (!ext.visible) return true;
    try {
      return ext.visible(visibilityContext.value) !== false;
    } catch {
      return false;
    }
  }),
);

/** 角标求值并归一化显示值：空值不渲染，数字 0 显示为 0（仍是有效计数） */
function badgeText(ext: ProfileMenuExtension): string | number | null {
  return resolveProfileBadge(ext.badge);
}

/** 角标语义类名：neutral 灰底 / urgent 紧急 / warning 提醒 / ok 正常 */
function badgeClass(ext: ProfileMenuExtension): string {
  return `user-menu__badge--${ext.badgeTone ?? "neutral"}`;
}

/** 账户菜单显隐（点击打开，与设计稿的账户菜单一致） */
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

// 快捷段仅登录态展示（与操作区同一登录门槛）；扩展槽位同样只在登录态露出
const showProfileExtensions = computed(
  () => isLoggedIn.value && (profileExtensions.value.length > 0 || hasUserMenuExtra.value),
);

/** 账户行是否可进入个人中心（未登录或个人中心被关闭时只展示当前账号） */
const canOpenProfile = computed(() => isLoggedIn.value && Boolean(toolbarConfig.value.userMenu.personalCenter));

/** 复制个人信息：idle → copied 两态，1.6s 后回到 idle（借 #054 的 Follow→Following 双标签切换） */
type CopyState = "idle" | "copied";
const copyState = ref<CopyState>("idle");
let copyTimer: ReturnType<typeof setTimeout> | undefined;

/** 当前可复制的个人信息文本：只含展示字段，空字段不输出，不带 userId/令牌等内部标识 */
const profileCopyText = computed(() => {
  const d = display.value;
  const lines: string[] = [];
  const nickname = String(d.nickname || "").trim();
  const username = String(d.username || userStore.username || "").trim();
  const phone = String(d.phone || "").trim();
  const email = String(d.email || "").trim();
  if (nickname) lines.push(`昵称：${nickname}`);
  if (username && username !== nickname) lines.push(`账号：${username}`);
  if (phone) lines.push(`手机：${phone}`);
  if (email) lines.push(`邮箱：${email}`);
  return lines.join("\n");
});

async function handleCopyProfile(): Promise<void> {
  const text = profileCopyText.value;
  if (!text) {
    message.warning("暂无可复制的个人信息");
    return;
  }
  const ok = await copyText(text).catch(() => false);
  if (!ok) {
    message.error("复制失败，请手动选择复制");
    return;
  }
  copyState.value = "copied";
  message.success("已复制个人信息");
  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copyState.value = "idle";
    copyTimer = undefined;
  }, 1600);
}

/** 鼠标/焦点所在行的滑动高亮；账户/快捷入口/操作三列表各自维护一条高亮条 */
type MenuHighlight = { top: number; height: number } | null;
const highlights = reactive<{ account: MenuHighlight; extensions: MenuHighlight; actions: MenuHighlight }>({
  account: null,
  extensions: null,
  actions: null,
});

/**
 * 记录当前行位置，驱动列表内的滑动高亮条。
 *
 * <p>用 offsetTop 而不是 getBoundingClientRect：高亮条绝对定位在列表内，
 * 行相对列表的偏移不受浮层滚动/缩放影响。</p>
 */
function setHighlight(section: "account" | "extensions" | "actions", event: Event): void {
  const item = event.currentTarget as HTMLElement | null;
  if (!item) return;
  // 三个列表各自只有一条高亮：进入一个列表时清掉其余两个，避免两条同时亮。
  if (section === "account") {
    highlights.actions = null;
    highlights.extensions = null;
  } else if (section === "actions") {
    highlights.account = null;
    highlights.extensions = null;
  } else {
    highlights.account = null;
    highlights.actions = null;
  }
  highlights[section] = { top: item.offsetTop, height: item.offsetHeight };
}

function clearHighlights(): void {
  highlights.account = null;
  highlights.extensions = null;
  highlights.actions = null;
}

function highlightStyle(section: "account" | "extensions" | "actions"): Record<string, string> {
  const current = highlights[section];
  return {
    transform: `translateY(${current?.top ?? 0}px)`,
    height: `${current?.height ?? 0}px`,
    opacity: current ? "1" : "0",
  };
}

/**
 * 账户菜单键盘漫游：上下键在可见菜单行间移动，Home/End 跳首尾，Esc 收起并把焦点还给头像钮。
 *
 * <p>只取各分组列表的直接子行（跳过行内的复制按钮等嵌套可聚焦元素），
 * 避免一次 ArrowDown 停在同一个账户行内部。行可见性用 <b>textContent 非空 + 有尺寸</b> 判断，
 * 不用 offsetParent：浮层 teleport + fixed 定位下 offsetParent 语义不稳定。</p>
 */
function menuRows(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(".user-menu__list > *")).filter((el) => {
    if (!el.matches('button, [role="menuitem"], [role="menuitemradio"], [tabindex="0"]')) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

async function closeMenuAndRefocus(): Promise<void> {
  menuOpen.value = false;
  await nextTick();
  document.querySelector<HTMLElement>(".user-avatar-ring")?.focus();
}

/** 菜单打开期间的 document 级键位处理（不依赖焦点是否已在浮层内） */
function handleMenuKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
  const root = document.querySelector<HTMLElement>(".user-menu");
  if (!root) return;
  if (event.key === "Escape") {
    event.preventDefault();
    void closeMenuAndRefocus();
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const items = menuRows(root);
  if (!items.length) return;
  event.preventDefault();
  const idx = items.indexOf(document.activeElement as HTMLElement);
  let next: HTMLElement | undefined;
  if (event.key === "ArrowDown") next = items[idx < 0 ? 0 : (idx + 1) % items.length];
  else if (event.key === "ArrowUp") next = items[idx <= 0 ? items.length - 1 : idx - 1];
  else if (event.key === "Home") next = items[0];
  else next = items[items.length - 1];
  next?.focus();
}

/** 头像钮上的键位：ArrowDown 打开菜单，Esc 关闭（焦点在菜单外时也能收） */
function handleTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === "ArrowDown" && !menuOpen.value) {
    event.preventDefault();
    menuOpen.value = true;
  } else if (event.key === "Escape" && menuOpen.value) {
    event.preventDefault();
    void closeMenuAndRefocus();
  }
}

/**
 * 菜单打开后把焦点落到第一行，便于键盘直接漫游。
 *
 * <p>el-popover 内容首次展开是异步的（过渡 + teleport），nextTick 时元素可能还没进 DOM，
 * 这里在 ~600ms 内轮询，拿到第一行即聚焦。</p>
 */
async function focusFirstMenuItem(): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const root = document.querySelector<HTMLElement>(".user-menu");
    const first = root ? menuRows(root)[0] : null;
    if (first) {
      first.focus();
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** 打开期间在 document 捕获阶段监听键位；关闭即摘除，避免影响页面其它快捷键 */
watch(menuOpen, (open: boolean) => {
  if (open) {
    document.addEventListener("keydown", handleMenuKeydown, true);
    void focusFirstMenuItem();
  } else {
    document.removeEventListener("keydown", handleMenuKeydown, true);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener("keydown", handleMenuKeydown, true);
});

// 登录后的全局入口：拉一次饰品目录与我佩戴（开关关闭时内部直接早退，不发请求）
onMounted(() => {
  void syncOrnaments();
});

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer);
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

/** 快捷入口行：收起菜单后按登记的 target 跳转（页签型带 tab 参数打开个人中心） */
function runProfileExtension(ext: ProfileMenuExtension): void {
  menuOpen.value = false;
  const target = ext.target;
  if (target.type === "tab") {
    void router.push({
      path: getConfig().route.personagePath || "/personage",
      query: { tab: target.tabId, ...(target.query ?? {}) },
    });
  } else {
    void router.push({ path: target.path, query: target.query ?? {} });
  }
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

.user-menu__badge {
  flex: none;
  margin-left: auto;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.4;
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &--urgent {
    background: var(--status-error-bg);
    color: var(--status-error-text);
  }

  &--warning {
    background: var(--sev-p2-bg);
    color: var(--sev-p2-text);
  }

  &--ok {
    background: var(--sev-p3-bg);
    color: var(--sev-p3-text);
  }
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

/* 复制个人信息：借 #054 的 Follow→Following 双标签切换，成功后短时回到「复制」 */
.user-menu__copy {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  min-width: 64px;
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-primary);
  font-size: 12.5px;
  font-weight: 650;
  line-height: 1;
  cursor: pointer;
  overflow: hidden;
  transition:
    background-color 0.3s var(--ease-out),
    color 0.3s var(--ease-out),
    transform 0.3s var(--ease-spring);

  &:active {
    transform: scale(0.94);
  }

  &:focus-visible {
    outline: 2px solid var(--brand-500);
    outline-offset: 2px;
  }

  &.is-copied {
    background: var(--status-success);
    color: var(--text-inverse);
  }
}

.user-menu__copy-label {
  position: absolute;
  inset: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition:
    transform 0.35s var(--ease-out),
    opacity 0.25s var(--ease-out);
}

.user-menu__copy-label--done {
  transform: translateY(110%);
  opacity: 0;
}

.user-menu__copy.is-copied .user-menu__copy-label--idle {
  transform: translateY(-110%);
  opacity: 0;
}

.user-menu__copy.is-copied .user-menu__copy-label--done {
  transform: none;
  opacity: 1;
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
  .user-menu__item,
  .user-menu__copy,
  .user-menu__copy-label {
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
