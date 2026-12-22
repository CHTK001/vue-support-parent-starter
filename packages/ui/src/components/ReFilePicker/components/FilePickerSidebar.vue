<script setup lang="ts">
/**
 * ReFilePicker 导航窗格 —— 对齐资源管理器左侧「导航窗格」：
 * 窗口底色、分区标题、文件夹图标、按层级缩进、选中浅蓝高亮。
 */
import { ref } from "vue";
import { ArrowDown, ArrowRight } from "@element-plus/icons-vue";
import { resolveFileIcon } from "@repo/assets/file-icons";
import type { FilePickerItem, FilePickerTreeNode } from "../types";
import { samePath } from "../utils";

const props = withDefaults(defineProps<{
  nodes: FilePickerTreeNode[];
  dirs: FilePickerItem[];
  currentPath: string;
  /** 导航窗格宽度（由父级 ResizeHandle 拖拽控制） */
  width?: number;
}>(), { width: 224 });

const emit = defineEmits<{ (e: "navigate", path: string): void }>();

const isCurrent = (path: string): boolean => samePath(path, props.currentPath);

/** 「位置」与「当前目录」两个分组各自可折叠 */
const placesOpen = ref(true);
const dirsOpen = ref(true);
const folderIcon = resolveFileIcon({ directory: true });
</script>

<template>
  <aside class="rfp-nav" :style="{ width: width + 'px' }">
    <button
      type="button"
      class="rfp-nav__title"
      :aria-expanded="placesOpen"
      @click="placesOpen = !placesOpen"
    >
      <el-icon :size="12" class="rfp-nav__chev"><ArrowDown v-if="placesOpen" /><ArrowRight v-else /></el-icon>
      <span>位置</span>
    </button>
    <template v-if="placesOpen">
      <button
        v-for="node in nodes"
        :key="node.key"
        type="button"
        class="rfp-nav__item"
        :class="{ 'is-active': isCurrent(node.key) }"
        :style="{ '--rfp-tree-depth': node.depth }"
        :title="node.key"
        @click="emit('navigate', node.key)"
      >
        <img :src="folderIcon" class="rfp-nav__icon" alt="" aria-hidden="true" />
        <span class="rfp-nav__label">{{ node.name }}</span>
      </button>
    </template>

    <template v-if="dirs.length">
      <button
        type="button"
        class="rfp-nav__title rfp-nav__title--sub"
        :aria-expanded="dirsOpen"
        @click="dirsOpen = !dirsOpen"
      >
        <el-icon :size="12" class="rfp-nav__chev"><ArrowDown v-if="dirsOpen" /><ArrowRight v-else /></el-icon>
        <span>当前目录</span>
      </button>
      <template v-if="dirsOpen">
        <button
          v-for="dir in dirs"
          :key="dir.key"
          type="button"
          class="rfp-nav__item rfp-nav__item--child"
          :class="{ 'is-active': isCurrent(dir.key) }"
          :title="dir.key"
          @click="emit('navigate', dir.key)"
        >
          <span class="rfp-nav__blank" aria-hidden="true" />
          <img :src="folderIcon" class="rfp-nav__icon" alt="" aria-hidden="true" />
          <span class="rfp-nav__label">{{ dir.name }}</span>
        </button>
      </template>
    </template>
  </aside>
</template>

<style scoped>
/* 导航窗格：窗口底色，与右侧内容区用一条竖线分隔 */
.rfp-nav {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 8px 6px;
  border-right: 1px solid var(--rfp-border);
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--rfp-accent) 3%, var(--rfp-chrome)),
    var(--rfp-chrome)
  );
  overflow-y: auto;
}

.rfp-nav__title {
  display: flex;
  align-items: center;
  gap: 3px;
  width: 100%;
  padding: 8px 8px 4px;
  border: none;
  background: transparent;
  color: var(--rfp-text-weak);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-align: left;
  cursor: pointer;
  opacity: 0.85;
}

.rfp-nav__title:hover {
  color: var(--rfp-accent);
  opacity: 1;
}

.rfp-nav__chev {
  flex-shrink: 0;
}

.rfp-nav__title--sub {
  margin-top: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--rfp-border);
}

/* 条目：资源管理器的紧凑行高 + 层级缩进 */
.rfp-nav__item {
  --rfp-tree-depth: 0;
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  max-width: 100%;
  min-height: 30px;
  padding: 0 8px;
  padding-left: calc(8px + var(--rfp-tree-depth) * 14px);
  border: 1px solid transparent;
  border-radius: var(--rfp-radius);
  background: transparent;
  color: var(--rfp-text);
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--ease-out, 0.15s), border-color var(--ease-out, 0.15s);
}

.rfp-nav__item:hover:not(.is-active) {
  background: var(--rfp-hover);
}

/* 选中：主色淡底 + 左侧主色竖条 + 一层很轻的主色投影 */
.rfp-nav__item.is-active {
  background: linear-gradient(
    to right,
    var(--rfp-select-bg),
    color-mix(in srgb, var(--rfp-accent) 6%, transparent)
  );
  border-color: var(--rfp-select-border);
  box-shadow: 0 1px 4px color-mix(in srgb, var(--rfp-accent) 12%, transparent);
  font-weight: 600;
}

.rfp-nav__item.is-active::before {
  content: "";
  position: absolute;
  left: calc(2px + var(--rfp-tree-depth) * 14px);
  top: 5px;
  bottom: 5px;
  width: 3px;
  border-radius: 2px;
  background: var(--rfp-accent);
  box-shadow: 0 0 6px var(--rfp-glow);
}

.rfp-nav__icon {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  object-fit: contain;
}

.rfp-nav__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rfp-nav__blank {
  flex-shrink: 0;
  width: 14px;
}

@media (prefers-reduced-motion: reduce) {
  .rfp-nav__item {
    transition: none;
  }
}
</style>
