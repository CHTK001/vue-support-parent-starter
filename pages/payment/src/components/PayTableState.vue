<template>
  <ReSkeleton
    v-if="!bootstrapped"
    animated
    :rows="7"
    class="pay-table-boot"
    role="status"
    aria-label="正在加载列表"
  />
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
</style>
