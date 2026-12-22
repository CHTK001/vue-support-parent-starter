<template>
  <div class="header-box">
    <div class="header-left">
      <!-- 左侧菜单展开和折叠图标 -->
      <ReCollapse></ReCollapse>
      <!-- 面包屑（app.yaml other.toolbar.breadcrumb 控制） -->
      <ReBreadCrumb v-if="showBreadCrumb && isToolbarVisible('breadcrumb')" class="<md:hidden"></ReBreadCrumb>
    </div>
    <!-- 工具栏（#header-extra 用于注入顶部操作入口，如大屏按钮；
         #user-menu-extra 用于注入账户菜单扩展，如签到/打卡快捷入口） -->
    <ReToolbar>
      <template #header-extra>
        <slot name="header-extra"></slot>
      </template>
      <template v-if="$slots['user-menu-extra']" #user-menu-extra>
        <slot name="user-menu-extra"></slot>
      </template>
    </ReToolbar>
  </div>
</template>

<script setup lang="ts">
import ReCollapse from "@repo/theme/koi/layouts/components/Header/components/ReCollapse.vue";
import ReBreadCrumb from "@repo/theme/koi/layouts/components/Header/components/ReBreadCrumb.vue";
import ReToolbar from "@repo/theme/koi/layouts/components/Header/components/ReToolbar.vue";
import { isToolbarVisible } from "./toolbarPrefs";

withDefaults(
  defineProps<{
    /** 渐变布局等在主内容区展示面包屑时传 false，避免与折叠按钮同一行 */
    showBreadCrumb?: boolean;
  }>(),
  { showBreadCrumb: true }
);
</script>

<style lang="scss" scoped>
.header-box {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  height: $aside-header-height;

  .header-left {
    display: flex;
    flex: 1 1 auto; /* 允许左侧区域伸缩，同时给右侧工具栏留出真实空间 */
    align-items: center;
    min-width: 0; /* 重要：允许内容溢出 */
    overflow: hidden;
    white-space: nowrap;
    z-index: 1; /* 确保在 Toolbar 下方 */
  }

  /* 工具栏参与正常 flex 排布，避免覆盖面包屑和页面标题 */
  :deep(.header-right) {
    position: static;
    flex: 0 0 auto;
    height: 40px;
    transform: none;
  }
}
</style>
