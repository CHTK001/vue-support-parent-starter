<script setup lang="ts">
/**
 * ReButton —— 按钮组件
 *
 * 透传 el-button 全部 props / emits / slots。
 * 增强能力：
 *   - icon：可传 Element Plus PascalCase 名 / Iconify 三方库字符串 / HTTP URL，
 *           自动用 ReIcon 渲染（无需手动包 ReIcon）；
 *           也支持具名插槽 <template #icon> 手动放任意图标（插槽优先于 icon 属性）
 *   - auth：传入权限标识，配合全局权限函数（provide 注入）控制显隐
 *   - click 自动防抖：传 `debounce` 时，300ms 内多次点击只触发一次
 *   - layout：布局变体，"el"（默认，el-button）/ "modern"（现代化扁平按钮，异步加载）/ "square"（正方形图标按钮，异步加载）
 *   - showText：默认 undefined=自动（有插槽文字就显示，没有则仅图标+tooltip）；
 *                显式 false=强制仅图标+tooltip（文字只做悬浮提示）；显式 true=强制显示文字
 *   - iconSize：按钮宽高（默认 32px，仅 iconOnly 时生效）
 *   - loading：与图标互斥 —— spinner 出现时图标必须让位。三种布局都按
 *                「有 spinner 就没有图标」渲染；el 布局的两个分支用
 *                `v-if="!loading"` 包住图标槽，否则 ElButton 的 loading 图标
 *                和默认插槽里的图标会并排出现（2026-11-15 实测账号资产页
 *                「校验凭据」按钮同时转了 spinner 和毛笔图标）。
 * 维护约束：模板必须保持单根，v-if/v-else-if 分支之间不得放顶层注释 ——
 *   dev 下编译器会保留注释并把条件链拆成多根 Fragment，$el 不再是按钮元素，
 *   外层 el-popconfirm / el-tooltip 便解析不到触发元素（确认框弹不出来）。
 *
 * 维护约束（2026-09-30 补充）：**每个分支解析到的根都必须是真实元素**，
 *   因此禁止把 ElTooltip / ElPopover 这类组件放在分支最外层当根。
 *   它们自身的根是 ElPopper（fragment），Vue 会判定「组件根节点不是元素」，
 *   导致挂在 <ReButton> 上的指令（v-admin / v-superadmin / v-role / v-perm / v-menu）
 *   拿不到真实元素而**静默失效**（实测：{@code v-admin} 的 display:none 根本没执行，
 *   非管理员能看到管理员专属按钮），并且每次渲染刷一条
 *   "Runtime directive used on component with non-element root node" 警告。
 *   需要 tooltip 时，把它放进布局组件内部（见 layouts/Square.vue 的 tip prop），
 *   或改用原生 title。
 *
 * 【square 布局注意】"square" 是纯图标正方形按钮，不允许带文字：
 *   - 传入的文字不会渲染到按钮上，仅作为 tooltip 悬浮提示与 aria-label 辅助信息
 *   - 需要"图标 + 文字"展示时，请使用默认 layout（带 show-text）或 modern 布局
 *
 * 用法：
 *   <ReButton icon="Search" type="primary" @click="onSearch">查询</ReButton>
 *   <ReButton icon="Plus" show-text type="primary">新增用户</ReButton>   <!-- 图标+文字 -->
 *   <ReButton icon="Refresh" class="icon-only" @click="reload" />          <!-- 纯图标 -->
 *   <ReButton layout="square" icon="Refresh" @click="reload" />            <!-- 纯图标正方形，文字仅做 tooltip -->
 *   <ReButton layout="square" icon="Delete" type="danger" tip="删除这条记录" @click="remove" />
 *                                                                       <!-- 操作列推荐写法：square + tip -->
 *   <ReButton auth="user:add" type="primary">新增用户</ReButton>
 *   <ReButton layout="modern" type="primary">现代按钮</ReButton>
 */
import {
  computed,
  defineAsyncComponent,
  inject,
  useSlots,
  type Component,
} from "vue";
import { ElButton, ElIcon, ElTooltip } from "element-plus";
import { useAttrs } from "vue";
import ReIcon from "../ReIcon/theme/default/ReIcon.vue";
import { RE_AUTH_KEY, type ReAuthFn } from "./auth";

/** Modern 布局组件（按需异步加载） */
const ModernLayout = defineAsyncComponent(() => import("./layouts/Modern.vue"));
/** Square 布局组件（按需异步加载） */
const SquareLayout = defineAsyncComponent(() => import("./layouts/Square.vue"));

