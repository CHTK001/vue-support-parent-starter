<script setup lang="ts">
/**
 * ReTabs —— 多标签工作区（可关闭 / 右键菜单 / 面板常驻）
 *
 * <p>与 ReTab 的分工：ReTab 是固定档位切换（一次只挂一个面板）+ 轻量页签的样式归口；
 * ReTabs 是多文档工作区，面板首次激活时才挂载、之后用 v-show 保活，
 * 切走再切回不丢终端会话、滚动位置与未提交的表单。
 * layout="capsule|underline" 时本组件只转发给 ReTab 渲染轻量外观，
 * layout="el|idea" 时用本组件的工作区外观（见 {@link ./types} 的 ReTabsLayout）。</p>
 *
 * <p>懒挂载是「不把整页请求打到后台」的关键：页签一打开就全部挂载时，
 * 每台主机的画像、终端、文件管理器都会在用户还没点进去时各发一轮请求。
 * 未激活过的页签只有一个占位 div，激活过一次后保持 v-show，行为与原先一致。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { messageBox, confirmThen } from "@repo/core";
import ReTab from "../ReTab";
import ReIcon from "../ReIcon/theme/default/ReIcon.vue";
import ReContextMenu from "../ReContextMenu/ReContextMenu.vue";
import type { ReContextMenuItem } from "../ReContextMenu/types";
import type { ReTabsContextMenu, ReTabsExpose, ReTabsItem, ReTabsLayout } from "./types";
import { userLocalStorage } from "../shared/userScopedStorage";

defineOptions({ name: "ReTabs", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 页签列表 */
    tabs?: ReTabsItem[];
    /** 当前激活页签 name（v-model） */
    modelValue?: string;
    /** 是否显示关闭按钮（页签自身 closable 可覆盖） */
    closable?: boolean;
    /** 右键菜单项；为空时右键不出菜单 */
    contextMenu?: ReTabsContextMenu;
    /** IDEA 单行页签外观；default 保留原工作区外观。 */
    layout?: ReTabsLayout;
    /** 只渲染页签条，由宿主路由管理内容面板。 */
    headerOnly?: boolean;
    /** 页签导航的无障碍名称。 */
    ariaLabel?: string;
    /** 短标题页签的最小宽度，0 表示随内容。 */
    minTabWidth?: number;
    /** 页签条右侧是否常显「关闭全部」按钮 */
    showCloseAll?: boolean;
    /** 无页签时的空态文案 */
    emptyText?: string;
    /** IDEA 页签的溢出计数是否可点击滚到右侧（宿主为 false 时只显示不可点状态，现版本默认可点） */
    overflowClickable?: boolean;
    /**
     * 持久化标识：给出时把当前页签写进 localStorage（键 `re-tabs:<id>`），
     * 下次挂载且父级未指定页签时自动恢复。
     *
     * <p>用调用方给的 id 而不是一个全局键：同一应用里常常有多个工作区，
     * 全局键会互相覆盖，切到 B 页面再回 A 页面就记错页签了。</p>
     */
    id?: string;
    /** 尺寸档位：default 标准 / small 紧凑 / mini 底栏小页签 */
    size?: "default" | "small" | "mini";
    /**
     * 页签条位置：top 内容上方（默认） / bottom 内容下方。
     *
     * <p>底栏用于「单页工作台」：页面是主角，页签条只做导航，放下面不抢视线。</p>
     */
    position?: "top" | "bottom";
    /** 是否允许把页签弹到独立窗口：组件只发 popout 事件，地址由父级决定 */
    poppable?: boolean;
    /** 处于 Ctrl 多选中的页签名（最多两个），用于画虚线框 */
    selectedNames?: string[];
  }>(),
  {
    tabs: () => [],
    modelValue: "",
    closable: true,
    contextMenu: () => [],
    layout: "el",
    headerOnly: false,
    ariaLabel: "工作区页签",
    minTabWidth: 0,
    showCloseAll: false,
    emptyText: "从左侧选择主机，右键打开功能",
    overflowClickable: true,
    id: "",
    size: "default",
    position: "top",
    poppable: false,
    selectedNames: () => [],
  },
);

const resolvedLayout = computed<"el" | "idea" | "capsule" | "underline">(() => {
  const layout = props.layout;
  if (layout === "idea" || layout === "capsule" || layout === "underline") return layout;
  return "el";
});

/** 需要轻量页签外观时委托 ReTab 承载（ReTabs 不再复制 capsule/underline 的样式块） */
const isLightLayout = computed(() => resolvedLayout.value === "capsule" || resolvedLayout.value === "underline");

function onLightChange(name: string): void {
  const tab = props.tabs.find((item) => item.name === name);
  if (!tab || tab.disabled) return;
  emit("update:modelValue", name);
}

