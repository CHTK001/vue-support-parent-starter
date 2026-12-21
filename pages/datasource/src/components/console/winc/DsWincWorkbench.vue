<script setup lang="ts">
/**
 * DsWincWorkbench —— datapool 控制台统一 Winc 工作台外壳（2026-12-19 三轮）。
 *
 * <p>按仓库内 Winc 复刻基准（`ReLayoutLab` / `--ws-*` 令牌）把控制台拼成完整 IDE 窗口：</p>
 * <ul>
 *   <li><b>Winc 顶栏</b>：品牌徽标（两字母单色块）+ 图标 + 标题 + 运行状态 + 元信息 +
 *       `#toolbar`（数据源选择 / 生命周期 / 自动刷新等业务工具）+ 右侧窗口动作（刷新、弹出新页面）；</li>
 *   <li><b>ReLayout 主体</b>：`#sidebar-head`（侧栏开关 + 标题 + 动作）、`ReLayoutTabs` 同款胶囊页签条
 *       （页签条右侧 `#tab-actions`）、资源管理器 `#sidebar`、可折叠大纲 `#panel`、编辑器区默认插槽；</li>
 *   <li><b>Winc 状态栏</b>：左侧面包屑（`›` 分隔），右侧 `ReLayoutStatusBar`（工作区 / 编码 / 语言 /
 *       真实附加项 + `#status-actions` 图标动作）。</li>
 * </ul>
 *
 * <p>只做外壳与版式；数据、按钮与业务回调全部由控制台通过 props / 插槽传入，不伪造任何状态。</p>
 */
import { computed, reactive, ref, useSlots, watch } from "vue";
import { getCurrentUserId } from "@repo/utils";
import ReButton from "@repo/ui/re-button";
import ReIcon from "@repo/ui/re-icon";
import ReLayout from "@repo/ui/re-layout";
import type { ReLayoutMenu, ReLayoutTab } from "@repo/ui/re-layout";
import ReLayoutStatusBar from "@repo/ui/re-layout-status-bar";
import type { ReLayoutStatusItem } from "@repo/ui/re-layout-status-bar";
import ConsolePopoutButton from "../ConsolePopoutButton.vue";
import ReSwitch from "@repo/ui/re-switch";
import type { ConsoleFullscreenQuery } from "../../../composables/useConsoleFullscreen";
import type { WincFeatureController, WincFeatureDef } from "../../../composables/useWincFeatures";

defineOptions({ name: "DsWincWorkbench" });

export type WincStatusTone = "running" | "stopped" | "error" | "loading" | "unknown";

