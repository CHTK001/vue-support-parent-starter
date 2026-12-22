<!--
  顶栏大屏入口图标
  - 显隐：app.yaml other.bigscreen.enable 且用户具备「监控管理」权限（见 headerItems.ts）
  - 弹出类型 other.bigscreen.popupType（默认 page）：
      · page   ：点击在新浏览器标签页打开大屏展厅路由（other.bigscreen.url，默认 /bigscreen）
      · dialog ：点击在当前页弹出层内展示大屏展厅（页面由应用入口经 bigscreenRegistry 注册，
                 monitor 注册的是 @pages/bigscreen 的 BigScreenGallery；未注册时只显示明确空态）
  - 无边框线图标，悬停浅色底（与顶栏搜索/铃铛/齿轮一致）
  - tooltip 只能用默认插槽（本版本 Element Plus 无 #trigger 插槽，具名插槽不会渲染）：
    trigger 克隆会吞掉声明式 aria，故挂载后手动把开合态同步到真实 button 上。
-->
<template>
  <el-tooltip :content="$t('header.bigscreen')" placement="bottom" :show-after="300">
    <button
      ref="triggerRef"
      type="button"
      class="bigscreen-trigger"
      :aria-haspopup="popupType === 'dialog' ? 'dialog' : undefined"
      :aria-expanded="visible"
      :aria-label="$t('header.bigscreen')"
      @click="open"
      @keydown.enter.prevent="open"
      @keydown.space.prevent="open"
    >
      <!-- 动画图标（hover/focus 播放）；上游无 Monitor，取分屏栅格表达「多屏大屏」 -->
      <ReIcon name="anim:tabler:layout-grid" :size="18" aria-hidden="true" />
    </button>
  </el-tooltip>

  <ReDialog
    v-model="visible"
    :title="$t('header.bigscreenTitle')"
    width="92vw"
    top="4vh"
    destroy-on-close
    :fullscreenable="true"
  >
    <div class="bigscreen-stage">
      <component :is="page" v-if="page" />
      <div
        v-else-if="loading"
        class="bigscreen-stage__state bigscreen-stage__skeleton"
        role="status"
        aria-live="polite"
      >
        <div class="bigscreen-skeleton__head" aria-hidden="true">
          <span class="bigscreen-skeleton__line bigscreen-skeleton__line--title" />
          <span class="bigscreen-skeleton__line bigscreen-skeleton__line--sub" />
        </div>
        <div class="bigscreen-skeleton__body" aria-hidden="true">
          <span class="bigscreen-skeleton__card" />
          <span class="bigscreen-skeleton__card" />
          <span class="bigscreen-skeleton__card" />
          <span class="bigscreen-skeleton__stage" />
        </div>
        <span class="bigscreen-stage__loading-text">{{ $t('header.bigscreenLoading') }}</span>
      </div>
      <div v-else-if="error" class="bigscreen-stage__state bigscreen-stage__state--error" role="alert">
        <span>{{ error }}</span>
        <ReButton
          v-if="canRetry"
          layout="square"
          icon="Refresh"
          :tip="$t('header.bigscreenRetry')"
          :aria-label="$t('header.bigscreenRetry')"
          @click="open"
        />
      </div>
      <!-- 已加载展厅后再次请求失败时保留展厅本体，只在顶部给出错误条，不整块换成错误页 -->
      <div v-if="page && error" class="bigscreen-stage__banner" role="alert">
        <span>{{ error }}</span>
        <ReButton
          v-if="canRetry"
          layout="square"
          icon="Refresh"
          :tip="$t('header.bigscreenRetry')"
          :aria-label="$t('header.bigscreenRetry')"
          @click="open"
        />
      </div>
    </div>
  </ReDialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, watchEffect, type Component } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { getConfig } from "@repo/config";
import ReDialog from "@repo/ui/re-dialog";
import ReButton from "@repo/ui/re-button";
import { readHeaderBigscreenLoader } from "./bigscreenRegistry";
import { monitorMenuAccess } from "./headerPermissions";

const { t } = useI18n();
const router = useRouter();

/** 顶栏大屏入口配置：popupType=page（默认，新标签打开）/ dialog（当前页弹框） */
const bigscreenCfg = computed(() => getConfig().other.bigscreen);
const popupType = computed(() => bigscreenCfg.value?.popupType ?? "page");

const visible = ref(false);
const loading = ref(false);
const error = ref("");
const canRetry = ref(false);
const page = shallowRef<Component>();
const triggerRef = ref<HTMLButtonElement | null>(null);

/**
 * el-tooltip 的 trigger 克隆会吞掉声明式 aria：开合态手动同步到真实 button 上，
 * 保证读屏与自动化都能读到 aria-expanded 的真实值（声明式属性只作初值，挂载后补齐）。
 *
 * <p>仅在挂载/开合时各刷一次不够：关闭后 Tooltip 重新克隆触发器会把已写入的
 * aria-expanded 再次抹成 null（实测 ESC 关闭后恒 null）。故对触发器做属性监听，
 * 一旦克隆把值抹掉或改错就立即按当前开合态回写；值已正确时不重复写，避免自触发循环。
 * 监听只盯当前 triggerRef 指向的节点；节点被替换（重挂）时先解绑旧节点再绑新节点。</p>
 */
let triggerObserver: MutationObserver | null = null;
let observedTrigger: HTMLButtonElement | null = null;

