<script setup lang="ts">
import { onBeforeUnmount, onErrorCaptured, ref } from "vue";
import ReTable from "@repo/ui/re-table";
import ReButton from "@repo/ui/re-button";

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
      <div class="dbb-table-feedback dbb-table-feedback--loading" role="status" aria-busy="true">正在加载历史表格…</div>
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
.dbb-table-feedback--loading { animation: dbb-table-loading 1.4s var(--ease-out) infinite alternate; }
@keyframes dbb-table-loading { from { opacity: 0.45; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .dbb-table-feedback--loading { animation: none; } }
</style>
