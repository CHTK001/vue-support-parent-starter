<template>
  <!-- 分栏布局 -->
  <el-container class="layout-container">
    <div
      class="layout-column"
      :class="{ 'is-collapse': isFirstColumnCollapse }"
      :style="{ width: isFirstColumnCollapse ? '64px' : '80px' }"
    >
      <el-scrollbar class="column-scrollbar">
        <el-tooltip
          v-for="item in topLevelMenus"
          :key="item.path"
          :content="getMenuLanguage(item.meta?.title)"
          :show-after="isFirstColumnCollapse ? 0 : 1500"
          placement="right"
        >
          <div
            class="left-column koi-nav-item"
            :class="{
              'is-active': activeTopPath === String(item.path)
            }"
            @click="handleTopMenuClick(item)"
          >
            <ReIcon :name="item.meta?.icon || menuDefaultIcon" size="18"></ReIcon>
            <span v-if="!isFirstColumnCollapse" class="title line-clamp-2">{{ getMenuLanguage(item.meta?.title) }}</span>
          </div>
        </el-tooltip>
      </el-scrollbar>
      <div class="column-footer-dock">
        <div class="column-footer-btn column-switch-btn" @click="toggleFirstColumn">
          <ReIcon name="koi-arrow-left-right" size="20"></ReIcon>
        </div>
        <!-- 系统配置入口（图标栏按钮坞，纯图标模式） -->
        <NavSettingEntry compact />
        <el-popover
          ref="columnUserPopoverRef"
          placement="right-start"
          :width="240"
          :trigger="['hover', 'click']"
          :show-arrow="false"
          :offset="8"
          popper-class="layout-column-user-popover"
          popper-style="border-radius: var(--radius-md); box-shadow: var(--shadow-lg);"
          @show="columnUserPopoverOpen = true"
          @hide="columnUserPopoverOpen = false"
        >
          <template #reference>
            <button
              type="button"
              class="column-footer-btn column-user-trigger"
              :aria-label="$t('header.userMenu')"
              :aria-expanded="columnUserPopoverOpen"
            >
              <!-- <el-image
                class="column-user-avatar"
                fit="cover"
                :src="authStore.loginUser?.avatar || 'https://pic4.zhimg.com/v2-702a23ebb518199355099df77a3cfe07_b.webp'"
              /> -->
              <!-- alt：el-image 内部渲染 <img> 但不自带 alt，缺了会命中 axe image-alt -->
              <el-image class="column-user-avatar" fit="cover" :src="avatar" :alt="userName"></el-image>
              <div v-if="avatarFrameVisible" class="user-avatar-frame-layer" :style="avatarFrameStyle(36)"></div>
              <span v-else class="koi-avatar-default-frame" :style="defaultAvatarFrame(36)"></span>
              <OrnamentBadge :size="12" />
            </button>
          </template>
          <div class="user-card-content">
            <div class="user-card-header">
              <!-- <el-image
                class="w-36px h-36px rounded-full select-none"
                :src="authStore.loginUser?.avatar || 'https://pic4.zhimg.com/v2-702a23ebb518199355099df77a3cfe07_b.webp'"
              /> -->
              <div class="user-card-avatar-wrap" :style="{ padding: frameSpill(36) + 'px' }">
                <el-image class="w-36px h-36px rounded-full select-none" :src="avatar" :alt="userName"></el-image>
                <div v-if="avatarFrameVisible" class="user-avatar-card-layer" :style="avatarFrameStyle(36)"></div>
                <span v-else class="koi-avatar-default-frame" :style="defaultAvatarFrame(36)"></span>
                <OrnamentBadge :size="14" />
              </div>
              <div class="user-info">
                <!-- <div class="user-name">{{ authStore.loginUser?.userName || "无名" }}</div>
                <div class="user-phone">{{ authStore.loginUser?.phone || "暂无电话" }}</div> -->
                <div class="user-name" :style="nameplateStyle()">{{ userName || "无名" }}</div>
                <div class="user-phone">{{ userPhone || "暂无电话" }}</div>
              </div>
            </div>
            <div class="user-card-menu">
              <!-- v-if="authStore.buttonList.includes('system:personage:list') || authStore.buttonList.includes('*')" -->
              <button
                v-if="isLoggedIn && toolbarConfig.userMenu.personalCenter"
                type="button"
                class="user-menu-item"
                @click="handleCommand('koiMine')"
              >
                <el-icon :size="15"><User /></el-icon>
                <span>{{ $t("header.personalCenter") }}</span>
              </button>
              <button
                v-if="!headerVisible"
                type="button"
                class="user-menu-item column-theme-entry"
                @click="handleCommand('themeConfig')"
              >
                <el-icon :size="15"><Setting /></el-icon>
                <span>{{ $t("themeConfig.title") }}</span>
              </button>
              <button
                v-if="isLoggedIn && toolbarConfig.userMenu.lock"
                type="button"
                class="user-menu-item"
                @click="handleCommand('lock')"
              >
                <el-icon :size="15"><Lock /></el-icon>
                <span>锁屏</span>
              </button>
            </div>
            <div class="user-card-footer">
              <el-button icon="SwitchButton" plain @click="handleCommand('logout')">
                {{ $t("header.logout") }}
              </el-button>
            </div>
          </div>
        </el-popover>
      </div>
    </div>
    <el-aside
      class="layout-aside layout-columns-second-aside transition-all"
      :style="{ width: !globalStore.isCollapse ? globalStore.menuWidth + 'px' : settings.columnMenuCollapseWidth }"
      v-if="currentSubMenuTree.length > 0"
    >
      <Logo :isCollapse="globalStore.isCollapse" :layout="globalStore.layout"></Logo>
      <div class="layout-columns-second-menu-scroller">
        <div class="layout-columns-second-menu-pad">
          <el-menu
            :default-active="activeMenu"
            :collapse="globalStore.isCollapse"
            :collapse-transition="false"
            :uniqueOpened="globalStore.uniqueOpened"
            :router="false"
            :class="menuAnimate"
          >
            <ReColumnSubMenu :menuList="currentSubMenuTree"></ReColumnSubMenu>
          </el-menu>
        </div>
      </div>
    </el-aside>
    <el-container>
      <el-header v-if="headerVisible" class="layout-header">
        <Header></Header>
      </el-header>
      <!-- 路由页面 -->
      <Main></Main>
    </el-container>
  </el-container>
