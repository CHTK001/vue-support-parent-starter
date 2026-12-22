<script setup lang="ts">
/**
 * ReDialog koi 主题 —— 弹窗组件（KoiDialog 移植）
 *
 * 提供窗口壳能力：最小化浮标、最大化切换、关闭二次确认。
 * 使用方式与 default 主题对齐（v-model 控制显隐），
 * 额外支持 koi 专属能力：showWindowShell / fullscreen（@deprecated，已合并到最大化）/ footerHidden / embedded。
 *
 * <p>{@code embedded} 是内嵌渲染：不弹浮层（无遮罩、不 teleport、不定位），
 * 把标题 / 正文 / 底栏直接渲染在页面容器里，方便嵌进分栏或面板显示预览、
 * 查看器一类的组件；内嵌模式常驻渲染（不受 v-model 控制），显隐用 v-if。</p>
 */
import { ref, toRefs, computed, watch, onMounted, onUnmounted, onBeforeUnmount, type Component, type CSSProperties } from "vue";
import { ElDialog, ElButton } from "element-plus";
import "../../../shared/modern-vars.css";
import "../../../shared/overlay-shell.css";
import { Aim } from "@element-plus/icons-vue";
import { useKoiWindowShell, createKoiWindowFront } from "./useKoiWindowShell";
import {
  KOI_RESIZE_DIRS,
  koiResizeBounds,
  useKoiWindowResize,
  type KoiResizeDir,
  type KoiResizeRect,
} from "../../../shared/koiWindowResize";
import { koiWindowCascadeNext, koiCascadeOffset } from "../../../shared/koiWindowShell";
import KoiShellHeaderActions from "../../../shared/KoiShellHeaderActions.vue";
import KoiShellMinimizedDock from "../../../shared/KoiShellMinimizedDock.vue";
import ReDialogCloseFab from "../../CloseFab.vue";
import { userLocalStorage } from "../../../shared/userScopedStorage";

defineOptions({ name: "ReDialog", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 布局变体；bare 只保留边框并让内容占满正文。 */
    layout?: "el" | "modern" | "settings" | "bare";
    title?: string;
    /** 标题下方副标题（可选；不传则与历史渲染完全一致） */
    subtitle?: string;
    /** 标题栏图标（Element Plus 图标组件） */
    icon?: Component;
    width?: number | string;
    /** 距视口顶部的偏移，对应 el-dialog 的 top（如 6vh） */
    top?: string;
    /** 标题与页脚内容是否居中排列 */
    center?: boolean;
    /** 弹窗是否在视口中水平、垂直居中 */
    alignCenter?: boolean;
    /**
     * 是否可拖拽（默认 true：未传即可按住标题栏拖动）。
     *
     * <p>历史沿革：koi 版早期把 draggable 钉死为 true（所有弹窗头部都可拖，
     * 含不应拖的对话框），后改为受控 prop 默认 false；2026-10-28 依用户决策
     * 恢复为<b>默认 true</b>，与 default 主题一致 —— 需显式不可拖的弹窗
     * 传 {@code :draggable="false"}。element-plus 以 transform 位移，与
     * align-center 的 flex 居中兼容，两者可同时开启。</p>
     */
    draggable?: boolean;
    /**
     * 是否允许拖拽越出视口（透传 el-dialog 的 `overflow`）。
     *
     * <p><b>为什么需要它</b>：el-dialog 的 `useDraggable` 只在 `overflow` 为假时 clamp，
     * 位移上限 {@code maxTop = clientHeight - targetTop - (targetHeight < clientHeight ? targetHeight : 0)}，
     * 弹窗**略矮于视口**时这个上限约等于 0，表现就是 <b>拖不动</b>
     * （element-plus 2.14 的 `use-draggable/index.mjs`）。koi 弹窗多为近满高的配置面板，
     * 正好落在拖不动的区间。</p>
     *
     * <p>未传值时就等于 `overflow="false"`：弹窗只在拖到视口边后停止，不会拖出视口、也不会回弹；
     * 业务真要自由空间就显式传 <code>overflow="true"</code>（放开钳制，接受弹窗被拖出视口）。</p>
     */
    overflow?: boolean;
    height?: number;
    closeOnClickModal?: boolean;
    /** 自定义遮罩 class；组件会保留自己的隔离 class。 */
    modalClass?: string;
    /**
     * 是否按 Esc 关闭（对齐 el-dialog，默认 true）。
     *
     * <p>本变体 inheritAttrs 为 false，props 又没声明它，调用方传的
     * close-on-press-escape 会被静默丢弃，内层 el-dialog 永远用自己的默认 true ——
     * 全屏设计器（FlowDesignDialog）就是这样被一次 Esc 整个卸载的。基类 ReDialog
     * 早就声明并透传了该 prop，这里补齐。</p>
     */
    closeOnPressEscape?: boolean;
    confirmText?: string;
    cancelText?: string;
    destroyOnClose?: boolean;
    /**
     * @deprecated 全屏已合并到最大化，保留以兼容旧调用：传 true 打开时即最大化。
     */
    fullscreen?: boolean;
    loading?: boolean;
    /** 确认按钮忙态，与通用 ReDialog 对齐；旧 loading 仍然有效。 */
    confirmLoading?: boolean;
    /**
     * 底部区域（自带「确定/取消」按钮）控制，三态：
     *   - undefined（未传，新默认）：底部只在业务提供 #footer 插槽时渲染插槽内容，
     *     自带按钮默认不渲染；业务要自带按钮需显式传 footer-hidden="false"，
     *     或自己写 footer 插槽。
     *   - false：渲染自带「确定/取消」按钮（提供 #footer 插槽时插槽内容优先）—— 显式开启。
     *   - true：整个底部区域不渲染（即使有 #footer 插槽，与历史语义一致）。
     */
    footerHidden?: boolean;
    /**
     * 是否显示右上角关闭按钮（默认 true）。
     *
     * <p>与基类 ReDialog 对齐：业务传了自定义 #header 时，窗口壳不会被渲染，
     * 原生关闭按钮必须补上，否则弹窗只能靠底部「关闭」按钮兜底。</p>
     */
    showClose?: boolean;
    /** 是否显示右上角窗口壳操作区（收起 / 最大化 / 关闭） */
    showWindowShell?: boolean;
    /** 最小化按钮是否显示（默认仅关闭可见） */
    showMinimize?: boolean;
    /** @deprecated 全屏已合并到最大化；保留以兼容旧调用（传 false 不渲染最大化入口） */
    showFullscreen?: boolean;
    /** headless：隐藏标题栏，右上角圆形悬浮关闭按钮替代 */
    headless?: boolean;
    /**
     * 只留边框：不渲染标题栏、窗口壳操作区与底栏，正文零内边距吃满整个弹窗。
     * 供组件整体嵌入（如 ReFilePicker 自带标题条与底栏）——视觉上是一体边框。
     * 仍为浮层弹窗（有遮罩 / teleport / v-model 显隐），关闭由业务自己控制。
     */
    bare?: boolean;
    /**
     * 内嵌渲染：不弹浮层（无遮罩、不 teleport、不定位），把同一套标题 / 正文 / 底栏
     * 直接渲染在页面容器里，方便把预览、查看器、编辑器等组件嵌进分栏或面板显示。
     *
     * <p>内嵌模式是「容器」而不是「弹窗」：<b>常驻渲染、不受 v-model 控制</b>，
     * 需要显隐请用 {@code v-if}；同时不参与拖拽、最小化、最大化与缩放，
     * 也不注册窗口几何持久化。标题栏默认保留（可用 {@code #header} 改写），
     * 右上角壳按钮不渲染，业务自定义操作走 {@code #header-actions} 插槽。</p>
     */
    embedded?: boolean;
    /** 紧凑模式：减小弹窗内边距 */
    compact?: boolean;
    /**
     * 标题栏尺寸：`normal`（默认，原尺寸）| `small`（紧凑省空间）| `mini`（最小）。
     * 只影响标题栏高度、标题字号、图标与窗口壳按钮，不动正文和底栏。
     */
    headerSize?: "small" | "mini" | "normal";
    /** 是否显示标题栏与正文之间的分割线（默认显示）。 */
    showHeaderDivider?: boolean;
    /** 是否显示正文与页脚之间的分割线（默认显示）。 */
    showBodyDivider?: boolean;
    /** 页脚密度：四档高度，默认 small。 */
    footerSize?: "mini" | "small" | "normal" | "large";
    /**
     * 浮层层级（透传给 el-dialog 的 z-index）；不传则由 Element Plus 自动分配。
     *
     * <p>自动分配是按 <b>浮层被创建</b>的顺序递增（PopupManager.nextZIndex，2000 起），
     * 而不是按「谁在谁里面」——所以一个<b>从弹窗内部打开的子弹窗</b>完全可能拿到
     * 比它父弹窗更低的层级，被父弹窗整片盖住、点击全被吃掉。
     * 2026-10-02 在采集器产物（dist）实测：全屏设计器壳拿到 2011，而从它内部打开的
     * 「抽取字段」对话框只拿到 2005，于是字段表整片点不动（占位弹层打不开）。
     * 把<b>作为容器</b>的那层钉在基线（如 2000，恰好低于自动分配的首个值 2001），
     * 壳内的弹窗与浮层再按正常顺序往上叠，两种构建形态就一致了。</p>
     */
    zIndex?: number;
    /**
     * 是否允许从四条边 / 四个角缩放（默认 false）。
     *
     * <p>开启后弹窗第一次被缩放时会从 overlay 的居中流转成 `position: fixed` 自由定位，
     * 之后可按八个方向「对边固定」拉伸；关闭弹窗后恢复默认尺寸（要跨开合记忆尺寸就传
     * {@link resizeStorageKey}）。最大化状态下热区不渲染。</p>
     */
    resizable?: boolean;
    /** 缩放下限宽度（px，低于 320 按 320 算） */
    minWidth?: number;
    /** 缩放下限高度（px，低于 200 按 200 算） */
    minHeight?: number;
    /** 缩放上限宽度（px，0/未传按视口宽度） */
    maxWidth?: number;
    /** 缩放上限高度（px，0/未传按视口高度） */
    maxHeight?: number;
    /**
     * 尺寸记忆 key：传了才把缩放后的宽高写进 localStorage（`koi-dialog-size:<key>`），
     * 下次打开按记忆尺寸居中显示。不传即每次打开回到默认尺寸。
     */
    resizeStorageKey?: string;
    /**
     * 窗口位置持久化 key：传了才把弹窗的窗口几何（left / top / width / height）
     * 写进 localStorage（`koi-dialog-window:<key>`），下次打开按记忆位置显示。
     *
     * <p>开启后拖拽结束会把 el-dialog 的拖拽位移折进自由定位坐标再落盘，位置与缩放
     * 共用同一套自由定位模型；不传则维持「居中 + 拖拽位移」的原有行为。</p>
     */
    windowStorageKey?: string;
    /** 最大化按钮是否显示（默认不显示，业务显式开启） */
    showMaximize?: boolean;
    /** 打开时是否直接最大化 */
    maximize?: boolean;
    /**
     * 多实例置顶：开启后本窗口自己管理层级，打开与点击时抬到页面所有浮层之上。
     *
     * <p>不开启时层级仍由 Element Plus 自动分配，与开启前完全一致。开启后层级取自
     * 页面浮层的实测最大值 +1，因此会高于此后新打开的 Element Plus 浮层，属刻意取舍
     * （与 ReFloatWindow 的置顶口径一致）。</p>
     */
    windowFront?: boolean;
    /**
     * 是否有未保存改动（默认 false）：为真时标题旁显示脏点、最小化浮标标题前同步脏点，
     * 与 ReTabs/ReLayout 的 `dirty` 口径一致；抽屉的 `closeConfirm` 二次确认读的是另一条线，
     * 这里只负责展示标记，不改关闭行为。
     */
    hasUnsavedChanges?: boolean;
    /**
     * 多窗级联偏移（默认 false）：为真时本弹窗打开时按进程级打开序右下阶梯错位
     * （单步 24px、8 档回绕、钳回视口内），多次打开不再完全重叠。
     * 只在<b>自由定位</b>语境生效（带 `windowStorageKey` 记忆几何、或 `resizable` 记忆尺寸）：
     * 无几何记忆时保持 Element Plus 居中流原行为，不凭级联强行转自由定位，避免改变既有弹窗布局。
     * 已有记忆几何优先，级联只决定「没记过几何时落哪」。
     */
    cascade?: boolean;
  }>(),
  {
    title: "ReDialog",
    subtitle: "",
    icon: Aim,
    height: 0,
    width: 650,
    top: "",
    center: true,
    alignCenter: true,
    closeOnClickModal: false,
    modalClass: undefined,
    closeOnPressEscape: true,
    confirmText: "",
    cancelText: "",
    // 关闭即销毁浮层：项目里弹窗实例多，常驻 DOM 会让每次关闭后都留下一个
    // <div class="el-overlay">。需要保留内部状态的使用方显式传 :destroy-on-close="false"。
    destroyOnClose: true,
    fullscreen: false,
    loading: false,
    confirmLoading: false,
    draggable: true,
    // overflow：跟 draggable 无关——直接透传 props.overflow（el-dialog 自己按 globalConfig 决定 clamp），
    // 与 footerHidden 同理，必须给 default: undefined —— Boolean prop「未传且无默认值」
    // 会被 Vue 强转成 false，三态里的「未传」将永远不可达。
    overflow: undefined,
    // footerHidden 必须显式给 default: undefined —— Boolean prop「未传且无默认值」
    // 会被 Vue 强转成 false（runtime-core resolvePropValue: isAbsent && !hasDefault → false），
    // 三态里的「未传」将永远不可达；default: undefined 使 hasOwn(default) 成立、跳过强转。
    footerHidden: undefined,
    layout: "el",
    showClose: true,
    showWindowShell: true,
    showMinimize: false,
    // @deprecated 全屏已合并到最大化：保留 prop 兼容（默认 true 与旧行为一致），实际走最大化入口
    showFullscreen: true,
    headless: false,
    bare: false,
    embedded: false,
    compact: false,
    headerSize: "normal",
    showHeaderDivider: true,
    showBodyDivider: true,
    footerSize: "small",
    // 默认不传：交给 Element Plus 自动分配，等同于修复前的行为
    zIndex: undefined,
    // 缩放能力 opt-in：默认关闭，避免影响既有弹窗的居中/尺寸行为
    resizable: false,
    minWidth: 320,
    minHeight: 200,
    maxWidth: 0,
    maxHeight: 0,
    resizeStorageKey: "",
    windowStorageKey: "",
    showMaximize: false,
    maximize: false,
    windowFront: false,
    hasUnsavedChanges: false,
    cascade: false,
  },
);

