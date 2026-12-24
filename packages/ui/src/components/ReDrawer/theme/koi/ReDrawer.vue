<script setup lang="ts">
/**
 * ReDrawer koi 主题 —— 抽屉组件（KoiDrawer 移植）
 *
 * 提供窗口壳能力：最小化浮标、最大化切换、关闭二次确认。
 * 使用方式与 default 主题对齐（v-model 控制显隐）。
 */
import { message } from "@repo/core";
import { ref, toRefs, computed, watch, onMounted, onUnmounted, onBeforeUnmount, type Component, type CSSProperties } from "vue";
import { ElDrawer, ElButton, ElMessageBox } from "element-plus";
import { useKoiWindowShell, createKoiWindowFront } from "./useKoiWindowShell";
import {
  useKoiWindowResize,
  type KoiResizeDir,
  type KoiResizeRect,
} from "../../../shared/koiWindowResize";
import KoiShellHeaderActions from "../../../shared/KoiShellHeaderActions.vue";
import KoiShellMinimizedDock from "../../../shared/KoiShellMinimizedDock.vue";
import "../../../shared/modern-vars.css";
import "../../../shared/overlay-shell.css";
import { userLocalStorage } from "../../../shared/userScopedStorage";

defineOptions({ name: "ReDrawer", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    title?: string;
    /** 眉标说明文案（标题上方小字，可选；配合 badge 形成站点式头部） */
    eyebrow?: string;
    /** 眉标徽章文案（标题上方等宽小徽标，可选） */
    badge?: string;
    /** 标题下方副文案（可选） */
    subtitle?: string;
    /** 标题栏图标（Element Plus 图标组件）；默认不传即无图标盒（站点式头部），传了才渲染 */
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
    /** @deprecated 全屏已合并到最大化；保留以兼容旧调用（传 true 走最大化入口），默认关闭 */
    showFullscreen?: boolean;
    lockScroll?: boolean;
    modalClass?: string;
    drawerClass?: string;
    /** 关闭是否二次确认（默认 false 直接关闭） */
    closeConfirm?: boolean;
    /** 仅保留关闭按钮（隐藏最小化/最大化），设置类抽屉使用 */
    closeOnly?: boolean;
    /** 最大化按钮是否显示（默认不显示，业务显式开启） */
    showMaximize?: boolean;
    /** 打开时是否直接最大化 */
    maximize?: boolean;
    /**
     * 多实例置顶：开启后本抽屉自己管理层级，打开与点击时抬到页面所有浮层之上。
     * 不开启时层级仍由 Element Plus 自动分配，与开启前完全一致。
     */
    windowFront?: boolean;
    /**
     * 是否有未保存改动（默认 false）：为真时标题旁显示脏点、最小化浮标标题前同步脏点；
     * 与 `closeConfirm` 二次确认是两条线，这里只负责展示标记。
     */
    hasUnsavedChanges?: boolean;
    /**
     * 是否允许拖拽内侧边缩放（默认 false）。开启后按 direction 只开放远离贴边的一边：
     * rtl→西边、ltr→东边、ttb→南边、btt→北边；最大化时不渲染热区。
     */
    resizable?: boolean;
    /** 缩放下限（px）；横向抽屉约束宽度、纵向抽屉约束高度。低于 320/200 的兜底由共享缩放核心钳制 */
    minSize?: number;
    /** 缩放上限（px）；未传按视口 */
    maxSize?: number;
    /**
     * 宽度记忆 key：传了才把当前 size 落 `localStorage`（`koi-drawer-window:<key>`），
     * 下次打开按记忆宽度显示（仍按视口钳制）。贴边语义下只记宽度，不记位置。
     */
    windowStorageKey?: string;
    /**
     * 已最大化时标题拖动还原（默认 true）：最大化态按住标题栏拖动越过阈值（28px）
     * 即还原回贴边抽屉并继续跟手（桌面惯例）；传 false 时最大化态标题不可拖、只能点按钮/双击还原。
     * 仅最大化态生效；贴边态标题本来就不可拖（位置由 direction 决定）。
     */
    dragOnMaximized?: boolean;
  }>(),
  {
    title: "ReDrawer",
    eyebrow: "",
    badge: "",
    subtitle: "",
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
    hasUnsavedChanges: false,
    resizable: false,
    minSize: undefined,
    maxSize: undefined,
    windowStorageKey: "",
    // 最大化拖动还原默认开（桌面惯例）：显式传 false 才关；Boolean 未传强转假的坑用 undefined 默认绕开
    dragOnMaximized: undefined,
  },
);

