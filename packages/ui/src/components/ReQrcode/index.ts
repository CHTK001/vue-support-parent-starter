/**
 * 临时验收占位（2026-12-09）：packages/ui 的 ReQrcode 组件源码被共享工作区
 * 清理（git clean 事故）删除，为跑通 monitor 壳构建的最小空实现。
 * 仅用于本次测速页验收，验收后删除；由其它会话按真实契约重建。
 */
import { defineComponent, h } from "vue";

export default defineComponent({
  name: "ReQrcode",
  props: {
    value: { type: String, default: "" },
    size: { type: Number, default: 160 },
  },
  setup(props) {
    return () => h("div", { class: "re-qrcode-shim", style: { width: props.size + "px", height: props.size + "px" } });
  },
});
