<script setup lang="ts">
/**
 * ReInput —— 输入框组件
 *
 * 透传 el-input 全部能力（v-model + 所有 props / slots）。
 * 增强：
 *   - icon：可传 Element Plus PascalCase 名 / Iconify 三方库 / HTTP URL，自动渲染为 prefix / suffix 图标
 *   - status：success / warning / error，用于表单校验态
 *   - formatter / parser：双向格式化（如金额千分位、trim 等）
 *   - layout：布局变体，"el"（默认，el-input）/ "modern"（现代化扁平输入框，异步加载）
 *   - autoTextarea：粘贴多行内容时自动切换成 textarea（默认开启，切换后不再退回）
 *
 * 属性（attributes）透传口径：本组件与 Modern 布局都 `inheritAttrs: false`，
 * 属性显式转发到真实控件——el 布局沿用 ElInput 自己的分流（class/style 落根、
 * 其余落 input/textarea），modern 布局把 class/style 与事件留给包裹层、
 * 其余（name / autocomplete / inputmode / data-* / aria-* 等）落到 input/textarea。
 * 早期两层都 `inheritAttrs: true` 又显式 v-bind，会让 `@keyup.enter` 这类原生
 * 监听随冒泡触发两次（一次回车两个请求），此处一并收口。
 */
import { computed, defineAsyncComponent, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref, useAttrs, watch, type Component } from "vue";
import { ElInput } from "element-plus";
import { clearFieldHistory, loadFieldHistory, onFieldHistoryChange, rememberFieldHistory, removeFieldHistory } from "@repo/utils";
import ReIcon from "../ReIcon/theme/default/ReIcon.vue";
import "../shared/modern-vars.css";

/** Modern 布局组件（按需异步加载） */
const ModernLayout = defineAsyncComponent(() => import("./layouts/Modern.vue"));

defineOptions({ name: "ReInput", inheritAttrs: false });

const emit = defineEmits<{
  (e: "clear"): void;
  (e: "input", value: string | number | null | undefined): void;
  (e: "change", value: string | number | null | undefined): void;
}>();

const model = defineModel<string | number | null | undefined>({ default: "" });

/** 生成随机编号：前缀 + 时间戳 + 随机串，可通过 randomPrefix / randomLength 调整。 */
function generateRandom(): void {
  if (props.disabled || isReadonly.value) return;
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const bytes = new Uint8Array(Math.max(1, Math.min(64, props.randomLength)));
  crypto.getRandomValues(bytes);
  const tail = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
  const value = `${props.randomPrefix || ""}${tail}`;
  model.value = value;
  emit("input", value);
  emit("change", value);
}

const props = withDefaults(
  defineProps<{
    /** 布局变体："el"（默认 el-input）/ "modern"（现代化扁平输入框） */
    layout?: "el" | "modern";
    /** 布局切换过渡动画：不传跟随全局开关（`koi:ui:switch-animation`），false 直接切 */
    switchAnimation?: boolean;
    type?: "text" | "password" | "textarea" | "number" | "email" | "tel" | "url" | "search" | "date" | "datetime-local" | (string & {});
    placeholder?: string;
    clearable?: boolean;
    disabled?: boolean;
    /**
     * 只读。
     *
     * <ul>
     *   <li>{@code true}：常规只读外观（保留输入框边框与底色，仅不可编辑）；</li>
     *   <li>{@code "none"}：只读且<b>按纯文本呈现</b> —— 去掉外框、底色与内边距，
     *       文字与普通正文同色，用于「只读展示但仍在表单栅格里对齐」的字段。</li>
     * </ul>
     */
    readonly?: boolean | "none";
    showPassword?: boolean;
    showWordLimit?: boolean;
    maxlength?: number | string;
    minlength?: number | string;
    rows?: number;
    autosize?: boolean | { minRows: number; maxRows: number } | undefined;
    size?: "large" | "default" | "small";
    /** 前缀图标（Element Plus 图标名，ElInput 解析） */
    prefixIcon?: string;
    /** 后缀图标（Element Plus 图标名，ElInput 解析） */
    suffixIcon?: string;
    /**
     * 前缀图标组件（Vue Component）：比 prefixIcon 名称更可控，el / modern 两种布局都生效。
     * 与 prefixIcon 同时存在时优先渲染组件形式。
     */
    prefixIconComponent?: Component;
    /** 后缀图标组件（Vue Component），与 suffixIcon 同时存在时优先渲染组件形式。 */
    suffixIconComponent?: Component;
    /** 前缀图标的无障碍说明 */
    prefixIconLabel?: string;
    /** 后缀图标的无障碍说明 */
    suffixIconLabel?: string;
    /** 校验态：success / warning / error */
    status?: "" | "success" | "warning" | "error";
    /** 显示格式化（如千分位） */
    formatter?: (value: string | number | undefined) => string;
    /** 输入回写格式化（与 formatter 配合使用） */
    parser?: (value: string) => string;
    /**
     * 专注编辑：输入框右侧出现一个专注图标，点击图标弹出编辑框
     * （textarea + 确定/取消），用于窄列（如表设计网格的注释列、
     * 数据网格的格内编辑）编辑长文本。
     *
     * <p>el 与 modern 两种布局均生效。输入框自身的尺寸与定位始终不变
     * —— 不再「聚焦即展开成浮层」，避免临时改定位盖住相邻单元格、
     * 让表格行列对齐抖动。</p>
     */
    focusRight?: boolean;
    /**
     * 是否修剪输入值（默认 true）。
     *
     * <p>只修剪 string 值。传 {@code trim: false} 时保留两端空格（适合密码 / IP 等不允许去空的字段）。</p>
     *
     * <p>多行态下改为「失焦（change）时修剪一次」：逐字符 trim 会把用户刚敲下的
     * 行尾换行立刻吃掉，导致 textarea 里永远换不了行。</p>
     */
    trim?: boolean;
    /**
     * 粘贴多行内容自动切换成 textarea（默认 true）。
     *
     * <p>单行 {@code <input>} 粘贴多行文本时浏览器会静默丢弃换行，数据直接丢失。
     * 开启后组件接管 paste：剪贴板含换行就按光标位置手工插入，并把渲染切到
     * textarea；同时 {@code v-model} 里本就有换行（编辑存量多行数据）时直接以
     * 多行态渲染。</p>
     *
     * <p>一旦切到多行就<b>永久保持</b>（即便内容后来被删成单行也不退回），
     * 避免输入过程中控件类型来回跳导致焦点与光标丢失。</p>
     *
     * <p>不参与切换：{@code type="password"} / {@code number} / {@code date} 等
     * 非自由文本类型（密码切多行等于明文回显）。</p>
     */
    autoTextarea?: boolean;
    /** 后缀随机生成按钮：点击生成编号并写回 v-model（前端生成，不请求后端）。 */
    random?: boolean;
    /** 随机编号前缀 */
    randomPrefix?: string;
    /** 随机编号长度（不含前缀） */
    randomLength?: number;
    /** 随机按钮无障碍说明 */
    randomLabel?: string;
    /** 浏览器自动填充提示，默认关闭（表单多为业务录入，避免命中历史值） */
    autocomplete?: string;
    /**
     * 历史记忆（默认开启）：失焦/回车时把当前文本记进本机存储，聚焦或输入时
     * 以浮层列出历史可回填。仅文本类类型参与（与 autoTextarea 同白名单：
     * text/search/email/tel/url）；password/number/date/textarea 不参与。
     *
     * <p>定位 key 的口径（无则不启用，绝不猜测）：historyKey 显式传 > attrs.name > attrs.id。
     * 定位不到时浮层不渲染、选中也不落盘。历史文本按原样存储（trim 后），
     * 敏感字段请把 {@code history} 关掉或把 historyKey 拼上账号前缀隔离。</p>
     */
    history?: boolean;
    /** 历史存储的业务 key（与其它字段区分；缺省回落 name/id attrs） */
    historyKey?: string;
    /** 历史保留条数（默认 8） */
    historyLimit?: number;
    /**
     * ghost 自动补全（默认开启）：输入前缀命中历史首条时在光标后叠显候选后缀，
     * Tab 或光标右移接受、继续输入即重新匹配（#034 口径）。
     * ghost 层只叠文本，不改边框与 placeholder（全局禁改口径）。
     */
    ghostComplete?: boolean;
  }>(),
  {
    layout: "el",
    type: "text",
    placeholder: "",
    clearable: false,
    disabled: false,
    readonly: false,
    showPassword: false,
    showWordLimit: false,
    maxlength: undefined,
    minlength: undefined,
    rows: 2,
    autosize: false,
    size: undefined as undefined | "large" | "default" | "small",
    prefixIcon: "",
    suffixIcon: "",
    prefixIconLabel: "前缀图标",
    suffixIconLabel: "后缀图标",
    status: undefined as undefined | "success" | "warning" | "error",
    formatter: undefined,
    parser: undefined,
    focusRight: false,
    trim: true,
    autoTextarea: true,
    random: false,
    randomPrefix: "",
    randomLength: 12,
    randomLabel: "生成随机编号",
    autocomplete: "off",
    history: true,
    historyKey: "",
    historyLimit: 8,
    ghostComplete: true,
  },
);

