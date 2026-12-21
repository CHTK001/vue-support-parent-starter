/**
 * ReKit —— 基础组件收纳包（单文件聚合注册）
 *
 * 将一组轻量"透传/美化"组件收敛到单一模块，避免新建大量零散目录：
 *   ReOption / ReFormItem / ReRow / ReCol
 *   ReRadioGroup / ReRadio / ReRadioButton
 *   ReTreeSelect / ReTableColumn
 *   ReDropdown / ReDropdownMenu / ReDropdownItem
 *   ReDescriptions / ReDescriptionsItem
 *   ReAlert / ReDivider / ReLink / ReAvatar
 *
 * 用法：
 *   import { install as ReKitInstall } from "@repo/ui/re-kit";
 *   app.use(ReKitInstall);
 * 或：
 *   import ReKit from "@repo/ui/re-kit";
 *   app.use(ReKit);
 */
import type { App, InjectionKey, Plugin, PropType, Slots } from "vue";
import { Fragment, computed, defineComponent, h, inject, normalizeClass, provide, type VNode } from "vue";
import {
  ElAlert,
  ElAvatar,
  ElCol,
  ElDescriptions,
  ElDescriptionsItem,
  ElDivider,
  ElDropdown,
  ElDropdownItem,
  ElDropdownMenu,
  ElFormItem,
  ElLink,
  ElOption,
  ElRadio,
  ElRadioButton,
  ElRadioGroup,
  ElRow,
  ElTableColumn,
  ElTreeSelect,
  useFormItem,
} from "element-plus";
import StateIcon from "../ReStateIcon/StateIcon.vue";
// ReRadioGroup 在渲染函数中使用 ReSegmented，模板按需插件不会为它补入样式。
// 在组件入口自带依赖，保证直接打开任意表单时选项布局与隐藏的原生 radio 一致。
import ReSegmented from "../ReSegmented";
// 字段校验反馈（聚焦光环 / 错误抖动 / 通过态 / 三态状态行）属于 ReFormItem 的默认外观，
// 由本入口自带，任何直接导入 @repo/ui/re-kit 的页面无需再单独引样式。
import "../shared/field-feedback.css";
// ReRadio 的选中 / 按下微交互，随组件入口加载（与 re-kit.css 的旧布局样式互不依赖）。
import "../shared/re-radio.css";

/**
 * ReRadioGroup 向下提供当前选中值（computed ref），供 ReRadio / ReRadioButton 判断激活态。
 *
 * 不用 Element Plus 内部的 `radioGroupKey`（深路径导入 `element-plus/es/components/radio`
 * 在 exports 映射下并不可靠），改用本组件自己的注入键：语义相同，且不依赖 EP 内部实现。
 *
 * 键值类型刻意用 `unknown`：把 `ComputedRef<T>` 直接标成 `Ref<unknown>` 会触发 ref 的
 * 读写变体检查；统一成 `unknown`，读取处再判空即可。
 */
const RE_RADIO_STATE_KEY: InjectionKey<unknown> = Symbol("reRadioState");

/* ==================== ReOption ==================== */
/**
 * 直接复用 ElOption 本体，不做 defineComponent 包装。
 *
 * element-plus 的 `ElOptions` 用 `(vnode.type || {}).name === "ElOption"` 收集
 * `states.optionValues`（`select/src/options.mjs`）：包装后组件名变成 "ReOption"，
 * 会被静默跳过。虽然该集合只在「筛选无匹配」文案判定里用到、缺省还会回退全量列表，
 * 但保留同名能让「el-option 换成 ReOption」在行为上与原生完全一致，没有理由留差异。
 */
const ReOption = ElOption;

/* ==================== ReFormItem ==================== */
/**
 * 字段状态反馈行：提示 / 错误 / 通过三态叠在同一格交叉淡入。
 *
 * <p>必须渲染在 ElFormItem 的默认插槽里（也就是 .el-form-item__content 内），
 * 才能通过 {@code useFormItem()} 拿到当前字段的 validateState / validateMessage。
 * 没有常态帮助文本时绝对定位，占住 Element Plus 原本给错误文案预留的留白；
 * 有帮助文本时留在文档流里，保持改造前的高度——两种情况下文案切换都不压住相邻字段。</p>
 *
 * <p>文案来源：{@code hint} 是静态帮助文本，{@code successText} 是可选通过文案，
 * 错误文案直接取表单校验上下文，因此与 rules / 后端回填的 error 完全一致。</p>
 */
