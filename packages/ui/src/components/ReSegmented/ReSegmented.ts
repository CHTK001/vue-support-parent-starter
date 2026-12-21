import { defineComponent, h, mergeProps, ref, type ComponentPublicInstance, type PropType } from "vue";
import { ElSegmented, ElTooltip, segmentedEmits, segmentedProps } from "element-plus";
import ReIcon from "../ReIcon";
import type { ReSegmentedOption, ReSegmentedProps } from "./types";
import "element-plus/es/components/segmented/style/css";
import "element-plus/es/components/tooltip/style/css";
import "./style.css";

/** 保持原生根节点、选项对象与事件语义，默认插槽仍收到原始 item。 */
export default defineComponent({
  name: "ReSegmented",
  inheritAttrs: false,
  props: {
    ...segmentedProps,
    /** 布局：el 直接使用 Element Plus 分段控件；icon 以图标 + 悬浮提示呈现选项。 */
    layout: { type: String as PropType<ReSegmentedProps["layout"]>, default: "el" },
    /** 布局切换过渡动画：不传跟随全局开关（`koi:ui:switch-animation`），false 直接切。 */
    switchAnimation: { type: Boolean, default: undefined },
    /** icon 布局下的图标边长，数字按 px 处理。 */
    iconSize: { type: [Number, String], default: 18 },
    /** icon 布局的提示浮层参数，直接透传给 ElTooltip（如 placement、disabled）。 */
    tooltipProps: { type: Object as PropType<ReSegmentedProps["tooltipProps"]>, default: () => ({}) },
  },
  emits: segmentedEmits,
  setup(props, { attrs, slots, emit, expose }) {
    const segmentedRef = ref<ComponentPublicInstance | null>(null);
    expose({ segmentedRef });

    function renderIconOption({ item }: { item: ReSegmentedOption }) {
      const option = typeof item === "object" && item !== null ? item : undefined;
      const label = String(option ? option[props.props.label ?? "label"] ?? option[props.props.value ?? "value"] ?? "" : item);
      const tip = String(option?.tip ?? label);
      const icon = option?.icon;
      const scope = { item };
      const content = slots.default?.(scope) ?? slots.icon?.(scope) ?? (
        typeof icon === "string" && icon.trim()
          ? h(ReIcon, { name: icon, size: props.iconSize, "aria-hidden": "true" })
          : icon && typeof icon !== "string" ? h(icon, { "aria-hidden": "true" }) : Array.from(label.trim())[0] || "?"
      );
      return h(ElTooltip, {
         placement: "top",
         showAfter: 120,
         ...props.tooltipProps,
         content: tip,
        disabled: Boolean(props.tooltipProps?.disabled) || (!tip && !slots.tip),
      }, {
        default: () => h("span", {
          class: "re-segmented__icon",
          style: { "--re-segmented-icon-size": typeof props.iconSize === "number" ? `${props.iconSize}px` : props.iconSize },
        }, [
          h("span", { class: "re-segmented__glyph", "aria-hidden": "true" }, content),
          h("span", { class: "re-segmented__sr-only" }, label || tip),
        ]),
        ...(slots.tip ? { content: () => slots.tip!(scope) } : {}),
      });
    }

    return () => {
      const { layout, iconSize, tooltipProps, ...nativeProps } = props;
      /** 归一化布局：只有 icon 走图标形态，其余（含不存在/非法的 layout 值）一律回落 el */
      const resolvedLayout = layout === "icon" ? "icon" : "el";
      return h(ElSegmented, mergeProps(attrs, nativeProps, {
        ref: segmentedRef,
        class: ["re-segmented", `re-segmented--${resolvedLayout}`],
        "onUpdate:modelValue": (value: string | number | boolean) => emit("update:modelValue", value),
        onChange: (value: string | number | boolean) => emit("change", value),
      }), resolvedLayout === "icon" ? { ...slots, default: renderIconOption } : slots);
    };
  },
});
