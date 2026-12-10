<template>
  <!-- 首载骨架：复用现有 ReSkeleton（显式 :loading="true"，其默认 loading=false 不渲染任何占位） -->
  <div v-if="!bootstrapped" class="pay-table-boot" role="status" aria-busy="true" aria-label="正在加载列表">
    <ReSkeleton :loading="true" :rows="8" animated />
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
import ReSkeleton from "@repo/ui/re-skeleton";
import ReErrorState from "@repo/ui/re-error-state";

withDefaults(defineProps<{
  bootstrapped: boolean;
  error?: string;
}>(), { error: "" });

const emit = defineEmits<{ retry: [] }>();
</script>

<style scoped>
.pay-table-state__content {
  display: contents;
}

/* 骨架与真实表格同盒：ReSkeleton 本体负责流光动画与 reduce-motion 静止 */
.pay-table-boot {
  padding: 12px 4px;
}
</style>