const emit = defineEmits<{
  (e: "update:modelValue", name: string, event?: MouseEvent): void;
  /** 点击关闭按钮 */
  (e: "close", name: string): void;
  /** 右键菜单命令：payload.tab 是触发菜单的页签 */
  (e: "context-command", payload: { key: string; tab: ReTabsItem }): void;
  /** 关闭全部 */
  (e: "close-all"): void;
  /** 页签被要求弹出到独立窗口（name 是页签名） */
  (e: "popout", name: string): void;
  /** 无内置菜单时，宿主可接入自己的右键菜单。 */
  (e: "tab-contextmenu", tab: ReTabsItem, event: MouseEvent): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const navRef = ref<HTMLElement | null>(null);
const listRef = ref<HTMLElement | null>(null);

/* ==================== 记忆（id → localStorage） ==================== */

/** 记忆键：只在给了 id 时生效，避免无意污染 localStorage */
function storageKey(): string {
  return props.id ? `re-tabs:${props.id}` : "";
}

/** 读上次停留的页签；隐私模式 / 配额满时静默降级为「没有记忆」 */
function readStored(): string {
  const key = storageKey();
  if (!key) return "";
  try {
    return userLocalStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

/** 写当前页签：记忆是增强能力，失败不能打断交互 */
function storeActive(name: string): void {
  const key = storageKey();
  if (!key) return;
  try {
    if (name) userLocalStorage.setItem(key, name);
    else userLocalStorage.removeItem(key);
  } catch {
    /* 忽略：localStorage 不可用时页面照常工作 */
  }
}

/**
 * 恢复上次停留的页签。
 *
 * <p>只在父级没有指定当前页签时接管：带 `?tab=xxx` 的深链优先级高于记忆，
 * 否则用户点分享链接会被自己的历史位置顶掉。</p>
 */
function restoreActive(): void {
  if (!props.id || props.modelValue) return;
  const saved = readStored();
  if (!saved) return;
  if (!props.tabs.some(t => t.name === saved)) return;
  emit("update:modelValue", saved);
}

/**
 * 把页签弹到独立窗口。
 *
 * <p>组件不管地址长什么样（hash / query 各应用不同），只把页签名交给父级，
 * 由父级拼出可分享的 URL 并 window.open。</p>
 *
 * @param event 点击事件（阻止冒泡到页签激活）
 * @param tab 目标页签
 */
function popoutTab(event: MouseEvent, tab: ReTabsItem): void {
  event.stopPropagation();
  if (tab.disabled) return;
  emit("popout", tab.name);
}

/* ==================== 激活与关闭 ==================== */

const active = computed(() => props.modelValue);

/**
 * 已经挂载过的页签 name 集合。
 *
 * <p>首次激活才把槽内容挂上，之后一直保留（v-show 保活）。关闭页签时同步剔除，
 * 让重新打开的页签拿到全新状态，而不是沿用上一次的滚动位置与会话。</p>
 */
const mountedNames = ref<string[]>([]);

/** 标记一个页签为已挂载（幂等） */
function ensureMounted(name: string): void {
  if (!name || mountedNames.value.includes(name)) return;
  mountedNames.value = [...mountedNames.value, name];
}

/** 当前页签是否需要渲染：已挂载或正是激活项 */
function isMounted(tab: ReTabsItem): boolean {
  return !props.headerOnly && (active.value === tab.name || mountedNames.value.includes(tab.name));
}

// 激活项变化时记入已挂载集合；新页签直接成为激活项时也能立刻挂载
watch(
  [active, () => props.tabs.map(tab => tab.name), () => props.headerOnly],
  ([name, names]) => {
    if (name && !props.headerOnly) ensureMounted(name);
    // 页签关闭后剔除，避免 name 被复用（同主机同功能重开）时跳过挂载
    const alive = new Set(names);
    const kept = mountedNames.value.filter(n => alive.has(n));
    if (kept.length !== mountedNames.value.length) mountedNames.value = kept;
  },
  { immediate: true },
);

// 页签切换即写记忆：刷新、重新进页面都回到同一页（没有 id 时该监听什么都不做）
watch(active, (name) => storeActive(name));

/**
 * 激活页签。
 *
 * <p>只在 name 变化时回传，避免重复点击同一页签触发父级重建内容；
 * Ctrl/Cmd 点击是例外——父级要用这次点击切换多选，即使点的正是当前页签。</p>
 *
 * @param tab 目标页签
 * @param event 原生点击事件（键盘激活没有）
 */
function activate(tab: ReTabsItem, event?: MouseEvent): void {
  if (tab.disabled) return;
  // Ctrl/Cmd 多选：只切换选择，不触发导航——但事件仍要回传给宿主切换选中态。
  if (event?.ctrlKey || event?.metaKey) {
    emit("update:modelValue", tab.name, event);
    return;
  }
  if (tab.name === active.value) return;
  emit("update:modelValue", tab.name, event);
}

/** roving tabindex：始终保留一个可键盘进入的页签。 */
function tabTabindex(tab: ReTabsItem): number {
  if (tab.disabled) return -1;
  const activeEnabled = props.tabs.some((item: ReTabsItem) => item.name === active.value && !item.disabled);
  return active.value === tab.name || (!activeEnabled && props.tabs.find((item: ReTabsItem) => !item.disabled)?.name === tab.name) ? 0 : -1;
}

/**
 * 未保存页签关闭确认。
 *
 * <p>dirty 页签直接关会丢未保存内容，先弹统一确认入口
 * （{@code message.confirm} 经 {@code confirmThen} 转布尔，取消不抛错）。
 * 非 dirty 页签保持原行为：直接关闭，不多一次点击。</p>
 *
 * @param tab 目标页签
 * @returns 用户是否同意关闭
 */
async function confirmCloseDirty(tab: ReTabsItem): Promise<boolean> {
  if (!tab.dirty) return true;
  return confirmThen(
    messageBox.confirm as (...args: unknown[]) => Promise<unknown>,
    `「${tab.label}」有未保存的改动，关闭后将丢失。确定要关闭吗？`,
    "关闭未保存的页签",
    "仍要关闭",
    "取消",
    "warning",
  );
}

/**
 * 关闭全部页签：含未保存页签时先确认（一次），只关未保存的才弹窗。
 */
async function closeAllTabs(): Promise<void> {
  const dirtyClosable = props.tabs.filter((tab) => tab.dirty && canClose(tab));
  if (dirtyClosable.length > 0) {
    const names = dirtyClosable.map((tab) => tab.label).join("、");
    const ok = await confirmThen(
      messageBox.confirm as (...args: unknown[]) => Promise<unknown>,
      `以下页签有未保存的改动，关闭后将丢失：${names}。确定要全部关闭吗？`,
      "关闭全部页签",
      "仍要关闭",
      "取消",
      "warning",
    );
    if (!ok) return;
  }
  emit("close-all");
}

/**
 * 关闭页签。
 *
 * @param event 点击事件（阻止冒泡到页签激活）
 * @param tab 目标页签
 */
async function closeTab(event: MouseEvent, tab: ReTabsItem): Promise<void> {
  event.stopPropagation();
  if (!canClose(tab)) return;
  if (!(await confirmCloseDirty(tab))) return;
  emit("close", tab.name);
}

/** 是否显示关闭按钮：组件级开关 + 页签自身覆盖 */
function canClose(tab: ReTabsItem): boolean {
  if (tab.disabled) return false;
  return tab.closable ?? props.closable;
}

/* ==================== 右键菜单 ==================== */

const menuRef = ref<InstanceType<typeof ReContextMenu> | null>(null);
const menuTab = ref<ReTabsItem | null>(null);
const contextItems = computed(() => {
  const tab = menuTab.value;
  if (!tab) return [];
  return typeof props.contextMenu === "function" ? props.contextMenu(tab) : props.contextMenu;
});
const menuItems = computed<ReContextMenuItem[]>(() => contextItems.value.flatMap(item => {
  const tab = menuTab.value;
  const disabled = typeof item.disabled === "function" ? !tab || item.disabled(tab) : item.disabled;
  const entry: ReContextMenuItem = {
    command: item.key, label: item.label, icon: item.icon, danger: item.danger, disabled,
  };
  return item.divided ? [{ separator: true }, entry] : [entry];
}));

/**
 * 打开页签右键菜单。
 *
 * @param event 原生右键事件
 * @param tab 触发页签
 */
function openMenu(event: MouseEvent, tab: ReTabsItem): void {
  if (tab.disabled) return;
  emit("tab-contextmenu", tab, event);
  menuTab.value = tab;
  if (!contextItems.value.length) return;
  event.preventDefault();
  event.stopPropagation();
  // 保留旧数组菜单「右键即激活」的行为；函数菜单直接按触发页签计算可用态。
  if (tab.name !== props.modelValue && !tab.disabled) emit("update:modelValue", tab.name);
  menuRef.value?.open(event.clientX, event.clientY);
}

function closeMenu(): void {
  menuRef.value?.close();
}

/**
 * 菜单项点击：回传命令与触发页签，然后收起菜单。
 *
 * @param key 菜单命令
 */
function runCommand(key: string): void {
  const tab = menuTab.value;
  if (!tab || !props.tabs.some(item => item.name === tab.name)) return;
  emit("context-command", { key, tab });
}

onMounted(() => {
  restoreActive();
  updateScrollState();
  revealActive();
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      updateScrollState();
      revealActive();
    });
    if (navRef.value) resizeObserver.observe(navRef.value);
    if (listRef.value) resizeObserver.observe(listRef.value);
  }
  window.addEventListener("resize", onResize);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  window.removeEventListener("resize", onResize);
  if (countRefreshTimer) clearTimeout(countRefreshTimer);
});