defineOptions({ name: "ReButton", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 布局变体："el"（默认 el-button）/ "modern"（现代化扁平按钮）/ "square"（正方形图标按钮） */
    layout?: "el" | "modern" | "square";
    /**
     * 按钮语义色。
     *
     * <p>含 `"default"`：Element 官方语义里就有 default 这一档，业务侧（尤其本仓库
     * 的取消 / 还原类按钮）也大量写着 `type="default"`。square / modern 布局用
     * `type || 'default'` 拼类名，传 `"default"` 与传 `""` 渲染完全一致，因此放宽
     * 联合类型只是让这些既有写法通过类型检查，不改任何视觉与行为。</p>
     */
    type?:
      | "primary"
      | "success"
      | "warning"
      | "info"
      | "danger"
      | "text"
      | "default"
      | "";
    /**
     * 尺寸档：large / default / small 直通 Element；
     * `mini` 是 square / modern 两个布局的额外档位（24px），用于塞进 mini 密度表格的操作列 ——
     * el 布局下等价于 small（Element 没有 mini 档，不能把 mini 透传给 el-button）。
     */
    size?: "large" | "default" | "small" | "mini";
    plain?: boolean;
    round?: boolean;
    circle?: boolean;
    loading?: boolean;
    disabled?: boolean;
    /**
     * 方形按钮内部的进度条（0~100）；负数表示不确定进度（动画条纹）。
     * 仅 square 布局渲染，用于「按钮本身就是任务入口」的场景（如下载）。
     */
    progress?: number;
    /** 图标名或图标组件；square 未配置图标及两态来源时显示 MoreFilled，可用 icon 覆盖。 */
    icon?: string | Component;
    link?: boolean;
    text?: boolean;
    bg?: boolean;
    nativeType?: "button" | "submit" | "reset";
    /** 权限标识；提供 RE_AUTH_KEY 后生效，未通过时按钮不渲染 */
    auth?: string;
    /** 点击防抖时长（ms），0 关闭 */
    debounce?: number;
    /**
     * 是否显示文字：
     *   默认 undefined = 自动（插槽有文字就显示，没有则仅图标+tooltip）
     *   false = 强制仅图标+tooltip（文字只做悬浮提示）
     *   true  = 强制显示文字
     */
    showText?: boolean;
    /**
     * 悬浮提示文案。
     *
     * 优先于插槽文字：square 布局本身就是「纯图标 + tooltip」，业务侧把提示语写在
     * tip 上，不必再塞进插槽（插槽文字只会被当 tooltip 用，不渲染到按钮上）。
     * 未提供 tip 时回落到插槽文字，再回落到原生 title。
     */
    tip?: string;
    /** 图标按钮宽高 px（仅 iconOnly 时生效，默认 32） */
    iconSize?: number;
    /**
     * 纯装饰：不渲染成可交互控件（square 布局下生效，降级为 <span aria-hidden>）。
     *
     * 见 {@link SquareLayout} 的 decorative 说明。默认 false，对既有调用零影响。
     */
    decorative?: boolean;
    /** 扁平图标态（仅 square 布局）：无边框、无底色，hover 铺浅底，用于工具栏纯图标按钮 */
    flat?: boolean;
    /**
     * 动画图标（{@code anim:<lib>:<icon>}）的尺寸 px。
     *
     * <p>普通图标（element-plus / iconify）由字体决定大小，不需要这个；
     * 但动画图标是内联 SVG，尺寸必须显式给 —— 否则会退化成 ReIcon 的默认 18px，
     * 在小方钮里显得偏大或偏小。</p>
     */
    animIconSize?: number;
    /**
     * 两态图标切换（仅 square 布局）：激活态 / 非激活态各一套图标，
     * 由 ReStateIcon 做动画切换。三者任一非空即启用。
     *
     * <p>与 {@link icon} 的优先级：激活态 = activeIcon ?? 内置集.activeIcon ?? icon；
     * 非激活态 = inactiveIcon ?? 内置集.inactiveIcon ?? icon。</p>
     */
    activeIcon?: string;
    inactiveIcon?: string;
    /** 内置图标集名（sunmoon / check / star / bell / arrow / anim）；"none" 关闭内置回落 */
    preset?: string;
    /** 当前是否激活（配合 activeIcon / inactiveIcon / preset 使用） */
    active?: boolean;
  }>(),
  {
    layout: "el",
    type: undefined as
      | undefined
      | "primary"
      | "success"
      | "warning"
      | "danger"
      | "info"
      | "text"
      | "default"
      | "",
    size: undefined as undefined | "large" | "default" | "small" | "mini",
    plain: false,
    round: false,
    circle: false,
    loading: false,
    disabled: false,
    progress: undefined,
    icon: "",
    link: false,
    text: false,
    bg: false,
    nativeType: "button",
    auth: "",
    debounce: 0,
    // showText 不给默认值：undefined = 自动（有文字则显示），见 iconOnly
    showText: undefined,
    tip: undefined,
    iconSize: 32,
    animIconSize: undefined,
    activeIcon: "",
    inactiveIcon: "",
    preset: undefined,
    active: false,
    decorative: false,
    flat: false,
  },
);

