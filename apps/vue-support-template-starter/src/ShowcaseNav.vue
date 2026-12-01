<script setup lang="ts">
/**
 * 展厅顶部导航。
 *
 * <p>仅在展厅路由显示（{@code meta.showcase}）：左侧是返回组件文档的入口，
 * 其余入口与 {@code src/router} 的 showcaseLinks 同源。大屏、设计对比等页面
 * 各自是完整页面，这里只做一层轻量导航，不包裹布局、不影响页面自身样式。</p>
 */
import { RouterLink } from 'vue-router'
import { showcaseLinks } from '../router'

const links = [{ path: '/', label: '组件文档' }, ...showcaseLinks]
</script>

<template>
  <nav class="showcase-nav" aria-label="展厅导航">
    <RouterLink
      v-for="link in links"
      :key="link.path"
      :to="link.path"
      class="showcase-nav__link"
      :class="{ 'is-home': link.path === '/' }"
    >{{ link.label }}</RouterLink>
  </nav>
</template>

<style scoped>
.showcase-nav {
  position: sticky;
  top: 0;
  z-index: 30;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px clamp(12px, 2vw, 20px);
  border-bottom: 1px solid var(--border-default);
  background: color-mix(in srgb, var(--bg-container) 92%, transparent);
  backdrop-filter: blur(8px);
}

.showcase-nav__link {
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.6;
  text-decoration: none;
  transition: background var(--ease-out) 160ms, color var(--ease-out) 160ms;
}

.showcase-nav__link:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.showcase-nav__link.is-home {
  margin-right: 6px;
  color: var(--brand-500);
  font-weight: 600;
}

.showcase-nav__link.router-link-active {
  background: var(--brand-50);
  color: var(--brand-500);
}

.showcase-nav__link:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}
</style>