/**
 * 只读是否生效：`true` 与 `"none"` 都算只读（后者额外去边框、按纯文本呈现）。
 *
 * <p>单独派生而不直接用 {@code props.readonly}：它是联合类型，直接透传给 ElInput / Modern
 * 布局的布尔 prop 会带上 "none" 字符串；这里统一收敛成布尔，视图侧只看这个值。</p>
 */
const isReadonly = computed<boolean>(
  () =>
    props.readonly === true ||
    props.readonly === "none" ||
    // 兼容裸写 `readonly`（联合类型含 String 后，Vue 不再把它转成 true，而是空串）
    (props.readonly as unknown) === "",
);

/** `readonly="none"`：只读且按纯文本呈现（无外框、无底色、无内边距） */
const readonlyPlain = computed<boolean>(() => props.readonly === "none");

/**
 * 默认占位提示：未显式传 placeholder 时按输入类型给一句业务无关的提示，
 * 避免表单出现「空输入框无法判断填什么」。显式传 placeholder 时原样生效。
 */
const resolvedPlaceholder = computed(() => {
  if (props.placeholder) return props.placeholder;
  switch (String(props.type ?? "text").toLowerCase()) {
    case "password": return "请输入密码";
    case "number": return "请输入数字";
    case "email": return "请输入邮箱";
    case "tel": return "请输入手机号";
    case "url": return "请输入链接";
    case "search": return "请输入关键词";
    case "date": return "请选择日期";
    case "datetime-local": return "请选择日期时间";
    case "textarea": return "请输入内容";
    default: return "请输入";
  }
});

/**
 * 默认输入长度限制：文本类 255、多行 2000；数字 / 日期等不适用 maxlength 的类型不设。
 * 显式传 maxlength 时以调用方为准（含传 0 表示不限制）。
 */
const effectiveMaxlength = computed<string | number | undefined>(() => {
  if (props.maxlength !== undefined && props.maxlength !== null && String(props.maxlength) !== "") {
    return props.maxlength;
  }
  const type = String(props.type ?? "").toLowerCase();
  if (type === "number" || type === "date" || type === "datetime-local") return undefined;
  return isMultiline.value ? 2000 : 255;
});

/**
 * 允许自动切换多行的单行类型。
 *
 * <p>密码切多行等于把遮住的字符明文摊开，数字 / 日期等类型的输入本身也不接受换行，
 * 一律不参与；空串按 text 处理（type 未传时的实际渲染类型）。</p>
 */
const AUTO_TEXTAREA_TYPES = ["", "text", "search", "email", "tel", "url"];

/** 当前类型是否允许自动切换多行 */
const allowsAutoTextarea = computed(() =>
  AUTO_TEXTAREA_TYPES.includes(String(props.type ?? "").toLowerCase()),
);

/**
 * 多行锁存：一旦识别到多行内容就置 true，之后永不回退。
 *
 * <p>用户明确要求「变成 textarea 就是永久的」——内容被删回单行也不退回 input。
 * 输入类型在编辑途中来回切换会重建 DOM 节点，焦点与光标位置随之丢失。</p>
 */
const multilineLatched = ref(false);

/** 最终是否以多行渲染：显式 textarea，或自动切换且已锁存 */
const isMultiline = computed(() => {
  if (props.type === "textarea") return true;
  if (!props.autoTextarea || !allowsAutoTextarea.value) return false;
  return multilineLatched.value;
});

/** el 布局实际渲染的类型：多行态统一渲染 textarea */
const elType = computed(() => (isMultiline.value ? "textarea" : props.type));

// 存量多行数据（如编辑一条历史记录）直接以多行态渲染，不必等用户先粘贴
watch(
  model,
  value => {
    if (multilineLatched.value) return;
    if (!props.autoTextarea || !allowsAutoTextarea.value) return;
    if (typeof value === "string" && /[\r\n]/.test(value)) multilineLatched.value = true;
  },
  { immediate: true },
);

