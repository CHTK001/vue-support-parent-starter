<template>
  <div ref="host" class="re-textarea-cm" :style="{ height: `${height}px` }" />
</template>

<script setup lang="ts">
/**
 * CodeMirror 6 编辑器（ReTextarea 的 codemirror 模式）。
 *
 * <p>依赖按需加载：只在切到 codemirror 模式时才 import，避免给不使用该模式的页面加体积。
 * 只挂载 state/view/commands/language 四个包（不含 lang-* 语法包与 autocomplete）。</p>
 */
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    placeholder?: string;
    height?: number;
    readonly?: boolean;
    maxlength?: number;
  }>(),
  { modelValue: "", placeholder: "", height: 220, readonly: false, maxlength: undefined }
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "keydown", event: KeyboardEvent): void;
}>();

const host = ref<HTMLElement | null>(null);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let view: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let modules: any = null;

async function setup(): Promise<void> {
  if (!host.value) {
    return;
  }
  const [{ EditorView, keymap, placeholder }, { EditorState }, { defaultKeymap, history, historyKeymap }, { bracketMatching, defaultHighlightStyle, syntaxHighlighting }] =
    await Promise.all([
      import("@codemirror/view"),
      import("@codemirror/state"),
      import("@codemirror/commands"),
      import("@codemirror/language")
    ]);
  modules = { EditorView, EditorState, placeholder };

  const docFilter = EditorState.transactionFilter.of((tr: { newDoc: { length: number } }) =>
    props.maxlength && tr.newDoc.length > props.maxlength ? [] : [tr as never]
  );

  view = new EditorView({
    parent: host.value,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        history(),
        bracketMatching(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        placeholder(props.placeholder),
        EditorView.lineWrapping,
        EditorState.readOnly.of(props.readonly),
        docFilter,
        EditorView.updateListener.of((update: { docChanged: boolean; state: { doc: { toString: () => string } } }) => {
          if (update.docChanged) {
            emit("update:modelValue", update.state.doc.toString());
          }
        }),
        EditorView.domEventHandlers({
          keydown: (event: KeyboardEvent) => {
            emit("keydown", event);
            return false;
          }
        })
      ]
    })
  });
}

onMounted(() => {
  void setup();
});

watch(
  () => props.modelValue,
  (next: string) => {
    if (!view) {
      return;
    }
    const current = view.state.doc.toString();
    if (next !== current) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: next ?? "" } });
    }
  }
);

watch(
  () => props.readonly,
  (next: boolean) => {
    if (view && modules) {
      view.dispatch({ effects: modules.EditorState.readOnly.reconfigure(next) });
    }
  }
);

onBeforeUnmount(() => {
  view?.destroy();
  view = null;
});

defineExpose({
  focus: () => view?.focus()
});
</script>

<style lang="scss" scoped>
.re-textarea-cm {
  overflow: auto;
  font-size: 14px;
  border-radius: inherit;

  :deep(.cm-editor) {
    height: 100%;
    font-family: var(--font-mono, ui-monospace, monospace);
    background: transparent;
    outline: none;
  }

  :deep(.cm-scroller) {
    line-height: 22px;
  }

  :deep(.cm-content) {
    padding: 0;
  }

  :deep(.cm-placeholder) {
    color: var(--text-tertiary, var(--el-text-color-placeholder));
  }
}
</style>