const props = withDefaults(
  defineProps<{
    /** 控制台标题（如「Nginx 服务管理」） */
    title: string;
    /** 标题前的图标（ReIcon name） */
    icon?: string;
    /** 顶栏品牌徽标文字（1~2 个大写字母）；不传按标题首字母推导 */
    badge?: string;
    /** 运行状态文案（如 运行中 / 已停止 / 加载中） */
    statusText?: string;
    /** 运行状态语义色 */
    statusTone?: WincStatusTone;
    /** 顶栏元信息（版本 / 地址等短文本） */
    meta?: string;
    /** 页签数据（ReLayout 内置页签条：id / label / icon / closable / dirty / testId） */
    tabs?: ReLayoutTab[];
    /** 当前页签 id（v-model:modelValue） */
    modelValue?: string;
    /** 是否显示左侧资源管理器 */
    showSidebar?: boolean;
    /** 是否显示顶部页签条 */
    showTabs?: boolean;
    /** 资源管理器标题（显示在侧栏头部） */
    sidebarTitle?: string;
    /** 资源管理器图标（缺省用 icon） */
    sidebarIcon?: string;
    /** 资源管理器宽度 */
    sidebarWidth?: number;
    sidebarMin?: number;
    sidebarMax?: number;
    /** 宽度持久化键（localStorage） */
    storageKey?: string;
    /** 页签条右侧是否显示「+」新建按钮 */
    tabAddable?: boolean;
    /** 侧栏底部折叠面板（大纲）标题；仅当宿主提供 #panel 插槽时才生效（不需要的面板不渲染） */
    panelTitle?: string;
    panelIcon?: string;
    /** 面包屑路径（左侧状态栏，自动用 › 分隔；末段高亮） */
    breadcrumb?: string[];
    /** 状态栏工作区名（缺省取 sidebarTitle / title） */
    workspace?: string;
    /** 状态栏语言标识（如 Nginx / PromQL / SQL / Redis） */
    language?: string;
    /** 状态栏附加真实信息项 */
    statusItems?: ReLayoutStatusItem[];
    /** 顶栏刷新图标：传 null 隐藏；传布尔值控制加载态 */
    loading?: boolean | null;
    refreshTip?: string;
    /** 顶栏刷新按钮 data-testid（缺省 winc-btn-refresh） */
    refreshTestId?: string;
    /** 弹出新页面时附加到 /full 路由的查询参数（如 { datasourceId }） */
    popoutQuery?: ConsoleFullscreenQuery;
    /** 是否渲染「弹出新页面」窗口动作（默认 true） */
    showPopout?: boolean;
    /** 功能面板控制器（useWincFeatures 返回值）；不传则顶栏不显示「功能面板」按钮 */
    featurePanel?: WincFeatureController;
    /** 分栏方向（v-model:orientation）：horizontal 左右分栏 / vertical 上下分屏 */
    orientation?: "horizontal" | "vertical";
    /** ReLayout 布局菜单（透传） */
    menus?: ReLayoutMenu[];
    /** 底部面板页签 / 激活页签 / 显隐 / 高度（透传 v-model） */
    bottomTabs?: ReLayoutTab[];
    bottomActive?: string;
    showBottomPanel?: boolean;
    bottomPanelHeight?: number;
  }>(),
  {
    icon: "",
    badge: "",
    statusText: "",
    statusTone: "unknown",
    meta: "",
    tabs: () => [],
    modelValue: "",
    showSidebar: true,
    showTabs: true,
    sidebarTitle: "",
    sidebarIcon: "",
    sidebarWidth: 280,
    sidebarMin: 220,
    sidebarMax: 520,
    storageKey: "",
    tabAddable: false,
    panelTitle: "",
    panelIcon: "",
    breadcrumb: () => [],
    workspace: "",
    language: "",
    statusItems: () => [],
    loading: null,
    refreshTip: "刷新",
    refreshTestId: "winc-btn-refresh",
    popoutQuery: undefined,
    showPopout: true,
    featurePanel: undefined,
    orientation: "horizontal",
    menus: () => [],
    bottomTabs: () => [],
    bottomActive: "",
    showBottomPanel: false,
    bottomPanelHeight: 240,
  },
);

const emit = defineEmits<{
  (e: "update:modelValue", id: string): void;
  (e: "update:showSidebar", value: boolean): void;
  (e: "update:orientation", value: "horizontal" | "vertical"): void;
  (e: "menu-select", payload: { menuId: string; itemId: string }): void;
  (e: "update:bottomActive", value: string): void;
  (e: "update:showBottomPanel", value: boolean): void;
  (e: "update:bottomPanelHeight", value: number): void;
  (e: "close", id: string): void;
  (e: "add"): void;
  (e: "refresh"): void;
}>();

/** 默认徽标：标题里拉丁词首字母（无拉丁词时取首字），保证顶栏品牌块永不空 */
const badgeText = computed(() => {
  if (props.badge) return props.badge.slice(0, 2).toUpperCase();
  const words = props.title.match(/[A-Za-z][A-Za-z0-9]*/g) ?? [];
  const first = words[0] ?? "";
  const second = words[1] ?? "";
  if (first && second) return (first.charAt(0) + second.charAt(0)).toUpperCase();
  if (first) return first.slice(0, 2).toUpperCase();
  return props.title.slice(0, 1);
});

const crumbList = computed(() => (props.breadcrumb || []).filter((seg) => String(seg || "").trim().length > 0));

const sidebarVisible = ref(props.showSidebar);
watch(
  () => props.showSidebar,
  (v) => {
    sidebarVisible.value = v;
  },
);

function onSidebarVisible(next: boolean): void {
  sidebarVisible.value = next;
  emit("update:showSidebar", next);
}

function toggleSidebar(): void {
  onSidebarVisible(!sidebarVisible.value);
}

function onModelValue(id: string | number): void {
  emit("update:modelValue", String(id));
}

function onClose(id: string | number): void {
  emit("close", String(id));
}

function onOrientation(value: "horizontal" | "vertical"): void {
  emit("update:orientation", value);
}

