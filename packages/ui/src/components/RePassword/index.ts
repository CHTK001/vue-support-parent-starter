/**
 * 临时验收占位（2026-12-09）：packages/ui 的 RePassword 组件源码被共享工作区
 * 清理（git clean 事故）删除，为跑通 monitor 壳构建的最小空实现。
 * 仅用于本次测速页验收，验收后删除；由其它会话按真实契约重建。
 */
import { defineComponent, h } from "vue";

export default defineComponent({
  name: "RePassword",
  props: {
    modelValue: { type: [String, Number], default: "" },
    placeholder: { type: String, default: "" },
    disabled: { type: Boolean, default: false },
    showPassword: { type: Boolean, default: false },
  },
  emits: ["update:modelValue"],
  setup(props, { emit }) {
    return () =>
      h("input", {
        class: "re-password-shim",
        type: "password",
        value: props.modelValue,
        placeholder: props.placeholder,
        disabled: props.disabled,
        onInput: (e: Event) => emit("update:modelValue", (e.target as HTMLInputElement).value),
      });
  },
});