/** modern 布局实例：切到多行后把焦点与光标交还给它的 textarea */
const modernRef = ref<{ focusAt: (position: number) => void; focusTextEnd?: () => void; inputEl?: unknown } | null>(null);

/**
 * 粘贴拦截：多行内容按光标位置手工插入，并把控件切到 textarea。
 *
 * <p>不 preventDefault 的话单行 input 会把换行吃掉，用户粘进来的数据在
 * 模型里已经残缺；因此这里必须先拿剪贴板原文，再自己拼值。</p>
 *
 * @param e 原生 paste 事件（el 布局由 ElInput 转发到真实 input，modern 由包裹层冒泡）
 */
function onPaste(e: ClipboardEvent): void {
  if (props.disabled || isReadonly.value) return;
  if (!props.autoTextarea || isMultiline.value || !allowsAutoTextarea.value) return;
  const text = e.clipboardData?.getData("text") ?? "";
  if (!/[\r\n]/.test(text)) return;

  e.preventDefault();
  const normalized = text.replace(/\r\n?/g, "\n");
  const target = e.target as HTMLInputElement | null;
  const current = String(model.value ?? "");
  const start = typeof target?.selectionStart === "number" ? target.selectionStart : current.length;
  const end = typeof target?.selectionEnd === "number" ? target.selectionEnd : start;
  let next = current.slice(0, start) + normalized + current.slice(end);
  if (props.parser) next = props.parser(next);

  multilineLatched.value = true;
  model.value = next as never;
  emit("input", next);

  const caret = Math.min(start + normalized.length, next.length);
  void nextTick(() => {
    if (props.layout === "modern") {
      modernRef.value?.focusAt(caret);
      return;
    }
    const area = (elInputRef.value as unknown as { $el?: HTMLElement } | null)?.$el?.querySelector(
      "textarea",
    ) as HTMLTextAreaElement | null;
    if (area) {
      area.focus();
      area.setSelectionRange(caret, caret);
    }
  });
}

function onInput(value: string | number | null | undefined): void {
  // 逐字符 trim 会把用户刚敲下的空格立刻吃掉（"a b" 变成 "ab"），多行时还会吃掉换行。
  // 修剪统一改到失焦 / 回车（change）时做一次，见 trimModelOnce()。
  const nextValue = props.parser ? props.parser(String(value)) : value;
  model.value = nextValue as never;
  // 把 input 一并向外转发。根因（2026-10-10「表单模式没有编辑」）：
  // ReInput 用 defineEmits 声明了 input / change，却只在内部消费、从不 emit——
  // Vue 会把「已声明事件」的监听器从 $attrs 里摘掉（attrs 只收未声明项），
  // 于是父组件的 @input / @change 永远收不到，NginxConfigPanel 的
  // @input="markDirty"、NginxModelForm 的 @change="onHeadArg" 全部哑掉。
  // defineModel 的父级回写要等下一轮更新；同步 input 必须携带本次值。
  emit("input", nextValue);
}

/** 失焦 / 回车时统一修剪一次（单行与多行同口径，不再逐字符裁剪） */
function trimModelOnce(): void {
  if (!props.trim) return;
  if (typeof model.value !== "string") return;
  const trimmed = model.value.trim();
  if (trimmed !== model.value) model.value = trimmed as never;
}

/**
 * el 分支的 change 转发：ElInput 失焦 / 回车时 emit change(当前值)。
 *
 * <p>优先报组件自己的 model（parser 处理后的值），事件值仅作兜底——
 * 下游 {@code onHeadArg(val)} 等消费的是「组件当前值」而不是原始输入。</p>
 *
 * @param value ElInput change 携带的原始值
 */
function onChangeEl(value: string | number | null | undefined): void {
  trimModelOnce();
  emit("change", model.value ?? value);
  rememberCurrentHistory();
}

/**
 * modern 分支的 change 转发：Modern 布局不声明 change 事件，
 * 绑到它身上的 onChangeNative 会落进其 $attrs 并被铺到内部原生 input 上，
 * 收到的是原生 Event，值要从 target 上取。
 *
 * @param e 原生 change 事件
 */
function onChangeNative(e: Event): void {
  const t = e.target as HTMLInputElement | null;
  trimModelOnce();
  // 修剪后以组件值为准（与 el 分支同口径），拿不到字符串值时才回落事件目标
  const next = typeof model.value === "string" ? model.value : t ? t.value : model.value;
  emit("change", next);
  rememberCurrentHistory();
}

/** 点 × 清空：ElInput 会 emit update:model-value("")，这里回写 model 后再把 clear 向外透传。 */
function onClear(): void {
  emit("clear");
  hideHistoryPanel();
}

const attrs = useAttrs();

/* ========== 历史记忆 + ghost 自动补全（el/modern 两布局共用，状态在本层） ========== */

/** 历史参与的类型：与 autoTextarea 同白名单（password 解密面、日期/数字无文本语义） */
const HISTORY_TYPES = ["", "text", "search", "email", "tel", "url"];

/** 历史 key 解析：historyKey > attrs.name > attrs.id，无则空串（不启用） */
const historyKeyResolved = computed<string>(() => {
  if (!props.history) return "";
  if (props.historyKey?.trim()) return props.historyKey.trim();
  const a = attrs as Record<string, unknown>;
  const name = typeof a.name === "string" ? a.name.trim() : "";
  if (name) return name;
  const id = typeof a.id === "string" ? a.id.trim() : "";
  return id;
});

/** 历史是否对当前类型启用 */
const historyEnabled = computed<boolean>(() =>
  Boolean(historyKeyResolved.value) && HISTORY_TYPES.includes(String(props.type ?? "").toLowerCase()) && !isMultiline.value,
);

const historyItems = ref<string[]>([]);

/** 历史浮层是否打开（聚焦且有候选时开） */
const historyOpen = ref(false);
/** 浮层键盘 act 下标（-1 = 无选中，回车走当前输入值） */
const historyAct = ref(-1);

/* ===== 浮层 id 与 combobox 语义 =====
   读屏需要「输入框知道我展开了列表、当前 act 是哪一条」。此前只有容器 role=listbox、
   项 role=option，输入框上没有任何关联属性，等于对读屏不可见。 */

/** 每个实例一组稳定 id（同一页多个 ReInput 不串） */
const inputUid = getCurrentInstance()?.uid ?? 0;
const historyListId = `re-input-history-${inputUid}`;