const FieldFeedback = defineComponent({
  name: "ReFormItemFeedback",
  props: {
    /** 常态帮助文本（无校验态时显示） */
    hint: { type: String, default: "" },
    /** 校验通过时显示的文案；不传则只保留一次绿色双圈短闪 */
    successText: { type: String, default: "" },
    /** 是否展示错误文案（对应 ElFormItem 的 show-message） */
    showError: { type: Boolean, default: true },
  },
  setup(props) {
    const { form, formItem } = useFormItem();

    /** 当前生效的状态；formItem 缺失（脱离 el-form 使用）时退化为提示态 */
    const state = computed<"" | "hint" | "error" | "success">(() => {
      const raw = formItem?.validateState;
      if (raw === "error" && props.showError && (form?.showMessage ?? true)) return "error";
      if (raw === "success" && props.successText) return "success";
      return props.hint ? "hint" : "";
    });

    const errorText = computed<string>(() => formItem?.validateMessage ?? "");

    /** 当前状态对应的文案（无状态时为空，读屏占位保持挂载以持续播报后续变化） */
    const activeText = computed<string>(() => {
      const current = state.value;
      return current === "error" ? errorText.value : current === "success" ? props.successText : current === "hint" ? props.hint : "";
    });

    return () => {
      const current = state.value;
      const item = (kind: "hint" | "error" | "success", content: string, withIcon: boolean): VNode =>
        h("span", { class: ["re-form-item__feedback-item", `is-${kind}`] }, [
          withIcon ? feedbackIcon(kind === "success") : null,
          content,
        ]);

      // 容器与三条文案始终挂载，只切 data-state：这样首次报错也是淡入而不是硬闪，
      // 三态之间才有交叉过渡。有常态帮助文本时容器留在文档流里（与旧的帮助行占同一块高度），
      // 没有帮助文本时绝对定位到控件下方，借用 Element Plus 给错误文案预留的留白。
      return h(
        "div",
        {
          class: "re-form-item__feedback",
          "data-state": current || "idle",
          "data-hint": props.hint ? "true" : "false",
        },
        [
          // 读屏只播当前态；视觉三态对辅助技术隐藏，避免一次读出三条。
          h("span", { class: "re-form-item__feedback-sr", role: "status" }, activeText.value),
          h("span", { class: "re-form-item__feedback-visual", "aria-hidden": "true" }, [
            props.hint ? item("hint", props.hint, false) : null,
            item("error", errorText.value, true),
            props.successText ? item("success", props.successText, true) : null,
          ]),
        ],
      );
    };
  },
});

/** 状态行图标：描边圆 + 勾 / 感叹号，颜色跟随当前文字色（不写死色值） */
function feedbackIcon(ok: boolean): VNode {
  return h(
    "svg",
    {
      class: "re-form-item__feedback-icon",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    },
    ok
      ? [h("circle", { cx: 12, cy: 12, r: 9 }), h("path", { d: "m8.4 12.4 2.4 2.4 4.8-5.2" })]
      : [h("circle", { cx: 12, cy: 12, r: 9 }), h("path", { d: "M12 7.6v5.2" }), h("path", { d: "M12 16.4h.01" })],
  );
}

const ReFormItem = defineComponent({
  name: "ReFormItem",
  inheritAttrs: true,
  props: {
    prop: { type: String, default: "" },
    label: { type: String, default: "" },
    /**
     * 缺省必须是 undefined 而不是 false：ElFormItem 的 `required` 一旦被显式传 false，
     * 就会关掉「按 form rules 自动推导必填」的能力（`:rules` 里的 required 不再出星号）。
     * 不传时保持 undefined，才能与直接写 `el-form-item` 完全等价。
     */
    required: { type: Boolean, default: undefined },
    labelWidth: { type: [String, Number] },
    error: { type: String, default: "" },
    showMessage: { type: Boolean, default: true },
    size: { type: String },
    /** 常态帮助文本：无校验态时显示在控件下方（与错误文案同一行，交叉切换） */
    help: { type: String, default: "" },
    /** 校验通过时的文案：不传则只保留一次绿色双圈短闪 */
    successText: { type: String, default: "" },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        ElFormItem,
        {
          ...attrs,
          prop: props.prop,
          label: props.label,
          required: props.required,
          labelWidth: props.labelWidth,
          error: props.error,
          // 错误文案改由 FieldFeedback 统一渲染（同一行三态交叉淡入），
          // 关掉 ElFormItem 自带的绝对定位错误块，避免两行文案叠在一起。
          showMessage: false,
          size: props.size,
          class: ["re-form-item", (attrs as any).class],
        } as any,
        {
          default: () => [
            slots.default?.(),
            h(FieldFeedback, {
              hint: props.help,
              successText: props.successText,
              showError: props.showMessage,
            }),
          ],
          ...(slots.label ? { label: () => slots.label?.() } : {}),
        },
      );
  },
});

/* ==================== ReRow / ReCol ==================== */
const ReRow = defineComponent({
  name: "ReRow",
  inheritAttrs: true,
  props: {
    gutter: { type: Number, default: 0 },
    justify: { type: String, default: "start" },
    align: { type: String, default: "top" },
    wrap: { type: Boolean, default: true },
    tag: { type: String, default: "div" },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(ElRow, { ...attrs, gutter: props.gutter, justify: props.justify, align: props.align, wrap: props.wrap, tag: props.tag } as any, slots.default);
  },
});

const ReCol = defineComponent({
  name: "ReCol",
  inheritAttrs: true,
  props: {
    span: { type: Number, default: 24 },
    offset: { type: Number, default: 0 },
    push: { type: Number, default: 0 },
    pull: { type: Number, default: 0 },
    xs: { type: [Number, Object] },
    sm: { type: [Number, Object] },
    md: { type: [Number, Object] },
    lg: { type: [Number, Object] },
    xl: { type: [Number, Object] },
    tag: { type: String, default: "div" },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        ElCol,
        {
          ...attrs,
          span: props.span,
          offset: props.offset,
          push: props.push,
          pull: props.pull,
          xs: props.xs,
          sm: props.sm,
          md: props.md,
          lg: props.lg,
          xl: props.xl,
          tag: props.tag,
        } as any,
        slots.default,
      );
  },
});

