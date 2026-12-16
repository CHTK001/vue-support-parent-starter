<script setup lang="ts">
/**
 * ReCard koi 主题 —— 卡片组件（KoiCard 移植）
 *
 * 独立 div 结构，不依赖 element-plus，样式走 koi 令牌。
 * 兼容 default 主题的 header / shadow / bodyStyle / layout / hoverable / radius / padding props，
 * 业务切换主题不破 API。
 */
import { computed } from "vue";

defineOptions({ name: "ReCard", inheritAttrs: true });

const props = withDefaults(
  defineProps<{
    /** 卡片标题 */
    header?: string;
    /** 阴影强度（兼容 el-card，koi 下视觉统一按主题令牌） */
    shadow?: "always" | "hover" | "never";
    /** 内边距覆盖（保留兼容，默认不启用） */
    bodyStyle?: Record<string, string>;
    /** 是否撑满父容器剩余高度（flex-1） */
    isFlex?: boolean;
    /** 布局：default（标准带框） / simple（无边框、hover 浮起） */
    layout?: "el" | "default" | "simple";
    /** 布局切换过渡动画：不传跟随全局开关（`koi:ui:switch-animation`），false 直接切 */
    switchAnimation?: boolean;
    /** 是否可悬浮（simple 默认开启） */
    hoverable?: boolean;
    /** 圆角（px，默认 12；simple 下限 16） */
    radius?: number;
    /** 内边距（默认 10px 20px） */
    padding?: number | string;
  }>(),
  {
    header: "",
    shadow: "always",
    bodyStyle: () => ({}),
    isFlex: true,
    layout: "el",
    hoverable: false,
  },
);

/** simple 布局：自动关闭边框 + 加大圆角 + 强制 hover 浮起 */
const isSimple = computed<boolean>(() => props.layout === "simple");
const finalHoverable = computed<boolean>(() => (isSimple.value ? true : props.hoverable));
const finalRadius = computed<number>(() =>
  isSimple.value ? Math.max(props.radius ?? 12, 16) : (props.radius ?? 12),
);

const cardStyle = computed<Record<string, string>>(() => ({
  "--koi-card-radius": `${finalRadius.value}px`,
  "--koi-card-padding":
    typeof props.padding === "number" ? `${props.padding}px` : (props.padding ?? "10px 20px"),
}));
</script>

<template>
  <div
    class="koi-card"
    :class="{
      'flex-1': props.isFlex,
      'koi-card--simple': isSimple,
      'koi-card--hoverable': finalHoverable,
    }"
    :style="cardStyle"
  >
    <div v-if="header || $slots.header" class="koi-card__header">
      <slot name="header">{{ header }}</slot>
    </div>
    <div class="koi-card__body" :style="bodyStyle">
      <slot />
    </div>
    <div v-if="$slots.footer" class="koi-card__footer">
      <slot name="footer" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.koi-card {
  display: flex;
  flex-direction: column;
  margin: 5px 6px;
  padding: var(--koi-card-padding, 10px 20px);
  overflow: hidden;
  color: var(--text-primary);
  background-color: var(--bg-container);
  border: 1px solid var(--border-default);
  border-radius: var(--koi-card-radius, var(--el-card-border-radius, var(--el-radius-lg, 12px)));
  transition:
    border-color var(--rm-transition, 150ms var(--ease-out)),
    transform var(--rm-transition, 150ms var(--ease-out)),
    box-shadow var(--rm-transition, 150ms var(--ease-out));

  &:hover {
    border-color: var(--border-strong, var(--rm-border-hover, var(--border-default)));
  }

  &--simple {
    background-color: var(--bg-elevated);
    border-color: transparent;
  }

  &--hoverable:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-md);
  }

  &__header {
    padding-bottom: 8px;
  }

  &__body {
    flex: 1;
  }

  &__footer {
    padding-top: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .koi-card {
    transition: none;
  }

  .koi-card--hoverable:hover {
    transform: none;
  }
}
</style>