function onMenuSelect(payload: { menuId: string; itemId: string }): void {
  emit("menu-select", payload);
}

function onBottomActive(value: string): void {
  emit("update:bottomActive", value);
}

function onShowBottomPanel(value: boolean): void {
  emit("update:showBottomPanel", value);
}

function onBottomPanelHeight(value: number): void {
  emit("update:bottomPanelHeight", value);
}

const workspaceText = computed(() => props.workspace || props.sidebarTitle || props.title);

const slots = useSlots();
/** 只有宿主真的传了 #panel 插槽才把 panel-title 交给 ReLayout —— 否则「大纲」面板不会出现 */
const hasPanel = computed(() => !!slots.panel);
/** 当前登录用户 id（功能面板底注展示，配置按该 id 前缀持久化） */
const currentUserId = getCurrentUserId();

/* ---------- 功能面板（按 panelId 的功能 / 按钮开关） ---------- */
const featureOpen = ref(false);
const featurePos = reactive({ top: 0, right: 16 });
const FEATURE_GROUPS: { key: "panel" | "button" | "feature"; label: string }[] = [
  { key: "panel", label: "面板" },
  { key: "button", label: "按钮" },
  { key: "feature", label: "功能" },
];
const featureGroups = computed(() => {
  const defs: WincFeatureDef[] = props.featurePanel?.defs ?? [];
  return FEATURE_GROUPS.map((g) => ({ ...g, items: defs.filter((d) => (d.group ?? "feature") === g.key) })).filter((g) => g.items.length > 0);
});

function toggleFeaturePanel(e: MouseEvent): void {
  const btn = e.currentTarget as HTMLElement | null;
  if (!featureOpen.value && btn) {
    const rect = btn.getBoundingClientRect();
    featurePos.top = Math.round(rect.bottom + 6);
    featurePos.right = Math.max(8, Math.round(window.innerWidth - rect.right));
  }
  featureOpen.value = !featureOpen.value;
}

function closeFeaturePanel(): void {
  featureOpen.value = false;
}

function onFeatureToggle(id: string, value: boolean | string | number): void {
  props.featurePanel?.setOn(id, !!value);
}

function resetFeatures(): void {
  props.featurePanel?.reset();
}

watch(
  () => props.featurePanel,
  (panel) => {
    if (!panel) featureOpen.value = false;
  },
);
</script>