function historyItemId(idx: number): string {
  return `${historyListId}-opt-${idx}`;
}

/** 浮层标题（同为 listbox 的 aria-label） */
const historyTitle = "最近输入";

/** aria-activedescendant：仅在浮层可见且有 act 时指向对应项 */
const historyActiveDescendant = computed<string | undefined>(() =>
  historyPanelVisible.value && historyAct.value >= 0 ? historyItemId(historyAct.value) : undefined,
);

/** 清空本字段全部历史（浮层「清空」按钮；与 ReSelect 历史区同口径） */
function clearAllHistory(): void {
  if (!historyEnabled.value) return;
  clearFieldHistory(historyKeyResolved.value);
  historyItems.value = [];
  hideHistoryPanel();
}

function readHistory(): void {
  historyItems.value = historyEnabled.value
    ? loadFieldHistory<string>(historyKeyResolved.value, props.historyLimit)
    : [];
}

// key 变化 / 类型变化时重读；挂载也读一次（首帧浮层即可用）
watch(
  [historyEnabled, historyKeyResolved],
  () => readHistory(),
  { immediate: true },
);

/** 当前文本（string 形态；number 等非字符串不入历史） */
const currentText = computed<string>(() =>
  typeof model.value === "string" ? model.value : "",
);

/** 浮层候选：当前输入为空时列全部历史，非空时按包含过滤（#429 口径） */
const historyCandidates = computed<string[]>(() => {
  if (!historyEnabled.value) return [];
  const q = currentText.value.trim().toLowerCase();
  if (!q) return historyItems.value;
  return historyItems.value.filter((t) => t.toLowerCase().includes(q));
});

/** ghost 候选后缀：前缀命中的首条历史去掉已输入部分 */
const ghostSuffix = computed<string>(() => {
  if (!historyEnabled.value || !props.ghostComplete) return "";
  const q = currentText.value;
  if (!q) return "";
  const hit = historyItems.value.find((t) => t !== q && t.toLowerCase().startsWith(q.toLowerCase()));
  return hit ? hit.slice(q.length) : "";
});

/**
 * ghost 是否渲染：历史启用 + 有后缀 + **输入框可写**。
 *
 * <p>disabled / readonly 下补全提示是误导——Tab 接受与历史面板都已经拦住了（写不进去），
 * 只剩这层「还能补全」的灰字还在屏幕上。历史浮层与键盘那两处各自都有同一判定，
 * 这里统一成一个派生值，避免以后只改一处。</p>
 */
const ghostVisible = computed<boolean>(
  () => historyEnabled.value && !props.disabled && !isReadonly.value && Boolean(ghostSuffix.value),
);

/** 浮层打开条件：启用 + 聚焦中 + 有候选 */
const historyPanelVisible = computed<boolean>(() =>
  historyOpen.value && historyEnabled.value && historyCandidates.value.length > 0 && !focusOpen.value,
);

function showHistoryPanel(): void {
  if (!historyEnabled.value || props.disabled || isReadonly.value) return;
  readHistory();
  historyAct.value = historyCandidates.value.length ? 0 : -1;
  historyOpen.value = true;
  // 异步布局组件在挂载那一帧可能还没有真实控件，首次打开时补挂一次宽度观察并量一次
  void nextTick(startHistoryBarObserver);
}

function hideHistoryPanel(): void {
  historyOpen.value = false;
  historyAct.value = -1;
}

/** 把当前值（trim 后非空）记进历史并刷新浮层数据 */
function rememberCurrentHistory(): void {
  if (!historyEnabled.value) return;
  const val = currentText.value.trim();
  if (!val) return;
  historyItems.value = rememberFieldHistory(historyKeyResolved.value, val, props.historyLimit);
}

/** 浮层/键盘选中一条：回填走完整 input 事件链（parser/trim/emit 同口径），并置顶 */
function pickHistoryItem(text: string): void {
  onInput(text);
  rememberFieldHistory(historyKeyResolved.value, text.trim(), props.historyLimit);
  readHistory();
  hideHistoryPanel();
  void nextTick(() => {
    if (props.layout === "modern") {
      modernRef.value?.focusTextEnd?.();
    } else {
      elInputRef.value?.focus();
    }
  });
}

/**
 * ghost 接受（Tab 或光标右移）：把候选整条写回，值与事件链同 pickHistoryItem。
 */
function acceptGhost(): void {
  if (!ghostSuffix.value) return;
  const full = currentText.value + ghostSuffix.value;
  pickHistoryItem(full);
}

/** 从浮层单条移除（不改变当前输入） */
function removeHistoryItem(text: string): void {
  historyItems.value = removeFieldHistory(historyKeyResolved.value, text);
  if (historyItems.value.length === 0) hideHistoryPanel();
}