const visible = defineModel<boolean>({ default: false });

const { loading } = toRefs(props);
const confirmLoading = ref(loading);

const {
  minimized,
  maximized: windowMaximized,
  minimize,
  restoreFromDock,
  toggleMaximize,
  clearMinimized,
  clearMaximized,
  dockStackIndex,
  dockRow,
  dockId,
  dockOverflowHidden,
  dockOverflowCount,
  dockOverflowExpanded,
  toggleDockOverflow,
  dockCount,
  restoreAllDocks,
} = useKoiWindowShell(visible, undefined, () => props.maximize, () => {
  if (!windowStoreKey.value) return null;
  try {
    const raw = userLocalStorage.getItem(windowStoreKey.value);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { maximized?: unknown };
    return typeof parsed?.maximized === "boolean" ? parsed.maximized : null;
  } catch {
    return null;
  }
}, {
  getContainer: () => drawerEl(),
});

/** 最大化生效态（全屏已合并到最大化，直接取最大化状态） */
const drawerMaximized = computed(() => windowMaximized.value);

/** 记忆抽屉宽度：传了 windowStorageKey 才把当前 size 落盘（key 前缀 koi-drawer-window:） */
const windowStoreKey = computed(() => (props.windowStorageKey ? `koi-drawer-window:${props.windowStorageKey}` : ""));

const storedDrawerSize = ref<number | null>(null);
const storedDrawerMaximized = ref(false);

function readStoredDrawerSize(): void {
  if (!windowStoreKey.value) return;
  try {
    const raw = userLocalStorage.getItem(windowStoreKey.value);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { size?: unknown; maximized?: unknown };
    if (typeof parsed?.size === "number" && parsed.size > 0) storedDrawerSize.value = parsed.size;
    if (typeof parsed?.maximized === "boolean") storedDrawerMaximized.value = parsed.maximized;
  } catch {
    /* 脏数据当没存过 */
  }
}

function saveStoredDrawerSize(): void {
  if (!windowStoreKey.value) return;
  try {
    userLocalStorage.setItem(
      windowStoreKey.value,
      JSON.stringify({
        size: storedDrawerSize.value ?? parseFloat(String(props.size)),
        maximized: windowMaximized.value,
      }),
    );
  } catch {
    /* 隐私模式 / 配额满 */
  }
}

/** 关窗前落盘当前形态（尺寸+最大化态）：必须在 clearMaximized 清零之前调用，否则记忆被冲成 false */
function persistDrawerStateOnClose(): void {
  if (!windowStoreKey.value) return;
  const current = resizedDrawerSize.value ?? storedDrawerSize.value ?? parseFloat(String(props.size));
  if (Number.isFinite(current) && current > 0) storedDrawerSize.value = current;
  storedDrawerMaximized.value = windowMaximized.value;
  saveStoredDrawerSize();
}

/** visible 变假后的兜底落盘：只补尺寸，最大化态以关窗前快照为准（此处 maximized 可能已被清零） */
function persistDrawerSizeOnClose(): void {
  if (!windowStoreKey.value) return;
  const current = resizedDrawerSize.value ?? storedDrawerSize.value ?? parseFloat(String(props.size));
  if (Number.isFinite(current) && current > 0) storedDrawerSize.value = current;
  try {
    userLocalStorage.setItem(
      windowStoreKey.value,
      JSON.stringify({ size: storedDrawerSize.value, maximized: storedDrawerMaximized.value }),
    );
  } catch {
    /* 隐私模式 / 配额满 */
  }
}