/** layout="bare" 是对外语义名，bare 布尔属性保留为兼容别名。 */
const isBare = computed(() => props.bare || props.layout === "bare");

/** v-model 控制显隐（与 default 主题 API 对齐） */
const visible = defineModel<boolean>({ default: false });

/**
 * 本地可见性镜像：关闭时本地立即生效，不依赖父组件是否响应 update:modelValue
 * （防止 v-model 绑定只读 props 等错误用法——父不响应时弹窗也能关闭；父重新打开时再同步）
 */
const localOpen = ref(false);
watch(visible, (v) => { localOpen.value = v; }, { immediate: true });

const { loading, width, height } = toRefs(props);
const confirmBusy = computed(() => props.confirmLoading || loading.value);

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
} = useKoiWindowShell(visible, () => props.fullscreen, () => props.maximize, () =>
  props.windowStorageKey ? readWindowState().maximized : null,
{
  getContainer: () => dialogEl(),
  enabled: () => !props.embedded,
});

/**
 * 快捷键最小化：Ctrl/Cmd+M（带 showMinimize 配置时）。
 *
 * <p>与 Esc 关闭不同（后者走 el-dialog 原生语义），本条只补充「最小化」，
 * 避免与浏览器刷新（Ctrl+R）冲突。需要显式 prop 才生效，默认不拦截任何快捷键。</p>
 */
function onShellKeydown(e: KeyboardEvent): void {
  if (!localOpen.value || !props.showMinimize) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m") {
    e.preventDefault();
    minimize();
  }
}

/** 多实例置顶：开启后才由本窗口管理层级，未开启时层级仍交给 Element Plus */
const front = createKoiWindowFront();

/** 传给浮层的层级：显式传了 zIndex 用它，开启置顶时用抬升后的层级，其余交自动分配 */
const effectiveZIndex = computed<number | undefined>(() => {
  if (props.zIndex !== undefined) return props.zIndex;
  return props.windowFront ? (front.z.value ?? undefined) : undefined;
});

/**
 * localOpen 与 visible 双向闭环：
 * el-dialog 内部关闭（ESC / 遮罩 / v-model）只更新 localOpen，
 * 这里把状态回传父级 v-model。
 *
 * <p>注意：最小化（minimize()）走的是同一条链（visible=false → localOpen=false），
 * 但此时浮标是必须留存的目标：清理最小化停靠由 koiClose() / koiCancel() /
 * koiQuickClose() 显式负责，这里一旦 clearMinimized() 就会把刚渲染的浮标
 * 清盘（v-if 求出到 v-if 求入，只经过一个 tick）。</p>
 */
watch(localOpen, (v) => {
  visible.value = v;
});

/**
 * ElDialog 挂载标记：koi 壳默认 destroy-on-close，而 Element Plus 关闭后只销毁
 * 弹窗内容，遮罩（.el-overlay）用 v-show 控制、会一直留在 body —— 项目里弹窗
 * 实例多，开一轮下来每只弹窗都在 DOM 里攒一个空遮罩。这里在关闭动画结束后
 * 把整个 ElDialog 卸载，遮罩随实例一起销毁；需要保留内部状态的使用方显式传
 * :destroy-on-close="false"，此时不走卸载、维持原行为。
 */
const elMounted = ref(false);
watch(localOpen, (v) => { if (v) elMounted.value = true; }, { immediate: true });



/**
 * 拖拽结束后至少留在视口内的像素数（保证头部仍可见、可再次抓取）。
 *
 * @see onDocumentMouseUp
 */
const DRAG_KEEP_VISIBLE = 56;

/**
 * 传给 el-dialog 的 `overflow`：显式配置优先，不传时默认 `false`。
 *
 * <p>el-dialog 的 `useDraggable` 只会在 `overflow` 为假时对位移做视口钳制（拖到视口边就
 * 停、不越出视口）；ReDialog 也只在近满高弹窗的低效钳制区，才需要业务显式传
 * <code>overflow="true"</code> 放开钳制。此前「未传则跟随 {@link draggable}」等同于
 * 默认放开钳制，也即弹窗会随鼠标跑到视口外 — 这就是 ReDialog（el-dialog 壳）能拖出
 * 可视区域的原因。</p>
 *
 * <p>放开钳制后的兜底（{@link onDocumentMouseUp} 的
 * {@code DRAG_KEEP_VISIBLE} + {@code resetPosition}）是为显式传 `overflow` 的业务留的；
 * 默认钳制状态下弹窗到视口边就停，用不到它。</p>
 */
