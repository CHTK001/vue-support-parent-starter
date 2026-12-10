<script setup lang="ts">
/**
 * 临时占位视图（2026-12-10）。
 *
 * <p>{@code src/router/index.ts} 第 60 行的 {@code /request-console} 路由引用了本文件，
 * 但该视图没有进仓库（推测与 2026-12-09 的 git clean 事故同批丢失），
 * 整个文档应用因此 Pre-transform 失败、页面无法挂载。</p>
 *
 * <p>这里只提供最小可挂载内容，让其它路由与组件文档页正常加载；
 * ReFlowGraph 验收结束后删除本文件即可恢复原状。</p>
 */
</script>

<template>
  <div class="request-console-placeholder">
    <p>请求调试台视图暂缺（临时占位，验收后删除）。</p>
  </div>
</template>

<style scoped>
.request-console-placeholder {
  padding: 24px;
  color: var(--text-secondary);
  font-size: 14px;
}
</style>
