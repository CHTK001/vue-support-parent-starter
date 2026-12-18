<script setup lang="ts">
/**
 * ReInput Modern 布局 —— 现代化扁平输入框
 *
 * 设计特点：
 *   - 扁平设计，无 box-shadow
 *   - 1px 细边框，focus 时边框变色
 *   - 大圆角（8px）
 *   - 平滑过渡动画
 */
import { ref, computed, useAttrs, nextTick } from "vue";
import "../../shared/modern-vars.css";

defineOptions({ name: "ReInputModern", inheritAttrs: false });

const emit = defineEmits<{
  (e: "clear"): void;
  (e: "pick-history", text: string): void;
  (e: "remove-history", text: string): void;
  (e: "history-hover", index: number): void;
  (e: "clear-history"): void;
}>();

const model = defineModel<string | number | null | undefined>({ default: "" });

/**
 * 属性分流：包裹层只留 class / style 与事件监听，其余属性下发给真实控件。
 *
 * <p>为什么需要分开：{@code v-bind="$attrs"} 若整体挂在包裹层 {@code .rm-input-wrap}
 * 上，{@code name} / {@code autocomplete} / {@code inputmode} / {@code data-*} 都会落在
 * div 上——表单提交拿不到 name、浏览器自动填充不认、自动化也定位不到控件。
 * 而 `el` 布局的 ElInput 本身把 class/style 留根、其余合并到内层 input/textarea，
 * 这里与它对齐，两种布局的属性落点一致。</p>
 *
 * <p>事件监听留在包裹层：input / keyup / paste / change 都会冒泡上来，
 * 挂在包裹层同样只触发一次，且点击包裹层留白区也能命中；唯独 focus / blur
 * 不冒泡，必须单独下发到控件，否则 {@code @blur} 永远不会触发。</p>
 */
const attrs = useAttrs();

const wrapperAttrs = computed<Record<string, unknown>>(() => {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(attrs)) {
    if (key === "class" || key === "style") {
      out[key] = attrs[key];
    } else if (key.startsWith("on") && key !== "onFocus" && key !== "onBlur") {
      out[key] = attrs[key];
    }
  }
  return out;
});

const controlAttrs = computed<Record<string, unknown>>(() => {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(attrs)) {
    if (key === "class" || key === "style") continue;
    if (key.startsWith("on") && key !== "onFocus" && key !== "onBlur") continue;
    out[key] = attrs[key];
  }
  return out;
});

const props = withDefaults(
  defineProps<{
    type?: string;
    placeholder?: string;
    clearable?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    /** 只读且按纯文本呈现（ReInput 的 readonly="none" 透传）：去掉外框、底色与内边距 */
    readonlyPlain?: boolean;
    showPassword?: boolean;
    showWordLimit?: boolean;
    maxlength?: number | string;
    minlength?: number | string;
    rows?: number | string;
    autosize?: boolean | { minRows: number; maxRows: number };
    size?: "large" | "default" | "small";
    prefixIcon?: string;
    suffixIcon?: string;
    status?: "" | "success" | "warning" | "error";
    formatter?: (value: string | number | undefined) => string;
    parser?: (value: string) => string;
    /**
     * 专注编辑（默认关闭）：输入框右侧出现一个专注图标，点击弹出编辑框。
     *
     * <p>窄列（如表设计网格的「注释」列只有 ~120px）里编辑长文本很吃力。
     * 早先的实现是「聚焦即把输入框改成 position:fixed 向右展开成浮层」，
     * 那样会临时改变元素定位、盖住相邻单元格，行列对齐在展开/收起瞬间抖动，
     * 表格整体样式也跟着乱。</p>
     *
     * <p>现在改成「图标 + 弹层」：输入框自身尺寸与定位永远不变，只有用户
     * 主动点图标时才打开一个居中的编辑框（textarea + 确定/取消），
     * 编辑大段文本不受单元格宽度限制，也不会打扰表格布局。</p>
     */
    focusRight?: boolean;
    /**
     * 是否修剪输入值（默认 true）。
     *
     * <p>只修剪 string 值。传 {@code trim: false} 时保留两端空格（适合密码 / IP 等不允许去空的字段）。</p>
     */
    trim?: boolean;
    /**
     * 多行锁存态（由 ReInput 的 autoTextarea 推导后传入）。
     *
     * <p>与 {@code type="textarea"} 等价：都渲染 textarea；区别只是它由
     * 「粘贴多行」触发，且一旦为 true 不再退回，避免编辑途中控件重建丢焦点。</p>
     */
    multiline?: boolean;
    /** ghost 自动补全后缀（由 ReInput 按历史算好传入；空串不渲染） */
    ghostSuffix?: string;
    /** ghost 是否可见（启用且有后缀时为 true） */
    ghostVisible?: boolean;
    /** 历史候选（框内右侧快捷条内容，由 ReInput 按当前输入过滤后传入） */
    historyCandidates?: string[];
    /** 历史快捷条是否可见（聚焦中且有候选时为 true） */
    historyVisible?: boolean;
    /** 快捷条窄形态（父层按输入框自身宽度判定，宽度不足时改为贴边全宽） */
    historyNarrow?: boolean;
    /** 快捷条键盘 act 下标（与父层同步，保证 ↑↓/Enter 同一状态源） */
    historyAct?: number;
    /** 列表容器 id（父层 combobox 的 aria-controls 指向它） */
    historyListId?: string;
    /** 当前 act 项 id（父层输入框的 aria-activedescendant 指向它） */
    historyActId?: string;
  }>(),
  {
    type: "text",
    placeholder: "",
    clearable: false,
    disabled: false,
    readonly: false,
    readonlyPlain: false,
    showPassword: false,
    showWordLimit: false,
    maxlength: undefined,
    minlength: undefined,
    rows: 2,
    autosize: false,
    size: "default",
    prefixIcon: "",
    suffixIcon: "",
    status: "",
    formatter: undefined,
    parser: undefined,
    focusRight: false,
    trim: true,
    multiline: false,
    ghostSuffix: "",
    ghostVisible: false,
    historyCandidates: () => [],
    historyVisible: false,
    historyNarrow: false,
    historyAct: -1,
    historyListId: undefined,
    historyActId: undefined,
  },
);