/* ==================== ReRadioGroup / ReRadio / ReRadioButton ==================== */

/**
 * 分段控件的选项（从子项 VNode 里提取）。
 *
 * <p>{@code index} 是子项在原插槽里的序号：el-segmented 的默认插槽只回传 item，
 * 不回传 index，渲染富内容（图标 / 计数 / 自定义 span）时按它回原插槽取 children。</p>
 */
type ReRadioOption = { label: string; value: unknown; disabled: boolean; locked: boolean; index: number };

/** 锁徽标（#410 滑块内锁图标形态）：12px 描边锁，颜色跟随 currentColor */
function lockBadgeVNode(): VNode {
  return h(
    "svg",
    {
      class: "re-radio-lock",
      viewBox: "0 0 12 12",
      width: 12,
      height: 12,
      "aria-hidden": "true",
      focusable: "false",
    },
    [
      h("rect", { x: 2, y: 5, width: 8, height: 6, rx: 1.5, fill: "currentColor", stroke: "none" }),
      h("path", { d: "M4 5V3.8a2 2 0 0 1 4 0V5", fill: "none", stroke: "currentColor", "stroke-width": 1.4, "stroke-linecap": "round" }),
    ],
  );
}

/** 锁定项的摇头动画容器 class 切换：重挂动画需要先摘类再强制回流 */
function shakeLockedEl(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.remove("is-nope");
  void el.offsetWidth;
  el.classList.add("is-nope");
}

/** 认得出「单选项」的组件名：ReKit 自己的两个 + Element Plus 的两个（迁移期混用） */
const RADIO_ITEM_NAMES = new Set([
  "ReRadio",
  "ReRadioButton",
  "ElRadio",
  "ElRadioButton",
  "el-radio",
  "el-radio-button",
]);

function isRadioItem(node: VNode): boolean {
  const type = node.type as { name?: string; __name?: string } | string;
  const name = typeof type === "string" ? type : type?.name ?? type?.__name ?? "";
  return RADIO_ITEM_NAMES.has(name);
}

/** 把插槽结果摊平成一维 VNode（v-for / <template> 会包一层 Fragment，注释/文本节点丢掉） */
function flattenVNodes(input: unknown, out: VNode[] = []): VNode[] {
  if (Array.isArray(input)) {
    for (const item of input) flattenVNodes(item, out);
    return out;
  }
  if (!input || typeof input !== "object") return out;
  const node = input as VNode;
  if (node.type === Fragment) return flattenVNodes(node.children, out);
  // Comment / Text / Static 的 type 是 symbol，不是可渲染的选项
  if (typeof node.type === "symbol") return out;
  out.push(node);
  return out;
}

/**
 * 取子项的「实际内容」。
 *
 * <p>同一个子项在三种写法下 children 的形状不同：模板里的
 * {@code <ReRadio value="a">甲</ReRadio>} 是 {@code { default: () => ['甲'] }}
 * （插槽对象），render 函数写成 {@code h(ReRadio, p, () => '甲')} 是函数，
 * 直接给字符串/VNode 数组则是原值。这里统一摊平成可遍历的内容。</p>
 */
function resolveChildren(children: unknown): unknown {
  if (typeof children === "function") {
    try {
      return resolveChildren((children as () => unknown)());
    } catch {
      return undefined;
    }
  }
  if (
    children &&
    typeof children === "object" &&
    !Array.isArray(children) &&
    "default" in (children as Record<string, unknown>) &&
    !("type" in (children as Record<string, unknown>))
  ) {
    return resolveChildren((children as Record<string, unknown>).default);
  }
  return children;
}

/** VNode 里的纯文本（`<el-radio value="a">甲</el-radio>` 的文案靠它取） */
function textOfVNode(input: unknown): string {
  const value = resolveChildren(input);
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(textOfVNode).join("");
  if (value && typeof value === "object" && "children" in (value as VNode)) {
    return textOfVNode((value as VNode).children);
  }
  return "";
}