/** 页签是否超过容器宽度（决定是否显示左右滚动按钮） */
const scrollable = ref(false);
const canScrollPrev = ref(false);
const canScrollNext = ref(false);
/** 溢出计数：视口右侧尚未完全显示的页签数（仅 IDEA 条展示；左侧由左滚动按钮表达） */
const overflowHiddenCount = ref(0);
let resizeObserver: ResizeObserver | undefined;

function updateScrollState(): void {
  const nav = navRef.value;
  if (!nav) return;
  // 按钮出现后会占用宽度，测量时把其占位加回，避免临界宽度反复显隐。
  const controls = rootRef.value?.querySelector<HTMLElement>(".re-tabs__scroll-controls");
  const fullWidth = nav.clientWidth + (controls?.offsetWidth ?? 0);
  scrollable.value = nav.scrollWidth > fullWidth + 2;
  canScrollPrev.value = nav.scrollLeft > 2;
  canScrollNext.value = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2;
  if (!scrollable.value) {
    overflowHiddenCount.value = 0;
    return;
  }
  const navRect = nav.getBoundingClientRect();
  let hidden = 0;
  // 只数右侧：计数按钮只能向右滚动，把左侧隐藏项算进来会让「+N」与点击行为矛盾。
  nav.querySelectorAll<HTMLElement>(".re-tabs__tab").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.right > navRect.right + 2) hidden += 1;
  });
  overflowHiddenCount.value = hidden;
}