const effectiveOverflow = computed<boolean>(() => props.overflow ?? false);

/** el-dialog 实例句柄（取弹窗 DOM / 调 resetPosition） */
const dialogInstance = ref<DialogExposed | null>(null);

/**
 * ElDialog 通过 `defineExpose` 暴露的成员（这里只声明用到的两个）。
 *
 * <p>element-plus 的 `dialog.vue` 里 {@code __expose({ visible, dialogContentRef, resetPosition, handleClose })}，
 * 且 `expose` 经 `proxyRefs` 包装，故 {@code dialogContentRef} 取到的是已解包的 dialog-content
 * 组件实例（其 `$el` 即 `.el-dialog` 元素），不是 Ref。</p>
 */
interface DialogExposed {
  /** 内部 dialog-content 组件实例；其 $el 即 .el-dialog 元素 */
  dialogContentRef?: { $el?: HTMLElement } | null;
  /** 把拖拽位移归零（同时清掉 useDraggable 内部的 offset 记账） */
  resetPosition?: () => void;
}

/**
 * 拖拽结束兜底：被拖到视口外的弹窗拉回原价，保证永远抓得到。
 *
 * <p>在业务 <b>显式放开 {@link effectiveOverflow}</b> 的前提下，弹窗才被允许被拖到任意位置，以致
 * 拖出视口而无法再抓到。这里在每次 mouseup 后检查四个方向：只要有任一边界越出「保留区」，
 * 就用官方 {@code resetPosition} 归零。</p>
 *
 * <p>为什么用官方 {@code resetPosition} 而不是自己改写 {@code transform}：
 * `useDraggable` 内部维护了自己的 offset 记账，外部直接改样式会与它分叉，
 * 下一次拖拽弹窗会先跳一下。</p>
 */
function onDocumentMouseUp(): void {
  if (!props.draggable) return;
  const el = dialogEl();
  if (!el) return;

  // 拖到视口顶边 = 最大化（与桌面窗口一致；仅在开启最大化按钮时生效，
  // 放下时标题贴到顶边 0~2px 才算「拖顶」）。已最大化时跳过（它没有拖拽语义）。
  if (
    props.showMaximize
    && !props.headless
    && !dialogMaximized.value
    && localOpen.value
  ) {
    const dragRect = el.getBoundingClientRect();
    if (dragRect.top <= 2) {
      toggleMaximize();
      return;
    }
  }

  // 位置持久化开启：拖拽结束把位移折进自由定位坐标并落盘（位置与缩放共用同一套模型）
  if (props.windowStorageKey) {
    if (!localOpen.value) return;
    syncFreeRectFromDom();
    // 未放开 overflow 时把窗口收回视口内，保证下次仍抓得到（放开时尊重业务自由摆放）
    if (!effectiveOverflow.value) clampFreeRectIntoView();
    saveWindowRect();
    return;
  }

  if (!effectiveOverflow.value) return;

  const rect = el.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const lost =
    rect.right < DRAG_KEEP_VISIBLE ||
    rect.left > vw - DRAG_KEEP_VISIBLE ||
    rect.bottom < DRAG_KEEP_VISIBLE ||
    rect.top > vh - DRAG_KEEP_VISIBLE;
  if (!lost) return;
  dialogInstance.value?.resetPosition?.();
}

/** 元素当前是否以非零尺寸呈现（display:none / 未挂载均视为否） */
function isShown(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * 是否存在会抢先消费 Esc 的「更上层」浮层。
 *
 * <p>两类：① select 下拉、日期 / 时间 / 级联面板这类挂在 body 的浮层 —— Esc 应先关它们；
 * ② 比本弹窗更晚压上来的其它遮罩（嵌套子弹窗、MessageBox）—— Esc 属于最上层的那一个。
 * 本弹窗自己的遮罩不算。</p>
 */
function hasEscConsumerAbove(): boolean {
  const myOverlay = dialogEl()?.closest(".el-overlay");
  const myZ = myOverlay ? Number.parseFloat(getComputedStyle(myOverlay).zIndex) || 0 : 0;
  for (const sel of [".el-select-dropdown", ".el-picker-panel", ".el-time-panel", ".el-cascader__dropdown"]) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      if (isShown(el)) return true;
    }
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(".el-overlay"))) {
    if (el === myOverlay || !isShown(el)) continue;
    if ((Number.parseFloat(getComputedStyle(el).zIndex) || 0) > myZ) return true;
  }
  return false;
}

/**
 * Esc 关闭兜底：与 el-select 交互过后焦点停在 .el-select__input 上，此时按 Esc
 * 会被 select 的输入框在 target 阶段消费（并阻止冒泡），ElDialog 的 focus-trap
 * 与 document 冒泡期监听都收不到 —— 服务管理页验收实测：操作日志弹窗里点过一次
 * 筛选下拉，Esc 就关不掉弹窗了。因此这里必须用**捕获阶段**的 document 监听，
 * 抢在 select 消费之前决策：允许 Esc 关闭且没有更上层浮层时，直接把 localOpen
 * 置假，走与 el-dialog v-model 相同的关闭链路（父级 v-model 同步、关闭动画与
 * closed 事件照常）。
 *
 * <p>有更上层浮层（下拉 / 日期面板 / 嵌套弹窗）时让位：Esc 先关它们。</p>
 */
function onDocumentKeydown(e: KeyboardEvent): void {
  if (e.key !== "Escape" || !localOpen.value || !props.closeOnPressEscape) return;
  if (hasEscConsumerAbove()) return;
  localOpen.value = false;
}

/** 弹窗打开期间才监听 document 上的 mouseup / keydown（关闭即摘，避免常驻全局监听） */
watch(visible, (open) => {
  if (typeof document === "undefined") return;
  if (open) {
    document.addEventListener("mouseup", onDocumentMouseUp);
    document.addEventListener("keydown", onDocumentKeydown, true);
    document.addEventListener("keydown", onShellKeydown, true);
    document.addEventListener("pointerdown", onDocumentPointerDown, true);
    // 几何记忆：windowStorageKey 自带宽高与最大化态、优先级最高；其次才是 resizeStorageKey 的纯尺寸记忆
    const windowState = props.windowStorageKey ? readWindowState() : null;
    const storedRect = windowState?.rect ?? null;
    if (storedRect) {
      const vp = viewportSize();
      const storedWidth = Math.min(storedRect.width, vp.width);
      const storedHeight = Math.min(storedRect.height, vp.height);
      freeRect.value = {
        width: storedWidth,
        height: storedHeight,
        left: clampValue(storedRect.left, 0, Math.max(0, vp.width - storedWidth)),
        top: clampValue(storedRect.top, 0, Math.max(0, vp.height - storedHeight)),
      };
    } else if (props.resizable) {
      const stored = readSize();
      if (stored) {
        const { minW, minH, maxW, maxH } = koiResizeBounds({
          minWidth: props.minWidth,
          minHeight: props.minHeight,
          maxWidth: props.maxWidth,
          maxHeight: props.maxHeight,
        });
        const base = centerRect(
          clampValue(stored.width, minW, maxW),
          clampValue(stored.height, minH, maxH),
        );
        // 级联：记忆尺寸无记忆几何时按打开序右下错位（中心起点 + 档位偏移，仍钳回视口）
        if (props.cascade) {
          const off = koiCascadeOffset(koiWindowCascadeNext(), base, viewportSize());
          freeRect.value = {
            width: base.width,
            height: base.height,
            left: clampValue(base.left + off.left, 0, Math.max(0, viewportSize().width - base.width)),
            top: clampValue(base.top + off.top, 0, Math.max(0, viewportSize().height - base.height)),
          };
        } else {
          freeRect.value = base;
        }
      } else if (props.cascade) {
        // 无任何记忆但业务显式开启级联：用默认宽高居中起步再错位（业务自选，不默认改布局）
        const numericW = typeof width.value === "number" ? width.value : Number.parseFloat(String(width.value));
        const w = Number.isFinite(numericW) && numericW > 0 ? numericW : 650;
        const h = height.value && height.value > 0 ? height.value : 320;
        const vp = viewportSize();
        const baseW = Math.min(w, vp.width);
        const baseH = Math.min(h, vp.height);
        const base = centerRect(baseW, baseH);
        const off = koiCascadeOffset(koiWindowCascadeNext(), base, vp);
        freeRect.value = {
          width: base.width,
          height: base.height,
          left: clampValue(base.left + off.left, 0, Math.max(0, vp.width - base.width)),
          top: clampValue(base.top + off.top, 0, Math.max(0, vp.height - base.height)),
        };
      }
    } else if (props.cascade) {
      // 未开 resizable 但业务显式要级联：同上以默认尺寸居中起步错位
      const numericW = typeof width.value === "number" ? width.value : Number.parseFloat(String(width.value));
      const w = Number.isFinite(numericW) && numericW > 0 ? numericW : 650;
      const h = height.value && height.value > 0 ? height.value : 320;
      const vp = viewportSize();
      const baseW = Math.min(w, vp.width);
      const baseH = Math.min(h, vp.height);
      const base = centerRect(baseW, baseH);
      const off = koiCascadeOffset(koiWindowCascadeNext(), base, vp);
      freeRect.value = {
        width: base.width,
        height: base.height,
        left: clampValue(base.left + off.left, 0, Math.max(0, vp.width - base.width)),
        top: clampValue(base.top + off.top, 0, Math.max(0, vp.height - base.height)),
      };
    }
    // 最大化态记忆由共享钩子在打开瞬间现读 localStorage 落位（getStoredMaximized），
    // 本 watcher 只负责几何记忆；maximized 不在此重写（避免与钩子值打架）
    // 多实例置顶：打开即抬到页面所有浮层之上
    if (props.windowFront) front.raise();
  } else {
    document.removeEventListener("mouseup", onDocumentMouseUp);
    document.removeEventListener("keydown", onDocumentKeydown, true);
    document.removeEventListener("keydown", onShellKeydown, true);
    document.removeEventListener("pointerdown", onDocumentPointerDown, true);
  }
}, { immediate: true });