const focused = ref(false);
const passwordVisible = ref(false);

/** 专注编辑弹层是否打开 */
const focusOpen = ref(false);
/** 弹层里的草稿值：确定才回写，取消即丢弃 */
const focusDraft = ref("");
/** 弹层 textarea，打开后自动聚焦 */
const focusAreaRef = ref<HTMLTextAreaElement | null>(null);

function onFocus(): void {
  focused.value = true;
}

function onBlur(): void {
  focused.value = false;
}

/** 打开专注编辑框，草稿从当前值起步 */
async function openFocusEditor(): Promise<void> {
  if (props.disabled || props.readonly) return;
  focusDraft.value = String(model.value ?? "");
  focusOpen.value = true;
  await nextTick();
  focusAreaRef.value?.focus();
}

/** 取消：丢弃草稿 */
function cancelFocusEditor(): void {
  focusOpen.value = false;
}

/** 确定：把草稿回写成模型值 */
function applyFocusEditor(): void {
  // trim：确保从草稿回写的值也经过同一套修剪口径
  model.value = (props.trim ? focusDraft.value.trim() : focusDraft.value) as never;
  focusOpen.value = false;
}

/** 弹层里的键盘：Esc 取消、Ctrl/Cmd+Enter 确定 */
function onFocusKeydown(e: KeyboardEvent): void {
  if (e.key === "Escape") {
    e.stopPropagation();
    cancelFocusEditor();
  } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    applyFocusEditor();
  }
}

const isTextarea = computed(() => props.type === "textarea" || props.multiline);
const inputType = computed(() => {
  if (props.type === "password" && passwordVisible.value) return "text";
  return props.type;
});

const displayValue = computed(() => {
  if (props.formatter) return props.formatter(model.value as string | number | undefined);
  return model.value ?? "";
});

function onInput(e: Event): void {
  const target = e.target as HTMLInputElement | HTMLTextAreaElement;
  let val: string = target.value;
  if (props.parser) val = props.parser(val);
  // trim：只改 string 值，默认开启；多行态交给失焦统一修剪，否则行尾换行会被逐字符吃掉
  if (props.trim && typeof val === "string" && !isTextarea.value) val = val.trim();
  model.value = val as never;
}

function onClear(): void {
  model.value = "" as never;
  emit("clear");
}

function togglePassword(): void {
  passwordVisible.value = !passwordVisible.value;
}

/** 多行 textarea 元素：切到多行后由 ReInput 把焦点与光标归还给它 */
const textareaElRef = ref<HTMLTextAreaElement | null>(null);

