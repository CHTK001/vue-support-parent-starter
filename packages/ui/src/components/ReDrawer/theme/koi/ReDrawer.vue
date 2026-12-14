<script setup lang="ts">
/**
 * ReDrawer koi 主题 —— 抽屉组件（KoiDrawer 移植）
 *
 * 提供窗口壳能力：最小化浮标、全屏切换、关闭二次确认。
 * 使用方式与 default 主题对齐（v-model 控制显隐）。
 */
import { message } from "@repo/core";
import { ref, toRefs, computed, watch, onMounted, onUnmounted, onBeforeUnmount, type Component } from "vue";
import { ElDrawer, ElButton, ElMessageBox } from "element-plus";
import { Aim } from "@element-plus/icons-vue";
import { useKoiWindowShell, createKoiWindowFront } from "./useKoiWindowShell";
import KoiShellHeaderActions from "../../../shared/KoiShellHeaderActions.vue";
import KoiShellMinimizedDock from "../../../shared/KoiShellMinimizedDock.vue";
import "../../../shared/modern-vars.css";
import "../../../shared/overlay-shell.css";

defineOptions({ name: "ReDrawer", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    title?: string;
    /** 标题栏图标（Element Plus 图标组件） */
    icon?: Component;
    size?: number | string;
    destroyOnClose?: boolean;
    closeOnClickModal?: boolean;
    confirmText?: string;
    cancelText?: string;
    direction?: "ltr" | "rtl" | "ttb" | "btt";
    /** 脱离宿主布局的层叠上下文，与 default 主题保持一致。 */
    appendToBody?: boolean;
    zIndex?: number;
    loading?: boolean;
    footerHidden?: boolean;
    showWindowShell?: boolean;
    /** 最小化按钮是否显示（默认仅关闭可见） */
    showMinimize?: boolean;
    /** 全屏按钮是否显示（默认仅关闭可见） */
    showFullscreen?: boolean;
    lockScroll?: boolean;
    modalClass?: string;
    drawerClass?: string;
    /** 关闭是否二次确认（默认 false 直接关闭） */
    closeConfirm?: boolean;
    /** 仅保留关闭按钮（隐藏最小化/最大化/全屏），设置类抽屉使用 */
    closeOnly?: boolean;
    /** 最大化按钮是否显示（默认不显示，业务显式开启） */
    showMaximize?: boolean;
    /** 打开时是否直接最大化（与全屏互斥） */
    maximize?: boolean;
    /**
     * 多实例置顶：开启后本抽屉自己管理层级，打开与点击时抬到页面所有浮层之上。
     * 不开启时层级仍由 Element Plus 自动分配，与开启前完全一致。
     */
    windowFront?: boolean;
    /**
     * 宽度记忆 key：传了才把当前 size 落 `localStorage`（`koi-drawer-window:<key>`），
     * 下次打开按记忆宽度显示（仍按视口钳制）。贴边语义下只记宽度，不记位置。
     */
    windowStorageKey?: string;
  }>(),
  {
    title: "ReDrawer",
    icon: Aim,
    size: "450",
    destroyOnClose: true,
    closeOnClickModal: false,
    confirmText: "",
    cancelText: "",
    direction: "rtl",
    appendToBody: true,
    loading: false,
    footerHidden: false,
    showWindowShell: true,
    showMinimize: false,
    showFullscreen: false,
    lockScroll: true,
    modalClass: "",
    drawerClass: "",
    closeConfirm: false,
    closeOnly: false,
    showMaximize: false,
    maximize: false,
    windowFront: false,
    windowStorageKey: "",
  },
);

const visible = defineModel<boolean>({ default: false });

const { loading } = toRefs(props);
const confirmLoading = ref(loading);

const {
  minimized,
  fullscreen: windowFullscreen,
  maximized: windowMaximized,
  minimize,
  restoreFromDock,
  toggleFullscreen,
  toggleMaximize,
  clearMinimized,
  clearMaximized,
  dockStackIndex,
  dockCount,
  restoreAllDocks,
} = useKoiWindowShell(visible, undefined, () => props.maximize);

/** 记忆抽屉宽度：传了 windowStorageKey 才把当前 size 落盘（key 前缀 koi-drawer-window:） */
const windowStoreKey = computed(() => (props.windowStorageKey ? `koi-drawer-window:${props.windowStorageKey}` : ""));

const storedDrawerSize = ref<number | null>(null);