<template>
  <div class="ds-winc">
    <!-- Winc 顶栏：品牌徽标 + 标题 + 状态 + 业务工具 + 窗口动作 -->
    <header class="ds-winc__top">
      <span class="ds-winc__badge" aria-hidden="true">{{ badgeText }}</span>
      <ReIcon v-if="icon" :name="icon" :size="15" class="ds-winc__icon" />
      <span class="ds-winc__title" :title="title">{{ title }}</span>
      <span v-if="statusText" class="ds-winc__state" :class="`is-${statusTone}`" data-testid="winc-state">
        <i class="ds-winc__dot" aria-hidden="true" />
        {{ statusText }}
      </span>
      <span v-if="meta" class="ds-winc__meta" :title="meta">{{ meta }}</span>

      <div class="ds-winc__toolbar">
        <slot name="toolbar" />
      </div>

      <div class="ds-winc__win">
        <!-- 功能面板入口：按当前控制台（panelId）列出可开关的面板 / 按钮，按当前账号持久化 -->
        <ReButton
          v-if="featurePanel"
          class="ds-winc__winbtn"
          flat
          layout="square"
          size="mini"
          icon="Operation"
          tip="功能面板：按需开启 / 隐藏面板与按钮（按当前账号记忆）"
          aria-label="功能面板"
          data-testid="winc-feature-btn"
          :class="{ 'is-active': featureOpen }"
          @click.stop="toggleFeaturePanel"
        />
        <slot name="window-actions" />
        <ReButton
          v-if="loading !== null"
          class="ds-winc__winbtn"
          flat
          layout="square"
          size="mini"
          icon="Refresh"
          :tip="refreshTip"
          aria-label="刷新"
          :data-testid="refreshTestId"
          :loading="!!loading"
          @click="emit('refresh')"
        />
        <ConsolePopoutButton v-if="showPopout" :query="popoutQuery" />
      </div>
    </header>

    <!-- 功能面板浮层（Teleport 到 body，避免被 40px 顶栏的 overflow:hidden 裁剪） -->
    <Teleport to="body">
      <template v-if="featurePanel && featureOpen">
        <div class="ds-winc-feature__mask" data-testid="winc-feature-mask" @click="closeFeaturePanel" />
        <div
          class="ds-winc-feature"
          role="dialog"
          aria-label="功能面板"
          data-testid="winc-feature-panel"
          :style="{ top: featurePos.top + 'px', right: featurePos.right + 'px' }"
        >
          <header class="ds-winc-feature__head">
            <div class="ds-winc-feature__title-wrap">
              <strong class="ds-winc-feature__title">功能面板</strong>
              <span class="ds-winc-feature__sub">{{ title }}</span>
            </div>
            <ReButton
              flat
              layout="square"
              size="mini"
              icon="RefreshLeft"
              tip="恢复默认（全部开启）"
              aria-label="恢复默认"
              data-testid="winc-feature-reset"
              @click="resetFeatures"
            />
          </header>
          <div class="ds-winc-feature__body">
            <template v-for="group in featureGroups" :key="group.key">
              <div class="ds-winc-feature__group">{{ group.label }}</div>
              <div v-for="d in group.items" :key="d.id" class="ds-winc-feature__row" :data-testid="`winc-feature-${d.id}`">
                <span class="ds-winc-feature__text">
                  <span class="ds-winc-feature__label">{{ d.label }}</span>
                  <span v-if="d.hint" class="ds-winc-feature__hint">{{ d.hint }}</span>
                </span>
                <ReSwitch
                  :model-value="featurePanel.isOn(d.id)"
                  :aria-label="d.label"
                  @update:model-value="onFeatureToggle(d.id, $event)"
                />
              </div>
            </template>
          </div>
          <footer class="ds-winc-feature__foot">
            <ReIcon name="Lock" :size="11" />
            <span>按当前账号（{{ currentUserId }}）保存 · 退出登录自动清除</span>
          </footer>
        </div>
      </template>
    </Teleport>

    <!-- ReLayout 工作区 -->
    <ReLayout
      class="ds-winc__layout"
      :title="sidebarTitle || workspaceText"
      :icon="sidebarIcon || icon || 'Folder'"
      :show-explorer-head="true"
      :show-tabs="showTabs"
      :tabs="tabs"
      :model-value="modelValue"
      :show-sidebar="sidebarVisible"
      :sidebar-width="sidebarWidth"
      :min-width="sidebarMin"
      :max-width="sidebarMax"
      :right-min="360"
      :storage-key="storageKey"
      :tab-addable="tabAddable"
      :panel-title="hasPanel ? panelTitle : ''"
      :panel-icon="hasPanel ? panelIcon : ''"
      :orientation="orientation"
      :menus="menus"
      :bottom-tabs="bottomTabs"
      :bottom-active="bottomActive"
      :show-bottom-panel="showBottomPanel"
      :bottom-panel-height="bottomPanelHeight"
      @update:model-value="onModelValue"
      @update:show-sidebar="onSidebarVisible"
      @update:orientation="onOrientation"
      @menu-select="onMenuSelect"
      @update:bottom-active="onBottomActive"
      @update:show-bottom-panel="onShowBottomPanel"
      @update:bottom-panel-height="onBottomPanelHeight"
      @close="onClose"
      @add="emit('add')"
    >
      <!-- ReLayout 的侧栏头（explorer-head）：图标 + 标题 + 动作；折叠开关常显，业务动作由宿主通过 #explorer-actions 传入 -->
      <template #explorer-actions>
        <ReButton
          class="ds-winc__winbtn"
          flat
          layout="square"
          size="mini"
          :icon="sidebarVisible ? 'Fold' : 'Expand'"
          :tip="sidebarVisible ? '收起侧栏' : '展开侧栏'"
          aria-label="侧栏开关"
          data-testid="winc-sidebar-toggle"
          @click="toggleSidebar"
        />
        <slot name="sidebar-head" />
        <slot name="explorer-actions" />
      </template>

      <template v-if="$slots.search" #search>
        <slot name="search" />
      </template>

      <template #sidebar>
        <slot name="sidebar" />
      </template>

      <template v-if="$slots.panel" #panel>
        <slot name="panel" />
      </template>

      <slot />

      <template v-if="$slots['bottom-panel']" #bottom-panel>
        <slot name="bottom-panel" />
      </template>

      <template #status-left>
        <nav class="ds-winc__crumbs" aria-label="面包屑">
          <template v-for="(seg, i) in crumbList" :key="`${i}-${seg}`">
            <span v-if="i" class="ds-winc__crumb-sep" aria-hidden="true">›</span>
            <span class="ds-winc__crumb" :class="{ 'is-current': i === crumbList.length - 1 }" :title="seg">{{ seg }}</span>
          </template>
        </nav>
      </template>

      <template #status-right>
        <ReLayoutStatusBar
          class="ds-winc__status"
          :workspace="workspaceText"
          encoding="UTF-8"
          :language="language"
          :items="statusItems"
        >
          <template #actions>
            <slot name="status-actions" />
          </template>
        </ReLayoutStatusBar>
      </template>
    </ReLayout>
  </div>