const emit = defineEmits<{
  (e: "click", evt: MouseEvent): void;
}>();

const slots = useSlots();
/** 插槽文字（square 布局下只作提示语用，不渲染到按钮上） */
const slotText = computed<string>(() => {
  const nodes = slots.default?.();
  if (!nodes || nodes.length === 0) return "";
  return nodes
    .map((n) =>
      typeof n === "string"
        ? n
        : typeof n.children === "string"
          ? n.children
          : "",
    )
    .join("")
    .trim();
});

/** 原生 title（未声明为 prop，落在 $attrs 里）作为最后回落 */
const attrs = useAttrs();
const attrTitle = computed<string>(() => {
  const t = (attrs as Record<string, unknown>).title;
  return typeof t === "string" ? t : "";
});

/**
 * 提示语文本：tip 优先，其次插槽文字，最后原生 title。
 *
 * 之前 labelText 只看插槽，导致「square + title=…」这种写法在有插槽时
 * 会用错提示语（插槽优先于 title）；加上 tip 后调用方可显式指定，
 * 且三者优先级明确可预期。
 */
const labelText = computed<string>(() => {
  if (props.tip != null && props.tip.trim() !== "") {
    return props.tip.trim();
  }
  if (slotText.value !== "") {
    return slotText.value;
  }
  return attrTitle.value;
});

/**
 * 状态型 aria 属性必须显式透传到内层 button。
 *
 * <p>{@code $attrs} 会被 ElTooltip 截住：tooltip 只把自身需要的属性合并到触发器上，
 * {@code aria-expanded} / {@code aria-pressed} / {@code aria-haspopup} 这类状态属性
 * 在 square + tip（有 tooltip 外壳）分支里会丢，DOM 上查不到——开关类按钮因此对
 * 读屏器永远显示「无展开状态」。这里从 attrs 读出来再显式绑给 SquareLayout。</p>
 *
 * <p>用 compute 而不是直接写 {@code $attrs['aria-expanded']}：值可能是字符串
 * "true"/"false"，也可能是布尔，统一原样透传（Vue 对 aria-* 一律渲染成字符串）。</p>
 */
const attrsAny = attrs;
/**
 * 调用方显式写的 aria-label 优先于 tip 推导出的可访问名。
 *
 * <p>tip 只是「悬浮提示」，调用方用 aria-label 表达更完整语义（如「关闭配置」）时不能被
 * tip（「关闭」）覆盖，否则读屏器听到的是泛化名称。</p>
 */
const ariaLabel = computed<string | undefined>(() => {
  const explicit = attrsAny['aria-label'];
  if (typeof explicit === "string" && explicit.trim() !== "") return explicit;
  return labelText.value || undefined;
});
const ariaExpanded = computed(() => attrsAny['aria-expanded']);
const ariaPressed = computed(() => attrsAny['aria-pressed']);
const ariaHaspopup = computed(() => attrsAny['aria-haspopup']);
const ariaCurrent = computed(() => attrsAny['aria-current']);

/**
 * 纯图标按钮：有 icon 且（无文字内容 或 显式 showText=false）
 * ⚠️ 这里不能用 `!props.showText` —— showText 默认是 undefined（自动），
 *    那样会让所有带 icon 的按钮都变成 icon-only，把插槽文字吞成 tooltip。
 */
const iconOnly = computed<boolean>(
  () =>
    Boolean(props.icon) &&
    (labelText.value.trim() === "" || props.showText === false),
);

