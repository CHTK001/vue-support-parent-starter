<script setup lang="ts">
/**
 * ReLayoutTree —— 资源管理器文件树（Winc / VS Code 版式）。
 *
 * <p>24px 紧凑行、逐级缩进引导线、目录/文件图标、右侧 Git 状态字母、悬停整行浅底、
 * 选中行 Winc 选中淡蓝底（聚焦/未聚焦两档）、当前打开文件灰底；支持展开/收起、上下左右键盘导航、右键菜单事件。数据是纯静态树，
 * 不在这里发请求。</p>
 */
import { computed, ref, watch } from "vue";
import ReIcon from "../ReIcon";
import type { ReLayoutTreeNode } from "./types";

defineOptions({ name: "ReLayoutTree", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 树数据 */
    nodes?: ReLayoutTreeNode[];
    /** 当前选中节点 id（v-model） */
    modelValue?: string;
    /** 展开的节点 id（v-model:expanded-keys）；不传则由组件内部维护 */
    expandedKeys?: string[];
    /** 默认展开全部（未传 expandedKeys 时生效） */
    defaultExpandAll?: boolean;
    /** 每级缩进（px），Winc 为 16 */
    indent?: number;
    /** 当前在编辑区打开的文件 id（整行铺 current_file 灰底，与选中蓝底区分） */
    currentFileId?: string;
    /** 是否画逐级引导线 */
    showGuides?: boolean;
    /** 搜索关键字（只保留命中节点及其祖先，命中路径自动展开） */
    keyword?: string;
  }>(),
  {
    nodes: () => [],
    modelValue: "",
    expandedKeys: undefined,
    defaultExpandAll: true,
    indent: 16,
    currentFileId: "",
    showGuides: true,
    keyword: "",
  },
);

const emit = defineEmits<{
  (e: "update:modelValue", id: string): void;
  (e: "update:expandedKeys", keys: string[]): void;
  (e: "select", node: ReLayoutTreeNode): void;
  (e: "toggle", node: ReLayoutTreeNode, expanded: boolean): void;
  (e: "contextmenu", event: MouseEvent, node: ReLayoutTreeNode): void;
}>();

/* ---------- 展开状态 ---------- */

function collectKeys(nodes: ReLayoutTreeNode[], into: string[] = []): string[] {
  for (const node of nodes) {
    if (node.children?.length) {
      into.push(node.id);
      collectKeys(node.children, into);
    }
  }
  return into;
}

const innerExpanded = ref<string[]>(props.defaultExpandAll ? collectKeys(props.nodes) : []);

const expanded = computed(() => new Set(props.expandedKeys ?? innerExpanded.value));

function setExpanded(next: Set<string>): void {
  const keys = [...next];
  if (props.expandedKeys === undefined) innerExpanded.value = keys;
  emit("update:expandedKeys", keys);
}

watch(
  () => props.expandedKeys,
  (next) => {
    if (next === undefined) return;
    innerExpanded.value = [...next];
  },
);

watch(
  () => props.nodes,
  (next) => {
    if (props.expandedKeys !== undefined || !props.defaultExpandAll) return;
    innerExpanded.value = collectKeys(next);
  },
);

function toggle(node: ReLayoutTreeNode): void {
  if (!node.children?.length) return;
  const next = new Set(expanded.value);
  if (next.has(node.id)) next.delete(node.id);
  else next.add(node.id);
  setExpanded(next);
  emit("toggle", node, next.has(node.id));
}

/* ---------- 可见行 ---------- */

interface Row {
  node: ReLayoutTreeNode;
  depth: number;
  hasChildren: boolean;
  isOpen: boolean;
}