function readStoredDrawerSize(): void {
  if (!windowStoreKey.value) return;
  try {
    const raw = localStorage.getItem(windowStoreKey.value);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { size?: unknown };
    if (typeof parsed?.size === "number" && parsed.size > 0) storedDrawerSize.value = parsed.size;
  } catch {
    /* 脏数据当没存过 */
  }
}

function saveStoredDrawerSize(): void {
  if (!windowStoreKey.value) return;
  try {
    localStorage.setItem(windowStoreKey.value, JSON.stringify({ size: storedDrawerSize.value ?? parseFloat(String(props.size)) }));
  } catch {
    /* 隐私模式 / 配额满 */
  }
}

watch(visible, (open) => {
  if (open) {
    readStoredDrawerSize();
  } else if (windowStoreKey.value) {
    // 关闭时把当前宽度落盘：业务在开着时改了 size，重开仍按上次的宽度
    const parsed = parseFloat(String(props.size));
    if (Number.isFinite(parsed) && parsed > 0) storedDrawerSize.value = parsed;
    saveStoredDrawerSize();
  }
}, { immediate: true });

/** 多实例置顶：开启后才由本抽屉管理层级 */
const front = createKoiWindowFront();

/** 传给抽屉的层级：显式传了 zIndex 用它，开启置顶时用抬升后的层级，其余交自动分配 */
const effectiveZIndex = computed<number | undefined>(() => {
  if (props.zIndex !== undefined) return props.zIndex;
  return props.windowFront ? (front.z.value ?? undefined) : undefined;
});

/** 抽屉根元素（.el-drawer）；关闭态下没有 DOM，返回 null */
const drawerInstance = ref<{ $el?: HTMLElement } | null>(null);

function drawerEl(): HTMLElement | null {
  return drawerInstance.value?.$el ?? null;
}

/** 最大化生效态：全屏优先，两者互斥 */
const drawerMaximized = computed(() => windowMaximized.value && !windowFullscreen.value);

const windowWidth = ref(window.innerWidth);

const handleResize = () => {
  windowWidth.value = window.innerWidth;
};

const baseDrawerSize = computed(() => {
  const sizeValue = parseFloat(String(props.size));
  const isHorizontal = props.direction === "ltr" || props.direction === "rtl";
  if (isHorizontal) {
    if (windowWidth.value < 600) return "86%";
    if (sizeValue > windowWidth.value) return "86%";
    if (sizeValue > windowWidth.value * 0.9) return "90%";
  } else {
    if (windowWidth.value < 600) return "60%";
  }
  return props.size;
});

const mergedDrawerSize = computed(() => {
  if (windowFullscreen.value) return "100%";
  // 记忆宽度优先（与 props.size 同口径 clamp）；未存过就用 prop
  const stored = storedDrawerSize.value;
  if (stored === null) return baseDrawerSize.value;
  const isHorizontal = props.direction === "ltr" || props.direction === "rtl";
  if (isHorizontal) {
    if (windowWidth.value < 600) return "86%";
    if (stored > windowWidth.value) return "86%";
    if (stored > windowWidth.value * 0.9) return "90%";
  } else if (windowWidth.value < 600) {
    return "60%";
  }
  return `${stored}`;
});

/**
 * 点击抽屉即抬到最前（仅开启 windowFront 时生效）。
 *
 * <p>el-drawer 不对外 emit mousedown，所以用文档捕获阶段的 pointerdown 判断点击是否落在
 * 本抽屉内部；抽屉被别的高层浮层压住时，捕获阶段先决策才能「点谁谁上来」。</p>
 */
function onDocumentPointerDown(e: PointerEvent): void {
  if (!props.windowFront || !visible.value) return;
  const el = drawerEl();
  if (!el) return;
  if (e.target instanceof Node && el.contains(e.target)) front.raise();
}

onMounted(() => window.addEventListener("resize", handleResize));
onUnmounted(() => window.removeEventListener("resize", handleResize));

/**
 * 双击标题栏 = 最大化 / 还原（与弹窗口径一致）。
 * 点在壳按钮上不触发；全屏或 closeOnly（只剩关闭）时不做。
 */
function onHeaderDblClick(e: MouseEvent): void {
  if (!props.showMaximize || props.closeOnly || windowFullscreen.value) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest(".koi-shell-header-actions")) return;
  toggleMaximize();
}

/** 快捷键最小化：Ctrl/Cmd+M（与弹窗同口径；需开启最小化按钮才生效） */
function onShellKeydown(e: KeyboardEvent): void {
  if (!visible.value || props.closeOnly) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m") {
    e.preventDefault();
    minimize();
  }
}

