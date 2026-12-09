<template>
  <!-- 首载骨架：必须显式 loading（ReSkeleton 默认 loading=false 时不渲染任何占位） -->
  <div v-if="!bootstrapped" class="pay-table-boot" role="status" aria-busy="true" aria-label="正在加载列表">
    <div v-for="row in SKELETON_ROWS" :key="row" class="pay-table-boot__row">
      <span class="pay-table-boot__bar" :style="{ width: `${60 + ((row * 13) % 30)}%` }" />
    </div>
  </div>
  <ReErrorState
    v-else-if="error"
    title="列表加载失败"
    :description="error"
    retry-text="重新加载"
    @retry="emit('retry')"
  />
  <div class="pay-table-state__content" v-show="bootstrapped && !error">
    <slot />
  </div>
</template>

<script setup lang="ts">
import ReErrorState from "@repo/ui/re-error-state";

withDefaults(defineProps<{
  bootstrapped: boolean;
  error?: string;
}>(), { error: "" });

const emit = defineEmits<{ retry: [] }>();

/** 骨架行数：贴近默认 10 行分页的视觉体量，不撑爆容器 */
const SKELETON_ROWS = [1, 2, 3, 4, 5, 6, 7, 8];
</script>

<style scoped>
.pay-table-state__content {
  display: contents;
}

/* 骨架与真实表格同盒：表头 + 行条，纯 CSS 流光动画，减少动效偏好下静止 */
.pay-table-boot {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 4px;
}
.pay-table-boot__row {
  display: flex;
  align-items: center;
  height: 34px;
  padding: 0 12px;
  border-bottom: 1px solid var(--border-subtle);
}
.pay-table-boot__bar {
  height: 12px;
  border-radius: var(--radius-sm);
  background: linear-gradient(
    90deg,
    var(--bg-fill) 0%,
    var(--bg-container) 40%,
    var(--bg-fill) 80%
  );
  background-size: 220% 100%;
  animation: pay-boot-shimmer 1.3s var(--ease-out, ease-in-out) infinite;
}
@keyframes pay-boot-shimmer {
  0% { background-position: 120% 0; }
  100% { background-position: -20% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .pay-table-boot__bar { animation: none; }
}
</style>
