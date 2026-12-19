<script setup lang="ts">
/**
 * ConsolePopoutButton —— 控制台「弹出新页面（纯组件沉浸式）」入口。
 *
 * <p>放在每个控制台顶栏右侧：点击在新标签页打开当前控制台的 `/full` standalone 路由
 * （带当前 `datasourceId` 等查询参数，应用内页签不丢），新页面不套外壳、整个视口就是控制台。</p>
 *
 * <p>已在全屏态（standalone）时不渲染；当前宿主没注册 `/full` 路由时点击抛出 `blocked`
 * 由宿主提示，不打开空白页。</p>
 */
import ReButton from "@repo/ui/re-button";
import { useConsoleFullscreen, type ConsoleFullscreenQuery } from "../../composables/useConsoleFullscreen";

defineOptions({ name: "ConsolePopoutButton" });

const props = withDefaults(
  defineProps<{
    /** 追加 / 覆盖到新页面 URL 的查询参数（如 { panel: "users" }） */
    query?: ConsoleFullscreenQuery;
    /** 悬浮提示与无障碍名称 */
    tip?: string;
    /** 尺寸（thickness 与顶栏其他方形按钮一致时传 default） */
    size?: "small" | "default" | "large";
  }>(),
  {
    query: undefined,
    tip: "在新页面打开（纯组件沉浸式）",
    size: "default",
  },
);

const emit = defineEmits<{
  /** 已发起 window.open */
  (e: "opened", href: string): void;
  /** 当前宿主未注册 /full 全屏路由，无法打开 */
  (e: "blocked"): void;
}>();

const { isFullscreen, fullHref, openFullPage } = useConsoleFullscreen();

function onClick() {
  const href = fullHref(props.query);
  if (openFullPage(props.query)) {
    emit("opened", href);
  } else {
    emit("blocked");
  }
}
</script>

<template>
  <ReButton
    v-if="!isFullscreen"
    layout="square"
    :size="size"
    icon="FullScreen"
    :tip="tip"
    :aria-label="tip"
    data-testid="console-popout"
    @click.stop="onClick"
  />
</template>
