<template>
  <div
    class="layout-horizontal-host"
    :class="{
      'layout-horizontal-host--header-inverted':
        (globalStore.headerInverted || globalStore.asideInverted) && !globalStore.isDark
    }"
  >
    <div class="layout-horizontal-body">
      <header class="layout-horizontal-topbar">
        <div class="layout-horizontal-topbar-card">
          <Logo :layout="globalStore.layout" class="layout-horizontal-logo" />
          <div class="menu-container">
            <div class="horizontal-menu-wrapper">
              <el-menu
                mode="horizontal"
                class="horizontal-menu"
                :default-active="activeMenu"
                :router="false"
              >
                <template v-for="item in menuList" :key="item.path">
                  <el-sub-menu
                    class="koi-nav-branch"
                    v-if="item.children?.length"
                    :index="item.path + 'el-sub-menu'"
                    :key="item.path"
                  >
                    <template #title>
                      <div class="horizontal-menu-item-inner">
                        <ReIcon
                          :name="item.meta?.icon || menuDefaultIcon"
                          size="18"
                        />
                        <span class="menu-ellipsis" v-text="getMenuLanguage(item.meta.title)" />
                      </div>
                    </template>
                    <ReHorizontalSubMenu :menuList="item.children" />
                  </el-sub-menu>
                  <el-menu-item
                    class="koi-nav-item"
                    v-else
                    :index="item.path"
                    :key="item.path + 'el-menu-item'"
                    @click="handleMenuRouter(item)"
                  >
                    <div class="horizontal-menu-item-inner">
                      <ReIcon
                        :name="item.meta?.icon || menuDefaultIcon"
                        size="18"
                      />
                      <span class="menu-ellipsis" v-text="getMenuLanguage(item.meta.title)" />
                    </div>
                  </el-menu-item>
                </template>
              </el-menu>
            </div>
          </div>
          <div class="layout-horizontal-toolbar-wrap">
            <ReToolbar>
              <template #header-extra>
                <slot name="header-extra"></slot>
              </template>
              <template v-if="$slots['user-menu-extra']" #user-menu-extra>
                <slot name="user-menu-extra"></slot>
              </template>
            </ReToolbar>
          </div>
        </div>
      </header>
      <Main class="layout-horizontal-main" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { msgWarning } from "@repo/core";
import Logo from "@repo/theme/koi/layouts/components/Logo/index.vue";
import ReToolbar from "@repo/theme/koi/layouts/components/Header/components/ReToolbar.vue";
import ReHorizontalSubMenu from "@repo/theme/koi/layouts/components/Menu/ReHorizontalSubMenu.vue";
import Main from "@repo/theme/koi/layouts/components/Main/index.vue";
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import useAuthStore from "@repo/pinia/modules/auth";
import useGlobalStore from "@repo/pinia/modules/global";
import { getMenuLanguage } from "@repo/languages";
import { resolveMenuDefaultIcon } from "@repo/config";

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const globalStore = useGlobalStore();

// 缺省菜单图标：菜单未配置 meta.icon 时兜底，避免图标位空白
const menuDefaultIcon = resolveMenuDefaultIcon();

const menuList = computed(() => authStore.showMenuList);

const handleMenuRouter = (value: any) => {
  if (value.meta?.linkUrl) {
    if (/^https?:\/\//.test(value.meta?.linkUrl)) {
      return window.open(value.meta.linkUrl, "_blank");
    }
    msgWarning("非正确链接地址，禁止跳转");
    return;
  }
  router.push(value.path);
};

const activeMenu = computed(
  () => (route.meta.activeMenu ? route.meta.activeMenu : route.path) as string
);
</script>

