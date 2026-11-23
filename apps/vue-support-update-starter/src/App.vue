<template>
  <div class="up-shell">
    <header class="up-header">
      <div class="up-brand" @click="goHome">
        <div class="up-logo">
          <el-icon :size="18"><Refresh /></el-icon>
        </div>
        <div class="up-title">UpdateProvider</div>
      </div>
      <nav class="up-nav">
        <el-menu
          mode="horizontal"
          :default-active="activeRoute"
          :ellipsis="false"
          router
          class="up-menu"
        >
          <el-menu-item index="/software">
            <el-icon><Box /></el-icon>
            软件清单
          </el-menu-item>
          <el-menu-item index="/search">
            <el-icon><Search /></el-icon>
            搜索 / 下载 / 版本
          </el-menu-item>
          <el-menu-item index="/providers">
            <el-icon><Connection /></el-icon>
            提供商配置
          </el-menu-item>
          <el-menu-item index="/installed">
            <el-icon><Monitor /></el-icon>
            已安装软件
          </el-menu-item>
          <el-menu-item index="/jobs">
            <el-icon><Timer /></el-icon>
            任务 / 定时
          </el-menu-item>
          <el-menu-item index="/settings">
            <el-icon><Setting /></el-icon>
            系统设置
          </el-menu-item>
        </el-menu>
      </nav>
      <div class="up-header-right">
        <el-tag type="info" effect="plain" round>vite + vue3 + element-plus</el-tag>
      </div>
    </header>

    <main class="up-main">
      <router-view v-slot="{ Component, route: r }">
        <transition name="fade" mode="out-in">
          <component :is="Component" :key="r.fullPath" />
        </transition>
      </router-view>
    </main>
  </div>
</template>

<script setup lang="ts">
/**
 * UpdateProvider 应用根组件
 *
 * 顶部导航（软件清单/搜索下载/提供商配置/已安装软件/任务定时/系统设置）
 * 与主内容路由出口
 */
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  Refresh,
  Box,
  Search,
  Connection,
  Monitor,
  Timer,
  Setting,
} from "@element-plus/icons-vue";

const route = useRoute();
const router = useRouter();

const activeRoute = computed(() => route.path);

/** 回到软件清单首页 */
const goHome = () => {
  router.push("/software");
};
</script>

<style scoped>
.up-shell {
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--el-bg-color);
}

.up-header {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 52px;
  padding: 0 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  flex-shrink: 0;
}

/* 品牌区是 div + @click，属可点非按钮元素：手型光标 + 键盘焦点环 */
.up-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  outline: none;
  user-select: none;
}

.up-brand:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.up-logo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: var(--el-radius-md, 8px);
  background: linear-gradient(135deg, var(--el-color-primary), var(--el-color-primary-light-5));
  color: var(--el-color-white);
}

.up-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.up-nav {
  flex: 1;
}

.up-menu {
  border-bottom: none;
}

.up-header-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.up-main {
  flex: 1;
  overflow: auto;
  padding: 16px 20px 40px;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity var(--el-transition-duration-fast, 0.2s) ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* 尊重系统「减少动态效果」偏好：路由切换淡入淡出直接生效，内容无信息损失 */
@media (prefers-reduced-motion: reduce) {
  .fade-enter-active,
  .fade-leave-active {
    transition: none;
  }
}
</style>