/** 最大化态变化时同步落盘（重开按上次形态恢复） */
watch(windowMaximized, () => {
  if (props.windowStorageKey && localOpen.value) saveWindowRect();
});

onBeforeUnmount(() => {
  if (typeof document !== "undefined") {
    document.removeEventListener("mouseup", onDocumentMouseUp);
    document.removeEventListener("keydown", onDocumentKeydown, true);
    document.removeEventListener("keydown", onShellKeydown, true);
    document.removeEventListener("pointerdown", onDocumentPointerDown, true);
  }
});

const windowWidth = ref(window.innerWidth);
const windowHeight = ref(window.innerHeight);

/** 最大化生效态（全屏已合并到最大化，直接取最大化状态） */
const dialogMaximized = computed(() => windowMaximized.value);

/**
 * 最大化几何：视口内缩 16px，与 ReFloatWindow 的最大化口径一致
 * （圆角与阴影保留，仍看得出是「窗口」而不是铺满全屏）。
 */
const MAXIMIZE_INSET = 16;

const maximizeRect = computed(() => {
  if (!dialogMaximized.value) return null;
  return {
    left: MAXIMIZE_INSET,
    top: MAXIMIZE_INSET,
    width: Math.max(0, windowWidth.value - MAXIMIZE_INSET * 2),
    height: Math.max(0, windowHeight.value - MAXIMIZE_INSET * 2),
  };
});

/**
 * 进入最大化前的自由矩形备份：还原时回到备份几何，而不是居中默认尺寸。
 * 只在经历过业务尺寸（自由定位/记忆尺寸）时非空；从未进自由定位时备份为空，还原走居中。
 */
const preMaximizeRect = ref<{ left: number; top: number; width: number; height: number } | null>(null);

/**
 * 监听最大化/全屏切换，翻转为最大化瞬间把当前自由矩形存一份（非自由定位时存 null）；
 * 还原时若备份存在则恢复备份，否则保持居中既有行为。
 */
watch(dialogMaximized, (max) => {
  if (max) {
    preMaximizeRect.value = freeRect.value ? { ...freeRect.value } : null;
  } else if (preMaximizeRect.value && localOpen.value) {
    freeRect.value = { ...preMaximizeRect.value };
    preMaximizeRect.value = null;
  }
});

const dialogWidth = computed(() => {
  const maximizedRect = maximizeRect.value;
  // 缩放与最大化后的尺寸是精确 px（已按视口钳制过），不再走响应式百分比兜底
  if (maximizedRect) return `${maximizedRect.width}px`;
  if (freeRect.value) return `${freeRect.value.width}px`;
  if (windowWidth.value < 600) return "90%";
  const numericWidth = typeof width.value === "number" ? width.value : Number.parseFloat(String(width.value));
  // CSS 函数（min() / clamp() / calc()）没有可解析的数值，交给浏览器自己算。
  // 旧写法 parseFloat 得 NaN 后回落 windowWidth，会让 min(500px, 92vw) 这类声明
  // 被误判成「比视口还宽」而整条变成 95%，弹窗在桌面端铺满一屏。
  if (Number.isNaN(numericWidth)) return width.value;
  if (numericWidth > windowWidth.value) return "90%";
  if (numericWidth > windowWidth.value * 0.95) return "95%";
  return width.value;
});

/* ==================== 边缘 / 四角缩放 ==================== */

/**
 * 自由尺寸：非空时弹窗脱离 overlay 的居中流，按 left/top/width/height 定位。
 *
 * <p>为什么必须脱离居中流：`align-center` 把 `.el-dialog` 放在 `display:flex` 的容器里当
 * flex item，此时 `left/top` 完全不生效，只有右下角能对准指针；西/北边一拖就是反方向漂。
 * 转成 `position: fixed` 后八个方向才能做到「对边固定、被拖边跟手」。</p>
 */
const freeRect = ref<KoiResizeRect | null>(null);

function clampValue(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), Math.max(min, max));
}

/** 弹窗根元素（.el-dialog） */
function dialogEl(): HTMLElement | null {
  return (dialogInstance.value?.dialogContentRef?.$el as HTMLElement | undefined) ?? null;
}

function viewportSize(): { width: number; height: number } {
  return {
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  };
}

/** 尺寸持久化 key（传了 resizeStorageKey 才记忆） */
const resizeStoreKey = computed(() => (props.resizeStorageKey ? `koi-dialog-size:${props.resizeStorageKey}` : ""));

/** 窗口几何持久化 key（传了 windowStorageKey 才记忆） */
const windowStoreKey = computed(() => (props.windowStorageKey ? `koi-dialog-window:${props.windowStorageKey}` : ""));

/** 落盘窗口几何（left / top / width / height 与最大化态，自由定位坐标） */
function saveWindowRect(): void {
  if (!windowStoreKey.value) return;
  try {
    const rect = freeRect.value;
    userLocalStorage.setItem(
      windowStoreKey.value,
      JSON.stringify({
        left: rect?.left ?? null,
        top: rect?.top ?? null,
        width: rect?.width ?? null,
        height: rect?.height ?? null,
        maximized: windowMaximized.value,
      }),
    );
  } catch {
    /* 隐私模式 / 配额满：留不下就按默认位置打开 */
  }
}

/** 读回窗口几何与最大化态；脏数据当没存过。maximized 为 null 表示「无记忆」，由共享钩子回落 prop 初值 */
function readWindowState(): { rect: { left: number; top: number; width: number; height: number } | null; maximized: boolean | null } {
  if (!windowStoreKey.value) return { rect: null, maximized: null };
  try {
    const raw = userLocalStorage.getItem(windowStoreKey.value);
    if (!raw) return { rect: null, maximized: null };
    const parsed = JSON.parse(raw) as {
      left?: unknown; top?: unknown; width?: unknown; height?: unknown; maximized?: unknown;
    };
    const rect =
      typeof parsed?.left === "number" &&
      typeof parsed?.top === "number" &&
      typeof parsed?.width === "number" &&
      typeof parsed?.height === "number"
        ? { left: parsed.left, top: parsed.top, width: parsed.width, height: parsed.height }
        : null;
    return { rect, maximized: typeof parsed?.maximized === "boolean" ? parsed.maximized : null };
  } catch {
    /* 脏数据当没存过 */
    return { rect: null, maximized: null };
  }
}

/** 读回窗口几何；脏数据当没存过（兼容只记几何的旧数据） */
function readWindowRect(): { left: number; top: number; width: number; height: number } | null {
  return readWindowState().rect;
}

/**
 * 读取元素当前的 transform 位移。
 *
 * <p>el-dialog 的拖拽位移写在 `transform` 上，而自由定位的坐标只认 left/top；
 * 两者叠加会让弹窗反向漂，所以折算前必须先把它读出来。</p>
 */
function readTransform(el: HTMLElement): { x: number; y: number } {
  const raw = el.style.transform || getComputedStyle(el).transform;
  const match = /^matrix\(([^)]+)\)$/.exec(raw);
  if (!match) return { x: 0, y: 0 };
  const parts = match[1].split(",").map((part) => Number.parseFloat(part.trim()));
  return { x: parts[4] ?? 0, y: parts[5] ?? 0 };
}

/**
 * 把拖拽位移折进自由定位坐标。
 *
 * <p>left/top 按「实测矩形减去当前 transform」计算，折算完再调官方 {@code resetPosition}
 * 清掉 el-dialog 自己的位移记账 —— 清完之后视觉位置不变，下一次拖拽也不会先跳一下。</p>
 */
