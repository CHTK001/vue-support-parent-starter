<script setup lang="ts">
/**
 * ReLayoutTabs —— 工作区页签条（Winc / VS Code 版式）。
 *
 * <p>圆角页签 + 文件图标 + 未保存圆点 + 关闭 ×，右侧「+」新建；右键出页签菜单
 * （关闭 / 关闭其他 / 关闭左右 / 关闭已保存 / 全部关闭、拆分、复制路径、设为只读）。
 * 关闭类命令在本组件内直接结算成 {@code close} / {@code close-many} 事件，
 * 其余命令原样抛出 {@code command} 交宿主处理。</p>
 */
import { computed, ref } from "vue";
import ReIcon from "../ReIcon";
import ReContextMenu from "../ReContextMenu";
import type { ReContextMenuItem } from "../ReContextMenu";
import type { ReLayoutTab } from "../ReLayout/types";

defineOptions({ name: "ReLayoutTabs", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 页签集合 */
    tabs?: ReLayoutTab[];
    /** 当前页签 id（v-model） */
    modelValue?: string;
    /** 是否显示「+」新建 */
    addable?: boolean;
    /** 是否允许右键菜单 */
    menu?: boolean;
    /** 业务自定义菜单项（追加在默认项之后） */
    extraMenu?: ReContextMenuItem[];
  }>(),
  { tabs: () => [], modelValue: "", addable: true, menu: true, extraMenu: () => [] },
);

const emit = defineEmits<{
  (e: "update:modelValue", id: string): void;
  (e: "close", id: string): void;
  (e: "close-many", ids: string[]): void;
  (e: "add"): void;
  (e: "command", payload: { command: string; tabId: string }): void;
}>();

const activeId = computed(() => props.modelValue || props.tabs[0]?.id || "");

function select(id: string): void {
  if (id !== activeId.value) emit("update:modelValue", id);
}

function closeTab(id: string): void {
  emit("close", id);
}

/* ---------- 右键菜单 ---------- */

const menuVisible = ref(false);
const menuX = ref(0);
const menuY = ref(0);
const menuTab = ref<ReLayoutTab | null>(null);

const menuIndex = computed(() => (menuTab.value ? props.tabs.findIndex((tab) => tab.id === menuTab.value!.id) : -1));

const menuItems = computed<ReContextMenuItem[]>(() => {
  const index = menuIndex.value;
  const total = props.tabs.length;
  const hasLeft = index > 0;
  const hasRight = index >= 0 && index < total - 1;
  return [
    { label: "关闭", command: "close", shortcut: "Ctrl+F4" },
    { label: "关闭其他标签页", command: "close-others", disabled: total <= 1 },
    { label: "关闭左侧标签页", command: "close-left", disabled: !hasLeft },
    { label: "关闭右侧标签页", command: "close-right", disabled: !hasRight },
    { label: "关闭已保存的标签页", command: "close-saved" },
    { label: "关闭所有标签页", command: "close-all" },
    { separator: true },
    { label: "向右拆分", command: "split-right" },
    { label: "向下拆分", command: "split-down" },
    { label: "移到右侧新窗格", command: "move-right" },
    { label: "移到下方新窗格", command: "move-down" },
    { separator: true },
    { label: "复制路径", command: "copy-path", shortcut: "Ctrl+Shift+C" },
    { label: "复制相对路径", command: "copy-relative-path" },
    { separator: true },
    { label: "在文件资源管理器中显示", command: "reveal-explorer" },
    { label: "在文件树中显示", command: "reveal-tree" },
    { separator: true },
    { label: "设为只读", command: "toggle-readonly" },
    ...props.extraMenu,
  ];
});

const contextMenuRef = ref<InstanceType<typeof ReContextMenu> | null>(null);

function openMenu(event: MouseEvent, tab: ReLayoutTab): void {
  if (!props.menu) return;
  event.preventDefault();
  event.stopPropagation();
  menuTab.value = tab;
  menuX.value = event.clientX;
  menuY.value = event.clientY;
  // 直接走 ref open：声明式 visible 同步在 contextmenu 当拍会被外部 contextmenu 关闭抑制吞掉，
  // 程序化打开不依赖下一帧的 v-model 回写时序。
  contextMenuRef.value?.open(event.clientX, event.clientY);
}