function disconnectTriggerObserver(): void {
  triggerObserver?.disconnect();
  triggerObserver = null;
  observedTrigger = null;
}

function observeTrigger(): void {
  const el = triggerRef.value;
  if (!el || el === observedTrigger) return;
  disconnectTriggerObserver();
  observedTrigger = el;
  if (typeof MutationObserver === "undefined") return;
  triggerObserver = new MutationObserver(() => syncTriggerExpanded());
  triggerObserver.observe(el, { attributes: true, attributeFilter: ["aria-expanded", "aria-haspopup"] });
}

function syncTriggerExpanded(): void {
  const el = triggerRef.value;
  if (!el) return;
  const want = visible.value ? "true" : "false";
  if (el.getAttribute("aria-expanded") !== want) el.setAttribute("aria-expanded", want);
  // 仅弹框模式声明 aria-haspopup=dialog；新标签页模式是开新窗口，不声明 haspopup。
  if (popupType.value === "dialog") {
    if (el.getAttribute("aria-haspopup") !== "dialog") el.setAttribute("aria-haspopup", "dialog");
  } else if (el.hasAttribute("aria-haspopup")) {
    el.removeAttribute("aria-haspopup");
  }
}

watch(visible, () => {
  void nextTick(syncTriggerExpanded);
  // tooltip trigger 克隆是异步的：visible 变化后立刻读 triggerRef 仍可能拿到克隆前的旧节点，
  // 补一帧延迟再刷一次，保证 aria-expanded 跟开合态一致（实测打开后恒 null 的根因）。
  window.setTimeout(syncTriggerExpanded, 120);
});
// 持续同步：triggerRef 指向的节点变化（Tooltip 重挂）或开合态变化时，
// 先绑监听再回写，保证关闭态（visible=false）也被克隆抹除时立即补回 false。
watchEffect(() => {
  void visible.value;
  void triggerRef.value;
  observeTrigger();
  syncTriggerExpanded();
});
// 初始挂载即同步一次：tooltip trigger 克隆后声明式 aria 丢失，必须在挂载后补齐，
// 否则未打开态下 aria-expanded 恒为缺失（实测自动化读到 null）。
onMounted(() => void nextTick(syncTriggerExpanded));
onBeforeUnmount(() => disconnectTriggerObserver());

// 弹层打开期间权限被吊销 → 立即关弹层（条目侧 enabled 同步消失，口径一致）。
watch(monitorMenuAccess, (allowed) => {
  if (!allowed) visible.value = false;
});

/**
 * 在新浏览器标签页打开大屏展厅路由（popupType=page）。
 * 用 router.resolve 生成含 base / hash 模式的正确 href，再转绝对地址后 window.open。
 */
function openInNewTab(): void {
  // 独立页面档：优先无壳 standalone 路由（不被守卫套壳/跳登录），回退展厅路由
  const url = bigscreenCfg.value?.standaloneUrl || bigscreenCfg.value?.url || "/bigscreen";
  const features = bigscreenCfg.value?.windowFeatures || "";
  let href = url;
  try {
    href = router.resolve({ path: url }).href || url;
  } catch {
    href = url;
  }
  let abs = href;
  try {
    abs = new URL(href, window.location.href).href;
  } catch {
    abs = href;
  }
  window.open(abs, "_blank", features);
}

/**
 * 打开大屏入口。
 * - popupType=page（默认）：新标签页打开展厅路由，不弹当前页弹框；
 * - popupType=dialog：当前页弹框展示，已解析过页面则复用，失败把真实原因显示在弹层里。
 */
function open(): void {
  if (!monitorMenuAccess.value) return;
  if (popupType.value === "page") {
    openInNewTab();
    return;
  }
  visible.value = true;
  if (loading.value) return;
  const load = readHeaderBigscreenLoader();
  if (!load) {
    error.value = t("header.bigscreenUnavailable");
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
      console.error("[bigscreen] 大屏页面装载失败：", reason);
      error.value = t("header.bigscreenLoadFailed");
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
  padding: 0;
  border: 0;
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

  &:focus-visible {
    outline: 2px solid var(--brand-500);
    outline-offset: -2px;
  }

  &:active {
    transform: scale(0.94);
  }
}

.bigscreen-stage {
  position: relative;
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

.bigscreen-stage__skeleton {
  align-items: stretch;
  justify-content: flex-start;
  padding: 1.25rem;
  gap: 1rem;
}

.bigscreen-skeleton__head {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.bigscreen-skeleton__line {
  display: block;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);

  &--title {
    width: 12rem;
    height: 1.15rem;
  }

  &--sub {
    width: 20rem;
    height: 0.8rem;
  }
}

.bigscreen-skeleton__body {
  display: grid;
  grid-template-columns: 15rem 1fr;
  gap: 1rem;
  flex: 1;
  min-height: 0;
}

.bigscreen-skeleton__card {
  display: block;
  min-height: 3.5rem;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
}

.bigscreen-skeleton__stage {
  display: block;
  min-height: 12rem;
  border-radius: var(--radius-lg);
  background: var(--bg-fill);
}

.bigscreen-stage__loading-text {
  align-self: center;
  font-size: 0.8rem;
}

.bigscreen-stage__banner {
  position: absolute;
  inset: 0.75rem 0.75rem auto;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  color: var(--el-color-danger);
  font-size: 0.85rem;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}
</style>