/**
 * 聚焦并把光标放到指定位置（越界自动夹到末尾）。
 *
 * <p>单行 input 切成 textarea 会重建 DOM 节点，浏览器焦点与插入点都会丢；
 * ReInput 插入粘贴内容后调用本方法，让人能接着往下打字。</p>
 *
 * @param position 期望的光标偏移
 */
function focusAt(position: number): void {
  const el = textareaElRef.value;
  if (!el) return;
  el.focus();
  const pos = Math.max(0, Math.min(position, el.value.length));
  el.setSelectionRange(pos, pos);
}

/** 单行 input 元素 ref（历史浮层定位与 ghost 对齐用；textarea 时为 null） */
const inputElRef = ref<HTMLInputElement | null>(null);

/** 聚焦并把光标移到末尾（历史回填后用） */
function focusTextEnd(): void {
  const el = inputElRef.value ?? textareaElRef.value;
  if (!el) return;
  el.focus();
  const len = el.value.length;
  try {
    el.setSelectionRange(len, len);
  } catch {
    /* password 等类型不支持选区，忽略即可 */
  }
}

defineExpose({ focusAt, focusTextEnd, inputEl: inputElRef });
</script>

<template>
  <div
    :class="[
      'rm-input-wrap',
      `rm-input-wrap--${size || 'default'}`,
      {
        'rm-input-wrap--focused': focused,
        'rm-input-wrap--disabled': disabled,
        'rm-input-wrap--readonly': readonly,
        'rm-input-wrap--readonly-none': readonlyPlain,
        [`rm-input-wrap--${status}`]: status,
        'rm-input-wrap--textarea': isTextarea,
      },
    ]"
    v-bind="wrapperAttrs"
  >
    <div v-if="$slots.prefix || prefixIcon" class="rm-input__prefix">
      <slot name="prefix">
        <span v-if="prefixIcon" class="rm-input__icon">{{ prefixIcon }}</span>
      </slot>
    </div>

    <textarea
      v-if="isTextarea"
      ref="textareaElRef"
      :value="displayValue"
      :placeholder="placeholder"
      :disabled="disabled"
      :readonly="readonly"
      :rows="rows"
      :maxlength="maxlength as any"
      :minlength="minlength as any"
      class="rm-input__textarea"
      v-bind="controlAttrs"
      @input="onInput"
      @focus="onFocus"
      @blur="onBlur"
    />
    <span v-else class="rm-input__ghost-wrap">
      <span
        v-if="ghostVisible && ghostSuffix"
        class="rm-input__ghost"
        aria-hidden="true"
      ><span class="rm-input__ghost-typed">{{ displayValue }}</span><span class="rm-input__ghost-suffix">{{ ghostSuffix }}</span></span>
      <input
        ref="inputElRef"
        :type="inputType"
        :value="displayValue"
        :placeholder="placeholder"
        :disabled="disabled"
        :readonly="readonly"
        :maxlength="maxlength as any"
        :minlength="minlength as any"
        class="rm-input__inner"
        v-bind="controlAttrs"
        @input="onInput"
        @focus="onFocus"
        @blur="onBlur"
      />
    </span>

    <div class="rm-input__suffix">
      <slot name="suffix" />

      <!-- 字数统计 -->
      <span v-if="showWordLimit && maxlength" class="rm-input__count">
        {{ String(model ?? '').length }}/{{ maxlength }}
      </span>

      <!-- 专注编辑：点图标弹编辑框，输入框自身尺寸/定位不变 -->
      <button
        v-if="focusRight && !disabled && !readonly"
        class="rm-input__focus"
        type="button"
        aria-label="专注编辑"
        title="专注编辑"
        @click.stop="openFocusEditor"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M15 3h6v6" />
          <path d="M9 21H3v-6" />
          <path d="M21 3l-7 7" />
          <path d="M3 21l7-7" />
        </svg>
      </button>

      <!-- 密码切换 -->
      <button v-if="showPassword" class="rm-input__eye" type="button" @click="togglePassword">
        <svg v-if="!passwordVisible" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
      </button>

      <!-- 清除按钮 -->
      <button v-if="clearable && model" class="rm-input__clear" type="button" @click="onClear">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12 17 15.59z"/></svg>
      </button>

      <slot name="append" />
    </div>

    <!-- 历史快捷条：框内右侧（absolute 贴 wrapper 右端），与 el 布局同口径，不再 Teleport 外部浮层 -->
    <div
      v-if="historyVisible && historyCandidates.length"
      :id="historyListId"
      class="rm-input-history"
      :class="{ 'is-narrow': historyNarrow }"
      role="listbox"
      aria-label="最近输入"
      @mousedown.prevent
    >
      <!-- 「清空全部」与 el 布局同口径；此前只能逐条点 × -->
      <div class="rm-input-history__head">
        <span class="rm-input-history__title">最近输入</span>
        <button
          type="button"
          class="rm-input-history__clear"
          aria-label="清空全部历史"
          @mousedown.prevent
          @click.stop="emit('clear-history')"
        >
          清空
        </button>
      </div>
      <div
        v-for="(item, idx) in historyCandidates"
        :id="historyListId ? `${historyListId}-opt-${idx}` : undefined"
        :key="item + idx"
        role="option"
        :aria-selected="idx === historyAct"
        class="rm-input-history__item"
        :class="{ 'is-act': idx === historyAct }"
        @mouseenter="emit('history-hover', idx)"
        @click.stop="emit('pick-history', item)"
      >
        <span class="rm-input-history__text">{{ item }}</span>
        <span
          v-if="idx === historyAct"
          class="rm-input-history__enter"
          aria-hidden="true"
          title="回填"
        >↵</span>
        <button
          type="button"
          class="rm-input-history__remove"
          :aria-label="`移除历史：${item}`"
          :title="`移除：${item}`"
          @mousedown.prevent
          @click.stop="emit('remove-history', item)"
        >
          ×
        </button>
      </div>
    </div>
  </div>

  <!-- 专注编辑弹层：挂在 body 上，不受表格单元格裁剪与层级影响 -->
  <Teleport to="body">
    <div v-if="focusOpen" class="rm-focus-mask" @click.self="cancelFocusEditor">
      <div class="rm-focus-panel" role="dialog" aria-modal="true" aria-label="专注编辑">
        <div class="rm-focus-head">
          <span class="rm-focus-title">专注编辑</span>
          <button class="rm-focus-close" type="button" aria-label="关闭" @click="cancelFocusEditor">×</button>
        </div>
        <textarea
          ref="focusAreaRef"
          v-model="focusDraft"
          class="rm-focus-textarea"
          rows="10"
          :placeholder="placeholder || '请输入内容'"
          @keydown="onFocusKeydown"
        />
        <div class="rm-focus-foot">
          <span class="rm-focus-count">{{ focusDraft.length }} 字符</span>
          <span class="rm-focus-spacer" />
          <button class="rm-focus-btn" type="button" @click="cancelFocusEditor">取消</button>
          <button class="rm-focus-btn rm-focus-btn--primary" type="button" @click="applyFocusEditor">确定</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* 全站输入统一口径（禁止页面再私自改边框粗细 / placeholder 字重）。 */