/** 图标是组件对象时直接渲染组件，字符串走 ReIcon */
const iconIsComponent = computed<boolean>(
  () => typeof props.icon !== "string" && props.icon != null,
);
const iconName = computed<string>(() =>
  typeof props.icon === "string" ? props.icon : "",
);

/**
 * 透传给 el-button 的尺寸。
 *
 * <p>{@code mini} 是 square / modern 两个自绘布局的档位（24px，见各自样式的
 * {@code --size-mini}）；Element 只有 large / default / small 三档，直接透传
 * {@code size="mini"} 会落到一个不存在的档位（按钮尺寸回落到 default，反而更大）。
 * el 布局下 mini 就按 small 渲染。</p>
 */
const elSize = computed<"large" | "default" | "small" | undefined>(() =>
  props.size === "mini" ? "small" : props.size,
);

/** 全局权限函数 */
const authFn = inject<ReAuthFn | null>(RE_AUTH_KEY, null);

/** 是否显示按钮 */
const visible = computed<boolean>(() => {
  if (!props.auth) return true;
  if (!authFn) return true;
  return authFn(props.auth);
});

/** 防抖控制 */
let lastClick = 0;

function onClick(e: MouseEvent): void {
  if (props.disabled || props.loading) return;
  if (props.debounce > 0) {
    const now = Date.now();
    if (now - lastClick < props.debounce) return;
    lastClick = now;
  }
  emit("click", e);
}
</script>

<template>
  <span
    v-if="layout === 'square' && visible && labelText && !decorative"
    class="re-button__tip-wrap"
  >
    <ElTooltip :content="labelText" placement="top" :trigger-keys="[]" popper-class="re-btn-tip-popper">
      <SquareLayout
        v-bind="$attrs"
        :type="type"
        :size="size"
        :plain="plain"
        :loading="loading"
        :disabled="disabled"
        :icon="icon"
        :anim-icon-size="animIconSize"
        :active="active"
        :active-icon="activeIcon"
        :inactive-icon="inactiveIcon"
        :preset="preset"
        :native-type="nativeType"
        :progress="progress"
        :flat="flat"
        :aria-label="ariaLabel"
        :aria-expanded="ariaExpanded"
        :aria-pressed="ariaPressed"
        :aria-haspopup="ariaHaspopup"
        :aria-current="ariaCurrent"
        @click="onClick"
      />
    </ElTooltip>
  </span>
  <SquareLayout
    v-else-if="layout === 'square' && visible"
    :type="type"
    :size="size"
    :plain="plain"
    :loading="loading"
    :disabled="disabled"
    :icon="icon"
    :anim-icon-size="animIconSize"
    :active="active"
    :active-icon="activeIcon"
    :inactive-icon="inactiveIcon"
    :preset="preset"
    :native-type="nativeType"
    :decorative="decorative"
    :flat="flat"
    :progress="progress"
    v-bind="$attrs"
    @click="onClick"
  />
  <!-- 无提示语的 square（labelText 为空）：labelText 用作 aria-label 是唯一的无障碍名来源，
       $attrs 里即使有 title 也只是悬浮提示，不能替代可访问名，故这里保留。 -->

  <ModernLayout
    v-else-if="layout === 'modern' && visible"
    :type="type"
    :size="size"
    :plain="plain"
    :round="round"
    :circle="circle"
    :loading="loading"
    :disabled="disabled"
    :icon="icon"
    :link="link"
    :text="text"
    :bg="bg"
    :native-type="nativeType"
    v-bind="$attrs"
    @click="onClick"
  >
    <slot />
  </ModernLayout>

  <span
    v-else-if="visible && iconOnly && props.showText === false && labelText"
    class="re-button__tip-wrap"
  >
    <ElTooltip :content="labelText" placement="top" :trigger-keys="[]">
      <ElButton
        :type="type"
        :size="elSize"
        :plain="plain"
        :round="round"
        :circle="circle"
        :loading="loading"
        :disabled="disabled"
        :link="link"
        :text="text"
        :bg="bg"
        :native-type="nativeType"
        :aria-label="labelText"
        :style="
          iconOnly
            ? { width: props.iconSize + 'px', height: props.iconSize + 'px' }
            : undefined
        "
        class="re-button--el"
        :class="{ 're-button--icon-only': iconOnly }"
        v-bind="$attrs"
        @click="onClick"
      >
        <template v-if="!loading">
          <slot name="icon">
            <ReIcon
              v-if="icon && !iconIsComponent"
              :name="iconName"
              :size="animIconSize"
              class="re-button__icon"
            />
            <ElIcon v-else-if="iconIsComponent" class="re-button__icon">
              <component :is="icon" />
            </ElIcon>
          </slot>
        </template>
      </ElButton>
    </ElTooltip>
  </span>

  <ElButton
    v-else-if="visible"
    :type="type"
    :size="elSize"
    :plain="plain"
    :round="round"
    :circle="circle"
    :loading="loading"
    :disabled="disabled"
    :link="link"
    :text="text"
    :bg="bg"
    :native-type="nativeType"
    class="re-button--el"
    :class="{ 're-button--icon-only': iconOnly }"
    v-bind="$attrs"
    @click="onClick"
  >
    <template v-if="!loading">
      <slot name="icon">
        <ReIcon
          v-if="icon && !iconIsComponent"
          :name="iconName"
          :size="animIconSize"
          class="re-button__icon"
        />
        <ElIcon v-else-if="iconIsComponent" class="re-button__icon">
          <component :is="icon" />
        </ElIcon>
      </slot>
    </template>
    <slot />
  </ElButton>