</template>

<script setup lang="ts">
import settings from "@repo/theme/koi/settings.ts";
import Logo from "@repo/theme/koi/layouts/components/Logo/index.vue";
import Header from "@repo/theme/koi/layouts/components/Header/index.vue";
import ReColumnSubMenu from "@repo/theme/koi/layouts/components/Menu/ReColumnSubMenu.vue";
import NavSettingEntry from "@repo/theme/koi/layouts/components/Menu/NavSettingEntry.vue";
import { useWornAvatarFrame } from "@repo/theme/koi/components/useWornAvatarFrame";
import OrnamentBadge from "@repo/theme/koi/components/ornaments/OrnamentBadge.vue";
import { nameplateStyle, syncOrnaments } from "@repo/theme/koi/components/ornaments/store";
import Main from "@repo/theme/koi/layouts/components/Main/index.vue";
import { ref, computed, watch, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import useAuthStore from "@repo/pinia/modules/auth";
import { getMenuLanguage } from "@repo/languages";
import useGlobalStore from "@repo/pinia/modules/global";
import { HOME_URL, LOGIN_URL, getConfig, resolveMenuDefaultIcon } from "@repo/config";
import { defaultAvatarUrl } from "@repo/assets";
import { msgError, hasRouter, getRouter } from "@repo/core";
import { clearSessionStorage, getUserInfo, mittBus } from "@repo/utils";
import useUserStore from "@repo/pinia/modules/user";
import useTabsStore from "@repo/pinia/modules/tabs";
import useKeepAliveStore from "@repo/pinia/modules/keepAlive";
import { Lock, Setting, User } from "@element-plus/icons-vue";

const route = useRoute();
const router = useRouter();
const toolbarConfig = computed(() => getConfig().other.toolbar);
const authStore = useAuthStore();
const globalStore = useGlobalStore();
const userStore = useUserStore();
const tabsStore = useTabsStore();
const keepAliveStore = useKeepAliveStore();
const columnUserPopoverRef = ref<{ hide: () => void } | null>(null);
const columnUserPopoverOpen = ref(false);
const headerVisible = computed(() => globalStore.columnsHeaderShown ?? globalStore.isHeaderShown);

// 动态绑定左侧菜单animate动画（路由动画关闭时菜单动画同步关闭）
const menuAnimate = computed(() => (!globalStore.transition || globalStore.transition === "none" ? "" : settings.menuAnimate));
const isFirstColumnCollapse = computed(() => globalStore.isColumnFirstCollapse);

// 获取所有顶级菜单[第一层级]
// 缺省菜单图标：菜单未配置 meta.icon 时兜底，避免图标位空白
const menuDefaultIcon = resolveMenuDefaultIcon();

const topLevelMenus = computed(() => authStore.showMenuList.filter((item: any) => item.meta?.isVisible == "1"));

// 当前激活的顶级菜单 path（按 path 标识：静态菜单没有 meta.menuId，按 menuId 比较会全量误命中）
const activeTopPath = ref<string | undefined>();
// 当前显示的子菜单树[包含所有层级]
const currentSubMenuTree = ref<any[]>([]);
// 当前激活的子菜单路径
const activeMenu = computed(() => (route.meta?.activeMenu ? route.meta?.activeMenu : route.path) as string);

/** 递归检查菜单项是否匹配 */
const containsActiveMenu = (menu: any, activeMenu: string): boolean => {
  // 检查当前菜单是否匹配
  if (menu.path == String(activeMenu)) {
    return true;
  }

  // 递归检查子菜单
  if (menu.children && menu.children.length > 0) {
    for (const child of menu.children) {
      if (containsActiveMenu(child, activeMenu)) {
        return true;
      }
    }
  }
  return false;
};

/**
 * @description 查找最顶级菜单对象
 * @param routes 菜单递归数据
 * @param activeMenu 选中路由 或 menuId
 */
const findMenuByActiveMenu = (routes: any[], activeMenu: any) => {
  // 遍历所有顶级菜单
  for (const route of routes) {
    // 检查当前顶级菜单是否匹配
    if (route.path == String(activeMenu)) {
      return route;
    }

    // 检查子菜单是否包含匹配项
    if (route.children && route.children.length > 0) {
      if (containsActiveMenu(route, activeMenu)) {
        return route;
      }
    }
  }

  return null; // 未找到匹配项
};

/**
 * @description 根据 menuId 查找顶级父菜单（排除自身）
 * @param routes 菜单数据[无限层级结构]
 * @param menuId 要查找的菜单 ID
 * @returns 顶级父菜单对象，未找到或目标菜单是顶级菜单时返回 null
 */
const findTopMenuByMenuId = (routes: any[], targetMenuId: any): any => {
  // 转换目标菜单ID为字符串
  const targetId = String(targetMenuId);

  // 创建菜单ID到菜单对象的映射
  const menuMap = new Map();

  // 递归构建菜单映射并添加父菜单关系
  const buildMenuMap = (menuList: any, parentId?: any) => {
    for (const menu of menuList) {
      if (menu.meta?.menuId) {
        const menuId = String(menu.meta.menuId);

        // 添加父菜单关系
        menu.parentId = parentId;
        menuMap.set(menuId, menu);
      }

      // 递归处理子菜单
      if (menu.children && menu.children.length > 0) {
        const currentParentId = menu.meta?.menuId ? String(menu.meta.menuId) : parentId;
        buildMenuMap(menu.children, currentParentId);
      }
    }
  };

  // 构建映射
  buildMenuMap(routes);

  // 检查菜单是否存在
  if (!menuMap.has(targetId)) {
    return null;
  }

  // 查找顶层菜单的递归函数
  const findTopMenu: any = (menuId: any) => {
    const menu = menuMap.get(menuId);

    // 如果菜单没有父菜单或自身就是顶级菜单，返回null
    if (!menu.parentId) {
      return null;
    }

    // 递归查找父菜单的顶层菜单
    const parentTopMenu = findTopMenu(menu.parentId);

    return parentTopMenu || menuMap.get(menu.parentId);
  };

  // 查找目标菜单的顶层菜单
  return findTopMenu(targetId);
};

/**
 * 根据顶级菜单 path 获取其完整的子菜单树
 * @param {number|string} topMenuPath 顶级菜单路径
 * @returns {Array} 完整的子菜单树
 */
const getSubMenuTree = (topMenuPath: number | string) => {
  const topMenu = topLevelMenus.value.find((item: any) => String(item.path) === String(topMenuPath));
  return topMenu?.children || [];
};

/**
 * 点击顶级菜单处理
 * @param {Object} item 菜单项
 */
const handleTopMenuClick = (route: any) => {
  if (route.meta?.linkUrl) {
    if (/^https?:\/\//.test(route.meta?.linkUrl)) {
      return window.open(route.meta.linkUrl, "_blank");
    } else {
      msgError("错误链接地址，禁止跳转");
      return;
    }
  }
    
  if (!route?.children?.length) {
    // 更新当前激活的顶级菜单
    activeTopPath.value = String(route.path);
    currentSubMenuTree.value = [];
    router.push({
      path: route.path || HOME_URL
    });
    return;
  }

  // 更新当前激活的顶级菜单
  activeTopPath.value = String(route.path);

  // 获取该顶级菜单的子菜单树
  currentSubMenuTree.value = getSubMenuTree(route.path);
};

/** 第一列收缩切换 */
const toggleFirstColumn = () => {
  globalStore.setColumnFirstCollapse(!globalStore.isColumnFirstCollapse);
};

// 用户姓名
const userName = computed(() => {
  const info = getUserInfo<Record<string, unknown>>() ?? {};
  return (
    userStore.nickname ||
    (info.sysUserNickname as string) ||
    authStore.loginUser?.loginName ||
    userStore.username ||
    ""
  );
});
// 手机号码
const userPhone = computed(() => {
  const info = getUserInfo<Record<string, unknown>>() ?? {};
  return (info.sysUserPhone as string) || (info.phone as string) || "";
});
// 用户头像
const avatar = computed(
  () =>
    authStore.loginUser?.avatar ||
    (getUserInfo<Record<string, unknown>>()?.avatar as string) ||
    defaultAvatarUrl,
);
// 头像框：开关 + 显示位 + 帧内容三重判断，与 Header / 个人中心共用同一实现
const {
  visible: avatarFrameVisible,
  layerStyle: avatarFrameStyle,
  spillPx: frameSpill,
  defaultStyle: defaultAvatarFrame,
} = useWornAvatarFrame();
// 是否已登录：accessToken 存在即视为登录态（应对 token 过期但路由未拦截的边界场景）
const isLoggedIn = computed(() => Boolean(userStore.accessToken || userStore.token));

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

// 下拉折叠
const handleCommand = (command: string | number) => {
  columnUserPopoverRef.value?.hide();
  switch (command) {
    case "koiMine":
      router.push(getConfig().route.personagePath || "/personage");
      break;
    case "lock":
      window.dispatchEvent(new CustomEvent("lock:screen"));
      break;
    case "themeConfig":
      mittBus.emit("handleThemeConfig");
      break;
    case "logout":
      handleLayout();
      break;
  }
};

/**
 * 初始化菜单状态
 */
const initMenu = () => {
  if (!topLevelMenus.value.length) return;

  const { menuId, activeMenu } = route.meta || {};

  // 情况一：没有提供 menuId 或 activeMenu，默认选第一个顶级菜单。
  // 2026-11-21 修复：激活标识由 menuId 改为 path——静态菜单没有 meta.menuId，
  // 以 menuId 比较会全部命中（undefined == undefined），第一列整列高亮。
  if (!menuId && !activeMenu) {
    activeTopPath.value = topLevelMenus.value[0]?.path != null ? String(topLevelMenus.value[0].path) : undefined;
    currentSubMenuTree.value = activeTopPath.value ? getSubMenuTree(activeTopPath.value) : [];
    return;
  }

  // 情况二：menuId 存在，activeMenu 不存在
  if (menuId && !activeMenu) {
    const topLevelMenu: any = findTopMenuByMenuId(authStore.showMenuList, String(menuId));

    if (!topLevelMenu) {
      // 未找到父级，说明是顶级菜单：按 menuId 找到自身后取其 path
      const selfMenu: any = authStore.showMenuList.find((m: any) => String(m.meta?.menuId) === String(menuId));
      activeTopPath.value = selfMenu ? String(selfMenu.path) : undefined;
      currentSubMenuTree.value = [];
    } else {
      // 找到父级，设置为激活项，并加载子菜单
      activeTopPath.value = String(topLevelMenu.path);
      currentSubMenuTree.value = getSubMenuTree(topLevelMenu.path);
    }

    router.push(route.path); // 同步路径
    return;
  }

  // 情况三：activeMenu 存在通过 activeMenu 查找父级菜单
  if (activeMenu) {
    const topLevelMenu: any = findMenuByActiveMenu(authStore.showMenuList, activeMenu);

    if (topLevelMenu) {
      activeTopPath.value = String(topLevelMenu.path);
      currentSubMenuTree.value = getSubMenuTree(topLevelMenu.path);
      router.push(route.path);
    } else {
      msgError("The menu data configuration is error");
    }
  }
};

onMounted(() => {
  initMenu();
  // 饰品目录与佩戴（开关关闭时内部直接早退，不发请求）
  void syncOrnaments();
});

// 监听路由变化
watch(
  () => route,
  () => {
    initMenu();
  },
  { deep: true }
);
</script>

<style lang="scss" scoped>
/** 第一列菜单样式 */
.layout-column {
  display: flex;
  flex-direction: column;
  height: 100%;
  flex-shrink: 0;
  transition: width 0.25s ease;
  user-select: none;
  background-color: var(--koi-surface-aside);
  border-right: 1px solid var(--el-aside-border-right-color);
  position: relative;
  padding-bottom: 98px;
  box-sizing: border-box;

  .column-footer-dock {
    position: absolute;
    left: 0;
    right: 0;
    // 头像框会溢出 40px 按钮约 6px，这里留出净空避免贴到列边缘
    bottom: 10px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    pointer-events: none;

    > * {
      pointer-events: auto;
    }
  }

  .column-footer-btn {
    width: 40px;
    height: 40px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--el-text-color-secondary);
    cursor: pointer;
    transition: all 0.2s ease;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    box-sizing: border-box;
    position: relative;

    &:hover {
      color: var(--el-text-color-primary);
      background: var(--el-menu-hover-bg-color);
    }
  }

  .column-user-avatar {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    cursor: pointer;
    flex-shrink: 0;
  }

  .column-user-trigger {
    padding: 0;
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

  .column-scrollbar {
    flex: 1;
    min-height: 0;
  }

  :deep(.el-scrollbar__bar.is-vertical) {
    width: 4px;
    right: 2px;
  }

  :deep(.el-scrollbar__bar.is-vertical .el-scrollbar__thumb) {
    background: color-mix(in srgb, var(--el-text-color-secondary) 30%, transparent);
    border-radius: 999px;
  }

  .left-column {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: auto;
    min-height: 56px;
    margin: 4px 6px;
    padding: 4px 6px;
    color: var(--el-menu-text-color);
    cursor: pointer;
    border-radius: 8px;
    border: 1px solid transparent;
    transition: all 0.2s ease;

    &:hover {
      color: var(--el-menu-hover-text-color);
      background: var(--el-menu-hover-bg-color);
    }

    &.is-active {
      color: var(--el-menu-active-text-color);
      background: var(--el-menu-active-bg-color);
    }

    .el-icon {
      font-size: 18px;
    }

    .title {
      margin-top: 6px;
      font-size: 12px;
      font-weight: $aside-menu-font-weight;
      line-height: 14px;
      text-align: center;
      letter-spacing: 0.5px;
    }
  }

  &.is-collapse {
    .left-column {
      min-height: 48px;
      padding: 4px 0;
    }
  }
}

.layout-container {
  width: 100vw;
  height: 100vh;
  overflow: hidden;

  .layout-columns-second-aside {
    display: flex;
    flex-direction: column;
    height: 100vh;
    min-height: 0;
    padding-left: $column-menu-padding-left;
    padding-right: 0;
    background-color: var(--koi-surface-aside);
    border-right: 1px solid var(--el-aside-border-right-color);
    box-sizing: border-box;
    user-select: none;
  }

  .layout-columns-second-aside :deep(.el-menu) {
    height: auto;
    min-height: 0;
    max-height: none;
    border-right: none;
    box-sizing: border-box;
  }

  .layout-columns-second-aside :deep(.el-menu.el-menu--collapse) {
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
  }

  .layout-header {
    height: $aside-header-height;
    background-color: var(--koi-surface-header);
  }

  .layout-main {
    box-sizing: border-box;
    padding: 0;
    overflow-x: hidden;
    background-color: var(--koi-surface-main);
  }
}

.layout-columns-second-menu-scroller {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -ms-scroll-chaining: none;
}

.layout-columns-second-menu-pad {
  padding-right: $column-menu-padding-right;
  box-sizing: border-box;
}

/* 头像浮层由 Teleport 挂到 body，样式不可依赖 .layout-column 祖先。 */
.layout-column-user-popover {
  .user-card-avatar-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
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

  .user-card-content {
    padding: 0;
  }

  .user-card-header {
    display: flex;
    align-items: center;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    margin-bottom: 10px;
  }

  .user-info {
    margin-left: 4px;
    flex: 1;
    min-width: 0;
  }

  .user-name {
    font-size: 15px;
    font-weight: 500;
    color: var(--el-text-color-primary);
    margin-bottom: 3px;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 160px;
  }

  .user-phone {
    font-size: 13px;
    color: var(--el-text-color-regular);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 160px;
  }

  .user-card-menu {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .user-menu-item {
    display: flex;
    align-items: center;
    width: auto;
    height: 36px;
    padding: 8px 10px;
    font-size: 13px;
    user-select: none;
    background-color: transparent;
    border-radius: 6px;
    transition: all 0.3s ease;
    cursor: pointer;
    line-height: 1;
    border: none;
    font-family: inherit;
    color: inherit;
    text-align: left;

    &:hover {
      color: var(--el-color-primary);
      background-color: var(--el-color-primary-light-9);
    }

    .el-icon {
      margin-right: 8px;
      font-size: 14px;
      flex-shrink: 0;
    }

    span {
      font-size: 13px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1;
      line-height: 1;
    }
  }

  .user-card-footer {
    display: flex;
    align-items: center;
    padding-top: 12px;
    border-top: 1px solid var(--el-border-color-lighter);
    margin-top: 10px;

    .el-button {
      width: 100%;
    }
  }
}
</style>