.rm-input-wrap {
  /* 本实例的输入统一走 el 布局（DEFAULT_LAYOUT）；Modern 布局保留同一条边框口径，二者同令牌同权重。 */
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: var(--rm-height);
  padding: 0 12px;
  border-radius: var(--rm-radius);
  background: var(--rm-bg);
  border: 1px solid var(--rm-input-rest-border, var(--rm-border));
  box-shadow: var(--rm-input-rest-shadow);
  transition:
    border-color var(--rm-transition),
    background var(--rm-transition);
  width: 100%;
  box-sizing: border-box;
}

.rm-input-wrap--small { height: var(--rm-height-sm); font-size: var(--rm-font-sm); border-radius: var(--rm-radius-sm); }
.rm-input-wrap--large { height: var(--rm-height-lg); font-size: var(--rm-font-lg); border-radius: var(--rm-radius-md); }

.rm-input-wrap--textarea {
  height: auto;
  align-items: flex-start;
  padding: 8px 12px;
  /* textarea 的 focus 描边由外层承载，避免内层内容把左侧边线裁掉。 */
  overflow: visible;
}

/* Focus（全站统一：聚焦只保留底色，不叠全局光圈；边框色仍用 rest 色，避免看起来变粗） */
.rm-input-wrap--focused {
  border-color: var(--rm-input-rest-border, var(--rm-border));
}
.rm-input-wrap:hover:not(.rm-input-wrap--disabled):not(.rm-input-wrap--focused):not(.rm-input-wrap--error):not(.rm-input-wrap--warning):not(.rm-input-wrap--success) {
  border-color: color-mix(in srgb, var(--rm-primary) 30%, var(--rm-border));
}