/** act 移动后把对应行滚进视口（长列表键盘导航不丢行，两布局共用） */
watch(historyAct, (idx) => {
  if (idx < 0 || !historyPanelVisible.value) return;
  void nextTick(() => {
    // 两布局都用各自的根元素查候选行；modern 不能取组件实例 $el（fragment 下可能是 Teleport 占位节点）
    const rootEl = historyBarTarget() ?? document;
    const items = rootEl.querySelectorAll(".re-input-history__item, .rm-input-history__item");
    const el = items[idx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  });
});

/* ===== 历史条窄形态：按输入框自身宽度判定（不是浏览器视口宽度） =====
   表格单元格里的窄输入框在宽屏下同样会挡住已输入文本，反之宽输入框在窄窗口下也无须退化成全宽条，
   所以用 ResizeObserver 量 wrapper 自身宽度，而不是 `@media (max-width: 480px)`。 */

/** 历史条是否走窄形态（贴边全宽） */
const historyBarNarrow = ref(false);

/** el 布局的定位包裹层（承载历史条，也是窄形态的测量对象） */
const historyAnchorRef = ref<HTMLElement | null>(null);

/** 窄形态阈值：低于该宽度的紧凑条会盖住过半输入区 */
const HISTORY_BAR_NARROW_WIDTH = 260;

let historyBarObserver: ResizeObserver | null = null;

function stopHistoryBarObserver(): void {
  historyBarObserver?.disconnect();
  historyBarObserver = null;
}

/**
 * 测量对象：按「真实控件元素 → 最近的定位包裹层」取，而不是组件实例 `$el`。
 *
 * <p>el 布局的 `$el` 是 `.el-input`，modern 布局模板是 fragment（包裹层 + 聚焦编辑 Teleport），
 * 实例 `$el` 可能拿到 Teleport 占位节点；两者都靠 `closest()` 从控件元素往上找，稳定且不依赖暴露的 ref。</p>
 */
function historyBarTarget(): HTMLElement | null {
  let control: HTMLElement | null = null;
  if (props.layout === "modern") {
    control = (modernRef.value?.inputEl as HTMLElement | null | undefined) ?? null;
  } else {
    const root = (elInputRef.value as unknown as { $el?: HTMLElement } | null)?.$el ?? null;
    control = (root?.querySelector("input, textarea") as HTMLElement | null) ?? null;
  }
  const anchor = control?.closest(".re-input__history-anchor, .rm-input-wrap") as HTMLElement | null;
  if (anchor) return anchor;
  return props.layout === "modern" ? null : historyAnchorRef.value;
}

function measureHistoryBar(): void {
  const el = historyBarTarget();
  const width = el ? el.getBoundingClientRect().width : 0;
  // 首帧宽度为 0（尚未布局/隐藏）时保持宽形态，避免误判
  historyBarNarrow.value = width > 0 && width < HISTORY_BAR_NARROW_WIDTH;
}

function startHistoryBarObserver(): void {
  stopHistoryBarObserver();
  measureHistoryBar();
  const el = historyBarTarget();
  if (!el || typeof ResizeObserver === "undefined") return;
  historyBarObserver = new ResizeObserver(() => measureHistoryBar());
  historyBarObserver.observe(el);
}

// layout 切换会重建根节点，需重新挂观察；宽度随窗口/分栏变化由 ResizeObserver 负责
watch(() => props.layout, () => {
  void nextTick(startHistoryBarObserver);
});

/* 跨标签页：别的标签页清空/新增历史后，本页已挂载的输入框立即重读（不必重新聚焦） */
let offHistoryChange: (() => void) | null = null;

onMounted(() => {
  void nextTick(startHistoryBarObserver);
  offHistoryChange = onFieldHistoryChange(() => readHistory());
});

onBeforeUnmount(() => {
  stopHistoryBarObserver();
  offHistoryChange?.();
  offHistoryChange = null;
});

/**
 * 历史键盘：仅在浮层打开时拦截 ↑↓/Enter/Escape/Tab；
 * 未打开时 Tab 接受 ghost、其余放行（不与父级 @keydown 双触发——
 * 本组件的键盘挂在包裹层，事件冒泡只到这一层）。
 */
function onHistoryKeydown(e: KeyboardEvent): void {
  if (!historyEnabled.value || props.disabled || isReadonly.value) return;
  if (e.isComposing || e.keyCode === 229) return;
  if (!historyPanelVisible.value) {
    if (e.key === "Tab" && ghostSuffix.value && !e.shiftKey) {
      e.preventDefault();
      acceptGhost();
    }
    return;
  }
  const list = historyCandidates.value;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const dir = e.key === "ArrowDown" ? 1 : -1;
    historyAct.value = ((historyAct.value + dir) % list.length + list.length) % list.length;
    return;
  }
  if (e.key === "Enter") {
    if (historyAct.value >= 0 && list[historyAct.value]) {
      e.preventDefault();
      e.stopPropagation();
      pickHistoryItem(list[historyAct.value]);
    } else {
      // modern 布局原生 change 只在失焦触发：回车提交时补记一次历史，口径与 el 布局 change 对齐
      rememberCurrentHistory();
    }
    return;
  }
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    hideHistoryPanel();
    return;
  }
  if (e.key === "Tab" && ghostSuffix.value && !e.shiftKey) {
    e.preventDefault();
    acceptGhost();
    return;
  }
  // 浮层开着时继续输入 → 候选重算后 act 复位到首项
  if (e.key.length === 1) {
    historyAct.value = 0;
  }
}

/** 聚焦时尝试打开浮层（el 布局入口；modern 由包裹层 focus 事件转调） */
function onHistoryFocus(): void {
  showHistoryPanel();
}

/** 失焦：延迟一帧关浮层（等浮层点击先落地），值记历史在 change 侧统一做 */
function onHistoryBlur(): void {
  setTimeout(() => hideHistoryPanel(), 120);
}

/* 历史快捷条与 ghost 都在输入框内部定位（absolute 相对 wrapper），不再 Teleport 到 body 做 fixed 测量：
   快捷条贴输入框右侧内边距，ghost 与真实 input 同盒叠放（与 modern 布局同口径）。 */
/**
 * el 布局透传属性：剥离 onBlur。
 *
 * <p>blur 由 {@link onElBlur} 统一转发，专注编辑弹窗打开期间输入框失焦
 * 是弹窗抢焦点导致的「暂时离开」，不是用户确认结束编辑，不应触发
 * 父组件的 `@blur` 保存（DBM 格内编辑靠 blur 落库，误触发会把弹窗前的
 * 旧值先保存、随后确认的新值反而丢在编辑态里）。</p>
 */
const elInputAttrs = computed(() => {
  const rest: Record<string, unknown> = {};
  for (const key of Object.keys(attrs)) {
    if (key !== "onBlur") rest[key] = attrs[key];
  }
  return rest;
});

/** el 布局的专注编辑弹层是否打开 */
const focusOpen = ref(false);
/** 弹层里的草稿值：确定才回写，取消即丢弃 */
const focusDraft = ref("");
/** 弹层 textarea，打开后自动聚焦 */
const focusAreaRef = ref<HTMLTextAreaElement | null>(null);

/** 打开专注编辑框，草稿从当前值起步 */
async function openFocusEditor(): Promise<void> {
  if (props.disabled || isReadonly.value) return;
  focusDraft.value = String(model.value ?? "");
  focusOpen.value = true;
  await nextTick();
  focusAreaRef.value?.focus();
}

/** el 输入框实例：专注弹层关闭后把焦点还回输入框 */
const elInputRef = ref<InstanceType<typeof ElInput> | null>(null);

/** 取消：丢弃草稿 */
function cancelFocusEditor(): void {
  focusOpen.value = false;
  void nextTick(() => elInputRef.value?.focus());
}