/** 子项的 children 拍平成可渲染节点 */
function renderableChildren(children: unknown): unknown[] {
  const value = resolveChildren(children);
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * 取出分组插槽里的全部单选项。
 *
 * <p>每次都重新调用插槽，而不是缓存 VNode：分段控件可能因自身 resize 重渲染，
 * 复用同一批 VNode 会碰到「vnode 已挂载过」的问题；重新调用拿到的永远是当前
 * 响应式状态下的一批新 VNode，插槽里读到的数据也才能被收集为依赖、数据变化时
 * 跟着重算（比如「全部 {{ counts.all }}」这种带计数的分段项）。</p>
 */
function readRadioItems(slot: (() => VNode[]) | undefined): VNode[] {
  if (!slot) return [];
  return flattenVNodes(slot()).filter(isRadioItem);
}

/**
 * 子项 → 分段选项。
 *
 * <p>取值口径对齐 Element Plus：{@code value} 是值、{@code label} 是文案；
 * 只写了 {@code label}（旧写法，如 {@code <el-radio-button label="all">}）时
 * label 同时当值用。文案优先取插槽文字，其次 label 属性。</p>
 */
function toRadioOption(node: VNode, index: number): ReRadioOption {
  const props = (node.props ?? {}) as Record<string, unknown>;
  const hasValue = props.value !== undefined;
  const value = hasValue ? props.value : props.label;
  const propLabel = typeof props.label === "string" || typeof props.label === "number" ? String(props.label) : "";
  const label = textOfVNode(node.children) || propLabel || String(value ?? "");
  const disabled = props.disabled !== undefined && props.disabled !== false;
  const locked = props.locked !== undefined && props.locked !== false;
  return { label, value, disabled: disabled || locked, locked, index };
}

const ReRadioGroup = defineComponent({
  name: "ReRadioGroup",
  inheritAttrs: true,
  props: {
    // 不声明 type 会让 TS 把该 prop 推成 undefined，导致 v-model 绑任何值都报
    // 「Type 'number' is not assignable to type 'undefined'」。这里显式放开。
    modelValue: {
      // 表单字段空值常态是 null/undefined（数字清空、未选择），类型与
      // ReInputNumber 的 number | null | undefined 口径对齐；运行时校验数组不变。
      type: [String, Number, Boolean, Object, Array] as PropType<
        string | number | boolean | object | null | undefined
      >,
      default: undefined,
    },
    /** 尺寸（segmented 形态吃 el-segmented 的 large/default/small） */
    size: { type: String, default: "default" },
    /**
     * 渲染形态：
     *   - `"segmented"`（默认）：el-segmented 分段控件。子项 ReRadio / ReRadioButton
     *     （或还没改完的 el-radio / el-radio-button）只当「选项声明」，不参与渲染，
     *     文案、图标、计数从它们的插槽内容里取。
     *   - `"el"`：原生 el-radio-group（子项照旧渲染，走 EP 自己的单选样式）。
     *   - `"square"`：el-radio-group + re-kit.css 的扁平方块轨道。
     *   - `"card"`：el-radio-group + 子项自带卡片样式（如 `.st-src-cards` 那种大卡）。
     *   - `"default"`：旧的 ReKit 轨道样式（保留兼容）。
     * 后四种都保持「子项真的渲染」，页面里针对 .el-radio / .el-radio-button 的
     * 自定义 CSS 才继续有效；默认的分段形态是控件自己画的，不吃这些覆盖。
     */
    layout: { type: String, default: "segmented" },
    /** 分段形态：整行铺满（el-segmented 的 block） */
    block: { type: Boolean, default: false },
    /** 分段形态：选项排布方向 */
    direction: { type: String, default: "horizontal" },
    disabled: { type: Boolean, default: false },
    /** 旧布局修饰：仅 default 布局使用 */
    button: { type: Boolean, default: false },
    /** 旧布局修饰：仅 default 布局使用 */
    capsule: { type: Boolean, default: true },
  },
  emits: ["update:modelValue", "change"],
  setup(props, { attrs, slots, emit }) {
    // 把当前选中值下发给子项：非分段布局里 ReRadio / ReRadioButton 靠它判断激活态。
    provide(RE_RADIO_STATE_KEY, computed(() => props.modelValue));

    /** 归一化布局：不存在的 layout 值一律回落 el（原生 el-radio-group 兜底） */
    const resolvedLayout = computed(() => {
      const l = props.layout;
      return l === "segmented" || l === "el" || l === "square" || l === "card" || l === "default" ? l : "el";
    });
    const isSegmented = computed(() => resolvedLayout.value === "segmented");

    return () => {
      if (!isSegmented.value) {
        // layout="el" 时不挂 `re-radio-group`：re-kit.css 中该段全部选择器都不会落到它头上；
        // layout="square" 时穿不穿 capsule/button 修饰符都由样式分支自己接管，不作为 layout 状态。
        const groupClass: string[] = [];
        if (resolvedLayout.value !== "el") {
          groupClass.push("re-radio-group", `re-radio-group--${props.size}`, `re-radio-group--${resolvedLayout.value}`);
          if (resolvedLayout.value === "default") {
            if (props.button) groupClass.push("re-radio-group--button");
            if (props.capsule) groupClass.push("re-radio-group--capsule");
          }
        }
        return h(
          ElRadioGroup,
          {
            ...attrs,
            // modelValue 已声明为 prop，不会出现在 attrs 里；必须显式回传，
            // 否则 ElRadioGroup 永远拿不到当前值，表现为「点选不切换、不高亮」。
            modelValue: props.modelValue,
            size: props.size,
            disabled: props.disabled,
            class: [...groupClass, (attrs as any).class],
            // 渲染函数里绑定带冒号的事件必须写成 "onXxx:yyy"，见下方旧注释。
            "onUpdate:modelValue": (v: unknown) => emit("update:modelValue", v),
            onChange: (v: unknown) => emit("change", v),
          } as any,
          // 以函数插槽下发，避免 Element Plus 报
          // 「Non-function value encountered for default slot」
          { default: () => slots.default?.() },
        );
      }

      const options = readRadioItems(slots.default).map(toRadioOption);
      // 锁定项的值集合：点击拦截后不回写任何事件（#410「Essential 恒开」口径由子项自身表达）
      const lockedValues = new Set(options.filter((o) => o.locked).map((o) => o.value));
      const guardedUpdate = (v: unknown) => {
        if (lockedValues.has(v)) return;
        emit("update:modelValue", v);
      };
      const guardedChange = (v: unknown) => {
        if (lockedValues.has(v)) return;
        emit("change", v);
      };
      return h(
        ReSegmented,
        {
          ...attrs,
          modelValue: props.modelValue,
          // 尺寸缺省交给主题（el-segmented 没有 "default" 这个值，undefined = 默认档）
          size: props.size === "default" ? undefined : props.size,
          disabled: props.disabled,
          block: props.block,
          direction: props.direction,
          options,
          class: ["re-radio", (attrs as any).class],
          "onUpdate:modelValue": guardedUpdate,
          onChange: guardedChange,
        } as any,
        {
          default: ({ item }: { item: ReRadioOption }) => {
            // 富内容（图标 / 计数 / 带 class 的 span）按序号回原插槽取，纯文本直接用 label
            const source = readRadioItems(slots.default)[item.index];
            const sourceProps = (source?.props ?? {}) as Record<string, unknown>;
            const children = source?.children;
            const nodes: unknown[] = [];
            // 子项用 props 声明的两态图标（ReSwitch 的 radio 布局靠它）：分段模式下子项
            // 本身不渲染，图标必须在这里补回来，否则那套「是/否 + 太阳/月亮」会丢图标
            if (
              sourceProps.icon ||
              sourceProps.activeIcon ||
              sourceProps.inactiveIcon ||
              sourceProps.preset
            ) {
              nodes.push(
                h(StateIcon, {
                  active: props.modelValue === item.value,
                  icon: sourceProps.icon as string,
                  activeIcon: sourceProps.activeIcon as string,
                  inactiveIcon: sourceProps.inactiveIcon as string,
                  preset: sourceProps.preset as string,
                  size: (sourceProps.iconSize as number) ?? 16,
                }),
              );
            }
            if (children != null) {
              nodes.push(...renderableChildren(children));
            }
            if (!nodes.length) nodes.push(item.label);
            if (item.locked) nodes.push(lockBadgeVNode());
            return sourceProps.class
              ? h("span", { class: sourceProps.class as any }, nodes as any)
              : (nodes as any);
          },
        },
      );
    };
  },
});

/**
 * 读取 ReRadioGroup 下发的当前选中值（computed ref）。
 *
 * ReRadio / ReRadioButton 只是 el-radio / el-radio-button 的薄封装，自身不持有分组值；
 * 判断某个选项当前是否选中（图标动画要知道激活态）必须读注入的分组状态。
 */
function useRadioState(): unknown {
  return inject(RE_RADIO_STATE_KEY, null);
}

/** 该选项当前是否选中（不在分组内时按未选中处理） */
function isRadioChecked(state: unknown, value: unknown): boolean {
  return state != null && (state as { value?: unknown }).value === value;
}

/**
 * 组装 radio 的显示内容：图标 + 文本。
 *
 * 只有配置了图标才追加 ReStateIcon；文本优先取使用者插槽，其次 label 属性。
 * 配置了图标时始终下发 default 插槽（含 label 文本），否则沿用「直接透传插槽」的既有行为。
 */
function renderRadioContent(options: {
  checked: boolean;
  label?: unknown;
  slots: Slots;
  icon?: string;
  activeIcon?: string;
  inactiveIcon?: string;
  preset?: string;
  iconSize?: number;
}): Array<VNode | string> {
  const children: Array<VNode | string> = [];
  if (options.icon || options.activeIcon || options.inactiveIcon || options.preset) {
    children.push(
      h(StateIcon, {
        active: options.checked,
        icon: options.icon,
        activeIcon: options.activeIcon,
        inactiveIcon: options.inactiveIcon,
        preset: options.preset,
        size: options.iconSize ?? 16,
      }),
    );
  }
  const slotNodes = options.slots.default?.() ?? [];
  if (slotNodes.length) {
    children.push(...slotNodes);
  } else if (options.label != null && options.label !== "") {
    children.push(String(options.label));
  }
  return children;
}

const ReRadio = defineComponent({
  name: "ReRadio",
  inheritAttrs: true,
  props: {
    value: { type: [String, Number, Boolean, Object], default: "" },
    label: { type: [String, Number, Object] },
    disabled: { type: Boolean, default: false },
    /**
     * 锁定（#410）：恒选中语义——渲染为「已选 + disabled」，控件内嵌小锁徽标，
     * 点击只摇头不发任何事件。锁定的值由分组当前值决定（本子项只表达锁定态，
     * 不回写父级 v-model）。
     */
    locked: { type: Boolean, default: false },
    border: { type: Boolean, default: false },
    size: { type: String },
    /** 通用图标（两态相同）；activeIcon / inactiveIcon 未配置时回落到它 */
    icon: { type: String, default: "" },
    /** 激活态图标名 */
    activeIcon: { type: String, default: "" },
    /** 非激活态图标名 */
    inactiveIcon: { type: String, default: "" },
    /** 内置图标集名（sunmoon / check / star / bell / arrow / anim）；"none" 关闭内置回落 */
    preset: { type: String, default: undefined },
    /** 图标尺寸（px） */
    iconSize: { type: Number, default: 16 },
  },
  setup(props, { attrs, slots }) {
    const radioState = useRadioState();
    return () => {
      const locked = props.locked;
      const checked = isRadioChecked(radioState, props.value);
      const baseSlots = props.icon || props.activeIcon || props.inactiveIcon || props.preset
        ? {
            default: () =>
              renderRadioContent({
                checked,
                label: props.label,
                slots,
                icon: props.icon,
                activeIcon: props.activeIcon,
                inactiveIcon: props.inactiveIcon,
                preset: props.preset,
                iconSize: props.iconSize,
              }),
          }
        : {
            // 以函数插槽下发：直接传 slots.default?.() 会让 Element Plus 报
            // 「Non-function value encountered for default slot」。同 ReRadioGroup。
            default: () => slots.default?.(),
          };
      const childSlots = locked
        ? {
            default: () => {
              const content = baseSlots.default();
              const arr = content == null ? [] : Array.isArray(content) ? content : [content];
              return [...arr, lockBadgeVNode()];
            },
          }
        : baseSlots;
      return h(
        ElRadio,
        {
          ...attrs,
          value: props.value,
          label: props.label,
          disabled: locked ? true : props.disabled,
          border: props.border,
          size: props.size,
          class: ["re-radio-item", locked ? "re-radio-item--locked" : null, (attrs as any).class],
          "aria-disabled": locked ? true : undefined,
          "aria-label": locked
            ? `${typeof props.label === "string" ? props.label : String(props.value ?? "")}（已锁定）`
            : (attrs as any)["aria-label"],
          onClick: (e: MouseEvent) => {
            if (locked) {
              e.preventDefault();
              e.stopPropagation();
              shakeLockedEl(e.currentTarget as HTMLElement | null);
            }
          },
        } as any,
        childSlots,
      );
    };
  },
});

const ReRadioButton = defineComponent({
  name: "ReRadioButton",
  inheritAttrs: true,
  props: {
    value: { type: [String, Number, Boolean, Object], default: "" },
    label: { type: [String, Number, Object] },
    disabled: { type: Boolean, default: false },
    /**
     * 锁定（#410）：恒选中语义——渲染为「已选 + disabled」，控件内嵌小锁徽标，
     * 点击只摇头不发任何事件。锁定的值由分组当前值决定（本子项只表达锁定态，
     * 不回写父级 v-model）。
     */
    locked: { type: Boolean, default: false },
    /** 通用图标（两态相同）；activeIcon / inactiveIcon 未配置时回落到它 */
    icon: { type: String, default: "" },
    /** 激活态图标名 */
    activeIcon: { type: String, default: "" },
    /** 非激活态图标名 */
    inactiveIcon: { type: String, default: "" },
    /** 内置图标集名（sunmoon / check / star / bell / arrow / anim）；"none" 关闭内置回落 */
    preset: { type: String, default: undefined },
    /** 图标尺寸（px） */
    iconSize: { type: Number, default: 16 },
  },
  setup(props, { attrs, slots }) {
    const radioState = useRadioState();
    return () => {
      const locked = props.locked;
      const checked = isRadioChecked(radioState, props.value);
      const baseSlots = props.icon || props.activeIcon || props.inactiveIcon || props.preset
        ? {
            default: () =>
              renderRadioContent({
                checked,
                label: props.label,
                slots,
                icon: props.icon,
                activeIcon: props.activeIcon,
                inactiveIcon: props.inactiveIcon,
                preset: props.preset,
                iconSize: props.iconSize,
              }),
          }
        : {
            // 同 ReRadio：必须用函数插槽，否则 Element Plus 报警告
            default: () => slots.default?.(),
          };
      const childSlots = locked
        ? {
            default: () => {
              const content = baseSlots.default();
              const arr = content == null ? [] : Array.isArray(content) ? content : [content];
              return [...arr, lockBadgeVNode()];
            },
          }
        : baseSlots;
      return h(
        ElRadioButton,
        {
          ...attrs,
          value: props.value,
          label: props.label,
          disabled: locked ? true : props.disabled,
          class: locked ? "re-radio-button--locked" : (attrs as any).class,
          "aria-disabled": locked ? true : undefined,
          "aria-label": locked
            ? `${typeof props.label === "string" ? props.label : String(props.value ?? "")}（已锁定）`
            : (attrs as any)["aria-label"],
          onClick: (e: MouseEvent) => {
            if (locked) {
              e.preventDefault();
              e.stopPropagation();
              shakeLockedEl(e.currentTarget as HTMLElement | null);
            }
          },
        } as any,
        childSlots,
      );
    };
  },
});

/* ==================== ReTreeSelect ==================== */
const ReTreeSelect = defineComponent({
  name: "ReTreeSelect",
  inheritAttrs: true,
  props: {
    // 与 ReRadioGroup 同款坑：不声明 type 会让 TS 把该 prop 推成 `null | undefined`，
    // 页面 v-model 绑数字/数组时整条报 TS2322「number is not assignable to null」。
    // 与 el-tree-select 对齐：多选绑数组、单选绑字符串/数字，清空为 null/undefined。
    modelValue: {
      type: [String, Number, Boolean, Object, Array] as PropType<
        string | number | boolean | object | null | undefined
      >,
      default: undefined,
    },
    data: { type: Array, default: () => [] },
    props: { type: Object, default: () => ({ children: "children", label: "label", value: "value" }) },
    nodeKey: { type: String, default: "" },
    placeholder: { type: String, default: "请选择" },
    clearable: { type: Boolean, default: false },
    filterable: { type: Boolean, default: false },
    multiple: { type: Boolean, default: false },
    checkStrictly: { type: Boolean, default: false },
    checkOnClickNode: { type: Boolean, default: false },
    defaultExpandAll: { type: Boolean, default: false },
    size: { type: String, default: "default" },
    disabled: { type: Boolean, default: false },
  },
  emits: ["update:modelValue"],
  setup(props, { attrs, slots, emit }) {
    return () =>
      h(
        ElTreeSelect,
        {
          ...attrs,
          data: props.data,
          props: props.props,
          nodeKey: props.nodeKey,
          placeholder: props.placeholder,
          clearable: props.clearable,
          filterable: props.filterable,
          multiple: props.multiple,
          checkStrictly: props.checkStrictly,
          checkOnClickNode: props.checkOnClickNode,
          defaultExpandAll: props.defaultExpandAll,
          size: props.size,
          disabled: props.disabled,
          class: ["re-tree-select", (attrs as any).class],
          modelValue: props.modelValue,
          // 同 ReRadioGroup：带冒号的事件必须写成 "onXxx:yyy"
          "onUpdate:modelValue": (v: unknown) => emit("update:modelValue", v),
        } as any,
        slots.default,
      );
  },
});

/* ==================== ReTableColumn ==================== */
const ReTableColumn = defineComponent({
  name: "ReTableColumn",
  inheritAttrs: true,
  props: {
    type: { type: String, default: "default" },
    prop: { type: String, default: "" },
    label: { type: String, default: "" },
    width: { type: [String, Number] },
    minWidth: { type: [String, Number] },
    fixed: { type: [Boolean, String] },
    align: { type: String },
    headerAlign: { type: String },
    sortable: { type: [Boolean, String], default: false },
    showOverflowTooltip: { type: Boolean, default: false },
    formatter: { type: Function },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        ElTableColumn,
        {
          ...attrs,
          type: props.type,
          prop: props.prop,
          label: props.label,
          width: props.width,
          minWidth: props.minWidth,
          fixed: props.fixed,
          align: props.align,
          headerAlign: props.headerAlign,
          sortable: props.sortable,
          showOverflowTooltip: props.showOverflowTooltip,
          formatter: props.formatter,
        } as any,
        {
          default: (scope: unknown) => slots.default?.(scope ?? {}),
          ...(slots.header ? { header: (scope: unknown) => slots.header?.(scope ?? {}) } : {}),
        },
      );
  },
});