function onMenuCommand(command: string): void {
  const tab = menuTab.value;
  if (!tab) return;
  const index = menuIndex.value;
  const ids = props.tabs.map((item) => item.id);
  switch (command) {
    case "close":
      emit("close", tab.id);
      break;
    case "close-others":
      emit("close-many", ids.filter((id) => id !== tab.id));
      break;
    case "close-left":
      emit("close-many", ids.slice(0, Math.max(0, index)));
      break;
    case "close-right":
      emit("close-many", ids.slice(index + 1));
      break;
    case "close-saved":
      emit("close-many", props.tabs.filter((item) => !item.dirty).map((item) => item.id));
      break;
    case "close-all":
      emit("close-many", ids);
      break;
    default:
      emit("command", { command, tabId: tab.id });
  }
}
</script>

<template>
  <div v-bind="$attrs" class="re-layout-tabs" role="tablist" aria-label="工作区页签">
    <div class="re-layout-tabs__scroll">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        class="re-layout-tabs__tab"
        :class="{ 'is-active': tab.id === activeId, 'is-dirty': tab.dirty }"
        role="tab"
        :aria-selected="tab.id === activeId"
        :title="tab.label"
        @click="select(tab.id)"
        @mousedown.middle.prevent="tab.closable !== false ? closeTab(tab.id) : undefined"
        @contextmenu="openMenu($event, tab)"
      >
        <ReIcon v-if="tab.icon" :name="tab.icon" :size="13" class="re-layout-tabs__icon" />
        <span class="re-layout-tabs__label">{{ tab.label }}</span>
        <span class="re-layout-tabs__dirty" aria-hidden="true" />
        <span
          v-if="tab.closable !== false"
          class="re-layout-tabs__close"
          role="button"
          tabindex="-1"
          title="关闭"
          aria-label="关闭"
          @click.stop="closeTab(tab.id)"
        >
          <ReIcon name="Close" :size="11" />
        </span>
      </button>
    </div>

    <button v-if="addable" type="button" class="re-layout-tabs__add" title="新建页签" aria-label="新建页签" @click="emit('add')">
      <ReIcon name="Plus" :size="13" />
    </button>
    <div class="re-layout-tabs__spacer" />
    <slot name="actions" />

    <ReContextMenu
      ref="contextMenuRef"
      :visible="menuVisible"
      :x="menuX"
      :y="menuY"
      :items="menuItems"
      @update:visible="(value: boolean) => (menuVisible = value)"
      @select="onMenuCommand"
    />
  </div>
</template>

<style scoped>
.re-layout-tabs {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  flex: none;
  gap: 4px;
  height: 40px;
  padding: 0 8px;
  overflow: hidden;
  background: var(--ws-card, var(--bg-fill));
  border-bottom: 0;
}

.re-layout-tabs__scroll {
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  min-width: 0;
  gap: 4px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.re-layout-tabs__scroll::-webkit-scrollbar {
  display: none;
}

.re-layout-tabs__tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 0;
  box-sizing: border-box;
  max-width: 180px;
  min-width: 80px;
  height: 26px;
  padding: 0 22px 0 10px;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 13px;
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}

.re-layout-tabs__tab:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-tabs__tab.is-active {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-tab-fill, var(--bg-container));
}

.re-layout-tabs__icon {
  flex: none;
  margin-right: 7px;
  color: var(--ws-text-muted, var(--text-secondary));
}

.re-layout-tabs__tab.is-active .re-layout-tabs__icon {
  color: var(--ws-text, var(--text-primary));
}

.re-layout-tabs__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-layout-tabs__dirty {
  display: none;
  position: absolute;
  right: 11px;
  top: 50%;
  width: 6px;
  height: 6px;
  transform: translateY(-50%);
  background: var(--ws-text, var(--brand-500));
  border-radius: 50%;
}

.re-layout-tabs__tab.is-dirty .re-layout-tabs__dirty {
  display: inline-block;
}

.re-layout-tabs__close {
  position: absolute;
  right: 6px;
  top: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 16px;
  height: 16px;
  transform: translateY(-50%);
  color: var(--ws-text-dim, var(--text-tertiary));
  border-radius: 50%;
  opacity: 0;
}

.re-layout-tabs__tab:hover .re-layout-tabs__close,
.re-layout-tabs__tab.is-active .re-layout-tabs__close,
.re-layout-tabs__close:focus-visible {
  opacity: 1;
}

.re-layout-tabs__tab.is-dirty:not(:hover) .re-layout-tabs__close {
  opacity: 0 !important;
}

.re-layout-tabs__tab.is-dirty:hover .re-layout-tabs__dirty {
  display: none;
}

.re-layout-tabs__close:hover {
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-tabs__add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  align-self: center;
  width: 28px;
  height: 28px;
  margin-left: 2px;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-tabs__add:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-tabs__spacer {
  flex: 1;
  min-width: 0;
}
</style>