function syncFreeRectFromDom(): void {
  const el = dialogEl();
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const { x, y } = readTransform(el);
  freeRect.value = {
    left: Math.round(rect.left - x),
    top: Math.round(rect.top - y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
  dialogInstance.value?.resetPosition?.();
}

function saveSize(size: { width: number; height: number }): void {
  if (!resizeStoreKey.value) return;
  try {
    userLocalStorage.setItem(resizeStoreKey.value, JSON.stringify(size));
  } catch {
    /* 隐私模式 / 配额满：留不下就按默认尺寸打开 */
  }
}

function readSize(): { width: number; height: number } | null {
  if (!resizeStoreKey.value) return null;
  try {
    const raw = userLocalStorage.getItem(resizeStoreKey.value);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { width?: unknown; height?: unknown };
    if (typeof parsed?.width === "number" && typeof parsed?.height === "number") {
      return { width: parsed.width, height: parsed.height };
    }
  } catch {
    /* 脏数据当没存过 */
  }
  return null;
}

/** 按尺寸在视口居中摆放（记忆尺寸恢复时用） */
function centerRect(width: number, height: number): { left: number; top: number; width: number; height: number } {
  const vp = viewportSize();
  return {
    left: Math.max(0, Math.round((vp.width - width) / 2)),
    top: Math.max(0, Math.round((vp.height - height) / 2)),
    width,
    height,
  };
}

/**
 * 把自由定位矩形收回视口内（位置持久化且未放开 overflow 时使用）。
 *
 * <p>钳制口径与非持久化分支统一：四边至少留 {@code DRAG_KEEP_VISIBLE}（56px）可见，
 * 标题栏始终能抓到；窗口比视口还大时让视口赢（下限钳到 0）。此前持久化分支是
 * 「整窗收回」，与非持久化分支的「整窗丢失才回位」不一致，本轮统一为此口径。</p>
 */
function clampFreeRectIntoView(): void {
  const rect = freeRect.value;
  if (!rect) return;
  const vp = viewportSize();
  const keep = Math.min(DRAG_KEEP_VISIBLE, vp.width, vp.height);
  freeRect.value = {
    width: rect.width,
    height: rect.height,
    left: clampValue(rect.left, keep - rect.width, Math.max(keep - rect.width, vp.width - keep)),
    top: clampValue(rect.top, keep - rect.height, Math.max(keep - rect.height, vp.height - keep)),
  };
}

const { isResizing, onResizeStart, onResizeKeydown } = useKoiWindowResize({
  canResize: () => props.resizable && !dialogMaximized.value,
  getElement: dialogEl,
  // 先归零 el-dialog 的拖拽位移：进入自由定位后 left/top 是唯一坐标来源，
  // 留着 useDraggable 的 transform 会和 left/top 叠加，缩放时整块弹窗反向漂
  beforeResize: () => dialogInstance.value?.resetPosition?.(),
  rect: freeRect,
  getAllowedDirs: () => KOI_RESIZE_DIRS,
  getMinWidth: () => props.minWidth,
  getMinHeight: () => props.minHeight,
  getMaxWidth: () => props.maxWidth,
  getMaxHeight: () => props.maxHeight,
  onMove: (rect) => emit("resize", { width: rect.width, height: rect.height }),
  onEnd: (rect) => {
    saveSize({ width: rect.width, height: rect.height });
    saveWindowRect();
    emit("resize-end", { width: rect.width, height: rect.height });
  },
});

/** 弹窗当前生效宽高（热区 aria-valuenow 取值：自由定位优先，高度未显式传时读实测布局高） */
const dialogAriaSize = computed(() => {
  const rect = maximizeRect.value ?? freeRect.value;
  if (rect) return { width: Math.round(rect.width), height: Math.round(rect.height) };
  const numericWidth = typeof width.value === "number" ? width.value : Number.parseFloat(String(width.value));
  let measuredHeight = 0;
  if (!height.value) {
    const el = dialogEl();
    if (el) measuredHeight = Math.round(el.getBoundingClientRect().height);
  }
  return {
    width: Number.isFinite(numericWidth) && numericWidth > 0 ? Math.round(numericWidth) : 0,
    height: height.value ? Math.round(height.value) : measuredHeight,
  };
});

function dialogResizeAria(dir: KoiResizeDir): { now: number; min: number; max: number } {
  const bounds = koiResizeBounds({
    minWidth: props.minWidth,
    minHeight: props.minHeight,
    maxWidth: props.maxWidth,
    maxHeight: props.maxHeight,
  });
  const horizontal = dir.includes("e") || dir.includes("w");
  // now 钳到 [min,max] 内：未显式传 height 时实测高可小于缩放下限（如 119 < 200），
  // aria-valuenow 小于 aria-valuemin 会被读屏器判为非法值
  if (horizontal) {
    return { now: Math.min(Math.max(dialogAriaSize.value.width, bounds.minW), bounds.maxW), min: bounds.minW, max: bounds.maxW };
  }
  return { now: Math.min(Math.max(dialogAriaSize.value.height, bounds.minH), bounds.maxH), min: bounds.minH, max: bounds.maxH };
}

/** 弹窗根元素的自由定位样式（非缩放/最大化态返回 undefined，交回 ElDialog 自己管） */
const shellStyle = computed<CSSProperties | undefined>(() => {
  const rect = maximizeRect.value ?? freeRect.value;
  if (!rect) return undefined;
  return {
    position: "fixed",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    // 内联覆盖 element 的 --el-dialog-margin-top 与 koi 壳的 94vh 上限
    margin: "0",
    maxHeight: "none",
  };
});

/** 内容区：自由尺寸 / 最大化下放开 height 上限，让中间剩余空间自己撑开并内部滚动 */
const contentWrapperStyle = computed<CSSProperties>(() => {
  if (freeRect.value || maximizeRect.value) return { maxHeight: "none" };
  return !height.value ? { height: "auto" } : { maxHeight: `${height.value}px` };
});

function handleResize() {
  windowWidth.value = window.innerWidth;
  windowHeight.value = window.innerHeight;
  // 视口变小后把自由尺寸的弹窗拉回可见区（否则会整块落在视口外，再也抓不到）
  const rect = freeRect.value;
  if (!rect) return;
  const vp = viewportSize();
  const nextWidth = Math.min(rect.width, vp.width);
  const nextHeight = Math.min(rect.height, vp.height);
  freeRect.value = {
    width: nextWidth,
    height: nextHeight,
    left: clampValue(rect.left, 0, vp.width - nextWidth),
    top: clampValue(rect.top, 0, vp.height - nextHeight),
  };
}

onMounted(() => window.addEventListener("resize", handleResize));
onUnmounted(() => window.removeEventListener("resize", handleResize));

const emit = defineEmits<{
  (e: "confirm"): void;
  (e: "ok"): void;
  (e: "cancel"): void;
  /**
   * 生命周期事件：显式声明并从内部 ElDialog 转发。
   *
   * <p>不声明时这些监听器留在 `$attrs` 里、靠 `<ElDialog v-bind="$attrs">` 透传，
   * 能工作但属隐式依赖；声明后由本组件负责转发，语义与 LDialog 的
   * open/close/closed 一致，从 LDialog 迁过来的页面不必改监听器。</p>
   *
   * <p><b>注意</b>：声明会把这些监听器从 `$attrs` 摘走，所以下面必须在 ElDialog
   * 上显式 emit，否则等于把事件丢掉。</p>
   */
  (e: "open"): void;
  (e: "close"): void;
  (e: "closed"): void;
  /** 缩放过程中持续触发（自由尺寸，px） */
  (e: "resize", payload: { width: number; height: number }): void;
  /** 缩放结束（松手）时触发，可用于业务侧持久化 */
  (e: "resize-end", payload: { width: number; height: number }): void;
}>();

function koiClose() {
  localOpen.value = false;
  visible.value = false;
  clearMinimized();
}

/** 点击窗口即抬到最前（仅开启 windowFront 时生效，未开启不接管层级） */
function onWindowActivate(): void {
  if (props.windowFront) front.raise();
}

/**
 * 双击标题栏 = 最大化 / 还原（桌面窗口惯例）。
 *
 * <p>点在壳按钮上不触发；全屏、headless、未开启最大化时不做，避免和拖拽手势打架
 * （双击本身不会移动窗口，el-dialog 的拖拽只在按住移动时生效）。</p>
 */
function onHeaderDblClick(e: MouseEvent): void {
  if (!props.showMaximize || props.headless) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest(".koi-shell-header-actions")) return;
  toggleMaximize();
}

/**
 * 文档捕获阶段的按下监听：点在本弹窗内部才抬层级。
 *
 * <p>el-dialog 不对外 emit mousedown，绑定在组件上只会变成 attrs 透传到根元素；
 * 而弹窗本体可能被别的高层浮层压住，捕获阶段先决策才能「点谁谁上来」。</p>
 */
function onDocumentPointerDown(e: PointerEvent): void {
  if (!props.windowFront || !localOpen.value) return;
  const el = dialogEl();
  if (!el) return;
  if (e.target instanceof Node && el.contains(e.target)) onWindowActivate();
}

function koiConfirm() {
  if (confirmBusy.value) return;
  // 通用版 ReDialog 发 ok，koi 版历史只发 confirm：两个都发，页面两种写法才能都生效
  emit("ok");
  emit("confirm");
}

function koiCancel() {
  emit("cancel");
  localOpen.value = false;
  visible.value = false;
  clearMinimized();
}

/** 编程式打开 */
function koiOpen() {
  visible.value = true;
}

/** 编程式快速关闭（跳过二次确认） */
function koiQuickClose() {
  clearMinimized();
  localOpen.value = false;
  visible.value = false;
}

/** ElDialog 关闭动画结束：卸载整个弹窗（含遮罩），并把 closed 转发给业务 */
function handleDialogClosed() {
  if (props.destroyOnClose) elMounted.value = false;
  // 位置持久化：关闭前最后落一次盘（最小化同样走这条链路）
  if (props.windowStorageKey) saveWindowRect();
  // 关掉即回到默认尺寸（要跨开合记忆尺寸请传 resizeStorageKey / windowStorageKey）
  freeRect.value = null;
  clearMaximized();
  emit("closed");
}

defineExpose({ koiOpen, koiClose, koiQuickClose });
</script>

<template>
  <!-- 内嵌渲染：不弹浮层（无遮罩 / 不 teleport），把同一套标题 / 正文 / 底栏
       直接渲染在页面容器里，方便把预览、查看器等组件嵌进分栏或面板显示。 -->
  <div
    v-if="embedded"
    v-bind="$attrs"
    class="koi-dialog-embed"
    :class="{
      'is-headless': headless,
      'koi-dialog-compact': compact,
      'koi-dialog-header-small': headerSize === 'small',
      'koi-dialog-header-mini': headerSize === 'mini',
      'koi-dialog-hide-header-divider': !showHeaderDivider,
      'koi-dialog-hide-body-divider': !showBodyDivider,
      [`koi-dialog-footer-${footerSize}`]: true,
    }"
  >
    <header v-if="!headless" class="koi-dialog-embed__header">
      <slot name="header">
        <div class="koi-dialog-custom-header">
          <span class="koi-dialog-header-left">
            <span v-if="icon" class="koi-dialog-header-icon-wrap">
              <el-icon class="koi-dialog-header-icon"><component :is="icon" /></el-icon>
            </span>
            <span v-if="subtitle" class="koi-dialog-header-titles">
              <span class="el-dialog__title">{{ title }}</span>
              <small class="koi-dialog-subtitle">{{ subtitle }}</small>
            </span>
            <span v-else class="el-dialog__title">{{ title }}</span>
          </span>
          <span v-if="$slots['header-actions']" class="koi-dialog-embed__actions">
            <slot name="header-actions" />
          </span>
        </div>
      </slot>
    </header>

    <div
      class="dialog-content-wrapper dialog-content-wrapper--embedded"
      :class="{ 'dialog-content-wrapper--headless': headless }"
    >
      <slot name="content">
        <slot></slot>
      </slot>
    </div>

    <footer
      v-if="footerHidden === false || (footerHidden !== true && !!$slots.footer)"
      class="koi-dialog-embed__footer"
    >
      <slot name="footer" v-bind="{ confirm: koiConfirm, cancel: koiCancel, loading: confirmBusy }">
        <span v-if="footerHidden === false" class="dialog-footer">
          <el-button class="koi-btn-borderless" type="primary" :loading="confirmBusy" :disabled="confirmBusy" @click="koiConfirm">
            {{ confirmText || "确定" }}
          </el-button>
          <el-button class="koi-btn-borderless" @click="koiCancel">
            {{ cancelText || "取消" }}
          </el-button>
        </span>
      </slot>
    </footer>
  </div>

  <ElDialog
    v-else-if="elMounted || !destroyOnClose"
    ref="dialogInstance"
    v-bind="$attrs"
    class="koi-dialog-shell"
    :class="{
      'is-headless': headless,
      'koi-dialog-compact': compact,
      'koi-dialog-header-small': headerSize === 'small',
      'koi-dialog-header-mini': headerSize === 'mini',
      'koi-dialog-hide-header-divider': !showHeaderDivider,
      'koi-dialog-hide-body-divider': !showBodyDivider,
      [`koi-dialog-footer-${footerSize}`]: true,
      'is-resizing': isResizing,
      'koi-dialog-free': !!freeRect,
      'koi-dialog--maximized': dialogMaximized,
      'koi-dialog--busy': confirmBusy,
      'koi-dialog--bare': isBare,
    }"
    :style="shellStyle"
    v-model="localOpen"
    :title="title"
    :width="dialogWidth"
    :top="top"
    :center="center"
    :align-center="alignCenter"
    :close-on-click-modal="closeOnClickModal"
    :close-on-press-escape="closeOnPressEscape"
    append-to-body
    :modal-class="['koi-dialog-modal', modalClass]"
    :draggable="draggable && !dialogMaximized"
    :overflow="effectiveOverflow"
    :destroy-on-close="destroyOnClose"
    :z-index="effectiveZIndex"
    :loading="loading"
    :aria-busy="confirmBusy"
    :show-close="!headless && showClose && (!!$slots.header || !showWindowShell)"
    @open="emit('open')"
    @close="emit('close')"
    @closed="handleDialogClosed"
  >
    <!-- 业务自定义 header 优先：直接放进 ElDialog 的 #header，避免 ElDialog
         再按 title 渲染一层默认标题，造成双 header。 -->
    <template v-if="$slots.header && !headless" #header>
      <slot name="header" />
    </template>
    <!-- 无业务 header 时，showWindowShell/headless 使用窗口壳（默认标题 + 壳操作） -->
    <template v-else-if="(showWindowShell || headless) && !isBare" #header>
      <div class="koi-dialog-custom-header" :class="{ 'is-empty': headless, 'is-maximized': dialogMaximized, 'is-dirty': hasUnsavedChanges }" @dblclick="onHeaderDblClick">
        <template v-if="!headless">
          <span class="koi-dialog-header-left">
            <span v-if="icon" class="koi-dialog-header-icon-wrap">
              <el-icon class="koi-dialog-header-icon"><component :is="icon" /></el-icon>
            </span>
            <span v-if="subtitle" class="koi-dialog-header-titles">
              <span class="el-dialog__title">{{ title }}</span>
              <small class="koi-dialog-subtitle">{{ subtitle }}</small>
            </span>
            <span v-else class="el-dialog__title">{{ title }}</span>
            <span v-if="hasUnsavedChanges" class="koi-dialog-dirty-dot" role="img" aria-label="未保存" title="未保存" />
          </span>
          <KoiShellHeaderActions
            :is-maximized="dialogMaximized"
            :show-minimize="showMinimize"
            :show-maximize="showMaximize || showFullscreen"
            :show-fullscreen="false"
            @minimize="minimize"
            @toggle-maximize="toggleMaximize"
            @close="koiClose"
          >
            <!-- 右上角操作区插槽：业务自定义内容排在壳按钮（收起/最大化/关闭）左侧 -->
            <slot name="header-actions" />
          </KoiShellHeaderActions>
        </template>
        <!-- headless：隐藏标题栏内容，仅保留一条极窄拖拽条 + 右上角关闭按钮 -->
        <template v-else>
          <span class="koi-dialog-header-drag" />
        </template>
      </div>
    </template>
    <ReDialogCloseFab
      v-if="headless"
      :size="28"
      @click="koiClose"
    />
    <div
      class="dialog-content-wrapper"
      :class="{ 'dialog-content-wrapper--headless': headless }"
      :style="contentWrapperStyle"
    >
      <slot name="content">
        <slot></slot>
      </slot>
    </div>
    <!-- 边缘 / 四角缩放热区：resizable 开启且非最大化时才渲染（最大化没有缩放语义） -->
    <template v-if="resizable && !dialogMaximized">
      <div
        v-for="dir in KOI_RESIZE_DIRS"
        :key="dir"
        class="koi-dialog-resize"
        :class="`koi-dialog-resize--${dir}`"
        role="separator"
        tabindex="0"
        :aria-label="`缩放弹窗（${dir}）`"
        :aria-valuemin="dialogResizeAria(dir).min"
        :aria-valuemax="dialogResizeAria(dir).max"
        :aria-valuenow="dialogResizeAria(dir).now"
        aria-orientation="vertical"
        @pointerdown="onResizeStart($event, dir)"
        @keydown="onResizeKeydown($event, dir)"
      />
    </template>
    <!-- 底部区域三态：未传=仅业务 #footer 插槽时渲染；false=渲染自带按钮；true=整个不渲染 -->
    <template
      v-if="!isBare && (footerHidden === false || (footerHidden !== true && !!$slots.footer))"
      #footer
    >
      <slot name="footer" v-bind="{ confirm: koiConfirm, cancel: koiCancel, loading: confirmBusy }">
        <span v-if="footerHidden === false" class="dialog-footer">
          <el-button class="koi-btn-borderless" type="primary" :loading="confirmBusy" :disabled="confirmBusy" @click="koiConfirm">
            {{ confirmText || "确定" }}
          </el-button>
          <el-button class="koi-btn-borderless" @click="koiCancel">
            {{ cancelText || "取消" }}
          </el-button>
        </span>
      </slot>
    </template>
  </ElDialog>
  <KoiShellMinimizedDock
    :visible="!embedded && minimized"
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

