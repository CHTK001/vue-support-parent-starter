<template>
  <div class="re-textarea re-textarea--modern" :class="{ 'is-immersive': immersiveOpen }">
    <div v-if="immersiveOpen" class="re-textarea__immersive-bar">
      <span>沉浸编辑</span>
      <div class="re-textarea__immersive-acts">
        <button type="button" class="re-textarea__mode" @click="immersiveOpen = false">退出（Esc）</button>
      </div>
    </div>
    <div
      class="re-textarea__card"
      :class="{ 'is-disabled': disabled, 'is-fold': phase !== 'idle', 'is-fly': phase === 'fly' }"
      @mousedown="onCardMouseDown"
    >
      <div v-if="phase !== 'idle'" class="re-textarea__envelope" aria-hidden="true">
        <svg class="re-textarea__envelope-back" viewBox="0 0 132 90" preserveAspectRatio="none">
          <path d="M0 0 60 48 0 90z" />
          <path d="M132 0 72 48 132 90z" />
          <path d="M0 90 66 42 132 90z" />
        </svg>
        <svg class="re-textarea__envelope-flap" viewBox="0 0 132 56" preserveAspectRatio="none">
          <path d="M0 0 66 54 132 0z" />
        </svg>
        <svg class="re-textarea__envelope-seal" viewBox="0 0 20 20">
          <circle cx="10" cy="10" r="9" />
          <path d="M10 14.2c-2.7-1.7-4-3-4-4.5 0-1 .8-1.8 1.8-1.8.9 0 1.7.5 2.2 1.3.5-.8 1.3-1.3 2.2-1.3 1 0 1.8.8 1.8 1.8 0 1.5-1.3 2.8-4 4.5z" />
        </svg>
      </div>
      <div
        v-if="!(mode === 'md' && mdView === 'preview')"
        class="re-textarea__editor"
        :class="[`is-mode-${mode}`, { 'is-split': mode === 'md' && mdView === 'split' }]"
      >
        <template v-if="mode === 'codemirror'">
          <CodeMirror
            :model-value="modelValue"
            :placeholder="placeholder"
            :readonly="readonly || disabled"
            :maxlength="maxlength"
            :height="editorHeight"
            @update:model-value="onCodeMirrorInput"
            @keydown="onKeydown"
          />
        </template>
        <template v-else>
          <pre class="re-textarea__highlight" aria-hidden="true"><span v-html="mention.highlightHtml.value"></span></pre>
          <textarea
            ref="textareaRef"
            class="re-textarea__input"
            :value="modelValue"
            :placeholder="placeholder"
            :rows="rows"
            :maxlength="maxlength"
            :disabled="disabled"
            :readonly="readonly"
            :name="name"
            :tabindex="tabindex"
            :aria-label="ariaLabel"
            :style="{ resize: disabled || readonly ? 'none' : resize, ...minStyle }"
            spellcheck="false"
            @input="onInput"
            @keydown="onKeydown"
            @focus="onFocus"
            @blur="onBlur"
            @scroll="syncScroll"
          />
          <div ref="mirrorRef" class="re-textarea__mirror" aria-hidden="true" />
        </template>
      </div>

      <div
        v-if="mode === 'md' && mdView !== 'edit'"
        class="re-textarea__preview"
        :class="{ 'is-only': mdView === 'preview' }"
      >
        <div class="re-md" v-html="mdHtml" />
      </div>

      <div v-if="showFooter" class="re-textarea__footer">
        <div class="re-textarea__footer-left">
          <button
            v-if="variables.length > 0"
            type="button"
            class="re-textarea__icon-btn"
            :title="`插入变量（${mentionShortcutLabel}）`"
            :aria-label="`插入变量（${mentionShortcutLabel}）`"
            :disabled="disabled || readonly"
            @mousedown.prevent
            @click="mention.openAtCaret()"
          >
            <span class="re-textarea__at">@</span>
          </button>
          <div v-if="modeOptions.length > 1" class="re-textarea__modes" role="group" aria-label="编辑模式">
            <button
              v-for="option in modeOptions"
              :key="option.value"
              type="button"
              class="re-textarea__mode"
              :class="{ 'is-on': mode === option.value }"
              :aria-pressed="mode === option.value"
              @click="switchMode(option.value)"
            >{{ option.label }}</button>
          </div>
          <div v-if="mode === 'md'" class="re-textarea__modes" role="group" aria-label="Markdown 视图">
            <button
              v-for="view in mdViewOptions"
              :key="view.value"
              type="button"
              class="re-textarea__mode"
              :class="{ 'is-on': mdView === view.value }"
              :aria-pressed="mdView === view.value"
              @click="mdView = view.value"
            >{{ view.label }}</button>
          </div>
          <slot name="footer-left" />
        </div>
        <div class="re-textarea__footer-right">
          <span v-if="showWordLimit && maxlength" class="re-textarea__count">{{ modelValue.length }} / {{ maxlength }}</span>
          <button
            v-if="immersive"
            type="button"
            class="re-textarea__mode"
            :aria-pressed="immersiveOpen"
            :title="immersiveOpen ? '退出沉浸编辑' : '沉浸编辑'"
            @click="toggleImmersive"
          >{{ immersiveOpen ? "退出沉浸" : "沉浸" }}</button>
          <slot name="footer-right" />
          <button
            v-if="showSend"
            type="button"
            class="re-textarea__send"
            :class="{ 'is-on': !!modelValue.trim() }"
            :disabled="disabled || !modelValue.trim()"
            :aria-label="sendLabel"
            :title="`${sendLabel}（Ctrl+Enter）`"
            @click="submit"
          >
            <slot name="send-icon">{{ sendLabel }}</slot>
          </button>
        </div>
      </div>

      <div v-if="mention.state.value.open" class="re-textarea__popup" :style="popupStyle" role="listbox">
        <button
          v-for="(index, position) in mention.state.value.items"
          :key="index"
          type="button"
          class="re-textarea__popup-item"
          :class="{ 'is-active': position === mention.state.value.active }"
          role="option"
          :aria-selected="position === mention.state.value.active"
          @mousedown.prevent
          @click="mention.pick(index)"
          @mouseenter="mention.state.value = { ...mention.state.value, active: position }"
        >
          <span class="re-textarea__popup-name">{{ variables[index]?.name }}</span>
          <span v-if="variables[index]?.description" class="re-textarea__popup-desc">{{ variables[index]?.description }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, useSlots, watch } from "vue";
