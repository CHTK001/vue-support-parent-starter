<!--
  顶栏大屏入口图标
  - 显隐：app.yaml other.bigscreen.enable 且用户具备「监控管理」权限（见 headerItems.ts）
  - 点击在当前页弹出层内展示大屏展厅（页面由应用入口经 bigscreenRegistry 注册，
    monitor 注册的是 @pages/bigscreen 的 BigScreenGallery）
  - 不新开窗口、不跳页；未注册时只显示明确空态
  - 无边框线图标，悬停浅色底（与顶栏搜索/铃铛/齿轮一致）
-->
<template>
  <el-tooltip :content="$t('header.bigscreen')" placement="bottom" :show-after="300">
    <div
      class="bigscreen-trigger"
      role="button"
      tabindex="0"
      :aria-label="$t('header.bigscreen')"
      @click="open"
      @keydown.enter.prevent="open"
      @keydown.space.prevent="open"
    >
      <!-- 动画图标（hover/focus 播放）；上游无 Monitor，取分屏栅格表达「多屏大屏」 -->
      <ReIcon name="anim:tabler:layout-grid" :size="18" aria-hidden="true" />
    </div>
  </el-tooltip>

  <ReDialog
    v-model="visible"
    title="可视化大屏"
    width="92vw"
    top="4vh"
    destroy-on-close
    :fullscreenable="true"
  >
    <div class="bigscreen-stage">
      <component :is="page" v-if="page" />
      <div v-else-if="loading" class="bigscreen-stage__state" role="status">正在加载大屏…</div>
      <div v-else-if="error" class="bigscreen-stage__state bigscreen-stage__state--error" role="alert">
        <span>{{ error }}</span>
        <button v-if="canRetry" type="button" class="bigscreen-stage__retry" @click="open">重试</button>
      </div>
    </div>
  </ReDialog>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch, type Component } from "vue";
import ReDialog from "@repo/ui/re-dialog";
import { readHeaderBigscreenLoader } from "./bigscreenRegistry";
import { hasMonitorMenuAccess } from "./headerPermissions";

const visible = ref(false);
const loading = ref(false);
const error = ref("");
const canRetry = ref(false);
const page = shallowRef<Component>();
const monitorMenuAccess = computed(() => hasMonitorMenuAccess());

watch(monitorMenuAccess, (allowed) => {
  if (!allowed) visible.value = false;
});

/**
 * 打开大屏弹层。
 * - 已解析过页面则直接复用（弹层关闭后仍缓存组件定义）；
 * - 首次打开按注册表懒加载，失败把真实原因显示在弹层里。
 */
function open(): void {
  if (!monitorMenuAccess.value) return;
  visible.value = true;
  if (page.value || loading.value) return;
  const load = readHeaderBigscreenLoader();
  if (!load) {
    error.value = "当前应用未注册大屏页面";
    canRetry.value = false;
    return;
  }
  loading.value = true;
  error.value = "";
  canRetry.value = false;
  load()
    .then((resolved) => {
      page.value = resolved;
    })
    .catch((reason: unknown) => {
      error.value = `大屏加载失败：${reason instanceof Error ? reason.message : String(reason)}`;
      canRetry.value = true;
    })
    .finally(() => {
      loading.value = false;
    });
}
</script>

<style lang="scss" scoped>
.bigscreen-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin: 0 2px;
  cursor: pointer;
  color: var(--text-secondary);
  background: transparent;
  border-radius: var(--radius-md);
  transition: background-color 0.3s var(--ease-out), color 0.3s var(--ease-out), transform 0.3s var(--ease-out);

  &:hover,
  &:focus-visible {
    color: var(--brand-500);
    background: var(--bg-hover);
  }

  &:active {
    transform: scale(0.94);
  }
}

.bigscreen-stage {
  height: calc(100vh - 14rem);
  min-height: 24rem;
  overflow: auto;
}

.bigscreen-stage__state {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 0.75rem;
  height: 100%;
  color: var(--text-secondary);
  font-size: 0.9rem;

  &--error {
    color: var(--el-color-danger);
  }
}

.bigscreen-stage__retry {
  padding: 0.35rem 0.8rem;
  color: var(--brand-500);
  cursor: pointer;
  background: var(--bg-hover);
  border: 1px solid var(--border-primary);
  border-radius: var(--radius-sm);
}
</style>
