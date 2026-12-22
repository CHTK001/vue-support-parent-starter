<script setup lang="ts">
/**
 * ReLayoutStatusBar —— 工作区底部状态栏（Winc / VS Code 版式）。
 *
 * <p>左侧一条文件路径，右侧按「主工作树 / 分支与同步数 / 时间 / 行尾 / 编码 / 缩进 / 语言」
 * 的固定顺序排布；都可单独省略，也支持 {@code items} 追加自定义项与左右插槽。</p>
 */
import ReIcon from "../ReIcon";
import ReLayoutStrokeIcon, { STROKE_ICON_NAMES } from "../ReLayoutStrokeIcon/ReLayoutStrokeIcon.vue";
import type { ReLayoutStatusItem } from "./types";

const emit = defineEmits<{
  (e: "select", key: string, event: MouseEvent): void;
}>();

defineOptions({ name: "ReLayoutStatusBar", inheritAttrs: false });

function isStroke(name?: string): boolean {
  return !!name && STROKE_ICON_NAMES.has(name);
}

const props = withDefaults(
  defineProps<{
    /** 左侧文件路径 */
    path?: string;
    /** 主工作树文案（不传不显示） */
    workspace?: string;
    /** 当前分支 */
    branch?: string;
    /** 领先提交数 */
    ahead?: number;
    /** 落后提交数 */
    behind?: number;
    /** 时间文案 */
    time?: string;
    /** 行尾：CRLF / LF */
    eol?: string;
    /** 编码：UTF-8 等 */
    encoding?: string;
    /** 缩进：如「空格: 4」 */
    indent?: string;
    /** 语言：如 XML / Java */
    language?: string;
    /** 追加的右侧项 */
    items?: ReLayoutStatusItem[];
  }>(),
  { path: "", workspace: "", branch: "", ahead: 0, behind: 0, time: "", eol: "", encoding: "", indent: "", language: "", items: () => [] },
);
</script>

<template>
  <div v-bind="$attrs" class="re-layout-status">
    <div class="re-layout-status__group">
      <slot name="left">
        <span v-if="path" class="re-layout-status__item re-layout-status__path" :title="path">{{ path }}</span>
      </slot>
    </div>

    <div class="re-layout-status__group re-layout-status__group--right">
      <slot name="right">
        <button v-if="workspace" type="button" class="re-layout-status__item" aria-haspopup="dialog" @click="$emit('select', 'workspace', $event)">
          <ReLayoutStrokeIcon v-if="isStroke('workspace')" name="workspace" :width="15" :height="12" class="re-layout-status__icon" />
          <ReIcon v-else name="FolderOpened" :size="12" class="re-layout-status__icon" />
          <span class="re-layout-status__text">{{ workspace }}</span>
          <ReLayoutStrokeIcon name="chevron-down" :width="8" :height="12" class="re-layout-status__caret" />
        </button>
        <button v-if="branch" type="button" class="re-layout-status__item" aria-haspopup="dialog" @click="$emit('select', 'branch', $event)">
          <ReLayoutStrokeIcon v-if="isStroke('branch')" name="branch" :width="12" :height="15" class="re-layout-status__icon" />
          <ReIcon v-else name="Share" :size="12" class="re-layout-status__icon" />
          <span class="re-layout-status__text">{{ branch }}</span>
          <span v-if="ahead" class="re-layout-status__sync">↑{{ ahead }}</span>
          <span v-if="behind" class="re-layout-status__sync is-behind">↓{{ behind }}</span>
        </button>
        <button v-if="time" type="button" class="re-layout-status__item" @click="$emit('select', 'time', $event)"><span class="re-layout-status__text">{{ time }}</span></button>
        <button v-if="eol" type="button" class="re-layout-status__item" aria-haspopup="menu" @click="$emit('select', 'eol', $event)"><span class="re-layout-status__text">{{ eol }}</span></button>
        <button v-if="encoding" type="button" class="re-layout-status__item" aria-haspopup="menu" @click="$emit('select', 'encoding', $event)"><span class="re-layout-status__text">{{ encoding }}</span></button>
        <button v-if="indent" type="button" class="re-layout-status__item" aria-haspopup="menu" @click="$emit('select', 'indent', $event)"><span class="re-layout-status__text">{{ indent }}</span></button>
        <button v-if="language" type="button" class="re-layout-status__item" aria-haspopup="menu" @click="$emit('select', 'language', $event)"><span class="re-layout-status__text">{{ language }}</span></button>
        <button v-for="item in items" :key="item.id" type="button" class="re-layout-status__item" :title="item.title" @click="$emit('select', item.id, $event)">
          <ReLayoutStrokeIcon v-if="item.icon && isStroke(item.icon)" :name="item.icon" :width="12" :height="15" class="re-layout-status__icon" />
          <ReIcon v-else-if="item.icon" :name="item.icon" :size="12" class="re-layout-status__icon" />
          <span class="re-layout-status__text">{{ item.label }}</span>
        </button>
      </slot>
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped>
.re-layout-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
  flex: none;
  gap: 12px;
  height: 26px;
  padding: 0 14px;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 12px;
  /* 与状态栏 / 画布同底（el-card 变量），不再用 --ws-frame 灰底 */
  background: var(--el-card-bg-color, var(--ws-card));
  border-top: 0;
  user-select: none;
}

.re-layout-status__group {
  display: flex;
  align-items: center;
  gap: 15px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.re-layout-status__group--right {
  justify-content: flex-end;
}

.re-layout-status__item {
  display: inline-flex;
  align-items: center;
  gap: 0;
  height: 20px;
  padding: 0 5px;
  overflow: hidden;
  color: var(--ws-text-muted, var(--text-secondary));
  font: inherit;
  text-overflow: ellipsis;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
  pointer-events: auto;
}

.re-layout-status__icon,
.re-layout-status__caret {
  pointer-events: none;
}

.re-layout-status__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}

.re-layout-status__item > .re-layout-status__icon {
  margin-right: 7px;
}

.re-layout-status__item:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-status__path {
  color: var(--ws-text, var(--text-primary));
  font-size: 12px;
}

.re-layout-status__path:hover {
  background: transparent;
}

.re-layout-status__caret {
  margin-left: 7px;
  color: var(--ws-text-dim, var(--text-tertiary));
}

.re-layout-status__sync {
  margin-left: 7px;
  color: var(--ws-accent, var(--text-tertiary));
}

.re-layout-status__sync.is-behind {
  color: var(--ws-git-added, var(--status-success));
}
</style>