const rows = computed<Row[]>(() => {
  const list: Row[] = [];
  const kw = props.keyword.trim().toLowerCase();
  const matches = (node: ReLayoutTreeNode): boolean => {
    if (!kw) return true;
    if (node.label.toLowerCase().includes(kw)) return true;
    return Boolean(node.children?.some(matches));
  };
  const walk = (nodes: ReLayoutTreeNode[], depth: number): void => {
    for (const node of nodes) {
      if (kw && !matches(node)) continue;
      const hasChildren = Boolean(node.children?.length);
      const isOpen = hasChildren && (kw ? true : expanded.value.has(node.id));
      list.push({ node, depth, hasChildren, isOpen });
      if (isOpen) walk(node.children!, depth + 1);
    }
  };
  walk(props.nodes, 0);
  return list;
});

/* ---------- 选择与键盘 ---------- */

function select(node: ReLayoutTreeNode): void {
  if (node.disabled) return;
  if (node.id !== props.modelValue) emit("update:modelValue", node.id);
  emit("select", node);
}

const activeIndex = computed(() => rows.value.findIndex((row) => row.node.id === props.modelValue));

function focusRow(index: number): void {
  const row = rows.value[index];
  if (!row) return;
  select(row.node);
  const el = rootEl.value?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  el?.focus({ preventScroll: false });
  el?.scrollIntoView({ block: "nearest" });
}

function onKeydown(event: KeyboardEvent): void {
  const index = activeIndex.value;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    focusRow(Math.min(rows.value.length - 1, index + 1));
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    focusRow(Math.max(0, index - 1));
  } else if (event.key === "ArrowRight") {
    const row = rows.value[index];
    if (!row) return;
    event.preventDefault();
    if (row.hasChildren && !row.isOpen) toggle(row.node);
    else if (row.hasChildren && row.isOpen) focusRow(Math.min(rows.value.length - 1, index + 1));
  } else if (event.key === "ArrowLeft") {
    const row = rows.value[index];
    if (!row) return;
    event.preventDefault();
    if (row.hasChildren && row.isOpen) toggle(row.node);
    else focusRow(Math.max(0, index - 1));
  } else if (event.key === "Enter" || event.key === " ") {
    const row = rows.value[index];
    if (!row) return;
    event.preventDefault();
    if (row.hasChildren) toggle(row.node);
    else select(row.node);
  } else if (event.key === "Home") {
    event.preventDefault();
    focusRow(0);
  } else if (event.key === "End") {
    event.preventDefault();
    focusRow(rows.value.length - 1);
  }
}

function onRowClick(row: Row): void {
  if (row.node.disabled) return;
  select(row.node);
  if (row.hasChildren) toggle(row.node);
}

const rootEl = ref<HTMLElement | null>(null);

/* ---------- 图标与配色 ---------- */

const icons: Record<string, string> = {
  java: "Coin",
  xml: "Files",
  md: "Document",
  json: "DataAnalysis",
  yml: "Setting",
  properties: "Tickets",
  package: "CollectionTag",
  file: "Document",
};

/** 按文件名认 pom/package.json 等清单文件（Winc file_kind：pom.xml 为紫色 Package 记号） */
function kindOf(node: ReLayoutTreeNode): string {
  const name = node.label.toLowerCase();
  if (name === "pom.xml" || name === "package.json" || name === "cargo.toml" || name === "go.mod") return "package";
  return node.kind ?? "file";
}

function iconOf(node: ReLayoutTreeNode, open: boolean): string {
  if (node.kind === "root" || node.kind === "folder") return open ? "FolderOpened" : "Folder";
  return icons[kindOf(node)] ?? "Document";
}
</script>