/* Status */
.rm-input-wrap--success { border-color: var(--rm-success); }
.rm-input-wrap--warning { border-color: var(--rm-warning); }
.rm-input-wrap--error { border-color: var(--rm-danger); }

/* Disabled */
.rm-input-wrap--disabled {
  background: var(--rm-bg-disabled);
  cursor: not-allowed;
  opacity: 0.6;
}
.rm-input-wrap--disabled .rm-input__inner,
.rm-input-wrap--disabled .rm-input__textarea {
  cursor: not-allowed;
}

/* 只读纯文本档（ReInput readonly="none"）：去掉外框、底色与内边距，
   文字改用正文色，视觉上就是一个普通文本节点（仍可选中复制）。
   与 readonly=true 区分：那一档保留输入框外观，只是不可编辑。 */
.rm-input-wrap--readonly-none,
.rm-input-wrap--readonly-none:hover,
.rm-input-wrap--readonly-none.rm-input-wrap--focused {
  padding: 0;
  border-color: transparent;
  background: transparent;
  box-shadow: none;
}
.rm-input-wrap--readonly-none .rm-input__inner,
.rm-input-wrap--readonly-none .rm-input__textarea {
  color: var(--rm-text);
  cursor: default;
}

/* ghost 自动补全：与真实 input 同盒叠放，已输入部分藏起、后缀低对比显示（#034 口径） */
.rm-input__ghost-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  display: block;
}
.rm-input__ghost {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  overflow: hidden;
  white-space: nowrap;
  pointer-events: none;
  font-size: inherit;
  font-family: inherit;
  font-weight: 400;
  line-height: 1.5;
  color: var(--rm-text-disabled);
}
.rm-input__ghost-typed {
  visibility: hidden;
}
.rm-input__ghost .rm-input__inner {
  position: relative;
}

/* Inner input */
.rm-input__inner {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--rm-text);
  font-size: inherit;
  font-family: inherit;
  font-weight: 400;
  line-height: 1.5;
  width: 100%;
  padding: 0;
}
.rm-input__inner::placeholder {
  color: var(--rm-text-disabled);
  font-weight: 400;
}
/* 聚焦边框只由外层 rm-input-wrap 承载，禁止全局 :focus-visible 在内层原生控件上再画一圈。 */
.rm-input__inner:focus-visible,
.rm-input__textarea:focus-visible {
  outline: none !important;
  box-shadow: none !important;
}

/* 多行文本：可拖拽缩放，视觉自成一格（textarea 留足够内边距，减少对齐） */
.rm-input__textarea {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--rm-text);
  font-size: inherit;
  font-family: inherit;
  font-weight: 400;
  line-height: 1.6;
  width: 100%;
  resize: vertical;
  box-sizing: border-box;
}
.rm-input__textarea::placeholder {
  color: var(--rm-text-disabled);
  font-weight: 400;
}

/* Prefix / Suffix */
.rm-input__prefix {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  color: var(--rm-text-secondary);
}
.rm-input__suffix {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  color: var(--rm-text-secondary);
}
.rm-input__icon {
  font-size: 16px;
}

/* Clear */
.rm-input__clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  color: var(--rm-text-secondary);
  border-radius: 50%;
  transition: color var(--rm-transition);
}
.rm-input__clear:hover { color: var(--rm-text); }
.rm-input__clear svg { width: 14px; height: 14px; }

/* Focus-mode icon：常态低对比，hover / focus 才提亮，避免抢走输入内容的注意力 */
.rm-input__focus {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  color: var(--rm-text-disabled);
  border-radius: var(--el-radius-xs, 4px);
  transition: color var(--rm-transition), background var(--rm-transition);
}
.rm-input__focus:hover {
  color: var(--rm-primary);
  background: var(--rm-primary-light-9);
}
.rm-input__focus:focus-visible {
  outline: none;
  color: var(--rm-primary);
  box-shadow: 0 0 0 2px var(--rm-primary-light-9);
}
.rm-input__focus svg { width: 13px; height: 13px; }

/* Eye */
.rm-input__eye {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  color: var(--rm-text-secondary);
  transition: color var(--rm-transition);
}
.rm-input__eye:hover { color: var(--rm-text); }
.rm-input__eye svg { width: 16px; height: 16px; }