/** 确定：把草稿回写成模型值 */
function applyFocusEditor(): void {
  const draft = props.trim && isMultiline.value ? focusDraft.value.trim() : focusDraft.value;
  onInput(draft);
  focusOpen.value = false;
  void nextTick(() => elInputRef.value?.focus());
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

/** el 输入框 blur：专注弹窗打开期间不透传，其余情况按原样转发给父组件。 */
function onElBlur(e: FocusEvent): void {
  if (focusOpen.value) return;
  const onBlur = attrs.onBlur;
  if (typeof onBlur === "function") {
    (onBlur as (e: FocusEvent) => void)(e);
  } else if (Array.isArray(onBlur)) {
    onBlur.forEach(handler => {
      if (typeof handler === "function") (handler as (e: FocusEvent) => void)(e);
    });
  }
}
</script>

<template>
  <div class="re-input" :class="{ 're-input--readonly-none': readonlyPlain }">
    <!-- Modern 布局（异步加载） -->
    <ModernLayout
      v-if="layout === 'modern'"
      ref="modernRef"
      :model-value="model"
      :ghost-suffix="ghostSuffix"
      :ghost-visible="ghostVisible"
      :history-candidates="historyCandidates"
      :history-visible="historyPanelVisible"
      :history-narrow="historyBarNarrow"
      :history-act="historyAct"
      :history-list-id="historyListId"
      :history-act-id="historyActiveDescendant"
      :role="historyEnabled ? 'combobox' : undefined"
      :aria-expanded="historyPanelVisible ? 'true' : 'false'"
      :aria-controls="historyPanelVisible ? historyListId : undefined"
      :aria-activedescendant="historyActiveDescendant"
      :aria-autocomplete="historyEnabled ? 'list' : undefined"
      @pick-history="pickHistoryItem"
      @remove-history="removeHistoryItem"
      @clear-history="clearAllHistory"
      @history-hover="(idx: number) => { historyAct = idx; }"
      @update:model-value="onInput"
      @change="onChangeNative"
      @paste="onPaste"
      @focus="onHistoryFocus"
      @blur="onHistoryBlur"
      @keydown="onHistoryKeydown"
      v-bind="$attrs"
      :type="type"
      :multiline="isMultiline"
      :placeholder="resolvedPlaceholder"
      :autocomplete="autocomplete"
      :clearable="clearable"
      :disabled="disabled"
      :readonly="isReadonly"
      :readonly-plain="readonlyPlain"
      :show-password="showPassword"
      :show-word-limit="showWordLimit"
      :maxlength="effectiveMaxlength"
      :minlength="minlength"
      :rows="rows"
      :autosize="autosize"
      :size="size"
      :prefix-icon="prefixIcon"
      :suffix-icon="suffixIcon"
      :status="status"
      :formatter="formatter"
      :parser="parser"
      :focus-right="focusRight"
      :trim="trim"
    >
      <template v-if="$slots.prefix || prefixIconComponent" #prefix>
        <slot name="prefix" />
        <component
          v-if="prefixIconComponent"
          :is="prefixIconComponent"
          class="re-input__icon"
          role="img"
          :aria-label="prefixIconLabel"
        />
      </template>
      <template v-if="$slots.suffix || suffixIconComponent || random" #suffix>
        <slot name="suffix" />
        <button
          v-if="random && !disabled && !isReadonly"
          class="re-input__random"
          type="button"
          :aria-label="randomLabel"
          :title="randomLabel"
          @mousedown.prevent
          @click.stop="generateRandom"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M16 3h5v5" /><path d="M4 20L21 3" /><path d="M21 16v5h-5" /><path d="M15 15l6 6" /><path d="M4 4l5 5" />
          </svg>
        </button>
        <component
          v-if="suffixIconComponent"
          :is="suffixIconComponent"
          class="re-input__icon"
          role="img"
          :aria-label="suffixIconLabel"
        />
      </template>
      <template v-if="$slots.prepend" #prepend>
        <slot name="prepend" />
      </template>
      <template v-if="$slots.append" #append>
        <slot name="append" />
      </template>
    </ModernLayout>

    <!-- 默认 el-input 布局：相对定位包裹层承载框内历史快捷条（absolute 右对齐），不再 Teleport 到 body -->
    <span
      v-if="layout !== 'modern'"
      ref="historyAnchorRef"
      class="re-input__history-anchor"
    >
    <ElInput
      ref="elInputRef"
      :model-value="formatter ? formatter(model as never) : (model as never)"
      v-bind="elInputAttrs"
      :type="elType"
      :placeholder="resolvedPlaceholder"
      :autocomplete="autocomplete"
      :clearable="clearable"
      :disabled="disabled"
      :readonly="isReadonly"
      :show-password="showPassword"
      :show-word-limit="showWordLimit"
      :maxlength="effectiveMaxlength"
      :minlength="minlength"
      :rows="rows"
      :autosize="autosize"
      :size="size"
      :prefix-icon="prefixIcon || undefined"
      :suffix-icon="suffixIcon || undefined"
      :status="status"
      :container-role="historyEnabled ? 'combobox' : undefined"
      :aria-expanded="historyPanelVisible ? 'true' : 'false'"
      :aria-controls="historyPanelVisible ? historyListId : undefined"
      :aria-activedescendant="historyActiveDescendant"
      :aria-autocomplete="historyEnabled ? 'list' : undefined"
      @update:model-value="onInput"
      @change="onChangeEl"
      @clear="onClear"
      @blur="onElBlur"
      @paste="onPaste"
      @focus="onHistoryFocus"
      @keydown="(e: Event) => onHistoryKeydown(e as KeyboardEvent)"
    >
      <template v-if="$slots.prefix || prefixIconComponent" #prefix>
        <slot name="prefix" />
        <component
          v-if="prefixIconComponent"
          :is="prefixIconComponent"
          class="re-input__icon"
          role="img"
          :aria-label="prefixIconLabel"
        />
      </template>
      <template v-if="$slots.suffix || suffixIconComponent || $slots.append || focusRight || random" #suffix>
        <slot name="suffix" />
        <button
          v-if="random && !disabled && !isReadonly"
          class="re-input__random"
          type="button"
          :aria-label="randomLabel"
          :title="randomLabel"
          @mousedown.prevent
          @click.stop="generateRandom"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M16 3h5v5" /><path d="M4 20L21 3" /><path d="M21 16v5h-5" /><path d="M15 15l6 6" /><path d="M4 4l5 5" />
          </svg>
        </button>
        <component
          v-if="suffixIconComponent"
          :is="suffixIconComponent"
          class="re-input__icon"
          role="img"
          :aria-label="suffixIconLabel"
        />
        <!-- 专注编辑：点图标弹编辑框，输入框自身尺寸/定位不变 -->
        <button
          v-if="focusRight && !disabled && !isReadonly"
          class="re-input__focus"
          type="button"
          aria-label="专注编辑"
          title="专注编辑"
          @mousedown.prevent
          @click.stop="openFocusEditor"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 3h6v6" />
            <path d="M9 21H3v-6" />
            <path d="M21 3l-7 7" />
            <path d="M3 21l7-7" />
          </svg>
        </button>
      </template>
      <template v-if="$slots.prepend" #prepend>
        <slot name="prepend" />
      </template>
      <template v-if="$slots.append" #append>
        <slot name="append" />
      </template>
    </ElInput>

    <!-- ghost 自动补全（el 布局）：与真实 input 同盒叠放（相对 .re-input__history-anchor），
         已输入部分藏起、后缀低对比显示，不再 Teleport 到 body 测宽 -->
    <div
      v-if="ghostVisible"
      class="re-input-ghost"
      aria-hidden="true"
    >
      <span class="re-input-ghost__typed">{{ currentText }}</span><span class="re-input-ghost__suffix">{{ ghostSuffix }}</span>
    </div>

    <!-- 历史快捷条（框内右侧）：absolute 贴 wrapper 右内边距，窄条只列候选文本，不再是整宽外部浮层 -->
    <div
      v-if="historyPanelVisible"
      :id="historyListId"
      class="re-input-history"
      :class="{ 'is-narrow': historyBarNarrow }"
      role="listbox"
      :aria-label="historyTitle"
      @mousedown.prevent
    >
      <!-- 「清空全部」：与 ReSelect 的历史区同口径；此前只能逐条点 × -->
      <div v-if="historyCandidates.length" class="re-input-history__head">
        <span class="re-input-history__title">{{ historyTitle }}</span>
        <button
          type="button"
          class="re-input-history__clear"
          aria-label="清空全部历史"
          @mousedown.prevent
          @click.stop="clearAllHistory"
        >
          清空
        </button>
      </div>
      <div
        v-for="(item, idx) in historyCandidates"
        :id="historyItemId(idx)"
        :key="item + idx"
        role="option"
        :aria-selected="idx === historyAct"
        class="re-input-history__item"
        :class="{ 'is-act': idx === historyAct }"
        @mouseenter="historyAct = idx"
        @click.stop="pickHistoryItem(item)"
      >
        <span class="re-input-history__text">{{ item }}</span>
        <span
          v-if="idx === historyAct"
          class="re-input-history__enter"
          aria-hidden="true"
          title="回填"
        >↵</span>
        <button
          type="button"
          class="re-input-history__remove"
          :aria-label="`移除历史：${item}`"
          :title="`移除：${item}`"
          @mousedown.prevent
          @click.stop="removeHistoryItem(item)"
        >
          ×
        </button>
      </div>
      <div v-if="!historyCandidates.length" class="re-input-history__empty">暂无历史</div>
    </div>
    </span>

    <!-- ghost 自动补全层（el 布局）：与真实 input 同盒叠放，只显后缀文本，不改边框/placeholder；
         定位相对 ElInput wrapper（position:relative 由 .re-input .el-input 承担），不再 Teleport 到 body */

    <!-- 专注编辑弹层（el 布局）：挂在 body 上，不受表格单元格裁剪与层级影响 -->
    <Teleport to="body">
      <div v-if="focusOpen" class="re-focus-mask" @click.self="cancelFocusEditor">
        <div class="re-focus-panel" role="dialog" aria-modal="true" aria-label="专注编辑">
          <div class="re-focus-head">
            <span class="re-focus-title">专注编辑</span>
            <button class="re-focus-close" type="button" aria-label="关闭" @click="cancelFocusEditor">×</button>
          </div>
          <textarea
            ref="focusAreaRef"
            v-model="focusDraft"
            class="re-focus-textarea"
            rows="10"
            :placeholder="resolvedPlaceholder"
            @keydown="onFocusKeydown"
          />
          <div class="re-focus-foot">
            <span class="re-focus-count">{{ focusDraft.length }} 字符</span>
            <span class="re-focus-spacer" />
            <button class="re-focus-btn" type="button" @click="cancelFocusEditor">取消</button>
            <button class="re-focus-btn re-focus-btn--primary" type="button" @click="applyFocusEditor">确定</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style>
/* 与 Modern、选择器、日期共用 36 / 28 / 44 三档外框高度。 */
.re-input .el-input {
  --el-input-height: var(--rm-height);
  /* 与 Modern 输入和 ReSelect 共用圆角，保留 --re-input-radius 显式覆盖。 */
  --el-input-border-radius: var(--re-input-radius, var(--rm-radius));
}
.re-input .el-input.el-input--small {
  --el-input-height: var(--rm-height-sm);
  --el-input-border-radius: var(--re-input-radius, var(--rm-radius-sm));
}
.re-input .el-input.el-input--large {
  --el-input-height: var(--rm-height-lg);
  --el-input-border-radius: var(--re-input-radius, var(--rm-radius-md));
}
.re-input .el-input .el-input__wrapper {
  box-sizing: border-box;
  min-height: var(--el-input-height);
  height: var(--el-input-height) !important;
  padding-block: 0 !important;
}
.re-input .el-textarea__inner {
  border-radius: var(--re-input-radius, var(--rm-radius));
}
/* 多行态（type=textarea 或 autoTextarea 自动切换）：按内容撑高，可纵向拖拽 */
.re-input .el-textarea .el-textarea__inner {
  padding: 6px 11px;
  font-family: inherit;
  line-height: 1.6;
  resize: vertical;
  box-sizing: border-box;
}
.re-input .el-input__wrapper.is-focus {
  box-shadow: 0 0 0 1px var(--el-input-border-color, var(--el-border-color)) inset;
  outline: none;
}
.re-input .el-textarea__inner:focus {
  box-shadow: 0 0 0 1px var(--el-input-border-color, var(--el-border-color)) inset;
  outline: none;
}
.el-form-item.is-error .re-input .el-input__wrapper,
.el-form-item.is-error .re-input .el-textarea__inner {
  box-shadow: 0 0 0 1px var(--el-color-danger) inset;
}
.re-input .el-input .el-input__inner {
  height: 100%;
  min-height: 0;
  line-height: normal !important;
}
.re-input .el-input .el-input__prefix,
.re-input .el-input .el-input__suffix {
  top: 0;
  bottom: 0;
  display: flex;
  align-items: center;
}

/* 组件式前后缀图标（el / modern 共用，色值走 koi 令牌） */
.re-input .re-input__icon {
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  font-size: 16px;
  color: var(--text-secondary);
}
/* 包裹层不产生盒子，避免影响既有布局（class/style 通过 v-bind="$attrs" 仍落到内部控件） */
.re-input {
  display: contents;
}

/* ===== 专注编辑（el 布局）：图标 + 弹层 ===== */
/* 图标：常态低对比，hover / focus 才提亮，避免抢走输入内容的注意力 */
.re-input .re-input__focus {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: none;
  background: none;
  padding: 0;
  margin-left: 2px;
  cursor: pointer;
  color: var(--el-text-color-placeholder);
  border-radius: var(--el-border-radius-small, 4px);
  transition: color 0.2s, background 0.2s;
}
.re-input .re-input__focus:hover {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.re-input .re-input__focus:focus-visible {
  outline: none;
  color: var(--el-color-primary);
  box-shadow: 0 0 0 2px var(--el-color-primary-light-8);
}
.re-input .re-input__focus svg {
  width: 13px;
  height: 13px;
}

/* 随机编号按钮（suffix）：与专注编辑同尺寸，避免撑高输入框 */
.re-input .re-input__random {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: 0;
  background: none;
  padding: 0;
  margin-left: 2px;
  cursor: pointer;
  color: var(--el-text-color-placeholder);
  border-radius: var(--el-border-radius-small, 4px);
}
.re-input .re-input__random:hover { color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.re-input .re-input__random:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--el-color-primary-light-8); }
.re-input .re-input__random svg { width: 13px; height: 13px; }

/* 弹层：挂在 body 上，不受表格单元格裁剪与层级影响 */
.re-focus-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.45);
}