<template>
  <div
    ref="rootEl"
    v-bind="$attrs"
    class="re-layout-tree"
    role="tree"
    tabindex="-1"
    :aria-label="'文件树'"
    @keydown="onKeydown"
  >
    <div
      v-for="(row, index) in rows"
      :key="row.node.id"
      class="re-layout-tree__row"
      :class="{
        'is-active': row.node.id === modelValue,
        'is-current-file': !!currentFileId && row.node.id === currentFileId,
        'is-disabled': row.node.disabled,
        'is-folder': row.hasChildren,
      }"
      :data-index="index"
      role="treeitem"
      :aria-level="row.depth + 1"
      :aria-selected="row.node.id === modelValue"
      :aria-expanded="row.hasChildren ? row.isOpen : undefined"
      :tabindex="row.node.id === modelValue ? 0 : -1"
      :style="{ paddingLeft: `${48 + row.depth * indent}px` }"
      @click="onRowClick(row)"
      @contextmenu.prevent="emit('contextmenu', $event, row.node)"
    >
      <template v-if="showGuides && row.depth > 0">
        <span
          v-for="level in row.depth"
          :key="level"
          class="re-layout-tree__guide"
          aria-hidden="true"
          :style="{ left: `${14 + (level - 1) * indent + 4}px` }"
        />
      </template>
      <span
        class="re-layout-tree__chevron"
        :class="{ 'is-open': row.isOpen, 'is-empty': !row.hasChildren }"
        :style="{ left: `${14 + row.depth * indent + 4}px` }"
        aria-hidden="true"
      >
        <ReIcon v-if="row.hasChildren" :name="row.isOpen ? 'ArrowDown' : 'ArrowRight'" :size="10" />
      </span>
      <span
        class="re-layout-tree__icon-wrap"
        :style="{ left: `${14 + row.depth * indent + 14}px` }"
      >
        <ReIcon
          :name="iconOf(row.node, row.isOpen)"
          :size="row.hasChildren ? 15 : 12"
          class="re-layout-tree__icon"
          :class="`is-${kindOf(row.node)}`"
        />
      </span>
      <span class="re-layout-tree__label" :class="[{ 'is-folder-label': row.hasChildren }, row.node.status ? `is-git-${row.node.status.toLowerCase()}` : '']" :title="row.node.label">{{ row.node.label }}</span>
      <span class="re-layout-tree__actions" @click.stop>
        <slot name="actions" :node="row.node" :active="row.node.id === modelValue" :toggle="() => toggle(row.node)" />
      </span>
      <span v-if="row.node.status && row.hasChildren" class="re-layout-tree__status-dot" :class="`is-${row.node.status.toLowerCase()}`" aria-hidden="true" />
      <span v-else-if="row.node.status" class="re-layout-tree__status" :class="`is-${row.node.status.toLowerCase()}`">{{ row.node.status }}</span>
    </div>

    <p v-if="!rows.length" class="re-layout-tree__empty">
      <slot name="empty">没有可显示的文件</slot>
    </p>
  </div>
</template>

<style scoped>
.re-layout-tree {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 2px 0;
  color: var(--ws-text, var(--text-primary));
  font-size: 13px;
  user-select: none;
}

.re-layout-tree__row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0;
  box-sizing: border-box;
  width: auto;
  height: 24px;
  margin: 1px 8px 0;
  padding-right: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-tree__row:hover {
  background: var(--ws-hover, var(--bg-hover));
}

/* 当前在编辑区打开的文件：灰底（current_file），被选中行覆盖时让位给选中蓝底 */
.re-layout-tree__row.is-current-file:not(.is-active) {
  background: var(--ws-current-file, var(--bg-hover));
}

.re-layout-tree__row.is-active {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-selected-unfocused, var(--ws-selected, var(--bg-elevated)));
}

/* 树获得键盘焦点时选中行用聚焦档（更深一档蓝） */
.re-layout-tree:focus-within .re-layout-tree__row.is-active {
  background: var(--ws-selected, var(--bg-elevated));
}

/* 选中行的左侧品牌条：用绝对定位的直条，不用 inset 阴影（圆角行会让阴影弯成括号） */
.re-layout-tree__row.is-active::before {
  content: "";
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 0;
  width: 2px;
  background: var(--ws-accent, var(--brand-500));
  border-radius: 1px;
  pointer-events: none;
}

.re-layout-tree__row.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.re-layout-tree__row:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--brand-500);
}

/* 逐级引导线：从行左内边距起，每级一根 1px 竖线 */
.re-layout-tree__guide {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--ws-separator, var(--border-subtle));
  pointer-events: none;
}