</template>

<style scoped>
.ds-winc {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: auto;
  overflow: hidden;
  color: var(--ws-text, var(--text-primary));
  background: var(--el-card-bg-color, var(--ws-card));
}

/* ---------- 功能面板（v-if Teleport 到 body；样式不依赖 .ds-winc 祖先） ---------- */
.ds-winc-feature__mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  background: transparent;
}

.ds-winc-feature {
  position: fixed;
  z-index: 3001;
  display: flex;
  flex-direction: column;
  width: 304px;
  max-height: min(560px, calc(100vh - 80px));
  overflow: hidden;
  color: var(--ws-text, var(--text-primary));
  background: var(--el-card-bg-color, var(--ws-card));
  border: 1px solid var(--ws-border, var(--border-default));
  border-radius: 10px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.06);
}

.ds-winc-feature__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  gap: 8px;
  padding: 10px 10px 8px 12px;
  border-bottom: 1px solid var(--ws-separator, var(--border-subtle));
}

.ds-winc-feature__title-wrap {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.ds-winc-feature__title {
  flex: none;
  font-size: 13px;
  font-weight: 600;
}

.ds-winc-feature__sub {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--ws-text-dim, var(--text-tertiary));
}

.ds-winc-feature__body {
  flex: 1 1 auto;
  min-height: 0;
  padding: 4px 0 6px;
  overflow: auto;
}

.ds-winc-feature__group {
  padding: 8px 12px 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--ws-text-dim, var(--text-tertiary));
}

.ds-winc-feature__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 12px;
  cursor: pointer;
}

.ds-winc-feature__row:hover {
  background: var(--ws-hover, var(--bg-hover));
}

.ds-winc-feature__text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.ds-winc-feature__label {
  font-size: 12.5px;
  line-height: 1.35;
  color: var(--ws-text, var(--text-primary));
}

.ds-winc-feature__hint {
  font-size: 11px;
  line-height: 1.35;
  color: var(--ws-text-dim, var(--text-tertiary));
}

.ds-winc-feature__foot {
  display: flex;
  align-items: center;
  flex: none;
  gap: 5px;
  padding: 7px 12px;
  font-size: 11px;
  color: var(--ws-text-dim, var(--text-tertiary));
  background: var(--ws-group-bg, var(--bg-fill));
  border-top: 1px solid var(--ws-separator, var(--border-subtle));
}

/* ---------- Winc 顶栏（40px 扁平窗口条） ---------- */
.ds-winc__top {
  display: flex;
  align-items: center;
  flex: none;
  flex-wrap: nowrap;
  gap: 6px;
  height: 40px;
  min-width: 0;
  padding: 0 8px 0 10px;
  box-sizing: border-box;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
  border-bottom: 1px solid var(--ws-border, var(--border-default));
}

.ds-winc__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.02em;
  color: var(--text-inverse, #fff);
  background: var(--ws-accent-fill, var(--brand-500));
  user-select: none;
}

.ds-winc__icon {
  flex: none;
  color: var(--ws-accent, var(--brand-500));
}

.ds-winc__title {
  flex: 0 1 auto;
  min-width: 48px;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  color: var(--ws-text, var(--text-primary));
}