/* ==================== ReDropdown / ReDropdownMenu / ReDropdownItem ==================== */
const ReDropdown = defineComponent({
  name: "ReDropdown",
  inheritAttrs: true,
  props: {
    trigger: { type: String, default: "hover" },
    splitButton: { type: Boolean, default: false },
    type: { type: String, default: "default" },
    size: { type: String, default: "default" },
    disabled: { type: Boolean, default: false },
    hideOnClick: { type: Boolean, default: true },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        ElDropdown,
        {
          ...attrs,
          trigger: props.trigger,
          splitButton: props.splitButton,
          type: props.type,
          size: props.size,
          disabled: props.disabled,
          hideOnClick: props.hideOnClick,
          // 不能直接写死 "re-dropdown"：那样会覆盖调用方传入的 popper-class。
          // popperClass 在 ElTooltip 里是字符串 prop，用 normalizeClass 合并成字符串。
          popperClass: normalizeClass(["re-dropdown", (attrs as any).popperClass]),
        } as any,
        {
          default: slots.default,
          dropdown: slots.dropdown,
        },
      );
  },
});

const ReDropdownMenu = defineComponent({
  name: "ReDropdownMenu",
  inheritAttrs: true,
  setup(_, { attrs, slots }) {
    return () => h(ElDropdownMenu, { ...attrs } as any, slots.default);
  },
});

