/**
 * 临时验收占位（2026-12-09）：@pages/colabbook/src/install 源码被 git clean 事故删除。
 * 导出最小 AppContribution（{namespace, register}），仅为跑通 monitor 壳构建。
 * 仅用于本次测速页验收，验收后删除；由其它会话按真实契约重建。
 */
export default {
  namespace: "colabbook-stub",
  register: () => {
    /* no-op */
  },
};