.ds-winc__state {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 5px;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11.5px;
  line-height: 1;
  white-space: nowrap;
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-group-bg, var(--bg-fill));

  &.is-running {
    color: var(--status-success);
    background: color-mix(in srgb, var(--status-success) 12%, transparent);
  }

  &.is-stopped,
  &.is-error {
    color: var(--status-error);
    background: color-mix(in srgb, var(--status-error) 12%, transparent);
  }

  &.is-loading {
    color: var(--ws-accent, var(--brand-500));
    background: color-mix(in srgb, var(--ws-accent, var(--brand-500)) 12%, transparent);
  }

  &.is-loading .ds-winc__dot {
    animation: ds-winc-pulse 1.2s ease-in-out infinite;
  }
}

.ds-winc__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

@keyframes ds-winc-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.25;
  }
}

.ds-winc__meta {
  /* 元信息（版本 / PID / 运行时长）优先完整显示；空间不足时先压工具栏里的提示文字（带省略号） */
  flex: 0 0 auto;
  min-width: 0;
  max-width: 300px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--ws-text-dim, var(--text-tertiary));
}

.ds-winc__toolbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex: 1 1 auto;
  flex-wrap: nowrap;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
}

/* 顶栏里的实例下拉允许在窄宽度下让步收缩，而不是把后面的按钮挤出顶栏 */
.ds-winc__toolbar :deep(.dsm-db-select) {
  flex: 0 1 196px;
  width: auto;
  min-width: 128px;
}

.ds-winc__toolbar :deep(.dsm-db-select > *) {
  min-width: 0;
}

.ds-winc__win {
  display: flex;
  align-items: center;
  flex: none;
  gap: 2px;
  margin-left: 4px;
  padding-left: 6px;
  border-left: 1px solid var(--ws-separator, var(--border-subtle));
}

/* 顶栏 / 侧栏头 / 状态栏里的 mini 图标按钮：Winc 的扁平方形按钮（无边框，hover 才铺底） */
.ds-winc :deep(.ds-winc__winbtn.rs-btn),
.ds-winc :deep(.ds-winc__win .rs-btn) {
  width: 26px;
  height: 26px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  box-shadow: none;
}

.ds-winc :deep(.ds-winc__winbtn.rs-btn.is-active),
.ds-winc :deep(.ds-winc__winbtn.rs-btn.is-active:hover) {
  color: var(--ws-accent, var(--brand-500));
  background: var(--ws-tab-fill, var(--bg-hover));
}

.ds-winc :deep(.ds-winc__winbtn.rs-btn:hover),
.ds-winc :deep(.ds-winc__win .rs-btn:hover) {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
  border-color: transparent;
}

.ds-winc__layout {
  flex: 1 1 0;
  min-height: 0;
  height: auto;
}

/* ---------- 侧栏头（ReLayout 原生 explorer-head，改成 Winc 的小号大写标题条） ---------- */
.ds-winc :deep(.re-layout__explorer-head) {
  height: 34px;
  padding: 0 6px 0 10px;
  gap: 6px;
  border-bottom: 1px solid var(--ws-separator, var(--border-subtle));
}

.ds-winc :deep(.re-layout__explorer-icon) {
  color: var(--ws-text-dim, var(--text-tertiary));
}

.ds-winc :deep(.re-layout__explorer-title) {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ws-text-muted, var(--text-secondary));
}

/* 折叠开关与业务动作常显（ReLayout 默认 hover 才显形） */
.ds-winc :deep(.re-layout__explorer-actions) {
  opacity: 1;
  gap: 2px;
}

.ds-winc__spacer {
  flex: 1 1 auto;
}

/* ---------- 状态栏 ---------- */
.ds-winc__crumbs {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  font-size: 12px;
  color: var(--ws-text-muted, var(--text-secondary));
}

.ds-winc__crumb {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
}

.ds-winc__crumb.is-current {
  color: var(--ws-text, var(--text-primary));
}

.ds-winc__crumb-sep {
  flex: none;
  color: var(--ws-text-dim, var(--text-tertiary));
}

.ds-winc__status {
  flex: none;
  height: 26px;
  padding: 0;
  background: transparent;
}

/* 状态栏右侧动作按钮更紧凑 */
.ds-winc :deep(.ds-winc__status .re-layout-status__item) {
  height: 20px;
  padding: 0 5px;
  font-size: 12px;
}

@media (max-width: 1120px) {
  .ds-winc__meta {
    display: none;
  }
}
</style>
