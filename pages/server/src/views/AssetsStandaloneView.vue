<script setup lang="ts">
/**
 * 主机资产 · 独立窗口
 *
 * <p>由主机资产页头部的「独立窗口」按钮打开（{@code window.open}）。本视图
 * 只渲染主机资产本身：左侧主机列表 + 右侧多标签工作区 + 底部指标条，
 * 不带应用的侧边栏、顶栏与面包屑 —— 单独摆到第二块屏幕上盯机器时，
 * 每一条像素都该是主机信息。</p>
 *
 * <p>路由用 {@code meta.standalone}，由 {@code registerRoutesUnderLayout}
 * 注册为顶层路由，因此本组件不必也不应该再套一层布局。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import AssetsView from "./AssetsView.vue";
</script>

<template>
  <div class="as-standalone">
    <main class="as-standalone__body">
      <AssetsView standalone />
    </main>
  </div>
</template>

<style scoped lang="scss">
.as-standalone {
  display: flex;
  flex-direction: column;
  height: 100vh;
  min-height: 0;
  box-sizing: border-box;
  padding: 12px;
  background: var(--bg-page);
}

.as-standalone__body {
  flex: 1;
  min-height: 0;
}
</style>