watch(visible, (open) => {
  if (open) {
    readStoredDrawerSize();
    // 最大化态由共享钩子在打开瞬间现读 localStorage 落位（getStoredMaximized），
    // 本 watcher 只同步尺寸记忆，不再重写 maximized
  } else if (windowStoreKey.value) {
    // 关闭时兜底落盘：visible 变假后 maximized 可能已被 koiClose 清零，
    // 故最大化态只认关窗前快照（persistDrawerStateOnClose 已写），这里只补尺寸不覆盖它
    persistDrawerSizeOnClose();
  }
}, { immediate: true });

/** 最大化切换即落盘（重开按上次形态恢复，同弹窗口径） */
watch(windowMaximized, () => {
  if (windowStoreKey.value && visible.value) saveStoredDrawerSize();
});

/** 多实例置顶：开启后才由本抽屉管理层级 */
const front = createKoiWindowFront();

/** 传给抽屉的层级：显式传了 zIndex 用它，开启置顶时用抬升后的层级，其余交自动分配 */
const effectiveZIndex = computed<number | undefined>(() => {
  if (props.zIndex !== undefined) return props.zIndex;
  return props.windowFront ? (front.z.value ?? undefined) : undefined;
});

/** 抽屉根元素（.el-drawer）；ref 落在 ElDrawer 组件实例上，根元素取 $el */
const drawerInstance = ref<{ $el?: HTMLElement } | null>(null);

function drawerEl(): HTMLElement | null {
  const target = drawerInstance.value?.$el as HTMLElement | undefined;
  if (target && typeof target.getBoundingClientRect === "function") return target;
  // 生产构建下组件实例的 $el 不一定是 DOM 元素（ref 落在实例上时可能是代理对象）：
  // 热区就挂在抽屉根下，直接按根类名取可达的那个 .koi-drawer-shell
  return document.querySelector<HTMLElement>(".koi-drawer-shell");
}

const windowWidth = ref(window.innerWidth);
const windowHeight = ref(window.innerHeight);

const handleResize = () => {
  windowWidth.value = window.innerWidth;
  windowHeight.value = window.innerHeight;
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
  // 拖拽中优先用临时尺寸（EP 只认 size 入参，松手后由 storedDrawerSize 接管）
  if (resizedDrawerSize.value !== null) return `${resizedDrawerSize.value}`;
  // 记忆宽度优先（与 props.size 同口径 clamp）；未存过就用 prop
  const stored = storedDrawerSize.value;
  if (stored === null) return baseDrawerSize.value;
  const isHorizontal = props.direction === "ltr" || props.direction === "rtl";
  if (isHorizontal) {
    if (windowWidth.value < 600) return "86%";
    if (stored > windowWidth.value) return "86%";
    if (stored > windowWidth.value * 0.9) return "90%";
  } else if (windowHeight.value < 600) {
    return "60%";
  }
  return `${stored}`;
});

/** 内侧边方向：rtl→西、ltr→东、ttb→南、btt→北（贴边那侧固定不动） */
function drawerResizeDir(): KoiResizeDir {
  switch (props.direction) {
    case "ltr":
      return "e";
    case "ttb":
      return "s";
    case "btt":
      return "n";
    default:
      return "w";
  }
}