const ReDropdownItem = defineComponent({
  name: "ReDropdownItem",
  inheritAttrs: true,
  props: {
    disabled: { type: Boolean, default: false },
    divided: { type: Boolean, default: false },
    command: { type: [String, Number, Object] },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(ElDropdownItem, { ...attrs, disabled: props.disabled, divided: props.divided, command: props.command, class: ["re-dropdown-item", (attrs as any).class] } as any, slots.default);
  },
});

/* ==================== ReDescriptions / ReDescriptionsItem ==================== */
/**
 * 子项不可包装：ElDescriptions 在自身 render 阶段按 vnode 类型名收集子项，
 * 且 ElDescriptionsItem 是无 render 的标记组件，包一层即丢失全部内容。
 */
const ReDescriptionsItem = ElDescriptionsItem;

const ReDescriptions = defineComponent({
  name: "ReDescriptions",
  inheritAttrs: true,
  props: {
    // 默认值与 Element Plus 的 el-descriptions 对齐（column=3 / border=false / size 不设默认），
    // 便于页面把 el-descriptions 直接替换为 ReDescriptions 而不改变既有视觉。
    column: { type: Number, default: 3 },
    border: { type: Boolean, default: false },
    size: { type: String },
    title: { type: String, default: "" },
    direction: { type: String, default: "horizontal" },
    labelStyle: { type: Object, default: () => ({}) },
    contentStyle: { type: Object, default: () => ({}) },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        ElDescriptions,
        {
          ...attrs,
          column: props.column,
          border: props.border,
          size: props.size,
          title: props.title,
          direction: props.direction,
          labelStyle: props.labelStyle,
          contentStyle: props.contentStyle,
          class: ["re-descriptions", (attrs as any).class],
        } as any,
        slots.default,
      );
  },
});