import { useDraft, useMentions, type ReTextareaVariable } from "../useReTextarea";
import CodeMirror from "./CodeMirror.vue";
import { loadMarkdownRenderer } from "../markdown";

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    placeholder?: string;
    rows?: number;
    maxlength?: number;
    showWordLimit?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    resize?: "none" | "both" | "horizontal" | "vertical";
    autofocus?: boolean;
    name?: string;
    tabindex?: number | string;
    ariaLabel?: string;
    minHeight?: number | string;
    variables?: ReTextareaVariable[];
    insertFormat?: string;
    submitShortcut?: boolean;
    mentionShortcut?: string;
    showSend?: boolean;
    sendLabel?: string;
    sendAnimation?: boolean;
    draftId?: string;
    restoreDraft?: boolean;
    saveDraftDelay?: number;
    /** 编辑模式（text 默认 / md / codemirror）；数组形式表示允许在这些模式间切换 */
    editorMode?: "text" | "md" | "codemirror" | Array<"text" | "md" | "codemirror">;
    /** 初始 md 视图（edit 仅编辑 / split 左右分栏 / preview 仅预览） */
    markdownView?: "edit" | "split" | "preview";
    /** 沉浸模式（铺满视口、隐藏周边） */
    immersive?: boolean;
  }>(),
  {
    modelValue: "",
    placeholder: "",
    rows: 3,
    maxlength: undefined,
    showWordLimit: false,
    disabled: false,
    readonly: false,
    resize: "none",
    autofocus: false,
    name: undefined,
    tabindex: undefined,
    ariaLabel: undefined,
    minHeight: undefined,
    variables: () => [],
    insertFormat: "{{%s}}",
    submitShortcut: true,
    mentionShortcut: "Ctrl+/",
    showSend: false,
    sendLabel: "发送",
    sendAnimation: true,
    draftId: undefined,
    restoreDraft: true,
    saveDraftDelay: 300,
    editorMode: "text",
    markdownView: "split",
    immersive: false
  }
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "submit"): void;
  (e: "input", value: string): void;
  (e: "focus", event: FocusEvent): void;
  (e: "blur", event: FocusEvent): void;
  (e: "mention-pick", variable: ReTextareaVariable): void;
  (e: "draft-restored", value: string): void;
}>();

