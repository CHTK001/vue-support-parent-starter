<template>
  <component :is="resolved" ref="inner" v-bind="$attrs">
    <template v-for="(_, slot) in $slots" #[slot]="slotProps">
      <slot :name="slot" v-bind="slotProps ?? {}" />
    </template>
  </component>
</template>

<script setup lang="ts">
/**
 * ReTextarea — 多行文本输入（layout: el / modern，default 等同 el）
 *
 * <p>能力覆盖 el-input textarea 的全部常用项（rows/autosize/word-limit/clearable/resize/...），
 * 并叠加三项增强：</p>
 * <ul>
 *   <li><b>@ 变量</b>：传入 `variables` 后，输入 `@` 或按 `Ctrl+/` 弹出变量列表，回车/点击插入
 *       `{{变量名}}`（`insertFormat` 可改）；</li>
 *   <li><b>草稿落盘</b>：传 `draftId` 即把内容实时写入 localStorage，刷新不丢；业务保存成功后调
 *       `clearDraft()` 主动清除（组件不自动清，避免保存失败时丢字）；</li>
 *   <li><b>快捷提交</b>：`Ctrl/Cmd+Enter` 抛 `submit`；modern 布局带发送按钮与「折成信封飞走」动效
 *       （`sendAnimation` 可关，尊重 prefers-reduced-motion）。</li>
 * </ul>
 */
import { computed, ref } from "vue";
import El from "./layouts/El.vue";
import Modern from "./layouts/Modern.vue";

interface ReTextareaExpose {
  focus?: () => void;
  blur?: () => void;
  clearDraft?: () => void;
  hasDraft?: () => boolean;
  insertMention?: () => void;
  insertText?: (text: string) => void;
}

const props = withDefaults(
  defineProps<{
    /** 外观：el（默认，等同 el-input）/ default（同 el）/ modern */
    layout?: "el" | "default" | "modern";
  }>(),
  { layout: "el" }
);

const inner = ref<ReTextareaExpose | null>(null);

const resolved = computed(() => (String(props.layout).toLowerCase() === "modern" ? Modern : El));

function focus(): void {
  inner.value?.focus?.();
}

function blur(): void {
  inner.value?.blur?.();
}

/** 清除该 draftId 的本地草稿（业务保存成功后调用） */
function clearDraft(): void {
  inner.value?.clearDraft?.();
}

/** 是否有未清除的本地草稿 */
function hasDraft(): boolean {
  return inner.value?.hasDraft?.() ?? false;
}

/** 在光标处插入 `@` 并打开变量列表 */
function insertMention(): void {
  inner.value?.insertMention?.();
}

/** 在光标处插入文本（业务「插入变量」按钮用） */
function insertText(text: string): void {
  inner.value?.insertText?.(text);
}

defineExpose({ focus, blur, clearDraft, hasDraft, insertMention, insertText });
</script>
