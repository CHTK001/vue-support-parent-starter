<script setup lang="ts">
/**
 * ReLayoutStatusBar —— 工作区底部状态栏（Winc / VS Code 版式）。
 *
 * <p>左侧一条文件路径，右侧按「主工作树 / 分支与同步数 / 时间 / 行尾 / 编码 / 缩进 / 语言」
 * 的固定顺序排布；都可单独省略，也支持 {@code items} 追加自定义项与左右插槽。</p>
 */
import ReIcon from "../ReIcon";
import type { ReLayoutStatusItem } from "./types";

defineOptions({ name: "ReLayoutStatusBar", inheritAttrs: false });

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
        <span v-if="workspace" class="re-layout-status__item">
          <ReIcon name="FolderOpened" :size="12" />
          {{ workspace }}
          <ReIcon name="ArrowDown" :size="10" class="re-layout-status__caret" />
        </span>
        <span v-if="branch" class="re-layout-status__item">
          <ReIcon name="Share" :size="12" />
          {{ branch }}
          <span v-if="ahead" class="re-layout-status__sync">↑{{ ahead }}</span>
          <span v-if="behind" class="re-layout-status__sync is-behind">↓{{ behind }}</span>
        </span>
        <span v-if="time" class="re-layout-status__item">{{ time }}</span>
        <span v-if="eol" class="re-layout-status__item">{{ eol }}</span>
        <span v-if="encoding" class="re-layout-status__item">{{ encoding }}</span>
        <span v-if="indent" class="re-layout-status__item">{{ indent }}</span>
        <span v-if="language" class="re-layout-status__item">{{ language }}</span>
        <span v-for="item in items" :key="item.id" class="re-layout-status__item" :title="item.title">
          <ReIcon v-if="item.icon" :name="item.icon" :size="12" />
          {{ item.label }}
        </span>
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
  background: var(--ws-frame, var(--bg-fill));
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
  height: 18px;
  padding: 0 5px;
  overflow: hidden;
  color: var(--ws-text-muted, var(--text-secondary));
  text-overflow: ellipsis;
  border-radius: 6px;
}

.re-layout-status__item > :first-child {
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