const textareaRef = ref<HTMLTextAreaElement | null>(null);
const mirrorRef = ref<HTMLElement | null>(null);
/** 发送动效阶段：idle → fold（折成信封）→ fly（飞走）→ idle */
const phase = ref<"idle" | "fold" | "fly">("idle");

const MODE_LABELS: Record<string, string> = { text: "文本", md: "Markdown", codemirror: "代码" };
const modeOptions = computed(() => {
  const raw = props.editorMode;
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((value) => ({ value, label: MODE_LABELS[value] ?? value }));
});
const mode = ref<string>(Array.isArray(props.editorMode) ? props.editorMode[0] : props.editorMode);
const mdView = ref<"edit" | "split" | "preview">(props.markdownView);
const mdViewOptions = [
  { value: "edit", label: "编辑" },
  { value: "split", label: "分栏" },
  { value: "preview", label: "预览" }
] as const;
const mdHtml = ref("");
const editorHeight = computed(() => (typeof props.minHeight === "number" ? props.minHeight : 220));

/** 切模式：进入 md 时懒加载渲染器并立刻出预览 */
async function switchMode(next: string): Promise<void> {
  mode.value = next;
  if (next === "md") {
    await refreshMarkdown();
  }
}

async function refreshMarkdown(): Promise<void> {
  const renderer = await loadMarkdownRenderer();
  mdHtml.value = renderer.render(props.modelValue ?? "");
}

function onCodeMirrorInput(next: string): void {
  value.value = next;
  emit("input", next);
}

const value = computed({
  get: () => props.modelValue,
  set: (next: string) => emit("update:modelValue", next)
});

const mention = useMentions({
  value,
  variables: () => props.variables ?? [],
  insertFormat: () => props.insertFormat,
  onPick: (variable) => emit("mention-pick", variable)
});
const draft = useDraft({
  id: () => props.draftId,
  value: value as never,
  delay: () => props.saveDraftDelay,
  restore: () => props.restoreDraft
});

const mentionShortcutLabel = computed(() => props.mentionShortcut || "Ctrl+/");
const slots = useSlots();
const showFooter = computed(
  () =>
    props.showSend ||
    props.showWordLimit ||
    props.immersive ||
    (props.variables?.length ?? 0) > 0 ||
    modeOptions.value.length > 1 ||
    !!slots["footer-left"] ||
    !!slots["footer-right"]
);
const popupStyle = computed(() => ({ left: `${mention.state.value.left}px`, top: `${mention.state.value.top}px` }));
const minStyle = computed(() =>
  props.minHeight === undefined
    ? {}
    : { minHeight: typeof props.minHeight === "number" ? `${props.minHeight}px` : props.minHeight }
);

const immersiveOpen = ref(false);

/** 进入/退出沉浸（Esc 或再点一次按钮） */
function toggleImmersive(): void {
  immersiveOpen.value = !immersiveOpen.value;
  if (immersiveOpen.value) {
    window.addEventListener("keydown", onImmersiveKey, true);
    nextTick(() => textareaRef.value?.focus());
  } else {
    window.removeEventListener("keydown", onImmersiveKey, true);
  }
}

function onImmersiveKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    immersiveOpen.value = false;
    window.removeEventListener("keydown", onImmersiveKey, true);
  }
}

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onImmersiveKey, true);
});