/**
 * 横向滚动页签条。
 *
 * @param dir -1 左移 / 1 右移
 */
function scrollNav(dir: -1 | 1): void {
  const nav = navRef.value;
  if (!nav) return;
  closeMenu();
  nav.scrollBy({ left: dir * Math.max(160, nav.clientWidth * 0.6), behavior: scrollBehavior() });
}

function onNavScroll(): void {
  updateScrollState();
  scheduleCountRefresh();
  closeMenu();
}

/**
 * 滚动停止后补算一次溢出计数。
 *
 * <p>平滑滚动会连续触发 scroll，末帧到最终位置之间可能不再有事件，
 * 只靠 scroll 期间的测量会把计数停在中间状态（实测滚到最右仍显示 +3）。
 * 防抖到滚动结束再算一次，计数才与用户看到的右侧隐藏项一致。</p>
 */
let countRefreshTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleCountRefresh(): void {
  if (countRefreshTimer) clearTimeout(countRefreshTimer);
  countRefreshTimer = setTimeout(() => {
    countRefreshTimer = undefined;
    updateScrollState();
  }, 160);
}

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function revealElement(target: HTMLElement | null): void {
  const nav = navRef.value;
  if (!nav || !target) return;
  const outer = nav.getBoundingClientRect();
  const inner = target.getBoundingClientRect();
  const delta = inner.width > nav.clientWidth || inner.left < outer.left
    ? inner.left - outer.left
    : Math.max(0, inner.right - outer.right);
  if (Math.abs(delta) > 1) nav.scrollBy({ left: delta, behavior: scrollBehavior() });
}

function revealActive(): void {
  // 菜单打开时不要触发自动滚动，否则 scroll 会把刚弹出的菜单收起。
  if (menuTab.value) return;
  revealElement(navRef.value?.querySelector<HTMLElement>(".re-tabs__tab.is-active") ?? null);
}

function onResize(): void {
  updateScrollState();
  revealActive();
  closeMenu();
}

function onNavWheel(event: WheelEvent): void {
  const nav = navRef.value;
  if (!nav || !scrollable.value || event.ctrlKey) return;
  event.preventDefault();
  const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? nav.clientWidth : 1;
  nav.scrollLeft += (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * scale;
}

function onTabKeydown(event: KeyboardEvent, tab: ReTabsItem): void {
  const enabled = props.tabs.filter(item => !item.disabled);
  const index = enabled.findIndex(item => item.name === tab.name);
  let next: ReTabsItem | undefined;
  if (event.key === "ArrowLeft") next = enabled[(index - 1 + enabled.length) % enabled.length];
  else if (event.key === "ArrowRight") next = enabled[(index + 1) % enabled.length];
  else if (event.key === "Home") next = enabled[0];
  else if (event.key === "End") next = enabled[enabled.length - 1];
  else if (event.key === "Delete" && canClose(tab)) {
    event.preventDefault();
    void closeTab(new MouseEvent("click"), tab);
    return;
  } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    openMenu(new MouseEvent("contextmenu", { clientX: rect.left, clientY: rect.bottom }), tab);
    return;
  }
  if (!next) return;
  event.preventDefault();
  activate(next);
  const nextIndex = props.tabs.findIndex(item => item.name === next.name);
  navRef.value?.querySelector<HTMLButtonElement>(`[data-tab-index="${nextIndex}"] .re-tabs__trigger`)?.focus({ preventScroll: true });
}

watch(
  () => [props.modelValue, props.tabs.map(tab => [tab.name, tab.label, tab.hint, tab.badge, tab.closable, tab.disabled]), props.layout, props.size, props.minTabWidth, props.headerOnly],
  async () => {
    await nextTick();
    if (menuTab.value && !props.tabs.some(tab => tab.name === menuTab.value?.name)) closeMenu();
    updateScrollState();
    await nextTick();
    updateScrollState();
    revealActive();
  },
  { flush: "post" },
);