<style lang="scss" scoped>
.koi-dialog-custom-header {
  position: relative;
  /* 不再上移 4px：header 上下已压到 2px，再 -4px 会让标题中心比 header 中线高 4~5px，
     表现为「左侧名称偏上/偏中」。与右侧关闭按钮同用 header 中线对齐。 */
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-width: 0;
  padding-right: 0;
  padding-bottom: 0;

  /* 最大化视觉提示：标题栏左缘品牌色条（3px×16px，顶圆角随内容居中，与标题基线同色）。
     只在最大化时出现，提示「当前已最大化」而不改几何；还原即消失。 */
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

  .koi-dialog-dirty-dot {
    flex: 0 0 auto;
    width: 6px;
    height: 6px;
    margin-left: 2px;
    border-radius: 50%;
    background: var(--rm-warning, var(--status-warning, var(--el-color-warning)));
  }

  .koi-dialog-header-left {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    /* 必须吃掉剩余宽度：父级是 shrink-to-fit 的 inline-flex，标题用 flex:1 + min-width:0，
       左侧容器不撑开时标题会被压成 0 宽（无副标题的弹窗标题整个不可见）。 */
    flex: 1 1 auto;
    min-width: 0;
  }

  .koi-dialog-header-icon-wrap {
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

  .koi-dialog-header-icon {
    font-size: 16px;
    color: var(--el-color-primary);
    flex-shrink: 0;
  }

  /* 标题 + 副标题纵向排布（subtitle 未传时不渲染，历史弹窗零影响） */
  .koi-dialog-header-titles {
    display: inline-flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
    gap: 2px;
  }

  .koi-dialog-subtitle {
    font-size: 12px;
    font-weight: 400;
    line-height: 1.3;
    color: var(--el-text-color-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .el-dialog__title {
    flex: 1;
    min-width: 0;
    font-size: 16px;
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.dialog-content-wrapper {
  box-sizing: border-box;
  padding-right: 4px;
  overflow: hidden auto;
  /* 由弹窗 flex 布局约束高度：占满中间剩余空间并在内部滚动 */
  flex: 1 1 auto;
  min-height: 0;

  &--headless {
    padding-top: 16px;
  }

  /* 内嵌渲染：正文留白与弹窗同口径（--el-dialog-body-padding 可被宿主覆盖为 0） */
  &--embedded {
    padding: var(--el-dialog-body-padding, 8px 24px 24px);
  }

  &--embedded#{&}--headless {
    padding-top: 16px;
  }
}

/* ===== 内嵌渲染：不加遮罩、不浮动的窗口容器 ===== */
.koi-dialog-embed {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--rm-bg);
  border: 1px solid var(--rm-border-light);
  border-radius: var(--rm-radius-xl);

  &__header {
    flex: none;
    padding: 20px 24px 12px;
    border-bottom: 1px solid var(--rm-border-light);
  }

  &__actions {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    gap: 4px;
    margin-left: 8px;
  }

  &__footer {
    flex: none;
    padding: 8px 24px;
    background: var(--rm-bg-subtle);
    border-top: 1px solid var(--rm-border-light);
  }
}

.koi-dialog-embed.koi-dialog-hide-header-divider > .koi-dialog-embed__header {
  border-bottom-color: transparent;
}
.koi-dialog-embed.koi-dialog-hide-body-divider > .koi-dialog-embed__footer {
  border-top-color: transparent;
}

/* 标题栏密度与弹窗同档位 */
.koi-dialog-embed.koi-dialog-header-small > .koi-dialog-embed__header {
  padding: 12px 20px 8px;
}
.koi-dialog-embed.koi-dialog-header-mini > .koi-dialog-embed__header {
  padding: 8px 16px 6px;
}
.koi-dialog-embed.koi-dialog-header-small .el-dialog__title {
  font-size: 15px;
}
.koi-dialog-embed.koi-dialog-header-mini .el-dialog__title {
  font-size: 14px;
}

/* 底栏密度与弹窗同档位 */
.koi-dialog-embed.koi-dialog-footer-mini > .koi-dialog-embed__footer {
  padding-block: 4px;
}
.koi-dialog-embed.koi-dialog-footer-small > .koi-dialog-embed__footer {
  padding-block: 8px;
}
.koi-dialog-embed.koi-dialog-footer-normal > .koi-dialog-embed__footer {
  padding-block: 12px;
}
.koi-dialog-embed.koi-dialog-footer-large > .koi-dialog-embed__footer {
  padding-block: 16px;
}

/* 紧凑模式 */
.koi-dialog-embed.koi-dialog-compact > .koi-dialog-embed__header {
  padding: var(--rm-compact-header-padding);
}
.koi-dialog-embed.koi-dialog-compact > .koi-dialog-embed__footer {
  padding: var(--rm-compact-footer-padding);
}
.koi-dialog-embed.koi-dialog-compact > .dialog-content-wrapper--embedded {
  padding: var(--rm-compact-body-padding);
}

.koi-btn-borderless {
  border: none;
  box-shadow: none;
}

/* compact 模式（使用共享令牌） */
.koi-dialog-compact > .el-dialog__header > .koi-dialog-custom-header {
  padding-bottom: var(--rm-compact-koi-header-padding-bottom);
}
.koi-dialog-compact > .el-dialog__header > .koi-dialog-custom-header > .koi-dialog-header-left > .koi-dialog-header-icon-wrap {
  width: var(--rm-compact-koi-icon-size);
  height: var(--rm-compact-koi-icon-size);
}
.koi-dialog-compact > .el-dialog__header > .koi-dialog-custom-header > .koi-dialog-header-left > .koi-dialog-header-icon-wrap > .koi-dialog-header-icon {
  font-size: var(--rm-compact-koi-icon-font-size);
}
.koi-dialog-compact > .el-dialog__header .el-dialog__title {
  font-size: var(--rm-compact-title-font-size);
}
.koi-dialog-compact > .el-dialog__footer > .dialog-footer > .koi-btn-borderless {
  height: var(--rm-compact-btn-height);
  padding: var(--rm-compact-btn-padding);
  font-size: var(--rm-compact-btn-font-size);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>

<style lang="scss">
/**
 * 去除壳层 padding，标题、正文、底栏分别负责留白。
 * 与默认弹窗使用同一正文变量，嵌入已有内边距的内容时可覆盖为 0。
 */
.el-dialog.koi-dialog-shell {
  --el-dialog-body-padding: 8px 24px 24px;
  padding: 0 !important;
}

.koi-dialog-shell > .el-dialog__header {
  margin-right: 0;
  /* 标题与正文共享水平对齐轴。 */
  padding: 20px 24px 12px !important;
  /* 头部保持透明，用字号与留白组织层级。 */
  background: var(--rm-bg) !important;
  margin-bottom: 0;
}

/* 紧凑标题栏（默认）：只压缩标题栏，不影响正文和底栏。 */
.koi-dialog-shell.koi-dialog-header-small > .el-dialog__header {
  padding: 12px 20px 8px !important;
}
.koi-dialog-shell.koi-dialog-header-small > .el-dialog__header .el-dialog__title {
  font-size: 15px;
}
.koi-dialog-shell.koi-dialog-header-small > .el-dialog__header .koi-dialog-header-icon-wrap {
  width: 24px;
  height: 24px;
}
.koi-dialog-shell.koi-dialog-header-small > .el-dialog__header .koi-dialog-header-icon {
  font-size: 14px;
}
.koi-dialog-shell.koi-dialog-header-small > .el-dialog__header .koi-dialog-subtitle {
  font-size: 11px;
}
.koi-dialog-shell.koi-dialog-header-small > .el-dialog__header .koi-toolbar-btn {
  width: 28px;
  height: 28px;
}
.koi-dialog-shell.koi-dialog-header-small > .el-dialog__header > .el-dialog__headerbtn {
  right: 16px;
}

/* 最小标题栏：适合只需一行标题的轻量弹窗，壳按钮仍保留 24px 可点区域。 */
.koi-dialog-shell.koi-dialog-header-mini > .el-dialog__header {
  padding: 8px 16px 6px !important;
}
.koi-dialog-shell.koi-dialog-header-mini > .el-dialog__header .el-dialog__title {
  font-size: 14px;
}
.koi-dialog-shell.koi-dialog-header-mini > .el-dialog__header .koi-dialog-header-icon-wrap {
  width: 20px;
  height: 20px;
}
.koi-dialog-shell.koi-dialog-header-mini > .el-dialog__header .koi-dialog-header-icon {
  font-size: 12px;
}
.koi-dialog-shell.koi-dialog-header-mini > .el-dialog__header .koi-dialog-subtitle {
  font-size: 10px;
}
.koi-dialog-shell.koi-dialog-header-mini > .el-dialog__header .koi-toolbar-btn {
  width: 24px;
  height: 24px;
}
.koi-dialog-shell.koi-dialog-header-mini > .el-dialog__header > .el-dialog__headerbtn {
  right: 12px;
}

/**
 * 关闭按钮垂直居中（自定义 header 场景）。
 *
 * <p>Element 把 headerbtn 放在 header 里。以 header 为定位包含块，
 * 按钮按标题栏中线对齐，右侧保留 20px，与标题栏留白协调。</p>
 */
.koi-dialog-shell > .el-dialog__header {
  position: relative;
}

.koi-dialog-shell > .el-dialog__header > .el-dialog__headerbtn {
  top: 50%;
  right: 20px;
  transform: translateY(-50%);
}

/* 主题层与组件层读取同一正文变量。 */
.koi-dialog-shell > .el-dialog__body {
  padding: var(--el-dialog-body-padding) !important;
  border-top: 1px solid var(--rm-border-light);
}
.koi-dialog-shell.koi-dialog-hide-body-divider > .el-dialog__body {
  border-top-color: transparent;
}

/* bare：只留边框。隐藏空 header（ElDialog 默认标题）与 footer，正文零内边距吃满。
   业务内容（如 ReFilePicker 自带标题条/底栏）自成一体，看不出叠了两个组件。 */
.koi-dialog-shell.koi-dialog--bare > .el-dialog__header,
.koi-dialog-shell.koi-dialog--bare > .el-dialog__footer {
  display: none !important;
}
.koi-dialog-shell.koi-dialog--bare > .el-dialog__body {
  flex: 1;
  min-height: 0;
  padding: 0 !important;
  border-top: none;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.koi-dialog-shell.koi-dialog--bare > .el-dialog__body > .dialog-content-wrapper {
  flex: 1;
  min-height: 0;
  max-height: none;
  display: flex;
  flex-direction: column;
}
.koi-dialog-shell.koi-dialog--bare > .el-dialog__body > .dialog-content-wrapper > * {
  flex: 1;
  min-height: 0;
}

/* 最大化时内容区放开最大高度，允许铺满内缩后的窗口 */
.koi-dialog-shell.koi-dialog--maximized > .el-dialog__body > .dialog-content-wrapper {
  max-height: none;
}

/* 整个弹窗：flex 纵向布局，整体不超过视口高度（头尾固定、中间 body 滚动）
   max-height 由 92vh 提到 94vh：头尾压薄省下的高度之外，再多留 2vh 给内容；
   max-height 本身也在过渡里（94vh↔100vh 切全屏时不跳） */
.koi-dialog-shell {
  display: flex;
  flex-direction: column;
  max-height: 94vh;
  transition: max-height 0.18s;
}
.koi-dialog-shell > .el-dialog__header {
  flex: 0 0 auto;
}
.koi-dialog-shell > .el-dialog__body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.koi-dialog-shell > .el-dialog__footer {
  flex: 0 0 auto;
}
/* 最大化已由 .koi-dialog--maximized 规则放开 94vh 上限（内缩 16px），不再有全屏态 */

/* 底栏使用浅底分区，compact 保留独立密度。 */
.koi-dialog-shell > .el-dialog__footer {
  padding: 8px 24px !important;
  background: var(--rm-bg-subtle);
  border: 0;
}
.koi-dialog-shell.koi-dialog-footer-mini > .el-dialog__footer { padding-block: 4px !important; }
.koi-dialog-shell.koi-dialog-footer-small > .el-dialog__footer { padding-block: 8px !important; }
.koi-dialog-shell.koi-dialog-footer-normal > .el-dialog__footer { padding-block: 12px !important; }
.koi-dialog-shell.koi-dialog-footer-large > .el-dialog__footer { padding-block: 16px !important; }

/* footer 内按钮与标准控件使用相同高度和圆角。 */
.koi-dialog-shell > .el-dialog__footer .el-button {
  height: var(--rm-height);
  min-height: var(--rm-height);
  min-width: 80px;
  padding: 0 14px;
  font-size: var(--rm-font-sm);
  font-weight: 500;
  border-radius: var(--rm-radius);
}

/* compact 模式：进一步缩小 body 内边距 */
.el-dialog.koi-dialog-shell.koi-dialog-compact { --el-dialog-body-padding: var(--rm-compact-body-padding); }
.koi-dialog-shell.koi-dialog-compact > .el-dialog__header { padding: var(--rm-compact-header-padding) !important; }
.koi-dialog-shell.koi-dialog-compact > .el-dialog__footer { padding: var(--rm-compact-footer-padding) !important; }
.koi-dialog-shell.koi-dialog-compact > .el-dialog__footer .el-button { height: var(--rm-compact-btn-height); min-height: var(--rm-compact-btn-height); }

/* 弹窗遮罩：纯色扁平遮罩 */
.koi-dialog-modal {
  background-color: var(--rm-overlay);
}

/* Koi 弹窗自己的表面样式：不依赖 pages/server 的全局样式。 */
.el-overlay.koi-dialog-modal {
  -webkit-backdrop-filter: saturate(150%) blur(2px);
  backdrop-filter: saturate(150%) blur(2px);
}
.el-dialog.koi-dialog-shell {
  background: var(--rm-bg);
  box-shadow:
    var(--rm-shadow-lg),
    0 0 0 1px color-mix(in srgb, var(--rm-bg) 6%, transparent);
}
.koi-dialog-shell > .el-dialog__header,
.koi-dialog-shell > .el-dialog__body {
  background: var(--rm-bg);
}
.koi-dialog-shell > .el-dialog__header {
  border-bottom: 1px solid var(--rm-border-light);
}
.koi-dialog-shell.koi-dialog-hide-header-divider > .el-dialog__header {
  border-bottom-color: transparent;
}

.koi-dialog-shell > .el-dialog__body > .dialog-content-wrapper {
  animation: koi-dialog-in 0.2s var(--rm-ease) both;
}
@keyframes koi-dialog-in {
  from { opacity: 0; transform: scale(0.96) translateY(8px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .koi-dialog-shell > .el-dialog__body > .dialog-content-wrapper { animation: none; }
}

/* headless：隐藏标题内容，仅保留一条悬浮于顶部的拖拽热区条（不占内容高度，可拖动），CloseFab 浮于右上角 */
.koi-dialog-shell.is-headless {
  position: relative;
}

/* 拖拽热区：44px 透明条覆盖在 body 顶部，扩大可拖拽范围 */
.koi-dialog-shell.is-headless > .el-dialog__header {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  margin: 0;
  padding: 0 !important;
  height: 44px;
  overflow: hidden;
  background: transparent !important;
  border-bottom: 0;
  z-index: 6;
}

.koi-dialog-shell.is-headless > .el-dialog__header > .koi-dialog-custom-header.is-empty {
  height: 44px;
  padding: 0;
}

.koi-dialog-shell.is-headless > .el-dialog__header > .koi-dialog-custom-header > .koi-dialog-header-drag {
  display: block;
  width: 100%;
  height: 44px;
}

.koi-dialog-shell.is-headless > .el-dialog__body {
  padding-top: 0 !important;
}

/* 弹窗本体：加大圆角（保持不透明白色背景） */
.koi-dialog-shell {
  --el-dialog-border-radius: var(--rm-radius-xl);
  border-radius: var(--rm-radius-xl);
  overflow: hidden;
  box-shadow: var(--rm-shadow-lg);
}

/**
 * 自由定位时抹掉 el-dialog 的上外边距。
 *
 * <p>居中态 el-dialog 靠 `margin: <top> auto` 定位（Element 的
 * `--el-dialog-margin-top`，宿主应用常改写为 `margin-top: 7vh !important`，
 * 例如 monitor 的 telemetry.css）。八向缩放进入自由定位后坐标只由 left/top 决定，
 * 这条 `!important` 的 margin 会把整块弹窗再往下推 7vh —— 表现为"一按缩放边，
 * 弹窗就跳下一截"，同时可能把南边热区推出视口、再也抓不到。</p>
 *
 * <p>内联 `margin: 0` 压不住 `!important`，所以用更高的特异度在全局样式里覆盖：
 * 3 类选择器 > 宿主的 `.el-dialog`，两边都是 important 时由特异度决胜。</p>
 */
.el-dialog.koi-dialog-shell.koi-dialog-free {
  margin: 0 !important;
}

/**
 * 边缘 / 四角缩放热区。
 *
 * <p>热区贴在弹窗<b>内缘</b>（不向外偏移）：`.koi-dialog-shell` 是 `overflow: hidden`，
 * 向外扩的部分会被直接裁掉，等于没有热区。四条边各 5px、四个角 12px，
 * 尺寸与 WindowsLayout 的口径一致（那里是死代码，算法已迁到这里）。</p>
 *
 * <p>z-index 20 高于 headless 的 44px 拖拽条（6）与 CloseFab：顶部 5px 归"缩放"，
 * 往下仍是"拖动"，两个手势不打架。</p>
 */
.koi-dialog-resize {
  position: absolute;
  z-index: 20;
  touch-action: none;

  &:focus-visible {
    outline: 2px solid var(--rm-primary, var(--el-color-primary));
    outline-offset: -2px;
    box-shadow: var(--focus-ring, inset 0 0 0 3px var(--rm-primary, var(--el-color-primary)));
  }

  &--n {
    top: 0;
    right: 12px;
    left: 12px;
    height: 5px;
    cursor: ns-resize;
  }

  &--s {
    right: 12px;
    bottom: 0;
    left: 12px;
    height: 5px;
    cursor: ns-resize;
  }

  &--e {
    top: 12px;
    right: 0;
    bottom: 12px;
    width: 5px;
    cursor: ew-resize;
  }

  &--w {
    top: 12px;
    bottom: 12px;
    left: 0;
    width: 5px;
    cursor: ew-resize;
  }

  &--ne {
    top: 0;
    right: 0;
    width: 12px;
    height: 12px;
    cursor: nesw-resize;
  }

  &--nw {
    top: 0;
    left: 0;
    width: 12px;
    height: 12px;
    cursor: nwse-resize;
  }

  &--se {
    right: 0;
    bottom: 0;
    width: 12px;
    height: 12px;
    cursor: nwse-resize;
  }

  &--sw {
    bottom: 0;
    left: 0;
    width: 12px;
    height: 12px;
    cursor: nesw-resize;
  }
}

/* 缩放中：关掉弹窗自身的过渡，避免尺寸变化比指针慢半拍 */
.koi-dialog-shell.is-resizing {
  transition: none !important;
}

/**
 * 最大化：视口内缩 16px 的自由定位，与 ReFloatWindow 同口径。
 *
 * <p>几何由内联 left/top/width/height 给出（见 {@code maximizeRect}），这里只补
 * 自由定位需要的 margin 归零与 94vh 上限放开；圆角与阴影保留，看得出是窗口。</p>
 *
 * <p>展开/还原均带 180ms 过渡（只过渡几何四属性，不碰 opacity/缩放，
 * 以免与 Element 的开合动画叠加）；还原时同时淡出再收起更自然，但那会和 EP 的
 * `dialog-fade` 叠加成双层动画，故只做几何过渡。</p>
 */
.el-dialog.koi-dialog-shell.koi-dialog--maximized {
  margin: 0 !important;
  max-height: none !important;
  transition: left 0.18s, top 0.18s, width 0.18s, height 0.18s, max-height 0.18s;
}
.koi-dialog-shell.koi-dialog--maximized > .el-dialog__body > .dialog-content-wrapper {
  max-height: none;
}

/* 还原到居中态时几何从过渡终点回到 EP 的布局（margin 定位），
   用同一组过渡补齐最后一程，避免「最大化有动画、还原跳变」的单向手感。 */
.el-dialog.koi-dialog-shell {
  transition: left 0.18s, top 0.18s, width 0.18s, height 0.18s, max-height 0.18s;
}

/* 减少动态效果：关掉窗口几何过渡（布局仍正确，只是跳变） */
@media (prefers-reduced-motion: reduce) {
  .el-dialog.koi-dialog-shell,
  .koi-dialog-shell {
    transition: none;
  }
}
</style>