/** 置顶：打开时抬层级 + 挂捕获监听；关闭时摘监听（避免常驻全局监听） */
watch(visible, (open) => {
  if (typeof document === "undefined") return;
  if (open) {
    if (props.windowFront) front.raise();
    document.addEventListener("pointerdown", onDocumentPointerDown, true);
    document.addEventListener("keydown", onShellKeydown, true);
  } else {
    document.removeEventListener("pointerdown", onDocumentPointerDown, true);
    document.removeEventListener("keydown", onShellKeydown, true);
  }
}, { immediate: true });

onBeforeUnmount(() => {
  if (typeof document !== "undefined") {
    document.removeEventListener("pointerdown", onDocumentPointerDown, true);
    document.removeEventListener("keydown", onShellKeydown, true);
  }
});

const emit = defineEmits<{
  (e: "confirm"): void;
  (e: "cancel"): void;
}>();

function koiClose() {
  if (props.closeConfirm && !props.closeOnClickModal) {
    ElMessageBox.confirm("关闭后所有未保存内容将丢失，确认关闭？", "温馨提示", {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      type: "warning",
    })
      .then(() => {
        visible.value = false;
        clearMinimized();
        clearMaximized();
        message.warning("已关闭");
      })
      .catch(() => {
        message.warning("已取消");
      });
  } else {
    visible.value = false;
    clearMinimized();
    clearMaximized();
  }
}

function koiConfirm() {
  emit("confirm");
}

function koiCancel() {
  emit("cancel");
  // 与 koi ReDialog 一致：取消同时关闭抽屉。
  // 此前只 emit cancel、不改 visible（假定调用方自己关），业务没接 @cancel 时
  // 「取消」点了没有任何反应 —— 看起来就是「按钮点不动」。
  visible.value = false;
  clearMinimized();
  clearMaximized();
}

function koiOpen() {
  visible.value = true;
}

function koiQuickClose() {
  clearMinimized();
  clearMaximized();
  visible.value = false;
}

defineExpose({ koiOpen, koiClose, koiQuickClose });
</script>

<template>
  <ElDrawer
    ref="drawerInstance"
    :class="['koi-drawer-shell', drawerClass, { 'is-window-fullscreen': windowFullscreen, 'is-window-maximized': drawerMaximized }]"
    v-model="visible"
    :title="title"
    :size="mergedDrawerSize"
    :direction="direction"
    :append-to-body="appendToBody"
    :z-index="effectiveZIndex"
    :close-on-click-modal="closeOnClickModal"
    :destroy-on-close="destroyOnClose"
    :before-close="koiClose"
    :loading="loading"
    :show-close="!showWindowShell"
    :lock-scroll="lockScroll"
    :modal-class="modalClass"
  >
    <template v-if="showWindowShell" #header="{ titleId, titleClass }">
      <div class="koi-drawer-custom-header" @dblclick="onHeaderDblClick">
        <span class="koi-drawer-header-left">
          <span v-if="icon" class="koi-drawer-header-icon-wrap">
            <el-icon class="koi-drawer-header-icon"><component :is="icon" /></el-icon>
          </span>
          <span :id="titleId" :class="titleClass">{{ title }}</span>
        </span>
        <KoiShellHeaderActions
          :is-fullscreen="windowFullscreen"
          :is-maximized="drawerMaximized"
          size="md"
          :show-minimize="!closeOnly"
          :show-maximize="!closeOnly && showMaximize"
          :show-fullscreen="!closeOnly"
          :close-only="closeOnly"
          @minimize="minimize"
          @toggle-maximize="toggleMaximize"
          @toggle-fullscreen="toggleFullscreen"
          @close="koiClose"
        />
      </div>
    </template>
    <div class="koi-drawer-body">
      <div class="body">
        <!--
          必须保留默认插槽兜底：default 主题的 ReDrawer 渲染的是 `<slot />`，
          而 ReDrawer 是按主题切换的组件（defineThemeComponent）。
          若此处只渲染具名 content，则所有按 default 主题习惯书写的
          `<ReDrawer>内容</ReDrawer>` 在 koi 主题下内容会被静默丢弃（抽屉空白）。
          写法与 ReDialog/theme/koi 保持一致。
        -->
        <slot name="content">
          <slot></slot>
        </slot>
      </div>
      <div class="footer" v-if="!footerHidden" :class="{ 're-overlay-footer--busy': loading }" :aria-busy="loading">
        <!--
          业务 #footer 插槽优先，未提供时才用内置「确定/取消」。

          这里必须把插槽画出来：ES 字段抽屉的「追加字段/关闭」、建表抽屉的「取消/创建」、
          各类详情抽屉的底栏按钮写的都是 #footer。此前 koi 只画内置按钮、把插槽整块丢掉，
          于是业务底栏按钮永远不显示（看起来「ReDrawer 底部按钮默认不显示」）。
          default 主题一直是渲染插槽的，这条对齐后两套主题对同一套写法行为一致。
        -->
        <div v-if="$slots.footer" class="koi-drawer-footer">
          <slot name="footer" :confirm="koiConfirm" :cancel="koiCancel" :loading="confirmLoading" />
        </div>
        <template v-else>
          <el-button class="koi-btn-borderless" type="primary" :loading="confirmLoading" @click="koiConfirm">
            {{ confirmText || "确定" }}
          </el-button>
          <el-button class="koi-btn-borderless" @click="koiCancel">{{ cancelText || "取消" }}</el-button>
        </template>
      </div>
    </div>
  </ElDrawer>
  <KoiShellMinimizedDock
    :visible="minimized"
    :title="title"
    tooltip="恢复窗口"
    :stack-index="dockStackIndex"
    :dock-count="dockCount"
    @restore="restoreFromDock"
    @close="koiClose"
    @restore-all="restoreAllDocks"
  />