defineExpose<ReTabsExpose>({
  getNavElement: () => listRef.value,
  updateScrollState,
  scrollByDirection: direction => scrollNav(direction === "prev" ? -1 : 1),
  scrollToSelector: selector => revealElement(navRef.value?.querySelector<HTMLElement>(selector) ?? null),
});

/**
 * 状态点语义色类名
 *
 * @param status 状态
 */
function statusClass(status?: string | null): string {
  return status ? `is-${status}` : "";
}
</script>

<template>
  <ReTab
    v-if="isLightLayout"
    v-bind="$attrs"
    :layout="resolvedLayout === 'capsule' || resolvedLayout === 'underline' ? resolvedLayout : 'capsule'"
    :tabs="tabs"
    :model-value="modelValue"
    :nav-only="headerOnly"
    :stretch="false"
    @update:model-value="onLightChange"
  >
    <template v-if="!headerOnly" #default>
      <div v-for="tab in tabs" :key="tab.name">
        <slot v-if="isMounted(tab)" :tab="tab" />
      </div>
    </template>
    <template v-for="name in Object.keys($slots).filter((slotName) => ![ 'default', 'tab', 'actions', 'empty' ].includes(slotName))" :key="name" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps" />
    </template>
    <template v-if="$slots.tab" #tab="slotProps"><slot name="tab" v-bind="slotProps" /></template>
  </ReTab>
  <div
    v-else
    ref="rootRef"
    class="re-tabs re-tags"
    :class="[`re-tabs--${size}`, `re-tags--${resolvedLayout}`, { 'is-small': size === 'small', 'is-mini': size === 'mini', 'is-bottom': position === 'bottom', 'is-header-only': headerOnly }]"
    v-bind="$attrs"
  >
    <!-- 页签条 -->
    <div class="re-tabs__bar">
      <div ref="navRef" class="re-tabs__nav" @scroll="onNavScroll" @wheel="onNavWheel">
        <div ref="listRef" class="re-tabs__list" role="group" :aria-label="ariaLabel">
        <div
          v-for="(tab, index) in tabs"
          :key="tab.name"
          class="re-tabs__tab"
          :class="{
            'is-active': active === tab.name,
            'is-disabled': tab.disabled,
            'is-multi-selected': selectedNames.includes(tab.name),
          }"
          :data-tab-index="index"
          :data-tab-name="tab.name"
          :title="tab.title ?? [tab.label, tab.hint].filter(Boolean).join(' · ')"
          :style="minTabWidth > 0 ? { minWidth: `${minTabWidth}px` } : undefined"
          @contextmenu="openMenu($event, tab)"
        >
          <button
            type="button"
            class="re-tabs__trigger"
            :disabled="tab.disabled"
            :aria-pressed="active === tab.name"
            :tabindex="tabTabindex(tab)"
            @click="activate(tab, $event)"
            @keydown="onTabKeydown($event, tab)"
          >
          <slot name="tab" :tab="tab" :active="active === tab.name">
          <span v-if="tab.status" class="re-tabs__dot" :class="statusClass(tab.status)" />
          <ReIcon v-if="tab.icon" :name="tab.icon" class="re-tabs__icon" :size="13" />
          <span class="re-tabs__text">
            <span class="re-tabs__label">{{ tab.label }}</span>
            <span v-if="tab.hint" class="re-tabs__hint">{{ tab.hint }}</span>
          </span>
          <span v-if="tab.dirty" class="re-tabs__dirty" title="有未保存的改动" />
          <span
            v-if="tab.badge !== undefined && tab.badge !== null && tab.badge !== ''"
            class="re-tabs__badge"
          >{{ tab.badge }}</span>
          </slot>
          </button>
          <button
            v-if="poppable"
            type="button"
            class="re-tabs__popout"
            :disabled="tab.disabled"
            :title="`在新窗口打开 ${tab.label}`"
            :aria-label="`在新窗口打开 ${tab.label}`"
            @click="popoutTab($event, tab)"
          >
            <ReIcon name="FullScreen" :size="10" />
          </button>
          <button
            v-if="canClose(tab)"
            type="button"
            class="re-tabs__close"
            :title="`关闭 ${tab.label}`"
            :aria-label="`关闭 ${tab.label}`"
            @click="closeTab($event, tab)"
          >
            <ReIcon name="Close" :size="10" />
          </button>
        </div>
        </div>
      </div>

      <div v-if="scrollable" class="re-tabs__scroll-controls">
        <button type="button" class="re-tabs__scroll is-left" title="向左滚动" aria-label="向左滚动" :disabled="!canScrollPrev" @click="scrollNav(-1)">
          <ReIcon name="ArrowLeft" :size="12" />
        </button>
        <button
          v-if="resolvedLayout === 'idea' && overflowHiddenCount > 0"
          type="button"
          class="re-tabs__overflow-count"
          :disabled="!overflowClickable"
          :title="overflowClickable ? `还有 ${overflowHiddenCount} 个页签未显示，点击滚到右侧` : `还有 ${overflowHiddenCount} 个页签未显示`"
          :aria-label="overflowClickable ? `还有 ${overflowHiddenCount} 个页签未显示，点击滚到右侧` : `还有 ${overflowHiddenCount} 个页签未显示`"
          @click="overflowClickable && scrollNav(1)"
        >+{{ overflowHiddenCount }}</button>
        <button type="button" class="re-tabs__scroll is-right" title="向右滚动" aria-label="向右滚动" :disabled="!canScrollNext" @click="scrollNav(1)">
          <ReIcon name="ArrowRight" :size="12" />
        </button>
      </div>

      <!-- 页签条右侧操作区 -->
      <div v-if="$slots.actions || (showCloseAll && tabs.length)" class="re-tabs__actions">
        <slot name="actions" />
        <button
          v-if="showCloseAll && tabs.length"
          type="button"
          class="re-tabs__close-all"
          title="关闭全部页签"
          aria-label="关闭全部页签"
          @click="closeAllTabs"
        >
          <ReIcon name="CircleClose" :size="13" />
        </button>
      </div>
    </div>

    <!-- 内容面板：首次激活才挂载，之后常驻、仅切换可见性，切走再切回不丢会话与表单 -->
    <div v-if="!headerOnly" class="re-tabs__panels">
      <div
        v-for="tab in tabs"
        v-show="active === tab.name"
        :key="tab.name"
        class="re-tabs__panel"
        :data-tab="tab.name"
        role="region"
        :aria-label="[tab.label, tab.hint].filter(Boolean).join(' · ')"
      >
        <slot v-if="isMounted(tab)" :tab="tab" />
      </div>
      <div v-if="!tabs.length" class="re-tabs__empty">
        <slot name="empty">{{ emptyText }}</slot>
      </div>
    </div>

    <!-- 右键菜单 -->
    <ReContextMenu ref="menuRef" :items="menuItems" @select="runCommand" @close="menuTab = null" />
  </div>