function onInput(event: Event): void {
  const next = (event.target as HTMLTextAreaElement).value;
  value.value = next;
  emit("input", next);
  mention.detect();
  syncScroll();
}

// md 模式下正文变化时刷新预览（防抖，避免每次按键都跑 marked）
let mdTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => props.modelValue,
  () => {
    if (mode.value !== "md") {
      return;
    }
    if (mdTimer) {
      clearTimeout(mdTimer);
    }
    mdTimer = setTimeout(() => {
      void refreshMarkdown();
    }, 180);
  }
);

onBeforeUnmount(() => {
  if (mdTimer) {
    clearTimeout(mdTimer);
  }
});

function onKeydown(event: KeyboardEvent): void {
  const result = mention.onKeydown(event);
  if (result.submit && props.submitShortcut && !props.disabled) {
    event.preventDefault();
    submit();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "/") {
    event.preventDefault();
    mention.openAtCaret();
  }
}

function onFocus(event: FocusEvent): void {
  emit("focus", event);
}

function onBlur(event: FocusEvent): void {
  mention.close();
  emit("blur", event);
}

/** 在光标处插入文本（业务「插入变量」按钮用） */
function insertText(text: string): void {
  const el = textareaRef.value;
  if (!el) {
    value.value = `${value.value}${text}`;
    return;
  }
  const start = el.selectionStart ?? value.value.length;
  const end = el.selectionEnd ?? start;
  value.value = `${value.value.slice(0, start)}${text}${value.value.slice(end)}`;
  requestAnimationFrame(() => {
    el.focus();
    const caret = start + text.length;
    el.setSelectionRange(caret, caret);
  });
}

function onCardMouseDown(event: MouseEvent): void {
  const target = event.target as HTMLElement;
  if (target === event.currentTarget || target.classList.contains("re-textarea__editor")) {
    event.preventDefault();
    textareaRef.value?.focus({ preventScroll: true });
  }
}

function syncScroll(): void {
  const highlight = textareaRef.value?.previousElementSibling as HTMLElement | null;
  if (highlight) {
    highlight.scrollTop = textareaRef.value?.scrollTop ?? 0;
  }
}

/** 发送：折叠成信封 → 飞走 → 抛 submit（可关；prefers-reduced-motion 直接跳过动效） */
function submit(): void {
  if (props.disabled || !props.modelValue.trim() || phase.value !== "idle") {
    return;
  }
  mention.close();
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!props.sendAnimation || reduce) {
    emit("submit");
    return;
  }
  phase.value = "fold";
  window.setTimeout(() => {
    phase.value = "fly";
    window.setTimeout(() => {
      phase.value = "idle";
      emit("submit");
    }, 620);
  }, 460);
}

function focus(): void {
  textareaRef.value?.focus();
}

function blur(): void {
  textareaRef.value?.blur();
}

function clearDraft(): void {
  draft.clearDraft();
}

function hasDraft(): boolean {
  return draft.hasDraft();
}

function insertMention(): void {
  mention.openAtCaret();
}

onMounted(async () => {
  await nextTick();
  mention.bind(textareaRef.value, mirrorRef.value);
  draft.restoreDraft();
  if (draft.restored.value) {
    emit("draft-restored", value.value);
  }
  if (props.autofocus) {
    textareaRef.value?.focus();
  }
  if (mode.value === "md") {
    await refreshMarkdown();
  }
});

// 切换 text ↔ md（textarea 会重建）/ codemirror 后，@ 提层要重新绑定到新的 textarea
watch(textareaRef, (el) => {
  mention.bind(el, mirrorRef.value);
});

watch(
  () => props.draftId,
  () => {
    if (draft.restored.value) {
      emit("draft-restored", value.value);
    }
  }
);

defineExpose({ focus, blur, clearDraft, hasDraft, insertMention, insertText, toggleImmersive });
</script>