</template>

<style scoped>
.re-button__icon {
  margin-right: 4px;
}
/* 两处 tooltip 分支的外壳（square + 提示语 / el 纯图标 + 提示语）。
   必须让根是真实元素：ElTooltip 的根是 ElPopper（fragment），直接当根会让挂在
   <ReButton> 上的权限指令拿不到元素、静默失效并每次渲染刷警告
   （见 script 顶部的维护约束）。
   外壳保持 inline-flex，占位行为与按钮一致；tooltip 触发器仍是**整个按钮**，
   悬浮热区不变。inheritAttrs 已置 false，调用方的 class/style 由各分支显式
   v-bind="$attrs" 落到真实按钮上，不会被这层外壳吃掉。 */
.re-button__tip-wrap {
  display: inline-flex;
  align-items: center;
}

/* 悬浮提示不得拦截指针。
   Element Plus 的 tooltip popper 是 teleport 到 body 的独立层，默认会盖在
   触发按钮正上方：鼠标移进按钮后 tooltip 弹出并压住按钮本体，后续的
   click 会落在 popper 上而不是按钮上（Playwright 与真实用户都点不动，
   表现为「点了没反应」）。纯提示类浮层一律 pointer-events: none。
   注意：本条必须写在**非 scoped** 样式块里 —— popper teleport 到 body，
   不在组件作用域内，scoped 选择器命中不到它。 */

.re-button__icon + :slotted(*) {
  margin-left: 0;
}
:slotted(*) {
  vertical-align: middle;
}
:deep(.el-button) {
  margin: 0 4px;
}
/* 纯图标按钮：默认 32x32 正方形 */
.re-button--icon-only {
  padding: 0;
}
.re-button--icon-only .re-button__icon {
  margin-right: 0;
}
.re-button--icon-only :deep(.el-icon) {
  font-size: 14px;
}
</style>

<style>
/* 非 scoped：tooltip popper 渲染在 body 下，组件作用域的样式命中不到。
   悬浮提示只做说明，不得吃掉按钮的点击。 */
.re-btn-tip-popper {
  pointer-events: none;
}

/* el 布局的 spinner 由 Element 自己渲染（`.el-icon.is-loading`），换节点是硬切。
   这里只补一个入场缩放：旋转仍然是 Element 的 rotating 关键帧（显式列出，避免被本
   规则顶掉），缩放走独立的 scale 属性，不与 transform 抢值，两者可以同时跑。

   必须写在非 scoped 块：el 布局下 ElButton 就是本组件的根元素，scoped 的 :deep(...)
   会编译成 `[data-v-x] .el-button …`——要求「祖先」带 scope id，而根元素自己带 id 时
   反而命中不到（实测 animationName 只有 rotating）。用 `re-button--el` 标记本组件
   渲染出的按钮（不复用 AI 控制台自建 ReButton 的 `.re-button` 类名），不波及别人。 */
.re-button--el .el-icon.is-loading {
  animation:
    rotating 2s linear infinite,
    re-button-loading-in 0.24s cubic-bezier(0.34, 1.56, 0.64, 1);
}
@keyframes re-button-loading-in {
  from {
    opacity: 0;
    scale: 0.4;
  }
}
@media (prefers-reduced-motion: reduce) {
  .re-button--el .el-icon.is-loading {
    animation: rotating 2s linear infinite;
  }
}
</style>