</template>

<style scoped>
/* ===== 根容器：纵向 flex，页签条定高，面板吃满剩余 ===== */
.re-tabs {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border-radius: inherit;
}

.re-tabs.is-header-only {
  flex: none;
}

/* ===== 页签条 ===== */
.re-tabs__bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0;
  min-width: 0;
  padding: 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  /*
    上方两角跟随宿主卡片收角。默认沿用 inherit（页签条自己就是卡片时才一样圆）；
    卡片带边框时由宿主传 --re-tabs-radius（外圈半径 - 边框宽），
    否则页签条会按外圈半径画，角落漏出一道卡片底色。
  */
  border-start-start-radius: var(--re-tabs-radius, inherit);
  border-start-end-radius: var(--re-tabs-radius, inherit);
  overflow: hidden;
}

.re-tabs__nav {
  display: flex;
  flex: 1 1 auto;
  align-items: stretch;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.re-tabs__list {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  width: max-content;
  min-width: 100%;
}

.re-tabs__nav::-webkit-scrollbar {
  display: none;
}

/* ===== 单个页签 ===== */
.re-tabs__tab {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  max-width: 220px;
  padding: 0 8px 0 0;
  height: 40px;
  box-sizing: border-box;
  border-radius: var(--el-radius-md, 8px) var(--el-radius-md, 8px) 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.15;
  cursor: pointer;
  user-select: none;
  transition:
    background-color var(--el-transition-duration, 0.2s) ease,
    color var(--el-transition-duration, 0.2s) ease;
}

.re-tabs__trigger {
  display: inline-flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 5px;
  align-self: stretch;
  min-width: 0;
  padding: 0 4px 0 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: inherit;
}

.re-tabs__trigger:focus-visible,
.re-tabs__close:focus-visible,
.re-tabs__popout:focus-visible,
.re-tabs__scroll:focus-visible,
.re-tabs__close-all:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
  border-radius: var(--radius-sm);
}

.re-tabs__tab:hover {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
}

