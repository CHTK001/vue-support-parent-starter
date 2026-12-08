<script setup lang="ts">
import { onBeforeUnmount, onErrorCaptured, ref } from "vue";
import ReTable from "@repo/ui/re-table";
import ReButton from "@repo/ui/re-button";
import ReSkeleton from "@repo/ui/re-skeleton";

defineOptions({ inheritAttrs: false });

const failed = ref(false);
const attempt = ref(0);
let timer: ReturnType<typeof setTimeout> | undefined;

function clearTimer(): void {
  clearTimeout(timer);
  timer = undefined;
}

function startLoading(): void {
  clearTimer();
  timer = setTimeout(() => { failed.value = true; }, 15000);
}

function retry(): void {
  attempt.value++;
  failed.value = false;
}

onErrorCaptured(() => {
  clearTimer();
  failed.value = true;
  return false;
});
onBeforeUnmount(clearTimer);
</script>

<template>
  <div v-if="failed" class="dbb-table-feedback" role="alert">
    <p>历史表格未能加载，请重试。</p>
    <ReButton @click="retry">重试加载表格</ReButton>
  </div>
  <Suspense v-else :key="attempt" @pending="startLoading" @resolve="clearTimer">
    <ReTable v-bind="$attrs">
      <template v-for="(_, name) in $slots" #[name]="scope">
        <slot :name="name" v-bind="scope || {}" />
      </template>
    </ReTable>
    <template #fallback>
      <div class="dbb-table-feedback dbb-table-feedback--loading" role="status" aria-busy="true" aria-label="正在加载历史表格">
        <div class="dbb-table-feedback__rows">
          <ReSkeleton loading animated :rows="5" />
        </div>
      </div>
    </template>
  </Suspense>
</template>

<style scoped>
.dbb-table-feedback {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 8px;
  min-height: 120px;
  color: var(--el-text-color-secondary);
}
.dbb-table-feedback p { margin: 0; }
/* 表格异步加载占位：骨架铺满卡片宽度，只让骨架自身呼吸，不再整块文字闪烁 */
.dbb-table-feedback--loading {
  justify-items: stretch;
  width: 100%;
  min-height: 0;
}
.dbb-table-feedback__rows {
  width: 100%;
  padding: 4px 8px 8px;
}
.dbb-table-feedback__rows :deep(.el-skeleton) {
  --el-skeleton-animation-bg-color: var(--bg-fill);
  --el-skeleton-animation-to-color: var(--bg-hover);
}
.dbb-table-feedback__rows :deep(.el-skeleton__p) {
  height: 14px;
  margin-top: 16px;
}
</style>