/** 热区 aria 数值：当前生效尺寸（拖拽临时值优先，其次记忆/实测兜底）与缩放区间 */
function drawerResizeAria(): { now: number; min: number; max: number } {
  const horizontal = props.direction === "ltr" || props.direction === "rtl";
  const fallback = horizontal ? windowWidth.value : windowHeight.value;
  const now = resizedDrawerSize.value ?? storedDrawerSize.value ?? (() => {
    const parsed = parseFloat(String(props.size));
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : Math.round(fallback || 0);
  })();
  const floor = horizontal ? 320 : 200;
  const vp = horizontal ? windowWidth.value : windowHeight.value;
  const maxW = Math.min(props.maxSize || vp, vp);
  const minW = Math.min(Math.max(floor, props.minSize || 0), maxW);
  return { now: Math.round(now), min: minW, max: maxW };
}

const drawerResizeRect = ref<KoiResizeRect | null>(null);
const resizedDrawerSize = ref<number | null>(null);

const { isResizing: drawerResizing, onResizeStart: onDrawerResizeStart, onResizeKeydown: onDrawerResizeKeydown } = useKoiWindowResize({
  canResize: () => props.resizable && !drawerMaximized.value && visible.value,
  getElement: drawerEl,
  rect: drawerResizeRect,
  getAllowedDirs: () => [drawerResizeDir()],
  getMinWidth: () => (props.direction === "ltr" || props.direction === "rtl" ? props.minSize : undefined),
  getMinHeight: () => (props.direction === "ttb" || props.direction === "btt" ? props.minSize : undefined),
  getMaxWidth: () => (props.direction === "ltr" || props.direction === "rtl" ? props.maxSize : undefined),
  getMaxHeight: () => (props.direction === "ttb" || props.direction === "btt" ? props.maxSize : undefined),
  onMove: (rect, dir) => {
    const size = Math.round(dir === "e" || dir === "w" ? rect.width : rect.height);
    resizedDrawerSize.value = size;
    emit("resize", { width: rect.width, height: rect.height });
  },
  onEnd: (rect, dir) => {
    const size = Math.round(dir === "e" || dir === "w" ? rect.width : rect.height);
    resizedDrawerSize.value = size;
    storedDrawerSize.value = size;
    saveStoredDrawerSize();
    emit("resize-end", { width: rect.width, height: rect.height });
  },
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
 * 点在壳按钮上不触发；closeOnly（只剩关闭）时不做。
 */
function onHeaderDblClick(e: MouseEvent): void {
  if (!props.showMaximize || props.closeOnly) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest(".koi-shell-header-actions")) return;
  toggleMaximize();
}

/** 最大化拖动还原阈值（px）：标题位移任一轴越过此值即还原并切贴边跟手 */
const MAXIMIZED_DRAG_THRESHOLD = 28;
/** 最大化拖动位移（内联 transform；还原后清零交回 EP 贴边定位） */
const maximizedDragOffset = ref<{ x: number; y: number } | null>(null);
const maximizedDragging = ref(false);
let maximizedDragStart: { x: number; y: number } | null = null;
let maximizedDragActivated = false;

const maximizedDragEnabled = computed(() => props.dragOnMaximized !== false);

/** 最大化拖动位移内联样式：只在拖动中拼 transform（盖过 EP 的内联 width/left/top 争夺） */
const maximizedDragStyle = computed<CSSProperties | undefined>(() => {
  const o = maximizedDragOffset.value;
  if (!o || (o.x === 0 && o.y === 0)) return undefined;
  return { transform: `translate(${o.x}px, ${o.y}px)` };
});

function onMaximizedDragMove(e: PointerEvent | MouseEvent): void {
  if (!maximizedDragStart || !drawerMaximized.value) return;
  const dx = e.clientX - maximizedDragStart.x;
  const dy = e.clientY - maximizedDragStart.y;
  if (!maximizedDragActivated) {
    if (Math.abs(dx) < MAXIMIZED_DRAG_THRESHOLD && Math.abs(dy) < MAXIMIZED_DRAG_THRESHOLD) return;
    maximizedDragActivated = true;
    toggleMaximize();
    // 还原的同一拍：EP 还在 180ms 几何过渡中，本帧先把 transform 清掉避免双路叠加跳变；
    // 后续 move 继续以本次位移驱动（贴边态 transform 仍生效，直到松手清零）
    maximizedDragOffset.value = { x: dx, y: dy };
    return;
  }
  maximizedDragOffset.value = { x: dx, y: dy };
}

function onMaximizedDragEnd(): void {
  maximizedDragging.value = false;
  maximizedDragStart = null;
  maximizedDragActivated = false;
  maximizedDragOffset.value = null;
  document.removeEventListener("pointermove", onMaximizedDragMove);
  document.removeEventListener("pointerup", onMaximizedDragEnd);
  document.removeEventListener("pointercancel", onMaximizedDragEnd);
  document.removeEventListener("mousemove", onMaximizedDragMove);
  document.removeEventListener("mouseup", onMaximizedDragEnd);
  document.body.style.userSelect = "";
  document.body.style.cursor = "";
}

/**
 * 最大化态标题拖动还原：按住标题栏（非壳按钮区）、位移越过阈值即还原并跟手。
 * Obscura 只发 mouse 不发后续 pointermove/up，故 pointer 与 mouse 双监听（与缩放核心同口径）。
 */
function onMaximizedHeaderPointerDown(e: PointerEvent): void {
  if (!drawerMaximized.value || !maximizedDragEnabled.value || !visible.value) return;
  if (e.button !== 0) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest(".koi-shell-header-actions")) return;
  maximizedDragStart = { x: e.clientX, y: e.clientY };
  maximizedDragActivated = false;
  maximizedDragging.value = true;
  document.body.style.userSelect = "none";
  document.body.style.cursor = "move";
  document.addEventListener("pointermove", onMaximizedDragMove);
  document.addEventListener("pointerup", onMaximizedDragEnd);
  document.addEventListener("pointercancel", onMaximizedDragEnd);
  document.addEventListener("mousemove", onMaximizedDragMove);
  document.addEventListener("mouseup", onMaximizedDragEnd);
}