.re-tabs__tab.is-active {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

/* Ctrl 多选：虚线框。聚焦环画在 trigger 上，不会与这里冲突 */
.re-tabs__tab.is-multi-selected {
  outline: 1px dashed var(--el-color-primary);
  outline-offset: -3px;
}

.re-tabs__tab.is-disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

/* ===== 尺寸档位 ===== */

/* small：比默认矮一点，用于侧栏紧凑区 */
.re-tabs--small .re-tabs__bar {
  padding: 0 3px;
}

.re-tabs--small .re-tabs__tab {
  height: 32px;
  padding: 0 7px 0 0;
  font-size: 12.5px;
}

.re-tabs--small .re-tabs__trigger { padding-left: 10px; }

/**
 * mini：单页工作台的底栏。
 *
 * <p>这种页面里页签只是导航，内容才是主角 —— 所以高度压到 28px、
 * 去掉副标题与徽标位，激活态用实色而不是浅底，扫一眼就知道停在哪一页。</p>
 */
.re-tabs--mini .re-tabs__bar {
  gap: 1px;
  padding: 0 2px;
}

.re-tabs--mini .re-tabs__tab {
  height: 28px;
  padding: 0 7px 0 0;
  border-radius: 6px;
  font-size: 12px;
}

.re-tabs--mini .re-tabs__trigger { padding-left: 7px; }

/* IDEA（T3 文件夹舌）：bar 保持容器色不动，激活页签变成与容器同色的「舌」，
   顶缘一条主色线、下边与内容缝合（border-bottom 透明 + 负 margin 吃掉 bar 的底边线），
   和下方内容看起来是同一张纸。未激活页签透明，悬停时半透容器色浮起。
   主题色只认 --el-color-primary（themeColor.ts 运行时写入），不依赖 light-9
   （亮色下是极浅底、暗色下压黑，曾经是“没拿到主题色”的根源）。
   中性色一律 koi 变量（--bg-* / --border-* / --text-*），不写回 --el-fill-color 等映射层。
   选中态文字颜色由基类 .re-tabs__tab.is-active 的主色提供，本块只补舌的边框与顶线，
   不要把 color 写回次级色。计数徽标：激活时主色实底白字，否则填充灰底次级字。
   关闭按钮默认隐藏，悬停/聚焦/激活时出现；多选虚线框沿舌形保留。
   左右各留 6px：页签与关闭按钮不能贴到卡片边沿，否则会被圆角切掉一角。 */
.re-tags--idea .re-tabs__bar {
  padding-inline: 6px;
  background: var(--bg-container);
}
.re-tags--idea .re-tabs__nav { padding-block: 5px; }
.re-tags--idea .re-tabs__list {
  gap: 2px;
  align-items: flex-end;
}
.re-tags--idea .re-tabs__tab {
  position: relative;
  height: 30px;
  max-width: 280px;
  padding-inline: 0 8px;
  margin-bottom: -1px;
  border: 1px solid transparent;
  border-bottom-color: transparent;
  border-radius: var(--radius-md) var(--radius-md) 0 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--font-size-small);
}
html.dark .re-tags--idea .re-tabs__tab:not(.is-active) { color: var(--text-secondary); }
html.dark .re-tags--idea .re-tabs__tab:not(.is-active):hover:not(.is-disabled) { color: var(--text-primary); }
.re-tags--idea .re-tabs__tab:hover:not(.is-disabled):not(.is-active) {
  background: color-mix(in srgb, var(--bg-container) 55%, transparent);
  color: var(--text-primary);
}
.re-tags--idea .re-tabs__tab.is-active {
  background: var(--bg-container);
  border-color: var(--border-default);
  border-bottom-color: transparent;
  color: var(--el-color-primary);
  font-weight: 650;
  box-shadow: inset 0 2px 0 var(--el-color-primary);
}
.re-tags--idea .re-tabs__tab.is-multi-selected { border-radius: var(--radius-md) var(--radius-md) 0 0; }
.re-tags--idea .re-tabs__trigger { padding-inline: 10px 3px; }
.re-tags--idea .re-tabs__text { flex-direction: row; align-items: center; gap: 5px; }
.re-tags--idea .re-tabs__label { font-weight: inherit; }
.re-tags--idea .re-tabs__hint { font-size: inherit; line-height: inherit; color: var(--text-tertiary); }
.re-tags--idea .re-tabs__hint::before { content: "·"; margin-inline-end: 5px; }
.re-tags--idea .re-tabs__tab.is-active .re-tabs__hint { color: var(--el-color-primary); opacity: .75; }
.re-tags--idea .re-tabs__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 16px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}
.re-tags--idea .re-tabs__tab.is-active .re-tabs__badge {
  background: var(--el-color-primary);
  color: var(--text-inverse);
}
.re-tags--idea .re-tabs__close { opacity: 0; }
.re-tags--idea .re-tabs__tab:is(:hover, :focus-within, .is-active) .re-tabs__close { opacity: 1; }
.re-tags--idea .re-tabs__tab.is-disabled .re-tabs__close { opacity: 0; }

/* 溢出计数：放不下的页签折叠提示，点它滚到右侧（不新造下拉） */
.re-tags--idea .re-tabs__overflow-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 22px;
  padding: 0 8px;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
  color: var(--brand-600);
  font-size: var(--font-size-caption);
  font-weight: 650;
  cursor: pointer;
}
html.dark .re-tags--idea .re-tabs__overflow-count { color: var(--brand-400); }
.re-tags--idea .re-tabs__overflow-count:hover:not(:disabled) { border-color: var(--brand-500); color: var(--brand-500); }
.re-tags--idea .re-tabs__overflow-count:disabled { cursor: default; opacity: 0.65; }