</template>

<style scoped lang="scss">
.koi-drawer-custom-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-width: 0;

  .koi-drawer-header-left {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
  }

  .koi-drawer-header-icon-wrap {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    border: 0;
    border-radius: var(--rm-radius-sm);
    background: var(--rm-bg-subtle);
  }

  .koi-drawer-header-icon {
    font-size: 16px;
    color: var(--el-color-primary);
    flex-shrink: 0;
  }

  /* 只约束标题，不能误命中右侧操作区（含 KoiShellHeaderActions） */
  > .koi-drawer-header-left > .el-drawer__title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.koi-drawer-body {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;

  .body {
    flex: 1;
    min-height: 0;
    padding: 8px 24px 24px;
    overflow-y: auto;
    color: var(--theme-color-text, var(--el-text-color-primary));
  }

  .footer {
    display: flex;
    align-items: center;
    flex: none;
    justify-content: flex-end;
    gap: 8px;
    padding: 16px 24px;
    background: var(--rm-bg-subtle);
    margin-top: auto;
  }

  /* 业务 #footer 插槽的容器：占满底栏并靠右排列（与 default 主题 el-drawer 底栏一致）。
     内置「确定/取消」走原样式，不受影响。 */
  .koi-drawer-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    width: 100%;
  }
}

:deep(.el-drawer__title) {
  color: var(--theme-color-text, var(--el-text-color-primary));
}

.koi-btn-borderless {
  border: none;
  box-shadow: none;
}
</style>

<style lang="scss">
.el-drawer.koi-drawer-shell .el-drawer__header {
  margin-bottom: 0;
  padding: 20px 24px 16px;
  color: var(--rm-text);
}
.el-drawer.koi-drawer-shell .el-drawer__title { font-size: 16px; font-weight: 600; }

.el-drawer.koi-drawer-shell .el-drawer__body {
  padding: 0;
}

/**
 * 最大化：抽屉脱离贴边尺寸，改为视口内缩 16px 的浮动窗口。
 *
 * <p>Element Plus 把宽度写在内联 `style.width` 上（`useResizable` 的 size），
 * 内联样式无法用普通类选择器覆盖，所以这里用 `!important` 抢下来。`position` 也显式
 * 写成 fixed：宿主可能只按需引入了部分组件样式（文档站就没引 drawer 的
 * `position: absolute`），不写死定位时 left/top 在 `position: static` 下完全不生效。</p>
 *
 * <p>展开/还原带 180ms 几何过渡；还原回贴边态时走同一组过渡，避免单向跳变。</p>
 */
.el-drawer.koi-drawer-shell.is-window-maximized {
  position: fixed !important;
  top: 16px !important;
  left: 16px !important;
  right: auto !important;
  bottom: auto !important;
  width: calc(100vw - 32px) !important;
  height: calc(100vh - 32px) !important;
  border-radius: var(--rm-radius-xl);
  overflow: hidden;
  transition: left 0.18s, top 0.18s, width 0.18s, height 0.18s;
}

/* 还原贴边时只有 width 由 EP 内联给出，同样需要过渡才不跳变 */
.el-drawer.koi-drawer-shell {
  transition: width 0.18s, height 0.18s, left 0.18s, top 0.18s;
}

@media (prefers-reduced-motion: reduce) {
  .el-drawer.koi-drawer-shell,
  .el-drawer.koi-drawer-shell.is-window-maximized {
    transition: none;
  }
}
</style>
