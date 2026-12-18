<template>
  <div class="re-textarea re-textarea--el">
    <el-input
      ref="inputRef"
      type="textarea"
      :model-value="modelValue"
      :placeholder="placeholder"
      :rows="rows"
      :autosize="autosize"
      :maxlength="maxlength"
      :show-word-limit="showWordLimit"
      :clearable="clearable"
      :disabled="disabled"
      :readonly="readonly"
      :resize="resize"
      :autofocus="autofocus"
      :name="name"
      :tabindex="tabindex"
      :input-style="inputStyle"
      :aria-label="ariaLabel"
      v-bind="$attrs"
      @update:model-value="onUpdate"
      @input="onInput"
      @change="(value: string) => emit('change', value)"
      @clear="() => emit('clear')"
      @keydown="onKeydown"
      @focus="onFocus"
      @blur="onBlur"
    >
      <template v-for="(_, slot) in $slots" #[slot]="slotProps">
        <slot :name="slot" v-bind="slotProps ?? {}" />
      </template>
    </el-input>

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
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { ElInput } from "element-plus";
import { useDraft, useMentions, type ReTextareaVariable } from "../useReTextarea";

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    placeholder?: string;
    rows?: number;
    autosize?: boolean | { minRows?: number; maxRows?: number };
    maxlength?: number;
    showWordLimit?: boolean;
    clearable?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    resize?: "none" | "both" | "horizontal" | "vertical";
    autofocus?: boolean;
    name?: string;
    tabindex?: number | string;
    inputStyle?: string | Record<string, string>;
    ariaLabel?: string;
    variables?: ReTextareaVariable[];
    insertFormat?: string;
    submitShortcut?: boolean;
    draftId?: string;
    restoreDraft?: boolean;
    saveDraftDelay?: number;
  }>(),
  {
    modelValue: "",
    placeholder: "",
    rows: 3,
    autosize: false,
    maxlength: undefined,
    showWordLimit: false,
    clearable: false,
    disabled: false,
    readonly: false,
    resize: "vertical",
    autofocus: false,
    name: undefined,
    tabindex: undefined,
    inputStyle: undefined,
    ariaLabel: undefined,
    variables: () => [],
    insertFormat: "{{%s}}",
    submitShortcut: true,
    draftId: undefined,
    restoreDraft: true,
    saveDraftDelay: 300
  }
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "submit"): void;
  (e: "input", value: string): void;
  (e: "change", value: string): void;
  (e: "clear"): void;
  (e: "focus", event: FocusEvent): void;
  (e: "blur", event: FocusEvent): void;
  (e: "mention-pick", variable: ReTextareaVariable): void;
  (e: "draft-restored", value: string): void;
}>();

const inputRef = ref<InstanceType<typeof ElInput> | null>(null);
const inner = ref<HTMLTextAreaElement | null>(null);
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

const popupStyle = computed(() => ({
  left: `${mention.state.value.left}px`,
  top: `${mention.state.value.top}px`
}));

function bindInner(): void {
  const el = (inputRef.value as unknown as { textarea?: HTMLTextAreaElement } | null)?.textarea ?? null;
  inner.value = el;
  mention.bind(el, null);
}

function onUpdate(next: string): void {
  value.value = next;
}

function onInput(next: string): void {
  emit("input", next);
  mention.detect();
}

function onKeydown(event: Event | KeyboardEvent): void {
  const evt = event as KeyboardEvent;
  const result = mention.onKeydown(evt);
  if (result.submit && props.submitShortcut && !props.disabled) {
    evt.preventDefault();
    emit("submit");
  }
  if ((evt.ctrlKey || evt.metaKey) && evt.key === "/") {
    evt.preventDefault();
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
  const el = inner.value;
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

function focus(): void {
  (inputRef.value as unknown as { focus?: () => void } | null)?.focus?.();
}

function blur(): void {
  (inputRef.value as unknown as { blur?: () => void } | null)?.blur?.();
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
  bindInner();
  draft.restoreDraft();
  if (draft.restored.value) {
    emit("draft-restored", value.value);
  }
});

watch(
  () => props.draftId,
  () => {
    if (draft.restored.value) {
      emit("draft-restored", value.value);
    }
  }
);

defineExpose({ focus, blur, clearDraft, hasDraft, insertMention, insertText });
</script>

<style lang="scss" scoped>
.re-textarea {
  position: relative;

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
    border-radius: var(--radius-md, 8px);
    box-shadow: var(--shadow-lg, 0 8px 24px rgb(0 0 0 / 12%));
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
    font-size: 12.5px;
  }

  &__popup-desc {
    overflow: hidden;
    font-size: 11px;
    color: var(--text-tertiary, var(--el-text-color-secondary));
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