.re-layout-tree__chevron {
  position: absolute;
  top: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 8px;
  height: 12px;
  transform: translate(-50%, -50%);
  color: var(--ws-text-dim, var(--text-tertiary));
  transition: transform var(--duration-fast, 0.12s) ease;
  pointer-events: none;
}

.re-layout-tree__chevron.is-empty {
  visibility: hidden;
}

.re-layout-tree__icon-wrap {
  position: absolute;
  top: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 15px;
  height: 15px;
  margin-left: 0;
  transform: translateY(-50%);
  pointer-events: none;
}

.re-layout-tree__icon {
  flex: none;
  color: var(--ws-file-plain, var(--text-secondary));
}

.re-layout-tree__icon.is-root,
.re-layout-tree__icon.is-folder {
  color: var(--ws-folder, var(--text-secondary));
}

.re-layout-tree__icon.is-java {
  color: var(--ws-file-java, var(--status-warning));
}

.re-layout-tree__icon.is-xml {
  color: var(--ws-file-xml, var(--status-info, var(--brand-500)));
}

.re-layout-tree__icon.is-md {
  color: var(--ws-file-md, var(--text-secondary));
}

.re-layout-tree__icon.is-json {
  color: var(--ws-file-json, var(--status-warning));
}

.re-layout-tree__icon.is-yml {
  color: var(--ws-file-yml, var(--status-error));
}

.re-layout-tree__icon.is-properties {
  color: var(--ws-file-properties, var(--text-tertiary));
}

.re-layout-tree__icon.is-package {
  color: var(--ws-file-package, var(--brand-500));
}

.re-layout-tree__label.is-folder-label {
  color: var(--ws-text, var(--text-primary));
}

.re-layout-tree__label {
  flex: 1;
  min-width: 0;
  margin-left: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 20px;
}

.re-layout-tree__label.is-git-m {
  color: var(--ws-git-modified, var(--status-warning));
}

.re-layout-tree__label.is-git-a,
.re-layout-tree__label.is-git-u {
  color: var(--ws-git-added, var(--status-success));
}

.re-layout-tree__label.is-git-d {
  color: var(--ws-git-deleted, var(--status-error));
}

.re-layout-tree__label.is-git-c {
  color: var(--ws-git-conflict, var(--status-error));
}

.re-layout-tree__actions {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 2px;
  opacity: 0;
}

.re-layout-tree__row:hover .re-layout-tree__actions,
.re-layout-tree__row.is-active .re-layout-tree__actions,
.re-layout-tree__row:focus-within .re-layout-tree__actions {
  opacity: 1;
}

.re-layout-tree__status {
  flex: none;
  margin-right: 16px;
  font-size: 12px;
  line-height: 1;
  text-align: right;
}

.re-layout-tree__status-dot {
  flex: none;
  width: 6px;
  height: 6px;
  margin-right: 16px;
  border-radius: 50%;
}

.re-layout-tree__status-dot.is-m {
  background: var(--ws-git-modified, var(--status-warning));
}

.re-layout-tree__status-dot.is-a,
.re-layout-tree__status-dot.is-u {
  background: var(--ws-git-added, var(--status-success));
}

.re-layout-tree__status-dot.is-d {
  background: var(--ws-git-deleted, var(--status-error));
}

.re-layout-tree__status-dot.is-c {
  background: var(--ws-git-conflict, var(--status-error));
}

.re-layout-tree__status.is-m {
  color: var(--ws-git-modified, var(--status-warning));
}

.re-layout-tree__status.is-a {
  color: var(--ws-git-added, var(--status-success));
}

.re-layout-tree__status.is-u {
  color: var(--ws-git-added, var(--status-success));
}

.re-layout-tree__status.is-d {
  color: var(--ws-git-deleted, var(--status-error));
}

.re-layout-tree__empty {
  margin: 24px 12px;
  color: var(--text-tertiary);
  font-size: 12px;
  text-align: center;
}
</style>