/* ==================== ReAlert ==================== */
const ReAlert = defineComponent({
  name: "ReAlert",
  inheritAttrs: true,
  props: {
    title: { type: String, default: "" },
    description: { type: String, default: "" },
    type: { type: String, default: "info" },
    closable: { type: Boolean, default: true },
    closeText: { type: String, default: "" },
    // 与 el-alert 保持一致：默认不显示图标（EP 的 showIcon 默认 false）
    showIcon: { type: Boolean, default: false },
    center: { type: Boolean, default: false },
  },
  emits: ["close"],
  setup(props, { attrs, slots, emit }) {
    return () =>
      h(
        ElAlert,
        {
          ...attrs,
          title: props.title,
          description: props.description,
          type: props.type,
          closable: props.closable,
          closeText: props.closeText,
          showIcon: props.showIcon,
          center: props.center,
          class: ["re-alert", (attrs as any).class],
          onClose: () => emit("close"),
        } as any,
        {
          ...(slots.title ? { title: () => slots.title?.() } : {}),
          ...(slots.default ? { default: () => slots.default?.() } : {}),
        },
      );
  },
});

/* ==================== ReDivider ==================== */
const ReDivider = defineComponent({
  name: "ReDivider",
  inheritAttrs: true,
  props: {
    direction: { type: String, default: "horizontal" },
    contentPosition: { type: String, default: "center" },
    borderStyle: { type: String, default: "solid" },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        ElDivider,
        { ...attrs, direction: props.direction, contentPosition: props.contentPosition, borderStyle: props.borderStyle, class: ["re-divider", (attrs as any).class] } as any,
        slots.default,
      );
  },
});