/* Count */
.rm-input__count {
  font-size: var(--rm-font-sm, 12px);
  color: var(--rm-text-secondary);
  white-space: nowrap;
}

/* 历史快捷条（框内右侧）：absolute 贴 wrapper 右端，与 el 布局同口径 */
.rm-input-history {
  position: absolute;
  top: calc(100% + 6px);
  right: 6px;
  z-index: 30;
  width: min(320px, calc(100% - 12px));
  max-height: 240px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--rm-border);
  border-radius: var(--el-radius-md, 8px);
  background: var(--rm-bg-overlay);
  box-shadow: var(--rm-shadow-lg);
  box-sizing: border-box;
}
.rm-input-history__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 10px 4px;
  border-bottom: 1px solid var(--rm-border);
  margin-bottom: 4px;
}
.rm-input-history__title {
  font-size: 12px;
  color: var(--rm-text-secondary);
}
.rm-input-history__clear {
  padding: 0 4px;
  border: 0;
  background: none;
  color: var(--rm-text-secondary);
  font-size: 12px;
  cursor: pointer;
}
.rm-input-history__clear:hover {
  color: var(--rm-primary);
  text-decoration: underline;
}
.rm-input-history__item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 4px 10px;
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  color: var(--rm-text);
}
.rm-input-history__item:hover,
.rm-input-history__item.is-act {
  background: var(--rm-bg-hover);
}
.rm-input-history__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}
.rm-input-history__enter {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 1px solid var(--rm-border);
  background: var(--rm-bg);
  color: var(--rm-text-secondary);
  font-size: 11px;
}
.rm-input-history__remove {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--rm-text-secondary);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  opacity: 0;
}
.rm-input-history__item:hover .rm-input-history__remove,
.rm-input-history__item.is-act .rm-input-history__remove {
  opacity: 1;
}
.rm-input-history__remove:hover {
  background: var(--rm-bg-hover);
  color: var(--rm-text);
}
/* 窄框形态（由父层按输入框自身宽度驱动 class）：贴边全宽，与 el 布局同口径 */
.rm-input-history.is-narrow {
  left: 6px;
  right: 6px;
  width: auto;
}

/* ---------- 专注编辑弹层 ---------- */
.rm-focus-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--rm-overlay);
}

.rm-focus-panel {
  width: min(720px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px 12px;
  border-radius: var(--el-radius-lg, 12px);
  background: var(--rm-bg-overlay);
  box-shadow: var(--rm-shadow-lg);
  box-sizing: border-box;
}

.rm-focus-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rm-focus-title {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--rm-text);
}

.rm-focus-close {
  flex: none;
  width: 22px;
  height: 22px;
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  color: var(--rm-text-secondary);
  border-radius: var(--el-radius-xs, 4px);
  transition: color var(--rm-transition), background var(--rm-transition);
}
.rm-focus-close:hover {
  color: var(--rm-text);
  background: var(--rm-bg-hover);
}

.rm-focus-textarea {
  flex: 1;
  min-height: 160px;
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 1px solid var(--rm-border);
  border-radius: var(--el-radius-md, 8px);
  background: var(--rm-bg);
  color: var(--rm-text);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.6;
  resize: vertical;
  outline: none;
  transition: border-color var(--rm-transition);
}
.rm-focus-textarea:focus { border-color: var(--rm-border-focus); }

.rm-focus-foot {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rm-focus-count {
  font-size: 11px;
  color: var(--rm-text-secondary);
}

.rm-focus-spacer { flex: 1; }

.rm-focus-btn {
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--rm-border);
  border-radius: var(--el-radius-sm, 6px);
  background: var(--rm-bg);
  color: var(--rm-text-regular);
  font-size: 12px;
  cursor: pointer;
  transition: border-color var(--rm-transition), color var(--rm-transition), background var(--rm-transition);
}
.rm-focus-btn:hover {
  border-color: var(--rm-border-hover);
  color: var(--rm-text);
}

.rm-focus-btn--primary {
  border-color: var(--rm-primary);
  background: var(--rm-primary);
  color: var(--rm-text-white);
}
.rm-focus-btn--primary:hover {
  border-color: var(--rm-primary-hover);
  background: var(--rm-primary-hover);
  color: var(--rm-text-white);
}
@media (prefers-reduced-motion: reduce) {
  .rm-input-wrap,
  .rm-input__focus,
  .rm-focus-btn { transition: none; }
}
</style>
