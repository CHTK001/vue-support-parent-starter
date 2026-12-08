<template>
  <el-breadcrumb
    class="re-breadcrumb"
    :class="['re-breadcrumb--' + size, { 're-breadcrumb--custom-sep': $slots.separator }]"
    :separator="$slots.separator ? '' : separatorText()"
    :aria-label="ariaLabel"
  >
    <el-breadcrumb-item
      v-for="(item, index) in items"
      :key="item.key ?? index"
      :class="{ 'is-active': isLast(index) }"
    >
      <!-- 自定义链接/文本内容：保留原 click 语义（emit + pushState + disabled） -->
      <a
        v-if="!isLast(index) && item.href"
        class="re-breadcrumb__link"
        :href="item.href"
        @click.prevent="handleClick(item, index, $event)"
      >
        <slot name="item" :item="item" :index="index" :isLast="isLast(index)">
          <el-icon v-if="item.icon" class="re-breadcrumb__icon">
            <component :is="item.icon" />
          </el-icon>
          <span class="re-breadcrumb__label">{{ item.label }}</span>
        </slot>
      </a>
      <span
        v-else
        class="re-breadcrumb__text"
        :aria-current="isLast(index) ? 'page' : undefined"
      >
        <slot name="item" :item="item" :index="index" :isLast="isLast(index)">
          <el-icon v-if="item.icon" class="re-breadcrumb__icon">
            <component :is="item.icon" />
          </el-icon>
          <span class="re-breadcrumb__label">{{ item.label }}</span>
        </slot>
      </span>
      <!-- 提供 separator 插槽时：el 原生分隔符置空，用自有 span 承载插槽内容 -->
      <span
        v-if="!isLast(index) && $slots.separator"
        class="re-breadcrumb__separator"
        aria-hidden="true"
      >
        <slot name="separator" :separator="separatorText()">
          {{ separatorText() }}
        </slot>
      </span>
    </el-breadcrumb-item>
  </el-breadcrumb>
</template>

<script setup lang="ts">
/**
 * ReBreadcrumb —— 面包屑导航组件（基于 el-breadcrumb 基座）
 *
 * 支持自定义分隔符、图标、跳转
 *   <ReBreadcrumb :items="[{ label: '首页', href: '/' }, { label: '详情' }]" />
 *
 * 说明：分隔符由 el-breadcrumb 原生 `separator` 承担（字符串/函数求值），
 * 逐项的链接/图标/点击语义（emit click + pushState + disabled）保留在默认插槽内容里。
 */
import { ElBreadcrumb, ElBreadcrumbItem, ElIcon } from "element-plus";
import type { BreadcrumbItem } from "./types";

interface Props {
  /** 面包屑项 */
  items: BreadcrumbItem[];
  /** 自定义分隔符（字符串或求值函数） */
  separator?: string | (() => string);
  /** 尺寸 */
  size?: "small" | "default" | "large";
  /** a11y 标签 */
  ariaLabel?: string;
  /** 是否使用 Element Plus 风格（更大间距） */
  block?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  separator: "/",
  size: "default",
  ariaLabel: "Breadcrumb",
  block: false,
});

const emit = defineEmits<{
  (e: "click", item: BreadcrumbItem, index: number, event: MouseEvent): void;
}>();

const isLast = (index: number): boolean => index === props.items.length - 1;

/** el-breadcrumb 的 separator 只接受字符串；函数分隔符在此求值为字符串 */
const separatorText = (): string =>
  typeof props.separator === "function" ? props.separator() : props.separator;

const handleClick = (item: BreadcrumbItem, index: number, event: MouseEvent) => {
  if (item.disabled) {
    event.preventDefault();
    return;
  }
  emit("click", item, index, event);
  if (item.to) {
    // 简化处理：to 字符串支持 history.pushState（不在组件内强制依赖 router）
    if (typeof item.to === "string") {
      window.history.pushState({}, "", item.to);
    }
  }
};
</script>

<style scoped>
.re-breadcrumb {
  font-size: 14px;
  color: var(--el-text-color-regular);
  line-height: 1.5;
}

/* 用项目类覆盖 el-breadcrumb 的项间距，保持原尺寸语义 */
.re-breadcrumb--large :deep(.el-breadcrumb__item + .el-breadcrumb__item) {
  margin-left: 12px;
}
.re-breadcrumb--small :deep(.el-breadcrumb__item + .el-breadcrumb__item) {
  margin-left: 4px;
}

.re-breadcrumb__link,
.re-breadcrumb__text {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  text-decoration: none;
  color: var(--el-text-color-regular);
  transition: color 0.2s;
}

.re-breadcrumb__link:hover {
  color: var(--el-color-primary);
}

/* is-active 落在 el-breadcrumb-item 根（li.el-breadcrumb__item）上 */
:deep(.el-breadcrumb__item.is-active) .re-breadcrumb__text {
  color: var(--el-text-color-primary);
  font-weight: 500;
}

.re-breadcrumb__icon {
  font-size: 14px;
  flex-shrink: 0;
}

/* 自定义分隔符（separator 插槽）；el 原生空分隔符一并压制 */
.re-breadcrumb__separator,
.re-breadcrumb :deep(.el-breadcrumb__separator) {
  margin: 0 8px;
  color: var(--el-text-color-placeholder);
  user-select: none;
}
.re-breadcrumb--large .re-breadcrumb__separator,
.re-breadcrumb--large :deep(.el-breadcrumb__separator) {
  margin: 0 12px;
}
.re-breadcrumb--small .re-breadcrumb__separator,
.re-breadcrumb--small :deep(.el-breadcrumb__separator) {
  margin: 0 4px;
}
/* EP 2.14 的 ElBreadcrumbItem 对末项也恒渲染分隔符 span，压掉末项那份 */
.re-breadcrumb :deep(.el-breadcrumb__item:last-child .el-breadcrumb__separator) {
  display: none;
}
/* 提供 separator 插槽时：el 原生分隔符置空串（空文本节点不命中 :empty），整份隐藏，由自有 span 承载 */
.re-breadcrumb--custom-sep :deep(.el-breadcrumb__separator) {
  display: none;
}
</style>