onBeforeUnmount(onMaximizedDragEnd);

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
  (e: "resize", payload: { width: number; height: number }): void;
  (e: "resize-end", payload: { width: number; height: number }): void;
}>();

function koiClose() {
  if (props.closeConfirm && !props.closeOnClickModal) {
    ElMessageBox.confirm("关闭后所有未保存内容将丢失，确认关闭？", "温馨提示", {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      type: "warning",
    })
      .then(() => {
        persistDrawerStateOnClose();
        visible.value = false;
        clearMinimized();
        clearMaximized();
        message.warning("已关闭");
      })
      .catch(() => {
        message.warning("已取消");
      });
  } else {
    persistDrawerStateOnClose();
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
  persistDrawerStateOnClose();
  visible.value = false;
  clearMinimized();
  clearMaximized();
}

function koiOpen() {
  visible.value = true;
}

function koiQuickClose() {
  persistDrawerStateOnClose();
  clearMinimized();
  clearMaximized();
  visible.value = false;
}

defineExpose({ koiOpen, koiClose, koiQuickClose });
</script>

<template>
  <ElDrawer
    ref="drawerInstance"
    :class="['koi-drawer-shell', drawerClass, { 'is-window-maximized': drawerMaximized, 'is-resizing': drawerResizing, 'is-maximized-dragging': maximizedDragging }]"
    :style="maximizedDragStyle"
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
      <div class="koi-drawer-custom-header" :class="{ 'is-maximized': drawerMaximized, 'is-dirty': hasUnsavedChanges, 'is-site': !icon }" @dblclick="onHeaderDblClick" @pointerdown="onMaximizedHeaderPointerDown">
        <div class="koi-drawer-heading">
          <div v-if="eyebrow || badge" class="koi-drawer-eyebrow">
            <span v-if="badge" class="koi-drawer-badge">{{ badge }}</span>
            <span v-if="eyebrow">{{ eyebrow }}</span>
          </div>
          <span class="koi-drawer-header-left">
            <span v-if="icon" class="koi-drawer-header-icon-wrap">
              <el-icon class="koi-drawer-header-icon"><component :is="icon" /></el-icon>
            </span>
            <span :id="titleId" :class="titleClass">{{ title }}</span>
            <span v-if="hasUnsavedChanges" class="koi-drawer-dirty-dot" role="img" aria-label="未保存" title="未保存" />
          </span>
          <p v-if="subtitle" class="koi-drawer-subtitle">{{ subtitle }}</p>
        </div>
        <KoiShellHeaderActions
          class="koi-drawer-actions"
          :is-maximized="drawerMaximized"
          :is-fullscreen="drawerMaximized"
          size="md"
          :show-minimize="!closeOnly"
          :show-maximize="!closeOnly && (showMaximize || showFullscreen)"
          :show-fullscreen="false"
          :close-only="closeOnly"
          @minimize="minimize"
          @toggle-maximize="toggleMaximize"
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
    <!-- 内侧边缩放热区：resizable 开启且非最大化时渲染（贴边那侧没有缩放语义） -->
    <div
      v-if="resizable && !drawerMaximized"
      class="koi-drawer-resize"
      :class="`koi-drawer-resize--${drawerResizeDir()}`"
      role="separator"
      tabindex="0"
      :aria-label="drawerResizeDir() === 'w' ? '缩放抽屉（西）' : drawerResizeDir() === 'e' ? '缩放抽屉（东）' : drawerResizeDir() === 'n' ? '缩放抽屉（北）' : '缩放抽屉（南）'"
      :aria-valuemin="drawerResizeAria().min"
      :aria-valuemax="drawerResizeAria().max"
      :aria-valuenow="drawerResizeAria().now"
      aria-orientation="vertical"
      @pointerdown="onDrawerResizeStart($event, drawerResizeDir())"
      @keydown="onDrawerResizeKeydown($event, drawerResizeDir())"
    />
  </ElDrawer>
  <KoiShellMinimizedDock
    :visible="minimized"
    :title="title"
    tooltip="恢复窗口"
    :stack-index="dockStackIndex"
    :dock-row="dockRow"
    :dock-id="dockId"
    :overflow-hidden="dockOverflowHidden"
    :overflow-count="dockOverflowCount"
    :overflow-expanded="dockOverflowExpanded"
    :has-unsaved-changes="hasUnsavedChanges"
    :dock-count="dockCount"
    @restore="restoreFromDock"
    @close="koiClose"
    @restore-all="restoreAllDocks"
    @toggle-overflow="toggleDockOverflow"
  />
</template>

<style scoped lang="scss">
.koi-drawer-custom-header {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-width: 0;

  /* 站点式头部（默认）：左侧 heading 纵向堆叠 eyebrow / title / subtitle，右侧放窗口动作 */
  .koi-drawer-heading {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    flex: 1;
    min-width: 0;
  }

  .koi-drawer-eyebrow {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
    font-size: var(--font-size-caption, 12px);
    color: var(--text-tertiary, var(--el-text-color-secondary));
    letter-spacing: 0.04em;
  }

  .koi-drawer-badge {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border: 1px solid var(--brand-300, var(--el-color-primary-light-5));
    border-radius: var(--radius-xs, 6px);
    background: var(--brand-50, var(--el-color-primary-light-9));
    color: var(--brand-600, var(--el-color-primary));
    font-family: var(--font-family-mono, ui-monospace, monospace);
    font-size: 10.5px;
    font-weight: 700;
    line-height: 1;
  }

  .koi-drawer-subtitle {
    margin: 4px 0 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--font-size-small, 13px);
    line-height: 1.4;
    color: var(--text-tertiary, var(--el-text-color-secondary));
  }

  /* 最大化视觉提示：标题栏左缘品牌色条（与弹窗同口径，最大化时出现、还原即消失） */
  &.is-maximized {
    &::before {
      content: "";
      display: block;
      position: absolute;
      left: -12px;
      top: 50%;
      width: 3px;
      height: 16px;
      transform: translateY(-50%);
      border-radius: var(--radius-xs, 2px);
      background: var(--rm-primary, var(--el-color-primary));
    }
  }

  .koi-drawer-dirty-dot {
    flex: 0 0 auto;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--rm-warning, var(--status-warning, var(--el-color-warning)));
  }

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
  .koi-drawer-header-left > .el-drawer__title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 站点式（默认无图标盒）头部：标题字重对齐站点 .xd-title（700） */
  &.is-site .koi-drawer-header-left > .el-drawer__title {
    font-weight: 700;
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
  padding: 16px 24px 14px;
  border-bottom: 1px solid var(--rm-border, var(--el-border-color-lighter));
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

/**
 * 默认水平抽屉：悬浮圆角卡片（对齐站点「JSON 解析」节点抽屉 .xd-drawer）——
 * 四周留 8px 间距 + 统一圆角（--rm-radius-xl=16px）+ 细边 + 投影。
 * 仅作用于 rtl / ltr 且非最大化态：
 *  - 最大化（is-window-maximized）自带 inset/radius，交给它，避免与 !important 打架；
 *  - ttb / btt 竖向抽屉保持贴边原样，不受影响；
 *  - 只改面板几何/圆角，不碰正文与输入框（避开输入边框红线）。
 */
.el-drawer.koi-drawer-shell.rtl:not(.is-window-maximized),
.el-drawer.koi-drawer-shell.ltr:not(.is-window-maximized) {
  top: 8px !important;
  bottom: 8px !important;
  height: auto !important;
  border: 1px solid var(--rm-border, var(--border-default));
  border-radius: var(--rm-radius-xl);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}
.el-drawer.koi-drawer-shell.rtl:not(.is-window-maximized) { right: 8px !important; }
.el-drawer.koi-drawer-shell.ltr:not(.is-window-maximized) { left: 8px !important; }

/* 缩放中：关掉尺寸过渡，避免尺寸变化比指针慢半拍 */
.el-drawer.koi-drawer-shell.is-resizing {
  transition: none !important;
}

/* 最大化拖动中：关掉几何过渡，位移实时跟手（还原瞬间不与 180ms 过渡叠加跳变） */
.el-drawer.koi-drawer-shell.is-maximized-dragging {
  transition: none !important;
}

/**
 * 内侧边缩放热区：贴在抽屉内缘（不向外偏移），四向按 direction 只开远离贴边的一边。
 * 热区宽度与弹窗同口径（5px 边、12px 两端让位角区）。
 */
.koi-drawer-resize {
  position: absolute;
  z-index: 20;
  touch-action: none;

  &:focus-visible {
    outline: 2px solid var(--rm-primary, var(--el-color-primary));
    outline-offset: -2px;
    box-shadow: var(--focus-ring, inset 0 0 0 3px var(--rm-primary, var(--el-color-primary)));
  }

  &--w {
    top: 0;
    bottom: 0;
    left: 0;
    width: 5px;
    cursor: ew-resize;
  }

  &--e {
    top: 0;
    right: 0;
    bottom: 0;
    width: 5px;
    cursor: ew-resize;
  }

  &--n {
    top: 0;
    right: 0;
    left: 0;
    height: 5px;
    cursor: ns-resize;
    /* EP 标题栏（__header）是流式块、没有定位上下文，会盖住贴在根顶边的热区；
       向下让出标题栏高度，热区落在标题栏下方的正文滚动区顶边（仍可命中） */
    margin-top: 68px;
  }

  &--s {
    right: 0;
    bottom: 0;
    left: 0;
    height: 5px;
    cursor: ns-resize;
  }
}

@media (prefers-reduced-motion: reduce) {
  .el-drawer.koi-drawer-shell,
  .el-drawer.koi-drawer-shell.is-window-maximized {
    transition: none;
  }
}
</style>