<style lang="scss" scoped>
.re-textarea {
  position: relative;
  transition: inset 0.24s var(--ease-out, ease);

  &.is-immersive {
    position: fixed;
    inset: 12px;
    z-index: 2400;
    display: flex;
    flex-direction: column;
    padding: 12px;
    background: var(--bg-container, var(--el-bg-color));
    border: 1px solid var(--border-default, var(--el-border-color));
    border-radius: var(--radius-lg, 12px);
    box-shadow: var(--shadow-xl, 0 24px 60px rgb(0 0 0 / 22%));

    .re-textarea__card {
      flex: 1;
      min-height: 0;
    }

    .re-textarea__editor {
      flex: 1;
      min-height: 0;
    }

    .re-textarea__preview {
      max-height: none;
    }
  }

  &__immersive-bar {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
    font-size: 12px;
    color: var(--text-secondary, var(--el-text-color-regular));
  }

  &__card {
    display: flex;
    flex-direction: column;
    padding: 10px 10px 6px;
    background: var(--bg-container, var(--el-bg-color));
    border: 1px solid var(--border-default, var(--el-border-color));
    border-radius: var(--radius-md, 10px);
    transition: border-color 0.18s var(--ease-out, ease), box-shadow 0.18s var(--ease-out, ease),
      height 0.46s cubic-bezier(0.3, 1.2, 0.45, 1), transform 0.62s cubic-bezier(0.45, -0.15, 0.7, 0.5),
      opacity 0.62s ease;

    &:focus-within {
      border-color: var(--brand-400, var(--el-color-primary));
      box-shadow: 0 0 0 3px var(--brand-50, var(--el-color-primary-light-9));
    }

    &.is-disabled {
      background: var(--bg-fill, var(--el-disabled-bg-color));
      opacity: 0.7;
    }

    &.is-fold {
      height: 96px;
      overflow: hidden;
    }

    &.is-fold .re-textarea__editor,
    &.is-fold .re-textarea__footer {
      opacity: 0;
      pointer-events: none;
    }

    &.is-fly {
      opacity: 0;
      transform: translate(120px, -150px) rotate(-14deg) scale(0.55);
    }
  }

  &__editor,
  &__footer {
    transition: opacity 0.2s var(--ease-out, ease);
  }

  &__editor.is-split {
    min-height: 160px;
  }

  &__modes {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    background: var(--bg-fill, var(--el-fill-color));
    border-radius: 8px;
  }

  &__mode {
    padding: 2px 8px;
    font-size: 11.5px;
    color: var(--text-tertiary, var(--el-text-color-secondary));
    cursor: pointer;
    background: none;
    border: 0;
    border-radius: 6px;

    &.is-on {
      color: var(--text-primary, var(--el-text-color-primary));
      background: var(--bg-container, var(--el-bg-color));
      box-shadow: var(--shadow-sm, 0 1px 2px rgb(0 0 0 / 8%));
    }
  }

  &__preview {
    flex: 1;
    min-height: 160px;
    max-height: 420px;
    margin-top: 6px;
    padding: 10px 12px;
    overflow: auto;
    background: var(--bg-fill, var(--el-fill-color-lighter));
    border: 1px solid var(--border-default, var(--el-border-color));
    border-radius: var(--radius-md, 8px);

    &.is-only {
      min-height: 220px;
    }
  }

  &__envelope {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
  }

  &__envelope-back,
  &__envelope-flap,
  &__envelope-seal {
    position: absolute;
  }

  &__envelope-back {
    inset: 0;
    width: 100%;
    height: 100%;

    path {
      fill: var(--bg-fill, var(--el-fill-color-light));
      stroke: var(--border-default, var(--el-border-color));
      stroke-width: 1;
    }
  }

  &__envelope-flap {
    top: 0;
    left: 0;
    width: 100%;
    height: 62%;
    transform-origin: 50% 0;
    transform: rotateX(178deg);

    path {
      fill: var(--bg-container, var(--el-bg-color));
      stroke: var(--border-default, var(--el-border-color));
      stroke-width: 1;
    }
  }

  &__envelope-seal {
    top: 50%;
    left: 50%;
    width: 20px;
    height: 20px;
    margin: -6px 0 0 -10px;

    circle {
      fill: var(--brand-500, var(--el-color-primary));
      stroke: none;
    }

    path {
      fill: var(--text-inverse, #fff);
      stroke: none;
    }
  }

  &__card.is-fold &__envelope-flap {
    transform: none;
  }

  &__card.is-fold &__envelope-flap,
  &__card.is-fold &__envelope-seal {
    transition: transform 0.5s cubic-bezier(0.34, 1.45, 0.64, 1) 0.1s;
  }

  &__card.is-fold &__envelope-seal {
    transform: none;
  }

  &__editor {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
  }

  &__input,
  &__highlight,
  &__mirror {
    width: 100%;
    margin: 0;
    padding: 0;
    font: inherit;
    font-size: 14px;
    line-height: 22px;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    border: 0;
  }

  &__input {
    position: relative;
    z-index: 1;
    min-height: 66px;
    color: transparent;
    caret-color: var(--text-primary, var(--el-text-color-primary));
    background: none;
    outline: none;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }

    &::placeholder {
      color: var(--text-tertiary, var(--el-text-color-placeholder));
    }

    &::selection {
      background: var(--brand-100, var(--el-color-primary-light-8));
      color: transparent;
    }
  }

  &__highlight {
    position: absolute;
    inset: 0;
    overflow: hidden;
    color: var(--text-primary, var(--el-text-color-primary));
    pointer-events: none;
  }

  &__mirror {
    position: absolute;
    inset: 0;
    visibility: hidden;
    pointer-events: none;
  }

  :deep(.re-textarea__mention) {
    color: var(--brand-500, var(--el-color-primary));
    background: var(--brand-50, var(--el-color-primary-light-9));
    border-radius: 4px;
  }

  &__footer {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 6px;
  }

  &__footer-left,
  &__footer-right {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  &__icon-btn {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    color: var(--text-tertiary, var(--el-text-color-secondary));
    cursor: pointer;
    background: none;
    border: 0;
    border-radius: 8px;

    &:hover {
      color: var(--text-primary, var(--el-text-color-primary));
      background: var(--bg-hover, var(--el-fill-color-light));
    }
  }

  &__at {
    font-size: 15px;
    font-weight: 600;
  }

  &__count {
    font-size: 12px;
    color: var(--text-tertiary, var(--el-text-color-secondary));
  }

  &__send {
    height: 28px;
    padding: 0 12px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-tertiary, var(--el-text-color-secondary));
    cursor: default;
    background: var(--bg-fill, var(--el-fill-color));
    border: 0;
    border-radius: 8px;

    &.is-on {
      color: var(--text-inverse, #fff);
      cursor: pointer;
      background: var(--brand-500, var(--el-color-primary));
    }
  }

  &__popup {
    position: absolute;
    z-index: 30;
    display: flex;
    flex-direction: column;
    min-width: 180px;
    max-width: 280px;
    padding: 4px;
    background: var(--bg-container, var(--el-bg-color-overlay));
    border: 1px solid var(--border-default, var(--el-border-color));
    border-radius: var(--radius-md, 10px);
    box-shadow: var(--shadow-lg, 0 8px 24px rgb(0 0 0 / 12%));
    animation: re-textarea-pop 0.18s cubic-bezier(0.3, 1.35, 0.5, 1);
  }

  &__popup-item {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 6px 8px;
    font-size: 13px;
    color: var(--text-primary, var(--el-text-color-primary));
    text-align: left;
    cursor: pointer;
    background: none;
    border: 0;
    border-radius: 6px;

    &.is-active {
      background: var(--brand-50, var(--el-color-primary-light-9));
    }
  }

  &__popup-name {
    font-family: var(--font-mono, ui-monospace, monospace);
  }

  &__popup-desc {
    overflow: hidden;
    font-size: 11px;
    color: var(--text-tertiary, var(--el-text-color-secondary));
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

@keyframes re-textarea-pop {
  from {
    opacity: 0;
    transform: translateY(-4px) scale(0.96);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .re-textarea__card,
  .re-textarea__popup {
    transition: none !important;
    animation: none !important;
  }
}
</style>