/* 暗色激活提亮：深底上原主色对比不足，文字与顶线提亮一档，亮色不变 */
html.dark .re-tags--idea .re-tabs__tab.is-active {
  color: var(--brand-400);
  box-shadow: inset 0 2px 0 var(--brand-400);
}
html.dark .re-tags--idea .re-tabs__tab.is-active .re-tabs__hint { color: var(--brand-400); }
html.dark .re-tags--idea .re-tabs__tab.is-active .re-tabs__badge {
  background: var(--brand-400);
  color: var(--text-inverse);
}

@media (hover: none) { .re-tags--idea .re-tabs__close { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .re-tabs__tab, .re-tabs__close, .re-tabs__popout { transition: none; }
}

.re-tabs--mini .re-tabs__tab.is-active {
  background: var(--el-color-primary);
  color: var(--el-color-white, #fff);
}

.re-tabs--mini .re-tabs__hint,
.re-tabs--mini .re-tabs__badge {
  display: none;
}

/* ===== 页签条在底部：内容在上、条在下 ===== */
.re-tabs.is-bottom {
  flex-direction: column-reverse;
}

.re-tabs.is-bottom .re-tabs__bar {
  border-bottom: none;
  border-top: 1px solid var(--el-border-color-lighter);
  border-start-start-radius: 0;
  border-start-end-radius: 0;
  /* 与顶部放法同口径：宿主卡片带边框时按内圈半径收角，避免圆角处漏底色。 */
  border-end-start-radius: var(--re-tabs-radius, inherit);
  border-end-end-radius: var(--re-tabs-radius, inherit);
}

.re-tabs.is-bottom .re-tabs__tab {
  border-radius: 6px;
}

/* 状态点 */
.re-tabs__dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-text-color-placeholder);
}

.re-tabs__dot.is-online {
  background: var(--el-color-success);
}

.re-tabs__dot.is-offline {
  background: var(--el-text-color-placeholder);
}

.re-tabs__dot.is-unknown {
  background: var(--el-color-warning);
}

.re-tabs__dot.is-alarm {
  background: var(--el-color-danger);
}

.re-tabs__icon {
  flex: none;
}

/* 标题两行：主机名 + 功能名 */
.re-tabs__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.re-tabs__label {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-tabs__hint {
  overflow: hidden;
  font-size: 10.5px;
  font-weight: 400;
  line-height: 1;
  color: var(--el-text-color-placeholder);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-tabs__tab.is-active .re-tabs__hint {
  color: var(--el-color-primary-light-3);
}

/* 未保存改动点 */
.re-tabs__dirty {
  flex: none;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--el-color-warning);
}

/* 计数徽标 */
.re-tabs__badge {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 15px;
  padding: 0 5px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
  border-radius: var(--el-radius-full, 9999px);
}

.re-tabs__tab.is-active .re-tabs__badge {
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 16%, transparent);
}

/* 弹出按钮：与关闭按钮同列，默认隐身，hover / 激活时显形 */
.re-tabs__popout {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  border-radius: var(--el-radius-full, 9999px);
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  opacity: 0;
  transition:
    opacity var(--el-transition-duration, 0.2s) ease,
    background-color var(--el-transition-duration, 0.2s) ease,
    color var(--el-transition-duration, 0.2s) ease;
}

.re-tabs__tab:hover .re-tabs__popout,
.re-tabs__tab.is-active .re-tabs__popout {
  opacity: 0.7;
}

.re-tabs__popout:hover {
  background: var(--el-fill-color-darker);
  color: var(--el-color-primary);
  opacity: 1;
}

/* 关闭按钮：默认低存在感，hover 才显形 */
.re-tabs__close {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  border-radius: var(--el-radius-full, 9999px);
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  opacity: 0.65;
  transition:
    opacity var(--el-transition-duration, 0.2s) ease,
    background-color var(--el-transition-duration, 0.2s) ease,
    color var(--el-transition-duration, 0.2s) ease;
}

.re-tabs__tab:hover .re-tabs__close {
  opacity: 1;
}

.re-tabs__close:hover {
  background: var(--el-fill-color-darker);
  color: var(--el-color-danger);
}

/* ===== 滚动按钮 ===== */
.re-tabs__scroll-controls {
  display: flex;
  flex: none;
  align-items: center;
}

.re-tabs__scroll {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--el-radius-sm, 4px);
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
}

.re-tabs__scroll:hover:not(:disabled) {
  background: var(--el-fill-color-light);
  color: var(--el-color-primary);
}

.re-tabs__scroll:disabled { opacity: 0.35; cursor: not-allowed; }

/* ===== 右侧操作区 ===== */
.re-tabs__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding-left: 6px;
}

.re-tabs__close-all {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--el-radius-sm, 4px);
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
}

.re-tabs__close-all:hover {
  background: var(--el-fill-color-light);
  color: var(--el-color-danger);
}

/* ===== 内容面板 ===== */
.re-tabs__panels {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.re-tabs__panel {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

.re-tabs__empty {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  min-height: 0;
  font-size: 13px;
  color: var(--el-text-color-placeholder);
}

</style>