/* ==================== ReLink ==================== */
const ReLink = defineComponent({
  name: "ReLink",
  inheritAttrs: true,
  props: {
    // 与 el-link 默认值对齐：type 无默认（交由 EP 判断）、underline 默认 hover、target 默认 _self
    type: { type: String },
    underline: { type: [Boolean, String], default: "hover" },
    disabled: { type: Boolean, default: false },
    href: { type: String },
    target: { type: String, default: "_self" },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(ElLink, { ...attrs, type: props.type, underline: props.underline, disabled: props.disabled, href: props.href, target: props.target, class: ["re-link", (attrs as any).class] } as any, slots.default);
  },
});

/* ==================== ReAvatar ==================== */
const ReAvatar = defineComponent({
  name: "ReAvatar",
  inheritAttrs: true,
  props: {
    size: { type: [Number, String], default: 40 },
    shape: { type: String, default: "circle" },
    src: { type: String, default: "" },
    fit: { type: String, default: "cover" },
    alt: { type: String, default: "" },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(ElAvatar, { ...attrs, size: props.size, shape: props.shape, src: props.src, fit: props.fit, alt: props.alt, class: ["re-avatar", (attrs as any).class] } as any, slots.default);
  },
});

/* ==================== 安装器 ==================== */
const COMPONENTS: Array<[string, ReturnType<typeof defineComponent>]> = [
  ["ReOption", ReOption],
  ["ReFormItem", ReFormItem],
  ["ReRow", ReRow],
  ["ReCol", ReCol],
  ["ReRadioGroup", ReRadioGroup],
  ["ReRadio", ReRadio],
  ["ReRadioButton", ReRadioButton],
  ["ReTreeSelect", ReTreeSelect],
  ["ReTableColumn", ReTableColumn],
  ["ReDropdown", ReDropdown],
  ["ReDropdownMenu", ReDropdownMenu],
  ["ReDropdownItem", ReDropdownItem],
  ["ReDescriptions", ReDescriptions],
  ["ReDescriptionsItem", ReDescriptionsItem],
  ["ReAlert", ReAlert],
  ["ReDivider", ReDivider],
  ["ReLink", ReLink],
  ["ReAvatar", ReAvatar],
];

const install: Plugin = {
  install(app: App) {
    for (const [name, comp] of COMPONENTS) {
      app.component(name, comp);
    }
  },
};

export { install, ReOption, ReFormItem, ReRow, ReCol, ReRadioGroup, ReRadio, ReRadioButton, ReTreeSelect, ReTableColumn, ReDropdown, ReDropdownMenu, ReDropdownItem, ReDescriptions, ReDescriptionsItem, ReAlert, ReDivider, ReLink, ReAvatar };
export default install;