<style lang="scss" scoped>
.layout-horizontal-host {
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  box-sizing: border-box;
  background: radial-gradient(
      ellipse 560px 420px at 85% 18%,
      color-mix(in srgb, var(--el-color-primary) 7.75%, transparent) 0%,
      transparent 70%
    ),
    radial-gradient(
      460px circle at 20% 80%,
      color-mix(in srgb, var(--el-color-primary) 6.25%, transparent) 0%,
      transparent 65%
    ),
    #f8f8f8;

  html.dark & {
    background: radial-gradient(ellipse 560px 420px at 85% 18%, rgba(255, 255, 255, 0.34), transparent 70%),
      radial-gradient(460px circle at 20% 80%, rgba(255, 255, 255, 0.3), transparent 65%), #03020c;
  }

  /*
   * 壁纸模式：本布局自带一块实色底（上面那组径向渐变 + #f8f8f8 / #03020c），
   * 不透明就会把壁纸整块盖住。这里让出底层，顶栏透明度由共享 --koi-surface-header 控制。
   * 必须写在 html.dark & 之后：两者选择器权重相同，靠顺序覆盖暗色那条。
   */
  html.koi-wallpaper-on & {
    background: transparent;
  }
}

.layout-horizontal-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.layout-horizontal-topbar {
  flex-shrink: 0;
  width: 100%;
}

/** Logo + 菜单 + 工具栏：同一行 flex，工具栏不绝对定位 */
.layout-horizontal-topbar-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: $aside-header-height;
  padding: 0 #{$layout-header-padding-x};
  box-sizing: border-box;
  border-bottom: 1px solid var(--el-header-toolbar-border-color);
  background: var(--koi-surface-header);
}

.layout-horizontal-host--header-inverted .layout-horizontal-toolbar-wrap {
  border-left-color: var(--el-header-toolbar-border-color);
}

.layout-horizontal-logo {
  flex-shrink: 1;
  min-width: 0;
}

.menu-container {
  flex: 1;
  min-width: 0;
  height: $aside-header-height;
  overflow: hidden;
}

.horizontal-menu-wrapper {
  width: 100%;
  height: 100%;
}

.horizontal-menu {
  display: flex;
  align-items: center;
  height: 100%;
  border-bottom: none !important;
  background: transparent !important;
}

.horizontal-menu-item-inner {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  font-weight: 500;
  color: inherit;
}

.menu-ellipsis {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.layout-horizontal-toolbar-wrap {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  align-self: center;
  height: $aside-header-height;
  padding-left: 6px;
  margin-left: 2px;
  border-left: 1px solid color-mix(in srgb, var(--el-border-color) 42%, transparent);
}

.layout-horizontal-toolbar-wrap :deep(.header-right) {
  position: static;
  top: auto;
  right: auto;
  z-index: auto;
  height: auto;
  transform: none;
  flex-shrink: 0;
}

.layout-horizontal-main {
  flex: 1;
  min-height: 0;
}

:deep(.horizontal-menu.el-menu--horizontal) {
  --el-menu-bg-color: transparent;

  > .el-menu-item,
  > .el-sub-menu .el-sub-menu__title {
    height: 36px !important;
    line-height: 36px !important;
    margin: 0 2px;
    padding: 0 12px !important;
    border: none !important;
    border-radius: 9px !important;
    color: var(--el-menu-text-color);
    transition:
      color 0.15s ease,
      background-color 0.15s ease;

    .el-sub-menu__icon-arrow {
      color: var(--el-menu-text-color);
    }
  }

  > .el-sub-menu .el-sub-menu__title {
    padding-right: 26px !important;

    .el-sub-menu__icon-arrow {
      right: 8px !important;
    }
  }

  > .el-menu-item:not(.is-active):hover,
  > .el-sub-menu:not(.is-active):hover > .el-sub-menu__title {
    color: var(--el-menu-hover-text-color);
    background: var(--el-menu-hover-bg-color) !important;

    .el-sub-menu__icon-arrow {
      color: var(--el-menu-hover-text-color);
    }
  }

  > .el-menu-item.is-active,
  > .el-sub-menu.is-active > .el-sub-menu__title {
    font-weight: 600;

    .el-sub-menu__icon-arrow {
      color: currentColor;
    }
  }
}

.layout-horizontal-main :deep(.main-content) {
  background-color: transparent;

  html.dark & {
    background-color: transparent;
  }
}
</style>