.re-focus-panel {
  width: min(720px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px 12px;
  border-radius: var(--el-border-radius-base, 4px);
  background: var(--el-bg-color);
  box-shadow: var(--el-box-shadow);
  box-sizing: border-box;
}

.re-focus-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.re-focus-title {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.re-focus-close {
  flex: none;
  width: 22px;
  height: 22px;
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  color: var(--el-text-color-secondary);
  border-radius: var(--el-border-radius-small, 4px);
  transition: color 0.2s, background 0.2s;
}
.re-focus-close:hover {
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-light);
}

.re-focus-textarea {
  flex: 1;
  min-height: 160px;
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base, 4px);
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.6;
  resize: vertical;
  outline: none;
  transition: border-color 0.2s;
}
.re-focus-textarea:focus {
  border-color: var(--el-color-primary);
}

.re-focus-foot {
  display: flex;
  align-items: center;
  gap: 8px;
}

.re-focus-count {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.re-focus-spacer { flex: 1; }

.re-focus-btn {
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base, 4px);
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-primary);
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.2s, color 0.2s, background 0.2s;
}
.re-focus-btn:hover {
  border-color: var(--el-border-color-hover);
  color: var(--el-text-color-primary);
}

.re-focus-btn--primary {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary);
  color: var(--el-color-white);
}
.re-focus-btn--primary:hover {
  border-color: var(--el-color-primary-light-3);
  background: var(--el-color-primary-light-3);
  color: var(--el-color-white);
}

