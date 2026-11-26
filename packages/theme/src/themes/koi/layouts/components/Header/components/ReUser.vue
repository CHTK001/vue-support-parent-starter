<template>
  <div class="user-container">
    <el-popover
      placement="bottom-end"
      :width="240"
      trigger="hover"
      :show-arrow="false"
      :offset="2"
      popper-style="border-radius: 10px; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12);"
    >
      <template #reference>
        <div class="user-avatar-ring" :style="{ padding: `${Math.min(frameSpill(32), 8)}px ${frameSpill(32)}px` }">
          <div class="user-avatar-frame" :style="{ top: Math.min(3, Math.max(0, frameSpill(32) - 8)) + 'px' }">
            <div v-if="avatarFrameVisible" class="user-avatar-frame-layer" :style="avatarFrameStyle(32)"></div>
            <span v-else class="koi-avatar-default-frame" :style="defaultAvatarFrame(32)"></span>
            <!-- alt：el-image 内部渲染 <img> 但不自带 alt，缺了会命中 axe image-alt -->
            <el-image class="user-avatar" fit="cover" :src="avatar" :alt="userName"></el-image>
            <OrnamentBadge :size="12" />
          </div>
        </div>
      </template>

      <!-- 用户信息卡片内容 -->
      <div class="user-card-content">
        <div class="user-card-header">
          <div class="user-avatar-card-wrap" :style="{ padding: frameSpill(36) + 'px' }">
            <div v-if="avatarFrameVisible" class="user-avatar-card-layer" :style="avatarFrameStyle(36)"></div>
            <span v-else class="koi-avatar-default-frame" :style="defaultAvatarFrame(36)"></span>
            <el-image class="user-avatar-card" fit="cover" :src="avatar" :alt="userName"></el-image>
            <OrnamentBadge :size="14" />
          </div>
          <div class="user-info">
            <div class="user-name" :style="nameplateStyle()">{{ userName }}</div>
            <div class="user-phone">{{ userPhone }}</div>
          </div>
        </div>
        <div class="user-card-menu">
          <div
            v-if="isLoggedIn && toolbarConfig.userMenu.personalCenter"
            class="user-menu-item"
            @click="handleCommand('koiMine')"
          >
            <el-icon :size="15"><User /></el-icon>
            <span>{{ $t("header.personalCenter") }}</span>
          </div>
          <div
            v-if="isLoggedIn && toolbarConfig.userMenu.lock"
            class="user-menu-item"
            @click="handleCommand('lock')"
          >
            <el-icon :size="15"><Lock /></el-icon>
            <span>锁屏</span>
          </div>
          <div v-if="isLoggedIn" class="user-menu-item" @click="handleClearCache">
            <el-icon :size="15"><RefreshRight /></el-icon>
            <span>清除缓存</span>
          </div>
        </div>
        <div class="user-card-footer">
          <el-button icon="SwitchButton" plain @click="handleCommand('logout')">
            {{ $t("header.logout") }}
          </el-button>
        </div>
      </div>
    </el-popover>
  </div>
</template>

<script setup lang="ts">
import { message, hasRouter, getRouter } from "@repo/core";
import { computed, onMounted, ref } from "vue";

import { User, Lock, RefreshRight } from "@element-plus/icons-vue";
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

const toolbarConfig = computed(() => getConfig().other.toolbar);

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
  border-radius: 9999px;
  // ===== 边框占位（默认关闭，预留后续开启）=====
  border: 1px solid transparent;
  transition: border-color 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

// 用户头像
.user-avatar {
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  flex-shrink: 0;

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

.user-avatar-card-wrap {
  position: relative;
  display: flex;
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

// 卡片内容容器
.user-card-content {
  padding: 0px;
}

// 卡片头部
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

// 卡片菜单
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
  font-display: swap;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;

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
    font-display: swap;
    text-rendering: optimizeLegibility;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
}

.user-menu-item:hover .el-icon {
  animation: koi-jelly 1.2s cubic-bezier(0.25, 0.46, 0.45, 0.94) forwards;
}

@keyframes koi-jelly {
  0% {
    transform: scale(1, 1) rotate(0deg);
    transform-origin: center;
  }
  15% {
    transform: scale(1.25, 0.8) rotate(0deg);
  }
  30% {
    transform: scale(0.85, 1.1) rotate(-2deg);
  }
  45% {
    transform: scale(1.05, 0.95) rotate(1deg);
  }
  60% {
    transform: scale(0.95, 1.02) rotate(-1deg);
  }
  75% {
    transform: scale(1.02, 0.98) rotate(0.5deg);
  }
  90% {
    transform: scale(0.98, 1.01) rotate(-0.3deg);
  }
  100% {
    transform: scale(1, 1) rotate(0deg);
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
</style>