/* ===== ghost 自动补全（el 布局）：与真实 input 同盒叠放（相对 .re-input__history-anchor），
   已输入部分藏起、后缀低对比显示，与 modern 布局同口径，不再 Teleport 到 body 测宽 ===== */
.re-input-ghost {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  overflow: hidden;
  white-space: nowrap;
  pointer-events: none;
  font-size: var(--rm-font-md, 14px);
  font-family: inherit;
  font-weight: 400;
  line-height: 1.5;
  color: var(--el-text-color-placeholder);
  padding: 0 0 0 11px;
  box-sizing: border-box;
}
.re-input-ghost__typed {
  visibility: hidden;
}

/* ===== readonly="none"（el 布局）：只读且按纯文本呈现 =====
   去掉 ElInput 的外框（box-shadow 边框）、底色与左右内边距，文字换成正文色；
   高度仍保留，保证与同栅格的其它字段对齐。readonly=true 不受影响，仍是常规只读外观。 */
.re-input--readonly-none .el-input__wrapper,
.re-input--readonly-none .el-input__wrapper.is-focus,
.re-input--readonly-none .el-input__wrapper:hover {
  padding: 0;
  background: transparent;
  box-shadow: none;
}
.re-input--readonly-none .el-input__inner {
  color: var(--text-primary, var(--el-text-color-primary));
  cursor: default;
  -webkit-text-fill-color: var(--text-primary, var(--el-text-color-primary));
}
.re-input--readonly-none .el-textarea__inner {
  padding: 0;
  background: transparent;
  box-shadow: none;
  color: var(--text-primary, var(--el-text-color-primary));
  cursor: default;
  resize: none;
}

/* 历史快捷条：框内右侧（absolute 相对 wrapper 右端），只列紧凑候选行，不再是整宽外部浮层 */
.re-input__history-anchor {
  position: relative;
  display: block;
  min-width: 0;
}
.re-input-history {
  position: absolute;
  top: calc(100% + 6px);
  right: 6px;
  z-index: 30;
  width: min(320px, calc(100% - 12px));
  max-height: 240px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base, 8px);
  background: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-light);
  box-sizing: border-box;
}
.re-input-history__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 10px 4px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.re-input-history__title {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.re-input-history__clear {
  padding: 0 4px;
  border: 0;
  background: none;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  cursor: pointer;
}
.re-input-history__clear:hover {
  color: var(--el-color-primary);
  text-decoration: underline;
}
.re-input-history__item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 4px 10px;
  border-radius: var(--el-border-radius-small, 6px);
  cursor: pointer;
  color: var(--el-text-color-primary);
}
.re-input-history__item:hover,
.re-input-history__item.is-act {
  background: var(--el-fill-color-light);
}
.re-input-history__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}
.re-input-history__enter {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.re-input-history__remove {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--el-text-color-secondary);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  opacity: 0;
}
.re-input-history__item:hover .re-input-history__remove,
.re-input-history__item.is-act .re-input-history__remove {
  opacity: 1;
}
.re-input-history__remove:hover {
  background: var(--el-fill-color);
  color: var(--el-text-color-primary);
}
.re-input-history__empty {
  padding: 12px 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  text-align: center;
}
/* 窄框形态：按输入框自身宽度判定（ResizeObserver 驱动 class），不是浏览器视口宽度。
   宽度不足时改为贴边全宽，避免紧凑条盖住已输入文本。 */
.re-input-history.is-narrow {
  left: 6px;
  right: 6px;
  width: auto;
}
@media (prefers-reduced-motion: reduce) {
  .re-input-history,
  .re-input-ghost {
    transition: none;
  }
}
</style>
